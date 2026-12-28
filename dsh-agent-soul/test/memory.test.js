import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMemoryStore } from '../src/runtime/memory/store.js'
import { createMemoryRecord } from '../src/runtime/memory/model.js'
import { EvidenceStore } from '../src/runtime/mind/evidence-store.js'
import { RuleStore } from '../src/runtime/mind/rule-store.js'
import { ConstraintStore } from '../src/runtime/mind/constraint-store.js'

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
  const rules = new RuleStore({ limit: 2, idFactory: () => `r-${++id}`, now: fixedNow })
  for (let i = 0; i < 225; i += 1) await evidence.capture({ kind: 'user-correction', text: 'Keep source', source: { sessionId: `s-${i}` } })
  assert.equal(evidence.list().length, 225)
  assert.equal(rules.list().length, 0)
  const rule = await rules.propose({ title: 'Review', instruction: 'Review changes' })
  assert.equal(rule.status, 'candidate')
  assert.equal(rules.active().length, 0)
})

test('constraints remain scoped candidates until explicit state change', async () => {
  const constraints = new ConstraintStore()
  const item = await constraints.propose({ scope: 'workspace', workspaceId: 'w-a', text: 'Keep scope' })
  assert.equal(item.status, 'candidate')
  assert.deepEqual(constraints.active('workspace', 'w-a'), [])
  assert.deepEqual(constraints.active('workspace', 'w-b'), [])
  await constraints.update(item.id, { status: 'active' })
  assert.deepEqual(constraints.active('workspace', 'w-a').map(value => value.text), ['Keep scope'])
  assert.deepEqual(constraints.active('workspace', 'w-b'), [])
})

test('memory model rejects invalid timestamp and requires source and session identity', () => {
  assert.throws(() => createMemoryRecord({ sessionId: 's', source: 'x' }, { now: () => 'bad', id: () => 'm' }), /valid timestamp/)
  assert.throws(() => createMemoryRecord({ sessionId: 's' }, { now: fixedNow, id: () => 'm' }), /source is required/)
})
