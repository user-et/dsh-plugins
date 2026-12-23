import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('declares each DSH runtime package as a peer and development dependency', () => {
  for (const name of [
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh-storage-domain',
    '@deepseek-ai/dsh-tools',
    '@deepseek-ai/schemastery',
  ]) {
    assert.ok(manifest.peerDependencies?.[name], `${name} must be a runtime peer`)
    assert.ok(manifest.devDependencies?.[name], `${name} must be available to local tests`)
  }
})

test('renderer Client factory is both a Cordis plugin and a renderer provider', () => {
  let definition
  const bundle = readFileSync(new URL('../live2d-renderer/client.js', import.meta.url), 'utf8')
  vm.runInNewContext(bundle, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
  })
  const plugin = definition.factory(() => ({}))
  assert.equal(definition.id, 'dsh-agent-soul-live2d-renderer')
  assert.equal(typeof plugin.apply, 'function')
  assert.equal(typeof plugin.createLive2DRenderer, 'function')
})
