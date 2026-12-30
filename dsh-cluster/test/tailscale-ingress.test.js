import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createTailscaleIngress, resolveTailscaleConfig, resolveTailscaleMode } from '../src/runtime/scheduler/tailscale-ingress.js'
import { parseJoinCode } from '../src/runtime/scheduler/tailscale.js'

function fakeClient(initial) {
  let info = initial
  return {
    set(next) { info = next },
    async detect() { return info },
  }
}

const RUNNING = {
  installed: true,
  running: true,
  ipv4: '127.0.0.1',
  dnsName: 'control.tailnet.ts.net',
  backendState: 'Running',
  reason: 'running',
  error: null,
}

const NOT_INSTALLED = {
  installed: false,
  running: false,
  ipv4: null,
  dnsName: null,
  backendState: null,
  reason: 'not-installed',
  error: 'tailscale command not found',
}

test('tailscale connection config defaults to the container Funnel sidecar and keeps host mode available', () => {
  assert.deepEqual(resolveTailscaleConfig({}), {
    enabled: false,
    mode: 'funnel',
    port: 3082,
    pollIntervalMs: 30_000,
    command: undefined,
    funnel: { command: undefined, hostname: undefined, stateDir: undefined },
  })
  assert.deepEqual(
    resolveTailscaleConfig({
      tailscale: { mode: 'host', enabled: true, port: 4_000, pollIntervalMs: 5_000, command: '/usr/bin/tailscale' },
    }),
    {
      enabled: true,
      mode: 'host',
      port: 4_000,
      pollIntervalMs: 5_000,
      command: '/usr/bin/tailscale',
      funnel: { command: undefined, hostname: undefined, stateDir: undefined },
    },
  )
  assert.equal(resolveTailscaleConfig({ tailscale: true }).mode, 'funnel')
  const funnel = resolveTailscaleConfig({
    tailscale: {
      funnel: { command: '/opt/funnel', hostname: 'dsh-cluster-control', stateDir: '/tmp/funnel' },
    },
  })
  assert.equal(funnel.mode, 'funnel')
  assert.deepEqual(funnel.funnel, {
    command: '/opt/funnel',
    hostname: 'dsh-cluster-control',
    stateDir: '/tmp/funnel',
  })
  assert.throws(() => resolveTailscaleConfig({ tailscale: { enabled: true, port: -1 } }), /port/)
  assert.throws(() => resolveTailscaleConfig({ tailscale: { mode: 'sideways' } }), /mode/)
  assert.throws(() => resolveTailscaleConfig({ tailscale: { funnel: { hostname: 'bad host' } } }), /hostname/)
  assert.throws(() => resolveTailscaleConfig({ tailscale: [] }), /tailscale/)
})

test('panel setting controls Tailscale enablement unless config pins it', () => {
  assert.deepEqual(resolveTailscaleMode({}, 'true'), { enabled: true, locked: false })
  assert.deepEqual(resolveTailscaleMode({}, 'false'), { enabled: false, locked: false })
  assert.deepEqual(resolveTailscaleMode({}, undefined), { enabled: false, locked: false })
  assert.deepEqual(resolveTailscaleMode({ tailscale: { enabled: false } }, 'true'), { enabled: false, locked: true })
  assert.deepEqual(resolveTailscaleMode({ tailscale: true }, 'false'), { enabled: true, locked: true })
  assert.deepEqual(resolveTailscaleMode({ tailscale: { port: 4_000 } }, 'true'), { enabled: true, locked: false })
  assert.throws(() => resolveTailscaleMode({ tailscale: { enabled: 'yes' } }, 'true'), /enabled/)
})

