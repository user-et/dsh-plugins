import z from '@deepseek-ai/schemastery'
import { z as zod } from 'zod'
import { defineDomain } from '@deepseek-ai/dsh-storage-domain'
import { resolveIdentity } from './identity/index.js'
import { apply as applyState } from './state/index.js'
import { capabilityBoundary, createCapabilityHandler } from './capability/index.js'
import { createAgentsAdapter, createAgentsDocumentHandler } from './common/admin/agents.js'
import { applyMind, createMindCapability, createMindExtractionRunner, createLlmExtractCandidates, createExtractionScheduler } from './mind/index.js'
import { createKnowledgeRetriever, messageText } from './mind/retrieval.js'
import { createModuleAccessors, createModuleConfig } from './common/vocabulary/index.js'
import { createModulesHandler, createStatusHandler, createWorkspacesHandler } from './common/admin/index.js'
import { projectStatus } from './common/projection/index.js'
import { createLive2DAssetsHandler, LIVE2D_ASSET_PREFIX } from './body/assets.js'

export const name = 'dsh-agent-soul'
export const inject = ['storageDomain', 'tools']

export const Config = z.object({
  modules: z.object({
    identity: z.boolean().default(true),
    state: z.boolean().default(true),
    capability: z.boolean().default(true),
    mind: z.boolean().default(true),
    memory: z.boolean().default(true),
    body: z.boolean().default(true),
  }).default({}),
  identity: z.object({}).default({}),
  state: z.object({}).default({}),
  emotion: z.object({}).default({}),
  mind: z.object({ limit: z.number().default(256) }).default({}),
  extraction: z.object({
    enabled: z.boolean().default(true),
    provider: z.string().default(''),
    model: z.string().default(''),
    intervalMs: z.number().default(86_400_000),
    maxEvidenceIds: z.number().default(32),
    maxTokens: z.number().default(4000),
  }).default({}),
})

const domainSpec = defineDomain({
  name: 'dsh_agent_soul',
  version: 1,
  tables: {},
  global: { schema: zod.record(zod.string(), zod.any()), initial: {} },
})

const emotionToolOutput = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value) }],
}
const emotionToolParameters = {
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
}

function requireStorage(ctx) {
  const service = ctx?.get?.('storageDomain')
  if (!service || typeof service.open !== 'function') {
    throw new Error('dsh-agent-soul requires the isolated storageDomain service')
  }
  return service
}

function registerRoute(ctx, route) {
  if (typeof ctx?.webServer?.register === 'function') {
    return ctx.webServer.register({ kind: 'exact', ...route })
  }
  return undefined
}

