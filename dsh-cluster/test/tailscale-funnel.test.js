import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTailscaleFunnel } from '../src/runtime/scheduler/tailscale-funnel.js'
import { parseJoinCode } from '../src/runtime/scheduler/tailscale.js'

const LOGIN_URL = 'https://login.tailscale.com/a/abc123'
const ORIGIN = 'https://dsh-cluster-test.tailnet.ts.net'

function fakeChild() {
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.stdin = new PassThrough()
  child.killed = false
  child.stdinData = ''
  child.stdin.on('data', chunk => { child.stdinData += String(chunk) })
  child.kill = () => {
    if (child.killed) return true
    child.killed = true
    queueMicrotask(() => child.emit('close', 0))
    return true
  }
  child.send = record => {
    child.stdout.write(`${JSON.stringify(record)}\n`)
  }
  return child
}

async function waitFor(predicate, timeout = 2_000) {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('timed out waiting for funnel sidecar state')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

async function fixture(t) {
  const profileDir = mkdtempSync(join(tmpdir(), 'dsh-cluster-funnel-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  const child = fakeChild()
  let spawn
  const controller = createTailscaleFunnel({
    enabled: true,
    workerToken: 'worker-secret',
    executable: '/fake/dsh-mobile-funnel',
    profileDir,
    hostname: 'dsh-cluster-test',
    handler: (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('worker-target')
    },
    spawnProcess: (file, args, options) => {
      spawn = { file, args, options }
      return child
    },
  })
  t.after(() => controller.stop())
  await controller.start()
  await waitFor(() => child.killed === false)
  return { controller, child, profileDir, getSpawn: () => spawn }
}

test('Funnel sidecar asks for login, targets the local worker handler, and produces invites', async (t) => {
  const { controller, child, getSpawn } = await fixture(t)
  const spawn = getSpawn()
  assert.equal(spawn.file, '/fake/dsh-mobile-funnel')
  assert.equal(spawn.args.includes('--state-dir'), true)
  assert.equal(spawn.args.includes('--hostname'), true)
  assert.equal(spawn.args[spawn.args.indexOf('--hostname') + 1], 'dsh-cluster-test')
  assert.equal(spawn.options.env?.TS_AUTHKEY, undefined)

  child.send({ version: 1, type: 'login', url: LOGIN_URL })
  await waitFor(() => controller.status().reason === 'needs-login')
  assert.equal(controller.status().loginUrl, LOGIN_URL)
  assert.equal(controller.status().state, 'starting')

  child.send({ version: 1, type: 'ready', origin: ORIGIN })
  await waitFor(() => child.stdinData.includes('"type":"serve"'))
  const serve = JSON.parse(child.stdinData.trim().split('\n').at(-1))
  assert.equal(serve.type, 'serve')
  assert.match(serve.target, /^http:\/\/127\.0\.0\.1:\d+$/)
  const targetResponse = await fetch(serve.target)
  assert.equal(await targetResponse.text(), 'worker-target')
  assert.equal(controller.status().ingress.schedulerUrl, null)

  child.send({ version: 1, type: 'serving', origin: ORIGIN })
  await waitFor(() => controller.status().reason === 'listening')
  const status = controller.status()
  assert.equal(status.mode, 'funnel')
  assert.equal(status.ingress.schedulerUrl, ORIGIN)
  assert.equal(status.ingress.listening, true)
  const invite = controller.invite()
  assert.equal(invite.schedulerUrl, ORIGIN)
  assert.deepEqual(parseJoinCode(invite.join), {
    schedulerUrl: ORIGIN,
    token: 'worker-secret',
  })
})

test('Funnel sidecar surfaces setup links and stops cleanly', async (t) => {
  const { controller, child } = await fixture(t)
  child.send({
    version: 1,
    type: 'error',
    code: 'funnel_permission_required',
    url: 'https://tailscale.com/s/no-funnel',
  })
  await waitFor(() => controller.status().reason === 'funnel-setup')
  const status = controller.status()
  assert.equal(status.setupUrl, 'https://tailscale.com/s/no-funnel')
  assert.equal(status.error, 'funnel_permission_required')

  await controller.setEnabled(false)
  assert.equal(child.killed, true)
  assert.equal(controller.status().reason, 'disabled')
  assert.equal(controller.status().ingress.schedulerUrl, null)
})

test('Funnel interactive setup URL survives sidecar exit', async (t) => {
  const { controller, child } = await fixture(t)
  const setupUrl = 'https://login.tailscale.com/f/funnel?node=njHgDMbcW211CNTRL'
  child.send({ version: 1, type: 'error', code: 'funnel_https_required', url: setupUrl })
  await waitFor(() => controller.status().reason === 'funnel-setup')
  assert.equal(controller.status().setupUrl, setupUrl)

  child.emit('close', 1)
  await waitFor(() => controller.status().running === false)
  const status = controller.status()
  assert.equal(status.state, 'error')
  assert.equal(status.reason, 'funnel-setup')
  assert.equal(status.setupUrl, setupUrl)
  assert.equal(status.error, 'funnel_https_required')
})

test('Funnel ignores interactive setup links outside Tailscale hosts', async (t) => {
  const { controller, child } = await fixture(t)
  child.send({
    version: 1,
    type: 'error',
    code: 'funnel_https_required',
    url: 'https://login.tailscale.com.example.test/f/funnel',
  })
  await waitFor(() => controller.status().reason === 'sidecar-error')
  assert.equal(controller.status().setupUrl, null)
})
