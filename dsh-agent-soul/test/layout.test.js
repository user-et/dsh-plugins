import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const pathExists = relativePath => existsSync(fileURLToPath(new URL(relativePath, root)))
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))

test('keeps Agent Soul entrypoints at package root and groups implementation by responsibility', () => {
  for (const entry of ['index.js', 'client.js', 'package.json']) {
    assert.ok(pathExists(entry), `package entry should remain at root: ${entry}`)
  }
  assert.ok(manifest.files.includes('src'), 'implementation modules should ship under src')

  for (const [modulePath, oldRootPath] of [
    ['src/host/index.js'],
    ['src/host/api.js', 'api.js'],
    ['src/host/emotion/soul.js', 'emotion-soul.js'],
    ['src/domain/emotion/state.js', 'emotion-state.js'],
    ['src/host/constraints/http.js', 'constraint-http.js'],
    ['src/infrastructure/constraints/memory.js', 'constraint-memory.js'],
    ['src/infrastructure/storage/profile.js', 'profile-storage.js'],
    ['src/host/rules/http.js', 'rule-http.js'],
    ['src/host/rules/index.js', 'rule-index.js'],
    ['src/domain/rules/model.js', 'rule-model.js'],
    ['src/infrastructure/rules/store.js', 'rule-store.js'],
  ]) {
    assert.ok(pathExists(modulePath), `implementation module should be grouped by responsibility: ${modulePath}`)
    if (oldRootPath) assert.equal(pathExists(oldRootPath), false, `module should not remain loose at root: ${oldRootPath}`)
  }
  assert.ok(pathExists('index.js'), 'the public root entry should remain available as an adapter')
})
