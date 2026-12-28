import assert from 'node:assert/strict'
import { loginOpenAI } from '../index.js'
import { createContext, grant, OPENAI_KEY, test } from './helpers.js'

test('loginOpenAI uses the public OpenAI provider, stable device ID and real app name', async () => {
  const ctx = createContext()
  const deviceId = '123e4567-e89b-42d3-a456-426614174000'
  let provider
  let captured
  let store
  const models = {
    setProvider(value) { provider = value },
    async login(providerId, type, interaction, options) {
      captured = { providerId, type, interaction, options }
      store = this.auth.credentials
      await store.modify('openai', async () => grant().payload)
    },
  }
  const session = {
    signal: new AbortController().signal,
    notify() {},
    async prompt() { return 'http://127.0.0.1:1455/auth/callback?code=test&state=test' },
  }
  await loginOpenAI(ctx, session, deviceId, auth => {
    models.auth = auth
    return models
  })
  assert.equal(provider.id, 'openai')
  assert.equal(captured.providerId, 'openai')
  assert.equal(captured.type, 'oauth')
  assert.equal(captured.options.agentName, 'DeepSeek Harness')
  assert.equal(captured.options.getDeviceId(), deviceId)
  assert.equal(ctx.records.get(OPENAI_KEY).payload.access, 'test-access-token')
  assert.ok(store)
})

test('loginOpenAI relays authorization links and manual-code prompts without tokens', async () => {
  const ctx = createContext()
  let notified
  let prompted
  const models = {
    setProvider() {},
    async login(_provider, _type, interaction) {
      interaction.notify({ type: 'auth_url', url: 'https://auth.openai.com/authorize?client_id=dynamic_agent_client', instructions: 'Finish in the browser' })
      await interaction.prompt({ type: 'manual_code', message: 'Paste the final URL', placeholder: 'http://127.0.0.1:1455/auth/callback' })
    },
  }
  const session = {
    signal: new AbortController().signal,
    notify(value) { notified = value },
    async prompt(value) { prompted = value; return 'code' },
  }
  await loginOpenAI(ctx, session, '123e4567-e89b-42d3-a456-426614174000', () => models)
  assert.equal(notified.url, 'https://auth.openai.com/authorize?client_id=dynamic_agent_client')
  assert.equal(notified.message, 'Finish in the browser')
  assert.equal(prompted.kind, 'text')
  assert.equal(prompted.placeholder, 'http://127.0.0.1:1455/auth/callback')
})
