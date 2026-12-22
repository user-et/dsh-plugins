import test from 'node:test'
import assert from 'node:assert/strict'
import { createModulesHandler, createStatusHandler, projectSkillList } from '../api.js'
import { createRuleMemoryHttpHandler } from '../rule-http.js'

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
