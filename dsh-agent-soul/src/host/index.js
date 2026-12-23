import { basename } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { apply as applyEmotion } from './emotion/soul.js'
import { apply as applyRules } from './rules/index.js'
import { findWorkspaceAgentScope, projectSkillList, registerModulesRoute, registerStatusRoute, registerWorkspaceSkillsRoute } from './api.js'
import { openAgentSoulDomain, createDomainPersistence } from '../infrastructure/storage/profile.js'
import { ConstraintMemory } from '../infrastructure/constraints/memory.js'
import { RuleMemoryStore } from '../infrastructure/rules/store.js'

const MODULE_IDS = ['identity', 'state', 'constraints', 'rules', 'skills']

export const name = 'dsh-agent-soul'
export const inject = ['tools', 'systemPrompt', 'storageDomain']

export const Config = z.object({
  modules: z.object({
    identity: z.boolean().default(true).volatile(),
    state: z.boolean().default(true).volatile(),
    constraints: z.boolean().default(true).volatile(),
    rules: z.boolean().default(true).volatile(),
    skills: z.boolean().default(true).volatile(),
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
  const memory = new ConstraintMemory(undefined, {
    initialState: opened.state.constraints,
    persist: persistence.persistConstraints,
  })
  const ruleStore = new RuleMemoryStore({
    initialData: opened.state.rules,
    persist: persistence.persistRules,
  })
  const moduleConfig = config.modules
  const readModules = () => Object.fromEntries(MODULE_IDS.map(id => [id, moduleConfig[id].get()]))
  const setModule = (id, enabled) => moduleConfig[id].set(enabled)
  const emotionConfig = {
    ...config.emotion,
    enabled: { get: () => moduleConfig.state.get() || moduleConfig.identity.get() || moduleConfig.constraints.get() },
    identityEnabled: () => moduleConfig.identity.get(),
    stateEnabled: () => moduleConfig.state.get(),
    constraintsEnabled: () => moduleConfig.constraints.get(),
  }
  const disposeEmotion = applyEmotion(ctx, emotionConfig, { memory })
  applyRules(ctx, {
    capture: config.capture,
    enabled: moduleConfig.rules,
    store: ruleStore,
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
  const skillSummaries = async options => {
    if (moduleConfig.skills.get() !== true || typeof skills?.list !== 'function') return []
    try {
      return projectSkillList(await skills.list(options)).slice(0, 200)
    } catch { return [] }
  }
  const liveAgents = () => {
    try {
      const listed = agents?.list?.()
      return Array.isArray(listed) ? listed : []
    } catch { return [] }
  }
  const readStatus = async () => {
    const registered = workspaces()
    const availableAgents = liveAgents()
    const modules = readModules()
    const state = disposeEmotion.state.snapshot()
    const ruleState = ruleStore.listState()
    const globalSkills = await skillSummaries()
    const workspaceSkills = modules.skills
      ? await Promise.all(registered.map(async workspace => ({
          id: workspace.id,
          title: workspace.title,
          skills: await skillSummaries({
            cwd: workspace.path,
            scope: findWorkspaceAgentScope(workspace.path, availableAgents),
          }),
        })))
      : []
    return {
      modules,
      persistent: {
        rules: ruleState.persistent,
        constraints: disposeEmotion.memory.persistent,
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
      skills: {
        available: typeof skills?.list === 'function',
        global: modules.skills ? globalSkills : [],
        workspaces: workspaceSkills,
      },
    }
  }

  ctx.inject(['webServer', 'connection'], webCtx => {
    webCtx.effect(() => {
      const statusRoute = registerStatusRoute(webCtx.webServer, webCtx.connection, readStatus)
      const modulesRoute = registerModulesRoute(webCtx.webServer, webCtx.connection, readModules, setModule)
      return () => {
        statusRoute?.()
        modulesRoute?.()
      }
    }, 'dsh-agent-soul: status and module routes')
  })

  ctx.inject(['webServer', 'connection', 'fs', 'workspaceRegistry'], webCtx => {
    webCtx.effect(() => {
      const skillRoute = registerWorkspaceSkillsRoute(webCtx.webServer, webCtx.connection, webCtx.fs, id => {
        const workspace = workspaces().find(item => item.id === id)
        return workspace ? { id: workspace.id, path: workspace.path } : undefined
      })
      return () => skillRoute?.()
    }, 'dsh-agent-soul: workspace Skill manager route')
  })

  return async () => {
    await persistence.close()
    await disposeEmotion?.()
    await opened.domain.close()
  }
}
