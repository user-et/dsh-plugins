import test from 'node:test'
import assert from 'node:assert/strict'
import { matchesRule, normalizeKey, normalizePath, rankRules, ruleScore } from '../src/domain/rules/model.js'

const NOW = Date.parse('2026-02-01T00:00:00.000Z')

function rule(overrides = {}) {
  return {
    id: 'rm-1',
    title: 'Rule',
    instruction: 'Instruction',
    status: 'active',
    mode: 'advisory',
    severity: 'normal',
    keywords: [],
    paths: [],
    evidence: [],
    checkCommand: '',
    encoded: null,
    occurrences: 1,
    firstSeenAt: new Date(NOW).toISOString(),
    lastSeenAt: new Date(NOW).toISOString(),
    hits: 0,
    lastHitAt: null,
    feedback: { applicable: 0, notApplicable: 0 },
    source: 'manual',
    dedupeKey: 'manual:instruction',
    createdAt: new Date(NOW).toISOString(),
    updatedAt: new Date(NOW).toISOString(),
    ...overrides,
  }
}

test('normalizes keywords and paths for portable substring matching', () => {
  assert.equal(normalizeKey('  DSH,  Rule!!  '), 'dsh rule')
  assert.equal(normalizePath('C:\\Repo\\Dsh\\index.js'), 'c:/repo/dsh/index.js')
})

test('a rule with no scope is always eligible', () => {
  assert.equal(matchesRule(rule(), { query: '', paths: [] }), true)
})

test('keyword matching is case-insensitive and path matching normalizes separators', () => {
  const scoped = rule({ keywords: ['Migration'], paths: ['Dsh_Cluster'] })

  assert.equal(matchesRule(scoped, { query: 'run migration checks', paths: [] }), true)
  assert.equal(matchesRule(scoped, { query: '', paths: ['/repo/dsh_cluster/index.js'] }), true)
  assert.equal(matchesRule(scoped, { query: 'unrelated task', paths: ['/repo/other/file.js'] }), false)
})

test('scoped rules require a keyword or path hit when both are declared', () => {
  const scoped = rule({ keywords: ['migration'], paths: ['docs/'] })

  assert.equal(matchesRule(scoped, { query: 'migration', paths: ['src/index.js'] }), true)
  assert.equal(matchesRule(scoped, { query: 'something else', paths: ['docs/guide.md'] }), true)
  assert.equal(matchesRule(scoped, { query: 'something else', paths: ['src/index.js'] }), false)
})

test('ranking puts high severity, repeated occurrence, and positive feedback first', () => {
  const normal = rule({ id: 'rm-normal', keywords: ['alpha'] })
  const high = rule({ id: 'rm-high', keywords: ['alpha'], severity: 'high' })
  const repeated = rule({ id: 'rm-repeat', keywords: ['alpha'], occurrences: 8 })
  const useful = rule({ id: 'rm-useful', keywords: ['alpha'], feedback: { applicable: 2, notApplicable: 0 } })
  const noisy = rule({ id: 'rm-noisy', keywords: ['alpha'], feedback: { applicable: 0, notApplicable: 2 } })

  const ranked = rankRules([normal, high, repeated, useful, noisy], {
    query: 'alpha task',
    paths: [],
    limit: 8,
    now: NOW,
  })
  const ids = ranked.map(entry => entry.rule.id)

  assert.ok(ids.indexOf('rm-high') < ids.indexOf('rm-normal'))
  assert.ok(ids.indexOf('rm-repeat') < ids.indexOf('rm-normal'))
  assert.ok(ids.indexOf('rm-useful') < ids.indexOf('rm-noisy'))
  assert.ok(ids.indexOf('rm-noisy') > ids.indexOf('rm-normal'))
})

test('ranking honors the limit and ignores non-matching scoped rules', () => {
  const general = rule({ id: 'rm-general' })
  const matching = rule({ id: 'rm-match', keywords: ['alpha'] })
  const other = rule({ id: 'rm-other', keywords: ['beta'] })

  const ranked = rankRules([general, matching, other], {
    query: 'alpha',
    paths: [],
    limit: 1,
    now: NOW,
  })

  assert.equal(ranked.length, 1)
  assert.ok(['rm-general', 'rm-match'].includes(ranked[0].rule.id))
})

test('a long-dormant normal rule loses one point, while a high-severity rule does not', () => {
  const staleAt = new Date(NOW - 60 * 24 * 60 * 60 * 1000).toISOString()
  const fresh = rule({ id: 'fresh', lastHitAt: new Date(NOW).toISOString() })
  const stale = rule({ id: 'stale', lastHitAt: staleAt })
  const staleHigh = rule({ id: 'stale-high', lastHitAt: staleAt, severity: 'high' })

  assert.equal(ruleScore(fresh, NOW) - ruleScore(stale, NOW), 1)
  assert.ok(ruleScore(staleHigh, NOW) > ruleScore(stale, NOW))
})
