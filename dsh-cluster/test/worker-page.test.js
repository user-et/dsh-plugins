import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createWorkerPageAccess, pageUrlFromTailscaleStatus } from '../src/runtime/worker/worker-page.js'

function context() {
  return {
    get(name) {
      if (name === 'webServer') return { getOrigin: () => 'http://127.0.0.1:3080' }
      return undefined
    },
  }
}

test('a configured page URL is reported as-is', async () => {
  const access = createWorkerPageAccess({
    ctx: context(),
    config: { mode: 'url', url: 'https://worker.tailnet.ts.net/chat' },
  })
  await access.start()
  assert.equal(access.snapshot().url, 'https://worker.tailnet.ts.net/chat')
  assert.equal(access.snapshot().error, null)
  access.stop()
})

test('host-serve uses the host tailscale CLI and reports its MagicDNS origin', async () => {
  const calls = []
  const child = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = () => { calls.push(['kill']) }
  const access = createWorkerPageAccess({
    ctx: context(),
    config: { mode: 'host-serve' },
    run: async (command, args) => {
      calls.push([command, ...args])
      return { stdout: JSON.stringify({ Self: { DNSName: 'worker.tailnet.ts.net.' } }) }
    },
    spawn: (command, args) => {
      calls.push([command, ...args])
      return child
    },
  })
  await access.start()
  assert.equal(access.snapshot().url, 'https://worker.tailnet.ts.net/')
  assert.deepEqual(calls, [
    ['tailscale', 'status', '--json'],
    ['tailscale', 'serve', 'http://127.0.0.1:3080'],
  ])
  access.stop()
  assert.ok(calls.some(call => call[0] === 'kill'))
})

test('host-serve failure is reported without a fake URL', async () => {
  const access = createWorkerPageAccess({
    ctx: context(),
    config: { mode: 'host-serve' },
    run: async () => { throw new Error('tailscale is not installed') },
  })
  await access.start()
  assert.match(access.snapshot().error, /tailscale is not installed/)
  assert.equal(access.snapshot().url, null)
})

test('page access rejects unknown modes and non-http URLs', () => {
  assert.throws(() => createWorkerPageAccess({ ctx: context(), config: { mode: 'funnel' } }), /mode/)
  assert.throws(() => createWorkerPageAccess({ ctx: context(), config: { mode: 'url', url: 'ftp://x' } }), /http/)
  assert.throws(() => createWorkerPageAccess({ ctx: context(), config: { mode: 'url', url: 'https://user:pass@x' } }), /credentials/)
})

test('tailscale DNS parsing requires a DNS name', () => {
  assert.equal(pageUrlFromTailscaleStatus(JSON.stringify({ Self: { DNSName: 'worker.tailnet.ts.net.' } })), 'https://worker.tailnet.ts.net/')
  assert.throws(() => pageUrlFromTailscaleStatus('{}'), /not logged in/)
})

test('sidecar mode reports the sidecar login and page URLs', async () => {
  const calls = []
  const serve = {
    async start(target) {
      calls.push(target)
      return { state: 'listening' }
    },
    async stop() {},
    status() {
      return {
        origin: 'https://worker.tailnet.ts.net',
        loginUrl: null,
        error: null,
        state: 'listening',
      }
    },
  }
  const access = createWorkerPageAccess({
    ctx: context(),
    profileDir: '/tmp/worker-profile',
    config: { mode: 'sidecar' },
    createServe: () => serve,
  })
  await access.start()
  assert.deepEqual(calls, ['http://127.0.0.1:3080'])
  assert.equal(access.snapshot().url, 'https://worker.tailnet.ts.net')
  assert.equal(access.snapshot().loginUrl, null)
  access.stop()
})
