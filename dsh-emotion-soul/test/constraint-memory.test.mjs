import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import { ConstraintMemory } from '../dist/infrastructure/constraints/memory.js'

const roots = []

function createMemory() {
  const root = mkdtempSync(join(tmpdir(), 'emotion-constraints-'))
  roots.push(root)
  return { root, memory: new ConstraintMemory(root) }
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

test('workspace constraints are isolated from global and other workspaces', () => {
  const { memory } = createMemory()
  const global = memory.propose({ scope: 'global', text: 'Use concise Chinese responses', evidence: 'user request' })
  const workspace = memory.propose({ scope: 'workspace', workspaceId: 'ws-alpha', text: 'Keep this API backward compatible', evidence: 'project decision' })
  memory.setStatus('global', undefined, global.id, 'active')
  memory.setStatus('workspace', 'ws-alpha', workspace.id, 'active')

  assert.deepEqual(memory.activeForPrompt('global').map(item => item.text), ['Use concise Chinese responses'])
  assert.deepEqual(memory.activeForPrompt('workspace', 'ws-alpha').map(item => item.text), ['Keep this API backward compatible'])
  assert.deepEqual(memory.activeForPrompt('workspace', 'ws-beta'), [])
})

test('new constraints remain candidates until explicitly approved', () => {
  const { memory } = createMemory()
  const candidate = memory.propose({ scope: 'global', text: 'Never commit generated secrets', evidence: 'review correction' })

  assert.equal(candidate.status, 'candidate')
  assert.deepEqual(memory.activeForPrompt('global'), [])
  assert.equal(memory.list('global').candidates.length, 1)
  assert.equal(memory.setStatus('global', undefined, candidate.id, 'active').status, 'active')
  assert.deepEqual(memory.activeForPrompt('global').map(item => item.text), ['Never commit generated secrets'])
})

test('duplicate proposals merge evidence without changing review status', () => {
  const { memory } = createMemory()
  const first = memory.propose({ scope: 'global', text: '  Keep   API names stable ', evidence: 'first correction' })
  const second = memory.propose({ scope: 'global', text: 'keep api names stable', evidence: 'second correction' })

  assert.equal(second.id, first.id)
  assert.equal(second.status, 'candidate')
  assert.equal(second.occurrences, 2)
  assert.equal(second.evidence.length, 2)
})

test('workspace writes require a valid registered-style workspace id', () => {
  const { memory } = createMemory()
  assert.throws(() => memory.propose({ scope: 'workspace', text: 'constraint', evidence: 'evidence' }), /workspace/i)
  assert.throws(() => memory.propose({ scope: 'workspace', workspaceId: '../global', text: 'constraint', evidence: 'evidence' }), /workspace/i)
  assert.throws(() => memory.propose({ scope: 'invalid', text: 'constraint', evidence: 'evidence' }), /scope/i)
})

test('malformed scope files fail closed and do not inject prompt text', () => {
  const { root, memory } = createMemory()
  const workspaceDir = join(root, 'workspaces')
  mkdirSync(workspaceDir, { recursive: true })
  writeFileSync(join(workspaceDir, 'ws-broken.json'), '{not-json', 'utf8')

  assert.deepEqual(memory.activeForPrompt('workspace', 'ws-broken'), [])
  assert.equal(memory.list('workspace', 'ws-broken').error, 'invalid-state')
})
