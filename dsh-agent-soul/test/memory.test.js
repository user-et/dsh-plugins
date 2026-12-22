import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConstraintMemory } from '../constraint-memory.js'
import { EmotionState } from '../emotion-state.js'
import { RuleMemoryStore } from '../rule-store.js'

const defaults = {
  initialEnergy: 80,
  baselineMood: 65,
  moodChangeRange: 10,
  energyCostPerMessage: 1,
  recoveryDelayMs: 300_000,
  recoveryIntervalMs: 60_000,
  energyRecoveryPerInterval: 2,
  moodRecoveryRatio: 0.15,
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-soul-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('emotion state evolves within bounds and recovers after the configured delay', () => {
  const state = new EmotionState(defaults, () => 0, 1_000)
  state.interact(1_000)
  state.recover(300_999)
  assert.deepEqual(state.snapshot(), { energy: 79, mood: 60 })
  state.recover(361_000)
  assert.equal(state.snapshot().energy, 81)
  assert.equal(state.snapshot().mood, 60.75)
})

test('constraints stay candidates until approval and workspace scope stays isolated', t => {
  const memory = new ConstraintMemory(tempDir(t))
  const global = memory.propose({ scope: 'global', text: 'Use concise responses', evidence: 'User request' })
  const workspace = memory.propose({ scope: 'workspace', workspaceId: 'ws-alpha', text: 'Preserve this API', evidence: 'Project decision' })
  assert.deepEqual(memory.activeForPrompt('global'), [])
  memory.setStatus('global', undefined, global.id, 'active')
  memory.setStatus('workspace', 'ws-alpha', workspace.id, 'active')
  assert.deepEqual(memory.activeForPrompt('global').map(item => item.text), ['Use concise responses'])
  assert.deepEqual(memory.activeForPrompt('workspace', 'ws-alpha').map(item => item.text), ['Preserve this API'])
  assert.deepEqual(memory.activeForPrompt('workspace', 'ws-beta'), [])
})

test('rules stay candidates until approval and persist in the original profile format', t => {
  const dir = tempDir(t)
  const store = new RuleMemoryStore({ storageDir: join(dir, 'rule-memory'), idFactory: () => 'rule-1' })
  const candidate = store.propose({ title: 'Use the existing API', instruction: 'Keep public API names stable.', evidence: 'Explicit user decision.' })
  assert.equal(candidate.rule.status, 'candidate')
  assert.deepEqual(store.generalRules(), [])
  store.setStatus(candidate.rule.id, 'active')

  const reloaded = new RuleMemoryStore({ storageDir: join(dir, 'rule-memory') })
  assert.deepEqual(reloaded.generalRules().map(rule => rule.instruction), ['Keep public API names stable.'])
  assert.equal(reloaded.statePath, join(dir, 'rule-memory', 'rules.json'))
})
