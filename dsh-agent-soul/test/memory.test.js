import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMemoryStore } from '../src/runtime/memory/store.js'
import { createMemoryRecord } from '../src/runtime/memory/model.js'
import { EvidenceStore } from '../src/runtime/mind/evidence-store.js'
import { GovernanceRuleStore } from '../src/runtime/mind/governance-rule-store.js'
import { createMindCapability } from '../src/runtime/mind/index.js'

function tempDir(t) { const dir = mkdtempSync(join(tmpdir(), 'soul-memory-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir }
const fixedNow = () => '2026-01-01T00:00:00.000Z'
const input = sessionId => ({ sessionId, scope: 'workspace', source: { kind: 'session', ref: sessionId }, background: ' project ', decisions: [' decided '], progress: ['done'], incomplete: ['next'], context: ['resume'] })

test('Memory records are bounded, structured, idempotent per session, revocable, and persist across restart', async t => {
  const dir = tempDir(t); const path = join(dir, 'memory.json')
  const read = async () => { try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return [] } }
  const write = async records => writeFileSync(path, JSON.stringify(records))
  const first = createMemoryStore({ read, write, now: fixedNow, id: () => 'mem-1' })
  await first.load()
  const record = await first.create(input('session-1'))
  assert.equal(record.background, 'project')
  assert.deepEqual(record.decisions, ['decided'])
  await first.create({ ...input('session-1'), background: 'revised' })
  assert.equal(first.list().length, 1)
  await first.close()
  const restarted = createMemoryStore({ read, write, now: fixedNow, id: () => 'mem-2' })
  assert.equal((await restarted.load())[0].background, 'revised')
  await restarted.revoke('mem-1', fixedNow())
  assert.equal(restarted.list({ includeRevoked: false }).length, 0)
  assert.equal(restarted.list()[0].revokedAt, fixedNow())
})

test('Memory store enforces 100-record bound and rolls back failed persistence', async () => {
  let durable = []; let fail = false; let next = 0
  const store = createMemoryStore({ read: async () => durable, write: async value => { if (fail) throw new Error('disk unavailable'); durable = structuredClone(value) }, now: fixedNow, id: () => `memory-${++next}` })
  await store.load()
  for (let i = 0; i < 100; i += 1) await store.create(input(`s-${i}`))
  await store.create(input('s-100'))
  assert.equal(store.list().length, 100)
  assert.equal(store.list()[0].sessionId, 's-1')
  const before = store.list(); fail = true
  await assert.rejects(store.create(input('failed')), /disk unavailable/)
  assert.deepEqual(store.list(), before)
})

test('typed Mind evidence has no implicit rule promotion and evidence history is not truncated', async () => {
  let id = 0; const evidence = new EvidenceStore({ idFactory: () => `e-${++id}`, now: fixedNow })
  const rules = new GovernanceRuleStore({ limit: 2, idFactory: () => `r-${++id}`, now: fixedNow })
  for (let i = 0; i < 225; i += 1) await evidence.capture({ kind: 'user-correction', text: 'Keep source', source: { sessionId: `s-${i}` } })
  assert.equal(evidence.list().length, 225)
  assert.equal(rules.list().length, 0)
  const rule = await rules.propose({ title: 'Review', text: 'Review changes' })
  assert.equal(rule.status, 'candidate')
})

test('governance rules remain scoped candidates until explicit review', async () => {
  const rules = new GovernanceRuleStore()
  const item = await rules.propose({ scope: 'workspace', workspaceId: 'w-a', text: 'Keep scope' })
  assert.equal(item.status, 'candidate')
  assert.equal(item.scope, 'workspace')
  assert.equal(item.workspaceId, 'w-a')
  await assert.rejects(() => rules.propose({ scope: 'workspace', text: 'Missing workspace' }), /requires workspaceId/)
  const archived = await rules.archive(item.id)
  assert.equal(archived.status, 'archived')
})

test('memory model rejects invalid timestamp and requires source and session identity', () => {
  assert.throws(() => createMemoryRecord({ sessionId: 's', source: 'x' }, { now: () => 'bad', id: () => 'm' }), /valid timestamp/)
  assert.throws(() => createMemoryRecord({ sessionId: 's' }, { now: fixedNow, id: () => 'm' }), /source is required/)
})

test('legacy rules and constraints migrate into governanceRules and active/paused states downgrade to candidate', () => {
  const mind = createMindCapability({
    initial: {
      constraints: [
        { id: 'c-active', scope: 'workspace', workspaceId: 'w1', text: 'Keep scope', status: 'active', evidenceIds: ['e1'] },
        { id: 'c-archived', scope: 'global', text: 'Archived rule', status: 'archived', archivedAt: '2026-01-01T00:00:00.000Z' },
      ],
      rules: [{ id: 'r-paused', title: 'Old rule', instruction: 'Follow old rule', status: 'paused' }],
    },
  })
  const rules = mind.governanceRules.list()
  assert.equal(rules.length, 3)
  const active = rules.find(item => item.id === 'c-active')
  assert.equal(active.status, 'candidate')
  assert.equal(active.legacyStatus, 'active')
  assert.equal(active.scope, 'workspace')
  assert.equal(active.workspaceId, 'w1')
  assert.deepEqual(active.evidenceIds, ['e1'])
  const archived = rules.find(item => item.id === 'c-archived')
  assert.equal(archived.status, 'archived')
  assert.equal(archived.legacyType, 'constraint')
  const paused = rules.find(item => item.id === 'r-paused')
  assert.equal(paused.status, 'candidate')
  assert.equal(paused.text, 'Follow old rule')
  assert.equal(paused.title, 'Old rule')
  assert.equal(paused.scope, 'global')
  assert.equal(paused.legacyStatus, 'paused')
  assert.equal(paused.legacyType, 'rule')
})
