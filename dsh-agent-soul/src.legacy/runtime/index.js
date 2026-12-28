import { basename, join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { apply as applyEmotion } from './state/host.js'
import { apply as applyRules } from './mind/rules.js'
import { findWorkspaceAgentScope, findWorkspaceForPath, projectAgentsDocument, projectGovernanceEvidence, projectSkillList, registerAgentsDocumentRoute, registerModulesRoute, registerStatusRoute, registerWorkspaceSkillsRoute, resolveGlobalAgentsRoot } from './common/api.js'
import { openAgentSoulDomain, createDomainPersistence } from './mind/profile.js'
import { ConstraintMemory } from './mind/constraint-memory.js'
import { RuleMemoryStore } from './mind/rule-store.js'
import { createCachedAsyncReader } from './common/status-cache.js'
import { MODULE_IDS, createModuleConfig, createModuleAccessors, projectModules, resolveModuleId } from './common/modules.js'
import { createMemoryStore } from './memory/store.js'
import { registerMemoryRoute } from './memory/routes.js'

export const name = 'dsh-agent-soul'
export const inject = ['tools', 'systemPrompt', 'storageDomain']

export const Config = z.object({
  modules: z.object({
    identity: z.boolean().default(true).volatile(),
    state: z.boolean().default(true).volatile(),
    capability: z.boolean().default(true).volatile(),
    mind: z.boolean().default(true).volatile(),
    memory: z.boolean().default(true).volatile(),
    body: z.boolean().default(true).volatile(),
  }),
  capture: z.object({
    corrections: z.boolean().default(true),
    toolFailures: z.boolean().default(false),
    includeSubagents: z.boolean().default(false),
  }),
  emotion: z.object({
    initialEnergy: z.number().default(80),
    baselineMood: z.number().default(65),
    moodChangeRange: z.number().default(10),
    energyCostPerMessage: z.number().default(1),
    recoveryDelayMs: z.number().default(300_000),
    recoveryIntervalMs: z.number().default(60_000),
    energyRecoveryPerInterval: z.number().default(2),
    moodRecoveryRatio: z.number().default(0.15),
    tiredEnergyThreshold: z.number().default(30),
    highMoodThreshold: z.number().default(80),
    lowMoodThreshold: z.number().default(40),
  }),
})

export async function apply(ctx, config) {
  const opened = await openAgentSoulDomain(ctx)
  const persistence = createDomainPersistence(opened.domain, opened.state)
  const canonicalConfig = createModuleConfig(config.modules)
  const memoryStore = createMemoryStore({
    read: async () => opened.state.memory,
    write: persistence.persistMemory,
  })
  await memoryStore.load()
  const memory = new ConstraintMemory(undefined, {
    initialState: opened.state.constraints,
    persist: persistence.persistConstraints,
  })
  const ruleStore = new RuleMemoryStore({
    initialData: opened.state.rules,
    persist: persistence.persistRules,
  })
  const fs = ctx.get?.('fs')
  const moduleConfig = createModuleAccessors(canonicalConfig)
  const setModule = (id, enabled) => {
    const canonical = resolveModuleId(id)
    if (!canonical) throw new Error(`unknown module ${id}`)
    moduleConfig[canonical].set(enabled)
    // Legacy keys are an adapter boundary only. Keep them synchronized for
    // existing DSH config objects without using them as internal state.
    const legacy = { capability: 'skills', mind: 'rules', body: 'live2d' }[canonical]
    if (legacy) config.modules[legacy] = enabled === true
    if (canonical === 'mind') config.modules.constraints = enabled === true
    statusCache.invalidate()
  }
  const readModules = () => projectModules(canonicalConfig)
  const emotionConfig = {
    ...config.emotion,
    enabled: { get: () => moduleConfig.state.get() || moduleConfig.identity.get() || moduleConfig.mind.get() },
    identityEnabled: () => moduleConfig.identity.get(),
    stateEnabled: () => moduleConfig.state.get(),
    constraintsEnabled: () => moduleConfig.mind.get(),
  }
  const disposeEmotion = applyEmotion(ctx, emotionConfig, { memory })
  applyRules(ctx, {
    capture: config.capture,
    enabled: moduleConfig.mind,
    store: ruleStore,
    resolveEvidenceScope: cwd => {
      const workspace = findWorkspaceForPath(cwd, workspaces())
      return workspace ? { scope: 'workspace', workspaceId: workspace.id } : { scope: 'global' }
    },
    constraintSources: () => [
      { scope: 'global', records: (() => { const state = memory.list('global'); return [...state.candidates, ...state.active] })() },
      ...workspaces().map(workspace => {
        const state = memory.list('workspace', workspace.id)
        return { scope: 'workspace', workspaceId: workspace.id, records: [...state.candidates, ...state.active] }
      }),
    ],
    fs,
    globalRoot: resolveGlobalAgentsRoot(),
  })
  const skills = ctx.get?.('skills')
  const agents = ctx.get?.('agents')
  const workspaceRegistry = ctx.get?.('workspaceRegistry')
  const workspaces = () => {
    try {
      const listed = workspaceRegistry?.list?.()
      return Array.isArray(listed)
        ? listed.filter(item => typeof item?.id === 'string' && typeof item?.path === 'string').map(item => ({
            id: item.id,
            path: item.path,
            title: basename(item.path) || item.id,
          }))
        : []
    } catch { return [] }
  }
  const skillSummaries = async (options, diagnostics) => {
    if (moduleConfig.capability.get() !== true || typeof skills?.list !== 'function') return []
    try {
      return projectSkillList(await skills.list(options)).slice(0, 200)
    } catch (error) {
      diagnostics?.push({ capability: 'capability', operation: 'skills.list', message: error instanceof Error ? error.message : String(error) })
      return []
    }
  }
  const readAgentsDocument = async ({ scope, workspaceId, title, path }, diagnostics) => {
    if (!fs || typeof fs.resolve !== 'function' || typeof fs.stat !== 'function' || typeof fs.readText !== 'function') {
      diagnostics?.push({ capability: 'mind', operation: 'agents.read', message: 'filesystem provider unavailable' })
      return null
    }
    try {
      const processPath = typeof fs.processPathFromHostPath === 'function' ? fs.processPathFromHostPath(path) : path
      const target = await fs.resolve(processPath)
      const info = await fs.stat(target)
      if (info?.type !== 'file') return projectAgentsDocument({ scope, workspaceId, title, path, content: '' })
      const content = await fs.readText(target)
      return { ...projectAgentsDocument({ scope, workspaceId, title, path, content }), version: info.version }
    } catch (error) {
      diagnostics?.push({ capability: 'mind', operation: 'agents.read', message: error instanceof Error ? error.message : String(error) })
      return null
    }
  }
  const governanceSnapshot = async (registered, ruleState, diagnostics) => {
    const globalRoot = resolveGlobalAgentsRoot()
    const globalPath = globalRoot ? join(globalRoot, 'AGENTS.md') : null
    const global = globalPath ? await readAgentsDocument({ scope: 'global', title: '全局 AGENTS.md', path: globalPath }, diagnostics) : null
    const workspacesWithAgents = []
    const workspaceConstraints = []
    const constraintRecords = []
    const globalConstraints = disposeEmotion.memory.list('global')
    constraintRecords.push(...(globalConstraints.candidates || []), ...(globalConstraints.active || []), ...(globalConstraints.archived || []))
    for (const workspace of registered) {
      const agents = await readAgentsDocument({ scope: 'workspace', workspaceId: workspace.id, title: `${workspace.title} / AGENTS.md`, path: join(workspace.path, 'AGENTS.md') }, diagnostics)
      const records = disposeEmotion.memory.list('workspace', workspace.id)
      constraintRecords.push(...(records.candidates || []), ...(records.active || []), ...(records.archived || []))
      workspaceConstraints.push({ ...workspace, constraints: records })
      workspacesWithAgents.push({ ...workspace, agents })
    }
    const evidence = projectGovernanceEvidence({ rules: ruleState.rules, constraints: constraintRecords, evidenceGroups: ruleState.evidence })
    return {
      sessions: evidence,
      agents: { global, workspaces: workspacesWithAgents },
      constraints: { global: globalConstraints, workspaces: workspaceConstraints },
      concepts: ruleState.concepts.slice(0, 100),
      relations: ruleState.relations.slice(0, 100),
    }
  }
  const liveAgents = () => {
    try {
      const listed = agents?.list?.()
      return Array.isArray(listed) ? listed : []
    } catch { return [] }
  }
  const buildStatus = async () => {
    const diagnostics = []
    const registered = workspaces()
    const availableAgents = liveAgents()
    const modules = Object.fromEntries(MODULE_IDS.map(id => [id, moduleConfig[id].get()]))
    const state = disposeEmotion.state.snapshot()
    const ruleState = ruleStore.listState()
     const globalSkills = await skillSummaries(undefined, diagnostics)
    const workspaceSkills = modules.capability
      ? await Promise.all(registered.map(async workspace => ({
          id: workspace.id,
          title: workspace.title,
           skills: await skillSummaries({
             cwd: workspace.path,
             scope: findWorkspaceAgentScope(workspace.path, availableAgents),
           }, diagnostics),
        })))
      : []
    return {
      modules,
      persistent: {
        rules: ruleState.persistent,
        constraints: disposeEmotion.memory.persistent,
        memory: memoryStore.list(),
      },
      emotion: modules.state ? {
        energy: Math.round(state.energy),
        mood: Math.round(state.mood),
        tone: disposeEmotion.tone(),
      } : null,
      rules: {
        candidate: ruleState.stats.candidates,
        active: ruleState.stats.active,
        paused: ruleState.stats.paused,
        archived: ruleState.stats.archived,
      },
      constraints: {
        workspaces: registered.map(({ id, title }) => ({ id, title })),
      },
      governance: await governanceSnapshot(registered, ruleState, diagnostics),
      skills: {
        available: typeof skills?.list === 'function',
        global: modules.capability ? globalSkills : [],
        workspaces: workspaceSkills,
      },
      memory: { available: moduleConfig.memory.get(), records: moduleConfig.memory.get() ? memoryStore.list() : [] },
      diagnostics,
    }
  }
  const statusCache = createCachedAsyncReader(buildStatus, { ttlMs: 250 })

  ctx.inject(['webServer', 'connection'], webCtx => {
    webCtx.effect(() => {
       const statusRoute = registerStatusRoute(webCtx.webServer, webCtx.connection, () => statusCache.read())
      const modulesRoute = registerModulesRoute(webCtx.webServer, webCtx.connection, readModules, setModule)
      return () => {
        statusRoute?.()
        modulesRoute?.()
      }
    }, 'dsh-agent-soul: status and module routes')
  })

  ctx.inject(['webServer', 'connection'], webCtx => {
    webCtx.effect(() => {
      const memoryRoute = registerMemoryRoute(webCtx.webServer, webCtx.connection, memoryStore)
      return () => memoryRoute?.()
    }, 'dsh-agent-soul: memory route')
  })

  ctx.inject(['webServer', 'connection', 'fs', 'workspaceRegistry'], webCtx => {
    webCtx.effect(() => {
      const globalRoot = resolveGlobalAgentsRoot()
      const agentsRoute = registerAgentsDocumentRoute(webCtx.webServer, webCtx.connection, webCtx.fs, globalRoot, id => {
        const workspace = workspaces().find(item => item.id === id)
        return workspace ? { id: workspace.id, title: workspace.title, path: workspace.path } : undefined
      })
      const skillRoute = registerWorkspaceSkillsRoute(webCtx.webServer, webCtx.connection, webCtx.fs, id => {
        const workspace = workspaces().find(item => item.id === id)
        return workspace ? { id: workspace.id, path: workspace.path } : undefined
      })
      return () => {
        agentsRoute?.()
        skillRoute?.()
      }
    }, 'dsh-agent-soul: governance and workspace Skill routes')
  })

  return async () => {
    await persistence.close()
    await memoryStore.close()
    await disposeEmotion?.()
    await opened.domain.close()
  }
}
