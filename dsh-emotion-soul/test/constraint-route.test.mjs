import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import test from 'node:test'
import { registerConstraintRoute } from '../dist/host/constraints/http.js'
import { ConstraintMemory } from '../dist/infrastructure/constraints/memory.js'

function response() {
  return {
    headersSent: false,
    writableEnded: false,
    status: undefined,
    body: undefined,
    writeHead(status) { this.status = status; this.headersSent = true },
    end(body = '') { this.body = body; this.writableEnded = true },
  }
}

function request(method, url, headers = {}, body) {
  const stream = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
  stream.method = method
  stream.url = url
  stream.headers = headers
  return stream
}

test('management route requires an admitted peer and same-origin mutation', async t => {
  const directory = await mkdtemp(`${tmpdir()}\\emotion-soul-route-`)
  t.after(() => rm(directory, { recursive: true, force: true }))
  let route
  let rejectUnauthenticated = true
  const memory = new ConstraintMemory(directory)
  const dispose = registerConstraintRoute(
    { register(value) { route = value; return () => {} } },
    { admit() { return { rejection: rejectUnauthenticated ? 401 : undefined } } },
    memory,
    () => [],
  )
  t.after(() => dispose?.())
  assert.equal(route.auth, 'required')

  let res = response()
  await route.handler(request('GET', '/emotion-soul/constraints'), res)
  assert.equal(res.status, 401)

  rejectUnauthenticated = false
  res = response()
  await route.handler(request('POST', '/emotion-soul/constraints', { origin: 'https://other.invalid', host: 'local.invalid' }, {
    scope: 'global', action: 'propose', text: 'Keep edits minimal', evidence: 'User explicitly requested it.',
  }), res, {})
  assert.equal(res.status, 403)

  const post = async payload => {
    const result = response()
    await route.handler(request('POST', '/emotion-soul/constraints', { origin: 'http://local.invalid', host: 'local.invalid' }, payload), result, {})
    return { status: result.status, body: JSON.parse(result.body) }
  }
  const proposed = await post({ scope: 'global', action: 'propose', text: 'Keep edits minimal', evidence: 'User explicitly requested it.' })
  assert.equal(proposed.status, 200)
  assert.equal(proposed.body.state.candidates.length, 1)

  const approved = await post({ scope: 'global', action: 'approve', id: proposed.body.candidate.id })
  assert.equal(approved.status, 200)
  assert.equal(approved.body.state.active[0].text, 'Keep edits minimal')
})
