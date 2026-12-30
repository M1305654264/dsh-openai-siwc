import assert from 'node:assert/strict'
import http from 'node:http'
import { EventEmitter, once } from 'node:events'
import { channel } from 'node:diagnostics_channel'
import { test, createContext } from './helpers.js'
import { apply } from '../index.js'
import { installProxyFromEnvironment, proxyRouteFor } from '@deepseek-ai/dsh-http-proxy'
import { createDiagnostics, planRoutes, probe } from '../network.js'

async function withProxy(reply, exercise) {
  const server = http.createServer()
  const sockets = new Set()
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('error', () => {}).once('close', () => sockets.delete(socket))
  })
  server.on('connect', (request, socket) => {
    assert.equal(request.url, 'api.openai.com:443')
    assert.equal(request.headers.authorization, undefined)
    assert.equal(request.headers['proxy-authorization'], undefined)
    reply(socket)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try { await exercise({ kind: 'proxy', host: '127.0.0.1', port: server.address().port }) }
  finally {
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => server.close(resolve))
  }
}

test('settings POST follows DSH policy, ignores target overrides and returns only sanitized results', async () => {
  let connections = 0
  await withProxy(socket => {
    connections++
    socket.end('HTTP/1.1 407 PrivateMarker\r\nProxy-Authenticate: Basic realm="PrivateMarker"\r\n\r\n')
  }, async ({ port }) => {
    const proxy = `http://127.0.0.1:${port}`
    const restore = await installProxyFromEnvironment(new Map([['HTTPS_PROXY', { value: proxy }]]), () => assert.fail('invalid test policy'))
    const ctx = createContext()
    const server = http.createServer()
    try {
      assert.equal(new URL(proxyRouteFor(new URL('https://api.openai.com/v1')).proxy).origin, proxy)
      apply(ctx)
      const path = '/api/dsh-openai-siwc/network'
      server.on('request', ctx.routes.get(path).handler)
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const url = `http://127.0.0.1:${server.address().port}${path}`
      const call = options => fetch(url, { ...options, signal: AbortSignal.timeout(4000) })
      const get = await call({})
      assert.equal(get.status, 405)
      await get.text()
      assert.equal(connections, 0)
      const response = await call({ method: 'POST', body: JSON.stringify({ host: 'ignored.invalid', port: 1, target: 'ignored.invalid' }) })
      assert.equal(response.headers.get('cache-control'), 'no-store')
      const body = await response.text()
      assert.doesNotMatch(body, /PrivateMarker|127\.0\.0\.1|ignored|authorization/i)
      const { value: { samples } } = JSON.parse(body)
      assert.deepEqual(samples.map(s => [s.kind, s.phase, s.code]), [['proxy', 'connect', 'HTTP_407']])
      assert.equal(connections, 1)
      assert.equal(ctx.records.size, 0)
    } finally {
      ctx.disposers.forEach(dispose => dispose())
      server.closeAllConnections()
      await new Promise(resolve => server.close(resolve))
      await restore()
    }
  })
})

test('diagnostics never fall back to direct when the proxy is unsupported or contains credentials', async () => {
  assert.deepEqual(planRoutes({ proxied: false }), [{ kind: 'direct' }])
  for (const proxy of ['http://user:password@localhost:8000', 'socks5://localhost:8111', 'broken', 'https://proxy.invalid']) {
    assert.deepEqual(planRoutes({ proxied: true, proxy }), [{ kind: 'unsupported' }])
  }
  const diag = createDiagnostics(() => { throw new Error('private upstream') })
  const result = await diag.sample(new EventEmitter())
  assert.equal(result.samples[0].code, 'UNSUPPORTED')
  assert.doesNotMatch(JSON.stringify(result), /private|password|http:|localhost/)
})

test('a live router can identify a local upstream, not an arbitrary remote target', () => {
  const chan = channel('dsh-openai-siwc.router.v1')
  const route = { proxied: true, proxy: 'http://127.0.0.1:17890' }
  assert.deepEqual(planRoutes(route).map(r => r.kind), ['proxy'])
  let host = '127.0.0.1'
  const listener = query => { if (query.port === 17890) query.upstream = { host, port: 7890 } }
  chan.subscribe(listener)
  try {
    assert.deepEqual(planRoutes(route).map(r => r.kind), ['router', 'upstream'])
    host = 'remote.invalid'
    assert.deepEqual(planRoutes(route).map(r => r.kind), ['proxy'])
  } finally { chan.unsubscribe(listener) }
})

test('CONNECT rejection exposes only status and timings, not proxy details', async () => {
  await withProxy(socket => socket.end('HTTP/1.1 502 private-message\r\nX-Secret: private\r\n\r\n'), async route => {
    const result = await probe(route)
    assert.equal(result.code, 'HTTP_502')
    assert.equal(result.phase, 'connect')
    assert.doesNotMatch(JSON.stringify(result), /private|127\.0\.0\.1|port|host/i)
  })
})

test('premature TLS close is not a CONNECT failure or successful handshake', async () => {
  await withProxy(socket => {
    socket.write('HTTP/1.1 200 OK\r\n\r\n')
    socket.once('data', () => socket.destroy())
  }, async route => {
    const result = await probe(route)
    assert.equal(result.phase, 'tls')
    assert.notEqual(result.code, 'OK')
    assert.notEqual(result.code, 'ETIMEDOUT')
  })
})

test('a stalled proxy times out; aborted checks close early', async () => {
  await withProxy(() => {}, async route => {
    const result = await probe(route, undefined, 100)
    assert.equal(result.code, 'ETIMEDOUT')
    const abort = new AbortController()
    const pending = probe(route, abort.signal)
    abort.abort()
    assert.equal((await pending).code, 'CANCELLED')
  })
})

test('single-flight diagnostics stop on client close or effect disposal', async () => {
  for (const reason of ['client', 'dispose']) {
    const diag = createDiagnostics(url => {
      assert.equal(url.hostname, 'api.openai.com')
      return { proxied: false }
    }, (_, signal) => new Promise(resolve => {
      if (signal.aborted) resolve('aborted')
      else signal.addEventListener('abort', () => resolve('aborted'), { once: true })
    }))
    const response = new EventEmitter()
    const job = diag.sample(response)
    assert.deepEqual(await diag.sample(response), { busy: true })
    if (reason === 'client') response.emit('close')
    else diag.dispose()
    assert.deepEqual(await job, { samples: ['aborted'] })
    assert.equal(response.listenerCount('close'), 0)
  }
})
