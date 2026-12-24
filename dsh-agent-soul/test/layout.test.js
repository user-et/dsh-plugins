import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const pathExists = relativePath => existsSync(fileURLToPath(new URL(relativePath, root)))
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))

test('keeps Agent Soul entrypoints at package root and groups implementation by capability', () => {
  for (const entry of ['index.js', 'client.js', 'package.json']) {
    assert.ok(pathExists(entry), `package entry should remain at root: ${entry}`)
  }
  assert.ok(manifest.files.includes('src'), 'implementation modules should ship under src')

  for (const modulePath of [
    'src/runtime/index.js',
    'src/runtime/common/modules.js',
    'src/runtime/common/status-cache.js',
    'src/runtime/identity/persona.js',
    'src/runtime/state/emotion.js',
    'src/runtime/state/host.js',
    'src/runtime/mind/profile.js',
    'src/runtime/mind/constraint-memory.js',
    'src/runtime/mind/rule-store.js',
    'src/runtime/mind/rules.js',
    'src/client/app/runtime.js',
    'src/client/features/body/renderer/runtime.source.js',
  ]) {
    assert.ok(pathExists(modulePath), `implementation module should be grouped by capability: ${modulePath}`)
  }
  for (const retiredRoot of ['src/host', 'src/domain', 'src/infrastructure', 'src/shared']) {
    assert.equal(pathExists(retiredRoot), false, `retired runtime layer must not remain: ${retiredRoot}`)
  }
  assert.equal(pathExists('client.source.js'), false, 'Client source must live under src/client')
  assert.equal(pathExists('live2d-renderer/runtime.source.js'), false, 'renderer source must live under src/client')
  assert.ok(pathExists('src/client/app/runtime.js'), 'Client loader source should live under the app composition')
  assert.ok(pathExists('index.js'), 'the public root entry should remain available as an adapter')
})
