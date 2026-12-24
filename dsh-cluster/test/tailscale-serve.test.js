import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTailscaleServe } from '../src/runtime/scheduler/tailscale-serve.js'

function tick() {
  return new Promise(resolve => setImmediate(resolve))
}

function fakeChild(commands) {
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.stdin = {
    on() {},
    write(data, callback) {
      commands.push(JSON.parse(String(data).trim()))
      callback?.()
      return true
    },
  }
  child.kill = () => { child.emit('close', 0) }
  return child
}

test('serve sidecar follows login, ready and serving events through stdin/stdout', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-cluster-serve-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const commands = []
  const child = fakeChild(commands)
  const calls = []
  const serve = createTailscaleServe({
    profileDir: directory,
    hostname: 'worker-test',
    stateDir: directory,
    command: 'fake-serve-sidecar',
    spawn: (command, args) => {
      calls.push([command, ...args])
      return child
    },
  })
  await serve.start('http://127.0.0.1:3080')
  assert.deepEqual(calls[0], [
    'fake-serve-sidecar', '--state-dir', directory, '--hostname', 'worker-test',
  ])
  child.stdout.write(`${JSON.stringify({ version: 1, type: 'login', url: 'https://login.tailscale.com/a/abc' })}\n`)
  await tick()
  assert.equal(serve.status().state, 'needs-login')
  assert.equal(serve.status().loginUrl, 'https://login.tailscale.com/a/abc')
  child.stdout.write(`${JSON.stringify({ version: 1, type: 'ready', origin: 'https://worker.tailnet.ts.net' })}\n`)
  await tick()
  assert.deepEqual(commands, [{ version: 1, type: 'serve', target: 'http://127.0.0.1:3080' }])
  child.stdout.write(`${JSON.stringify({ version: 1, type: 'serving', origin: 'https://worker.tailnet.ts.net' })}\n`)
  await tick()
  assert.equal(serve.status().state, 'listening')
  assert.equal(serve.status().origin, 'https://worker.tailnet.ts.net')
  await serve.stop()
  assert.equal(serve.status().state, 'disabled')
})

test('serve sidecar rejects a missing target and stops cleanly', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-cluster-serve-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const serve = createTailscaleServe({
    profileDir: directory,
    command: undefined,
    spawn() { throw new Error('spawn must not run without a binary') },
  })
  // Inject a platform without a bundled binary by using an unsupported target is
  // not possible here; instead verify that start rejects a non-string target.
  await assert.rejects(() => serve.start(''), /loopback target origin/)
  await serve.stop()
  assert.equal(serve.status().state, 'disabled')
})
