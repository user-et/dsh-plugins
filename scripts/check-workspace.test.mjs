import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { inspectWorkspace } from './check-workspace.mjs'

function createPluginRoot() {
  const root = mkdtempSync(join(tmpdir(), 'dsh-workspace-check-'))
  const plugin = join(root, 'plugin')
  mkdirSync(plugin)
  writeFileSync(join(plugin, '.gitignore'), 'node_modules\n')
  writeFileSync(join(plugin, 'package.json'), '{"name":"fixture"}\n')
  return { root, plugin }
}

test('workspace check rejects the retired src/host composition root', t => {
  const { root, plugin } = createPluginRoot()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(plugin, 'src', 'host'), { recursive: true })
  writeFileSync(join(plugin, 'src', 'host', 'index.js'), 'export {}\n')

  const result = inspectWorkspace(root)

  assert.deepEqual(result.missing, [])
  assert.deepEqual(result.missingRuntimeEntrypoints, ['plugin'])
})

test('workspace check accepts a src/runtime composition root', t => {
  const { root, plugin } = createPluginRoot()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'node_modules'))
  mkdirSync(join(plugin, 'src', 'runtime'), { recursive: true })
  writeFileSync(join(plugin, 'src', 'runtime', 'index.js'), 'export {}\n')

  const result = inspectWorkspace(root)

  assert.deepEqual(result, { missing: [], missingRuntimeEntrypoints: [], forbiddenSourceRoots: [] })
})

test('workspace check rejects retired top-level source layers in active plugins', t => {
  const { root, plugin } = createPluginRoot()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(plugin, 'src', 'runtime'), { recursive: true })
  writeFileSync(join(plugin, 'src', 'runtime', 'index.js'), 'export {}\n')
  for (const layer of ['domain', 'infrastructure', 'host', 'shared']) {
    mkdirSync(join(plugin, 'src', layer))
  }

  const result = inspectWorkspace(root)

  assert.deepEqual(result, {
    missing: [],
    missingRuntimeEntrypoints: [],
    forbiddenSourceRoots: [
      'plugin/src/domain',
      'plugin/src/infrastructure',
      'plugin/src/host',
      'plugin/src/shared',
    ],
  })
})

test('workspace check excludes frozen legacy plugins from active layout requirements', t => {
  const { root, plugin } = createPluginRoot()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const name of ['dsh-emotion-soul', 'dsh-rule-memory']) {
    const frozen = join(root, name)
    mkdirSync(frozen)
    writeFileSync(join(frozen, '.gitignore'), 'node_modules\n')
    writeFileSync(join(frozen, 'package.json'), JSON.stringify({ name }) + '\n')
  }
  mkdirSync(join(plugin, 'src', 'runtime'), { recursive: true })
  writeFileSync(join(plugin, 'src', 'runtime', 'index.js'), 'export {}\n')

  assert.deepEqual(inspectWorkspace(root), { missing: [], missingRuntimeEntrypoints: [], forbiddenSourceRoots: [] })
})

test('architecture template defines the Client source, composition, and published entrypoint contract', () => {
  const architecture = readFileSync(new URL('../templates/plugin/ARCHITECTURE.md', import.meta.url), 'utf8')
  const hostEntry = readFileSync(new URL('../templates/plugin/index.js', import.meta.url), 'utf8')

  assert.match(hostEntry, /\.\/src\/runtime\/index\.js/)
  assert.doesNotMatch(hostEntry, /\.\/src\/host\/index\.js/)
  assert.match(architecture, /src\/client\/app\/index\.js/)
  assert.match(architecture, /src\/client\/app\/runtime\.js/)
  assert.match(architecture, /src\/client\/features\/<capability>/)
  assert.match(architecture, /shared\/\s+index\.js\s+# Client-only code shared by multiple features/)
  assert.doesNotMatch(architecture, /src\/client\/index\.js/)
  assert.match(architecture, /package-root `client\.js` is the public DSH Client entrypoint/)
  assert.match(architecture, /When `src\/client\/app\/runtime\.js` exists, generate/)
  assert.match(architecture, /single self-contained Client module/)
  assert.match(architecture, /dsh\.client\.platform/)
})
