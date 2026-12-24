import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../src/runtime/index.js'

function fakeRuntime(profileDir) {
  const injections = []
  const routes = []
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
    ['storageDomain', { open: async () => domain }],
  ])
  return {
    injections,
    routes,
    ctx: {
      get: key => services.get(key),
      tools: { register: () => () => {} },
      systemPrompt: { section: () => () => {} },
      on: () => () => {},
      effect: callback => callback(),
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
  for (const injection of fake.injections) {
    if (injection.dependencies.includes('webServer') && injection.dependencies.includes('connection')) {
      injection.callback({ ...fake.webContext, fs: undefined, workspaceRegistry: undefined })
    }
  }

  assert.ok(fake.routes.some(route => route.path === '/agent-soul/status'))
  const modulesRoute = fake.routes.find(route => route.path === '/agent-soul/modules')
  assert.ok(modulesRoute)

  const result = response()
  await modulesRoute.handler(postRequest('/agent-soul/modules/live2d', { enabled: false }), result, {})
  assert.equal(result.status, 200)
  assert.equal(config.modules.live2d, false)
  assert.equal(JSON.parse(result.body).modules.live2d, false)
})
