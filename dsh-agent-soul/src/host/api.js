import { isAbsolute, relative, resolve, sep } from 'node:path'

const BASE_PATH = '/agent-soul'
const SKILL_SOURCE_PRIORITY = new Map([
  ['project-dsh', 100],
  ['project-agents', 200],
  ['runtime', 250],
  ['custom', 300],
  ['user-dsh', 400],
  ['user-agents', 500],
  ['bundled', 600],
])

export function findWorkspaceAgentScope(workspacePath, agents) {
  if (typeof workspacePath !== 'string' || !Array.isArray(agents)) return undefined

  let workspaceRoot
  try { workspaceRoot = resolve(workspacePath) } catch { return undefined }
  const matches = agents.filter(agent => {
    try {
      const cwd = agent?.session?.header?.cwd
      if (typeof cwd !== 'string' || cwd.length === 0) return false
      const relativePath = relative(workspaceRoot, resolve(cwd))
      return relativePath === '' || (!isAbsolute(relativePath) && relativePath !== '..' && !relativePath.startsWith(`..${sep}`))
    } catch { return false }
  })
  return matches.at(-1)
}

function sendJson(res, status, body, headers = {}) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  })
  res.end(JSON.stringify(body))
}

function authorize(connection, req, res) {
  if (connection === undefined || (typeof connection.admit !== 'function' && typeof connection.requestRejection !== 'function')) {
    sendJson(res, 401, { error: 'unauthorized' })
    return false
  }
  try {
    const rejection = typeof connection.admit === 'function'
      ? connection.admit({ headers: req.headers })?.rejection
      : connection.requestRejection({ headers: req.headers })
    if (rejection !== undefined) {
      sendJson(res, rejection, { error: 'unauthorized' })
      return false
    }
    return true
  } catch {
    sendJson(res, 401, { error: 'unauthorized' })
    return false
  }
}

export function projectSkillSummary(skill) {
  if (skill === null || typeof skill !== 'object') return null
  if (typeof skill.name !== 'string' || typeof skill.description !== 'string') return null
  const invocation = skill.invocation && typeof skill.invocation === 'object'
    ? {
        kind: typeof skill.invocation.kind === 'string' ? skill.invocation.kind : 'unknown',
        userInvocable: skill.invocation.userInvocable === true,
        modelInvocable: skill.invocation.modelInvocable === true,
      }
    : null
  return {
    name: skill.name.slice(0, 160),
    description: skill.description.slice(0, 2_000),
    ...(typeof skill.whenToUse === 'string' ? { whenToUse: skill.whenToUse.slice(0, 1_000) } : {}),
    source: typeof skill.source === 'string' && skill.source.length > 0 ? skill.source.slice(0, 160) : 'other',
    invocation,
  }
}

export function projectSkillList(skills) {
  return (Array.isArray(skills) ? skills : [])
    .map(projectSkillSummary)
    .filter(Boolean)
    .sort((left, right) => {
      const rankDifference = (SKILL_SOURCE_PRIORITY.get(left.source) ?? Number.MAX_SAFE_INTEGER)
        - (SKILL_SOURCE_PRIORITY.get(right.source) ?? Number.MAX_SAFE_INTEGER)
      if (rankDifference !== 0) return rankDifference
      return left.name < right.name ? -1 : left.name > right.name ? 1 : 0
    })
}

export function createStatusHandler({ connection, readStatus } = {}) {
  if (typeof readStatus !== 'function') throw new TypeError('status handler requires readStatus')
  return async function handler(req, res, peer) {
    if (peer === undefined && !authorize(connection, req, res)) return
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname !== `${BASE_PATH}/status`) {
      sendJson(res, 404, { error: 'not-found' })
      return
    }
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'method-not-allowed' }, { allow: 'GET' })
      return
    }
    try {
      sendJson(res, 200, await readStatus())
    } catch {
      sendJson(res, 500, { error: 'internal-error' })
    }
  }
}

export function registerStatusRoute(webServer, connection, readStatus) {
  return webServer.register({
    kind: 'prefix',
    path: `${BASE_PATH}/status`,
    auth: 'required',
    handler: createStatusHandler({ connection, readStatus }),
  })
}

const MODULE_IDS = new Set(['identity', 'state', 'constraints', 'rules', 'skills'])

function sameOrigin(req) {
  const origin = req.headers.origin
  if (origin === undefined) return true
  const host = req.headers.host
  if (typeof origin !== 'string' || typeof host !== 'string' || host.length === 0) return false
  try { return new URL(origin).host === host } catch { return false }
}

async function readJson(req, maxBytes = 4_096) {
  const type = req.headers['content-type']
  if (typeof type !== 'string' || !type.toLowerCase().startsWith('application/json')) return null
  const chunks = []
  let size = 0
  for await (const part of req) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part)
    size += chunk.length
    if (size > maxBytes) return null
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return body !== null && typeof body === 'object' && !Array.isArray(body) ? body : null
  } catch { return null }
}

export function createModulesHandler({ connection, getModules, setModule } = {}) {
  if (typeof getModules !== 'function' || typeof setModule !== 'function') throw new TypeError('module handler requires getModules and setModule')
  return async function handler(req, res, peer) {
    if (peer === undefined && !authorize(connection, req, res)) return
    const url = new URL(req.url ?? '/', 'http://localhost')
    const match = url.pathname.match(/^\/agent-soul\/modules\/([^/]+)$/)
    if (req.method !== 'POST' || !match) {
      sendJson(res, match ? 405 : 404, { error: match ? 'method-not-allowed' : 'not-found' }, match ? { allow: 'POST' } : {})
      return
    }
    let id
    try { id = decodeURIComponent(match[1]) } catch { id = '' }
    if (!MODULE_IDS.has(id)) {
      sendJson(res, 400, { error: 'invalid-module', message: 'unknown Agent Soul module' })
      return
    }
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: 'cross-origin', message: 'cross-origin module changes are not allowed' })
      return
    }
    const body = await readJson(req)
    if (body === null || typeof body.enabled !== 'boolean') {
      sendJson(res, 400, { error: 'invalid-enabled', message: 'enabled must be a boolean in a JSON object' })
      return
    }
    try {
      setModule(id, body.enabled)
      sendJson(res, 200, { modules: await getModules() })
    } catch {
      sendJson(res, 500, { error: 'internal-error', message: 'module state could not be updated' })
    }
  }
}

export function registerModulesRoute(webServer, connection, getModules, setModule) {
  return webServer.register({
    kind: 'prefix',
    path: `${BASE_PATH}/modules`,
    auth: 'required',
    handler: createModulesHandler({ connection, getModules, setModule }),
  })
}
