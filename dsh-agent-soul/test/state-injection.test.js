import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../src/runtime/state/index.js'

test('state capability does not read an uninjected systemPrompt service', () => {
  const injections = []
  const ctx = {
    inject(dependencies, callback) { injections.push({ dependencies, callback }) },
  }
  assert.doesNotThrow(() => apply(ctx, {}))
  assert.deepEqual(injections, [{ dependencies: ['systemPrompt'], callback: injections[0].callback }])
})
