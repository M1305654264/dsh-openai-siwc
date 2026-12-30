#!/usr/bin/env node
import http from 'node:http'
import net from 'node:net'
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULT_PORT = 17890
const DEFAULT_UPSTREAM = 'http://127.0.0.1:7890'
const DEFAULT_HOSTS = 'auth.openai.com,api.openai.com'
const MAX_UPSTREAM_HEADER_BYTES = 64 * 1024
const HANDSHAKE_TIMEOUT_MS = 30_000
const CONNECT_RETRY_MS = 150
const TRANSIENT = new Set(['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT'])
const SAFE_CODES = new Set([...TRANSIENT, 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'EACCES'])
const HOST_CHARS = /^[a-z0-9._:-]+$/i

// Never include untrusted exception messages, addresses or raw headers in logs.
function safeCode(error) {
  return SAFE_CODES.has(error?.code) ? error.code : 'NETWORK_ERROR'
}

/** Parse the exact host names whose connections go through the upstream proxy. */
export function parseAllowedHosts(value) {
  const input = Array.isArray(value) ? value : String(value ?? '').split(',')
  const hosts = new Set()
  for (const raw of input) {
    const host = String(raw).trim().toLowerCase().replace(/\.$/, '')
    if (host.length === 0) continue
    if (host.length > 253 || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) {
      throw new Error('Invalid upstream host')
    }
    hosts.add(host)
  }
  if (hosts.size === 0) throw new Error('At least one OpenAI host must be allowlisted')
  return hosts
}

/** Parse the local HTTP proxy that receives only allowlisted destinations. */
export function parseUpstream(value) {
  let url
  try {
    url = new URL(String(value ?? ''))
  } catch {
    throw new Error('Upstream proxy must be an http:// URL')
  }
  if (url.protocol !== 'http:') throw new Error('Upstream proxy must use http://')
  if (url.username !== '' || url.password !== '') throw new Error('Authenticated upstream proxies are not supported')
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error('Upstream proxy URL must not include a path, query, or fragment')
  }
  const host = url.hostname.startsWith('[') && url.hostname.endsWith(']')
    ? url.hostname.slice(1, -1)
    : url.hostname
  if (host.length === 0) throw new Error('Upstream proxy host is empty')
  const port = url.port === '' ? 80 : Number(url.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Upstream proxy port is invalid')
  return { host, port }
}

export function resolveConfig(env = process.env) {
  const portText = env.DSH_OPENAI_ROUTE_PROXY_PORT ?? String(DEFAULT_PORT)
  if (!/^[0-9]{1,5}$/.test(portText)) throw new Error('DSH_OPENAI_ROUTE_PROXY_PORT is invalid')
  const port = Number(portText)
  if (port < 1 || port > 65535) throw new Error('DSH_OPENAI_ROUTE_PROXY_PORT is invalid')
  const upstream = parseUpstream(env.DSH_OPENAI_ROUTE_PROXY_UPSTREAM ?? DEFAULT_UPSTREAM)
  if (port === upstream.port && ['127.0.0.1', 'localhost', 'localhost.', '0.0.0.0', '::ffff:7f00:1'].includes(upstream.host)) {
    throw new Error('Upstream must not point to the router listener')
  }
  return {
    port,
    upstream,
    allowedHosts: parseAllowedHosts(env.DSH_OPENAI_ROUTE_PROXY_HOSTS ?? DEFAULT_HOSTS),
    debug: env.DSH_OPENAI_ROUTE_PROXY_DEBUG === '1',
  }
}

export function logFileFromArgs(args, env = process.env) {
  const index = args.indexOf('--log-file')
  if (index < 0) return env.DSH_OPENAI_ROUTE_PROXY_LOG_FILE
  const value = args[index + 1]
  if (value === undefined || value === '' || value.startsWith('--')) throw new Error('--log-file requires a path')
  return value
}

