import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../page-token.js'
import { getPageToken } from '../src/runtime/panel/page-token-store.js'

test('captures the DSH web launch token from the entry-url event', async () => {
  let listener
  apply({ on(name, callback) { if (name === 'webserver/entry-url') listener = callback } })
  assert.equal(typeof listener, 'function')
  listener('http://127.0.0.1:3080/', [
    { label: 'dsh web', url: 'http://127.0.0.1:3080/?token=launch-token', open: true },
  ])
  await Promise.resolve()
  assert.equal(getPageToken(), 'launch-token')
})
