/** Collect the worker-side DSH workspace/session inventory for the control panel. */
import { workspaceInsideRoots } from '../common/protocol.js'

const DEFAULT_LIMITS = {
  maxSessions: 200,
  historySessions: 60,
  historyMessages: 12,
  messageChars: 800,
}

function textOf(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter(block => block && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
    .trim()
}

function historyText(event) {
  switch (event?.type) {
    case 'user/message': return textOf(event.data?.content)
    case 'assistant/message': return textOf(event.data?.message?.content)
    case 'tool/result': return textOf(event.data?.message?.content)
    default: return ''
  }
}

function historyRole(type) {
  if (type === 'user/message') return 'user'
  if (type === 'assistant/message') return 'assistant'
  if (type === 'tool/result') return 'tool'
  return null
}

function summarizeHistory(surface, limits) {
  const messages = []
  for (const event of Array.isArray(surface?.events) ? surface.events : []) {
    const role = historyRole(event.type)
    if (role === null) continue
    const text = historyText(event)
    if (text === '') continue
    messages.push({
      role,
      text: text.slice(0, limits.messageChars),
      seq: event.seq,
      time: event.time,
    })
  }
  return messages.slice(-limits.historyMessages)
}

export async function collectSessionHistory(ctx, sessionId, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...options }
  const query = ctx.get?.('sessionQuery')
  if (query === undefined || typeof query.readSurface !== 'function') return null
  return summarizeHistory(await query.readSurface(sessionId), limits)
}

export async function collectWorkerInventory(ctx, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...options }
  const allowedRoots = Array.isArray(options.allowedRoots) ? options.allowedRoots : []
  const registry = ctx.get?.('workspaceRegistry')
  const query = ctx.get?.('sessionQuery')
  const workspaces = []
  if (registry !== undefined && typeof registry.list === 'function') {
    try {
      for (const workspace of registry.list() ?? []) {
        workspaces.push({
          id: workspace.id,
          title: workspace.title,
          path: workspace.path,
          allowed: allowedRoots.length === 0 || workspaceInsideRoots(allowedRoots, workspace.path, process.platform),
          session_ids: [...(workspace.sessionIds ?? [])],
        })
      }
    } catch (error) {
      options.logger?.warn?.('dsh-cluster-worker: could not read DSH workspaces for inventory', error)
    }
  }

  const records = []
  if (query !== undefined && typeof query.listSessions === 'function') {
    try {
      for (const record of await query.listSessions()) records.push(record)
    } catch (error) {
      options.logger?.warn?.('dsh-cluster-worker: could not list DSH sessions for inventory', error)
    }
  }
  const subagentRecords = records.filter(record => record.header.origin === 'subagent')
  const topLevelRecords = records.filter(record => record.header.origin !== 'subagent')
  const subagentIds = new Set(subagentRecords.map(record => record.header.id))
  for (const workspace of workspaces) {
    workspace.session_ids = workspace.session_ids.filter(id => !subagentIds.has(id))
  }
  const visible = topLevelRecords.slice(0, limits.maxSessions)
  const ids = visible.map(record => record.header.id)
  const titles = new Map()
  if (query !== undefined && typeof query.readTitleSnapshots === 'function' && ids.length > 0) {
    try {
      const results = await query.readTitleSnapshots(ids)
      for (const result of results) {
        if (result.status === 'fulfilled' && result.value?.title?.title) {
          titles.set(result.sessionId, result.value.title)
        }
      }
    } catch (error) {
      options.logger?.warn?.('dsh-cluster-worker: could not read DSH session titles for inventory', error)
    }
  }

  const workspaceBySession = new Map()
  for (const workspace of workspaces) {
    for (const sessionId of workspace.session_ids) workspaceBySession.set(sessionId, workspace.id)
  }

  const sessions = []
  for (let index = 0; index < visible.length; index += 1) {
    const record = visible[index]
    const id = record.header.id
    const title = titles.get(id)
    let history
    if (query !== undefined && typeof query.readSurface === 'function' && index < limits.historySessions) {
      try {
        history = summarizeHistory(await query.readSurface(id), limits)
      } catch (error) {
        options.logger?.warn?.(`dsh-cluster-worker: could not read history for DSH session ${id}`, error)
      }
    }
    const lastHistory = history?.at(-1)
    sessions.push({
      session_id: id,
      title: title?.title ?? '',
      cwd: record.header.cwd ?? null,
      workspace_id: workspaceBySession.get(id) ?? null,
      created_at: record.header.createdAt ?? null,
      updated_at: lastHistory?.time ?? title?.updatedAt ?? record.header.createdAt ?? null,
      live: record.live === true,
      persisted: record.persisted === true,
      format_status: record.formatStatus ?? null,
      allowed: allowedRoots.length === 0
        || (typeof record.header.cwd === 'string' && workspaceInsideRoots(allowedRoots, record.header.cwd, process.platform)),
      ...(history === undefined ? {} : { history }),
    })
  }

  return {
    generated_at: Date.now(),
    workspaces,
    sessions,
    session_total: topLevelRecords.length,
    subagent_total: subagentRecords.length,
    truncated: topLevelRecords.length > visible.length,
  }
}
