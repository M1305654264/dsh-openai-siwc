import assert from 'node:assert/strict'
import { SiwcController, apply } from '../index.js'
import { SIWC_OAUTH } from '../oauth.js'
import { createContext, grant, INSTALLATION_KEY, OPENAI_KEY, test, waitFor } from './helpers.js'

test('installation ID is a valid stable UUID reused across reads', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx)
  const first = await controller.ensureDeviceId()
  const second = await controller.ensureDeviceId()
  assert.equal(first, second)
  assert.match(first, /^[0-9a-f-]{36}$/)
  assert.equal(ctx.records.get(INSTALLATION_KEY).payload.deviceId, first)
})

test('status finds llm-pi-ai through its Loader options id, not the fiber entry id', async () => {
  const ctx = createContext()
  const [runtimeEntry] = ctx.get('configEditor').entries()
  assert.equal(runtimeEntry.id, 'include:llm-pi-ai')
  assert.equal(runtimeEntry.options.id, 'llm-pi-ai')
  const controller = new SiwcController(ctx)
  const status = await controller.status()
  assert.equal(status.routeProblem, undefined)
  assert.equal(status.routeActive, false)
  await controller.configureOpenAI()
  assert.deepEqual(ctx.config.providers.openai, {})
})

test('manual redirect answer completes login and stores the OpenAI grant without exposing secrets', async () => {
  const ctx = createContext()
  const ids = []
  const controller = new SiwcController(ctx, {
    login: async (session, deviceId) => {
      ids.push(deviceId)
      session.notify({ message: 'Continue in your browser', url: 'https://auth.openai.com/authorize?state=test' })
      const answer = await session.prompt({ kind: 'text', message: 'Paste the final redirect URL', placeholder: 'http://127.0.0.1:1455/auth/callback' })
      assert.equal(answer, 'http://127.0.0.1:1455/auth/callback?code=test-code&state=test-state')
      await ctx.credentials.modifyRecord(OPENAI_KEY, async () => grant())
    },
  })
  await controller.start()
  await waitFor(() => controller.pendingPrompt !== undefined)
  const prompt = controller.pendingPrompt
  const notice = (await controller.status()).login.notice
  assert.equal(notice.url, 'https://auth.openai.com/authorize?state=test')
  controller.answer(prompt.id, ' http://127.0.0.1:1455/auth/callback?code=test-code&state=test-state ')
  const result = await controller.attempt
  assert.equal(result.status, 'authorized')
  const status = await controller.status()
  assert.equal(status.connected, true)
  assert.equal(status.inFlight, false)
  assert.equal(status.login.phase, 'success')
  assert.equal(status.login.notice, undefined)
  assert.equal(JSON.stringify(status).includes('test-access-token'), false)
  assert.equal(ctx.records.get(OPENAI_KEY).payload.access, 'test-access-token')
  assert.equal(ids[0], await controller.ensureDeviceId())
})

test('a second start does not create a parallel login', async () => {
  const ctx = createContext()
  let calls = 0
  const controller = new SiwcController(ctx, {
    login: async session => {
      calls++
      await new Promise(resolve => session.signal.addEventListener('abort', resolve, { once: true }))
    },
  })
  await controller.start()
  assert.equal((await controller.start()).reason, 'already-running')
  await waitFor(() => calls === 1)
  controller.cancel()
  assert.equal((await controller.attempt).status, 'cancelled')
  assert.equal(calls, 1)
  assert.equal((await controller.status()).inFlight, false)
})

test('prompt.signal withdraws only the manual prompt, not the browser login', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx, {
    login: async session => {
      const withdrawal = new AbortController()
      const prompt = session.prompt({ kind: 'text', message: 'Paste redirect', signal: withdrawal.signal })
      withdrawal.abort()
      await assert.rejects(prompt, /withdrawn/)
      await ctx.credentials.modifyRecord(OPENAI_KEY, async () => grant())
    },
  })
  await controller.start()
  assert.equal((await controller.attempt).status, 'authorized')
  assert.equal((await controller.status()).login.prompt, undefined)
})

