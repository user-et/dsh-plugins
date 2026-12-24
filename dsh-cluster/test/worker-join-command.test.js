import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodeJoinCode } from '../src/runtime/scheduler/tailscale.js'
import { hasWorkerJoin, readWorkerJoin, writeWorkerJoin } from '../src/runtime/worker/worker-join-file.js'
import {
  createWorkerJoinCommandDefinitions,
  registerWorkerJoinCommands,
} from '../src/runtime/worker/worker-join-commands.js'

const CODE = encodeJoinCode({ schedulerUrl: 'http://100.64.12.34:3082', token: 'join-secret' })

function fixture(t, options = {}) {
  const profileDir = mkdtempSync(join(tmpdir(), 'dsh-cluster-worker-command-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  const ctx = {
    get(name) { return name === 'profileContext' ? { dir: profileDir } : undefined },
  }
  const definitions = createWorkerJoinCommandDefinitions({
    profileDir,
    isLocalControl: options.isLocalControl ?? (() => false),
  })
  return { profileDir, ctx, definitions }
}

test('worker-only join command saves a join code and does not record the secret input', async (t) => {
  const { profileDir, definitions } = fixture(t)
  const join = definitions.find(item => item.name === 'cluster-join')
  assert.ok(join)
  assert.equal(join.recordInput, false)
  const result = join.handler({ rawInput: CODE })
  assert.equal(result.kind, 'success')
  assert.equal(hasWorkerJoin(profileDir), true)
  assert.equal(readWorkerJoin(profileDir).schedulerUrl, 'http://100.64.12.34:3082')
  const missing = join.handler({ rawInput: '  ' })
  assert.equal(missing.kind, 'error')
  const invalid = join.handler({ rawInput: 'bad' })
  assert.equal(invalid.kind, 'error')
  assert.equal(JSON.stringify(result).includes('join-secret'), false)
})

test('worker-only join command refuses to replace an active local control plane', async (t) => {
  const { profileDir, definitions } = fixture(t, { isLocalControl: () => true })
  const join = definitions.find(item => item.name === 'cluster-join')
  const result = join.handler({ rawInput: CODE })
  assert.equal(result.kind, 'error')
  assert.equal(hasWorkerJoin(profileDir), false)
})

test('worker-only leave command removes the join marker', async (t) => {
  const { profileDir, definitions } = fixture(t)
  writeWorkerJoin(profileDir, CODE)
  const leave = definitions.find(item => item.name === 'cluster-leave')
  assert.ok(leave)
  const result = leave.handler({ rawInput: '' })
  assert.equal(result.kind, 'success')
  assert.equal(hasWorkerJoin(profileDir), false)
})

test('worker join commands register on the commands service when available', (t) => {
  const profileDir = mkdtempSync(join(tmpdir(), 'dsh-cluster-worker-command-register-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  const registered = []
  const ctx = {
    inject(deps, callback) {
      assert.deepEqual(deps, ['commands'])
      callback({
        commands: { register(definition) { registered.push(definition); return () => {} } },
        effect(fn) { return fn() },
      })
    },
  }
  registerWorkerJoinCommands(ctx, { profileDir })
  assert.deepEqual(registered.map(item => item.name).sort(), ['cluster-join', 'cluster-leave'])
})
