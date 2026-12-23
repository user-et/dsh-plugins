import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const pathExists = relativePath => existsSync(fileURLToPath(new URL(relativePath, root)))
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))

test('keeps the TypeScript public build contract and groups sources by responsibility', () => {
  assert.equal(manifest.main, './dist/emotion-soul.js')
  assert.ok(manifest.files.includes('dist/'), 'compiled output should ship')
  for (const modulePath of [
    'src/emotion-soul.ts',
    'src/host/index.ts',
    'src/host/constraints/http.ts',
    'src/domain/emotion/state.ts',
    'src/infrastructure/constraints/memory.ts',
  ]) {
    assert.ok(pathExists(modulePath), `source module should be grouped by responsibility: ${modulePath}`)
  }
})
