import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('page token capture runs inside cluster-worker instead of a separate component row', () => {
  const bundle = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.doesNotMatch(bundle, /id:\s*cluster-page-token/)
  const worker = readFileSync(new URL('../src/runtime/worker/index.js', import.meta.url), 'utf8')
  assert.match(worker, /capturePageToken\(ctx\)/)
})