test('cancel aborts an active login and rejects no secret to the status page', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx, {
    login: async session => {
      await new Promise((resolve, reject) => {
        session.signal.addEventListener('abort', () => reject(new Error('cancelled by user')), { once: true })
      })
    },
  })
  await controller.start()
  controller.cancel()
  assert.equal((await controller.attempt).status, 'cancelled')
  const status = await controller.status()
  assert.equal(status.connected, false)
  assert.equal(status.login.phase, 'cancelled')
})

test('logout removes only the OpenAI record and preserves installation identity', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx)
  const id = await controller.ensureDeviceId()
  await ctx.credentials.modifyRecord(OPENAI_KEY, async () => grant())
  await controller.logout()
  assert.equal(ctx.records.has(OPENAI_KEY), false)
  assert.equal(ctx.records.get(INSTALLATION_KEY).payload.deviceId, id)
  assert.equal((await controller.status()).connected, false)
})

test('logout refuses to race an active login', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx, {
    login: async session => {
      await new Promise(resolve => session.signal.addEventListener('abort', resolve, { once: true }))
    },
  })
  await controller.start()
  await ctx.credentials.modifyRecord(OPENAI_KEY, async () => grant())
  await assert.rejects(controller.logout(), /Cancel the active login/)
  assert.equal(ctx.records.has(OPENAI_KEY), true)
  controller.cancel()
  await controller.attempt
})

test('resetRegistration removes only the app registration and preserves installation identity', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx)
  await controller.ensureDeviceId()
  await ctx.credentials.modifyRecord(SIWC_OAUTH.registrationKey, async () => ({
    kind: 'grant',
    payload: { clientId: 'oaiapp_test_registration' },
  }))
  assert.equal((await controller.status()).hasRegistration, true)
  assert.deepEqual(await controller.resetRegistration(), { registrationReset: true })
  assert.equal(ctx.records.has(SIWC_OAUTH.registrationKey), false)
  assert.equal(ctx.records.has(INSTALLATION_KEY), true)
  assert.equal((await controller.status()).hasRegistration, false)
})

test('resetRegistration cancels an active login before removing the app registration', async () => {
  const ctx = createContext()
  let loginSignal
  const controller = new SiwcController(ctx, {
    login: async session => {
      loginSignal = session.signal
      await new Promise((resolve, reject) => {
        session.signal.addEventListener('abort', () => reject(new Error('cancelled by reset')), { once: true })
      })
    },
  })
  await controller.ensureDeviceId()
  await ctx.credentials.modifyRecord(SIWC_OAUTH.registrationKey, async () => ({
    kind: 'grant',
    payload: { clientId: 'oaiapp_test_registration' },
  }))
  await controller.start()
  await waitFor(() => loginSignal !== undefined)
  assert.deepEqual(await controller.resetRegistration(), { registrationReset: true })
  assert.equal(loginSignal.aborted, true)
  assert.equal(ctx.records.has(SIWC_OAUTH.registrationKey), false)
  assert.equal(ctx.records.has(INSTALLATION_KEY), true)
  const status = await controller.status()
  assert.equal(status.inFlight, false)
  assert.equal(status.login.phase, 'idle')
  assert.equal(status.hasRegistration, false)
})

test('resetRegistration refuses to remove the app registration while a ChatGPT grant is saved', async () => {
  const ctxWithGrant = createContext()
  const withGrant = new SiwcController(ctxWithGrant)
  await ctxWithGrant.credentials.modifyRecord(OPENAI_KEY, async () => grant())
  await ctxWithGrant.credentials.modifyRecord(SIWC_OAUTH.registrationKey, async () => ({
    kind: 'grant',
    payload: { clientId: 'oaiapp_test_registration' },
  }))
  await assert.rejects(withGrant.resetRegistration(), /Delete the saved ChatGPT grant/)
  assert.equal(ctxWithGrant.records.has(SIWC_OAUTH.registrationKey), true)
})

