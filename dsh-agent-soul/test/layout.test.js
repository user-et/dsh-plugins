import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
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
    'src/runtime/common/vocabulary/index.js',
    'src/runtime/common/projection/index.js',
    'src/runtime/common/admin/index.js',
    'src/runtime/common/fs-policy.js',
    'src/runtime/identity/persona.js',
    'src/runtime/state/emotion.js',
    'src/runtime/capability/index.js',
    'src/runtime/body/index.js',
    'src/runtime/identity/index.js',
    'src/runtime/state/index.js',
    'src/runtime/mind/index.js',
    'src/runtime/mind/governance-rule-store.js',
    'src/runtime/mind/ontology-store.js',
    'src/runtime/mind/retrieval.js',
    'src/runtime/mind/evidence-store.js',
    'src/runtime/memory/model.js',
    'src/runtime/memory/store.js',
    'src/runtime/memory/routes.js',
    'src/client/shared/constants.js',
    'src/runtime/memory/index.js',
    'src/runtime/memory/model.js',
    'src/runtime/memory/store.js',
    'src/runtime/memory/routes.js',
    'src/client/app/runtime.js',
    'src/client/features/body/renderer/runtime.source.js',
  ]) {
    assert.ok(pathExists(modulePath), `implementation module should be grouped by capability: ${modulePath}`)
  }
  for (const retiredRoot of ['src/host', 'src/domain', 'src/infrastructure', 'src/shared']) {
    assert.equal(pathExists(retiredRoot), false, `retired runtime layer must not remain: ${retiredRoot}`)
  }
  assert.equal(pathExists('client.source.js'), false, 'Client source must live under src/client')
  assert.equal(pathExists('src.legacy'), false, 'legacy source tree must be removed')
  assert.equal(pathExists('live2d-renderer'), false, 'old standalone renderer package must be removed')
  assert.equal(pathExists('src/runtime/common/modules.js'), false, 'old vocabulary shim must be removed')
  assert.equal(pathExists('src/runtime/common/status-cache.js'), false, 'old cache shim must be removed')
  assert.ok(pathExists('src/client/app/runtime.js'), 'Client loader source should live under the app composition')
  assert.ok(pathExists('index.js'), 'the public root entry should remain available as an adapter')
})

test('the rebuilt package never imports or publishes the archived source tree', () => {
  assert.ok(manifest.files.every(path => !/src\.legacy/i.test(path)))
  for (const path of ['index.js', 'client.js', 'cordis.patch.yml', ...['src', 'scripts'].flatMap(dir =>
    readdirSync(new URL(`${dir}/`, root), { recursive: true }).filter(name => /\.(?:m?js|yml)$/.test(name)).map(name => `${dir}/${name.replaceAll('\\', '/')}`),
  )]) {
    assert.doesNotMatch(readFileSync(new URL(path, root), 'utf8'), /src\.legacy/i, path)
  }
})
