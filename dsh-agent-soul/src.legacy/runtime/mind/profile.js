import { createHash } from 'node:crypto'
import { readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { defineDomain } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
import { ConstraintMemory } from './constraint-memory.js'
import { RuleMemoryStore, STATE_VERSION } from './rule-store.js'

const ruleState = z.object({
  version: z.number().int(),
  rules: z.array(z.unknown()),
  concepts: z.array(z.unknown()),
  relations: z.array(z.unknown()),
  evidence: z.array(z.unknown()).default([]),
})
const constraintState = z.object({
  version: z.number().int(),
  scope: z.enum(['global', 'workspace']),
  workspaceId: z.string().nullable(),
  constraints: z.array(z.unknown()),
})
const persistedState = z.object({
  rules: z.union([z.null(), ruleState]),
  constraints: z.record(z.string(), constraintState),
  memory: z.array(z.unknown()).default([]),
})

const LEGACY_EVIDENCE_TEXT = '[Legacy evidence text unavailable]'

export function migrateLegacyCandidateEvidence(value) {
  const rules = Array.isArray(value?.rules) ? value.rules : []
  const evidence = structuredClone(Array.isArray(value?.evidence) ? value.evidence : [])
  const groups = new Map(evidence.map(group => [`${group.kind}\0${group.scope}\0${group.workspaceId || ''}\0${group.text}`, group]))
  const retained = []
  const safeTimestamp = candidate => typeof candidate === 'string' && Number.isFinite(Date.parse(candidate))
    ? new Date(candidate).toISOString()
    : undefined
  const add = (kind, text, at, source, occurrences = 1, textMissing = false) => {
    const scope = 'global'
    const key = `${kind}\0${scope}\0\0${text}`
    let group = groups.get(key)
    at = safeTimestamp(at) || safeTimestamp(group?.firstSeenAt) || '1970-01-01T00:00:00.000Z'
    if (!group) {
      const id = `legacy-evidence-${createHash('sha256').update(key).digest('hex').slice(0, 32)}`
      group = { id, kind, scope, text, ...(textMissing ? { textMissing: true } : {}), occurrences: 0, sources: [], firstSeenAt: at, lastSeenAt: at }
      groups.set(key, group)
      evidence.push(group)
    }
    group.occurrences += occurrences
    group.sources.push({ at, ...source })
    if (at < group.firstSeenAt) group.firstSeenAt = at
    if (at > group.lastSeenAt) group.lastSeenAt = at
  }

  for (const rule of rules) {
    if (rule?.status !== 'candidate' || !['auto-correction', 'auto-tool-failure'].includes(rule.source)) {
      retained.push(rule)
      continue
    }
    const kind = rule.source === 'auto-tool-failure' ? 'tool-failure' : 'user-correction'
    const legacy = Array.isArray(rule.evidence) ? rule.evidence : []
    let recovered = 0
    for (const item of legacy) {
      if (typeof item?.text !== 'string' || item.text.trim().length === 0) continue
      const at = safeTimestamp(item.at) || safeTimestamp(rule.firstSeenAt) || safeTimestamp(rule.lastSeenAt)
      const source = Object.fromEntries(['sessionId', 'cwd', 'tool'].filter(field => typeof item[field] === 'string').map(field => [field, item[field]]))
      add(kind, item.text, at, source)
      recovered += 1
    }
    const target = Math.max(Number.isSafeInteger(rule.occurrences) ? rule.occurrences : 1, recovered)
    const missing = target - recovered
    if (missing > 0) add(kind, LEGACY_EVIDENCE_TEXT, safeTimestamp(rule.lastSeenAt) || safeTimestamp(rule.firstSeenAt), { missing: true }, missing, true)
  }
  return { ...structuredClone(value), rules: retained, evidence }
}

export async function openAgentSoulDomain(ctx) {
  const profileDir = ctx.get?.('profileContext')?.dir
  const storage = ctx.get?.('storageDomain')
  if (typeof profileDir !== 'string' || profileDir.length === 0 || storage === undefined) {
    throw new Error('Agent Soul profile persistence requires profileContext and storageDomain')
  }
  const canonicalProfileDir = realpathSync(profileDir)
  const name = `agent_soul_${createHash('sha256').update(canonicalProfileDir).digest('hex')}`
  const spec = defineDomain({
    name,
    version: 1,
    tables: {},
     global: { schema: persistedState, initial: { rules: null, constraints: {}, memory: [] } },
  })
  const domain = await storage.open(spec)
  try {
    let state = domain.global.get()
    let imported = false
    if (state.rules === null && Object.keys(state.constraints).length > 0) {
      throw new Error('Agent Soul storage domain has constraints but no rule state')
    }
    if (state.rules === null) {
      const rules = new RuleMemoryStore({
        storageDir: join(profileDir, 'agent-soul'),
        legacyStorageDir: join(profileDir, 'rule-memory'),
      })
      if (!rules.writable) throw new Error(`legacy Agent Soul rules are invalid: ${rules.error}`)
      const constraints = new ConstraintMemory(join(profileDir, 'agent-soul', 'constraints'), {
        legacyRootDir: join(profileDir, 'emotion-soul', 'constraints'),
      })
      const constraintStates = {}
      for (const scope of ['global']) {
        const list = constraints.list(scope)
        if (list.error) throw new Error(`legacy Agent Soul constraints are invalid: ${list.error}`)
        const records = [...list.candidates, ...list.active, ...list.archived]
        if (records.length > 0) constraintStates.global = { version: 1, scope, workspaceId: null, constraints: records }
      }
      const workspacesDir = join(profileDir, 'agent-soul', 'constraints', 'workspaces')
      let workspaceFiles = []
      try { workspaceFiles = readdirSync(workspacesDir) } catch (error) {
        if (error?.code !== 'ENOENT') throw error
      }
      for (const filename of workspaceFiles) {
        const match = filename.match(/^([A-Za-z0-9_-]{1,128})\.json$/)
        if (!match) continue
        const list = constraints.list('workspace', match[1])
        if (list.error) throw new Error(`legacy Agent Soul constraints are invalid for workspace ${match[1]}`)
        const records = [...list.candidates, ...list.active, ...list.archived]
        if (records.length > 0) constraintStates[`workspace:${match[1]}`] = {
          version: 1, scope: 'workspace', workspaceId: match[1], constraints: records,
        }
      }
      state = {
        rules: { version: STATE_VERSION, ...migrateLegacyCandidateEvidence(structuredClone(rules.data)) },
        constraints: constraintStates,
        memory: [],
      }
      imported = true
      await domain.global.set(state)
    }
    const rules = new RuleMemoryStore({ initialData: state.rules })
    if (!rules.writable) throw new Error(`Agent Soul domain rules are invalid: ${rules.error}`)
    const constraints = new ConstraintMemory(undefined, { initialState: state.constraints })
    for (const key of Object.keys(state.constraints)) {
      const match = key === 'global' ? null : key.match(/^workspace:([A-Za-z0-9_-]{1,128})$/)
      if (key !== 'global' && !match) throw new Error(`Agent Soul domain has invalid constraint key ${key}`)
      const list = key === 'global' ? constraints.list('global') : constraints.list('workspace', match[1])
      if (list.error) throw new Error(`Agent Soul domain constraints are invalid for ${key}`)
    }
    return { domain, state: structuredClone(state), imported }
  } catch (error) {
    await domain.close()
    throw error
  }
}

export function createDomainPersistence(domain, initialState) {
  let state = structuredClone(initialState)
  let tail = Promise.resolve()
  const persist = (key, next) => {
    const pending = tail.then(async () => {
      const candidate = { ...state, [key]: structuredClone(next) }
      await domain.global.set(candidate)
      state = candidate
    })
    tail = pending.then(() => {}, () => {})
    return pending
  }
  return {
    persistRules: next => persist('rules', next),
    persistConstraints: next => persist('constraints', next),
    persistMemory: next => persist('memory', next),
    close: async () => { await tail },
  }
}