test('Tailscale can be enabled and disabled at runtime and changes are reported', async (t) => {
  const client = fakeClient(RUNNING)
  const changes = []
  const controller = createTailscaleIngress({
    enabled: false,
    port: 0,
    pollIntervalMs: 60_000,
    workerToken: 'worker-secret',
    client,
    onEnabledChange: enabled => { changes.push(enabled) },
    handler: (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
    },
  })
  t.after(() => controller.stop())
  await controller.start()
  assert.equal(controller.status().enabled, false)
  assert.equal(controller.status().state, 'disabled')
  const enabled = await controller.setEnabled(true)
  assert.equal(enabled.state, 'listening')
  assert.equal(enabled.enabled, true)
  assert.equal(enabled.locked, false)
  assert.deepEqual(changes, [true])
  assert.ok((await fetch(`${enabled.ingress.schedulerUrl}/cluster/health`)).ok)
  const disabled = await controller.setEnabled(false)
  assert.equal(disabled.state, 'disabled')
  assert.deepEqual(changes, [true, false])
  await assert.rejects(fetch(`${enabled.ingress.schedulerUrl}/cluster/health`))
})

test('config-pinned Tailscale enablement cannot be changed from the panel', async (t) => {
  const changes = []
  const controller = createTailscaleIngress({
    enabled: false,
    locked: true,
    port: 0,
    pollIntervalMs: 60_000,
    client: fakeClient(RUNNING),
    onEnabledChange: enabled => { changes.push(enabled) },
    handler: (_req, res) => { res.end('ok') },
  })
  t.after(() => controller.stop())
  await controller.start()
  assert.equal(controller.status().locked, true)
  await assert.rejects(controller.setEnabled(true), error => error.status === 409)
  assert.deepEqual(changes, [])
})

test('tailscale ingress binds only the detected address, serves the cluster handler, and produces join codes', async (t) => {
  const client = fakeClient(RUNNING)
  const controller = createTailscaleIngress({
    enabled: true,
    port: 0,
    pollIntervalMs: 60_000,
    workerToken: 'worker-secret',
    client,
    handler: (req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ path: req.url }))
    },
  })
  t.after(() => controller.stop())
  await controller.start()
  const status = controller.status()
  assert.equal(status.enabled, true)
  assert.equal(status.state, 'listening')
  assert.equal(status.reason, 'listening')
  assert.equal(status.ingress.listening, true)
  assert.equal(status.ingress.address, '127.0.0.1')
  assert.ok(status.ingress.port > 0)
  assert.equal(status.ingress.schedulerUrl, `http://127.0.0.1:${status.ingress.port}`)
  assert.equal(status.workerToken, undefined)

  const response = await fetch(`${status.ingress.schedulerUrl}/cluster/anything`)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { path: '/cluster/anything' })

  const invite = controller.invite()
  assert.equal(invite.schedulerUrl, status.ingress.schedulerUrl)
  assert.equal(invite.token, 'worker-secret')
  assert.deepEqual(parseJoinCode(invite.join), {
    schedulerUrl: status.ingress.schedulerUrl,
    token: 'worker-secret',
  })

  await controller.stop()
  assert.equal(controller.status().state, 'disabled')
  assert.equal(controller.status().ingress.listening, false)
  await assert.rejects(fetch(`${status.ingress.schedulerUrl}/cluster/anything`))
})

test('tailscale ingress stays off when disabled and reports missing clients without throwing', async (t) => {
  const disabled = createTailscaleIngress({ enabled: false, port: 0, client: fakeClient(RUNNING) })
  t.after(() => disabled.stop())
  await disabled.start()
  assert.equal(disabled.status().state, 'disabled')
  assert.equal(disabled.status().ingress.listening, false)
  assert.throws(() => disabled.invite(), error => error.status === 409)

  const unavailable = createTailscaleIngress({
    enabled: true,
    port: 0,
    workerToken: 'worker-secret',
    client: fakeClient(NOT_INSTALLED),
    handler: () => { throw new Error('handler must not be called') },
  })
  t.after(() => unavailable.stop())
  await unavailable.start()
  const status = unavailable.status()
  assert.equal(status.state, 'unavailable')
  assert.equal(status.reason, 'not-installed')
  assert.equal(status.ingress.listening, false)
  assert.throws(() => unavailable.invite(), error => error.status === 409)
})

