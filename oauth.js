import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'

/**
 * OpenAI Sign in with ChatGPT for open-source apps.
 *
 * This implements the authorization and token-exchange steps in the plugin because
 * pi-ai 1.11.0 discards the issued client_id whenever the first code exchange
 * fails. OpenAI's SIWC contract requires saving that client_id before the exchange
 * and, on invalid_grant, retrying with a fresh authorization that uses it.
 */
export const SIWC_OAUTH = Object.freeze({
  authorizeUrl: 'https://auth.openai.com/api/accounts/authorize',
  tokenUrl: 'https://auth.openai.com/api/accounts/oauth/token',
  resource: 'https://api.openai.com/v1',
  scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
  directScope: 'chatgpt.tokens.use.direct',
  dynamicClientId: 'dynamic_agent_client',
  callbackHost: '127.0.0.1',
  callbackPort: 1455,
  callbackPath: '/auth/callback',
  registrationKey: 'openai-siwc/registration',
  agentName: 'DeepSeek Harness',
  expiryMarginMs: 3 * 60 * 1000,
})

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function randomToken() {
  return randomBytes(32).toString('base64url')
}

function createPkce() {
  const verifier = randomToken()
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

function agentHostId(deviceId) {
  if (!UUID_PATTERN.test(deviceId ?? '')) {
    throw new Error('Sign in with ChatGPT requires a valid installation ID')
  }
  return `urn:uuid:${deviceId.toLowerCase()}`
}

function assertIssuedClientId(value) {
  if (typeof value !== 'string') throw new Error('OpenAI OAuth registration did not return an issued client ID')
  const clientId = value.trim()
  if (clientId.length === 0 || clientId === SIWC_OAUTH.dynamicClientId) {
    throw new Error('OpenAI OAuth registration did not return an issued client ID')
  }
  return clientId
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function htmlPage(title, paragraphs) {
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<title>${escapeHtml(title)}</title></head>`
    + '<body style="font-family:system-ui,-apple-system,\'Segoe UI\',sans-serif;max-width:620px;margin:48px auto;padding:0 20px;line-height:1.65;color:#222">'
    + `<h2>${escapeHtml(title)}</h2>`
    + paragraphs.map(text => `<p>${escapeHtml(text)}</p>`).join('')
    + '</body></html>'
}

function sendHtml(response, status, body) {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'close',
  })
  response.end(body)
}

function authorizationSuccessPage() {
  return htmlPage('授权已收到', [
    '请返回 DeepSeek Harness 完成登录。',
    '如果 DSH 页面提示需要重新授权，请在该页面打开新的登录链接；不要重复打开或提交这个旧的回调地址。',
    'Authorization received. Return to DeepSeek Harness to finish signing in.',
  ])
}

function authorizationErrorPage(message) {
  return htmlPage('登录没有完成', [
    String(message),
    '请返回 DeepSeek Harness，重新点击“使用 ChatGPT 登录”发起新的授权。不要复用旧的回调地址。',
  ])
}

function readState(url) {
  const state = url.searchParams.get('state')
  if (!state) throw new Error('Missing OAuth state')
  return state
}

function parseCallbackUrl(url, expectedState, dynamic, expectedClientId) {
  if (readState(url) !== expectedState) throw new Error('OAuth state mismatch')
  const oauthError = url.searchParams.get('error')
  if (oauthError) throw new Error(`ChatGPT authorization failed: ${oauthError}`)
  const code = url.searchParams.get('code')
  if (!code) throw new Error('Missing authorization code')
  const callbackClientId = url.searchParams.get('client_id')?.trim()
  if (dynamic) {
    return { code, issuedClientId: assertIssuedClientId(callbackClientId) }
  }
  if (callbackClientId !== undefined && callbackClientId !== '' && callbackClientId !== expectedClientId) {
    throw new Error('OpenAI returned a different client ID for this registration')
  }
  return { code, issuedClientId: undefined }
}

function parseManualInput(input, redirectUri, expectedState, dynamic, expectedClientId) {
  let url
  try {
    url = new URL(String(input ?? '').trim())
  } catch {
    throw new Error('Paste the full callback URL from the browser')
  }
  const expected = new URL(redirectUri)
  if (url.origin !== expected.origin || url.pathname !== expected.pathname) {
    throw new Error(`The pasted callback URL must start with ${expected.origin}${expected.pathname}`)
  }
  return parseCallbackUrl(url, expectedState, dynamic, expectedClientId)
}

function startCallbackServer({ host, port, callbackPath, expectedState, dynamic, expectedClientId }) {
  return new Promise((resolveStart, rejectStart) => {
    let resolveResult
    let rejectResult
    const result = new Promise((resolve, reject) => {
      resolveResult = resolve
      rejectResult = reject
    })
    let settled = false
    const server = http.createServer((request, response) => {
      let url
      try {
        url = new URL(request.url ?? '', 'http://127.0.0.1')
      } catch {
        sendHtml(response, 400, authorizationErrorPage('登录回调地址无效。'))
        return
      }
      if (url.pathname !== callbackPath) {
        sendHtml(response, 404, authorizationErrorPage('登录回调路径不正确。'))
        return
      }
      let state
      try {
        state = readState(url)
      } catch {
        sendHtml(response, 400, authorizationErrorPage('登录回调缺少 state。'))
        return
      }
      if (state !== expectedState) {
        // A stale tab or an earlier attempt on the same port must not end this attempt.
        sendHtml(response, 400, authorizationErrorPage('登录回调已失效，请回到 DSH 打开最新的登录链接。'))
        return
      }
      if (settled) {
        sendHtml(response, 409, authorizationErrorPage('这次登录的回调已经处理过了。'))
        return
      }
      let authorization
      try {
        authorization = parseCallbackUrl(url, expectedState, dynamic, expectedClientId)
      } catch (error) {
        settled = true
        sendHtml(response, 400, authorizationErrorPage(error instanceof Error ? error.message : '登录回调无效。'))
        rejectResult(error)
        return
      }
      settled = true
      sendHtml(response, 200, authorizationSuccessPage())
      resolveResult(authorization)
    })
    const onStartError = error => {
      if (error.code === 'EADDRINUSE') {
        rejectStart(new Error(
          `Port ${port} is in use, probably by an unfinished login in another window or by the Codex CLI. Cancel that login and try again.`,
        ))
        return
      }
      rejectStart(error)
    }
    server.once('error', onStartError)
    server.listen(port, host, () => {
      server.removeListener('error', onStartError)
      server.on('error', rejectResult)
      resolveStart({ server, result, port: server.address().port })
    })
  })
}

function abortReason(signal) {
  return signal.reason instanceof Error ? signal.reason : new Error('Login was cancelled')
}

async function runAuthorizationAttempt({
  interaction,
  host,
  port,
  callbackPath,
  authorizeUrl,
  resource,
  scope,
  agentName,
  hostId,
  dynamic,
  expectedClientId,
  retry,
}) {
  const state = randomToken()
  const nonce = randomToken()
  const { verifier, challenge } = createPkce()
  const callback = await startCallbackServer({
    host,
    port,
    callbackPath,
    expectedState: state,
    dynamic,
    expectedClientId,
  })
  const redirectUri = `http://${host}:${callback.port}${callbackPath}`
  const manualAbort = new AbortController()
  let onAbort
  let cleanupPromise

  const cleanup = () => {
    if (cleanupPromise !== undefined) return cleanupPromise
    manualAbort.abort()
    if (onAbort !== undefined) interaction.signal.removeEventListener('abort', onAbort)
    cleanupPromise = new Promise(resolve => {
      if (!callback.server.listening) {
        resolve()
        return
      }
      callback.server.close(() => resolve())
      // A browser may keep a keep-alive socket open. The authorization page has already been sent,
      // so dropping remaining sockets lets a retry reuse the fixed callback port immediately.
      callback.server.closeAllConnections?.()
    })
    return cleanupPromise
  }

  try {
    const authorizationUrl = new URL(authorizeUrl)
    authorizationUrl.search = new URLSearchParams({
      response_type: 'code',
      client_id: dynamic ? SIWC_OAUTH.dynamicClientId : expectedClientId,
      ...dynamic ? { agent_name_hint: agentName } : {},
      ext_agent_host_id: hostId,
      redirect_uri: redirectUri,
      resource,
      scope,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      nonce,
    }).toString()
    const aborted = new Promise((_, reject) => {
      onAbort = () => reject(abortReason(interaction.signal))
      if (interaction.signal.aborted) onAbort()
      else interaction.signal.addEventListener('abort', onAbort, { once: true })
    })
    const promptSignal = AbortSignal.any([manualAbort.signal, interaction.signal])
    const manual = Promise.resolve()
      .then(() => interaction.prompt({
        type: 'manual_code',
        message: 'Complete login in your browser, or paste the final redirect URL here:',
        placeholder: redirectUri,
        signal: promptSignal,
      }))
      .then(input => parseManualInput(input, redirectUri, state, dynamic, expectedClientId))
    // A losing branch may reject after the callback/abort wins; the race owns the result.
    manual.catch(() => {})
    interaction.notify({
      type: 'auth_url',
      url: authorizationUrl.toString(),
      instructions: retry
        ? 'OpenAI needs a fresh authorization step. Open the new sign-in link and complete it again; the previous link and callback cannot be reused.'
        : 'Complete sign-in in your browser. If the callback does not complete, paste the final redirect URL here.',
    })
    const result = await Promise.race([callback.result, manual, aborted])
    manualAbort.abort()
    return { result, verifier, redirectUri, cleanup }
  } catch (error) {
    await cleanup()
    throw error
  }
}

class TokenRequestError extends Error {
  constructor(message, status, errorCode) {
    super(message)
    this.name = 'TokenRequestError'
    this.status = status
    this.errorCode = errorCode
  }
}

async function requestToken(fetchImpl, tokenUrl, params, signal) {
  const response = await fetchImpl(tokenUrl, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: params,
    signal,
  })
  const body = await response.text().catch(() => '')
  if (!response.ok) {
    let code
    let description
    try {
      const parsed = JSON.parse(body)
      if (typeof parsed?.error === 'string') code = parsed.error
      if (typeof parsed?.error_description === 'string') description = parsed.error_description
    } catch {
      // Fall through to a bounded plain-text detail.
    }
    let detail
    if (code !== undefined) {
      detail = JSON.stringify({
        error: code,
        ...description === undefined ? {} : { error_description: description.slice(0, 300) },
      })
    } else {
      detail = body.slice(0, 1000) || response.statusText
    }
    throw new TokenRequestError(
      `OpenAI OAuth token request failed (${response.status}): ${detail}`,
      response.status,
      code,
    )
  }
  try {
    const token = JSON.parse(body)
    if (typeof token !== 'object' || token === null || Array.isArray(token)) {
      throw new Error('OpenAI OAuth token response must be an object')
    }
    return token
  } catch (error) {
    if (error instanceof Error && error.message === 'OpenAI OAuth token response must be an object') throw error
    throw new Error('OpenAI OAuth token response was not valid JSON')
  }
}

function requireTokenString(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`OpenAI OAuth token response has invalid ${field}`)
  }
  return value
}

