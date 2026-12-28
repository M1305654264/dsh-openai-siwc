import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import http from 'node:http'
import { createSiwcOAuthLogin, SIWC_OAUTH } from '../oauth.js'
import { createContext, test, waitFor } from './helpers.js'

const DEVICE_ID = '123e4567-e89b-42d3-a456-426614174000'
const HOST_ID = `urn:uuid:${DEVICE_ID}`
const ISSUED_CLIENT_ID = 'oaiapp_test_registration'
const DIRECT_SCOPE = SIWC_OAUTH.directScope

function pkceChallenge(verifier) {
  return createHash('sha256').update(verifier).digest('base64url')
}

function tokenResponse(extra = {}) {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    id_token: 'header.payload.signature',
    expires_in: 3600,
    scope: `openid profile email offline_access resource.invoke ${DIRECT_SCOPE}`,
    ...extra,
  }
}

function startTokenServer(respond) {
  const requests = []
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (request, response) => {
      try {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
        const index = requests.length
        requests.push(params)
        const reply = await respond({ index, params })
        response.writeHead(reply.status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(reply.body))
      } catch (error) {
        response.writeHead(500, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: 'test_server_failure', message: String(error) }))
      }
    })
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        requests,
        url: `http://127.0.0.1:${server.address().port}/api/accounts/oauth/token`,
      })
    })
  })
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('end', () => resolve({
        status: response.statusCode,
        body: Buffer.concat(chunks).toString('utf8'),
      }))
    })
    request.on('error', reject)
  })
}

function createInteraction(signal) {
  const notices = []
  let pendingPrompt
  return {
    signal,
    notices,
    notify(event) {
      notices.push(event)
    },
    prompt(prompt) {
      return new Promise((resolve, reject) => {
        pendingPrompt = { resolve, reject }
        const onAbort = () => reject(new Error('Prompt aborted'))
        if (prompt.signal.aborted) onAbort()
        else prompt.signal.addEventListener('abort', onAbort, { once: true })
      })
    },
    reply(value) {
      pendingPrompt?.resolve(value)
    },
  }
}

function authUrls(interaction) {
  return interaction.notices.filter(event => event.type === 'auth_url').map(event => new URL(event.url))
}

function callbackUrl(redirectUri, state, code, clientId) {
  const url = new URL(redirectUri)
  url.searchParams.set('code', code)
  url.searchParams.set('state', state)
  if (clientId !== undefined) url.searchParams.set('client_id', clientId)
  return url
}

async function stop(server) {
  server.closeAllConnections?.()
  await new Promise(resolve => server.close(() => resolve()))
}

test('first registration saves the issued client ID, then recovers invalid_grant with a fresh authorization', async () => {
  const ctx = createContext()
  let registrationAtFirstExchange
  const tokenServer = await startTokenServer(({ index }) => {
    if (index === 0) {
      registrationAtFirstExchange = ctx.records.get(SIWC_OAUTH.registrationKey)?.payload?.clientId
      return { status: 400, body: { error: 'invalid_grant' } }
    }
    if (index === 1) return { status: 200, body: tokenResponse() }
    return { status: 500, body: { error: 'unexpected_request' } }
  })
  const interaction = createInteraction(new AbortController().signal)
  const login = createSiwcOAuthLogin(ctx, { callbackPort: 0, tokenUrl: tokenServer.url, now: () => 1_000_000 })
  const loginPromise = login(interaction, { getDeviceId: () => DEVICE_ID, agentName: 'DeepSeek Harness' })
  loginPromise.catch(() => {})

  try {
    await waitFor(() => authUrls(interaction).length >= 1)
    const first = authUrls(interaction)[0]
    const firstUrl = new URL(first)
    assert.equal(firstUrl.searchParams.get('client_id'), 'dynamic_agent_client')
    assert.equal(firstUrl.searchParams.get('agent_name_hint'), 'DeepSeek Harness')
    assert.equal(firstUrl.searchParams.get('ext_agent_host_id'), HOST_ID)
    assert.equal(firstUrl.searchParams.get('code_challenge_method'), 'S256')
    assert.match(firstUrl.searchParams.get('scope'), new RegExp(DIRECT_SCOPE.replaceAll('.', '\\.')))

    const firstCallback = await httpGet(callbackUrl(
      firstUrl.searchParams.get('redirect_uri'),
      firstUrl.searchParams.get('state'),
      'first-code',
      ISSUED_CLIENT_ID,
    ))
    assert.equal(firstCallback.status, 200)
    assert.match(firstCallback.body, /授权已收到/)
    assert.equal(firstCallback.body.includes('test-access-token'), false)

    await waitFor(() => tokenServer.requests.length >= 1)
    assert.equal(registrationAtFirstExchange, ISSUED_CLIENT_ID)
    const firstExchange = tokenServer.requests[0]
    assert.equal(firstExchange.get('grant_type'), 'authorization_code')
    assert.equal(firstExchange.get('client_id'), ISSUED_CLIENT_ID)
    assert.equal(firstExchange.get('code'), 'first-code')
    assert.equal(firstExchange.get('code_verifier') !== '', true)
    assert.equal(pkceChallenge(firstExchange.get('code_verifier')), firstUrl.searchParams.get('code_challenge'))
    assert.equal(firstExchange.get('redirect_uri'), firstUrl.searchParams.get('redirect_uri'))

    await waitFor(() => authUrls(interaction).length >= 2)
    const second = authUrls(interaction)[1]
    const secondUrl = new URL(second)
    assert.equal(secondUrl.searchParams.get('client_id'), ISSUED_CLIENT_ID)
    assert.equal(secondUrl.searchParams.get('agent_name_hint'), null)
    assert.equal(secondUrl.searchParams.get('ext_agent_host_id'), HOST_ID)
    assert.notEqual(secondUrl.searchParams.get('state'), firstUrl.searchParams.get('state'))
    assert.notEqual(secondUrl.searchParams.get('code_challenge'), firstUrl.searchParams.get('code_challenge'))

    const secondCallback = await httpGet(callbackUrl(
      secondUrl.searchParams.get('redirect_uri'),
      secondUrl.searchParams.get('state'),
      'second-code',
    ))
    assert.equal(secondCallback.status, 200)
    const credential = await loginPromise
    assert.deepEqual(tokenServer.requests.map(request => request.get('code')), ['first-code', 'second-code'])
    assert.equal(tokenServer.requests[1].get('client_id'), ISSUED_CLIENT_ID)
    assert.equal(pkceChallenge(tokenServer.requests[1].get('code_verifier')), secondUrl.searchParams.get('code_challenge'))
    assert.equal(tokenServer.requests[1].get('redirect_uri'), secondUrl.searchParams.get('redirect_uri'))
    assert.equal(credential.type, 'oauth')
    assert.equal(credential.access, 'test-access-token')
    assert.equal(credential.refresh, 'test-refresh-token')
    assert.equal(credential.clientId, ISSUED_CLIENT_ID)
    assert.deepEqual(credential.scopes, ['openid', 'profile', 'email', 'offline_access', 'resource.invoke', DIRECT_SCOPE])
    assert.equal(credential.expires, 1_000_000 + 3600_000 - SIWC_OAUTH.expiryMarginMs)
    assert.equal(ctx.records.get(SIWC_OAUTH.registrationKey)?.payload?.clientId, ISSUED_CLIENT_ID)
  } finally {
    await stop(tokenServer.server)
  }
})

