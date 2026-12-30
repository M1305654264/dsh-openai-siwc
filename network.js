import http from 'node:http'
import tls from 'node:tls'
import { channel } from 'node:diagnostics_channel'

const target = 'api.openai.com'
const router = channel('dsh-openai-siwc.router.v1')
const known = new Set(['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH'])

// Never send credentials or raw exception messages back to the client.
function classify(code) {
  if (known.has(code)) return code
  return /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ISSUER/.test(code) ? 'CERTIFICATE' : 'NETWORK'
}

export function planRoutes(route) {
  if (route?.proxied === false) return [{ kind: 'direct' }]
  const unavailable = [{ kind: 'unsupported' }]
  if (!route?.proxied) return unavailable
  let url
  try { url = new URL(route.proxy) } catch { return unavailable }
  if (url.protocol !== 'http:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.port === '0') return unavailable
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const port = Number(url.port || 80)
  const primary = { kind: 'proxy', host, port }
  if (host !== '127.0.0.1') return [primary]
  // Only compare a second hop if the live router recognizes the exact port.
  const query = { port }
  router.publish(query)
  const other = query.upstream
  if (other?.host !== host || !Number.isInteger(other.port) || other.port < 1 || other.port > 65535 || other.port === port) return [primary]
  return [{ ...primary, kind: 'router' }, { kind: 'upstream', host, port: other.port }]
}

// A fresh, certificate-checked TLS handshake, not a request for inference.
// No DNS lookup of the target on proxied paths; no direct retry on failure.
export function probe(route, signal, timeoutMs = 8000) {
  return new Promise(resolve => {
    const start = performance.now()
    const elapsed = () => Math.round(performance.now() - start)
    let phase = route.kind === 'direct' ? 'tcp' : 'proxy'
    let request, tunnel, secure, tcpMs, connectMs, done = false
    const timer = setTimeout(() => finish('ETIMEDOUT'), timeoutMs)
    const stop = () => finish('CANCELLED')
    const error = err => finish(classify(err?.code))
    const close = () => finish('CLOSED')
    function finish(code) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      secure?.destroy()
      tunnel?.destroy()
      request?.destroy()
      resolve({ kind: route.kind, phase, code, tcpMs, connectMs, totalMs: elapsed() })
    }
    function handshake(socket) {
      try {
        secure = tls.connect({ ...(socket ? { socket } : { host: target, port: 443 }), servername: target, rejectUnauthorized: true })
        if (!socket) secure.once('connect', () => { tcpMs = elapsed(); phase = 'tls' })
        secure.once('secureConnect', () => finish('OK'))
        secure.on('error', error).once('close', close)
      } catch (err) { error(err) }
    }
    if (signal?.aborted) return stop()
    signal?.addEventListener('abort', stop, { once: true })
    if (route.kind === 'unsupported') return finish('UNSUPPORTED')
    if (route.kind === 'direct') return handshake()
    try {
      request = http.request({ host: route.host, port: route.port, method: 'CONNECT', path: `${target}:443`,
        headers: { Host: `${target}:443` }, agent: false, maxHeaderSize: 16384 })
      request.on('error', error)
      request.once('socket', socket => socket.once('connect', () => { tcpMs = elapsed(); phase = 'connect' }))
      request.once('close', () => { if (!tunnel) close() })
      request.once('connect', (response, socket, head) => {
        if (done) return socket.destroy()
        tunnel = socket
        socket.on('error', error)
        connectMs = elapsed()
        if (response.statusCode !== 200) return finish(`HTTP_${response.statusCode}`)
        if (head.length) return finish('PROTOCOL')
        phase = 'tls'
        handshake(socket)
      })
      request.end()
    } catch (err) { error(err) }
  })
}

// No address, path, port or timeout can be supplied by the settings page.
export function createDiagnostics(lookup, measure = probe) {
  let active, disposed = false
  return {
    async sample(response) {
      if (disposed || active) return { busy: true }
      const job = active = new AbortController()
      const stop = () => job.abort()
      response.once('close', stop)
      try {
        let routes
        try { routes = planRoutes(await lookup(new URL(`https://${target}/v1`))) }
        catch { routes = [{ kind: 'unsupported' }] }
        if (response.destroyed) stop()
        const samples = await Promise.all(routes.map(route => measure(route, job.signal)))
        return { samples }
      } finally {
        response.off('close', stop)
        active = undefined
      }
    },
    dispose() { disposed = true; active?.abort() },
  }
}
