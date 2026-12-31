import test from 'node:test'
import assert from 'node:assert/strict'
import { createAgentsDocumentHandler } from '../src/runtime/common/admin/agents.js'
import { createModulesHandler, createStatusHandler } from '../src/runtime/common/admin/modules.js'
import { createCapabilityHandler, capabilityBoundary } from '../src/runtime/capability/index.js'
import { createMindCapability, createMindHandler } from '../src/runtime/mind/index.js'

function response() { return { writeHead(status, headers) { this.status = status; this.headers = headers }, end(body) { this.body = body } } }
function request(url, method, body, headers = {}) { return { url, method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) } } }
const json = res => JSON.parse(res.body)
const sameOrigin = { origin: 'http://localhost', host: 'localhost' }

test('Mind route authenticates, enforces same-origin writes, and rejects legacy endpoints', async () => {
  const mind = createMindCapability()
  const denied = createMindHandler({ connection: { admit: () => ({ rejection: 401 }) }, mind })
  const deniedRes = response(); await denied(request('/agent-soul/mind/state', 'GET'), deniedRes)
  assert.equal(deniedRes.status, 401)
  const handler = createMindHandler({ connection: { admit: () => ({}) }, mind })
  const legacy = response(); await handler(request('/rule-memory/state', 'GET'), legacy, {})
  assert.equal(legacy.status, 404)
  const cross = response(); await handler(request('/agent-soul/mind/governance-rules', 'POST', { action: 'propose', text: 'x' }, { origin: 'https://evil.invalid', host: 'localhost' }), cross, {})
  assert.equal(cross.status, 403)
})

test('governance rule approval uses versioned AGENTS adapter and leaves candidate pending on CAS conflict', async () => {
  const mind = createMindCapability()
  const candidate = await mind.governanceRules.propose({ scope: 'global', text: 'Keep candidate on conflict' })
  const agents = { safe: true, async readVersioned() { return { content: 'Existing\n', version: 'v1' } }, async writeCAS() { throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' }) } }
  const handler = createMindHandler({ connection: { admit: () => ({}) }, mind, agents })
  const res = response()
  await handler(request('/agent-soul/mind/governance-rules', 'POST', { action: 'approve', id: candidate.id }, sameOrigin), res, {})
  assert.equal(res.status, 409)
  assert.equal(mind.governanceRules.get(candidate.id).status, 'candidate')
})

test('governance rule approval reports sandbox denial as 403 and leaves candidate pending', async () => {
  const mind = createMindCapability()
  const candidate = await mind.governanceRules.propose({ scope: 'global', text: 'Keep candidate on sandbox denial' })
  const agents = { safe: true, async readVersioned() { return { content: '', version: undefined } }, async writeCAS() { throw Object.assign(new Error('denied'), { code: 'FS_SANDBOX_DENIED' }) } }
  const handler = createMindHandler({ connection: { admit: () => ({}) }, mind, agents })
  const res = response()
  await handler(request('/agent-soul/mind/governance-rules', 'POST', { action: 'approve', id: candidate.id }, sameOrigin), res, {})
  assert.equal(res.status, 403)
  assert.equal(mind.governanceRules.get(candidate.id).status, 'candidate')
})

test('deleting a written governance rule revokes its AGENTS block before removing the record', async () => {
  const mind = createMindCapability({ idFactory: () => 'rule-written' })
  const candidate = await mind.governanceRules.propose({ scope: 'global', text: 'Remove this rule' })
  let content = ''
  const agents = {
    safe: true,
    async readVersioned() { return { content, version: content ? 'v1' : undefined } },
    async writeCAS(_scope, _workspaceId, next) { content = next },
  }
  await mind.promoteGovernanceRule(candidate.id, agents)
  assert.equal(mind.governanceRules.get(candidate.id).archiveReason, 'approved')
  assert.match(content, /Remove this rule/)
  const handler = createMindHandler({ connection: { admit: () => ({}) }, mind, agents })
  const res = response()
  await handler(request('/agent-soul/mind/governance-rules', 'POST', { action: 'delete', id: candidate.id }, sameOrigin), res, {})
  assert.equal(res.status, 200)
  assert.doesNotMatch(content, /dsh-agent-soul-constraint:rule-written/)
  assert.doesNotMatch(content, /Remove this rule/)
  assert.equal(mind.governanceRules.get(candidate.id), undefined)
})

test('native admin boundaries require authentication and same-origin for writes', async () => {
  const modules = createModulesHandler({ connection: { admit: () => ({ rejection: 401 }) }, getModules: () => ({}), setModule() {} })
  const denied = response(); await modules(request('/agent-soul/modules/body', 'POST', { enabled: false }, sameOrigin), denied)
  assert.equal(denied.status, 401)
  const status = createStatusHandler({ connection: { admit: () => ({}) }, readStatus: () => ({ ok: true }) })
  const wrong = response(); await status(request('/agent-soul/status/extra', 'GET'), wrong, {})
  assert.equal(wrong.status, 404)
  const capability = createCapabilityHandler({ connection: { admit: () => ({}) }, skills: { list: async () => [] }, workspaceRegistry: { get: () => ({ id: 'w', path: '/workspace' }) }, fs: {} })
  const cross = response(); await capability(request('/agent-soul/skills', 'POST', { workspaceId: 'w' }, { origin: 'https://evil.invalid', host: 'localhost' }), cross, {})
  assert.equal(cross.status, 403)
  const unauthorized = createCapabilityHandler({ connection: { admit: () => ({ rejection: 401 }) }, skills: { list: async () => [] }, workspaceRegistry: { get: () => ({ id: 'w', path: '/workspace' }) }, fs: {} })
  const deniedSkill = response(); await unauthorized(request('/agent-soul/skills?workspaceId=w', 'GET'), deniedSkill)
  assert.equal(deniedSkill.status, 401)
  assert.deepEqual(capabilityBoundary, { owner: 'dsh-native-registry', manages: false })
})

test('AGENTS document route is authenticated and CAS guarded', async () => {
  const fs = { async resolve(path) { return { path, displayPath: path } }, async stat(target) { return target.path.endsWith('AGENTS.md') ? { type: 'file', version: 'v1' } : { type: 'directory' } }, contains: () => true, async readText() { return 'before' }, async writeText(_target, _content, guard) { assert.deepEqual(guard, { kind: 'replaceIfVersion', version: 'v1' }); throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' }) } }
  const handler = createAgentsDocumentHandler({ connection: { admit: () => ({}) }, fs, globalRoot: '/profile' })
  const stale = response(); await handler(request('/agent-soul/agents', 'PUT', { scope: 'global', content: 'after', version: 'old' }, sameOrigin), stale, {})
  assert.equal(stale.status, 409)
})
