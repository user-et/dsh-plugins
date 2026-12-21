import test from 'node:test'
import assert from 'node:assert/strict'
import { apply as applyScheduler } from '../scheduler.js'

function harness() {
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
    },
    get() { return undefined },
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

test('scheduler route lets token-authenticated worker and remote-panel traffic reach its handler on DSH 0.3', async () => {
  const { routes, cleanup } = harness()
  try {
    const route = routes.find(candidate => candidate.path === '/cluster')
    assert.ok(route, 'scheduler registers the /cluster route')
    // DSH 0.3 WebServer defaults an unspecified route auth policy to "required".
    // Workers and the remote panel proxy carry their own bearer tokens instead of
    // a browser session, so this route must stay anonymous at the WebServer layer
    // and authenticate each request inside the handler.
    const policy = typeof route.auth === 'function' ? route.auth({}) : (route.auth ?? 'required')
    assert.equal(policy, 'anonymous')
  } finally {
    await cleanup()
  }
})
