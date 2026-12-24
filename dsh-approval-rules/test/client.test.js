import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { PLUGIN_MANAGER_RISKS, RULE_CATALOG } from '../src/runtime/approval/rules.js'

test('manifest exports a Web client half with the plugin-manager config slot dependency', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'))
  for (const file of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg']) {
    assert.ok(manifest.files.includes(file), `manifest files must include ${file}`)
  }
  assert.ok(manifest.files.includes('src'), 'manifest files must include the implementation source tree')
})

test('client registers the Plugins config page and complete locale dictionaries', () => {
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
  assert.equal(definition.id, 'dsh-approval-rules')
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

  assert.equal(captured.locale.ns, 'approvalRules')
  const { zh, en } = captured.locale.dictionaries
  assert.equal(typeof zh, 'object')
  assert.equal(typeof en, 'object')
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())

  for (const rule of RULE_CATALOG) {
    assert.ok(`rule.${rule.id}` in zh, `missing zh rule title: ${rule.id}`)
    assert.ok(`rule.${rule.id}` in en, `missing en rule title: ${rule.id}`)
    assert.ok(`ruleDesc.${rule.id}` in zh, `missing zh rule description: ${rule.id}`)
    assert.ok(`ruleDesc.${rule.id}` in en, `missing en rule description: ${rule.id}`)
  }
  for (const action of Object.keys(PLUGIN_MANAGER_RISKS)) {
    assert.ok(`action.${action}` in zh, `missing zh action label: ${action}`)
    assert.ok(`action.${action}` in en, `missing en action label: ${action}`)
    assert.ok(`actionDesc.${action}` in zh, `missing zh action description: ${action}`)
    assert.ok(`actionDesc.${action}` in en, `missing en action description: ${action}`)
  }
  for (const risk of new Set(Object.values(PLUGIN_MANAGER_RISKS))) {
    assert.ok(`risk.${risk}` in zh, `missing zh risk label: ${risk}`)
    assert.ok(`risk.${risk}` in en, `missing en risk label: ${risk}`)
  }
  const literalKeys = new Set(
    [...source.matchAll(/\bt\(\s*['"]([A-Za-z0-9_.]+)['"]\s*[,)]/g)].map(match => match[1]),
  )
  for (const key of literalKeys) {
    assert.ok(key in zh, `missing zh locale key: ${key}`)
    assert.ok(key in en, `missing en locale key: ${key}`)
  }

  const page = captured.registrations.find(item => item.options.name === 'plugins.bundle.config')
  assert.ok(page)
  assert.equal(page.options.key, 'dsh-approval-rules')
  assert.equal(typeof page.component, 'function')
})
