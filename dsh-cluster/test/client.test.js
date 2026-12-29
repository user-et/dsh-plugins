import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

test('client registers a global cluster panel and both locale dictionaries', async () => {
  let definition
  const captured = { locale: undefined, registrations: [] }
  const React = {
    Component: class Component { constructor(props) { this.props = props; this.state = {} } setState(update) { if (typeof update === 'function') this.state = update(this.state, this.props); else this.state = update } },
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
    EventSource: class {},
    fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }),
  }
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  vm.runInNewContext(source, sandbox)
  assert.ok(definition, 'client.js must register a module')
  assert.equal(definition.id, 'dsh-cluster')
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
  await plugin.apply(ctx)
  assert.equal(captured.locale.ns, 'cluster')
  assert.equal(typeof captured.locale.dictionaries.zh, 'object')
  assert.equal(typeof captured.locale.dictionaries.en, 'object')
  const zh = captured.locale.dictionaries.zh
  const en = captured.locale.dictionaries.en
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  const literalKeys = new Set([...source.matchAll(/\bt\(['"]([A-Za-z0-9_.]+)['"]\)/g)].map(match => match[1]))
  for (const key of literalKeys) {
    assert.ok(key in zh, `missing zh locale key: ${key}`)
    assert.ok(key in en, `missing en locale key: ${key}`)
  }
  for (const status of ['online', 'offline', 'draining', 'queued', 'dispatched', 'running', 'succeeded', 'failed', 'retrying', 'pending', 'completed', 'unassigned', 'waiting_approval', 'active', 'expired', 'released', 'cancelled', 'approved', 'rejected']) {
    assert.ok(`status_${status}` in zh, `missing zh status key: ${status}`)
    assert.ok(`status_${status}` in en, `missing en status key: ${status}`)
  }
  const mains = captured.registrations.filter(item => item.options.name === 'main')
  assert.deepEqual(mains.map(item => item.options.key).sort(), ['cluster', 'cluster-worker'])
  for (const main of mains) assert.equal(typeof main.component, 'function')
  const sidebars = captured.registrations.filter(item => item.options.name === 'sidebar.panellist')
  assert.deepEqual(sidebars.map(item => item.options.id).sort(), ['cluster', 'cluster-worker'])
  const overlay = captured.registrations.find(item => item.options.name === 'shell.overlay')
  assert.ok(overlay, 'the floating worker workbench must be registered in the frame-wide overlay slot')
  assert.equal(typeof overlay.component, 'function')
  for (const sidebar of sidebars) {
    assert.equal(typeof sidebar.options.label, 'function')
    assert.equal(typeof sidebar.options.label(), 'string')
    assert.equal(typeof sidebar.component, 'function')
  }
  assert.equal(captured.registrations.some(item => item.options.name === 'plugins.bundle.config'), false)
  const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(
    packageJson.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'),
    true,
  )
})

test('worker mode exposes only the worker sidebar page', async () => {
  let definition
  const calls = []
  const registrations = []
  const fetchCalls = []
  const React = {
    Component: class Component { constructor(props) { this.props = props; this.state = {} } setState(update) { if (typeof update === 'function') this.state = update(this.state, this.props); else this.state = update } },
    createElement: (...args) => args,
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: fn => fn(),
    useCallback: fn => fn(),
    useRef: value => ({ current: value }),
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    EventSource: class {},
    fetch: url => {
      fetchCalls.push(String(url))
      return Promise.resolve({ ok: true, json: async () => ({ workerMode: true }) })
    },
  }
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  vm.runInNewContext(source, sandbox)
  const plugin = definition.factory(specifier => {
    if (specifier === 'react') return React
    throw new Error(`unexpected client require: ${specifier}`)
  })
  const ctx = {
    locale: {
      register() { calls.push('locale'); return () => {} },
      bind() { return key => key },
    },
    slots: {
      inject(_name, callback) { return callback() },
      register(options) { registrations.push(options); return () => {} },
    },
    effect(fn) { return fn() },
  }
  await plugin.apply(ctx)
  assert.deepEqual(fetchCalls, ['/cluster-connect/state'])
  assert.deepEqual(registrations.map(item => [item.name, item.key ?? item.id]), [
    ['main', 'cluster-worker'],
    ['sidebar.panellist', 'cluster-worker'],
  ])
})

test('worker page requests stay under the DSH page mount', async () => {
  let definition
  const fetchCalls = []
  const React = {
    Component: class Component { constructor(props) { this.props = props; this.state = {} } setState(update) { this.state = typeof update === 'function' ? update(this.state, this.props) : update } },
    createElement: (...args) => args,
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: fn => fn(),
    useCallback: fn => fn,
    useRef: value => ({ current: value }),
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    document: { baseURI: 'https://dsh.example/cluster-page/node-1/' },
    URL,
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    EventSource: class {},
    fetch: url => {
      fetchCalls.push(String(url))
      return Promise.resolve({ ok: true, json: async () => ({ workerMode: true }) })
    },
  }
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  vm.runInNewContext(source, sandbox)
  const plugin = definition.factory(specifier => {
    if (specifier === 'react') return React
    throw new Error(`unexpected client require: ${specifier}`)
  })
  await plugin.apply({
    locale: { register() { return () => {} }, bind() { return key => key } },
    slots: { inject(_name, callback) { return callback() }, register() { return () => {} } },
    effect(fn) { return fn() },
  })
  assert.deepEqual(fetchCalls, ['https://dsh.example/cluster-page/node-1/cluster-connect/state'])
})

test('worker page exposes worker settings and report-once controls', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  for (const key of [
    'workerConfigTitle',
    'workerConfigAllowedRoots',
    'workerConfigMaxTasks',
    'workerConfigApprovalPolicy',
    'workerConfigAgentPreset',
    'workerConfigSave',
    'workerReportNow',
  ]) {
    assert.match(source, new RegExp(`\\b${key}\\b`), `worker page should render ${key}`)
  }
  assert.match(source, /cluster-worker-config/)
  assert.match(source, /cluster-connect\/report/)
})

test('worker DSH page window exposes browser fallbacks next to the iframe', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const start = source.indexOf('function WorkerPageWindow')
  const end = source.indexOf('function WorkerFloatHost', start)
  assert.notEqual(start, -1)
  assert.notEqual(end, -1)
  const pageWindow = source.slice(start, end)
  assert.match(pageWindow, /openWorkerPageNewTab/)
  assert.match(pageWindow, /openWorkerPagePopup/)
  assert.match(pageWindow, /iframe/)
})

test('control without a cluster-worker only registers the cluster page', async () => {
  let definition
  const registrations = []
  const React = {
    Component: class Component { constructor(props) { this.props = props; this.state = {} } setState(update) { this.state = typeof update === 'function' ? update(this.state, this.props) : update } },
    createElement: (...args) => args,
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: fn => fn(),
    useCallback: fn => fn(),
    useRef: value => ({ current: value }),
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    EventSource: class {},
    fetch: () => Promise.resolve({ ok: false, status: 404, json: async () => ({}) }),
  }
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  vm.runInNewContext(source, sandbox)
  const plugin = definition.factory(specifier => {
    if (specifier === 'react') return React
    throw new Error(`unexpected client require: ${specifier}`)
  })
  const ctx = {
    locale: {
      register() { return () => {} },
      bind() { return key => key },
    },
    slots: {
      inject(_name, callback) { return callback() },
      register(options) { registrations.push(options); return () => {} },
    },
    effect(fn) { return fn() },
  }
  await plugin.apply(ctx)
  const visible = registrations
    .filter(item => item.name === 'main' || item.name === 'sidebar.panellist')
    .map(item => [item.name, item.key ?? item.id])
  assert.deepEqual(visible, [['main', 'cluster'], ['sidebar.panellist', 'cluster']])
  assert.equal(registrations.some(item => item.name === 'shell.overlay'), true)
})

test('worker DSH page prefers the configured page origin', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const start = source.indexOf('function WorkerPageWindow')
  const end = source.indexOf('function WorkerFloatHost', start)
  assert.notEqual(start, -1)
  assert.notEqual(end, -1)
  const pageWindow = source.slice(start, end)
  assert.match(pageWindow, /snapshot\?\.page_origin/)
  assert.match(pageWindow, /configuredOrigin/)
  assert.match(pageWindow, /\/cluster-page\//)
})
