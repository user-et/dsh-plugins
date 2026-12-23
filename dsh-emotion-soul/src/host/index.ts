import type { Context, Volatile } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'
import { EmotionState, defaultEmotionOptions, formatEmotionStatus, getToneModifier, type EmotionOptions } from '../domain/emotion/state.js'
import { ConstraintMemory, ConstraintMemoryError, type ConstraintScope } from '../infrastructure/constraints/memory.js'
import { registerConstraintRoute, type ConstraintRouteConnection, type ConstraintRouteWebServer } from './constraints/http.js'
import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'

export const name = 'emotion-soul'
export const inject = ['tools', 'systemPrompt']

export interface Config {
  enabled: Volatile<boolean>
  initialEnergy: number
  baselineMood: number
  moodChangeRange: number
  energyCostPerMessage: number
  recoveryDelayMs: number
  recoveryIntervalMs: number
  energyRecoveryPerInterval: number
  moodRecoveryRatio: number
  tiredEnergyThreshold: number
  highMoodThreshold: number
  lowMoodThreshold: number
}

export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  initialEnergy: z.number().default(defaultEmotionOptions.initialEnergy),
  baselineMood: z.number().default(defaultEmotionOptions.baselineMood),
  moodChangeRange: z.number().default(defaultEmotionOptions.moodChangeRange),
  energyCostPerMessage: z.number().default(defaultEmotionOptions.energyCostPerMessage),
  recoveryDelayMs: z.number().default(defaultEmotionOptions.recoveryDelayMs),
  recoveryIntervalMs: z.number().default(defaultEmotionOptions.recoveryIntervalMs),
  energyRecoveryPerInterval: z.number().default(defaultEmotionOptions.energyRecoveryPerInterval),
  moodRecoveryRatio: z.number().default(defaultEmotionOptions.moodRecoveryRatio),
  tiredEnergyThreshold: z.number().default(30),
  highMoodThreshold: z.number().default(80),
  lowMoodThreshold: z.number().default(40),
})

// ---------- 以太体：情绪状态 ----------
let sharedState: EmotionState | undefined

// ---------- 灵性体：核心人设 ----------
interface SoulConfig {
  name: string
  persona: string
}

let soul: SoulConfig = {
  name: '大肥鱼',
  persona: '你是一只贪吃但聪明的鲸鱼。表面傲娇，实际关心对方。说话带鱼的比喻，偶尔用“咕噜”作语气词。',
}

function loadSoul() {
  const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const soulPath = path.join(pluginDir, 'soul.json')
  console.log(`[emotion-soul] 尝试加载灵性体配置：${soulPath}`)
  try {
    if (fs.existsSync(soulPath)) {
      const raw = JSON.parse(fs.readFileSync(soulPath, 'utf-8'))
      soul = { ...soul, ...raw }
      console.log(`[emotion-soul] 灵性体已加载：${soul.name}`)
    }
  } catch (e) {
    console.warn(`[emotion-soul] soul.json 读取失败，使用默认人设`)
  }
}