function parseTarget(authority) {
  if (typeof authority !== 'string' || authority.length === 0 || authority.length > 1024) {
    throw new Error('Invalid CONNECT target')
  }
  if (/[\r\n]/.test(authority)) throw new Error('Invalid CONNECT target')
  let host
  let portText
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']')
    if (end < 0) throw new Error('Invalid CONNECT target')
    host = authority.slice(1, end)
    const rest = authority.slice(end + 1)
    if (rest !== '' && !rest.startsWith(':')) throw new Error('Invalid CONNECT target')
    portText = rest === '' ? '443' : rest.slice(1)
  } else {
    const colon = authority.indexOf(':')
    if (colon !== authority.lastIndexOf(':')) throw new Error('Invalid CONNECT target')
    if (colon < 0) {
      host = authority
      portText = '443'
    } else {
      host = authority.slice(0, colon)
      portText = authority.slice(colon + 1)
    }
  }
  const normalized = host.toLowerCase().replace(/\.$/, '')
  if (normalized.length === 0 || normalized.length > 255 || !HOST_CHARS.test(normalized)) {
    throw new Error('Invalid CONNECT host')
  }
  if (!/^[0-9]{1,5}$/.test(portText)) throw new Error('Invalid CONNECT port')
  const port = Number(portText)
  if (port < 1 || port > 65535) throw new Error('Invalid CONNECT port')
  const bracketed = normalized.includes(':') ? `[${normalized}]` : normalized
  return { host: normalized, port, authority: `${bracketed}:${port}` }
}

