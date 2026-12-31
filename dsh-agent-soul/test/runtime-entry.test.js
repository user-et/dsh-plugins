import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { projectToolSchema } from '@deepseek-ai/dsh-tools'
import { apply, inject } from '../src/runtime/index.js'
import { resolveGlobalAgentsRoot } from '../src/runtime/common/admin/agents.js'

test('runtime declares every host service it reads through the context', () => {
  assert.ok(inject.includes('storageDomain'))
  assert.ok(inject.includes('tools'))
})

function fakeRuntime(profileDir) {
  const injections = []
  const routes = []
  const openedDomains = []
  const tools = []
  const eventHandlers = new Map()
  const state = { rules: { version: 1, rules: [], concepts: [], relations: [] }, constraints: {} }
  const domain = {
    global: {
      get: () => structuredClone(state),
      set: async value => Object.assign(state, structuredClone(value)),
    },
    close: async () => {},
  }
  const services = new Map([
    ['profileContext', { dir: profileDir }],
    ['storageDomain', { open: async spec => { openedDomains.push(spec); return domain } }],
  ])
  const provided = new Map()
  return {
    injections,
    routes,
    openedDomains,
    tools,
    eventHandlers,
    provided,
    storageState: state,
    ctx: {
      get: key => services.get(key),
      tools: { register: definition => { tools.push(definition); return () => {} } },
      systemPrompt: { section: () => () => {} },
      on: (event, handler) => {
        const handlers = eventHandlers.get(event) ?? []
        handlers.push(handler)
        eventHandlers.set(event, handlers)
        return () => {
          const current = eventHandlers.get(event) ?? []
          eventHandlers.set(event, current.filter(item => item !== handler))
        }
      },
      effect: callback => callback(),
      provide: (key, value) => provided.set(key, value),
      inject: (dependencies, callback) => injections.push({ dependencies, callback }),
    },
    webContext: {
      webServer: { register: route => { routes.push(route); return () => {} } },
      connection: { admit: () => ({}) },
      effect: callback => callback(),
    },
  }
}

