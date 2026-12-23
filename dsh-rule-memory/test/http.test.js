import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RuleMemoryStore } from '../src/infrastructure/rules/store.js'
import { createRuleMemoryHttpHandler } from '../src/host/rules/http.js'

const AUTH = { 'x-panel-auth': 'yes' }

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-rule-memory-http-'))
  let epoch = Date.parse('2026-01-01T00:00:00.000Z')
  const store = new RuleMemoryStore({
    storageDir: dir,
    now: () => new Date(epoch += 1_000),
    idFactory: (() => {
      let id = 0
      return () => `rm-${++id}`
    })(),
  })
  const connection = {
    requestRejection: ({ headers }) => headers['x-panel-auth'] === 'yes' ? undefined : 401,
  }
  const handler = createRuleMemoryHttpHandler({ store, connection })
  const server = createServer((req, res) => { void handler(req, res) })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const base = `http://127.0.0.1:${server.address().port}`
  t.after(async () => {
    await new Promise(resolve => {
      server.close(() => resolve())
      server.closeAllConnections?.()
    })
    rmSync(dir, { recursive: true, force: true })
  })
  return { base, store, dir }
}

async function request(base, path, { method = 'GET', body, headers = {}, auth = true } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(auth ? AUTH : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
  let parsed = null
  try { parsed = await response.json() } catch {}
  return { status: response.status, body: parsed }
}

const rulePath = id => `/rule-memory/rules/${encodeURIComponent(id)}`

test('serves the persisted state to an authenticated client', async (t) => {
  const { base } = await fixture(t)
  const result = await request(base, '/rule-memory/state')

  assert.equal(result.status, 200)
  assert.equal(result.body.persistent, true)
  assert.deepEqual(result.body.rules, [])
  assert.equal(result.body.stats.candidates, 0)
})

test('concept and relation endpoints preserve human review states', async (t) => {
  const { base } = await fixture(t)
  const missing = await request(base, '/rule-memory/concepts/missing/status', { method: 'POST', body: { status: 'active' } })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error, 'unknown-concept')
  const first = await request(base, '/rule-memory/concepts', { method: 'POST', body: { label: 'Animal', aliases: ['动物'] } })
  const second = await request(base, '/rule-memory/concepts', { method: 'POST', body: { label: 'Mammal' } })
  const third = await request(base, '/rule-memory/concepts', { method: 'POST', body: { label: 'Creature' } })
  const animal = first.body.concepts[0]
  const mammal = second.body.concepts[1]
  const creature = third.body.concepts[2]
  assert.equal(animal.status, 'candidate')
  const relation = await request(base, '/rule-memory/relations', {
    method: 'POST', body: { from: mammal.id, type: 'is-a', to: animal.id },
  })
  const edge = relation.body.relations[0]
  assert.equal(edge.status, 'candidate')
  const active = await request(base, `/rule-memory/relations/${edge.id}/status`, { method: 'POST', body: { status: 'active' } })
  assert.equal(active.status, 200)
  assert.equal(active.body.relations[0].status, 'active')
  const merged = await request(base, '/rule-memory/concepts/merge', {
    method: 'POST', body: { sourceId: animal.id, targetId: creature.id },
  })
  assert.equal(merged.status, 200)
  assert.equal(merged.body.concepts.some(item => item.id === animal.id), false)
  assert.equal(merged.body.relations[0].to, creature.id)
})

