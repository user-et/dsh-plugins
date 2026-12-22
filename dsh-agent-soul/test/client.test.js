import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

function loadClient(fetchImpl = async () => ({ ok: true, json: async () => ({}) })) {
  let definition
  const registrations = []
  const localeCalls = []
  const requests = []
  const effects = []
  const state = []
  let stateCursor = 0
  const refs = []
  let refCursor = 0
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...(props || {}), children } }),
    useState: initial => {
      const index = stateCursor++
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial
      return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value }]
    },
    useRef: value => {
      const index = refCursor++
      if (!(index in refs)) refs[index] = { current: value }
      return refs[index]
    },
    useEffect: effect => effects.push(effect),
    useCallback: fn => fn,
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    AbortController,
    fetch: (url, options) => {
      requests.push({ url: String(url), options })
      return fetchImpl(url, options)
    },
  }
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  vm.runInNewContext(source, sandbox)
  assert.equal(definition.id, 'dsh-agent-soul')
  const plugin = definition.factory(specifier => {
    if (specifier === 'react') return React
    throw new Error(`unexpected require: ${specifier}`)
  })
  const ctx = {
    effect: fn => fn(),
    locale: {
      register(namespace, dictionaries) { localeCalls.push({ namespace, dictionaries }); return () => {} },
      bind() { return key => key },
    },
    slots: {
      inject(_name, register) { register() },
      register(options, component) { registrations.push({ options, component }); return () => {} },
    },
  }
  plugin.apply(ctx)
  return { registrations, localeCalls, requests, effects, source, render(component, props = {}) { stateCursor = 0; refCursor = 0; return component(props) }, setHook(index, value) { state[index] = value } }
}

