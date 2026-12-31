import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

function loadClient(fetchImpl = async () => ({ ok: true, json: async () => ({}) }), rendererFactory = () => { throw new Error('renderer is only created by the overlay') }) {
  let definition
  const registrations = []
  const localeCalls = []
  const requests = []
  const effects = []
  const state = []
  let stateCursor = 0
  const refs = []
  let refCursor = 0
  const listeners = new Map()
  const viewport = { width: 800, height: 600 }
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
    AgentSoulLive2DRenderer: { createLive2DRenderer: rendererFactory },
    window: {
      __ModuleLoader__: { load(value) { definition = value } },
      confirm: () => true,
      requestAnimationFrame: callback => setTimeout(callback, 0),
      cancelAnimationFrame: clearTimeout,
      setTimeout(callback, delay) { return setTimeout(callback, delay === 15000 ? 0 : delay) },
      clearTimeout,
      get innerWidth() { return viewport.width },
      get innerHeight() { return viewport.height },
      addEventListener(name, listener) { listeners.set(name, listener) },
      removeEventListener(name) { listeners.delete(name) },
    },
    AbortController,
    requestAnimationFrame: callback => setTimeout(callback, 0),
    cancelAnimationFrame: clearTimeout,
    document: { addEventListener() {}, removeEventListener() {} },
    setTimeout,
    clearTimeout,
    fetch: (url, options) => {
      requests.push({ url: String(url), options })
      return fetchImpl(url, options)
    },
  }
  const bundle = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const appSource = readFileSync(new URL('../src/client/app/runtime.js', import.meta.url), 'utf8')
  const featureFiles = ['navigation', 'identity', 'state', 'capability', 'mind', 'memory', 'body']
  const featureSource = featureFiles.map(feature => readFileSync(new URL(`../src/client/features/${feature}/index.js`, import.meta.url), 'utf8')).join('\n')
  const source = `${featureSource}\n${appSource}`
  vm.runInNewContext(bundle, sandbox)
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
  return { registrations, localeCalls, requests, effects, source, appSource, featureSource, render(component, props = {}) { stateCursor = 0; refCursor = 0; return component(props) }, setHook(index, value) { state[index] = value }, getHook(index) { return state[index] }, setRef(index, value) { if (!refs[index]) refs[index] = { current: value }; else refs[index].current = value }, getRef(index) { return refs[index] }, listeners, viewport }
}

