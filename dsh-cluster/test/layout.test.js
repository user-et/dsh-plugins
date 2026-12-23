import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const pathExists = relativePath => existsSync(fileURLToPath(new URL(relativePath, root)))
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))

test('preserves Cluster public entries and keeps implementations under src', () => {
  for (const entry of ['index.js', 'meta.js', 'scheduler.js', 'worker.js', 'page-token.js', 'client.js']) {
    assert.ok(pathExists(entry), `public entry should remain at root: ${entry}`)
  }
  assert.ok(manifest.files.includes('src'), 'implementation modules should ship under src')
  for (const entry of ['.', './meta', './scheduler', './worker', './page-token']) {
    const target = manifest.exports[entry]
    assert.ok(target && pathExists(target.slice(2)), `manifest entry should resolve: ${entry}`)
  }
  for (const modulePath of [
    'src/host/index.js',
    'src/host/meta.js',
    'src/host/scheduler.js',
    'src/host/worker.js',
    'src/host/page-token.js',
    'src/host/cluster/meta-store.js',
    'src/host/cluster/worker-runtime.js',
  ]) {
    assert.ok(pathExists(modulePath), `Host module should remain under src: ${modulePath}`)
  }
  assert.equal(pathExists('lib'), false, 'old implementation directory should not remain')
})
