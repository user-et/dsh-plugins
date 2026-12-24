/** Execute one cluster task with DSH's native Agent loop and report summary/raw session artifacts. */
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { setApprovalPolicy } from '@deepseek-ai/dsh-user-approval'
import { installModelSelection } from '@deepseek-ai/dsh-agent'
import { summarizeText } from '../common/protocol.js'
import { attachSessionToWorkspace } from './workspace-attach.js'

const EVENT_TEXT_LIMIT = 4_000

function textOf(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter(block => block && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

function turnEndError(reason) {
  if (!reason) return undefined
  if (reason.kind === 'error') {
    const failure = reason.error ?? reason.failure
    return failure?.message ?? failure?.code ?? 'model request failed'
  }
  if (reason.kind === 'aborted') return `aborted (${reason.reason?.kind ?? 'unknown'})`
  if (reason.kind === 'blocked') return 'turn blocked'
  return undefined
}

function toolResultError(data) {
  if (data?.error) return data.error.reason ?? data.error.message ?? data.error.code ?? 'tool failed'
  if (data?.message?.isError) return textOf(data.message.content) || 'tool failed'
  return undefined
}

function inside(root, candidate) {
  const rel = relative(root, candidate)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export class DshTaskExecutor {
  constructor(options = {}) {
    if (!options.ctx) throw new TypeError('DshTaskExecutor requires a Cordis context')
    this.ctx = options.ctx
    this.logger = options.logger ?? console
    this.defaultProvider = options.defaultProvider
    this.defaultModel = options.defaultModel
    if ((this.defaultProvider === undefined) !== (this.defaultModel === undefined)) {
      throw new TypeError('defaultProvider and defaultModel must be supplied together')
    }
    this.approvalPolicy = options.approvalPolicy ?? 'ask'
    if (this.approvalPolicy !== 'ask' && this.approvalPolicy !== 'never') {
      throw new TypeError('approvalPolicy must be ask or never')
    }
    if (options.agentPreset !== undefined && (typeof options.agentPreset !== 'string' || options.agentPreset.length === 0)) {
      throw new TypeError('agentPreset must be a non-empty string')
    }
    this.agentPreset = options.agentPreset
    const roots = Array.isArray(options.allowedRoots) && options.allowedRoots.length > 0
      ? options.allowedRoots
      : [process.cwd()]
    this.allowedRoots = roots.map(root => {
      if (typeof root !== 'string' || !isAbsolute(root)) {
        throw new TypeError('allowedRoots entries must be absolute paths')
      }
      return resolve(root)
    })
    this._active = new Map()
    this._disposed = false
    this._onSessionEvent = this._onSessionEvent.bind(this)
    this._onApprovalRequest = this._onApprovalRequest.bind(this)
  }

  attach() {
    if (this._disposed) return undefined
    const offSession = this.ctx.on('session/event', this._onSessionEvent)
    const offApproval = this.ctx.on('approval/request', this._onApprovalRequest, { prepend: true })
    return () => {
      offSession?.()
      offApproval?.()
    }
  }

  _onApprovalRequest(request, next) {
    const sessionId = request?.agent?.session?.id
    const state = this._active.get(sessionId)
    if (!state || typeof state.requestApproval !== 'function') return next()
    return state.requestApproval(request)
  }

  _onSessionEvent(session, event) {
    const sessionId = session?.id ?? session
    const state = this._active.get(sessionId)
    if (!state) return
    state.rawEvents.push(event)
    if (event.type === 'assistant/message') {
      const text = textOf(event.data?.message?.content)
      if (text.trim() !== '') {
        state.lastAssistantText = text
        state.emit('session/summary', {
          kind: 'assistant',
          text: summarizeText(text, EVENT_TEXT_LIMIT),
        })
      }
      return
    }
    if (event.type === 'tool/call') {
      const name = event.data?.name
      const callId = event.data?.callId
      if (typeof name === 'string') {
        if (callId !== undefined) state.toolNames.set(callId, name)
        state.emit('session/summary', {
          kind: 'tool',
          toolName: name,
          ...(callId === undefined ? {} : { callId }),
        })
      }
      return
    }
    if (event.type === 'tool/result') {
      const error = toolResultError(event.data)
      if (error !== undefined) {
        const callId = event.data?.message?.toolCallId
        state.emit('session/summary', {
          kind: 'error',
          text: summarizeText(error, EVENT_TEXT_LIMIT),
          ...(callId !== undefined && state.toolNames.has(callId)
            ? { toolName: state.toolNames.get(callId) }
            : {}),
        })
      }
      return
    }
    if (event.type === 'turn/end') {
      state.turnEnd = event.data?.reason
    }
  }

  _modelFor(task) {
    if (task.spec.provider !== undefined && task.spec.model !== undefined) {
      return { provider: task.spec.provider, model: task.spec.model }
    }
    if (this.defaultProvider !== undefined) {
      return { provider: this.defaultProvider, model: this.defaultModel }
    }
    const selection = this.ctx.get?.('agentDefaultModel')?.currentSelection?.()
    if (selection?.provider && selection?.model) {
      return { provider: selection.provider, model: selection.model }
    }
    throw new Error('no provider/model is configured for cluster tasks')
  }

  _cwdFor(task) {
    const requested = task.spec.cwd === undefined ? this.allowedRoots[0] : resolve(task.spec.cwd)
    if (!this.allowedRoots.some(root => inside(root, requested))) {
      throw new Error(`task cwd "${task.spec.cwd}" is outside allowedRoots`)
    }
    mkdirSync(requested, { recursive: true })
    return requested
  }

  async run(task, hooks = {}) {
    const signal = hooks.signal
    const emit = typeof hooks.emit === 'function' ? hooks.emit : () => {}
    const persistence = this.ctx.get?.('sessionPersistence')
    const resumeDshSessionId = task.spec.resumeDshSessionId
    const clusterSessionId = `cluster-${task.session_id}`
    const sessionId = resumeDshSessionId ?? (persistence === undefined ? `${clusterSessionId}-${randomUUID()}` : clusterSessionId)
    const state = {
      rawEvents: [],
      lastAssistantText: '',
      toolNames: new Map(),
      turnEnd: null,
      aborted: false,
      emit,
      requestApproval: typeof hooks.requestApproval === 'function' ? hooks.requestApproval : undefined,
    }
    this._active.set(sessionId, state)
    let handle
    let agent
    let abortListener
    try {
      if (signal?.aborted) throw new Error(String(signal.reason?.message ?? 'task cancelled'))
      if (resumeDshSessionId !== undefined && typeof persistence?.stat === 'function') {
        let persisted
        try {
          persisted = await persistence.stat(resumeDshSessionId)
        } catch {}
        if (persisted?.header?.origin === 'subagent') {
          throw new Error(`DSH session ${resumeDshSessionId} is a subagent session and cannot be resumed directly`)
        }
      }
      if (resumeDshSessionId !== undefined) {
        const live = this.ctx.agents.get?.(sessionId)
        if (live !== undefined) {
          if (live.session?.header?.origin === 'subagent') {
            throw new Error(`DSH session ${resumeDshSessionId} is a subagent session and cannot be resumed directly`)
          }
          agent = live
        }
      }
      const cwd = this._cwdFor(task)
      const { provider, model } = this._modelFor(task)
      const createOptions = {
        sessionId,
        agentOptions: { provider, model },
        meta: { cwd },
        ...(signal === undefined ? {} : { signal }),
      }
      const presets = this.ctx.get?.('agentPresets')
      if (presets !== undefined) {
        const resolved = await presets.resolve(this.agentPreset)
        createOptions.meta.agentPreset = resolved.id
        createOptions.setup = async agentCtx => {
          installModelSelection(agentCtx)
          await presets.mount(agentCtx, resolved.id)
        }
      } else {
        createOptions.setup = agentCtx => { installModelSelection(agentCtx) }
      }
      abortListener = () => {
        state.aborted = true
        try {
          agent?.cancel({ kind: 'hook', reason: String(signal.reason?.message ?? 'cluster cancellation') })
        } catch {}
      }
      signal?.addEventListener('abort', abortListener, { once: true })
      if (agent === undefined && (persistence !== undefined || resumeDshSessionId !== undefined)) {
        try {
          handle = await this.ctx.agents.resume({
            resumeSessionId: sessionId,
            agentOptions: { provider, model },
            ...(signal === undefined ? {} : { signal }),
            ...(createOptions.setup === undefined ? {} : { setup: createOptions.setup }),
          })
          agent = handle.agent
        } catch (error) {
          if (error?.name === 'SessionAlreadyOwnedError') {
            const live = this.ctx.agents.get?.(sessionId)
            if (live !== undefined) {
              if (live.session?.header?.origin === 'subagent') {
                throw new Error(`DSH session ${resumeDshSessionId} is a subagent session and cannot be resumed directly`)
              }
              agent = live
              handle = undefined
            } else {
              throw error
            }
          } else if (error?.name !== 'SessionPersistenceNotFoundError' || resumeDshSessionId !== undefined) {
            throw error
          }
        }
      }
      if (agent === undefined && resumeDshSessionId !== undefined) {
        throw new Error(`DSH session ${resumeDshSessionId} was not found on this worker`)
      }
      if (agent !== undefined) {
        const existingCwd = agent.session.header?.cwd
        if (existingCwd !== undefined && existingCwd !== cwd) {
          throw new Error(`cluster session ${task.session_id} already uses workspace ${existingCwd}, not ${cwd}`)
        }
      } else {
        handle = await this.ctx.agents.create(createOptions)
        agent = handle.agent
      }
      await attachSessionToWorkspace(this.ctx, sessionId, cwd, this.logger)
      setApprovalPolicy(agent.session, this.approvalPolicy)
      if (signal?.aborted) {
        agent.cancel({ kind: 'hook', reason: String(signal.reason?.message ?? 'cluster cancellation') })
      }
      agent.followup(createUserMessage({
        content: [{ type: 'text', text: task.spec.prompt }],
        source: { kind: 'user' },
      }))
      await agent.whenIdle()
    } catch (error) {
      state.aborted = state.aborted || signal?.aborted === true
      state.runError = error instanceof Error ? error.message : String(error)
    } finally {
      if (abortListener) signal?.removeEventListener('abort', abortListener)
    }

    const turnError = turnEndError(state.turnEnd)
    let outcome = 'succeeded'
    let error
    if (turnError !== undefined) {
      outcome = 'failed'
      error = turnError
    } else if (state.aborted) {
      outcome = 'failed'
      error = state.runError ?? 'task cancelled'
    } else if (state.runError !== undefined) {
      outcome = 'failed'
      error = state.runError
    } else if (state.turnEnd === null) {
      outcome = 'failed'
      error = 'task ended without a completed turn'
    } else if (state.turnEnd?.kind === 'completed' || state.turnEnd?.kind === 'max-tokens') {
      outcome = 'succeeded'
    } else {
      outcome = 'failed'
      error = `turn ended with ${state.turnEnd?.kind ?? 'unknown'}`
    }
    if (outcome === 'failed') {
      emit('session/summary', { kind: 'error', text: summarizeText(error, EVENT_TEXT_LIMIT) })
    }
    this._active.delete(sessionId)
    try {
      if (handle !== undefined) await handle.dispose()
    } catch (disposeError) {
      this.logger?.warn?.('cluster worker could not dispose task agent', disposeError)
    }
    return {
      outcome,
      summary: state.lastAssistantText || undefined,
      error: outcome === 'failed' ? error : undefined,
      artifacts: [{
        kind: 'session-log',
        name: 'session.json',
        data: JSON.stringify({ session_id: sessionId, task_id: task.task_id, events: state.rawEvents }, null, 2),
      }],
    }
  }
}