test('registers Agent Soul global main and sidebar panel with complete locales', () => {
  const { registrations, localeCalls, source } = loadClient()
  assert.deepEqual(registrations.map(item => item.options.name), ['main', 'sidebar.panellist'])
  assert.equal(registrations[0].options.key, 'agent-soul')
  assert.equal(registrations[1].options.id, 'agent-soul')
  assert.equal(typeof registrations[1].options.label(), 'string')
  assert.equal(localeCalls[0].namespace, 'agentSoul')
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const en = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  const literals = [...source.matchAll(/t\(['"]([A-Za-z0-9_.]+)['"]\)/g)].map(match => match[1])
  for (const key of literals) {
    assert.ok(key in zh, `missing zh locale key ${key}`)
    assert.ok(key in en, `missing en locale key ${key}`)
  }
})

test('loads the declared status and rule and constraint endpoints with same-origin credentials', async () => {
  const fixture = { modules: { identity: true, state: false, rules: true, constraints: true, skills: false }, persistent: { rules: true, constraints: false }, emotion: { energy: 42, mood: 3, tone: 'steady' }, rules: { candidate: 1, active: 2, paused: 0, archived: 0 }, constraints: { global: { candidate: [], active: [], archived: [] }, workspaces: [] }, skills: { global: [], workspaces: [] } }
  const { registrations, effects, requests, render } = loadClient(async path => ({ ok: true, json: async () => String(path).endsWith('/rules/state') ? { rules: [] } : String(path).endsWith('/constraints') ? { global: { candidate: [], active: [], archived: [] }, workspaces: [] } : fixture }))
  const panelElement = registrations[0].component({})
  render(panelElement.type, panelElement.props)
  for (const effect of effects) effect()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requests.map(item => item.url).sort(), [
    '/agent-soul/constraints', '/agent-soul/rules/state', '/agent-soul/status',
  ])
  assert.ok(requests.every(item => item.options.credentials === 'same-origin'))
  assert.ok(requests.every(item => item.options.signal instanceof AbortSignal))
  const tree = render(panelElement.type, panelElement.props)
  const text = flattenText(tree)
  assert.match(text, /enabled/)
  assert.match(text, /disabled/)
  assert.match(text, /energy: 42/)
})

test('loads selected workspace constraints only for a registered id and renders workspace response', async () => {
  const workspaceId = 'registered-workspace-1'
  const fixture = {
    modules: {}, persistent: {}, currentWorkspaceId: workspaceId,
    constraints: { global: { candidate: [], active: [], archived: [] }, workspaces: [{ id: workspaceId, title: 'Registered workspace', candidate: 1, active: 0, archived: 0 }] },
    skills: { global: [], workspaces: [] },
  }
  const { registrations, effects, requests, render, setHook } = loadClient(async path => {
    const url = String(path)
    if (url.endsWith('/rules/state')) return { ok: true, json: async () => ({ rules: [] }) }
    if (url === '/agent-soul/constraints') return { ok: true, json: async () => ({ global: { candidate: [], active: [], archived: [] }, workspaces: [{ id: workspaceId, title: 'Registered workspace' }] }) }
    if (url === `/agent-soul/constraints?workspaceId=${workspaceId}`) return { ok: true, json: async () => ({ workspace: { candidate: [{ id: 'constraint-1', text: 'Workspace-only constraint' }], active: [], archived: [] } }) }
    return { ok: true, json: async () => fixture }
  })
  const panel = registrations[0].component({})
  render(panel.type, panel.props)
  setHook(0, 'constraints')
  setHook(1, fixture)
  setHook(3, { global: { candidate: [], active: [], archived: [] }, workspaces: [{ id: workspaceId, title: 'Registered workspace' }] })
  setHook(9, 'workspace')
  setHook(10, workspaceId)
  const tree = render(panel.type, panel.props)
  effects.at(-1)()
  await new Promise(resolve => setImmediate(resolve))

  const rendered = render(panel.type, panel.props)
  assert.ok(requests.some(item => item.url === `/agent-soul/constraints?workspaceId=${workspaceId}`))
  assert.ok(requests.every(item => item.options.credentials === 'same-origin'))
  assert.match(flattenText(rendered), /Workspace-only constraint/)
  assert.equal(requests.some(item => item.url.includes('workspaceId=undefined')), false)
  setHook(10, 'unregistered-workspace')
  render(panel.type, panel.props)
  effects.at(-1)()
  assert.equal(requests.some(item => item.url.includes('workspaceId=unregistered-workspace')), false)
})

test('filters workspace Skill summaries by registered id and shows empty scope feedback', () => {
  const fixture = {
    modules: {}, persistent: {},
    constraints: { global: { candidate: [], active: [], archived: [] }, workspaces: [] },
    skills: { global: [], workspaces: [
      { id: 'workspace-a', title: 'Same title', skills: [{ name: 'A skill', description: 'A' }] },
      { id: 'workspace-b', title: 'Same title', skills: [{ name: 'B skill', description: 'B' }] },
    ] },
  }
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(0, 'skills')
  setHook(1, fixture)
  setHook(8, 'workspace-b')
  const tree = render(panel.type, panel.props)
  const text = flattenText(tree)
  assert.match(text, /B skill/)
  assert.doesNotMatch(text, /A skill/)

  fixture.skills.workspaces[1].skills = []
  const emptyTree = render(panel.type, panel.props)
  assert.match(flattenText(emptyTree), /noSkills/)
})

test('module switches post independent enabled values to their module endpoint', async () => {
  const requests = []
  const fixture = { modules: { identity: true, state: true, constraints: true, rules: true, skills: false }, persistent: {}, constraints: { global: { candidate: [], active: [], archived: [] }, workspaces: [] }, skills: { global: [], workspaces: [] } }
  const client = loadClient(async (url, options) => {
    requests.push({ url: String(url), options })
    return { ok: true, json: async () => options?.method === 'POST' ? { modules: { ...fixture.modules, skills: true } } : String(url).endsWith('/rules/state') ? { rules: [] } : String(url).endsWith('/constraints') ? fixture.constraints : fixture }
  })
  const panel = client.registrations[0].component({})
  client.render(panel.type, panel.props)
  client.setHook(1, fixture)
  const tree = client.render(panel.type, panel.props)
  const skillsSwitch = findNode(tree, node => node.type === 'input' && node.props?.role === 'switch' && node.props?.['aria-label'] === 'skillsModule')
  assert.ok(skillsSwitch)
  skillsSwitch.props.onChange({ target: { checked: true } })
  await new Promise(resolve => setImmediate(resolve))
  const call = requests.find(item => item.url === '/agent-soul/modules/skills')
  assert.ok(call)
  assert.equal(call.options.method, 'POST')
  assert.deepEqual(JSON.parse(call.options.body), { enabled: true })
  assert.equal(call.options.credentials, 'same-origin')
})

function flattenText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flattenText).join(' ')
  return flattenText(node.props?.children)
}

function findButton(node, label) {
  if (node == null) return undefined
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findButton(item, label)
      if (found) return found
    }
    return undefined
  }
  if (typeof node !== 'object') return undefined
  if (node.type === 'button' && flattenText(node.props?.children) === label) return node
  return findButton(node.props?.children, label)
}

function findNode(node, predicate) {
  if (node == null) return undefined
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findNode(item, predicate)
      if (found) return found
    }
    return undefined
  }
  if (typeof node !== 'object') return undefined
  if (predicate(node)) return node
  return findNode(node.props?.children, predicate)
}

test('renders only bounded Skill summaries and does not read direct Host globals or Skill bodies', () => {
  const { source } = loadClient()
  assert.match(source, /limited\(item\.name, 160\)/)
  assert.match(source, /limited\(item\.description, 500\)/)
  assert.doesNotMatch(source, /item\.(?:body|content|instructions)\b/)
  assert.doesNotMatch(source, /window\.__DSH_|globalThis\.|process\./)
  assert.match(source, /credentials: 'same-origin'/)
})

test('contains the rules and constraints mutation endpoints and bounded form fields', () => {
  const { source } = loadClient()
  assert.match(source, /mutate\(`\$\{API\}\/rules`,/)
  assert.match(source, /\/status`, \{ status: 'active' \}\)/)
  assert.match(source, /\/status`, \{ status: 'paused' \}\)/)
  assert.match(source, /\/status`, \{ status: 'archived' \}\)/)
  assert.match(source, /\/encoded`, \{ ref \}\)/)
  assert.match(source, /undefined, 'DELETE'/)
  assert.match(source, /mutate\(`\$\{API\}\/constraints`, \{ scope: constraintScope/)
  assert.match(source, /maxLength: 600/)
  assert.match(source, /maxLength: 1000/)
})