export async function apply(ctx, rawConfig = {}) {
  const storage = requireStorage(ctx)
  const config = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
  const domain = await storage.open(domainSpec)
  if (!domain?.global || typeof domain.global.get !== 'function' || typeof domain.global.set !== 'function') {
    await domain?.close?.()
    throw new Error('dsh-agent-soul storageDomain.open returned an invalid domain')
  }

  const initial = domain.global.get() ?? {}
  const moduleInput = config.modules ?? config
  const modulesConfig = createModuleConfig(moduleInput)
  const aliases = { capability: 'skills', mind: 'rules', body: 'live2d' }
  for (const id of Object.keys(modulesConfig)) {
    if (moduleInput[id] === undefined && moduleInput[aliases[id]] === undefined) moduleInput[id] = modulesConfig[id]
  }
  const modules = createModuleAccessors(moduleInput)
  let writeQueue = Promise.resolve()
  const persistPart = (kind, next) => {
    writeQueue = writeQueue.then(() => {
      const current = domain.global.get() ?? {}
      const currentMind = current.mind && typeof current.mind === 'object' ? current.mind : {}
      return domain.global.set({ ...current, mind: { ...currentMind, [kind]: next } })
    })
    return writeQueue
  }
  const initialMind = initial.mind && typeof initial.mind === 'object' ? initial.mind : {}
  const mind = createMindCapability({
    limit: config.mind?.limit ?? 256,
    initial: {
      rules: initialMind.rules ?? [],
      constraints: initialMind.constraints ?? [],
      governanceRules: initialMind.governanceRules,
      ontology: initialMind.ontology,
      evidence: initialMind.evidence ?? [],
      concepts: initialMind.concepts ?? [],
      relations: initialMind.relations ?? [],
      extractions: initialMind.extractions ?? [],
    },
    persist: {
      governanceRules: next => persistPart('governanceRules', next),
      ontology: next => persistPart('ontology', next),
      evidence: next => persistPart('evidence', next),
      concepts: next => persistPart('concepts', next),
      relations: next => persistPart('relations', next),
      extractions: next => persistPart('extractions', next),
    },
  })
  const extractionConfig = {
    enabled: config.extraction?.enabled !== false,
    provider: config.extraction?.provider || '',
    model: config.extraction?.model || '',
    intervalMs: Math.max(60_000, Number(config.extraction?.intervalMs) || 86_400_000),
    maxEvidenceIds: Math.max(1, Math.min(32, Number(config.extraction?.maxEvidenceIds) || 32)),
    maxTokens: Math.max(256, Math.min(16_000, Number(config.extraction?.maxTokens) || 4000)),
  }
  let extractCandidates = null
  const extractCandidate = async input => {
    if (typeof extractCandidates !== 'function') {
      throw Object.assign(new Error('candidate extractor is unavailable'), { status: 503 })
    }
    return extractCandidates(input)
  }
  const extractionRunner = createMindExtractionRunner({
    mind,
    extractCandidates: extractCandidate,
    maxEvidenceIds: extractionConfig.maxEvidenceIds,
  })
  const identity = resolveIdentity(config.identity)
  const stateConfig = config.state && Object.keys(config.state).length ? config.state : (config.emotion ?? config.state)
  const stateDisposer = applyState(ctx, stateConfig)
  const state = stateDisposer.state
  const memory = { available: false, reason: 'memory-mvp-not-connected' }
  const body = { available: false, reason: 'body-is-client-only' }
  const capability = { ...capabilityBoundary, available: true }
  const status = () => projectStatus({
    modules,
    identity: modules.identity.get() ? { available: true, ...identity } : { available: false },
    state: modules.state.get() ? { available: true, ...state.snapshot() } : { available: false },
    capability: modules.capability.get() ? capability : { available: false },
    mind: modules.mind.get() ? { available: true, ...mind.list() } : { available: false },
    memory: modules.memory.get() ? memory : { available: false, reason: memory.reason },
    body: modules.body.get() ? body : { available: false, reason: body.reason },
  })
  const routeDisposers = []
  const claimedQueries = new WeakMap()
  if (typeof ctx?.on === 'function') {
    routeDisposers.push(ctx.on('agent/inbox/claimed', payload => {
      const text = messageText(payload?.message).trim()
      if (payload?.agent && text) claimedQueries.set(payload.agent, text)
    }))
  }
  const knowledgeRetriever = createKnowledgeRetriever({ mind })
  const installKnowledgePrompt = context => {
    const systemPrompt = context?.systemPrompt ?? context
    if (typeof systemPrompt?.section !== 'function') return
    routeDisposers.push(systemPrompt.section({
      name: 'agent-soul-knowledge',
      order: 55,
      interpolate: false,
      text: context => modules.mind.get()
        ? knowledgeRetriever.prompt({ session: context?.session, query: context?.agent ? claimedQueries.get(context.agent) : undefined })
        : '',
    }))
  }
  let agentsAdapter = null
  const agents = {
    get safe() { return agentsAdapter?.safe === true },
    readVersioned: (...args) => {
      if (!agentsAdapter) throw new Error('safe versioned AGENTS adapter is required')
      return agentsAdapter.readVersioned(...args)
    },
    writeCAS: (...args) => {
      if (!agentsAdapter) throw new Error('safe versioned AGENTS adapter is required')
      return agentsAdapter.writeCAS(...args)
    },
  }
  if (modules.state.get() && typeof ctx?.tools?.register === 'function') {
    try {
      routeDisposers.push(ctx.tools.register({
        name: 'check_emotion',
        description: '查询 Agent Soul 当前精力、心情和语气状态。',
        parameters: emotionToolParameters,
        output: emotionToolOutput,
        execute: () => modules.state.get() ? stateDisposer.checkEmotion() : 'Agent Soul state module unavailable',
      }))
    } catch (error) {
      await domain.close?.()
      throw error
    }
  }
  const moduleHandler = connection => createModulesHandler({
    connection,
    getModules: () => {
      const values = Object.fromEntries(Object.entries(modules).map(([id, accessor]) => [id, accessor.get()]))
      return { ...values, skills: values.capability, rules: values.mind, constraints: values.mind, live2d: values.body }
    },
    setModule: async (id, enabled) => modules[id].set(enabled),
  })
  const unavailable = (enabled, handler) => async (request, response, peer) => {
    if (!enabled()) { response.writeHead(503, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify({ error: 'module-unavailable' })); return }
    return handler(request, response, peer)
  }
  const registerCoreRoutes = ({ webServer, connection }) => {
    if (!webServer || typeof webServer.register !== 'function') return
    routeDisposers.push(registerRoute({ webServer }, { path: '/agent-soul/status', handler: createStatusHandler({ connection, readStatus: status }) }))
    routeDisposers.push(registerRoute({ webServer }, { kind: 'prefix', path: '/agent-soul/modules', handler: moduleHandler(connection) }))
    routeDisposers.push(registerRoute({ webServer }, { kind: 'prefix', path: LIVE2D_ASSET_PREFIX, handler: createLive2DAssetsHandler() }))
    if (modules.mind.get()) {
      routeDisposers.push(applyMind(ctx, {
        mind, connection, webServer, agents, enabled: () => modules.mind.get(),
        extract: input => extractionRunner.runManual(input),
      }))
    }
  }
  const registerWorkspaceRoutes = ({ webServer, connection, workspaceRegistry }) => {
    if (!webServer || typeof webServer.register !== 'function') return
    routeDisposers.push(registerRoute({ webServer }, { path: '/agent-soul/workspaces', handler: createWorkspacesHandler({ connection, workspaceRegistry }) }))
  }
  const registerAgentRoutes = ({ webServer, connection, fs, workspaceRegistry }) => {
    if (!webServer || typeof webServer.register !== 'function' || !fs || !workspaceRegistry) return
    agentsAdapter = createAgentsAdapter({ fs, workspaceRegistry })
    routeDisposers.push(registerRoute({ webServer }, { kind: 'prefix', path: '/agent-soul/agents', handler: unavailable(() => modules.mind.get(), createAgentsDocumentHandler({ connection, fs, workspaceRegistry })) }))
  }
  const registerCapabilityRoutes = ({ webServer, connection, fs, skills, workspaceRegistry, agentPresets }) => {
    if (!webServer || typeof webServer.register !== 'function' || !skills || !fs || !workspaceRegistry) return
    routeDisposers.push(registerRoute({ webServer }, { kind: 'prefix', path: '/agent-soul/skills', handler: unavailable(() => modules.capability.get(), createCapabilityHandler({ connection, skills, workspaceRegistry, fs, agentPresets })) }))
  }
  const startExtraction = ({ llm, agentDefaultModel }) => {
    if (!modules.mind.get() || !llm || typeof llm.stream !== 'function') return
    extractCandidates = createLlmExtractCandidates({
      llm,
      getSelection: () => agentDefaultModel?.currentSelection?.(),
      config: extractionConfig,
    })
    if (!extractionConfig.enabled) return
    const scheduler = createExtractionScheduler({
      intervalMs: extractionConfig.intervalMs,
      run: () => extractionRunner.runScheduled(),
    })
    routeDisposers.push(scheduler.start())
  }
  if (typeof ctx?.inject === 'function') {
    ctx.inject(['webServer', 'connection'], registerCoreRoutes)
    ctx.inject(['webServer', 'connection', 'workspaceRegistry'], registerWorkspaceRoutes)
    ctx.inject(['webServer', 'connection', 'fs', 'workspaceRegistry'], registerAgentRoutes)
    ctx.inject(['webServer', 'connection', 'fs', 'skills', 'workspaceRegistry', 'agentPresets'], registerCapabilityRoutes)
    ctx.inject(['llm', 'agentDefaultModel'], startExtraction)
    ctx.inject(['systemPrompt'], installKnowledgePrompt)
  } else if (ctx?.webServer) {
    registerCoreRoutes(ctx)
    const workspaceRegistry = ctx?.get?.('workspaceRegistry')
    registerWorkspaceRoutes({ webServer: ctx.webServer, connection: ctx.connection, workspaceRegistry })
    registerAgentRoutes({ webServer: ctx.webServer, connection: ctx.connection, fs: ctx?.get?.('fs'), workspaceRegistry })
    registerCapabilityRoutes({ webServer: ctx.webServer, connection: ctx.connection, fs: ctx?.get?.('fs'), skills: ctx?.get?.('skills'), workspaceRegistry, agentPresets: ctx?.get?.('agentPresets') })
    startExtraction({ llm: ctx?.get?.('llm'), agentDefaultModel: ctx?.get?.('agentDefaultModel') })
    installKnowledgePrompt(ctx?.systemPrompt)
  }
  ctx?.provide?.('agentSoulIdentity', identity)
  ctx?.provide?.('agentSoulState', state)
  ctx?.provide?.('agentSoulCapability', capability)
  ctx?.provide?.('agentSoulMind', mind)
  ctx?.provide?.('agentSoulMemory', memory)
  ctx?.provide?.('agentSoulStatus', status)

  return async () => {
    for (const dispose of routeDisposers.splice(0)) await dispose?.()
    stateDisposer?.()
    await domain.close?.()
  }
}

export { createMindCapability }
