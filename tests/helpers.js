export const OPENAI_KEY = 'llm-pi-ai/openai'
export const INSTALLATION_KEY = 'openai-siwc/installation'

const tests = []

export function test(name, run) {
  tests.push({ name, run })
}

export async function run() {
  let passed = 0
  for (const { name, run: fn } of tests) {
    try {
      await fn()
      passed++
      console.log(`ok ${passed} - ${name}`)
    } catch (error) {
      console.error(`not ok ${passed + 1} - ${name}`)
      console.error(error)
      process.exitCode = 1
    }
  }
  console.log(`# ${passed}/${tests.length} tests passed`)
}

export function createContext(overrides = {}) {
  const records = new Map()
  const routes = new Map()
  const providers = []
  const config = { providers: { aliyun: { apiKeyEnv: 'ALIYUN_API_KEY', models: [{ id: 'deepseek-v4.1-flash-1214' }] } } }
  const editor = {
    entries: () => [{ id: 'include:llm-pi-ai', options: { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai', get config() { return config } } }],
    edit: async (_entry, change) => {
      const before = JSON.stringify(config)
      const next = change(config, config)
      if (JSON.stringify(next) === before) return
      for (const key of Object.keys(config)) delete config[key]
      Object.assign(config, next)
    },
  }
  const ctx = {
    records,
    routes,
    config,
    providers,
    credentials: {
      async readRecord(key) { return records.get(key) },
      async listRecords() { return [...records.entries()].map(([key, record]) => ({ key, kind: record.kind })) },
      async modifyRecord(key, mutate) {
        const next = await mutate(records.get(key))
        if (next === undefined) return records.get(key)
        records.set(key, next)
        return next
      },
      async describeRecord(key) {
        const record = records.get(key)
        return record === undefined ? { configured: false, writable: true } : { configured: true, kind: record.kind, writable: true }
      },
      async deleteRecord(key) { records.delete(key) },
    },
    webServer: {
      register(route) {
        if (routes.has(route.path)) throw new Error(`Duplicate route ${route.path}`)
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    },
    get(name) {
      if (name === 'configEditor') return editor
      if (name === 'llm') return { listProviders: () => providers }
      return undefined
    },
    effect(callback) {
      const dispose = callback()
      ctx.disposers.push(dispose)
      return dispose
    },
    disposers: [],
    ...overrides,
  }
  return ctx
}

export async function waitFor(predicate, timeoutMs = 2000) {
  const started = Date.now()
  for (;;) {
    const value = predicate()
    if (value) return value
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

export function grant(access = 'test-access-token') {
  return {
    kind: 'grant',
    payload: {
      type: 'oauth', access, refresh: 'test-refresh-token', expires: Date.now() + 3600000,
      clientId: 'oaiapp_test', scopes: ['chatgpt.tokens.use.direct'],
    },
  }
}