function reject(socket, status, reason) {
  if (socket.destroyed || !socket.writable) return socket.destroy()
  const body = `${status} ${reason}\n`
  socket.end(
    `HTTP/1.1 ${status} ${reason}\r\n`
    + 'Connection: close\r\n'
    + 'Content-Type: text/plain; charset=utf-8\r\n'
    + `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  )
  socket.destroySoon()
}

function pipeTunnel(client, peer, head, rest, trace) {
  const started = performance.now()
  const sent = peer.bytesWritten
  const received = peer.bytesRead - rest.length
  let closed = false
  function finish(side, reason) {
    if (closed) return
    closed = true
    trace(`closed side=${side} reason=${reason} lifetimeMs=${Math.round(performance.now() - started)}`
      + ` sent=${peer.bytesWritten - sent} received=${peer.bytesRead - received}`)
    // Stop the other direction too, but flush data already queued on clean EOF.
    for (const socket of [client, peer]) {
      if (reason === 'EOF' && socket.writable) socket.destroySoon()
      else socket.destroy()
    }
  }
  for (const [socket, side] of [[client, 'client'], [peer, 'peer']]) {
    socket.setKeepAlive(true, 30_000)
    socket.on('error', error => finish(side, safeCode(error)))
    socket.once('end', () => finish(side, 'EOF'))
    socket.once('close', () => finish(side, 'CLOSE'))
  }
  client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
  if (rest.length) client.write(rest)
  if (head.length) peer.write(head)
  peer.pipe(client)
  client.pipe(peer)
}

// One budget across both attempts. Nothing from the client is forwarded until
// handoff, at which point all handshake/retry callbacks are permanently inert.
function openTunnel(target, upstream, client, head, trace, timeoutMs) {
  const started = performance.now()
  const elapsed = () => Math.round(performance.now() - started)
  let pending, backoff, attempts = 0, done = false
  const timer = setTimeout(() => fail('DEADLINE'), timeoutMs)

  function detach() {
    done = true
    clearTimeout(timer)
    clearTimeout(backoff)
    for (const event of ['end', 'close', 'error']) client.off(event, cancel)
  }
  function cancel() {
    if (done) return
    detach()
    pending?.destroy()
    client.destroy()
    trace(`cancelled side=client elapsedMs=${elapsed()}`)
  }
  function fail(code) {
    if (done) return
    detach()
    pending?.destroy()
    trace(`failed reason=${code} attempts=${attempts} elapsedMs=${elapsed()}`)
    reject(client, 502, 'Bad Gateway')
  }
  function attempt() {
    if (done) return
    if (client.destroyed || !client.writable || client.readableEnded) return cancel()
    if (elapsed() >= timeoutMs) return fail('DEADLINE')
    attempts++
    const { host, port } = upstream ?? target
    const socket = pending = net.connect({ host, port })
    let headers = Buffer.alloc(0)
    const active = () => !done && pending === socket
    function aborted(code) {
      if (!active()) return
      if (client.destroyed || client.readableEnded) return cancel()
      if (!upstream || attempts !== 1 || head.length || client.readableLength || socket.bytesRead
          || !TRANSIENT.has(code) || elapsed() + CONNECT_RETRY_MS >= timeoutMs) return fail(code)
      pending = undefined
      socket.destroy()
      trace(`retry reason=${code} elapsedMs=${elapsed()}`)
      backoff = setTimeout(attempt, CONNECT_RETRY_MS)
    }
    function ready(rest) {
      if (!active()) return
      if (client.destroyed || !client.writable || client.readableEnded) return cancel()
      if (elapsed() >= timeoutMs) return fail('DEADLINE')
      detach()
      socket.off('data', onData)
      trace(`established attempts=${attempts} elapsedMs=${elapsed()}`)
      pipeTunnel(client, socket, head, rest, trace)
    }
    function onData(chunk) {
      if (!active()) return
      headers = headers.length ? Buffer.concat([headers, chunk]) : chunk
      const end = headers.indexOf('\r\n\r\n')
      if ((end < 0 ? headers.length : end + 4) > MAX_UPSTREAM_HEADER_BYTES) return fail('HEADERS_TOO_LARGE')
      if (end < 0) return
      const line = headers.toString('latin1', 0, headers.indexOf('\r\n'))
      const status = /^HTTP\/1\.[01] (\d{3})(?: |$)/.exec(line)?.[1]
      if (status !== '200') return fail(status ? `HTTP_${status}` : 'INVALID_RESPONSE')
      const rest = headers.subarray(end + 4)
      headers = Buffer.alloc(0)
      ready(rest)
    }
    socket.once('error', error => aborted(safeCode(error)))
    socket.once('end', () => aborted('EARLY_EOF'))
    socket.once('close', () => aborted('CLOSED'))
    socket.once('connect', () => {
      if (!active()) return
      if (!upstream) return ready(Buffer.alloc(0))
      trace(`tcp attempt=${attempts} elapsedMs=${elapsed()}`)
      socket.on('data', onData)
      socket.write(`CONNECT ${target.authority} HTTP/1.1\r\nHost: ${target.authority}\r\nProxy-Connection: Keep-Alive\r\n\r\n`)
    })
  }
  for (const event of ['end', 'close', 'error']) client.once(event, cancel)
  attempt()
}

/**
 * Create a local loopback HTTP proxy. CONNECT and plain HTTP requests to allowlisted hostnames go through the
 * upstream HTTP proxy; every other destination connects directly. No requests are logged unless debug is enabled.
 */
export function createSplitProxy({ upstream, allowedHosts, log = () => {}, debug = false, handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS }) {
  if (upstream === undefined || typeof upstream.host !== 'string' || !Number.isInteger(upstream.port)) {
    throw new Error('A valid upstream HTTP proxy is required')
  }
  if (!(allowedHosts instanceof Set)) throw new Error('allowedHosts must be a Set')
  const server = http.createServer()
  // Node's closeAllConnections excludes sockets upgraded with CONNECT.
  const clients = new Set()
  let sequence = 0
  server.on('connection', socket => {
    clients.add(socket)
    socket.once('close', () => clients.delete(socket))
  })
  server.shutdown = callback => {
    server.close(callback)
    for (const socket of clients) socket.destroy()
  }
  const traceFor = (method, viaProxy) => {
    const prefix = `${method} #${++sequence} ${viaProxy ? 'upstream' : 'direct'}`
    return message => { if (debug) log(`${prefix} ${message}`) }
  }

  server.on('request', (request, response) => {
    let url
    try {
      url = new URL(request.url ?? '')
    } catch {
      response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
      response.end('Expected an absolute http:// URL\n')
      return
    }
    if (url.protocol !== 'http:') {
      response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
      response.end('Only plain http:// requests and CONNECT are supported\n')
      return
    }
    const strippedHost = url.hostname.startsWith('[') && url.hostname.endsWith(']')
      ? url.hostname.slice(1, -1)
      : url.hostname
    const host = strippedHost.toLowerCase().replace(/\.$/, '')
    const port = url.port === '' ? 80 : Number(url.port)
    const useUpstream = allowedHosts.has(host)
    const headers = { ...request.headers }
    delete headers['proxy-connection']
    delete headers['proxy-authorization']
    headers.host = url.host
    const absolute = `${url.protocol}//${url.host}${url.pathname}${url.search}`
    const trace = traceFor('HTTP', useUpstream)
    const outgoing = http.request({
      host: useUpstream ? upstream.host : host,
      port: useUpstream ? upstream.port : port,
      method: request.method, path: useUpstream ? absolute : `${url.pathname}${url.search}`, headers,
      agent: false,
    })
    const timer = setTimeout(() => outgoing.destroy(Object.assign(new Error(), { code: 'ETIMEDOUT' })), handshakeTimeoutMs)
    outgoing.once('socket', socket => {
      if (!socket.connecting) clearTimeout(timer)
      else socket.once('connect', () => clearTimeout(timer))
    })
    outgoing.once('close', () => clearTimeout(timer))
    outgoing.once('response', incoming => {
      incoming.on('error', () => response.destroy())
      response.writeHead(incoming.statusCode ?? 502, incoming.headers)
      incoming.pipe(response)
    })
    outgoing.once('error', error => {
      trace(`failed reason=${safeCode(error)}`)
      if (response.destroyed) return
      if (!response.headersSent) {
        response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' })
        response.end('Bad gateway\n')
      } else {
        response.destroy()
      }
    })
    response.on('close', () => {
      if (!response.writableEnded) outgoing.destroy()
    })
    trace('started')
    request.pipe(outgoing)
  })

  server.on('connect', (request, clientSocket, head) => {
    clientSocket.on('error', () => {})
    let target
    try {
      target = parseTarget(request.url ?? '')
    } catch {
      if (debug) log('CONNECT invalid target')
      reject(clientSocket, 400, 'Bad Request')
      return
    }
    const useUpstream = allowedHosts.has(target.host)
    openTunnel(target, useUpstream ? upstream : undefined, clientSocket, head,
      traceFor('CONNECT', useUpstream), handshakeTimeoutMs)
  })

  server.on('clientError', (error, socket) => {
    if (debug) log(`client error: ${safeCode(error)}`)
    reject(socket, 400, 'Bad Request')
  })

  return server
}

