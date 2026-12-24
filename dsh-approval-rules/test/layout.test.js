import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const pathExists = relativePath => existsSync(fileURLToPath(new URL(relativePath, root)))
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))

test('keeps Approval Rules entrypoints at package root and groups implementation by responsibility', () => {
  for (const entry of ['index.js', 'client.js', 'package.json']) {
    assert.ok(pathExists(entry), `package entry should remain at root: ${entry}`)
  }
  assert.ok(manifest.files.includes('src'), 'implementation modules should ship under src')

  for (const modulePath of [
    'src/runtime/index.js',
    'src/runtime/approval/index.js',
    'src/runtime/approval/rules.js',
    'src/runtime/approval/store.js',
    'src/runtime/approval/http.js',
    'src/client/app/index.js',
  ]) {
    assert.ok(pathExists(modulePath), `module should be grouped by responsibility: ${modulePath}`)
  }
  for (const rootPath of [
    'src/host',
    'src/domain',
    'src/infrastructure',
    'src/shared',
    'rules.js',
    'store.js',
    'http.js',
  ]) {
    assert.equal(pathExists(rootPath), false, `module should not remain loose at root: ${rootPath}`)
  }
})

test('root client entry is generated from the package-local Client source', () => {
  const rootClient = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const sourceClient = readFileSync(new URL('../src/client/app/index.js', import.meta.url), 'utf8')
  assert.equal(rootClient, sourceClient.replace(/\r\n/g, '\n'), 'DSH client.js artifact must match src/client source')
})
