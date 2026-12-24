import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveWorkerConnection } from '../src/runtime/worker/worker-config.js'
import { encodeJoinCode } from '../src/runtime/scheduler/tailscale.js'
import { writeWorkerJoin } from '../src/runtime/worker/worker-join-file.js'

test('worker config resolves the Tailscale join code but lets explicit fields override it', () => {
  const code = encodeJoinCode({
    schedulerUrl: 'http://100.64.12.34:3082',
    token: 'join-token',
  })
  assert.deepEqual(resolveWorkerConnection({ join: code }, { token: 'local-token', origin: 'http://local' }), {
    token: 'join-token',
    schedulerUrl: 'http://100.64.12.34:3082',
  })
  assert.deepEqual(resolveWorkerConnection({
    join: code,
    token: 'explicit-token',
    schedulerUrl: 'https://override.example',
  }), {
    token: 'explicit-token',
    schedulerUrl: 'https://override.example',
  })
  assert.deepEqual(resolveWorkerConnection({}, { token: 'local-token', origin: 'http://local' }), {
    token: 'local-token',
    schedulerUrl: 'http://local',
  })
  assert.throws(() => resolveWorkerConnection({ join: 'bad' }), /invalid cluster join code/i)
})

test('worker config falls back to a profile-local join file', (t) => {
  const profileDir = mkdtempSync(join(tmpdir(), 'dsh-cluster-worker-config-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  writeWorkerJoin(profileDir, encodeJoinCode({
    schedulerUrl: 'http://100.64.12.34:3082',
    token: 'file-token',
  }))
  assert.deepEqual(resolveWorkerConnection({}, {}, profileDir), {
    token: 'file-token',
    schedulerUrl: 'http://100.64.12.34:3082',
  })
  assert.deepEqual(resolveWorkerConnection({
    schedulerUrl: 'https://override.example',
    token: 'explicit-token',
  }, {}, profileDir), {
    token: 'explicit-token',
    schedulerUrl: 'https://override.example',
  })
  assert.deepEqual(resolveWorkerConnection({
    join: encodeJoinCode({ schedulerUrl: 'http://100.64.99.99:3082', token: 'config-token' }),
  }, {}, profileDir), {
    token: 'config-token',
    schedulerUrl: 'http://100.64.99.99:3082',
  })
})
