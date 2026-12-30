import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from './helpers.js'

test('client module parses before it can be loaded into the live page', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.doesNotThrow(() => new vm.Script(source, { filename: 'client.js' }))
})

test('network diagnostic labels use flat keys for both DSH dictionaries', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  for (const language of ['zh', 'en']) {
    const dictionary = source.split(`const ${language} = {`)[1].split('\n    }')[0]
    for (const key of ['netRoute.router', 'netRoute.upstream', 'netRoute.proxy', 'netRoute.direct', 'netRoute.unsupported',
      'netStage.tcp', 'netStage.tls', 'netStage.proxy', 'netStage.connect']) {
      assert.ok(dictionary.includes(`'${key}': '`), `${language}: ${key}`)
    }
  }
})
