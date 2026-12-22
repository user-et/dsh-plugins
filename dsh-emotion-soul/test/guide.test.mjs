import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext, Script } from 'node:vm'

const guide = readFileSync(new URL('../docs/guide.html', import.meta.url), 'utf8')
const architecture = readFileSync(new URL('../docs/architecture.html', import.meta.url), 'utf8')

test('guide is a self-contained offline HTML document with executable simulator code', () => {
  assert.match(guide, /<html lang="zh-CN">/)
  assert.doesNotMatch(guide, /<script[^>]+src=|<link[^>]+href="https?:/i)
  const script = guide.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  assert.ok(script)
  assert.doesNotThrow(() => new Script(script))
})

test('guide explains global status boundaries and lists each configurable behavior', () => {
  assert.match(guide, /所有工作区的对话都会影响同一组进程内数值/)
  assert.match(guide, /不会读取或保存工作区事务上下文/)
  assert.match(guide, /经人工启用的长期约束/)
  for (const key of [
    'initialEnergy', 'baselineMood', 'moodChangeRange', 'energyCostPerMessage',
    'recoveryDelayMs', 'recoveryIntervalMs', 'energyRecoveryPerInterval',
    'moodRecoveryRatio', 'tiredEnergyThreshold', 'highMoodThreshold', 'lowMoodThreshold',
  ]) assert.match(guide, new RegExp(key))
})

test('guide simulator updates on message, rest, and reset actions', () => {
  const ids = [
    'energy-value', 'mood-value', 'energy-bar', 'mood-bar', 'tone-line',
    'start-energy', 'start-energy-value', 'start-mood', 'start-mood-value',
    'energy-cost', 'energy-cost-value', 'mood-range', 'mood-range-value',
    'message-button', 'rest-button', 'reset-button',
  ]
  const elements = new Map(ids.map((id) => [id, {
    value: '', textContent: '', style: {}, listeners: {},
    addEventListener(type, callback) { this.listeners[type] = callback },
    click() { this.listeners.click() },
  }]))
  const script = guide.match(/<script>([\s\S]*?)<\/script>/)[1]
  const deterministicMath = Object.create(Math)
  deterministicMath.random = () => 1
  runInNewContext(script, { document: { getElementById: (id) => elements.get(id) }, Math: deterministicMath })

  elements.get('message-button').click()
  assert.equal(elements.get('energy-value').textContent, 79)
  assert.equal(elements.get('mood-value').textContent, 70)
  elements.get('rest-button').click()
  assert.equal(elements.get('energy-value').textContent, 81)
  assert.equal(elements.get('mood-value').textContent, 69)
  elements.get('reset-button').click()
  assert.equal(elements.get('energy-value').textContent, 80)
  assert.equal(elements.get('mood-value').textContent, 65)
})

test('architecture guide is self-contained and explains the implemented boundaries', () => {
  assert.match(architecture, /<html lang="zh-CN">/)
  assert.doesNotMatch(architecture, /<script[^>]+src=|<link[^>]+href="https?:/i)
  assert.match(architecture, /src\/emotion-soul\.ts/)
  assert.match(architecture, /src\/constraint-memory\.ts/)
  assert.match(architecture, /candidate/)
  assert.match(architecture, /interpolate: false/)
  assert.match(architecture, /GET \/emotion-soul\/constraints/)
  const script = architecture.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  assert.ok(script)
  assert.doesNotThrow(() => new Script(script))
})
