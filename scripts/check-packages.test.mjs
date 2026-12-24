import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listPluginDirs } from './check-packages.mjs'

test('package checks include active plugins and exclude dependencies and frozen plugins', t => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-check-packages-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const name of ['dsh-cluster', 'dsh-emotion-soul', 'dsh-rule-memory', 'node_modules', 'scripts', 'templates']) {
    mkdirSync(join(root, name))
  }

  assert.deepEqual(listPluginDirs(root), ['dsh-cluster'])
})