test('creates, edits, activates, encodes, archives, and deletes a rule through the API', async (t) => {
  const { base, store } = await fixture(t)

  const created = await request(base, '/rule-memory/rules', {
    method: 'POST',
    body: {
      title: 'Use pnpm',
      instruction: 'Always use pnpm.',
      evidence: 'The npm attempt failed.',
      keywords: ['pnpm'],
      paths: ['package.json'],
    },
  })
  assert.equal(created.status, 200)
  assert.equal(created.body.rules.length, 1)
  const id = created.body.rules[0].id
  assert.equal(created.body.rules[0].status, 'candidate')

  const edited = await request(base, rulePath(id), {
    method: 'POST',
    body: {
      instruction: 'Use pnpm for all workspace commands.',
      keywords: ['pnpm', 'install'],
      severity: 'high',
    },
  })
  assert.equal(edited.status, 200)
  assert.equal(edited.body.rules[0].instruction, 'Use pnpm for all workspace commands.')
  assert.deepEqual(edited.body.rules[0].keywords, ['pnpm', 'install'])

  const activated = await request(base, `${rulePath(id)}/status`, {
    method: 'POST',
    body: { status: 'active' },
  })
  assert.equal(activated.status, 200)
  assert.equal(activated.body.rules[0].status, 'active')
  assert.equal(store.search({ query: 'pnpm install', paths: [] }).length, 1)

  const encoded = await request(base, `${rulePath(id)}/encoded`, {
    method: 'POST',
    body: { ref: 'test/pnpm.test.js' },
  })
  assert.equal(encoded.status, 200)
  assert.equal(encoded.body.rules[0].encoded.ref, 'test/pnpm.test.js')
  assert.equal(store.search({ query: 'pnpm install', paths: [] }).length, 0)

  const unencoded = await request(base, `${rulePath(id)}/encoded`, {
    method: 'POST',
    body: { ref: null },
  })
  assert.equal(unencoded.status, 200)
  assert.equal(unencoded.body.rules[0].encoded, null)

  const archived = await request(base, `${rulePath(id)}/status`, {
    method: 'POST',
    body: { status: 'archived' },
  })
  assert.equal(archived.status, 200)

  const removed = await request(base, rulePath(id), { method: 'DELETE' })
  assert.equal(removed.status, 200)
  assert.equal(removed.body.rules.length, 0)
})

test('rejects unauthenticated reads and writes before state can change', async (t) => {
  const { base, store } = await fixture(t)

  const read = await request(base, '/rule-memory/state', { auth: false })
  assert.equal(read.status, 401)

  const write = await request(base, '/rule-memory/rules', {
    method: 'POST',
    auth: false,
    body: { title: 'x', instruction: 'y', evidence: 'z' },
  })
  assert.equal(write.status, 401)
  assert.equal(store.listState().rules.length, 0)

  const conceptWrite = await request(base, '/rule-memory/concepts', {
    method: 'POST', auth: false, body: { label: 'Unauthenticated' },
  })
  assert.equal(conceptWrite.status, 401)
  assert.equal(store.listState().concepts.length, 0)
})

test('rejects cross-origin writes and invalid input', async (t) => {
  const { base, store } = await fixture(t)

  const crossOrigin = await request(base, '/rule-memory/rules', {
    method: 'POST',
    headers: { origin: 'http://evil.example' },
    body: { title: 'x', instruction: 'y', evidence: 'z' },
  })
  assert.equal(crossOrigin.status, 403)
  assert.equal(store.listState().rules.length, 0)

  const conceptCrossOrigin = await request(base, '/rule-memory/concepts', {
    method: 'POST',
    headers: { origin: 'http://evil.example' },
    body: { label: 'Cross-origin concept' },
  })
  assert.equal(conceptCrossOrigin.status, 403)
  assert.equal(store.listState().concepts.length, 0)

  const invalid = await request(base, '/rule-memory/rules', {
    method: 'POST',
    body: { title: '', instruction: 'y', evidence: 'z' },
  })
  assert.equal(invalid.status, 400)
  assert.equal(store.listState().rules.length, 0)

  const malformed = await request(base, '/rule-memory/rules', {
    method: 'POST',
    body: '{"title":',
  })
  assert.equal(malformed.status, 400)
})

test('returns 404 for unknown rules and forbids deleting a non-archived rule', async (t) => {
  const { base } = await fixture(t)
  const created = await request(base, '/rule-memory/rules', {
    method: 'POST',
    body: { title: 'x', instruction: 'y', evidence: 'z' },
  })
  const id = created.body.rules[0].id

  const missing = await request(base, `${rulePath('rm-missing')}/status`, {
    method: 'POST',
    body: { status: 'active' },
  })
  assert.equal(missing.status, 404)

  const notArchived = await request(base, rulePath(id), { method: 'DELETE' })
  assert.equal(notArchived.status, 409)
})
