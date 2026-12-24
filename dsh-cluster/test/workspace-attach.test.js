import test from 'node:test'
import assert from 'node:assert/strict'
import { attachSessionToWorkspace } from '../src/runtime/worker/workspace-attach.js'

test('attaches a cluster session to the DSH workspace registered at its cwd', async () => {
  const attached = []
  const ctx = {
    get(name) {
      assert.equal(name, 'workspaceRegistry')
      return {
        async resolveByPath(path) {
          return path === 'E:\\code' ? { attachSession: async id => { attached.push(id) } } : undefined
        },
      }
    },
  }
  assert.equal(await attachSessionToWorkspace(ctx, 'cluster-s1', 'E:\\code'), true)
  assert.deepEqual(attached, ['cluster-s1'])
})

test('creates a DSH workspace at the cwd when none exists, then attaches the session', async () => {
  const created = []
  const attached = []
  const ctx = {
    get() {
      return {
        async resolveByPath() { return undefined },
        async create(path) {
          created.push(path)
          return { async attachSession(id) { attached.push(id) } }
        },
      }
    },
  }
  assert.equal(await attachSessionToWorkspace(ctx, 'cluster-s2', 'E:\\code\\project'), true)
  assert.deepEqual(created, ['E:\\code\\project'])
  assert.deepEqual(attached, ['cluster-s2'])
})

test('workspace attachment failure does not fail the cluster task', async () => {
  const warnings = []
  const ctx = {
    get() {
      return {
        async resolveByPath() {
          return { async attachSession() { throw new Error('workspace busy') } }
        },
      }
    },
  }
  assert.equal(await attachSessionToWorkspace(ctx, 'cluster-s3', '/workspace', {
    warn: (...args) => { warnings.push(args) },
  }), false)
  assert.equal(warnings.length, 1)
})
