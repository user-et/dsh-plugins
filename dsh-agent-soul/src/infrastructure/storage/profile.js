import { createHash } from 'node:crypto'
import { readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { defineDomain } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
import { ConstraintMemory } from '../constraints/memory.js'
import { RuleMemoryStore, STATE_VERSION } from '../rules/store.js'

const ruleState = z.object({
  version: z.number().int(),
  rules: z.array(z.unknown()),
  concepts: z.array(z.unknown()),
  relations: z.array(z.unknown()),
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
})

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
    global: { schema: persistedState, initial: { rules: null, constraints: {} } },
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
        rules: { version: STATE_VERSION, ...structuredClone(rules.data) },
        constraints: constraintStates,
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
    close: async () => { await tail },
  }
}