function credentialFromTokenResponse(token, clientId, now, expiryMarginMs) {
  const access = requireTokenString(token.access_token, 'access_token')
  const refresh = requireTokenString(token.refresh_token, 'refresh_token')
  requireTokenString(token.id_token, 'id_token')
  if (typeof token.expires_in !== 'number' || !Number.isFinite(token.expires_in) || token.expires_in <= 0) {
    throw new Error('OpenAI OAuth token response has invalid expires_in')
  }
  if (typeof token.scope !== 'string') throw new Error('OpenAI OAuth token response has invalid scope')
  const scopes = token.scope.trim().split(/\s+/).filter(Boolean)
  if (!scopes.includes(SIWC_OAUTH.directScope)) {
    throw new Error(`OpenAI OAuth grant did not include ${SIWC_OAUTH.directScope}`)
  }
  return {
    type: 'oauth',
    access,
    refresh,
    expires: now() + token.expires_in * 1000 - expiryMarginMs,
    clientId,
    scopes,
  }
}

async function exchangeAuthorizationCode({
  code,
  verifier,
  clientId,
  redirectUri,
  fetchImpl,
  tokenUrl,
  resource,
  now,
  expiryMarginMs,
  signal,
}) {
  const token = await requestToken(fetchImpl, tokenUrl, new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    resource,
  }), signal)
  return credentialFromTokenResponse(token, clientId, now, expiryMarginMs)
}

