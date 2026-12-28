import test from 'node:test'
import assert from 'node:assert/strict'
import { createMemoryRecord, isMemoryRecord, revokeMemoryRecord } from '../src/runtime/memory/model.js'
import { createMemoryStore } from '../src/runtime/memory/store.js'
import { createModuleConfig, createModuleAccessors } from '../src/runtime/common/vocabulary/index.js'

test('Memory MVP creates a bounded independent record and supports revocation', () => {
  const record = createMemoryRecord({
    sessionId: 'session-1',
    background: 'A bounded project summary',
    decisions: ['Use the MVP schema'],
    progress: ['Documented the boundary'],
    incomplete: ['Implement storage'],
    context: ['Do not scan the transcript'],
    source: { kind: 'session-extraction', id: 'session-1' },
    scope: 'workspace',
  }, { now: () => '2026-12-25T00:00:00.000Z', id: () => 'memory-1' })

  assert.equal(isMemoryRecord(record), true)
  assert.equal(record.id, 'memory-1')
  assert.equal(record.revokedAt, null)
  assert.equal(revokeMemoryRecord(record, '2026-12-25T01:00:00.000Z').revokedAt, '2026-12-25T01:00:00.000Z')
  assert.equal(record.rules, undefined)
  assert.equal(record.constraints, undefined)
})

test('Memory MVP store persists records without transcript or rule state', async () => {
  let state = []
  const store = createMemoryStore({ read: async () => state, write: async next => { state = next } })
  const created = await store.create({ sessionId: 's1', background: 'summary', source: { kind: 'session' }, scope: 'session' })
  assert.equal(store.list().length, 1)
  assert.equal(created.transcript, undefined)
  assert.equal(created.rules, undefined)
  await store.revoke(created.id, '2026-12-25T01:00:00.000Z')
  assert.equal(store.list()[0].revokedAt, '2026-12-25T01:00:00.000Z')
})

test('module configuration is canonical and legacy aliases are input-only', () => {
  const config = createModuleConfig({ identity: true, state: true, capability: false, mind: true, memory: false, body: true })
  const accessors = createModuleAccessors(config)
  assert.deepEqual(config, { identity: true, state: true, capability: false, mind: true, memory: false, body: true })
  accessors.capability.set(true)
  assert.equal(config.capability, true)
  accessors.mind.set(false)
  assert.equal(config.mind, false)
})
