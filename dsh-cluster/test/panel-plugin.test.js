import test from 'node:test'
import assert from 'node:assert/strict'
import { apply as applyPanel } from '../index.js'

test('panel host registers a remote proxy route only when configured', () => {
  const routes = []
  const ctx = {
    logger: { warn() {}, error() {}, info() {} },
    inject(_deps, callback) {
      const child = {
        get(name) {
          return name === 'connection' ? { requestRejection: () => undefined } : undefined
        },
        webServer: {
          register(route) {
            routes.push(route)
            return () => {}
          },
        },
        effect(fn) { return fn() },
      }
      callback(child)
    },
  }
  applyPanel(ctx, {})
  assert.equal(routes.length, 0)
  applyPanel(ctx, { schedulerUrl: 'https://control.example', panelToken: 'panel-token' })
  assert.equal(routes.length, 1)
  assert.equal(routes[0].kind, 'prefix')
  assert.equal(routes[0].path, '/cluster')
  assert.equal(typeof routes[0].handler, 'function')
})