function postRequest(url, body) {
  const bytes = Buffer.from(JSON.stringify(body))
  return {
    url,
    method: 'POST',
    headers: { origin: 'http://localhost', host: 'localhost', 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() { yield bytes },
  }
}

function response() {
  return {
    writeHead(status) { this.status = status },
    end(text) { this.body = text },
  }
}

function memoryFs(paths = []) {
  const files = new Map()
  const dirs = new Set(paths.map(item => resolve(item)))
  let serial = 0
  return {
    async resolve(path, opts = {}) {
      const resolved = resolve(opts.cwd || process.cwd(), path)
      return { displayPath: resolved, targetKey: resolved }
    },
    async stat(target) {
      const file = files.get(target.displayPath)
      if (file) return { type: 'file', version: file.version, size: file.content.length }
      return dirs.has(target.displayPath) ? { type: 'directory', version: 'directory' } : undefined
    },
    async readText(target) { return files.get(target.displayPath).content },
    contains(parent, child) {
      const rel = relative(parent.displayPath, child.displayPath)
      return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
    },
    async writeText(target, content, expected) {
      const prior = files.get(target.displayPath)
      if (expected.kind === 'createIfAbsent' && prior) throw Object.assign(new Error('not observed'), { code: 'FS_NOT_OBSERVED' })
      if (expected.kind === 'replaceIfVersion' && prior?.version !== expected.version) throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' })
      if (!dirs.has(dirname(target.displayPath))) throw Object.assign(new Error('missing parent'), { code: 'FS_NOT_FOUND' })
      const version = `v${++serial}`
      files.set(target.displayPath, { content, version })
      return { operation: prior ? 'update' : 'create', version }
    },
  }
}

test('runtime applies boolean module config and registers status/module routes', async t => {
  const profileDir = mkdtempSync(join(tmpdir(), 'agent-soul-runtime-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  const fake = fakeRuntime(profileDir)
  const config = {
    modules: { identity: true, state: true, constraints: true, rules: true, skills: true, live2d: true },
    capture: { corrections: false, toolFailures: false, includeSubagents: false },
    emotion: {},
  }

  const dispose = await apply(fake.ctx, config)
  t.after(async () => dispose?.())
  assert.equal(fake.openedDomains[0].name, 'dsh_agent_soul')
  const emotionTool = fake.tools.find(tool => tool.name === 'check_emotion')
  assert.ok(emotionTool)
  assert.equal(emotionTool.parameters.type, 'object')
  assert.deepEqual(emotionTool.parameters.properties, {})
  assert.doesNotThrow(() => structuredClone(emotionTool.parameters))
  assert.doesNotThrow(() => projectToolSchema(emotionTool, true))
  assert.equal(emotionTool.output.schema.type, 'string')
  assert.equal(typeof emotionTool.output.render, 'function')
  assert.equal(typeof emotionTool.execute({}), 'string')
  for (const injection of fake.injections) {
    if (injection.dependencies.includes('webServer') && injection.dependencies.includes('connection')) {
      injection.callback({ ...fake.webContext, fs: undefined, workspaceRegistry: undefined })
    }
  }
  const promptSections = []
  for (const injection of fake.injections) {
    if (injection.dependencies.includes('systemPrompt')) {
      injection.callback({ systemPrompt: { section: section => { promptSections.push(section); return () => {} } } })
    }
  }
  const knowledgeSection = promptSections.find(section => section.name === 'agent-soul-knowledge')
  assert.ok(knowledgeSection, 'registers the knowledge retrieval prompt section')
  assert.equal(knowledgeSection.order, 55)
  assert.equal(knowledgeSection.interpolate, false)
  assert.equal(knowledgeSection.text({ session: { deriveMessages: () => [{ role: 'user', content: 'hello' }] } }), '')

  assert.ok(fake.routes.some(route => route.path === '/agent-soul/status'))
  assert.equal(fake.routes.find(route => route.path === '/agent-soul/status').kind, 'exact')
  const modulesRoute = fake.routes.find(route => route.path === '/agent-soul/modules')
  assert.ok(modulesRoute)
  const mindRoute = fake.routes.find(route => route.path === '/agent-soul/mind')
  assert.ok(mindRoute, 'registers the Mind prefix route used by the client')

  const mindResult = response()
  await mindRoute.handler({
    url: '/agent-soul/mind/state',
    method: 'GET',
    headers: {},
  }, mindResult, {})
  assert.equal(mindResult.status, 200)
  const mindState = JSON.parse(mindResult.body)
  assert.deepEqual({ ...mindState, ontology: undefined }, { governanceRules: [], evidence: [], concepts: [], relations: [], ontology: undefined })
  assert.equal(mindState.ontology.version, 1)
  assert.equal(mindState.ontology.conceptTypes.length, 5)
  assert.equal(mindState.ontology.relationTypes.length, 6)
  const createdConcept = response()
  await mindRoute.handler(postRequest('/agent-soul/mind/concepts', {
    action: 'propose', label: 'Git 推送', description: '远程推送动作', conceptType: 'action',
  }), createdConcept, {})
  assert.equal(createdConcept.status, 201)
  const conceptId = JSON.parse(createdConcept.body).record.id
  const activatedConcept = response()
  await mindRoute.handler(postRequest(`/agent-soul/mind/concepts/${conceptId}/status`, { status: 'active' }), activatedConcept, {})
  assert.equal(activatedConcept.status, 200)
  const agent = {}
  for (const handler of fake.eventHandlers.get('agent/inbox/claimed') ?? []) {
    handler({ agent, message: { role: 'user', content: [{ type: 'text', text: 'git 推送前要确认吗' }] } })
  }
  const knowledgePrompt = knowledgeSection.text({ agent, session: { deriveMessages: () => [] } })
  assert.match(knowledgePrompt, /Git 推送/)
  const live2dRoute = fake.routes.find(route => route.path === '/agent-soul/live2d')
  assert.ok(live2dRoute, 'registers the bundled Live2D asset route')
  const modelResult = response()
  await live2dRoute.handler({
    url: '/agent-soul/live2d/Hiyori/Hiyori.model3.json',
    method: 'GET',
    headers: {},
  }, modelResult, {})
  assert.equal(modelResult.status, 200)
  assert.equal(JSON.parse(modelResult.body.toString('utf8')).FileReferences.Moc, 'Hiyori.moc3')
  const traversalResult = response()
  await live2dRoute.handler({
    url: '/agent-soul/live2d/..%2F..%2Fpackage.json',
    method: 'GET',
    headers: {},
  }, traversalResult, {})
  assert.equal(traversalResult.status, 404)

  const result = response()
  await modulesRoute.handler(postRequest('/agent-soul/modules/live2d', { enabled: false }), result, {})
  assert.equal(result.status, 200)
  assert.equal(config.modules.live2d, false)
  assert.equal(JSON.parse(result.body).modules.live2d, false)
})

test('runtime injects the versioned AGENTS adapter into Mind governance rule approval', async t => {
  const profileDir = mkdtempSync(join(tmpdir(), 'agent-soul-runtime-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  const fake = fakeRuntime(profileDir)
  const globalRoot = resolveGlobalAgentsRoot()
  const fs = memoryFs([globalRoot])
  const workspaceRegistry = { list: () => [], get: () => undefined }
  const dispose = await apply(fake.ctx, { modules: { state: false, memory: false } })
  t.after(async () => dispose?.())
  for (const injection of fake.injections) {
    const deps = injection.dependencies
    if (deps.includes('webServer') && deps.includes('connection')
      && (deps.length === 2 || (deps.includes('fs') && deps.includes('workspaceRegistry') && !deps.includes('skills')))) {
      injection.callback({ ...fake.webContext, fs, workspaceRegistry })
    }
  }
  const mindRoute = fake.routes.find(route => route.path === '/agent-soul/mind')
  assert.ok(mindRoute)
  const proposed = response()
  await mindRoute.handler(postRequest('/agent-soul/mind/governance-rules', { action: 'propose', scope: 'global', text: 'Keep approved' }), proposed, {})
  assert.equal(proposed.status, 201)
  const candidate = JSON.parse(proposed.body).rule
  const approved = response()
  await mindRoute.handler(postRequest('/agent-soul/mind/governance-rules', { action: 'approve', id: candidate.id }), approved, {})
  assert.equal(approved.status, 200, approved.body)
  assert.equal(JSON.parse(approved.body).rule.status, 'archived')
  const target = await fs.resolve(join(globalRoot, 'AGENTS.md'))
  assert.match(await fs.readText(target), /Keep approved/)
  assert.match(await fs.readText(target), new RegExp(`dsh-agent-soul-constraint:${candidate.id}`))
})