test('tailscale ingress reconciles when the tailnet address becomes available', async (t) => {
  const client = fakeClient(NOT_INSTALLED)
  const controller = createTailscaleIngress({
    enabled: true,
    port: 0,
    pollIntervalMs: 60_000,
    workerToken: 'worker-secret',
    client,
    handler: (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
    },
  })
  t.after(() => controller.stop())
  await controller.start()
  assert.equal(controller.status().state, 'unavailable')
  client.set(RUNNING)
  await controller.refresh()
  const status = controller.status()
  assert.equal(status.state, 'listening')
  assert.ok(status.ingress.port > 0)
  assert.equal((await fetch(`${status.ingress.schedulerUrl}/cluster/ping`)).status, 200)
})

test('tailscale ingress reports port conflicts and recovers after a successful refresh', async (t) => {
  const blocker = createServer()
  await new Promise(resolve => blocker.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => { blocker.close(() => resolve()); blocker.closeAllConnections?.() }))
  const occupiedPort = blocker.address().port
  const client = fakeClient(RUNNING)
  const controller = createTailscaleIngress({
    enabled: true,
    port: occupiedPort,
    pollIntervalMs: 60_000,
    workerToken: 'worker-secret',
    client,
    handler: (_req, res) => {
      res.writeHead(200)
      res.end('ok')
    },
  })
  t.after(() => controller.stop())
  await controller.start()
  let status = controller.status()
  assert.equal(status.state, 'error')
  assert.equal(status.reason, 'bind-failed')
  await new Promise(resolve => { blocker.close(() => resolve()); blocker.closeAllConnections?.() })
  await controller.refresh()
  status = controller.status()
  assert.equal(status.state, 'listening')
  assert.equal(status.ingress.port, occupiedPort)
})

test('external ingress uses a configured stable URL without starting Tailscale', async () => {
  const config = resolveTailscaleConfig({
    tailscale: { mode: 'external', externalUrl: 'https://dsh-cluster.example.com/' },
  })
  assert.equal(config.mode, 'external')
  assert.equal(config.externalUrl, 'https://dsh-cluster.example.com')
  assert.deepEqual(resolveTailscaleMode({ tailscale: { mode: 'external' } }, undefined), { enabled: true, locked: true })
  const { createExternalIngress } = await import('../src/runtime/scheduler/external-ingress.js')
  const ingress = createExternalIngress({ url: config.externalUrl })
  await ingress.start()
  const status = ingress.status()
  assert.equal(status.mode, 'external')
  assert.equal(status.state, 'listening')
  assert.equal(status.ingress.schedulerUrl, 'https://dsh-cluster.example.com')
  await ingress.stop()
  assert.throws(() => resolveTailscaleConfig({ tailscale: { mode: 'external' } }), /externalUrl/)
  assert.throws(() => resolveTailscaleConfig({ tailscale: { mode: 'external', externalUrl: 'ftp://bad' } }), /http or https/)
})

test('external ingress config can be supplied independently of Tailscale settings', async () => {
  const { resolveIngressConfig } = await import('../src/runtime/scheduler/external-ingress.js')
  assert.equal(resolveIngressConfig({}), undefined)
  assert.equal(resolveIngressConfig({ ingress: { mode: 'tailscale' } }), undefined)
  assert.deepEqual(resolveIngressConfig({ ingress: { mode: 'external', publicUrl: 'https://dsh.example.com/' } }), {
    mode: 'external',
    url: 'https://dsh.example.com',
  })
  assert.throws(() => resolveIngressConfig({ ingress: { mode: 'external' } }), /publicUrl/)
  assert.throws(() => resolveIngressConfig({ ingress: { mode: 'other' } }), /ingress.mode/)
})
