import test from 'node:test'
import assert from 'node:assert/strict'
import { MODULE_IDS, resolveModuleId, createModuleAccessors } from '../src/runtime/common/vocabulary/index.js'
import { createCachedAsyncReader, projectModules } from '../src/runtime/common/projection/index.js'
import { createModulesHandler } from '../src/runtime/common/admin/index.js'
import { sendJson, readJsonBody } from '../src/runtime/common/http.js'

test('vocabulary resolves legacy input to the six canonical module IDs', () => {
  assert.deepEqual(MODULE_IDS, ['identity', 'state', 'capability', 'mind', 'memory', 'body'])
  assert.equal(resolveModuleId('skills'), 'capability')
  assert.equal(resolveModuleId('constraints'), 'mind')
  assert.equal(resolveModuleId('live2d'), 'body')
  assert.equal(resolveModuleId('unknown'), undefined)
})

test('legacy config accessors map aliases while canonical status stays canonical', () => {
  const config = { identity: true, state: false, skills: true, rules: false, live2d: true }
  const accessors = createModuleAccessors(config)
  assert.equal(accessors.capability.get(), true)
  assert.equal(accessors.mind.get(), false)
  accessors.body.set(false)
  assert.equal(config.live2d, false)
  assert.deepEqual(projectModules(accessors), {
    identity: true, state: false, capability: true, mind: false, memory: false, body: false,
  })
})

test('cached projection coalesces concurrent reads and invalidates explicitly', async () => {
  let reads = 0
  const cache = createCachedAsyncReader(async () => ({ reads: ++reads }), { ttlMs: 1000 })
  const [a, b] = await Promise.all([cache.read(), cache.read()])
  assert.deepEqual(a, b)
  assert.equal(reads, 1)
  cache.invalidate()
  assert.deepEqual(await cache.read(), { reads: 2 })
})

test('HTTP boundary emits JSON and bounds malformed request bodies', async () => {
  const response = { writeHead(code, headers) { this.status = code; this.headers = headers }, end(body) { this.body = body } }
  sendJson(response, 200, { ok: true })
  assert.equal(response.headers['content-type'], 'application/json; charset=utf-8')
  assert.deepEqual(JSON.parse(response.body), { ok: true })
  const request = { async *[Symbol.asyncIterator]() { yield Buffer.from('{bad}') } }
  await assert.rejects(readJsonBody(request), { status: 400 })
})

test('module admin endpoint authenticates, applies origin protection, and rejects noncanonical input', async () => {
  let enabled = true
  let admitted = false
  const handler = createModulesHandler({
    connection: { admit: () => { admitted = true; return { rejection: 401 } } },
    getModules: () => ({ identity: enabled }),
    setModule: (_id, value) => { enabled = value },
  })
  const response = { writeHead(code) { this.status = code }, end(body) { this.body = body } }
  const bytes = Buffer.from(JSON.stringify({ enabled: false }))
  await handler({ url: '/agent-soul/modules/identity', method: 'POST', headers: { host: 'local', origin: 'https://evil' }, async *[Symbol.asyncIterator]() { yield bytes } }, response, {})
  assert.equal(admitted, true)
  assert.equal(response.status, 401)
  assert.equal(enabled, true)

  const allowed = { writeHead(code) { this.status = code }, end(body) { this.body = body } }
  const allowedHandler = createModulesHandler({
    connection: { admit: () => ({}) },
    getModules: () => ({ identity: enabled }),
    setModule: (_id, value) => { enabled = value },
  })
  await allowedHandler({ url: '/agent-soul/modules/identity', method: 'POST', headers: { host: 'local', origin: 'https://evil' }, async *[Symbol.asyncIterator]() { yield bytes } }, allowed, {})
  assert.equal(allowed.status, 403)
  assert.equal(enabled, true)
  const accepted = { writeHead(code) { this.status = code }, end(body) { this.body = body } }
  await allowedHandler({ url: '/agent-soul/modules/skills', method: 'POST', headers: { host: 'local', origin: 'http://local' }, async *[Symbol.asyncIterator]() { yield bytes } }, accepted, {})
  assert.equal(accepted.status, 200)
  assert.equal(enabled, false)
  assert.deepEqual(JSON.parse(accepted.body), { modules: { identity: false } })
})
