import test from 'node:test'
import assert from 'node:assert/strict'
import { collectWorkerInventory } from '../src/runtime/worker/worker-inventory.js'

function context() {
  return {
    get(name) {
      if (name === 'workspaceRegistry') {
        return {
          list() {
            return [
              { id: 'w1', title: 'Project', path: '/srv/project', sessionIds: ['s1', 's-not-loaded', 's3'] },
            ]
          },
        }
      }
      if (name === 'sessionQuery') {
        return {
          async listSessions() {
            return [
              { header: { id: 's1', cwd: '/srv/project', createdAt: 1_000 }, live: true, persisted: true },
              { header: { id: 's2', cwd: '/srv/other', createdAt: 2_000 }, live: false, persisted: true, formatStatus: 'current' },
              { header: { id: 's3', cwd: '/srv/project', createdAt: 3_000, origin: 'subagent', parentSession: 's1' }, live: true, persisted: true },
            ]
          },
          async readTitleSnapshots(ids) {
            return ids.map(id => id === 's1'
              ? { sessionId: id, status: 'fulfilled', value: { session: { id }, title: { title: 'Project work', updatedAt: 3_000 } } }
              : { sessionId: id, status: 'fulfilled', value: { session: { id } } })
          },
          async readSurface(id) {
            if (id !== 's1') return { events: [] }
            return {
              events: [
                { type: 'system/message', seq: 1, time: 1_100, data: { message: { content: [{ type: 'text', text: 'hidden prompt' }] } } },
                { type: 'user/message', seq: 2, time: 1_200, data: { content: [{ type: 'text', text: 'fix the bug' }] } },
                { type: 'assistant/message', seq: 3, time: 1_300, data: { message: { content: [{ type: 'text', text: 'done' }] } } },
                { type: 'tool/result', seq: 4, time: 1_400, data: { message: { content: [{ type: 'text', text: 'tool output' }] } } },
              ],
            }
          },
        }
      }
      return undefined
    },
  }
}

test('collects all workspaces and session history, including ungrouped sessions', async () => {
  const inventory = await collectWorkerInventory(context())
  assert.equal(inventory.workspaces.length, 1)
  assert.deepEqual(inventory.workspaces[0].session_ids, ['s1', 's-not-loaded'])
  assert.equal(inventory.sessions.length, 2)
  const s1 = inventory.sessions.find(session => session.session_id === 's1')
  assert.equal(s1.title, 'Project work')
  assert.equal(s1.workspace_id, 'w1')
  assert.equal(s1.live, true)
  assert.deepEqual(s1.history.map(message => message.role), ['user', 'assistant', 'tool'])
  assert.equal(s1.history[0].text, 'fix the bug')
  const s2 = inventory.sessions.find(session => session.session_id === 's2')
  assert.equal(s2.workspace_id, null)
  assert.deepEqual(s2.history, [])
})

test('keeps DSH subagent sessions out of the top-level session inventory', async () => {
  const inventory = await collectWorkerInventory(context())
  assert.equal(inventory.sessions.some(session => session.session_id === 's3'), false)
  assert.equal(inventory.sessions.length, 2)
  assert.equal(inventory.session_total, 2)
  assert.equal(inventory.subagent_total, 1)
})

test('inventory collection survives missing DSH workspace services or failed history reads', async () => {
  const inventory = await collectWorkerInventory({ get: () => undefined })
  assert.deepEqual(inventory.workspaces, [])
  assert.deepEqual(inventory.sessions, [])
  assert.equal(inventory.truncated, false)
})

test('inventory marks workspaces/sessions outside the worker allowedRoots', async () => {
  const inventory = await collectWorkerInventory(context(), { allowedRoots: ['/srv/project'] })
  assert.equal(inventory.workspaces[0].allowed, true)
  const s1 = inventory.sessions.find(session => session.session_id === 's1')
  const s2 = inventory.sessions.find(session => session.session_id === 's2')
  assert.equal(s1.allowed, true)
  assert.equal(s2.allowed, false)
})