test('configureOpenAI preserves every existing provider and is idempotent', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx)
  await controller.configureOpenAI()
  assert.deepEqual(ctx.config.providers.openai, {})
  assert.equal(ctx.config.providers.aliyun.apiKeyEnv, 'ALIYUN_API_KEY')
  const before = JSON.stringify(ctx.config)
  await controller.configureOpenAI()
  assert.equal(JSON.stringify(ctx.config), before)
  ctx.providers.push({ id: 'openai', name: 'OpenAI' })
  assert.equal((await controller.status()).routeActive, true)
})

test('configureOpenAI refuses key overrides and untrusted OAuth endpoints', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx)
  ctx.config.providers.openai = { apiKeyEnv: 'OPENAI_API_KEY' }
  await assert.rejects(controller.configureOpenAI(), /apiKeyEnv/)
  ctx.config.providers.openai = { baseURL: 'https://example.invalid/v1' }
  await assert.rejects(controller.configureOpenAI(), /only https:\/\/api.openai.com\/v1/)
  assert.equal(ctx.config.providers.aliyun.apiKeyEnv, 'ALIYUN_API_KEY')
})

test('start refuses an unsafe custom OpenAI route before calling the login flow', async () => {
  const ctx = createContext()
  let calls = 0
  const controller = new SiwcController(ctx, { login: async () => { calls++ } })
  ctx.config.providers.openai = { baseURL: 'https://example.invalid/v1', api: 'openai-responses' }
  ctx.providers.push({ id: 'openai', name: 'OpenAI' })
  await assert.rejects(controller.start(), /OpenAI sign-in is blocked/)
  const status = await controller.status()
  assert.equal(status.routeActive, false)
  assert.match(status.routeProblem, /api.openai.com/)
  assert.equal(calls, 0)
})

test('start rejects apiKeyEnv and non-Responses routes without changing providers', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx)
  ctx.config.providers.openai = { apiKeyEnv: 'OPENAI_API_KEY' }
  await assert.rejects(controller.start(), /apiKeyEnv/)
  ctx.config.providers.openai = { api: 'openai-completions' }
  await assert.rejects(controller.start(), /openai-responses/)
  ctx.config.providers.openai = { headers: { Authorization: 'Bearer other' } }
  await assert.rejects(controller.start(), /Authorization header/)
  assert.equal(ctx.config.providers.aliyun.apiKeyEnv, 'ALIYUN_API_KEY')
})

test('start never overwrites an existing OpenAI API key', async () => {
  const ctx = createContext()
  let calls = 0
  const controller = new SiwcController(ctx, { login: async () => { calls++ } })
  await ctx.credentials.modifyRecord(OPENAI_KEY, async () => ({ kind: 'api-key', key: 'existing-secret' }))
  await assert.rejects(controller.start(), /will not overwrite/)
  assert.equal(ctx.records.get(OPENAI_KEY).key, 'existing-secret')
  assert.equal(calls, 0)
  assert.equal((await controller.status()).credentialConflict, true)
  await assert.rejects(controller.logout(), /will not delete an OpenAI API key/)
  assert.equal(ctx.records.get(OPENAI_KEY).key, 'existing-secret')
})

test('start never overwrites an existing OAuth grant', async () => {
  const ctx = createContext()
  const controller = new SiwcController(ctx)
  await ctx.credentials.modifyRecord(OPENAI_KEY, async () => grant('existing-access'))
  await assert.rejects(controller.start(), /will not overwrite/)
  assert.equal(ctx.records.get(OPENAI_KEY).payload.access, 'existing-access')
  assert.equal((await controller.status()).connected, true)
})

test('apply registers only authenticated settings routes and cleans them up', () => {
  const ctx = createContext()
  apply(ctx)
  assert.deepEqual([...ctx.routes.keys()].sort(), [
    '/api/dsh-openai-siwc/answer',
    '/api/dsh-openai-siwc/cancel',
    '/api/dsh-openai-siwc/configure-openai',
    '/api/dsh-openai-siwc/login',
    '/api/dsh-openai-siwc/logout',
    '/api/dsh-openai-siwc/network',
    '/api/dsh-openai-siwc/reset-registration',
    '/api/dsh-openai-siwc/status',
  ])
  assert.equal(ctx.disposers.length, 1)
  ctx.disposers[0]()
  assert.equal(ctx.routes.size, 0)
})
