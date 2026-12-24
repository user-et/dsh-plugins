import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../page-token.js'
import { getPageToken } from '../src/runtime/panel/page-token-store.js'

test('captures the launch token even when DSH does not emit entry-url', async () => {
  let listener
  let emitted = 0
  const webServer = { getOrigin: () => 'http://127.0.0.1:3080/' }
  const ctx = {
    on(name, callback) {
      if (name === 'webserver/entry-url') listener = callback
    },
    inject(deps, callback) {
      assert.deepEqual(deps, ['webServer'])
      callback({
        get(name) { return name === 'webServer' ? webServer : undefined },
        emit(target, name, baseUrl, entries) {
          assert.equal(target, webServer)
          assert.equal(name, 'webserver/entry-url')
          assert.equal(baseUrl, 'http://127.0.0.1:3080/')
          emitted += 1
          entries.push({
            label: 'dsh web',
            url: 'http://127.0.0.1:3080/?token=fallback-token',
            open: true,
          })
          listener(baseUrl, entries)
        },
        effect() {},
      })
    },
  }
  apply(ctx)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(emitted, 1)
  assert.equal(getPageToken(), 'fallback-token')
})
