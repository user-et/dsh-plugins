import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectToolSchema } from '@deepseek-ai/dsh-tools'
import { apply, inject } from '../src/runtime/index.js'

test('runtime declares every host service it reads through the context', () => {
  assert.ok(inject.includes('storageDomain'))
  assert.ok(inject.includes('tools'))
})

function fakeRuntime(profileDir) {
  const injections = []
  const routes = []
  const openedDomains = []
  const tools = []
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
    provided,
    storageState: state,
    ctx: {
      get: key => services.get(key),
      tools: { register: definition => { tools.push(definition); return () => {} } },
      systemPrompt: { section: () => () => {} },
      on: () => () => {},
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

  assert.ok(fake.routes.some(route => route.path === '/agent-soul/status'))
  assert.equal(fake.routes.find(route => route.path === '/agent-soul/status').kind, 'exact')
  const modulesRoute = fake.routes.find(route => route.path === '/agent-soul/modules')
  assert.ok(modulesRoute)
  const constraintsRoute = fake.routes.find(route => route.path === '/agent-soul/constraints')
  assert.ok(constraintsRoute, 'registers the constraints prefix route used by the client')

  const constraintsResult = response()
  await constraintsRoute.handler({
    url: '/agent-soul/constraints',
    method: 'GET',
    headers: {},
  }, constraintsResult, {})
  assert.equal(constraintsResult.status, 200)
  assert.deepEqual(JSON.parse(constraintsResult.body), { constraints: [], workspaces: [] })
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
