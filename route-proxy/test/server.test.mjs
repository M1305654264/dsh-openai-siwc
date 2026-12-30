import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { channel } from 'node:diagnostics_channel'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { apply } from '../index.js'
import { createSplitProxy, logFileFromArgs, parseAllowedHosts, parseUpstream, resolveConfig } from '../server.mjs'

function track(server, sockets = new Set()) {
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  return sockets
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

async function stop(server, sockets) {
  for (const socket of sockets) socket.destroy()
  await new Promise(resolve => server.close(() => resolve()))
}

function makeEchoServer() {
  const sockets = new Set()
  const server = net.createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    socket.on('data', chunk => socket.write(chunk))
  })
  return { server, sockets }
}

function makeUpstream() {
  const seen = []
  const sockets = new Set()
  const server = http.createServer((_request, response) => {
    response.writeHead(404)
    response.end()
  })
  track(server, sockets)
  server.on('connect', (request, socket) => {
    seen.push(request.url)
    socket.on('error', () => {})
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    socket.on('data', chunk => socket.write(chunk))
  })
  return { server, sockets, seen }
}

function openTunnel(port, authority) {
  return new Promise((resolve, reject) => {
    const request = http.request({
      host: '127.0.0.1',
      port,
      method: 'CONNECT',
      path: authority,
      headers: { host: authority },
      agent: false,
    })
    request.once('connect', (response, socket) => {
      socket.on('error', () => {})
      resolve({ response, socket })
    })
    request.once('error', reject)
    request.once('response', response => {
      response.resume()
      reject(new Error(`Unexpected HTTP ${response.statusCode}`))
    })
    request.end()
  })
}

function writeAndRead(socket, value) {
  return new Promise((resolve, reject) => {
    const expected = Buffer.byteLength(value)
    let received = Buffer.alloc(0)
    const onData = chunk => {
      received = Buffer.concat([received, chunk])
      if (received.length >= expected) {
        socket.removeListener('data', onData)
        socket.removeListener('error', reject)
        resolve(received.subarray(0, expected).toString('utf8'))
      }
    }
    socket.on('data', onData)
    socket.once('error', reject)
    socket.write(value)
  })
}

test('reject a local upstream pointing back to the router', () => {
  for (const host of ['localhost', '127.0.0.1', '127.1', '[::ffff:127.0.0.1]']) {
    assert.throws(() => resolveConfig({ DSH_OPENAI_ROUTE_PROXY_UPSTREAM: `http://${host}:17890` }), /router listener/)
  }
  assert.throws(() => resolveConfig({ DSH_OPENAI_ROUTE_PROXY_PORT: '7890' }), /router listener/)
})

