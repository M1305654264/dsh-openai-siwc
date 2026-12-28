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
const HOST_CHARS = /^[a-z0-9._:-]+$/i

/** Parse the exact host names whose connections go through the upstream proxy. */
export function parseAllowedHosts(value) {
  const input = Array.isArray(value) ? value : String(value ?? '').split(',')
  const hosts = new Set()
  for (const raw of input) {
    const host = String(raw).trim().toLowerCase().replace(/\.$/, '')
    if (host.length === 0) continue
    if (host.length > 253 || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) {
      throw new Error(`Invalid upstream host: ${String(raw).trim()}`)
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
  return {
    port,
    upstream: parseUpstream(env.DSH_OPENAI_ROUTE_PROXY_UPSTREAM ?? DEFAULT_UPSTREAM),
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
  if (socket.destroyed || !socket.writable) return
  const body = `${status} ${reason}\n`
  socket.end(
    `HTTP/1.1 ${status} ${reason}\r\n`
    + 'Connection: close\r\n'
    + 'Content-Type: text/plain; charset=utf-8\r\n'
    + `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  )
}

function pipeTunnel(clientSocket, targetSocket) {
  const destroyBoth = () => {
    clientSocket.destroy()
    targetSocket.destroy()
  }
  clientSocket.on('error', destroyBoth)
  targetSocket.on('error', destroyBoth)
  clientSocket.on('close', () => targetSocket.destroy())
  targetSocket.on('close', () => clientSocket.destroy())
  targetSocket.pipe(clientSocket)
  clientSocket.pipe(targetSocket)
}

function tunnelDirect(target, clientSocket, head, log) {
  const targetSocket = net.connect({ host: target.host, port: target.port })
  let settled = false
  let timer = setTimeout(() => fail(new Error('connect timed out')), HANDSHAKE_TIMEOUT_MS)

  function onClientError() {
    if (settled) return
    settled = true
    clearTimeout(timer)
    targetSocket.destroy()
  }

  function fail(error) {
    if (settled) return
    settled = true
    clearTimeout(timer)
    targetSocket.removeListener('error', fail)
    clientSocket.removeListener('error', onClientError)
    log(`direct ${target.authority} failed: ${error.message}`)
    targetSocket.destroy()
    reject(clientSocket, 502, 'Bad Gateway')
  }

  clientSocket.once('error', onClientError)
  targetSocket.once('error', fail)
  targetSocket.once('connect', () => {
    if (settled) {
      targetSocket.destroy()
      return
    }
    settled = true
    clearTimeout(timer)
    targetSocket.removeListener('error', fail)
    clientSocket.removeListener('error', onClientError)
    if (clientSocket.destroyed) {
      targetSocket.destroy()
      return
    }
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head.length > 0) targetSocket.write(head)
    pipeTunnel(clientSocket, targetSocket)
  })
}

function tunnelUpstream(target, upstream, clientSocket, head, log) {
  const upstreamSocket = net.connect({ host: upstream.host, port: upstream.port })
  let settled = false
  let responseBuffer = Buffer.alloc(0)
  let timer = setTimeout(() => fail(new Error('CONNECT timed out')), HANDSHAKE_TIMEOUT_MS)

  function onClientError() {
    if (settled) return
    settled = true
    clearTimeout(timer)
    upstreamSocket.destroy()
  }

  function fail(error) {
    if (settled) return
    settled = true
    clearTimeout(timer)
    upstreamSocket.removeListener('error', fail)
    clientSocket.removeListener('error', onClientError)
    log(`upstream ${upstream.host}:${upstream.port} failed for ${target.authority}: ${error.message}`)
    upstreamSocket.destroy()
    reject(clientSocket, 502, 'Bad Gateway')
  }

  const onData = chunk => {
    if (settled) return
    responseBuffer = responseBuffer.length === 0 ? chunk : Buffer.concat([responseBuffer, chunk])
    if (responseBuffer.length > MAX_UPSTREAM_HEADER_BYTES) {
      fail(new Error('CONNECT response headers too large'))
      return
    }
    const separator = responseBuffer.indexOf('\r\n\r\n')
    if (separator < 0) return
    const firstLine = responseBuffer.subarray(0, separator).toString('latin1').split('\r\n', 1)[0]
    const match = /^HTTP\/1\.[01] ([0-9]{3})(?: |$)/.exec(firstLine)
    if (match === null || match[1] !== '200') {
      fail(new Error(`CONNECT returned ${match === null ? 'an invalid response' : match[1]}`))
      return
    }
    settled = true
    clearTimeout(timer)
    upstreamSocket.removeListener('data', onData)
    upstreamSocket.removeListener('error', fail)
    clientSocket.removeListener('error', onClientError)
    if (clientSocket.destroyed) {
      upstreamSocket.destroy()
      return
    }
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    const rest = responseBuffer.subarray(separator + 4)
    if (rest.length > 0) clientSocket.write(rest)
    if (head.length > 0) upstreamSocket.write(head)
    pipeTunnel(clientSocket, upstreamSocket)
  }

  clientSocket.once('error', onClientError)
  upstreamSocket.once('error', fail)
  upstreamSocket.once('connect', () => {
    if (settled) {
      upstreamSocket.destroy()
      return
    }
    upstreamSocket.write(
      `CONNECT ${target.authority} HTTP/1.1\r\n`
      + `Host: ${target.authority}\r\n`
      + 'Proxy-Connection: Keep-Alive\r\n\r\n',
    )
  })
  upstreamSocket.on('data', onData)
}

/**
 * Create a local loopback HTTP proxy. CONNECT and plain HTTP requests to allowlisted hostnames go through the
 * upstream HTTP proxy; every other destination connects directly. No requests are logged unless debug is enabled.
 */
export function createSplitProxy({ upstream, allowedHosts, log = () => {}, debug = false }) {
  if (upstream === undefined || typeof upstream.host !== 'string' || !Number.isInteger(upstream.port)) {
    throw new Error('A valid upstream HTTP proxy is required')
  }
  if (!(allowedHosts instanceof Set)) throw new Error('allowedHosts must be a Set')
  const server = http.createServer()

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
    const outgoing = http.request(useUpstream
      ? { host: upstream.host, port: upstream.port, method: request.method, path: absolute, headers }
      : { host, port, method: request.method, path: `${url.pathname}${url.search}`, headers })
    outgoing.once('response', incoming => {
      response.writeHead(incoming.statusCode ?? 502, incoming.headers)
      incoming.pipe(response)
    })
    outgoing.once('error', error => {
      log(`http ${useUpstream ? 'upstream ' : ''}${host}:${port} failed: ${error.message}`)
      if (!response.headersSent) {
        response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' })
        response.end('Bad gateway\n')
      } else {
        response.destroy(error)
      }
    })
    response.on('close', () => {
      if (!response.writableEnded) outgoing.destroy()
    })
    if (debug) log(`HTTP ${host}:${port} -> ${useUpstream ? `upstream ${upstream.host}:${upstream.port}` : 'direct'}`)
    request.pipe(outgoing)
  })

  server.on('connect', (request, clientSocket, head) => {
    clientSocket.on('error', () => {})
    let target
    try {
      target = parseTarget(request.url ?? '')
    } catch (error) {
      log(`invalid CONNECT target: ${error.message}`)
      reject(clientSocket, 400, 'Bad Request')
      return
    }
    const useUpstream = allowedHosts.has(target.host)
    if (debug) log(`CONNECT ${target.authority} -> ${useUpstream ? `upstream ${upstream.host}:${upstream.port}` : 'direct'}`)
    if (useUpstream) tunnelUpstream(target, upstream, clientSocket, head, log)
    else tunnelDirect(target, clientSocket, head, log)
  })

  server.on('clientError', (error, socket) => {
    log(`client error: ${error.message}`)
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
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
      log(`port ${config.port} is already in use; another instance may be running`)
      process.exit(0)
    }
    log(`fatal: ${error.code ?? ''} ${error.message}`.trim())
    process.exit(1)
  })
  server.listen(config.port, '127.0.0.1', () => {
    log(
      `listening on http://127.0.0.1:${config.port}; upstream ${config.upstream.host}:${config.upstream.port};`
      + ` upstream hosts: ${[...config.allowedHosts].join(', ')}`,
    )
  })
  const stop = signal => {
    log(`received ${signal}; stopping`)
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 2000).unref()
  }
  process.on('SIGINT', () => stop('SIGINT'))
  process.on('SIGTERM', () => stop('SIGTERM'))
}

const entry = process.argv[1] === undefined ? undefined : pathToFileURL(resolve(process.argv[1])).href
if (entry === import.meta.url) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
