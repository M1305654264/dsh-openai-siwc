import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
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
  const split = createSplitProxy({
    upstream: { host: '127.0.0.1', port: deadPort },
    allowedHosts: parseAllowedHosts('api.openai.test'),
    log: () => {},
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
  } finally {
    await stop(split, splitSockets)
  }
})