async function readRegistration(ctx, registrationKey) {
  const record = await ctx.credentials.readRecord(registrationKey)
  if (record?.kind !== 'grant' || typeof record.payload?.clientId !== 'string') return undefined
  const clientId = record.payload.clientId.trim()
  return clientId.length === 0 || clientId === SIWC_OAUTH.dynamicClientId ? undefined : clientId
}

async function saveRegistration(ctx, registrationKey, clientId) {
  const issued = assertIssuedClientId(clientId)
  const stored = await ctx.credentials.modifyRecord(registrationKey, async current => {
    if (current?.kind === 'grant' && current.payload?.clientId === issued) return current
    return { kind: 'grant', payload: { clientId: issued } }
  })
  if (stored?.kind !== 'grant' || stored.payload?.clientId !== issued) {
    throw new Error('Could not persist the OpenAI OAuth registration client ID')
  }
  return issued
}

/**
 * Create the OAuth login operation used by pi-ai's Models.login credential-save path.
 * Only the SIWC registration and authorization-code exchange are replaced; refresh and
 * conversion to API auth still use pi-ai's OpenAI provider implementation.
 */
export function createSiwcOAuthLogin(ctx, options = {}) {
  const {
    authorizeUrl = SIWC_OAUTH.authorizeUrl,
    tokenUrl = SIWC_OAUTH.tokenUrl,
    resource = SIWC_OAUTH.resource,
    scope = SIWC_OAUTH.scope,
    callbackHost = SIWC_OAUTH.callbackHost,
    callbackPort = SIWC_OAUTH.callbackPort,
    callbackPath = SIWC_OAUTH.callbackPath,
    registrationKey = SIWC_OAUTH.registrationKey,
    fetchImpl = globalThis.fetch,
    now = () => Date.now(),
    expiryMarginMs = SIWC_OAUTH.expiryMarginMs,
  } = options
  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required for OpenAI sign-in')

  return async function login(interaction, loginOptions) {
    if (interaction.signal.aborted) throw abortReason(interaction.signal)
    const hostId = agentHostId(loginOptions?.getDeviceId?.())
    const agentName = loginOptions?.agentName ?? SIWC_OAUTH.agentName
    let clientId = await readRegistration(ctx, registrationKey)
    let dynamic = clientId === undefined

    for (let attempt = 0; attempt < 2; attempt++) {
      if (interaction.signal.aborted) throw abortReason(interaction.signal)
      const prepared = await runAuthorizationAttempt({
        interaction,
        host: callbackHost,
        port: callbackPort,
        callbackPath,
        authorizeUrl,
        resource,
        scope,
        agentName,
        hostId,
        dynamic,
        expectedClientId: clientId,
        retry: attempt > 0,
      })
      try {
        if (dynamic) {
          clientId = await saveRegistration(ctx, registrationKey, prepared.result.issuedClientId)
          dynamic = false
        }
        try {
          return await exchangeAuthorizationCode({
            code: prepared.result.code,
            verifier: prepared.verifier,
            clientId,
            redirectUri: prepared.redirectUri,
            fetchImpl,
            tokenUrl,
            resource,
            now,
            expiryMarginMs,
            signal: interaction.signal,
          })
        } catch (error) {
          if (error instanceof TokenRequestError && error.errorCode === 'invalid_grant' && attempt === 0) {
            interaction.notify({
              type: 'progress',
              message: 'OpenAI requires a fresh authorization step. Use the new sign-in link that appears next; the previous link and callback cannot be reused.',
            })
            continue
          }
          throw error
        }
      } finally {
        await prepared.cleanup()
      }
    }
    throw new Error('OpenAI sign-in did not complete')
  }
}
