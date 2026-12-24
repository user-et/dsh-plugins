import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nodeIdentityPath, resolveNodeId } from '../src/runtime/worker/node-identity.js'

test('default node identity persists across hostname changes', (t) => {
  const profileDir = mkdtempSync(join(tmpdir(), 'dsh-cluster-node-id-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  const first = resolveNodeId({ profileDir, profileName: 'web', hostname: 'host-a' })
  const second = resolveNodeId({ profileDir, profileName: 'web', hostname: 'host-b' })
  assert.equal(first, 'node-host-a-web')
  assert.equal(second, first)
  assert.equal(readFileSync(nodeIdentityPath(profileDir), 'utf8').trim(), first)
  assert.equal(resolveNodeId({ explicit: 'configured-node', profileDir, hostname: 'host-c' }), 'configured-node')
})

test('an explicit nodeId does not need a profile identity file', (t) => {
  const profileDir = mkdtempSync(join(tmpdir(), 'dsh-cluster-node-id-empty-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  assert.equal(resolveNodeId({ explicit: 'fixed', profileDir, hostname: 'host-a' }), 'fixed')
  assert.equal(existsSync(nodeIdentityPath(profileDir)), false)
})