test('a later sign-in reuses the saved issued client ID and accepts a returning callback without client_id', async () => {
  const ctx = createContext()
  ctx.records.set(SIWC_OAUTH.registrationKey, { kind: 'grant', payload: { clientId: ISSUED_CLIENT_ID } })
  const tokenServer = await startTokenServer(({ index }) => {
    if (index === 0) return { status: 200, body: tokenResponse() }
    return { status: 500, body: { error: 'unexpected_request' } }
  })
  const interaction = createInteraction(new AbortController().signal)
  const login = createSiwcOAuthLogin(ctx, { callbackPort: 0, tokenUrl: tokenServer.url })
  const loginPromise = login(interaction, { getDeviceId: () => DEVICE_ID, agentName: 'DeepSeek Harness' })
  loginPromise.catch(() => {})

  try {
    await waitFor(() => authUrls(interaction).length >= 1)
    const url = authUrls(interaction)[0]
    assert.equal(url.searchParams.get('client_id'), ISSUED_CLIENT_ID)
    assert.equal(url.searchParams.get('agent_name_hint'), null)
    const callback = await httpGet(callbackUrl(
      url.searchParams.get('redirect_uri'),
      url.searchParams.get('state'),
      'returning-code',
    ))
    assert.equal(callback.status, 200)
    const credential = await loginPromise
    assert.equal(tokenServer.requests.length, 1)
    assert.equal(tokenServer.requests[0].get('client_id'), ISSUED_CLIENT_ID)
    assert.equal(tokenServer.requests[0].get('code'), 'returning-code')
    assert.equal(credential.clientId, ISSUED_CLIENT_ID)
    assert.equal(authUrls(interaction).length, 1)
  } finally {
    await stop(tokenServer.server)
  }
})

test('a manual callback URL can complete the sign-in without a browser callback request', async () => {
  const ctx = createContext()
  const tokenServer = await startTokenServer(() => ({ status: 200, body: tokenResponse() }))
  const interaction = createInteraction(new AbortController().signal)
  const login = createSiwcOAuthLogin(ctx, { callbackPort: 0, tokenUrl: tokenServer.url })
  const loginPromise = login(interaction, { getDeviceId: () => DEVICE_ID, agentName: 'DeepSeek Harness' })
  loginPromise.catch(() => {})

  try {
    await waitFor(() => authUrls(interaction).length >= 1)
    const url = authUrls(interaction)[0]
    interaction.reply(callbackUrl(
      url.searchParams.get('redirect_uri'),
      url.searchParams.get('state'),
      'manual-code',
      ISSUED_CLIENT_ID,
    ).toString())
    const credential = await loginPromise
    assert.equal(credential.access, 'test-access-token')
    assert.equal(tokenServer.requests.length, 1)
    assert.equal(tokenServer.requests[0].get('code'), 'manual-code')
    assert.equal(ctx.records.get(SIWC_OAUTH.registrationKey)?.payload?.clientId, ISSUED_CLIENT_ID)
  } finally {
    await stop(tokenServer.server)
  }
})