test('registers Agent Soul global main and sidebar panel with complete locales', () => {
  const { registrations, localeCalls, source } = loadClient()
  const bundle = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.deepEqual(registrations.map(item => item.options.name), ['main', 'sidebar.panellist', 'shell.overlay'])
  assert.equal(registrations[0].options.key, 'agent-soul')
  assert.equal(registrations[1].options.id, 'agent-soul')
  assert.equal(typeof registrations[1].options.label(), 'string')
  const sidebarIcon = registrations[1].component({ size: 24, active: true })
  assert.equal(sidebarIcon.type, 'svg')
  assert.equal(sidebarIcon.props['aria-hidden'], true)
  assert.equal(sidebarIcon.props.viewBox, '0 0 36 36')
  assert.equal(registrations[2].options.id, 'agent-soul-live2d')
  assert.equal(typeof registrations[2].component, 'function')
  assert.equal(localeCalls[0].namespace, 'agentSoul')
  assert.match(source, /t\('governanceRuleNote'\)/)
  assert.match(bundle, /t\('governanceRuleNote'\)/)
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const en = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  const literals = [...source.matchAll(/t\(['"]([A-Za-z0-9_.]+)['"]\)/g)].map(match => match[1])
  for (const key of literals) {
    assert.ok(key in zh, `missing zh locale key ${key}`)
    assert.ok(key in en, `missing en locale key ${key}`)
  }
})

test('keeps shared Client constants inline ahead of the unchanged app loader', () => {
  const bundle = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const appSource = readFileSync(new URL('../src/client/app/runtime.js', import.meta.url), 'utf8')
  const constantsSource = readFileSync(new URL('../src/client/shared/constants.js', import.meta.url), 'utf8')

  assert.match(constantsSource, /var AgentSoulClientConstants/)
  assert.match(appSource, /AgentSoulClientConstants/)
  assert.ok(bundle.indexOf('AgentSoulClientConstants') < bundle.indexOf("window.__ModuleLoader__.load({"))
  assert.ok(bundle.endsWith(appSource), 'app loader source remains the final, verbatim bundle section')
})

test('feature renderers do not call React hooks outside the panel component', () => {
  const { featureSource } = loadClient()
  assert.doesNotMatch(featureSource, /\buse(State|Reducer|Effect|LayoutEffect|Ref|Memo|Callback|Context)\s*\(/)
})

test('module navigation matches the approved order and keeps the governance rule fixture pending', async () => {
  const candidate = {
    id: 'governance-rule-wireframe-fixture',
    title: 'Wireframe rule',
    text: 'Content-display changes start with a confirmed HTML wireframe.',
    scope: 'global',
    evidenceIds: ['evidence-wireframe-fixture'],
    status: 'candidate',
  }
  const evidence = {
    id: 'evidence-wireframe-fixture',
    kind: 'user-correction',
    text: 'User-confirmed global rule fixture; test-only source.',
    source: 'test',
    scope: 'global',
  }
  const data = {
    modules: { identity: true, state: true, rules: true, constraints: true, skills: true, live2d: false },
    emotion: { energy: 52, mood: 4, tone: 'steady' },
    mind: { available: true, governanceRules: [candidate], evidence: [evidence], concepts: [], relations: [] },
    skills: { global: [], workspaces: [] },
  }
  const { registrations, render, setHook, localeCalls } = loadClient()
  const panel = registrations[0].component({})
  setHook(1, data)
  setHook(2, [candidate])
  setHook(3, [evidence])
  const tree = render(panel.type, panel.props)
  const navItems = findNodes(tree, node => node.props?.['data-page-key'])
  assert.deepEqual(navItems.map(node => node.props['data-page-key']), [
    'overview', 'identity', 'state', 'mind', 'memory', 'star', 'body', 'settings',
  ])
  const navLabels = Object.fromEntries(navItems.map(node => [node.props['data-page-key'], flattenText(node).trim()]))
  assert.equal(navLabels.star, 'star')
  assert.equal(navLabels.body, 'body')
  const zh = localeCalls[0].dictionaries.zh
  assert.equal(zh[navLabels.star], '星光体')
  assert.equal(zh[navLabels.body], '肉身体')
  assert.equal(navItems[0].props['aria-current'], 'location')
  assert.equal(navItems[0].props.type, 'button')

  navItems.find(node => node.props['data-page-key'] === 'mind').props.onClick()
  await new Promise(resolve => setTimeout(resolve, 140))
  const mindTree = render(panel.type, panel.props)
  const mindText = flattenText(mindTree)
  assert.match(mindText, /Content-display changes start with a confirmed HTML wireframe\./)
  assert.match(mindText, /User-confirmed global rule fixture; test-only source\./)
  assert.equal(candidate.status, 'candidate')
})

test('renders the approved Mind tabs and keeps unconnected Memory read-only', async () => {
  const data = {
    modules: { identity: true, state: true, rules: true, constraints: true, skills: true, live2d: false },
    mind: {
      available: true,
      governanceRules: [],
      evidence: [{ id: 'evidence-1', kind: 'user-correction', text: 'A', source: 'test', scope: 'workspace' }],
      concepts: [{ id: 'concept-1', name: 'Concept', status: 'active' }],
      relations: [{ id: 'relation-1', from: 'concept-1', to: 'concept-1', type: 'related', status: 'candidate' }],
    },
    skills: { global: [], workspaces: [] },
  }
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(1, data)
  setHook(2, [])
  setHook(3, data.mind.evidence)
  setHook(0, 'mind')
  const mindTree = render(panel.type, panel.props)
  const tabs = findNodes(mindTree, node => node.props?.['data-mind-tab'])
  assert.deepEqual(tabs.map(node => node.props['data-mind-tab']), ['summary', 'evidence', 'governanceRules', 'agents', 'knowledge', 'ontology'])
  tabs.find(node => node.props['data-mind-tab'] === 'knowledge').props.onClick()
  const knowledgeTree = render(panel.type, panel.props)
  assert.match(flattenText(knowledgeTree), /relation-1/)

  setHook(0, 'memory')
  const memoryTree = render(panel.type, panel.props)
  assert.match(flattenText(memoryTree), /待接线/)
  assert.equal(findNode(memoryTree, node => node.type === 'form'), undefined)
  assert.equal(findNode(memoryTree, node => node.type === 'button' && /保存|撤销/.test(flattenText(node))), undefined)
})

test('renders stored Mind evidence with structured source metadata', () => {
  const data = {
    modules: { identity: true, state: true, rules: true, constraints: true, skills: true, live2d: false },
    mind: {
      available: true,
      rules: [],
      constraints: [],
      evidence: [{
        id: 'mind-evidence-1',
        kind: 'user-correction',
        text: '保持提交后等待推送确认',
        source: { type: 'user-message', message: '推送需要等我确认' },
        scope: 'global',
        extracted: true,
      }, {
        id: 'mind-evidence-2',
        kind: 'user-correction',
        text: '尚未提炼的证据',
        source: 'session',
        scope: 'global',
        extracted: false,
      }],
      concepts: [],
      relations: [],
    },
    constraints: { global: { candidate: [], active: [], archived: [] }, workspaces: [] },
    skills: { global: [], workspaces: [] },
  }
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(1, data)
  setHook(2, [])
  setHook(3, data.mind.evidence)
  setHook(0, 'mind')
  let tree = render(panel.type, panel.props)
  const text = flattenText(tree)
  assert.match(text, /mind-evidence-1/)
  assert.match(text, /保持提交后等待推送确认/)
  assert.match(text, /extracted/)
  assert.match(text, /pendingExtraction/)
  const detailButton = findNode(tree, node => node.type === 'button' && flattenText(node) === '详情')
  assert.ok(detailButton)
  assert.equal(detailButton.props['aria-expanded'], false)
  detailButton.props.onClick()
  tree = render(panel.type, panel.props)
  const detail = findNode(tree, node => node.props?.id === 'as-evidence-detail-mind-evidence-1')
  assert.ok(detail)
  const detailText = flattenText(detail)
  assert.match(detailText, /user-correction/)
  assert.match(detailText, /user-message/)
  assert.match(detailText, /推送需要等我确认/)
})

test('submits confirmed manual extraction for selected evidence', async () => {
  const data = {
    modules: { mind: true },
    mind: {
      available: true,
      rules: [],
      constraints: [],
      evidence: [{
        id: 'evidence-selected',
        kind: 'user-correction',
        text: 'Keep extraction manual when explicitly selected',
        source: { type: 'user-message', message: 'Select this evidence' },
        scope: 'global',
      }],
      concepts: [],
      relations: [],
    },
  }
  const requests = []
  const { registrations, render, setHook } = loadClient(async (url, options = {}) => {
    requests.push({ url: String(url), options })
    if (String(url) === '/agent-soul/status') return { ok: true, json: async () => data }
    if (String(url) === '/agent-soul/mind/state') return { ok: true, json: async () => ({ governanceRules: [], evidence: data.mind.evidence, concepts: [], relations: [] }) }
    if (String(url) === '/agent-soul/mind/extraction') return { ok: true, json: async () => ({ governanceRules: [{ id: 'new-rule', status: 'candidate' }] }) }
    return { ok: true, json: async () => ({}) }
  })
  const panel = registrations[0].component({})
  setHook(1, data)
  setHook(2, [])
  setHook(3, data.mind.evidence)
  setHook(0, 'mind')
  setHook(15, 'mind:evidence')
  setHook(27, ['evidence-selected'])
  const tree = render(panel.type, panel.props)
  const button = findButton(tree, 'extractSelected')
  assert.ok(button)
  assert.equal(button.props.disabled, false)
  button.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  const request = requests.find(item => item.url === '/agent-soul/mind/extraction' && item.options.method === 'POST')
  assert.ok(request)
  assert.deepEqual(JSON.parse(request.options.body), {
    action: 'extract',
    confirmed: true,
    evidenceIds: ['evidence-selected'],
    scope: 'global',
  })
})

test('loads AGENTS.md documents for the Mind workspace and renders their content', async () => {
  const globalDocument = { scope: 'global', path: '/home/AGENTS.md', exists: true, content: 'Global AGENTS rule', version: 'v1', truncated: false }
  const workspaceDocument = { scope: 'workspace', workspaceId: 'workspace-1', path: '/project/AGENTS.md', exists: true, content: 'Workspace AGENTS rule', version: 'v2', truncated: false }
  const status = { modules: { mind: true }, mind: { available: true, rules: [], constraints: [], evidence: [], concepts: [], relations: [] }, constraints: { workspaces: [] }, skills: { global: [], workspaces: [] } }
  const requests = []
  const { registrations, render, setHook, effects } = loadClient(async url => {
    requests.push(String(url))
    if (String(url) === '/agent-soul/status') return { ok: true, json: async () => status }
    if (String(url) === '/agent-soul/mind/state') return { ok: true, json: async () => ({ governanceRules: [], evidence: [], concepts: [], relations: [] }) }
    if (String(url) === '/agent-soul/workspaces') return { ok: true, json: async () => ({ workspaces: [{ id: 'workspace-1', title: 'Project' }] }) }
    if (String(url) === '/agent-soul/agents?scope=global') return { ok: true, json: async () => ({ document: globalDocument }) }
    if (String(url) === '/agent-soul/agents?scope=workspace&workspaceId=workspace-1') return { ok: true, json: async () => ({ document: workspaceDocument }) }
    return { ok: true, json: async () => ({}) }
  })
  const panel = registrations[0].component({})
  setHook(1, status)
  setHook(2, [])
  setHook(3, [])
  setHook(0, 'mind')
  setHook(15, 'mind:agents')
  setHook(24, [{ id: 'workspace-1', title: 'Project' }])
  let tree = render(panel.type, panel.props)
  for (const effect of effects) void effect()
  await new Promise(resolve => setTimeout(resolve, 30))
  tree = render(panel.type, panel.props)
  const text = flattenText(tree)
  assert.ok(requests.includes('/agent-soul/agents?scope=global'))
  assert.ok(requests.includes('/agent-soul/agents?scope=workspace&workspaceId=workspace-1'))
  assert.match(text, /Global AGENTS rule/)
  assert.match(text, /\/home\/AGENTS\.md/)
  assert.doesNotMatch(text, /Workspace AGENTS rule/)
  const selector = findNode(tree, node => node.type === 'select' && node.props?.['aria-label'] === '选择 AGENTS.md')
  assert.ok(selector)
  selector.props.onChange({ target: { value: 'workspace:workspace-1' } })
  tree = render(panel.type, panel.props)
  const workspaceText = flattenText(tree)
  assert.match(workspaceText, /Workspace AGENTS rule/)
  assert.match(workspaceText, /\/project\/AGENTS\.md/)
})

test('loads global and workspace Skill summaries for the Star capability', async () => {
  const status = { modules: { capability: true }, capability: { available: true }, constraints: { workspaces: [] }, skills: { global: [], workspaces: [] } }
  const requests = []
  const { registrations, render, setHook, effects } = loadClient(async url => {
    requests.push(String(url))
    if (String(url) === '/agent-soul/status') return { ok: true, json: async () => status }
    if (String(url) === '/agent-soul/mind/state') return { ok: true, json: async () => ({ governanceRules: [], evidence: [], concepts: [], relations: [] }) }
    if (String(url) === '/agent-soul/workspaces') return { ok: true, json: async () => ({ workspaces: [{ id: 'workspace-1', title: 'Project' }] }) }
    if (String(url) === '/agent-soul/skills') return { ok: true, json: async () => ({ skills: [{ name: 'global-skill', description: 'Global description', source: 'user-dsh' }] }) }
    if (String(url) === '/agent-soul/skills?workspaceId=workspace-1') return { ok: true, json: async () => ({ skills: [{ name: 'project-skill', description: 'Project description', file: '.dsh/skills/project-skill/SKILL.md', version: 'v1' }] }) }
    return { ok: true, json: async () => ({}) }
  })
  const panel = registrations[0].component({})
  setHook(1, status)
  setHook(2, [])
  setHook(3, [])
  setHook(0, 'star')
  setHook(15, 'star')
  setHook(17, 'workspace-1')
  setHook(14, 'all')
  setHook(24, [{ id: 'workspace-1', title: 'Project' }])
  let tree = render(panel.type, panel.props)
  for (const effect of effects) void effect()
  await new Promise(resolve => setTimeout(resolve, 30))
  tree = render(panel.type, panel.props)
  const text = flattenText(tree)
  assert.ok(requests.includes('/agent-soul/skills'))
  assert.ok(requests.includes('/agent-soul/skills?workspaceId=workspace-1'))
  assert.match(text, /global-skill/)
  assert.match(text, /Global description/)
  assert.match(text, /project-skill/)
  assert.match(text, /Project description/)
})

test('ships Live2D renderer in the Agent Soul client bundle', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')

  assert.match(source, /AgentSoulLive2DRenderer/)
  assert.match(source, /createLive2DRenderer/)
  assert.match(source, /LIVE2D_MODEL: '\/agent-soul\/live2d\/Hiyori\/Hiyori\.model3\.json'/)
  assert.doesNotMatch(source, /require\(['"]dsh-agent-soul-live2d-renderer['"]\)/)
  assert.doesNotMatch(source, /esm\.sh\//)
  assert.equal(manifest.dependencies['dsh-agent-soul-live2d-renderer'], undefined)
  assert.equal(manifest.dsh.client.external?.includes('dsh-agent-soul-live2d-renderer') ?? false, false)
  assert.doesNotMatch(patch, /dsh-agent-soul-live2d-renderer/)
})

test('registers the Live2D body in a separate root overlay', () => {
  const { registrations, render, source, effects, setHook, setRef, getRef, getHook, listeners, viewport } = loadClient()
  const overlay = registrations.find(item => item.options.name === 'shell.overlay')

  assert.ok(overlay, 'Live2D body should not replace the Agent Soul panel')
  assert.equal(overlay.options.id, 'agent-soul-live2d')
  assert.equal(typeof overlay.component, 'function')
  const element = overlay.component({})
  setHook(0, true)
  setHook(4, { x: 100, y: 120 })
  const tree = render(element.type, element.props)
  assert.ok(findNode(tree, node => node.props?.role === 'group' && node.props?.['aria-label'] === 'live2dTitle'))
  assert.ok(findNode(tree, node => node.type === 'canvas' && node.props?.role === 'img'))
  const moveHandle = findNode(tree, node => node.props?.['aria-label'] === 'live2dMove')
  const moveHint = findNode(tree, node => node.props?.id === 'as-live2d-move-hint')
  assert.ok(moveHandle)
  assert.equal(moveHandle.props['aria-describedby'], 'as-live2d-move-hint')
  assert.equal(moveHint?.props?.className, 'as-sr-only')
  assert.equal(moveHint?.props?.style?.position, 'absolute')
  assert.equal(moveHint?.props?.style?.width, '1px')
  assert.equal(moveHint?.props?.style?.height, '1px')
  assert.equal(moveHint?.props?.style?.overflow, 'hidden')
  assert.equal(moveHint?.props?.style?.whiteSpace, 'nowrap')
  assert.equal(typeof moveHandle.props.onKeyDown, 'function')
  assert.equal(typeof moveHandle.props.onPointerDown, 'function')
  assert.equal(typeof moveHandle.props.onPointerMove, 'function')
  assert.equal(typeof moveHandle.props.onPointerUp, 'function')
  assert.equal(typeof moveHandle.props.onPointerCancel, 'function')
  assert.equal(moveHandle.props.title, 'live2dMoveHint')
  assert.equal(moveHandle.props.style.cursor, 'grab')
  assert.equal(moveHandle.props.style.touchAction, 'none')
  assert.match(source, /addEventListener\('resize'/)
  const bounds = { left: 100, top: 120, width: 192, height: 340 }
  setRef(0, { getBoundingClientRect: () => bounds })
  effects[1]()
  let prevented = false
  moveHandle.props.onKeyDown({ key: 'ArrowRight', preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  assert.equal(getHook(4).x, 110)
  assert.equal(getHook(4).y, 120)
  let moved = render(element.type, element.props)
  assert.equal(moved.props.style.left, '110px')
  assert.equal(moved.props.style.top, '120px')
  viewport.width = 250
  listeners.get('resize')()
  moved = render(element.type, element.props)
  assert.equal(moved.props.style.left, '50px')
  setHook(4, { x: 180, y: 120 })
  setHook(1, false)
  const hidden = render(element.type, element.props)
  assert.equal(hidden.props.ref, getRef(0))
  assert.ok(findNode(hidden, node => node.props?.['aria-label'] === 'live2dShow'))
  assert.equal(findNode(hidden, node => node.type === 'canvas'), undefined)
  setRef(0, { getBoundingClientRect: () => ({ left: 180, top: 120, width: 82, height: 38 }) })
  viewport.width = 150
  listeners.get('resize')()
  assert.equal(getHook(4).x, 60)
  setHook(1, true)
  const restored = render(element.type, element.props)
  assert.equal(restored.props.ref, getRef(0))
  setRef(0, { getBoundingClientRect: () => ({ left: 60, top: 120, width: 192, height: 340 }) })
  effects.at(-2)()
  assert.equal(getHook(4).x, 8)
  assert.equal(findNode(tree, node => node.props?.['aria-label'] === 'live2dPause'), undefined)
  assert.ok(findNode(tree, node => node.props?.['aria-label'] === 'live2dHide'))
  const credit = findNode(tree, node => node.props?.className === 'as-live2d-credit')
  assert.equal(credit?.type, 'p')
  assert.deepEqual(credit?.props?.children, ['live2dCreditNotice'])
})

test('bounds the Live2D overlay and keeps it from intercepting page clicks', () => {
  const { registrations, render, setHook } = loadClient()
  const overlay = registrations.find(item => item.options.name === 'shell.overlay')
  const element = overlay.component({})
  setHook(0, true)
  const tree = render(element.type, element.props)
  const group = findNode(tree, node => node.props?.role === 'group' && node.props?.['aria-label'] === 'live2dTitle')
  assert.equal(group.props.style.width, '192px')
  assert.equal(group.props.style.height, '360px')
  assert.equal(group.props.style.pointerEvents, 'none')
  assert.equal(group.props.style.left, '592px')
  assert.equal(group.props.style.top, '224px')
  assert.equal(group.props.style['--ui-border'], 'var(--dsw-alias-border-l1,#e5e7eb)')
  const canvas = findNode(tree, node => node.type === 'canvas')
  assert.equal(canvas.props.style.pointerEvents, 'none')
  const move = findNode(tree, node => node.props?.['aria-label'] === 'live2dMove')
  assert.match(move.props.className, /as-live2d-control/)
  assert.equal(move.props.style.position, 'absolute')
  assert.equal(move.props.style.pointerEvents, 'auto')
  const credit = findNode(tree, node => node.props?.className === 'as-live2d-credit')
  assert.equal(credit.props.style.pointerEvents, 'none')
})

test('moves the Live2D overlay by pointer drag within the viewport', () => {
  const { registrations, render, setHook, setRef, getHook, viewport } = loadClient()
  const overlay = registrations.find(item => item.options.name === 'shell.overlay')
  const element = overlay.component({})
  setHook(0, true)
  setHook(4, { x: 100, y: 120 })
  setRef(0, { getBoundingClientRect: () => ({ width: 192, height: 360 }) })
  let tree = render(element.type, element.props)
  const move = findNode(tree, node => node.props?.['aria-label'] === 'live2dMove')

  let captured
  let released
  const target = { setPointerCapture: id => { captured = id }, releasePointerCapture: id => { released = id } }
  const event = (overrides = {}) => ({ pointerId: 7, button: 0, clientX: 120, clientY: 140, currentTarget: target, preventDefault() {}, stopPropagation() {}, ...overrides })
  move.props.onPointerDown(event())
  assert.equal(captured, 7)
  move.props.onPointerMove(event({ clientX: 150, clientY: 160 }))
  assert.equal(getHook(4).x, 130)
  assert.equal(getHook(4).y, 140)
  tree = render(element.type, element.props)
  assert.equal(tree.props.style.left, '130px')
  assert.equal(tree.props.style.top, '140px')

  move.props.onPointerMove(event({ pointerId: 8, clientX: 999, clientY: 999 }))
  assert.equal(getHook(4).x, 130)
  assert.equal(getHook(4).y, 140)
  move.props.onPointerMove(event({ clientX: 5000, clientY: 5000 }))
  assert.equal(getHook(4).x, viewport.width - 192 - 8)
  assert.equal(getHook(4).y, viewport.height - 360 - 8)

  move.props.onPointerUp(event({ clientX: 5000, clientY: 5000 }))
  assert.equal(released, 7)
  move.props.onPointerMove(event({ clientX: 20, clientY: 20 }))
  assert.equal(getHook(4).x, viewport.width - 192 - 8)
  assert.equal(getHook(4).y, viewport.height - 360 - 8)
})

test('does not bind the Live2D renderer lifecycle to its own status state', () => {
  const { appSource } = loadClient()
  assert.match(appSource, /\[enabled, visible, retryKey\]\)/, 'renderer lifecycle should not rerun when status changes')
  assert.doesNotMatch(appSource, /\[enabled, visible, status\]\)/)
})

test('Live2D retry resets the status and triggers a fresh renderer lifecycle', () => {
  const { registrations, render, setHook, getHook } = loadClient()
  const overlay = registrations.find(item => item.options.name === 'shell.overlay')
  const element = overlay.component({})
  setHook(0, true)
  setHook(2, 'error')
  const tree = render(element.type, element.props)
  const retry = findNode(tree, node => node.props?.['aria-label'] === 'live2dRetry')
  assert.ok(retry)
  retry.props.onClick()
  assert.equal(getHook(2), 'idle')
  assert.equal(getHook(5), 1)
})

test('retries a transient Live2D model load without recreating the renderer', async () => {
  let loads = 0
  let created = 0
  let destroyed = 0
  const { registrations, render, effects, setHook, getHook, setRef } = loadClient(undefined, () => {
    created += 1
    return {
      initialize: async () => {},
      loadModel: async () => { loads += 1; if (loads === 1) throw new Error('503') },
      destroy() { destroyed += 1 },
    }
  })
  const overlay = registrations.find(item => item.options.name === 'shell.overlay')
  const element = overlay.component({})
  setHook(0, true)
  render(element.type, element.props)
  setRef(1, {})
  effects.at(-1)()
  await new Promise(resolve => setTimeout(resolve, 900))
  assert.equal(loads, 2)
  assert.equal(getHook(2), 'ready')
  assert.equal(created, 1)
  assert.equal(destroyed, 0)
})

test('turns a stalled Live2D initialization into a retryable error and destroys the renderer', async () => {
  let destroyed = 0
  const { registrations, render, effects, getHook, setHook, setRef } = loadClient(undefined, () => ({ initialize: () => new Promise(() => {}), destroy() { destroyed += 1 } }))
  const overlay = registrations.find(item => item.options.name === 'shell.overlay')
  const element = overlay.component({})
  setHook(0, true)
  render(element.type, element.props)
  setRef(1, {})
  for (const effect of effects) effect()
  await new Promise(resolve => setTimeout(resolve, 20))

  assert.equal(getHook(2), 'error')
  assert.ok(destroyed > 0)
})

test('loads the declared status and Mind state endpoints with same-origin credentials', async () => {
  const fixture = { modules: { identity: true, state: false, rules: true, constraints: true, skills: false }, persistent: { rules: true, constraints: false }, emotion: { energy: 42, mood: 3, tone: 'steady' }, skills: { global: [], workspaces: [] } }
  const mindState = { governanceRules: [], evidence: [], concepts: [], relations: [] }
  const { registrations, effects, requests, render } = loadClient(async path => ({ ok: true, json: async () => String(path).endsWith('/mind/state') ? mindState : fixture }))
  const panelElement = registrations[0].component({})
  render(panelElement.type, panelElement.props)
  for (const effect of effects) effect()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requests.map(item => item.url).sort(), [
    '/agent-soul/mind/state', '/agent-soul/status',
  ])
  assert.ok(requests.every(item => item.options.credentials === 'same-origin'))
  assert.ok(requests.every(item => item.options.signal instanceof AbortSignal))
  const tree = render(panelElement.type, panelElement.props)
  const text = flattenText(tree)
  assert.match(text, /4 \/ 6 模块已加载/)
  assert.match(text, /energy 42/)
})

test('submits a workspace-scoped governance rule through the unified Mind route', async () => {
  const workspaceId = 'registered-workspace-1'
  const fixture = { modules: {}, persistent: {}, skills: { global: [], workspaces: [] } }
  const mindState = { governanceRules: [], evidence: [], concepts: [], relations: [] }
  const requests = []
  const { registrations, render, setHook } = loadClient(async (path, options = {}) => {
    requests.push({ url: String(path), options })
    if (String(path) === '/agent-soul/status') return { ok: true, json: async () => fixture }
    if (String(path) === '/agent-soul/mind/state') return { ok: true, json: async () => mindState }
    if (String(path) === '/agent-soul/mind/governance-rules') return { ok: true, json: async () => ({ rule: { id: 'rule-1', status: 'candidate' } }) }
    return { ok: true, json: async () => ({}) }
  })
  const panel = registrations[0].component({})
  setHook(1, fixture)
  setHook(2, [])
  setHook(3, [])
  setHook(0, 'mind')
  setHook(15, 'mind:governanceRules')
  setHook(9, 'workspace')
  setHook(10, workspaceId)
  setHook(20, 'Workspace rule')
  setHook(21, 'Keep this workspace rule')
  setHook(24, [{ id: workspaceId, title: 'Registered workspace' }])
  const tree = render(panel.type, panel.props)
  const form = findNode(tree, node => node.type === 'form' && node.props?.className === 'as-form as-governance-rule-form')
  assert.ok(form)
  form.props.onSubmit({ preventDefault() {} })
  await new Promise(resolve => setImmediate(resolve))
  const request = requests.find(item => item.url === '/agent-soul/mind/governance-rules' && item.options.method === 'POST')
  assert.ok(request)
  assert.deepEqual(JSON.parse(request.options.body), {
    action: 'propose',
    title: 'Workspace rule',
    text: 'Keep this workspace rule',
    scope: 'workspace',
    workspaceId,
    evidenceIds: [],
  })
  assert.ok(requests.every(item => item.options.credentials === 'same-origin'))
})

test('new governance rule opens the right drawer and closes from its close button', () => {
  const fixture = { modules: {}, persistent: {}, skills: { global: [], workspaces: [] } }
  const mindState = { governanceRules: [], evidence: [], concepts: [], relations: [] }
  const { registrations, render, setHook, getHook } = loadClient(async path => {
    if (String(path) === '/agent-soul/status') return { ok: true, json: async () => fixture }
    if (String(path) === '/agent-soul/mind/state') return { ok: true, json: async () => mindState }
    return { ok: true, json: async () => ({}) }
  })
  const panel = registrations[0].component({})
  setHook(1, fixture)
  setHook(2, [])
  setHook(3, [])
  setHook(0, 'mind')
  setHook(15, 'mind:governanceRules')
  setHook(30, false)
  let tree = render(panel.type, panel.props)
  let layer = findNode(tree, node => node.props?.className?.split(' ').includes('as-drawer-layer'))
  assert.ok(layer)
  assert.doesNotMatch(layer.props.className, /\bopen\b/)
  const newRule = findNode(tree, node => node.type === 'button' && flattenText(node) === 'newGovernanceRule')
  assert.ok(newRule)
  newRule.props.onClick()
  assert.equal(getHook(30), true)
  tree = render(panel.type, panel.props)
  layer = findNode(tree, node => node.props?.className?.split(' ').includes('as-drawer-layer'))
  assert.match(layer.props.className, /\bopen\b/)
  const close = findNode(tree, node => node.type === 'button' && node.props?.['aria-label'] === 'close')
  assert.ok(close)
  close.props.onClick()
  assert.equal(getHook(30), false)
})

test('written governance rules are labeled and delete confirmation explains AGENTS revocation', () => {
  const rules = [
    { id: 'rule-approved', title: 'Approved rule', text: 'Approved text', scope: 'global', status: 'archived', archiveReason: 'approved' },
    { id: 'rule-legacy', title: 'Legacy rule', text: 'Legacy text', scope: 'global', status: 'archived' },
    { id: 'rule-manual', title: 'Manual archive', text: 'Manual text', scope: 'global', status: 'archived' },
  ]
  const data = { mind: { governanceRules: rules, evidence: [], concepts: [], relations: [] } }
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(1, data)
  setHook(2, rules)
  setHook(3, [])
  setHook(26, { global: { scope: 'global', content: '<!-- dsh-agent-soul-constraint:rule-legacy -->\nLegacy text' }, workspaces: [] })
  setHook(0, 'mind')
  setHook(15, 'mind:governanceRules')
  const tree = render(panel.type, panel.props)
  const row = id => findNode(tree, node => node.type === 'article' && node.props?.key === id)
  assert.match(flattenText(row('rule-approved')), /writtenToAgents/)
  assert.match(flattenText(row('rule-legacy')), /writtenToAgents/)
  assert.match(flattenText(row('rule-manual')), /archived/)
  const remove = findNode(row('rule-approved'), node => node.type === 'button' && node.props?.['aria-label'] === 'remove')
  assert.ok(remove)
  remove.props.onClick({ stopPropagation() {} })
  const dialog = findNode(render(panel.type, panel.props), node => node.type === 'div' && node.props?.role === 'dialog' && node.props?.['aria-labelledby'] === 'as-confirm-title')
  assert.ok(dialog)
  assert.match(flattenText(dialog), /confirmRevokeDelete/)
})

test('filters workspace Skill summaries by registered id and shows empty scope feedback', async () => {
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
  setHook(1, fixture)
  setHook(14, 'workspace')
  setHook(17, 'workspace-b')
  findNodes(render(panel.type, panel.props), node => node.props?.['data-page-key']).find(node => node.props['data-page-key'] === 'star').props.onClick()
  await new Promise(resolve => setTimeout(resolve, 130))
  const tree = render(panel.type, panel.props)
  const text = flattenText(tree)
  assert.match(text, /B skill/)
  assert.doesNotMatch(text, /A skill/)

  fixture.skills.workspaces[1].skills = []
  const emptyTree = render(panel.type, panel.props)
  assert.match(flattenText(emptyTree), /noSkills/)
})

test('module switches post independent enabled values, including Live2D, to their module endpoint', async () => {
  const requests = []
  const fixture = { modules: { identity: true, state: true, constraints: true, rules: true, skills: false, live2d: false }, persistent: {}, constraints: { global: { candidate: [], active: [], archived: [] }, workspaces: [] }, skills: { global: [], workspaces: [] } }
  const client = loadClient(async (url, options) => {
    requests.push({ url: String(url), options })
    return { ok: true, json: async () => options?.method === 'POST' ? { modules: { ...fixture.modules, live2d: true } } : String(url).endsWith('/rules/state') ? { rules: [] } : String(url).endsWith('/constraints') ? fixture.constraints : fixture }
  })
  const panel = client.registrations[0].component({})
  client.render(panel.type, panel.props)
  client.setHook(1, fixture)
  client.setHook(0, 'settings')
  client.setHook(15, 'settings')
  const tree = client.render(panel.type, panel.props)
  const live2dSwitch = findNode(tree, node => node.type === 'button' && node.props?.role === 'switch' && node.props?.['aria-labelledby'] === 'as-module-label-live2d')
  assert.ok(live2dSwitch)
  assert.equal(live2dSwitch.props['aria-checked'], false)
  live2dSwitch.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  const call = requests.find(item => item.url === '/agent-soul/modules/live2d')
  assert.ok(call)
  assert.equal(call.options.method, 'POST')
  assert.deepEqual(JSON.parse(call.options.body), { enabled: true })
  assert.equal(call.options.credentials, 'same-origin')
})

test('does not render or create the Live2D renderer when its module is disabled', async () => {
  let rendererCreated = false
  const client = loadClient(async url => ({ ok: true, json: async () => String(url).endsWith('/status') ? { modules: { live2d: false } } : {} }), () => { rendererCreated = true; return { destroy() {} } })
  const overlay = client.registrations[2].component({})
  const firstEffect = client.effects.length
  assert.equal(client.render(overlay.type, overlay.props), null)
  await client.effects[firstEffect]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(client.render(overlay.type, overlay.props), null)
  assert.equal(rendererCreated, false)
})

test('disabling the Live2D module cleans up an active renderer', async () => {
  let destroyed = 0
  const client = loadClient(undefined, () => ({ initialize: async () => {}, loadModel: async () => {}, destroy() { destroyed += 1 } }))
  const overlay = client.registrations[2].component({})
  client.setHook(0, true)
  client.render(overlay.type, overlay.props)
  client.setRef(1, {})
  const effectStart = client.effects.length - 3
  const cleanup = client.effects[effectStart + 2]()
  await new Promise(resolve => setImmediate(resolve))
  client.setHook(0, false)
  assert.equal(client.render(overlay.type, overlay.props), null)
  cleanup()
  assert.equal(destroyed, 1)
})

test('disabling during Live2D initialization destroys the renderer immediately', () => {
  let destroyed = 0
  const client = loadClient(undefined, () => ({ initialize: () => new Promise(() => {}), destroy() { destroyed += 1 } }))
  const overlay = client.registrations[2].component({})
  client.setHook(0, true)
  client.render(overlay.type, overlay.props)
  client.setRef(1, {})
  const cleanup = client.effects.at(-1)()
  assert.equal(destroyed, 0)
  client.setHook(0, false)
  assert.equal(client.render(overlay.type, overlay.props), null)
  cleanup()
  assert.equal(destroyed, 1)
})

test('keeps a successful Live2D toggle when an unrelated refresh endpoint fails', async () => {
  const fixture = { modules: { identity: true, state: true, constraints: true, rules: true, skills: true, live2d: false }, skills: { global: [], workspaces: [] } }
  const client = loadClient(async (url, options) => {
    if (options?.method === 'POST') return { ok: true, json: async () => ({ modules: { ...fixture.modules, live2d: true } }) }
    if (String(url).endsWith('/mind/state')) throw new Error('mind state unavailable')
    return { ok: true, json: async () => fixture }
  })
  const panel = client.registrations[0].component({})
  client.render(panel.type, panel.props)
  client.setHook(1, fixture)
  client.setHook(0, 'settings')
  client.setHook(15, 'settings')
  const tree = client.render(panel.type, panel.props)
  const toggle = findNode(tree, node => node.type === 'button' && node.props?.role === 'switch' && node.props?.['aria-labelledby'] === 'as-module-label-live2d')
  assert.ok(toggle)
  toggle.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))
  const updated = client.render(panel.type, panel.props)
  const live2d = findNode(updated, node => node.type === 'button' && node.props?.role === 'switch' && node.props?.['aria-labelledby'] === 'as-module-label-live2d')
  assert.equal(live2d.props['aria-checked'], true)
})

test('does not let an older status refresh overwrite a newer Live2D toggle', async () => {
  const fixture = { modules: { identity: true, state: true, constraints: true, rules: true, skills: true, live2d: false }, constraints: { global: { candidate: [], active: [], archived: [] }, workspaces: [] }, skills: { global: [], workspaces: [] } }
  let resolveStaleStatus
  let statusCalls = 0
  const client = loadClient(async (url, options) => {
    if (options?.method === 'POST') return { ok: true, json: async () => ({ modules: { ...fixture.modules, live2d: true } }) }
    if (String(url).endsWith('/status')) {
      statusCalls += 1
      if (statusCalls === 1) return new Promise(resolve => { resolveStaleStatus = resolve })
      return { ok: true, json: async () => ({ ...fixture, modules: { ...fixture.modules, live2d: true } }) }
    }
    return { ok: true, json: async () => String(url).endsWith('/constraints') ? fixture.constraints : { rules: [], ...fixture } }
  })
  const panel = client.registrations[0].component({})
  client.render(panel.type, panel.props)
  client.setHook(1, fixture)
  client.setHook(0, 'settings')
  client.setHook(15, 'settings')
  const tree = client.render(panel.type, panel.props)
  findNode(tree, node => node.type === 'button' && node.props?.['aria-label'] === 'refresh').props.onClick()
  const toggle = findNode(tree, node => node.type === 'button' && node.props?.role === 'switch' && node.props?.['aria-labelledby'] === 'as-module-label-live2d')
  toggle.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))
  resolveStaleStatus({ ok: true, json: async () => fixture })
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))
  const updated = client.render(panel.type, panel.props)
  const live2d = findNode(updated, node => node.type === 'button' && node.props?.role === 'switch' && node.props?.['aria-labelledby'] === 'as-module-label-live2d')
  assert.equal(live2d.props['aria-checked'], true)
})

test('overview summarizes module state without review actions and settings contains only module switches', async () => {
  const fixture = {
    modules: { identity: true, state: true, constraints: true, rules: true, skills: false },
    persistent: { rules: true, constraints: false },
    emotion: { energy: 72, mood: 61, tone: 'steady' },
    rules: { candidate: 1, active: 2, paused: 0, archived: 0 },
    constraints: { global: { candidate: [], active: [], archived: [] }, workspaces: [] },
    skills: { global: [], workspaces: [] },
  }
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(1, fixture)
  setHook(2, [{ id: 'rule-1', title: 'Review this rule', text: 'Keep the rule visible.', scope: 'global', status: 'candidate' }])
  setHook(3, [{ id: 'evidence-1', kind: 'user-correction', text: 'Review this evidence.', scope: 'global' }])

  const overview = render(panel.type, panel.props)
  const overviewText = flattenText(overview)
  assert.doesNotMatch(overviewText, /Review this rule/)
  assert.doesNotMatch(overviewText, /Review this evidence\./)
  assert.match(overviewText, /energy 72/)
  assert.match(overviewText, /persistent/)
  assert.equal(findNodes(overview, node => node.type === 'input' && node.props?.role === 'switch').length, 0)

  const navItems = findNodes(overview, node => node.type === 'button' && node.props?.['data-page-key'])
  assert.equal(navItems.length, 8)
  assert.equal(navItems[7].props['data-page-key'], 'settings')
  navItems[7].props.onClick()
  await new Promise(resolve => setTimeout(resolve, 130))
  const settings = render(panel.type, panel.props)
  assert.ok(findNodes(settings, node => node.type === 'button' && node.props?.role === 'switch').length > 0)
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

function findNodes(node, predicate, found = []) {
  if (node == null) return found
  if (Array.isArray(node)) {
    for (const item of node) findNodes(item, predicate, found)
    return found
  }
  if (typeof node !== 'object') return found
  if (predicate(node)) found.push(node)
  findNodes(node.props?.children, predicate, found)
  return found
}

test('renders only bounded Skill summaries and does not read direct Host globals or Skill bodies', () => {
  const { appSource, featureSource } = loadClient()
  assert.match(featureSource, /limited\(item\.name, 160\)/)
  assert.match(featureSource, /limited\(item\.description, 500\)/)
  assert.doesNotMatch(featureSource, /item\.(?:body|content|instructions)\b/)
  assert.doesNotMatch(appSource, /window\.__DSH_|globalThis\.|process\./)
  assert.match(appSource, /credentials: 'same-origin'/)
})

test('keeps the full Agent Soul panel vertically scrollable inside the fixed main slot', () => {
  const { source } = loadClient()
  const rootRule = source.match(/\.as-root\{([^}]*)\}/)?.[1] ?? ''
  const contentRule = source.match(/\.as-panel-content\{([^}]*)\}/)?.[1] ?? ''

  assert.match(rootRule, /height:100%/)
  assert.match(rootRule, /min-height:0/)
  assert.match(rootRule, /overflow:hidden/)
  assert.match(contentRule, /min-height:0/)
  assert.match(contentRule, /overflow-y:auto/)
})

test('contains unified governance rule mutation endpoints and bounded form fields', () => {
  const { source } = loadClient()
  assert.match(source, /mutate\(`\$\{API\}\/mind\/governance-rules`/)
  assert.match(source, /action: 'propose'/)
  assert.match(source, /action: 'approve'/)
  assert.match(source, /action: 'archive'/)
  assert.match(source, /action: 'delete'/)
  assert.match(source, /`\$\{API\}\/mind\/concepts\/\$\{encodeURIComponent\(item\.id\)\}\/status`/)
  assert.match(source, /`\$\{API\}\/mind\/relations\/\$\{encodeURIComponent\(item\.id\)\}\/status`/)
  assert.match(source, /maxLength: 600/)
  assert.match(source, /maxLength: 1000/)
  assert.doesNotMatch(source, /\/agent-soul\/constraints/)
  assert.doesNotMatch(source, /status: 'paused'/)
  assert.doesNotMatch(source, /\/encoded`/)
})

test('governance view keeps the evidence chain in the required order', () => {
  const { featureSource } = loadClient()
  const mindStart = featureSource.indexOf('createMindFeature(')
  const evidence = featureSource.indexOf("section('evidence'", mindStart)
  const rules = featureSource.indexOf("section('governance-rules'", evidence)
  const agents = featureSource.indexOf("section('agents'", rules)
  assert.ok(evidence >= 0 && evidence < rules)
  assert.ok(rules < agents)
  assert.match(featureSource, /t\('sessionEvidence'\)/)
  assert.match(featureSource, /t\('governanceRules'\)/)
  assert.match(featureSource, /t\('agentsFiles'\)/)
  assert.match(featureSource, /allEvidence\.slice\(evidencePage \* 8/)
})

test('governance chain explains empty governance rule, agent, and relation stages', () => {
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(0, 'mind')
  setHook(1, { mind: { governanceRules: [], evidence: [], concepts: [], relations: [] } })
  setHook(2, [])
  setHook(3, [])
  setHook(15, 'mind')

  const governance = render(panel.type, panel.props)
  const sectionTitles = findNodes(governance, node => node.type === 'h3').map(node => flattenText(node.props?.children))

  assert.ok(sectionTitles.includes('relations'), 'relation stage should remain visible when empty')
  assert.ok(findNode(governance, node => flattenText(node.props?.children) === 'noAgentsFiles'))
  assert.ok(findNode(governance, node => flattenText(node.props?.children) === 'noGovernanceRules'))
  assert.ok(findNode(governance, node => flattenText(node.props?.children) === 'relationExplanation'))
  assert.ok(findNode(governance, node => flattenText(node.props?.children) === 'noRelations'))
})

test('governance rule candidates are labeled pending and explain AGENTS.md approval', () => {
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(0, 'mind')
  setHook(1, { mind: { governanceRules: [], evidence: [], concepts: [], relations: [] } })
  setHook(2, [
    { id: 'rule-pending', title: 'Pending rule', text: 'Pending governance rule', scope: 'global', status: 'candidate' },
    { id: 'rule-archived', title: 'Archived rule', text: 'Archived governance rule', scope: 'global', status: 'archived' },
  ])
  setHook(3, [])
  setHook(15, 'mind:governanceRules')

  const governance = render(panel.type, panel.props)
  const text = flattenText(governance)
  assert.match(text, /governanceRuleNote/)
  assert.match(text, /Pending governance rule/)
  assert.match(text, /Archived governance rule/)
  assert.match(text, /candidate/)
  assert.doesNotMatch(text, /migrateConstraint/)
  assert.doesNotMatch(text, /paused/)
})

test('Body page exposes a truthful Live2D presentation framework and enable control', () => {
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(0, 'body')
  setHook(1, { modules: { body: true } })
  setHook(15, 'body')

  const body = render(panel.type, panel.props)
  const text = flattenText(body)
  assert.match(text, /bodyOverlay/)
  assert.match(text, /bodyModel/)
  assert.match(text, /bodyConfigNote/)
  assert.equal(text.match(/enabled/g)?.length, 1)
  assert.ok(findNode(body, node => node.type === 'button' && node.props?.role === 'switch' && node.props?.['aria-checked'] === true))
})

test('human review can activate or archive concept and relation candidates', async () => {
  const requests = []
  const { registrations, render, setHook } = loadClient(async (path, options = {}) => {
    requests.push({ url: String(path), options })
    return { ok: true, json: async () => ({}) }
  })
  const panel = registrations[0].component({})
  const concepts = [
    { id: 'concept-candidate', label: 'Candidate concept', description: '', aliases: [], status: 'candidate' },
    { id: 'concept-active', label: 'Active concept', description: '', aliases: [], status: 'active' },
    { id: 'concept-archived', label: 'Archived concept', description: '', aliases: [], status: 'archived' },
  ]
  const relations = [
    { id: 'relation-candidate', from: 'concept-candidate', to: 'concept-active', type: 'is-a', status: 'candidate' },
    { id: 'relation-active', from: 'concept-active', to: 'concept-archived', type: 'is-a', status: 'active' },
    { id: 'relation-archived', from: 'concept-archived', to: 'concept-candidate', type: 'is-a', status: 'archived' },
  ]
  const data = { mind: { governanceRules: [], evidence: [], concepts, relations } }
  setHook(0, 'mind')
  setHook(1, data)
  setHook(2, [])
  setHook(3, [])
  setHook(15, 'mind')
  const governance = render(panel.type, panel.props)

  const conceptCandidate = findNode(governance, node => node.type === 'article' && node.props?.key === 'concept-concept-candidate')
  const relationCandidate = findNode(governance, node => (node.type === 'article' || node.type === 'tr') && node.props?.key === 'relation-relation-candidate')
  const conceptActive = findNode(governance, node => node.type === 'article' && node.props?.key === 'concept-concept-active')
  const conceptArchived = findNode(governance, node => node.type === 'article' && node.props?.key === 'concept-concept-archived')
  const relationActive = findNode(governance, node => (node.type === 'article' || node.type === 'tr') && node.props?.key === 'relation-relation-active')
  const relationArchived = findNode(governance, node => (node.type === 'article' || node.type === 'tr') && node.props?.key === 'relation-relation-archived')

  assert.ok(conceptCandidate)
  assert.ok(relationCandidate)
  assert.ok(findNode(governance, node => node.type === 'h3' && flattenText(node.props?.children) === 'relations'))
  const actionButton = (row, label) => findNode(row, node => node.type === 'button' && node.props?.['aria-label'] === label)
  assert.ok(actionButton(conceptCandidate, 'confirm'))
  assert.ok(actionButton(conceptCandidate, 'archive'))
  assert.ok(actionButton(relationCandidate, 'confirm'))
  assert.ok(actionButton(relationCandidate, 'archive'))
  assert.equal(actionButton(conceptActive, 'confirm'), undefined)
  assert.equal(actionButton(conceptActive, 'archive'), undefined)
  assert.equal(actionButton(conceptArchived, 'confirm'), undefined)
  assert.equal(actionButton(conceptArchived, 'archive'), undefined)
  assert.equal(actionButton(relationActive, 'confirm'), undefined)
  assert.equal(actionButton(relationActive, 'archive'), undefined)
  assert.equal(actionButton(relationArchived, 'confirm'), undefined)
  assert.match(flattenText(governance), /knowledgeLayerNote/)
  assert.match(flattenText(governance), /confirmed/)
  assert.equal(actionButton(relationArchived, 'archive'), undefined)

  actionButton(conceptCandidate, 'confirm').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  setHook(1, data)
  setHook(2, [])
  setHook(3, [])
  setHook(15, 'mind')
  const refreshedGovernance = render(panel.type, panel.props)
  const refreshedRelation = findNode(refreshedGovernance, node => (node.type === 'article' || node.type === 'tr') && node.props?.key === 'relation-relation-candidate')
  actionButton(refreshedRelation, 'archive').props.onClick({ stopPropagation() {} })
  const relationConfirm = findNode(render(panel.type, panel.props), node => node.type === 'div' && node.props?.role === 'dialog' && /\bshow\b/.test(node.props?.className || ''))
  assert.ok(relationConfirm)
  actionButton(relationConfirm, 'archive').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(requests.some(item => item.url === '/agent-soul/mind/concepts/concept-candidate/status' && item.options.method === 'POST' && JSON.parse(item.options.body).status === 'active'))
  assert.ok(requests.some(item => item.url === '/agent-soul/mind/relations/relation-candidate/status' && item.options.method === 'POST' && JSON.parse(item.options.body).status === 'archived'))
})

test('governance archive and delete actions require confirmation before mutating', async () => {
  const requests = []
  const { registrations, render, setHook } = loadClient(async (path, options = {}) => {
    requests.push({ url: String(path), options })
    return { ok: true, json: async () => ({}) }
  })
  const panel = registrations[0].component({})
  const data = { mind: {
    concepts: [{ id: 'concept-candidate', label: 'Candidate concept', description: '', aliases: [], status: 'candidate' }],
    relations: [{ id: 'relation-candidate', from: 'concept-candidate', to: 'concept-candidate', type: 'related', status: 'candidate' }],
    governanceRules: [],
    evidence: [],
  } }
  const rules = [
    { id: 'rule-candidate', title: 'Candidate rule', text: 'Instruction', scope: 'global', status: 'candidate' },
    { id: 'rule-archived', title: 'Archived rule', text: 'Instruction', scope: 'global', status: 'archived' },
  ]
  setHook(0, 'mind')
  setHook(1, data)
  setHook(2, rules)
  setHook(3, [])
  setHook(15, 'mind')
  let tree = render(panel.type, panel.props)
  const actionButton = (row, label) => findNode(row, node => node.type === 'button' && node.props?.['aria-label'] === label)
  const rowByKey = key => findNode(tree, node => (node.type === 'article' || node.type === 'tr') && node.props?.key === key)
  const requestCount = () => requests.filter(item => item.options.method === 'POST' || item.options.method === 'DELETE' || item.options.method === 'PUT').length

  async function openCancelAndOpenAgain(rowKey, action) {
    setHook(1, data)
    setHook(2, rules)
    setHook(3, [])
    setHook(15, 'mind')
    tree = render(panel.type, panel.props)
    const before = requestCount()
    const initialRow = rowByKey(rowKey)
    assert.ok(initialRow, `${rowKey} is rendered before confirmation`)
    assert.ok(actionButton(initialRow, action), `${rowKey} exposes ${action}`)
    actionButton(initialRow, action).props.onClick({ stopPropagation() {} })
    tree = render(panel.type, panel.props)
    let dialog = findNode(tree, node => node.type === 'div' && node.props?.role === 'dialog' && node.props?.['aria-labelledby'] && /\bshow\b/.test(node.props?.className || ''))
    assert.ok(dialog, `${rowKey} ${action} opens an accessible confirmation`)
    assert.equal(actionButton(dialog, 'cancel')?.type, 'button')
    assert.equal(requestCount(), before, 'opening the confirmation does not call the API')
    actionButton(dialog, 'cancel').props.onClick()
    tree = render(panel.type, panel.props)
    const closedDialog = findNode(tree, node => node.type === 'div' && node.props?.role === 'dialog' && node.props?.['aria-labelledby'])
    assert.ok(closedDialog, 'confirmation stays mounted for measurable positioning')
    assert.equal(closedDialog.props['aria-hidden'], true)
    assert.doesNotMatch(closedDialog.props.className, /\bshow\b/)
    assert.equal(requestCount(), before, 'cancelling does not call the API')
    actionButton(rowByKey(rowKey), action).props.onClick({ stopPropagation() {} })
    tree = render(panel.type, panel.props)
    dialog = findNode(tree, node => node.type === 'div' && node.props?.role === 'dialog' && node.props?.['aria-labelledby'] && /\bshow\b/.test(node.props?.className || ''))
    assert.ok(dialog, `${rowKey} ${action} can be confirmed after reopening`)
    actionButton(dialog, action).props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    tree = render(panel.type, panel.props)
    assert.equal(requestCount(), before + 1, 'confirming calls the API exactly once')
  }

  await openCancelAndOpenAgain('rule-candidate', 'archive')
  await openCancelAndOpenAgain('rule-archived', 'remove')
  await openCancelAndOpenAgain('concept-concept-candidate', 'archive')
  await openCancelAndOpenAgain('relation-relation-candidate', 'archive')

  const payload = item => item.options.body ? JSON.parse(item.options.body) : {}
  assert.ok(requests.some(item => item.url === '/agent-soul/mind/governance-rules' && payload(item).action === 'archive' && payload(item).id === 'rule-candidate'))
  assert.ok(requests.some(item => item.url === '/agent-soul/mind/governance-rules' && payload(item).action === 'delete' && payload(item).id === 'rule-archived'))
  assert.ok(requests.some(item => item.url === '/agent-soul/mind/concepts/concept-candidate/status' && payload(item).status === 'archived'))
  assert.ok(requests.some(item => item.url === '/agent-soul/mind/relations/relation-candidate/status' && payload(item).status === 'archived'))
})

test('uses accessible module navigation with keyboard movement and reduced-motion support', () => {
  const { source, registrations, render } = loadClient()
  const panel = registrations[0].component({})
  const tree = render(panel.type, panel.props)
  const tablist = findNode(tree, node => node.type === 'nav' && node.props?.['aria-label'])
  const tabs = findNodes(tablist, node => node.type === 'button' && node.props?.['data-page-key'])

  assert.equal(tabs.length, 8)
  assert.equal(tabs.map(tab => tab.props['data-page-key']).join(','), 'overview,identity,state,mind,memory,star,body,settings')
  assert.equal(tabs[0].props['aria-current'], 'location')
  assert.ok(tabs.every(tab => tab.props['aria-controls'] === 'as-panel'))
  assert.equal(tabs[0].props.id, 'as-nav-overview')
  assert.equal(typeof tabs[0].props.onKeyDown, 'function')
  assert.match(source, /prefers-reduced-motion:reduce/)
  assert.match(source, /ArrowDown/)
  assert.match(source, /ArrowRight/)
  assert.doesNotMatch(source, /underlineRef/)
})

test('sidebar navigation follows the v2 preview spacing and states', () => {
  const { source } = loadClient()
  assert.match(source, /\.as-root \.sidebar\{width:200px;padding-right:14px;gap:4px\}/)
  assert.match(source, /\.as-root \.nav\{display:flex;align-items:center;gap:10px;min-height:40px;padding:9px 10px/)
  assert.match(source, /\.as-root \.group\{[^}]*font-size:11px;font-weight:600/)
  assert.match(source, /\.as-root \.nav-icon\{width:17px;height:17px/)
  assert.match(source, /--ui-brand:var\(--dsw-alias-brand-primary,#1d4ed8\)/)
  assert.match(source, /\.as-root \.nav:hover\{[^}]*background:var\(--ui-surface-2\)/)
  assert.match(source, /\.as-root \.nav\[aria-current="location"\]\{[^}]*12%,transparent\)[^}]*box-shadow:inset 2px 0 0 var\(--ui-brand\)[^}]*font-weight:650/)
  assert.match(source, /@media\(max-width:1000px\)\{[\s\S]*?\.as-root \.sidebar\{width:72px/)
  assert.match(source, /@media\(max-width:760px\)\{[\s\S]*?\.as-root \.sidebar\{width:auto;flex-direction:row/)
  assert.match(source, /\.as-root \.nav-label\{display:none\}/)
})

test('navigation renders icons with accessible labels', () => {
  const { registrations, render } = loadClient()
  const panel = registrations[0].component({})
  const tree = render(panel.type, panel.props)
  const navButtons = findNodes(tree, node => node.props?.['data-page-key'])
  assert.equal(navButtons.length, 8)
  for (const button of navButtons) {
    assert.ok(findNode(button, node => node.type === 'svg' && node.props?.className === 'nav-icon'))
    assert.ok(button.props['aria-label'])
  }
})

test('overview shows module status, navigation actions, and recent activity', () => {
  const data = {
    modules: { identity: true, state: true, skills: true, rules: true, memory: true, live2d: true },
    state: { energy: 70, mood: 2, tone: 'calm' },
    skills: { global: [{ name: 'global-skill', description: 'Global' }], workspaces: [] },
  }
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(1, data)
  setHook(2, [{ id: 'rule-1', status: 'candidate', createdAt: '2026-12-31T10:00:00.000Z' }])
  setHook(3, [{ id: 'evidence-1', extracted: true, createdAt: '2026-12-31T11:00:00.000Z' }])
  setHook(0, 'overview')
  setHook(15, 'overview')
  const tree = render(panel.type, panel.props)
  assert.equal(findNodes(tree, node => node.props?.className === 'as-module-chip').length, 6)
  assert.equal(findNodes(tree, node => typeof node.props?.className === 'string' && node.props.className.split(' ').includes('as-card-link')).length, 3)
  assert.equal(findNodes(tree, node => node.props?.className === 'as-activity-row').length, 2)
})

test('identity page uses readable profile typography instead of metric sizing', () => {
  const description = 'A steady and concise identity description that should not be rendered as a metric.'
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(1, { modules: { identity: true }, identity: { name: 'Nova', description } })
  setHook(0, 'identity')
  setHook(15, 'identity')
  const tree = render(panel.type, panel.props)
  const descriptionNode = findNode(tree, node => node.props?.className === 'as-profile-description')
  assert.ok(descriptionNode)
  assert.match(flattenText(descriptionNode), /steady and concise identity/)
  assert.equal(findNode(tree, node => node.props?.className === 'metric' && flattenText(node).includes(description)), undefined)
})

test('state page shows an accessible energy meter', () => {
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(1, { modules: { state: true }, state: { energy: 73, mood: 4, tone: 'steady' } })
  setHook(0, 'state')
  setHook(15, 'state')
  const tree = render(panel.type, panel.props)
  const meter = findNode(tree, node => node.props?.className === 'as-meter')
  assert.ok(meter)
  assert.equal(meter.props['aria-valuenow'], 73)
  assert.equal(meter.props['aria-valuemax'], 100)
})

test('settings groups module switches and keeps Memory visibly unavailable', () => {
  const { registrations, render, setHook } = loadClient()
  const panel = registrations[0].component({})
  setHook(1, { modules: { identity: true, state: true, skills: true, rules: true, memory: false, live2d: true } })
  setHook(0, 'settings')
  setHook(15, 'settings')
  const tree = render(panel.type, panel.props)
  const groupTitles = findNodes(tree, node => node.type === 'h4').map(node => flattenText(node))
  assert.deepEqual(groupTitles, ['运行核心', '治理与记忆', '能力与载体'])
  const memorySwitch = findNode(tree, node => node.props?.role === 'switch' && node.props?.['aria-labelledby'] === 'as-module-label-memory')
  assert.ok(memorySwitch)
  assert.equal(memorySwitch.props.disabled, true)
})

test('loads and edits project Skills from the registered workspace manager', async () => {
  const workspaceId = 'registered-workspace'
  const original = '---\nname: project-skill\ndescription: "Project guidance"\n---\n\n# Project skill\n'
  const edited = `${original}\nUpdated.\n`
  const fixture = { modules: {}, persistent: {}, constraints: { workspaces: [{ id: workspaceId, title: 'Project' }] }, skills: { global: [], workspaces: [] } }
  const requests = []
  const client = loadClient(async (url, options = {}) => {
    requests.push({ url: String(url), options })
    if (String(url) === '/agent-soul/status') return { ok: true, json: async () => fixture }
    if (String(url) === `/agent-soul/skills?workspaceId=${workspaceId}`) {
      return { ok: true, json: async () => ({ skills: [{ file: 'project-skill.md', name: 'project-skill', size: original.length, version: 'v1' }] }) }
    }
    if (String(url).includes('&file=')) return { ok: true, json: async () => ({ skill: { file: 'project-skill.md', name: 'project-skill', content: original, size: original.length, version: 'v1' } }) }
    if (options.method === 'PUT') return { ok: true, json: async () => ({ skill: { file: 'project-skill.md', name: 'project-skill', content: edited, size: edited.length, version: 'v2' } }) }
    if (options.method === 'POST') return { ok: true, json: async () => ({ skill: { file: 'second-skill.md', name: 'second-skill', content: '---\nname: second-skill\ndescription: "Project Skill"\n---\n\n# New Skill\n', size: 78, version: 'v3' } }) }
    return { ok: true, json: async () => ({}) }
  })
  const panel = client.registrations[0].component({})
  client.setHook(1, fixture)
  client.setHook(0, 'star')
  client.setHook(15, 'star')
  client.setHook(17, workspaceId)
  let tree = client.render(panel.type, panel.props)
  for (const effect of client.effects) effect()
  await new Promise(resolve => setImmediate(resolve))
  tree = client.render(panel.type, panel.props)
  const editButton = findButton(tree, 'editSkill')
  assert.ok(editButton)
  editButton.props.onClick()
  tree = client.render(panel.type, panel.props)
  const workspaceSelector = findNode(tree, node => node.type === 'select' && node.props?.['aria-label'] === 'chooseWorkspace')
  assert.equal(workspaceSelector.props.disabled, true)
  await new Promise(resolve => setImmediate(resolve))
  tree = client.render(panel.type, panel.props)
  const editor = findNode(tree, node => node.type === 'textarea' && node.props?.['aria-label'] === 'skillContent')
  assert.ok(editor)
  editor.props.onChange({ target: { value: edited } })
  tree = client.render(panel.type, panel.props)
  findNode(tree, node => node.type === 'form' && node.props?.className === 'as-form as-skill-editor').props.onSubmit({ preventDefault() {} })
  await new Promise(resolve => setImmediate(resolve))
  const update = requests.find(item => item.options.method === 'PUT')
  assert.ok(requests.some(item => item.url === `/agent-soul/skills?workspaceId=${workspaceId}`))
  assert.ok(update)
  assert.deepEqual(JSON.parse(update.options.body), { workspaceId, file: 'project-skill.md', version: 'v1', content: edited })
  assert.deepEqual(JSON.parse(JSON.stringify(client.getHook(18))), [{ file: 'project-skill.md', name: 'project-skill', size: edited.length, version: 'v2' }])

  findButton(tree, 'cancel').props.onClick()
  tree = client.render(panel.type, panel.props)
  const newSkillButton = findNode(tree, node => node.type === 'button' && node.props?.['aria-label'] === 'newSkill')
  assert.ok(newSkillButton)
  newSkillButton.props.onClick()
  tree = client.render(panel.type, panel.props)
  findNode(tree, node => node.type === 'input' && node.props?.pattern).props.onChange({ target: { value: 'second-skill' } })
  tree = client.render(panel.type, panel.props)
  findNode(tree, node => node.type === 'form' && node.props?.className === 'as-form as-skill-editor').props.onSubmit({ preventDefault() {} })
  await new Promise(resolve => setImmediate(resolve))
  const create = requests.find(item => item.options.method === 'POST' && item.url === '/agent-soul/skills')
  assert.ok(create)
  assert.deepEqual(JSON.parse(create.options.body), {
    workspaceId,
    name: 'second-skill',
    content: '---\nname: second-skill\ndescription: "Project Skill"\n---\n\n# New Skill\n',
  })
  assert.deepEqual(JSON.parse(JSON.stringify(client.getHook(18))).map(item => item.file), ['project-skill.md', 'second-skill.md'])

  tree = client.render(panel.type, panel.props)
  findNode(tree, node => node.type === 'button' && node.props?.['aria-label'] === 'deleteSkill second-skill').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  const deletion = requests.find(item => item.options.method === 'DELETE')
  assert.ok(deletion)
  assert.deepEqual(JSON.parse(deletion.options.body), { workspaceId, file: 'second-skill.md', version: 'v3' })
  assert.deepEqual(JSON.parse(JSON.stringify(client.getHook(18))).map(item => item.file), ['project-skill.md'])
})

test('Star page keeps one workspace selector and opens the skill editor in a right drawer', () => {
  const workspaceId = 'workspace-star'
  const fixture = { modules: {}, persistent: {}, constraints: { workspaces: [{ id: workspaceId, title: 'Project' }] }, skills: { global: [{ name: 'global-skill', description: 'Global' }], workspaces: [] } }
  const { registrations, render, setHook } = loadClient(async url => {
    if (String(url) === '/agent-soul/status') return { ok: true, json: async () => fixture }
    return { ok: true, json: async () => ({}) }
  })
  const panel = registrations[0].component({})
  setHook(1, fixture)
  setHook(0, 'star')
  setHook(15, 'star')
  setHook(17, workspaceId)
  let tree = render(panel.type, panel.props)
  const workspaceSelects = findNodes(tree, node => node.type === 'select' && node.props?.['aria-label'] === 'chooseWorkspace')
  assert.equal(workspaceSelects.length, 1)
  const newSkill = findNode(tree, node => node.type === 'button' && node.props?.['aria-label'] === 'newSkill')
  assert.ok(newSkill)
  newSkill.props.onClick()
  tree = render(panel.type, panel.props)
  const layer = findNode(tree, node => typeof node.props?.className === 'string' && node.props.className.split(' ').includes('as-drawer-layer'))
  assert.ok(layer)
  assert.match(layer.props.className, /\bopen\b/)
  assert.ok(findNode(tree, node => node.type === 'form' && node.props?.className === 'as-form as-skill-editor'))
})

test('drawers use a wider reading area and taller content editors', () => {
  const { source } = loadClient()
  assert.match(source, /\.as-root \.as-side-drawer\{[^}]*width:560px/)
  assert.match(source, /\.as-root \.as-skill-editor textarea\{min-height:320px\}/)
  assert.match(source, /\.as-root \.as-rule-content-textarea\{min-height:160px\}/)
  assert.match(source, /font:12px\/1\.6 ui-monospace,SFMono-Regular,Consolas,monospace/)
})

test('ontology page displays the schema and submits a new concept type', async () => {
  const ontology = {
    version: 1,
    conceptTypes: [
      { id: 'term', label: '术语', description: '通用术语', status: 'confirmed' },
      { id: 'artifact', label: '工件', description: '产物', status: 'candidate' },
    ],
    relationTypes: [
      { id: 'requires', label: '需要', fromTypes: ['action'], toTypes: ['state'], description: '', status: 'confirmed' },
      { id: 'needs-artifact', label: '需要工件', fromTypes: ['action'], toTypes: ['artifact'], description: '', status: 'candidate' },
    ],
  }
  const data = { mind: { governanceRules: [], evidence: [], concepts: [], relations: [], ontology } }
  const requests = []
  const { registrations, render, setHook } = loadClient(async (url, options = {}) => {
    requests.push({ url: String(url), options })
    if (String(url) === '/agent-soul/status') return { ok: true, json: async () => data }
    if (String(url) === '/agent-soul/mind/state') return { ok: true, json: async () => ({ governanceRules: [], evidence: [], concepts: [], relations: [], ontology }) }
    return { ok: true, json: async () => ({}) }
  })
  const panel = registrations[0].component({})
  setHook(1, data)
  setHook(2, [])
  setHook(3, [])
  setHook(0, 'mind')
  setHook(15, 'mind:ontology')
  const tree = render(panel.type, panel.props)
  const text = flattenText(tree)
  assert.match(text, /术语/)
  assert.match(text, /需要/)
  assert.match(text, /action/)
  assert.match(text, /candidate/)
  const confirmConceptType = findNode(tree, node => node.type === 'button' && node.props?.['aria-label'] === 'confirm-concept-type-artifact')
  assert.ok(confirmConceptType)
  confirmConceptType.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.ok(requests.some(item => item.url === '/agent-soul/mind/ontology' && JSON.parse(item.options.body).action === 'confirmConceptType'))
  const forms = findNodes(tree, node => node.type === 'form' && node.props?.className === 'as-form as-ontology-form')
  assert.equal(forms.length, 2)
  forms[0].props.onSubmit({
    preventDefault() {},
    currentTarget: { elements: { id: { value: 'artifact' }, label: { value: '工件' }, description: { value: '产物' } }, reset() {} },
  })
  await new Promise(resolve => setTimeout(resolve, 0))
  const request = requests.find(item => item.url === '/agent-soul/mind/ontology' && item.options.method === 'POST' && JSON.parse(item.options.body).action === 'addConceptType')
  assert.ok(request)
  assert.deepEqual(JSON.parse(request.options.body), { action: 'addConceptType', id: 'artifact', label: '工件', description: '产物' })
})