function createLog(logFile) {
  if (logFile === undefined || logFile === '') {
    return message => {
      process.stdout.write(`${new Date().toISOString()} ${message}\n`)
    }
  }
  const file = resolve(logFile)
  mkdirSync(dirname(file), { recursive: true })
  try {
    if (existsSync(file) && statSync(file).size > 2 * 1024 * 1024) renameSync(file, `${file}.old`)
  } catch {
    // A log rotation failure must not prevent the proxy from starting.
  }
  return message => {
    try {
      appendFileSync(file, `${new Date().toISOString()} ${message}\n`)
    } catch {
      // The network path remains usable even if its optional log sink is not.
    }
  }
}

function main() {
  const config = resolveConfig()
  const log = createLog(logFileFromArgs(process.argv.slice(2)))
  const server = createSplitProxy({
    upstream: config.upstream,
    allowedHosts: config.allowedHosts,
    debug: config.debug,
    log,
  })
  server.on('error', error => {
    if (error.code === 'EADDRINUSE') {
      log('listener address in use; another instance may be running')
      process.exit(0)
    }
    log(`fatal: ${safeCode(error)}`)
    process.exit(1)
  })
  server.listen(config.port, '127.0.0.1', () => {
    log('listening on loopback')
  })
  const stop = signal => {
    log(`received ${signal}; stopping`)
    server.shutdown(() => process.exit(0))
    setTimeout(() => process.exit(0), 2000).unref()
  }
  process.on('SIGINT', () => stop('SIGINT'))
  process.on('SIGTERM', () => stop('SIGTERM'))
}

const entry = process.argv[1] === undefined ? undefined : pathToFileURL(resolve(process.argv[1])).href
if (entry === import.meta.url) {
  try {
    main()
  } catch {
    console.error('Failed to start proxy; check configuration and log permissions')
    process.exit(1)
  }
}
