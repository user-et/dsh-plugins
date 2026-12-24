import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodeJoinCode } from '../src/runtime/scheduler/tailscale.js'
import {
  clearWorkerJoin,
  hasWorkerJoin,
  readWorkerJoin,
  workerJoinPath,
  workerJoinState,
  writeWorkerJoin,
} from '../src/runtime/worker/worker-join-file.js'

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-join-file-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('worker join file stores a canonical code with owner-only permissions', (t) => {
  const profileDir = tempDir(t)
  const code = encodeJoinCode({ schedulerUrl: 'http://100.64.12.34:3082', token: 'join-secret' })
  assert.equal(hasWorkerJoin(profileDir), false)
  assert.equal(readWorkerJoin(profileDir), undefined)
  assert.deepEqual(writeWorkerJoin(profileDir, code), {
    schedulerUrl: 'http://100.64.12.34:3082',
    token: 'join-secret',
  })
  assert.equal(hasWorkerJoin(profileDir), true)
  if (process.platform !== 'win32') {
    assert.equal(statSync(workerJoinPath(profileDir)).mode & 0o777, 0o600)
  }
  assert.deepEqual(readWorkerJoin(profileDir), {
    schedulerUrl: 'http://100.64.12.34:3082',
    token: 'join-secret',
  })
  const state = workerJoinState(profileDir)
  assert.equal(state.configured, true)
  assert.equal(state.schedulerUrl, 'http://100.64.12.34:3082')
  assert.equal(JSON.stringify(state).includes('join-secret'), false)
  clearWorkerJoin(profileDir)
  assert.equal(hasWorkerJoin(profileDir), false)
})

test('worker join state reports a corrupt file without throwing', (t) => {
  const profileDir = tempDir(t)
  mkdirSync(join(profileDir, 'cluster'), { recursive: true })
  writeFileSync(workerJoinPath(profileDir), 'not-a-join-code\n')
  assert.equal(hasWorkerJoin(profileDir), true)
  assert.throws(() => readWorkerJoin(profileDir), /invalid cluster join code/i)
  const state = workerJoinState(profileDir)
  assert.equal(state.configured, false)
  assert.equal(state.hasFile, true)
  assert.match(state.error, /invalid cluster join code/i)
})

test('worker join file writes reject invalid codes without leaving a file', (t) => {
  const profileDir = tempDir(t)
  assert.throws(() => writeWorkerJoin(profileDir, 'bad'), /invalid cluster join code/i)
  assert.equal(hasWorkerJoin(profileDir), false)
})
