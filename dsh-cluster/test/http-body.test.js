import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { readJsonBody } from '../src/runtime/scheduler/http.js'

test('scheduler JSON body accepts gzip-encoded worker frames', async () => {
  const req = Readable.from([gzipSync(Buffer.from('{"frame":"compressed"}'))])
  req.headers = { 'content-encoding': 'gzip' }
  assert.deepEqual(await readJsonBody(req), { frame: 'compressed' })
})

test('scheduler JSON body rejects invalid gzip payloads', async () => {
  const req = Readable.from([Buffer.from('not-gzip')])
  req.headers = { 'content-encoding': 'gzip' }
  await assert.rejects(() => readJsonBody(req), error => error?.status === 400 && error?.code === 'invalid-encoding')
})

test('scheduler JSON body supports the large page-tunnel limit', async () => {
  const data = 'x'.repeat(3 * 1024 * 1024)
  const req = Readable.from([gzipSync(Buffer.from(JSON.stringify({ data })))])
  req.headers = { 'content-encoding': 'gzip' }
  const parsed = await readJsonBody(req, 32 * 1024 * 1024)
  assert.equal(parsed.data.length, data.length)
})
