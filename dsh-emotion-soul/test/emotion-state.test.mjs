import test from 'node:test'
import assert from 'node:assert/strict'
import { EmotionState, formatEmotionStatus, getToneModifier } from '../dist/domain/emotion/state.js'

const defaults = {
  initialEnergy: 80,
  baselineMood: 65,
  moodChangeRange: 10,
  energyCostPerMessage: 1,
  recoveryDelayMs: 300_000,
  recoveryIntervalMs: 60_000,
  energyRecoveryPerInterval: 2,
  moodRecoveryRatio: 0.15,
}

test('starts at configured energy and baseline mood', () => {
  const state = new EmotionState(defaults, () => 0.5, 1000)
  assert.deepEqual(state.snapshot(), { energy: 80, mood: 65 })
})

test('each interaction updates the shared state with bounded mood and energy', () => {
  const state = new EmotionState({ ...defaults, initialEnergy: 1, baselineMood: 99 }, () => 1, 1000)
  state.interact(2000)
  assert.deepEqual(state.snapshot(), { energy: 0, mood: 100 })
})

test('rest does not recover before the configured delay', () => {
  const state = new EmotionState(defaults, () => 0, 1000)
  state.interact(1000)
  state.recover(300_999)
  assert.deepEqual(state.snapshot(), { energy: 79, mood: 60 })
})

test('rest recovers energy and moves mood toward baseline per interval', () => {
  const state = new EmotionState(defaults, () => 0, 1000)
  state.interact(1000)
  state.recover(361_000)
  assert.equal(state.snapshot().energy, 81)
  assert.equal(state.snapshot().mood, 60.75)
})

test('recovery is capped and repeated calls do not double-count elapsed time', () => {
  const state = new EmotionState({ ...defaults, initialEnergy: 100 }, () => 0.5, 1000)
  state.interact(1000)
  state.recover(361_000)
  state.recover(361_000)
  assert.equal(state.snapshot().energy, 100)
  assert.equal(state.snapshot().mood, 65)
})

test('configured mood and energy values are clamped to their valid range', () => {
  const state = new EmotionState({ ...defaults, initialEnergy: 140, baselineMood: -20 }, () => 0.5, 1000)
  assert.deepEqual(state.snapshot(), { energy: 100, mood: 0 })
  state.configure({ ...defaults, baselineMood: 140 })
  state.interact(2000)
  state.recover(362_000)
  assert.ok(state.snapshot().mood <= 100)
})

test('tone selection follows configured thresholds', () => {
  const thresholds = { tiredEnergyThreshold: 30, highMoodThreshold: 80, lowMoodThreshold: 40 }
  assert.match(getToneModifier({ energy: 29, mood: 90 }, thresholds), /疲惫/)
  assert.match(getToneModifier({ energy: 80, mood: 81 }, thresholds), /轻快/)
  assert.match(getToneModifier({ energy: 80, mood: 39 }, thresholds), /低落/)
  assert.equal(getToneModifier({ energy: 80, mood: 60 }, thresholds), '')
})

test('status output names global scope and explains the active tone', () => {
  const thresholds = { tiredEnergyThreshold: 30, highMoodThreshold: 80, lowMoodThreshold: 40 }
  assert.match(formatEmotionStatus({ energy: 24, mood: 65 }, thresholds), /全局共享/)
  assert.match(formatEmotionStatus({ energy: 24, mood: 65 }, thresholds), /疲惫/)
  assert.match(formatEmotionStatus({ energy: 80, mood: 65 }, thresholds), /语气平稳/)
})
