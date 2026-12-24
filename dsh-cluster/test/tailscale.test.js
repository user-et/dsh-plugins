import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTailscaleClient, encodeJoinCode, parseJoinCode } from '../src/runtime/scheduler/tailscale.js'

function statusPayload(extra = {}) {
  return JSON.stringify({
    BackendState: 'Running',
    Self: {
      TailscaleIPs: ['100.64.12.34', 'fd7a:115c:a1e0::1'],
      DNSName: 'control.tailnet.ts.net.',
      HostName: 'control',
    },
    ...extra,
  })
}

test('tailscale detection reports a connected node and its IPv4/DNS identity', async () => {
  const client = createTailscaleClient({
    runCommand: async (command, args) => {
      assert.equal(command, 'tailscale')
      assert.deepEqual(args, ['status', '--json'])
      return { code: 0, stdout: statusPayload(), stderr: '', errorCode: undefined }
    },
  })
  const info = await client.detect()
  assert.equal(info.installed, true)
  assert.equal(info.running, true)
  assert.equal(info.ipv4, '100.64.12.34')
  assert.equal(info.dnsName, 'control.tailnet.ts.net')
  assert.equal(info.backendState, 'Running')
  assert.equal(info.reason, 'running')
})

test('tailscale detection distinguishes missing client, not-logged-in, and missing IPv4', async () => {
  const missing = await createTailscaleClient({
    runCommand: async () => ({ code: 1, stdout: '', stderr: '', errorCode: 'ENOENT' }),
  }).detect()
  assert.equal(missing.installed, false)
  assert.equal(missing.reason, 'not-installed')

  const needsLogin = await createTailscaleClient({
    runCommand: async () => ({ code: 1, stdout: JSON.stringify({ BackendState: 'NeedsLogin' }), stderr: '' }),
  }).detect()
  assert.equal(needsLogin.installed, true)
  assert.equal(needsLogin.running, false)
  assert.equal(needsLogin.reason, 'needs-login')

  const noIpv4 = await createTailscaleClient({
    runCommand: async () => ({
      code: 0,
      stdout: JSON.stringify({ BackendState: 'Running', Self: { TailscaleIPs: ['fd7a::1'], DNSName: 'control.tailnet.ts.net.' } }),
      stderr: '',
    }),
  }).detect()
  assert.equal(noIpv4.running, true)
  assert.equal(noIpv4.ipv4, null)
  assert.equal(noIpv4.reason, 'no-ipv4')
})

test('tailscale detection surfaces CLI errors without leaking raw status output', async () => {
  const info = await createTailscaleClient({
    runCommand: async () => ({
      code: 1,
      stdout: 'not json',
      stderr: 'failed to connect to local tailscaled; it may be running as a different user',
      errorCode: undefined,
    }),
  }).detect()
  assert.equal(info.installed, true)
  assert.equal(info.reason, 'cli-error')
  assert.match(info.error, /local tailscaled/)
})

test('tailscale client invokes an external tailscale CLI path', { skip: process.platform === 'win32' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-fake-tailscale-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const script = join(dir, 'tailscale')
  writeFileSync(script, `#!/bin/sh\nprintf '%s' '${statusPayload()}'\n`)
  chmodSync(script, 0o755)
  const info = await createTailscaleClient({ command: script }).detect()
  assert.equal(info.installed, true)
  assert.equal(info.running, true)
  assert.equal(info.ipv4, '100.64.12.34')
})

test('join codes round-trip scheduler URL and worker token', () => {
  const code = encodeJoinCode({
    schedulerUrl: 'http://100.64.12.34:3082',
    token: 'worker-token-value',
  })
  assert.match(code, /^dshcluster1\./)
  assert.deepEqual(parseJoinCode(code), {
    schedulerUrl: 'http://100.64.12.34:3082',
    token: 'worker-token-value',
  })
  assert.deepEqual(parseJoinCode({ schedulerUrl: 'https://scheduler.example', token: 't' }), {
    schedulerUrl: 'https://scheduler.example',
    token: 't',
  })
  assert.throws(() => parseJoinCode('dshcluster1.not-a-code'), /invalid cluster join code/i)
  assert.throws(() => parseJoinCode('not-a-code'), /invalid cluster join code/i)
})
