import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { createModulesHandler, createStatusHandler, findWorkspaceAgentScope, projectSkillList } from '../src/host/api.js'
import { registerConstraintRoute } from '../src/host/constraints/http.js'
import { createRuleMemoryHttpHandler } from '../src/host/rules/http.js'

function response() {
  return {
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(text) {
      this.body = text
      this.writableEnded = true
    },
  }
}

function request(url, method, body, headers = {}) {
  const bytes = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  return {
    url,
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    async *[Symbol.asyncIterator]() { yield* bytes },
  }
}

test('skill status is a summary projection with no provider, path, or body', () => {
  const projected = projectSkillList([{
    name: 'review',
    description: 'Review changes',
    whenToUse: 'Before merge',
    source: 'project-dsh',
    provider: 'filesystem',
    path: 'C:/private/.dsh/skills/review/SKILL.md',
    body: 'private skill contents',
    invocation: { kind: 'manual', userInvocable: true, modelInvocable: false, options: { cwd: 'secret' } },
  }])
  assert.deepEqual(projected, [{
    name: 'review',
    description: 'Review changes',
    whenToUse: 'Before merge',
    source: 'project-dsh',
    invocation: { kind: 'manual', userInvocable: true, modelInvocable: false },
  }])
})

test('preserves DSH Skill sources and orders project Skills before lower-priority sources', () => {
  const sources = ['bundled', 'user-agents', 'user-dsh', 'custom', 'runtime', 'project-agents']
  const projected = projectSkillList([
    ...sources.map(source => ({ name: source, description: source, source })),
    { name: 'zeta-project', description: 'zeta', source: 'project-dsh' },
    { name: 'alpha-project', description: 'alpha', source: 'project-dsh' },
  ])

  assert.deepEqual(projected.map(skill => skill.name), [
    'alpha-project', 'zeta-project', 'project-agents', 'runtime', 'custom', 'user-dsh', 'user-agents', 'bundled',
  ])
  assert.equal(projected[2].source, 'project-agents')
})

test('selects the latest live Agent whose cwd is within the registered workspace', () => {
  const workspacePath = resolve('fixture', 'project')
  const outsideAgent = { session: { header: { cwd: resolve('fixture', 'other') } } }
  const earlierAgent = { session: { header: { cwd: workspacePath } } }
  const currentAgent = { session: { header: { cwd: resolve(workspacePath, 'packages', 'plugin') } } }

  assert.equal(findWorkspaceAgentScope(workspacePath, [outsideAgent, earlierAgent, currentAgent]), currentAgent)
  assert.equal(findWorkspaceAgentScope(workspacePath, [outsideAgent]), undefined)
})

test('status handler requires authentication unless WebServer supplied a peer', async () => {
  let reads = 0
  const handler = createStatusHandler({ connection: { admit: () => ({ rejection: 401 }) }, readStatus: () => { reads += 1; return {} } })
  const res = response()
  await handler({ url: '/agent-soul/status', method: 'GET', headers: {} }, res)
  assert.equal(res.status, 401)
  assert.equal(reads, 0)
})

test('status handler only serves the exact GET endpoint', async () => {
  const handler = createStatusHandler({ connection: { admit: () => ({}) }, readStatus: () => ({ ok: true }) })
  const wrongPath = response()
  await handler({ url: '/agent-soul/status/extra', method: 'GET', headers: {} }, wrongPath, {})
  assert.equal(wrongPath.status, 404)
  const wrongMethod = response()
  await handler({ url: '/agent-soul/status', method: 'POST', headers: {} }, wrongMethod, {})
  assert.equal(wrongMethod.status, 405)
  assert.equal(wrongMethod.headers.allow, 'GET')
})

test('module handler authenticates and validates IDs and boolean values', async () => {
  let enabled = true
  const handler = createModulesHandler({
    connection: { admit: () => ({ rejection: 401 }) },
    getModules: () => ({ identity: true, state: true, constraints: true, rules: true, skills: enabled }),
    setModule: (id, value) => { assert.equal(id, 'skills'); enabled = value },
  })
  const denied = response()
  await handler(request('/agent-soul/modules/skills', 'POST', { enabled: false }), denied)
  assert.equal(denied.status, 401)

  const unknown = response()
  await handler(request('/agent-soul/modules/nope', 'POST', { enabled: false }), unknown, {})
  assert.equal(unknown.status, 400)

  const invalid = response()
  await handler(request('/agent-soul/modules/skills', 'POST', { enabled: 'false' }), invalid, {})
  assert.equal(invalid.status, 400)
  assert.equal(enabled, true)
})

test('module handler accepts only same-origin boolean POST and returns all modules', async () => {
  let enabled = true
  const handler = createModulesHandler({
    connection: { admit: () => ({}) },
    getModules: () => ({ identity: true, state: true, constraints: true, rules: true, skills: enabled }),
    setModule: (id, value) => { assert.equal(id, 'skills'); enabled = value },
  })
  const crossOrigin = response()
  await handler(request('/agent-soul/modules/skills', 'POST', { enabled: false }, { origin: 'https://evil.invalid', host: 'localhost' }), crossOrigin, {})
  assert.equal(crossOrigin.status, 403)

  const accepted = response()
  await handler(request('/agent-soul/modules/skills', 'POST', { enabled: false }, { origin: 'http://localhost', host: 'localhost' }), accepted, {})
  assert.equal(accepted.status, 200)
  assert.deepEqual(JSON.parse(accepted.body), { modules: { identity: true, state: true, constraints: true, rules: true, skills: false } })
})

test('constraint overview reports per-workspace status counts without exposing records', async () => {
  let handler
  const memory = {
    persistent: true,
    list(scope, workspaceId) {
      if (scope === 'global') return { persistent: true, candidates: [], active: [], archived: [] }
      assert.equal(workspaceId, 'workspace-1')
      return { persistent: true, candidates: [{ text: 'private candidate' }], active: [{ text: 'private active' }], archived: [] }
    },
  }
  registerConstraintRoute({ register: entry => { handler = entry.handler } }, { admit: () => ({}) }, memory, () => [{ id: 'workspace-1', path: 'C:/repo/project' }])
  const res = response()
  await handler(request('/agent-soul/constraints', 'GET'), res, {})
  assert.deepEqual(JSON.parse(res.body).workspaces, [{ id: 'workspace-1', title: 'project', candidate: 1, active: 1, archived: 0 }])
  assert.equal(res.body.includes('private candidate'), false)
})

test('rule state uses the Agent Soul namespace and rejects the legacy path', async () => {
  const handler = createRuleMemoryHttpHandler({ store: { listState: () => ({ rules: [] }) } })
  const current = response()
  await handler({ url: '/agent-soul/rules/state', method: 'GET', headers: {} }, current, {})
  assert.equal(current.status, 200)
  assert.deepEqual(JSON.parse(current.body), { rules: [] })

  const legacy = response()
  await handler({ url: '/rule-memory/state', method: 'GET', headers: {} }, legacy, {})
  assert.equal(legacy.status, 404)
})
