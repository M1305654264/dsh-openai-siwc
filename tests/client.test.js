import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from './helpers.js'

test('client module parses before it can be loaded into the live page', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.doesNotThrow(() => new vm.Script(source, { filename: 'client.js' }))
})
