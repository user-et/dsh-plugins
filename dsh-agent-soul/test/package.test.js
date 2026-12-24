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

test('keeps plugin dependencies and local build output out of the package tree', () => {
  const ignore = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8')
  assert.match(ignore, /^node_modules\/$/m)
  assert.match(ignore, /^dist\/$/m)
})

test('bundles the renderer inside Agent Soul instead of requiring a nested client row', () => {
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const client = readFileSync(new URL('../src/client/app/runtime.js', import.meta.url), 'utf8')
  assert.equal(manifest.dsh.client.external?.includes('dsh-agent-soul-live2d-renderer') ?? false, false)
  assert.doesNotMatch(patch, /dsh-agent-soul-live2d-renderer/)
  assert.doesNotMatch(client, /require\(['"]dsh-agent-soul-live2d-renderer['"]\)/)
  assert.match(client, /AgentSoulLive2DRenderer/)
})

test('built Client bundle registers Agent Soul with its inline renderer', () => {
  const bundle = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const source = readFileSync(new URL('../src/client/app/runtime.js', import.meta.url), 'utf8')
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(manifest.files.includes('src'), 'Client source and renderer build inputs must ship with the package')
  assert.ok(bundle.endsWith(source), 'generated root Client artifact must contain the declared app runtime source verbatim')
  assert.match(bundle, /AgentSoulLive2DRenderer/)
  assert.match(bundle, /createLive2DRenderer/)
  let definition
  vm.runInNewContext(bundle, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
  })
  assert.equal(definition.id, 'dsh-agent-soul')
  assert.equal(typeof definition.factory(() => ({})).apply, 'function')
})