test('configuration defaults and validation', () => {
  assert.deepEqual([...parseAllowedHosts('Auth.OpenAI.com, api.openai.com')], ['auth.openai.com', 'api.openai.com'])
  assert.throws(() => parseAllowedHosts(''), /At least one OpenAI host/)
  assert.deepEqual(parseUpstream('http://127.0.0.1:7890'), { host: '127.0.0.1', port: 7890 })
  assert.throws(() => parseUpstream('socks5://127.0.0.1:7890'), /http:\/\//)
  const config = resolveConfig({})
  assert.equal(config.port, 17890)
  assert.deepEqual([...config.allowedHosts], ['auth.openai.com', 'api.openai.com'])
  assert.deepEqual(config.upstream, { host: '127.0.0.1', port: 7890 })
  assert.equal(config.debug, false)
  assert.throws(() => resolveConfig({ DSH_OPENAI_ROUTE_PROXY_PORT: '0' }), /PORT is invalid/)
  assert.equal(logFileFromArgs([], {}), undefined)
  assert.equal(logFileFromArgs(['--log-file', 'proxy.log'], {}), 'proxy.log')
  assert.equal(logFileFromArgs([], { DSH_OPENAI_ROUTE_PROXY_LOG_FILE: 'env.log' }), 'env.log')
  assert.throws(() => logFileFromArgs(['--log-file'], {}), /requires a path/)
})

test('both setup guides use only supported home proxy keys and match router defaults', () => {
  const { port, upstream } = resolveConfig({})
  assert.deepEqual(upstream, { host: '127.0.0.1', port: 7890 })
  const url = `http://127.0.0.1:${port}`
  for (const name of ['README.md', 'README.en.md']) {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
    const examples = [...text.matchAll(/```dotenv\r?\n([\s\S]*?)```/g)]
    assert.equal(examples.length, 1, name)
    assert.deepEqual(parseEnv(examples[0][1]), { HTTP_PROXY: url, HTTPS_PROXY: url }, name)
  }
})

test('custom settings remain available through the launching environment', () => {
  const config = resolveConfig({
    DSH_OPENAI_ROUTE_PROXY_UPSTREAM: 'http://127.0.0.1:8080',
    DSH_OPENAI_ROUTE_PROXY_PORT: '17891',
    DSH_OPENAI_ROUTE_PROXY_HOSTS: 'api.openai.com',
    DSH_OPENAI_ROUTE_PROXY_DEBUG: '1',
  })
  assert.equal(config.upstream.port, 8080)
  assert.equal(config.port, 17891)
  assert.deepEqual([...config.allowedHosts], ['api.openai.com'])
  assert.equal(config.debug, true)
})

test('ONLY allowlisted OpenAI hosts use the upstream proxy; other hosts connect directly', async () => {
  const echo = makeEchoServer()
  const echoSockets = track(echo.server)
  const echoPort = await listen(echo.server)
  const fake = makeUpstream()
  const upstreamSockets = track(fake.server)
  const upstreamPort = await listen(fake.server)
  const split = createSplitProxy({
    upstream: { host: '127.0.0.1', port: upstreamPort },
    allowedHosts: parseAllowedHosts('api.openai.test'),
    log: () => {},
  })
  const splitSockets = track(split)
  const splitPort = await listen(split)
  const origin = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain' })
    response.end('direct-http')
  })
  const originSockets = track(origin)
  const originPort = await listen(origin)

  try {
    const direct = await openTunnel(splitPort, `127.0.0.1:${echoPort}`)
    assert.equal(direct.response.statusCode, 200)
    assert.equal(await writeAndRead(direct.socket, 'direct-path'), 'direct-path')
    direct.socket.destroy()
    assert.equal(fake.seen.length, 0)

    const upstream = await openTunnel(splitPort, 'API.OPENAI.TEST:443')
    assert.equal(upstream.response.statusCode, 200)
    assert.equal(await writeAndRead(upstream.socket, 'upstream-path'), 'upstream-path')
    upstream.socket.destroy()
    assert.deepEqual(fake.seen, ['api.openai.test:443'])

    const body = await new Promise((resolve, reject) => {
      const request = http.request({
        host: '127.0.0.1',
        port: splitPort,
        method: 'GET',
        path: `http://127.0.0.1:${originPort}/hello?x=1`,
        headers: { host: `127.0.0.1:${originPort}`, connection: 'close' },
        agent: false,
      }, response => {
        let data = ''
        response.setEncoding('utf8')
        response.on('data', chunk => { data += chunk })
        response.on('end', () => resolve(data))
      })
      request.once('error', reject)
      request.end()
    })
    assert.equal(body, 'direct-http')
    assert.deepEqual(fake.seen, ['api.openai.test:443'])
  } finally {
    await stop(split, splitSockets)
    await stop(origin, originSockets)
    await stop(echo.server, echoSockets)
    await stop(fake.server, upstreamSockets)
  }
})

test('an unavailable upstream produces a visible 502 instead of a direct leak', async () => {
  const probe = net.createServer()
  const deadPort = await listen(probe)
  await new Promise(resolve => probe.close(() => resolve()))
  const logs = []
  const split = createSplitProxy({
    upstream: { host: '127.0.0.1', port: deadPort },
    allowedHosts: parseAllowedHosts('api.openai.test'),
    debug: true, log: message => logs.push(message),
  })
  const splitSockets = track(split)
  const splitPort = await listen(split)
  try {
    const reply = await new Promise((resolve, reject) => {
      const socket = net.connect(splitPort, '127.0.0.1', () => {
        socket.write('CONNECT api.openai.test:443 HTTP/1.1\r\nHost: api.openai.test:443\r\n\r\n')
      })
      let data = ''
      socket.on('data', chunk => {
        data += chunk.toString('latin1')
        if (data.includes('\r\n\r\n')) {
          socket.destroy()
          resolve(data)
        }
      })
      socket.once('error', reject)
    })
    assert.match(reply, /^HTTP\/1\.1 502 Bad Gateway/)
    assert.equal(logs.filter(line => line.includes('retry reason=ECONNREFUSED')).length, 1)
    assert.match(logs.at(-1), /failed reason=ECONNREFUSED attempts=2/)
    assert.doesNotMatch(logs.join('\n'), /api\.openai|127\.0\.0\.1|:443/)
  } finally {
    await stop(split, splitSockets)
  }
})

