import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../src/runtime/index.js'

function runtime() {
  const state = {}
  const provided = new Map()
  const ctx = {
    get: key => key === 'storageDomain' ? { open: async () => ({ global: { get: () => structuredClone(state), set: async next => Object.assign(state, structuredClone(next)) }, close: async () => {} }) } : undefined,
    provide: (key, value) => provided.set(key, value),
    tools: { register: () => () => {} },
    systemPrompt: { section: () => () => {} },
    on: () => () => {},
    inject: () => {},
  }
  return { ctx, state, provided }
}

test('mind store writes serialize without losing sibling updates', async () => {
  const fake = runtime()
  const dispose = await apply(fake.ctx, { modules: { state: false, memory: true }, emotion: {} })
  const mind = fake.provided.get('agentSoulMind')
  await Promise.all([
    mind.rules.add({ id: 'rule-1', text: 'one' }),
    mind.constraints.add({ id: 'constraint-1', text: 'two' }),
    mind.evidence.add({ id: 'evidence-1', text: 'three' }),
  ])
  assert.equal(fake.state.mind.rules.length, 1)
  assert.equal(fake.state.mind.constraints.length, 1)
  assert.equal(fake.state.mind.evidence.length, 1)
  await dispose()
})

test('memory availability is explicit and never presented as implemented', async () => {
  const fake = runtime()
  const dispose = await apply(fake.ctx, { modules: { state: false, memory: true } })
  const status = fake.provided.get('agentSoulStatus')()
  assert.equal(status.memory.available, false)
  assert.equal(status.memory.reason, 'memory-mvp-not-connected')
  await dispose()
})
