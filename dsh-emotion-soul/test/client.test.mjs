import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('bundle client registers the row configuration page and locale dictionaries', async () => {
  let definition
  globalThis.window = { __ModuleLoader__: { load(value) { definition = value } } }
  try {
    await import(`../client.js?test=${Date.now()}`)
    assert.equal(definition.id, 'dsh-emotion-soul')
    const plugin = definition.factory(() => ({ createElement() {}, Fragment: Symbol('Fragment') }))
    let registration
    let dictionaries
    plugin.apply({
      effect(run) { run() },
      locale: { register(_namespace, value) { dictionaries = value; return () => {} } },
      slots: {
        inject(_name, run) { run() },
        register(options, component) { registration = { options, component }; return () => {} },
      },
    })
    assert.equal(registration.options.name, 'plugins.row.config')
    assert.equal(registration.options.key, 'dsh-emotion-soul#emotion-soul')
    assert.equal(typeof registration.component, 'function')
    assert.ok(dictionaries.zh.title)
    assert.ok(dictionaries.en.title)
    const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    assert.equal(manifest.exports['./client'], './client.js')
    assert.ok(manifest.files.includes('client.js'))
    assert.deepEqual(manifest.dsh.client.inject, [
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-ui-plugin-manager',
    ])
  } finally {
    delete globalThis.window
  }
})

test('memory scope changes discard stale lists and provide empty and success states', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /const memoryRequest = useRef\(0\)/)
  assert.match(source, /setMemory\(null\)/)
  assert.match(source, /requestId === memoryRequest\.current/)
  assert.match(source, /memoryScope: 'Memory scope'/)
  assert.match(source, /noWorkspaces: 'No registered workspaces\./)
  for (const key of ['candidateSaved', 'approvedNotice', 'archivedNotice', 'deletedNotice']) {
    assert.match(source, new RegExp(`${key}:`))
  }
})

test('emotion controls use available theme tokens for visible fields and buttons', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /border:1px solid var\(--dsw-alias-border-l3\)/)
  assert.match(source, /background:var\(--dsw-alias-bg-base\)/)
  assert.match(source, /color:var\(--dsw-alias-label-primary-foreground\)/)
  assert.doesNotMatch(source, /--dsw-alias-(?:line-primary|line-secondary|surface-primary|surface-secondary|label-on-brand)\b/)
})

test('constraint memory explains lifecycle and summarizes the selected scope', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  for (const key of ['candidateNote', 'activeNote', 'archivedNote', 'statCandidates', 'statActive', 'statArchived']) {
    assert.match(source, new RegExp(`${key}:`))
  }
  assert.match(source, /selected\[key\]\.length/)
})

test('settings form displays schema defaults when Host values omit fields', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /const CONFIG_DEFAULTS = \{\s*enabled: true,\s*initialEnergy: 80,\s*baselineMood: 65/)
  assert.match(source, /useState\(\(\) => \(\{ \.\.\.CONFIG_DEFAULTS, \.\.\.\(snapshot\?\.value \|\| \{\}\) \}\)\)/)
  assert.match(source, /setDraft\(\{ \.\.\.CONFIG_DEFAULTS, \.\.\.snapshot\.value \}\)/)
  assert.match(source, /const changedFields = useRef\(new Set\(\)\)/)
  assert.match(source, /changedFields\.current\.add\(key\)/)
  assert.match(source, /changedFields\.current\.clear\(\)/)
  assert.match(source, /memoryScopeNote:/)
  assert.match(source, /t\('memoryScopeNote'\)/)
  assert.match(source, /enabledNote:/)
  assert.match(source, /t\('enabledNote'\)/)
})