async function mockRoute(t, handler, options = {}) {
  const fake = http.createServer()
  const sockets = track(fake)
  const logs = []
  let count = 0
  fake.on('connect', (request, socket, head) => {
    socket.on('error', () => {})
    count++
    handler(socket, head)
  })
  const upstreamPort = await listen(fake)
  t.after(() => stop(fake, sockets))
  const server = createSplitProxy({
    upstream: { host: '127.0.0.1', port: upstreamPort },
    allowedHosts: parseAllowedHosts('private.test'),
    debug: true, log: message => logs.push(message),
    ...options,
  })
  const port = await listen(server)
  t.after(() => { if (server.listening) server.shutdown() })
  return { server, port, logs, count: () => count }
}

const testOptions = { timeout: 5000 }

test('a transient refusal can recover once before CONNECT succeeds', testOptions, async t => {
  const fake = makeUpstream()
  const port = await listen(fake.server)
  await new Promise(resolve => fake.server.close(resolve))
  t.after(() => stop(fake.server, fake.sockets))
  const logs = []
  const split = createSplitProxy({
    upstream: { host: '127.0.0.1', port },
    allowedHosts: parseAllowedHosts('private.test'),
    debug: true,
    log: line => {
      logs.push(line)
      if (line.includes('retry reason=ECONNREFUSED')) fake.server.listen(port, '127.0.0.1')
    },
  })
  t.after(() => split.shutdown())
  const { socket, response } = await openTunnel(await listen(split), 'private.test:4343')
  t.after(() => socket.destroy())
  assert.equal(response.statusCode, 200)
  assert.equal(await writeAndRead(socket, 'hello'), 'hello')
  assert.deepEqual(fake.seen, ['private.test:4343'])
  assert.match(logs.at(-1), /established attempts=2/)
})

test('the deadline includes backoff and optimistic client data prevents retry', testOptions, async t => {
  const probe = net.createServer()
  const port = await listen(probe)
  await new Promise(resolve => probe.close(resolve))
  for (const withHead of [false, true]) {
    const logs = []
    const split = createSplitProxy({
      upstream: { host: '127.0.0.1', port },
      allowedHosts: parseAllowedHosts('private.test'),
      debug: true, log: line => logs.push(line), handshakeTimeoutMs: withHead ? 3000 : 100,
    })
    t.after(() => split.shutdown())
    const client = net.connect(await listen(split), '127.0.0.1')
    t.after(() => client.destroy())
    client.write('CONNECT private.test:4343 HTTP/1.1\r\nHost: private.test:4343\r\n\r\n' + (withHead ? 'hello' : ''))
    const [reply] = await once(client, 'data')
    assert.match(reply.toString(), /^HTTP\/1\.1 502/)
    assert.match(logs.at(-1), /failed reason=\w+ attempts=1/)
    assert.equal(logs.some(line => line.includes('retry')), false)
  }
})

test('an incomplete upstream CONNECT response ends promptly without retry or sensitive logs', testOptions, async t => {
  const route = await mockRoute(t, socket => socket.end('HTTP/1.1 200 OK\r\nX-Test: secret'))
  const { response, socket } = await openTunnel(route.port, 'private.test:4343')
  socket.destroy()
  assert.equal(response.statusCode, 502)
  assert.equal(route.count(), 1)
  assert.match(route.logs.at(-1), /EARLY_EOF|CLOSED/)
  assert.doesNotMatch(route.logs.join('\n'), /private|4343|secret|127\.0\.0\.1/)
})

test('a rejected CONNECT is not retried or forwarded and logs omit proxy response content', testOptions, async t => {
  const route = await mockRoute(t, socket => socket.end('HTTP/1.1 407 private-message\r\nX-Test: secret\r\n\r\n'))
  const { response, socket } = await openTunnel(route.port, 'private.test:4343')
  socket.destroy()
  assert.equal(response.statusCode, 502)
  assert.equal(route.count(), 1)
  assert.match(route.logs.at(-1), /HTTP_407/)
  assert.doesNotMatch(route.logs.join('\n'), /private|4343|secret|127\.0\.0\.1/)
})

