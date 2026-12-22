import test from 'node:test'
import assert from 'node:assert/strict'
import { inject } from '../worker.js'

test('worker declares the DSH host services it reads directly', () => {
  for (const service of [
    'agents',
    'webServer',
    'sessionQuery',
    'workspaceRegistry',
    'agentPresets',
    'agentDefaultModel',
    'sessionPersistence',
    'tools',
  ]) {
    assert.ok(inject.includes(service), `worker must inject ${service} so DSH 0.3 exposes it`)
  }
})
