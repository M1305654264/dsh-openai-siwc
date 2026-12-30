import { randomUUID } from 'node:crypto'
import { createModels } from '@earendil-works/pi-ai/models'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import { createSiwcOAuthLogin, SIWC_OAUTH } from './oauth.js'
import { createDiagnostics } from './network.js'

const PROVIDER_ID = 'openai'
const PROVIDER_ENTRY_ID = 'llm-pi-ai'
const AGENT_NAME = 'DeepSeek Harness'
const INSTALLATION_KEY = credentialKey('openai-siwc', 'installation')
const OPENAI_KEY = credentialKey('llm-pi-ai', PROVIDER_ID)
const REGISTRATION_KEY = SIWC_OAUTH.registrationKey
const ROUTE_PREFIX = '/api/dsh-openai-siwc'
const MAX_BODY_BYTES = 64 * 1024
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function isOfficialOpenAIEndpoint(value) {
  if (value === undefined) return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname === 'api.openai.com'
      && (url.port === '' || url.port === '443') && url.pathname.replace(/\/+$/, '') === '/v1'
      && url.search === '' && url.hash === '' && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

function safeMessage(error) {
  const text = error instanceof Error ? error.message : String(error)
  return text
    .replace(/([?&](?:code|token|access_token|refresh_token|id_token|client_secret)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/\b[A-Za-z0-9_-]{96,}\b/g, '[redacted]')
    .slice(0, 2000)
}

function json(response, status, value) {
  response.statusCode = status
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.setHeader('cache-control', 'no-store')
  response.end(JSON.stringify(value))
}

async function readJson(request) {
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('Request body is too large')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') return {}
  return JSON.parse(text)
}

function relayPrompt(prompt) {
  if (prompt.type === 'manual_code' || prompt.type === 'text' || prompt.type === 'secret') {
    return {
      kind: prompt.type === 'secret' ? 'secret' : 'text',
      message: prompt.message,
      ...prompt.placeholder === undefined ? {} : { placeholder: prompt.placeholder },
    }
  }
  if (prompt.type === 'select') {
    return { kind: 'select', message: prompt.message, options: prompt.options }
  }
  return { kind: 'text', message: String(prompt.message ?? 'Continue sign-in') }
}

function toPiCredential(record) {
  if (record === undefined) return undefined
  if (record.kind === 'api-key') {
    return { type: 'api_key', ...record.key === undefined ? {} : { key: record.key }, ...record.env === undefined ? {} : { env: { ...record.env } } }
  }
  return record.payload
}

function toRecord(credential) {
  if (credential.type === 'api_key') {
    return { kind: 'api-key', ...credential.key === undefined ? {} : { key: credential.key }, ...credential.env === undefined ? {} : { env: { ...credential.env } } }
  }
  return { kind: 'grant', payload: JSON.parse(JSON.stringify(credential)) }
}

/** DSH credential-store adapter used by pi-ai login and its refresh path. */
export function createCredentialStore(ctx) {
  return {
    async read(providerId) {
      return toPiCredential(await ctx.credentials.readRecord(credentialKey('llm-pi-ai', providerId)))
    },
    async list() {
      const stored = await ctx.credentials.listRecords()
      return stored
        .filter(entry => entry.key.startsWith('llm-pi-ai/'))
        .map(entry => ({ providerId: entry.key.slice('llm-pi-ai/'.length), type: entry.kind === 'api-key' ? 'api_key' : 'oauth' }))
    },
    async modify(providerId, mutate) {
      const stored = await ctx.credentials.modifyRecord(credentialKey('llm-pi-ai', providerId), async current => {
        const next = await mutate(toPiCredential(current))
        return next === undefined ? undefined : toRecord(next)
      })
      return toPiCredential(stored)
    },
    async delete(providerId) {
      await ctx.credentials.deleteRecord(credentialKey('llm-pi-ai', providerId))
    },
  }
}

/**
 * Run the SIWC flow against DSH's existing OpenAI credential record.
 *
 * pi-ai 1.11.0 always registers a new dynamic client and discards the issued client ID
 * when the first code exchange fails. OpenAI's SIWC recovery contract requires saving
 * that ID before the exchange and retrying with it, so the plugin replaces only the
 * OAuth login step while still using pi-ai to commit the credential and refresh it.
 */
export async function loginOpenAI(ctx, session, deviceId, modelsFactory = createModels) {
  const models = modelsFactory({
    credentials: createCredentialStore(ctx),
  })
  const provider = openaiProvider()
  provider.auth.oauth.login = createSiwcOAuthLogin(ctx)
  models.setProvider(provider)
  await models.login(PROVIDER_ID, 'oauth', {
    signal: session.signal,
    notify: event => session.notify({
      message: event.instructions ?? event.message ?? 'Continue sign-in in your browser.',
      ...event.url === undefined ? {} : { url: event.url },
      ...event.links?.[0]?.url === undefined ? {} : { url: event.links[0].url },
      ...event.userCode === undefined ? {} : { code: event.userCode },
    }),
    prompt: prompt => session.prompt(relayPrompt(prompt)),
  }, {
    getDeviceId: () => deviceId,
    agentName: AGENT_NAME,
  })
}

export class SiwcController {
  constructor(ctx, options = {}) {
    this.ctx = ctx
    this.login = options.login ?? ((session, deviceId) => loginOpenAI(ctx, session, deviceId))
    this.loginState = { phase: 'idle', notice: undefined, prompt: undefined, error: undefined }
    this.pendingPrompt = undefined
    this.attempt = undefined
    this.disposed = false
  }

  async ensureDeviceId() {
    const stored = await this.ctx.credentials.modifyRecord(INSTALLATION_KEY, async current => {
      if (current?.kind === 'grant' && UUID_PATTERN.test(current.payload?.deviceId ?? '')) return current
      return { kind: 'grant', payload: { deviceId: randomUUID() } }
    })
    const deviceId = stored?.kind === 'grant' ? stored.payload?.deviceId : undefined
    if (!UUID_PATTERN.test(deviceId ?? '')) throw new Error('Could not persist the SIWC installation ID')
    return deviceId
  }

  reviewOpenAIRoute() {
    const editor = this.ctx.get('configEditor')
    if (editor === undefined) return { exists: false, problem: 'Cannot verify the OpenAI route because profile editing is unavailable' }
    const entry = editor.entries().find(candidate => candidate.options?.id === PROVIDER_ENTRY_ID)
    if (entry === undefined) return { exists: false, problem: 'Cannot verify the OpenAI route because llm-pi-ai is unavailable' }
    const config = entry.options?.config ?? {}
    const providers = config.providers !== null && typeof config.providers === 'object' && !Array.isArray(config.providers)
      ? config.providers
      : {}
    const profile = providers[PROVIDER_ID]
    if (profile === undefined) return { exists: false, problem: undefined }
    const problems = []
    if (profile.apiKeyEnv !== undefined) problems.push('apiKeyEnv overrides OAuth credentials')
    if (profile.api !== undefined && profile.api !== 'openai-responses') problems.push('only openai-responses is supported')
    if (!isOfficialOpenAIEndpoint(profile.baseURL)) problems.push('only https://api.openai.com/v1 is allowed for OAuth tokens')
    if (profile.headers !== null && typeof profile.headers === 'object'
      && Object.keys(profile.headers).some(name => name.toLowerCase() === 'authorization')) {
      problems.push('an Authorization header would override the OAuth credential')
    }
    return { exists: true, problem: problems.length === 0 ? undefined : problems.join('; ') }
  }

  async status() {
    const [record, registration, review] = await Promise.all([
      this.ctx.credentials.readRecord(OPENAI_KEY),
      this.ctx.credentials.readRecord(REGISTRATION_KEY),
      Promise.resolve(this.reviewOpenAIRoute()),
    ])
    const routes = this.ctx.get('llm')?.listProviders?.() ?? []
    return {
      connected: record?.kind === 'grant',
      credentialConflict: record !== undefined && record.kind !== 'grant',
      routeActive: review.problem === undefined && routes.some(route => route.id === PROVIDER_ID),
      routeProblem: review.problem,
      hasRegistration: registration?.kind === 'grant'
        && typeof registration.payload?.clientId === 'string'
        && registration.payload.clientId.length > 0,
      inFlight: this.attempt !== undefined,
      login: {
        phase: this.loginState.phase,
        ...this.loginState.notice === undefined ? {} : { notice: this.loginState.notice },
        ...this.loginState.prompt === undefined ? {} : { prompt: this.publicPrompt(this.loginState.prompt) },
        ...this.loginState.error === undefined ? {} : { error: this.loginState.error },
      },
    }
  }

  publicPrompt(prompt) {
    return {
      id: prompt.id,
      kind: prompt.kind,
      message: prompt.message,
      ...prompt.placeholder === undefined ? {} : { placeholder: prompt.placeholder },
      ...prompt.options === undefined ? {} : { options: prompt.options },
    }
  }

  async start() {
    if (this.disposed) throw new Error('The SIWC plugin is not active')
    if (this.attempt !== undefined) return { started: false, reason: 'already-running' }
    const route = this.reviewOpenAIRoute()
    if (route.problem !== undefined) throw new Error(`OpenAI sign-in is blocked: ${route.problem}`)
    const existing = await this.ctx.credentials.readRecord(OPENAI_KEY)
    if (existing !== undefined) {
      throw new Error('An OpenAI credential already exists. This plugin will not overwrite it; back it up and remove it explicitly before signing in again.')
    }
    this.clearPrompt(new Error('A newer login replaced this prompt'))
    this.loginState = { phase: 'waiting', notice: undefined, prompt: undefined, error: undefined }
    const abort = new AbortController()
    this.abortController = abort
    const session = {
      signal: abort.signal,
      notify: notice => this.notify(notice),
      prompt: prompt => this.ask(prompt, abort.signal),
    }
    this.attempt = (async () => {
      try {
        const deviceId = await this.ensureDeviceId()
        abort.signal.throwIfAborted()
        await this.login(session, deviceId)
        const record = await this.ctx.credentials.describeRecord(OPENAI_KEY)
        if (record.configured !== true || record.kind !== 'grant') {
          throw new Error('The OpenAI OAuth credential was not committed to the DSH credential store')
        }
        this.loginState.phase = 'success'
        this.loginState.error = undefined
        this.loginState.notice = undefined
        this.clearPrompt(new Error('Login ended'))
        return { status: 'authorized' }
      } catch (error) {
        const cancelled = abort.signal.aborted
        this.loginState.phase = cancelled ? 'cancelled' : 'error'
        this.loginState.error = cancelled ? undefined : safeMessage(error)
        if (cancelled) this.loginState.notice = undefined
        this.clearPrompt(new Error(cancelled ? 'Login was cancelled' : 'Login failed'))
        if (cancelled) return { status: 'cancelled' }
        throw error
      } finally {
        this.attempt = undefined
        if (this.abortController === abort) this.abortController = undefined
      }
    })()
    // The route returns immediately; the settings page watches the flow through status().
    this.attempt.catch(() => {})
    return { started: true }
  }

  notify(notice) {
    if (this.disposed) return
    this.loginState.notice = {
      message: String(notice.message ?? 'Continue sign-in in your browser.'),
      ...notice.url === undefined ? {} : { url: notice.url },
      ...notice.code === undefined ? {} : { code: notice.code },
    }
  }

  ask(prompt, loginSignal) {
    if (this.disposed) return Promise.reject(new Error('The SIWC plugin is not active'))
    if (prompt.kind === 'select') {
      return Promise.reject(new Error('Select prompts are not supported by this settings page'))
    }
    this.clearPrompt(new Error('The previous prompt was replaced'))
    return new Promise((resolve, reject) => {
      const pending = {
        id: randomUUID(),
        kind: prompt.kind,
        message: prompt.message,
        placeholder: prompt.placeholder,
        options: prompt.options,
        resolve,
        reject,
        signal: prompt.signal,
        loginSignal,
        abort: undefined,
      }
      this.pendingPrompt = pending
      this.loginState.prompt = pending
      const onLoginAbort = () => {
        if (this.pendingPrompt === pending) this.clearPrompt(new Error('Login was cancelled'))
      }
      pending.onLoginAbort = onLoginAbort
      if (loginSignal.aborted) onLoginAbort()
      else loginSignal.addEventListener('abort', onLoginAbort, { once: true })
      if (prompt.signal !== undefined) {
        pending.abort = () => {
          if (this.pendingPrompt !== pending) return
          this.clearPrompt(new Error('The prompt was withdrawn by the login flow'))
        }
        if (prompt.signal.aborted) pending.abort()
        else prompt.signal.addEventListener('abort', pending.abort, { once: true })
      }
    })
  }

  answer(id, value) {
    const pending = this.pendingPrompt
    if (pending === undefined || pending.id !== id) throw new Error('This login prompt is no longer active')
    if (typeof value !== 'string' || value.trim() === '') throw new Error('Enter the callback URL or authorization code')
    this.clearPrompt(undefined)
    pending.resolve(value.trim())
    return { answered: true }
  }

  clearPrompt(reason) {
    const pending = this.pendingPrompt
    this.pendingPrompt = undefined
    this.loginState.prompt = undefined
    if (pending === undefined) return
    if (pending.signal !== undefined && pending.abort !== undefined) {
      pending.signal.removeEventListener('abort', pending.abort)
    }
    if (pending.onLoginAbort !== undefined) pending.loginSignal?.removeEventListener?.('abort', pending.onLoginAbort)
    if (reason !== undefined) pending.reject(reason)
  }

  cancel() {
    this.abortController?.abort()
    this.clearPrompt(new Error('Login was cancelled'))
    return { cancelled: true }
  }

  async logout() {
    if (this.attempt !== undefined) throw new Error('Cancel the active login before signing out')
    const record = await this.ctx.credentials.readRecord(OPENAI_KEY)
    if (record !== undefined && record.kind !== 'grant') {
      throw new Error('This plugin will not delete an OpenAI API key. Remove it through the OpenAI provider settings instead.')
    }
    this.cancel()
    await this.ctx.credentials.deleteRecord(OPENAI_KEY)
    this.loginState = { phase: 'idle', notice: undefined, prompt: undefined, error: undefined }
    return { signedOut: true, serverRevoked: false }
  }

  /**
   * Remove only the OpenAI OAuth client registration. A client ID is bound to the
   * ChatGPT account/workspace that registered it, so switching accounts or buying
   * Plus in a different workspace requires a fresh registration.
   */
  async resetRegistration() {
    if (this.disposed) throw new Error('The SIWC plugin is not active')
    const activeLogin = this.attempt
    if (activeLogin !== undefined) {
      this.cancel()
      await activeLogin.catch(() => {})
    }
    if (this.attempt !== undefined) throw new Error('The active login did not stop before resetting the app registration')
    const record = await this.ctx.credentials.readRecord(OPENAI_KEY)
    if (record?.kind === 'grant') {
      throw new Error('Delete the saved ChatGPT grant before resetting the app registration')
    }
    this.cancel()
    await this.ctx.credentials.deleteRecord(REGISTRATION_KEY)
    this.loginState = { phase: 'idle', notice: undefined, prompt: undefined, error: undefined }
    return { registrationReset: true }
  }

  async configureOpenAI() {
    const editor = this.ctx.get('configEditor')
    if (editor === undefined) throw new Error('This profile does not allow editing provider configuration')
    const entry = editor.entries().find(candidate => candidate.options?.id === PROVIDER_ENTRY_ID)
    if (entry === undefined) throw new Error('The existing llm-pi-ai provider entry is unavailable')
    const review = this.reviewOpenAIRoute()
    if (review.problem !== undefined) throw new Error(`OpenAI route configuration is unsafe: ${review.problem}`)
    if (review.exists) return { configured: true }
    await editor.edit(entry, current => {
      const providers = current.providers !== null && typeof current.providers === 'object' && !Array.isArray(current.providers)
        ? current.providers
        : {}
      return { ...current, providers: { ...providers, [PROVIDER_ID]: {} } }
    })
    return { configured: true }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.cancel()
  }
}

function route(ctx, controller, path, method, action) {
  return ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/${path}`,
    handler: async (request, response) => {
      try {
        if (request.method !== method) {
          json(response, 405, { ok: false, error: { message: `Expected ${method}` } })
          return
        }
        const input = method === 'GET' ? {} : await readJson(request)
        const value = await action(input, response)
        json(response, 200, { ok: true, value })
      } catch (error) {
        json(response, 400, { ok: false, error: { message: safeMessage(error) } })
      }
    },
  })
}

export const inject = ['credentials', 'webServer']

export function apply(ctx) {
  const controller = new SiwcController(ctx)
  ctx.effect(() => {
    const diagnostics = createDiagnostics(async url => {
      const { proxyRouteFor } = await import('@deepseek-ai/dsh-http-proxy')
      return proxyRouteFor(url)
    })
    const disposers = [
      route(ctx, controller, 'network', 'POST', (_, response) => diagnostics.sample(response)),
      route(ctx, controller, 'status', 'GET', () => controller.status()),
      route(ctx, controller, 'login', 'POST', () => controller.start()),
      route(ctx, controller, 'answer', 'POST', input => controller.answer(input.id, input.value)),
      route(ctx, controller, 'cancel', 'POST', () => controller.cancel()),
      route(ctx, controller, 'logout', 'POST', () => controller.logout()),
      route(ctx, controller, 'reset-registration', 'POST', () => controller.resetRegistration()),
      route(ctx, controller, 'configure-openai', 'POST', () => controller.configureOpenAI()),
    ]
    return () => {
      diagnostics.dispose()
      for (const dispose of disposers) dispose()
      controller.dispose()
    }
  }, 'dsh-openai-siwc: authorization and settings routes')
}