test('a stalled upstream is closed by the handshake deadline', testOptions, async t => {
  const route = await mockRoute(t, () => {}, { handshakeTimeoutMs: 200 })
  const { response, socket } = await openTunnel(route.port, 'private.test:4343')
  socket.destroy()
  assert.equal(response.statusCode, 502)
  assert.equal(route.count(), 1)
  assert.match(route.logs.at(-1), /DEADLINE/)
})

test('client EOF during pending CONNECT releases upstream immediately', testOptions, async t => {
  const accepted = Promise.withResolvers()
  const route = await mockRoute(t, socket => accepted.resolve(socket))
  const client = net.connect(route.port, '127.0.0.1')
  t.after(() => client.destroy())
  client.write('CONNECT private.test:4343 HTTP/1.1\r\nHost: private.test:4343\r\n\r\n')
  const peer = await accepted.promise
  const ended = once(peer, 'end')
  peer.resume()
  client.end()
  await ended
  assert.equal(route.count(), 1)
  assert.match(route.logs.at(-1), /cancelled side=client/)
})

test('a reset after a successful CONNECT never retries or replays application bytes', testOptions, async t => {
  const sent = []
  const route = await mockRoute(t, socket => {
    socket.write('HTTP/1.1 200 OK\r\n\r\n')
    socket.once('data', chunk => { sent.push(chunk.toString()); socket.resetAndDestroy() })
  })
  const { socket, response } = await openTunnel(route.port, 'private.test:4343')
  assert.equal(response.statusCode, 200)
  const closed = new Promise(resolve => socket.once('close', resolve))
  socket.resume()
  socket.write('fake-sensitive-data')
  await closed
  await delay(200)
  assert.equal(route.count(), 1)
  assert.deepEqual(sent, ['fake-sensitive-data'])
  assert.match(route.logs.at(-1), /closed side=peer .*lifetimeMs=\d+ sent=19 received=0/)
  assert.doesNotMatch(route.logs.join('\n'), /private|4343|sensitive|127\.0\.0\.1/)
})

test('shutdown releases live CONNECT tunnels and disabled debug does not log traffic', testOptions, async t => {
  const route = await mockRoute(t, socket => socket.write('HTTP/1.1 200 OK\r\n\r\n'), { debug: false })
  const { socket } = await openTunnel(route.port, 'private.test:4343')
  const closed = new Promise(resolve => socket.once('close', resolve))
  socket.resume()
  await new Promise(resolve => route.server.shutdown(resolve))
  await closed
  assert.deepEqual(route.logs, [])
})

test('Host advertises only a matching, ready, API-enabled router in process and unsubscribes', testOptions, async t => {
  const diagnostics = channel('dsh-openai-siwc.router.v1')
  const initial = diagnostics.hasSubscribers
  const probe = net.createServer()
  const port = await listen(probe)
  await new Promise(resolve => probe.close(resolve))
  const env = {
    DSH_OPENAI_ROUTE_PROXY_UPSTREAM: 'http://127.0.0.1:8123',
    DSH_OPENAI_ROUTE_PROXY_PORT: String(port),
    DSH_OPENAI_ROUTE_PROXY_HOSTS: 'auth.openai.com,api.openai.com',
  }
  const query = p => {
    const message = { port: p }
    diagnostics.publish(message)
    return message.upstream
  }
  for (const enabled of [true, false]) {
    const ready = Promise.withResolvers()
    const logger = { info: ready.resolve, error: ready.reject, warn: ready.reject }
    let dispose
    const saved = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
    try {
      Object.assign(process.env, env)
      if (!enabled) process.env.DSH_OPENAI_ROUTE_PROXY_HOSTS = 'auth.openai.com'
      apply({ logger, effect: setup => { dispose = setup() } })
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
    try {
      assert.equal(query(port), undefined)
      assert.equal(await ready.promise, 'openai-route-proxy: listening on loopback')
      assert.equal(query(port + 1), undefined)
      assert.deepEqual(query(port), enabled ? { host: '127.0.0.1', port: 8123 } : undefined)
      diagnostics.publish(Object.freeze({ port }))
    } finally {
      dispose()
    }
    assert.equal(query(port), undefined)
    assert.equal(diagnostics.hasSubscribers, initial)
  }
})
