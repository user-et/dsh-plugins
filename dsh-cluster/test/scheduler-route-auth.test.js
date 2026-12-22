import test from 'node:test'
import assert from 'node:assert/strict'
import { apply as applyScheduler } from '../scheduler.js'

function harness({ connection } = {}) {
  const routes = []
  const cleanups = []
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    clusterMeta: {
      workerToken: 'worker-token',
      panelToken: 'panel-token',
      getSetting() { return undefined },
      setSetting() {},
      sweep() { return { expired: 0, offline: 0 } },
      clock() { return Date.now() },
      getSnapshot() { return { ok: true } },
    },
    get(name) {
      return name === 'connection' ? connection : undefined
    },
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    effect(fn) {
      const cleanup = fn()
      cleanups.push(cleanup)
      return cleanup
    },
  }
  applyScheduler(ctx, { tailscale: false, tickIntervalMs: 60_000 })
  return {
    routes,
    async cleanup() {
      for (const dispose of cleanups) await dispose?.()
    },
  }
}

function request(method, path, headers = {}) {
  return {
    method,
    url: path,
    headers,
    on() {},
    resume() {},
  }
}

function response() {
  return {
    statusCode: 0,
    headers: {},
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers = {}) {
      this.statusCode = status
      this.headers = headers
      this.headersSent = true
    },
    end(body) {
      this.body = body
      this.writableEnded = true
    },
  }
}

test('scheduler route keeps bearer-token clients anonymous and browser traffic behind WebServer auth', async () => {
  const { routes, cleanup } = harness()
  try {
    const route = routes.find(candidate => candidate.path === '/cluster')
    assert.ok(route, 'scheduler registers the /cluster route')
    assert.equal(typeof route.auth, 'function')
    const worker = { headers: { authorization: 'Bearer worker-token' }, url: new URL('http://x/cluster/workers/heartbeat') }
    const browser = { headers: { cookie: 'dsh-auth=x' }, url: new URL('http://x/cluster/snapshot') }
    assert.equal(route.auth(worker), 'anonymous')
    assert.equal(route.auth(browser), 'required')
  } finally {
    await cleanup()
  }
})

test('scheduler route forwards the WebServer peer for an already-authenticated browser request', async () => {
  const { routes, cleanup } = harness()
  try {
    const route = routes.find(candidate => candidate.path === '/cluster')
    const res = response()
    await route.handler(
      request('GET', '/cluster/snapshot', { host: 'localhost', cookie: 'dsh-auth=x' }),
      res,
      { principal: { kind: 'owner' } },
    )
    assert.equal(res.statusCode, 200)
    assert.deepEqual(JSON.parse(res.body), { ok: true })
  } finally {
    await cleanup()
  }
})

test('scheduler panel route rejects an invalid bearer token without falling back to connection auth', async () => {
  const connection = {
    admit() {
      throw new Error('connection auth must not run for bearer-token clients')
    },
  }
  const { routes, cleanup } = harness({ connection })
  try {
    const route = routes.find(candidate => candidate.path === '/cluster')
    const res = response()
    await route.handler(
      request('GET', '/cluster/snapshot', { host: 'localhost', authorization: 'Bearer wrong' }),
      res,
      undefined,
    )
    assert.equal(res.statusCode, 401)
    assert.equal(JSON.parse(res.body).error, 'unauthorized')
  } finally {
    await cleanup()
  }
})

test('scheduler registers the worker DSH page proxy behind WebServer authentication', async () => {
  const { routes, cleanup } = harness()
  try {
    const route = routes.find(candidate => candidate.path === '/cluster-page')
    assert.ok(route, 'scheduler registers the worker page proxy route')
    assert.equal(route.kind, 'prefix')
    assert.equal(route.auth, 'required')
    assert.equal(typeof route.handler, 'function')
  } finally {
    await cleanup()
  }
})