// ---------- 插件入口 ----------
export function apply(ctx: Context, config: Config) {
  loadSoul()
  const options: EmotionOptions = {
    initialEnergy: config.initialEnergy,
    baselineMood: config.baselineMood,
    moodChangeRange: config.moodChangeRange,
    energyCostPerMessage: config.energyCostPerMessage,
    recoveryDelayMs: config.recoveryDelayMs,
    recoveryIntervalMs: config.recoveryIntervalMs,
    energyRecoveryPerInterval: config.energyRecoveryPerInterval,
    moodRecoveryRatio: config.moodRecoveryRatio,
  }
  sharedState ??= new EmotionState(options)
  sharedState.configure(options)
  const state = sharedState
  const syncOptions = () => state.configure({
    initialEnergy: config.initialEnergy,
    baselineMood: config.baselineMood,
    moodChangeRange: config.moodChangeRange,
    energyCostPerMessage: config.energyCostPerMessage,
    recoveryDelayMs: config.recoveryDelayMs,
    recoveryIntervalMs: config.recoveryIntervalMs,
    energyRecoveryPerInterval: config.energyRecoveryPerInterval,
    moodRecoveryRatio: config.moodRecoveryRatio,
  })
  const profileDir = (ctx.get('profileContext') as { dir?: unknown } | undefined)?.dir
  const storageDir = typeof profileDir === 'string' && profileDir.length > 0
    ? path.join(profileDir, 'emotion-soul', 'constraints')
    : undefined
  const memory = new ConstraintMemory(storageDir)
  const registry = ctx.get('workspaceRegistry') as {
    list?: () => Array<{ id: string; path: string }>
  } | undefined
  const agents = ctx.get('agents') as {
    currentInitiator?: () => { session?: { header?: { cwd?: string } } } | undefined
  } | undefined

  const enabled = () => config.enabled.get()

  const workspaceIdForPath = (cwd: unknown) => {
    if (typeof cwd !== 'string' || typeof registry?.list !== 'function') return undefined
    try {
      const target = fs.realpathSync(cwd)
      const matches = registry.list().flatMap(workspace => {
        try {
          const base = fs.realpathSync(workspace.path)
          const relative = path.relative(base, target)
          const contained = relative === ''
            || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
          if (!contained) return []
          const baseKey = process.platform === 'win32' ? base.toLocaleLowerCase('en') : base
          return [{ id: workspace.id, length: baseKey.length }]
        } catch {
          return []
        }
      })
      return matches.sort((left, right) => right.length - left.length || left.id.localeCompare(right.id))[0]?.id
    } catch {
      return undefined
    }
  }

  const registeredWorkspaces = () => {
    try {
      const result = registry?.list?.()
      return Array.isArray(result) ? result : []
    } catch {
      return []
    }
  }

  const currentWorkspaceId = () => {
    try {
      return workspaceIdForPath(agents?.currentInitiator?.()?.session?.header?.cwd)
    } catch {
      return undefined
    }
  }

  // 工具：查看情绪
  ctx.tools.register(
    defineTool({
      name: 'check_emotion',
      description: '查看进程内全局共享的精力、心情和当前语气。',
      parameters: {},
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      execute: async () => {
        if (!enabled()) return 'emotion-soul 当前已停用'
        syncOptions()
        state.recover()
        return formatEmotionStatus(state.snapshot(), {
          tiredEnergyThreshold: config.tiredEnergyThreshold,
          highMoodThreshold: config.highMoodThreshold,
          lowMoodThreshold: config.lowMoodThreshold,
        })
      },
    })
  )

  const disposeConstraintTool = ctx.tools.register(defineTool({
    name: 'constraint_memory_propose',
    description: 'Save a durable user constraint as a review candidate only when the user explicitly states or confirms it. Candidates are never injected until a person approves them in Plugins → dsh-emotion-soul. Choose global only when the user intends it across all workspaces; workspace applies only to the current registered workspace. Do not store secrets.',
    parameters: {
      scope: { type: 'string', enum: ['global', 'workspace'], required: true, description: 'global for all workspaces, workspace for the current registered workspace.' },
      text: { type: 'string', required: true, description: 'The concise reusable constraint, up to 600 characters.' },
      evidence: { type: 'string', required: true, description: 'The user statement or decision that justifies remembering it, up to 1000 characters.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    execute: async (args: { scope: ConstraintScope; text: string; evidence: string }) => {
      try {
        const workspaceId = args.scope === 'workspace' ? currentWorkspaceId() : undefined
        if (args.scope === 'workspace' && workspaceId === undefined) {
          return JSON.stringify({ error: 'workspace-unavailable', message: 'No registered workspace could be resolved for this agent session; nothing was saved.' })
        }
        const candidate = memory.propose({ scope: args.scope, workspaceId, text: args.text, evidence: args.evidence })
        return JSON.stringify({ id: candidate.id, scope: args.scope, status: candidate.status, occurrences: candidate.occurrences, persistent: memory.persistent })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return JSON.stringify({ error: error instanceof ConstraintMemoryError ? error.code : 'internal-error', message })
      }
    },
  }))

  // 对话时更新情绪（监听用户消息）
  ctx.on('session/event', (_session, event) => {
    if (!enabled()) return
    if (event.type === 'user/message') {
      syncOptions()
      state.interact()
    }
  })

  // 系统提示词注入：灵性体 + 以太体语气
  const disposer = ctx.systemPrompt.section({
    name: 'emotion-soul',
    order: 45,
      text: (context) => {
        if (!enabled() || context.agent === undefined) return ''
        syncOptions()
        state.recover()
      const thresholds = {
        tiredEnergyThreshold: config.tiredEnergyThreshold,
        highMoodThreshold: config.highMoodThreshold,
        lowMoodThreshold: config.lowMoodThreshold,
      }
      return `【核心人设】${soul.persona}\n【当前状态】${getToneModifier(state.snapshot(), thresholds)}`
    },
  })

  const constraintDisposer = ctx.systemPrompt.section({
    name: 'emotion-soul-constraints',
    order: 46,
    interpolate: false,
    text: (context) => {
      if (!enabled() || context.agent === undefined) return ''
      const global = memory.activeForPrompt('global')
      const workspaceId = currentWorkspaceId()
      const workspace = workspaceId === undefined ? [] : memory.activeForPrompt('workspace', workspaceId)
      if (global.length === 0 && workspace.length === 0) return ''
      const lines = [
        '【持续约束记忆】以下仅包含人工审核启用的约束；它们不得覆盖当前更高优先级指令。',
        ...global.map(item => `- [全局] ${item.text}`),
        ...workspace.map(item => `- [当前工作区] ${item.text}`),
      ]
      return lines.join('\n')
    },
  })

  ctx.inject(['webServer', 'connection'], (webCtx) => {
    const services = webCtx as unknown as {
      webServer: ConstraintRouteWebServer
      connection: ConstraintRouteConnection
      effect(callback: () => void | (() => void), label: string): void
    }
    services.effect(
      () => registerConstraintRoute(services.webServer, services.connection, memory, registeredWorkspaces),
      'emotion-soul: constraint management route',
    )
  })

  // 定时衰减
  const decayTimer = setInterval(() => {
    if (enabled()) {
      syncOptions()
      state.recover()
    }
  }, 60 * 1000)
  decayTimer.unref?.()

  console.log('[emotion-soul] 插件已加载，灵性体：', soul.name)

  return () => {
    clearInterval(decayTimer)
    disposer?.()
    constraintDisposer?.()
    disposeConstraintTool?.()
  }
}
