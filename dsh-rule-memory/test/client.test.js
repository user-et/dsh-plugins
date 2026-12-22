import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

test('manifest exports the Host, model, store, HTTP, client, locales, and icon files', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.exports['.'], './index.js')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json')
  assert.equal(manifest.exports['./icon'], './icon.svg')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'))
  for (const file of ['index.js', 'model.js', 'store.js', 'http.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'docs/guide.html']) {
    assert.ok(manifest.files.includes(file), `manifest files must include ${file}`)
  }
  assert.ok(manifest.files.includes('locale/*.json'))
})

test('client registers the Plugins bundle page and complete locale dictionaries', () => {
  let definition
  const captured = { locale: undefined, registrations: [] }
  const React = {
    createElement: (...args) => args,
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: fn => fn(),
    useCallback: fn => fn,
    useRef: value => ({ current: value }),
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }),
    AbortController,
  }
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  vm.runInNewContext(source, sandbox)
  assert.ok(definition, 'client.js must register a module')
  assert.equal(definition.id, 'dsh-rule-memory')
  const plugin = definition.factory(specifier => {
    if (specifier === 'react') return React
    throw new Error(`unexpected client require: ${specifier}`)
  })
  assert.equal(plugin.inject.includes('slots'), true)
  assert.equal(plugin.inject.includes('locale'), true)

  const ctx = {
    locale: {
      register(ns, dictionaries) {
        captured.locale = { ns, dictionaries }
        return () => {}
      },
      bind() { return key => key },
    },
    slots: {
      inject(_name, callback) { return callback() },
      register(options, component) {
        captured.registrations.push({ options, component })
        return () => {}
      },
    },
    effect(fn) { return fn() },
  }
  plugin.apply(ctx)

  assert.equal(captured.locale.ns, 'ruleMemory')
  const { zh, en } = captured.locale.dictionaries
  assert.equal(typeof zh, 'object')
  assert.equal(typeof en, 'object')
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())

  const literalKeys = new Set(
    [...source.matchAll(/\bt\(\s*['"]([A-Za-z0-9_.]+)['"]\s*[,)]/g)].map(match => match[1]),
  )
  for (const key of literalKeys) {
    assert.ok(key in zh, `missing zh locale key: ${key}`)
    assert.ok(key in en, `missing en locale key: ${key}`)
  }

  const page = captured.registrations.find(item => item.options.name === 'plugins.bundle.config')
  assert.ok(page)
  assert.equal(page.options.key, 'dsh-rule-memory')
  assert.equal(typeof page.component, 'function')

  const tree = page.component({ t: key => key })
  const hasStylesheet = node => {
    if (!Array.isArray(node)) return false
    if (node[0] === 'style' && typeof node[2] === 'string' && node[2].includes('.rm-root')) return true
    return node.slice(2).some(hasStylesheet)
  }
  assert.equal(hasStylesheet(tree), true, 'page must inject its stylesheet')
})
