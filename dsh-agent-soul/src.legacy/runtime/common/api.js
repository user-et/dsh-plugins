import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { authorize, readJson, sameOrigin, sendJson } from './http.js'
import { isModuleId } from './modules.js'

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

const AGENTS_CONTENT_LIMIT = 12_000
const AGENTS_DOCUMENT_LIMIT = 128 * 1024

export function resolveGlobalAgentsRoot(env = process.env) {
  if (typeof env.DSH_HOME === 'string' && env.DSH_HOME.length > 0) return env.DSH_HOME
  const profileRoot = env.USERPROFILE || env.HOME
  return profileRoot ? join(profileRoot, '.dsh') : null
}

export function projectAgentsDocument({ scope, workspaceId, title, path, content } = {}) {
  const boundedContent = typeof content === 'string' ? content.slice(0, AGENTS_CONTENT_LIMIT) : ''
  return {
    scope: scope === 'workspace' ? 'workspace' : 'global',
    ...(scope === 'workspace' && typeof workspaceId === 'string' ? { workspaceId } : {}),
    title: typeof title === 'string' && title.length > 0 ? title.slice(0, 200) : 'AGENTS.md',
    path: typeof path === 'string' ? path.slice(0, 1_000) : '',
    content: boundedContent,
    truncated: typeof content === 'string' && content.length > boundedContent.length,
  }
}

export function projectGovernanceEvidence({ rules = [], constraints = [], evidenceGroups = [] } = {}) {
  const evidence = []
  for (const rule of Array.isArray(rules) ? rules : []) {
    for (const item of Array.isArray(rule?.evidence) ? rule.evidence : []) {
      if (!item || typeof item.text !== 'string' || item.text.length === 0) continue
      evidence.push({
        source: typeof rule.id === 'string' ? rule.id : 'rule',
        title: typeof rule.title === 'string' ? rule.title.slice(0, 200) : 'Rule evidence',
        kind: typeof item.kind === 'string' ? item.kind : 'rule',
        text: item.text.slice(0, 1_000),
        ...(typeof item.at === 'string' ? { at: item.at } : {}),
        ...(typeof item.sessionId === 'string' ? { sessionId: item.sessionId.slice(0, 200) } : {}),
        ...(typeof item.cwd === 'string' ? { cwd: item.cwd.slice(0, 1_000) } : {}),
      })
    }
  }
  for (const group of Array.isArray(evidenceGroups) ? evidenceGroups : []) {
    if (!group || typeof group.id !== 'string' || typeof group.text !== 'string') continue
    evidence.push({
      id: group.id,
      source: group.id,
      title: group.kind === 'user-correction' ? 'User correction' : group.kind === 'tool-failure' ? 'Tool failure' : 'Evidence',
      kind: group.kind,
      text: group.text.slice(0, 1_000),
      ...(group.textMissing === true ? { textMissing: true } : {}),
      scope: group.scope === 'workspace' ? 'workspace' : 'global',
      ...(group.scope === 'workspace' && typeof group.workspaceId === 'string' ? { workspaceId: group.workspaceId } : {}),
      occurrences: Number.isSafeInteger(group.occurrences) ? group.occurrences : 1,
      sources: (Array.isArray(group.sources) ? group.sources : []).map(item => ({
        at: item?.at,
        ...(typeof item?.sessionId === 'string' ? { sessionId: item.sessionId.slice(0, 200) } : {}),
         ...(typeof item?.cwd === 'string' ? { cwd: item.cwd.slice(0, 1_000) } : {}),
         ...(typeof item?.tool === 'string' ? { tool: item.tool.slice(0, 200) } : {}),
         ...(item?.missing === true ? { missing: true } : {}),
      })),
    })
  }
  for (const constraint of Array.isArray(constraints) ? constraints : []) {
    for (const text of Array.isArray(constraint?.evidence) ? constraint.evidence : []) {
      if (typeof text !== 'string' || text.length === 0) continue
      evidence.push({
        source: typeof constraint.id === 'string' ? constraint.id : 'constraint',
        title: typeof constraint.text === 'string' ? constraint.text.slice(0, 200) : 'Constraint evidence',
        kind: 'constraint',
        text: text.slice(0, 1_000),
      })
    }
  }
  return evidence
}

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

export function findWorkspaceForPath(cwd, workspaces) {
  if (typeof cwd !== 'string' || cwd.length === 0 || !Array.isArray(workspaces)) return undefined
  let target
  try { target = resolve(cwd) } catch { return undefined }
  return workspaces.find(workspace => {
    if (typeof workspace?.path !== 'string') return false
    try {
      const relativePath = relative(resolve(workspace.path), target)
      return relativePath === '' || (!isAbsolute(relativePath) && relativePath !== '..' && !relativePath.startsWith(`..${sep}`))
    } catch { return false }
  })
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
    if (!isModuleId(id)) {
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

const SKILL_ROOT = ['.agents', 'skills']
const SKILL_LIMIT = 128 * 1024
const SKILL_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/

function skillFileParts(file) {
  if (typeof file !== 'string' || file.length > 120) return null
  const flat = file.match(/^([a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?)\.md$/)
  if (flat) return [flat[0]]
  const directory = file.match(/^([a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?)\/SKILL\.md$/)
  return directory ? [directory[1], 'SKILL.md'] : null
}

function validSkillContent(content, expectedName) {
  if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > SKILL_LIMIT) return false
  const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!frontmatter) return false
  const name = frontmatter[1].match(/^name:\s*([a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?)\s*$/m)?.[1]
  const description = frontmatter[1].match(/^description:\s*(?:"([^"]*)"|'([^']*)'|(.+))\s*$/m)
  return name === expectedName && Boolean(description?.slice(1).some(value => typeof value === 'string' && value.trim().length > 0))
}

function skillNameFromFile(file) {
  const parts = skillFileParts(file)
  if (!parts) return null
  return parts.length === 1 ? parts[0].slice(0, -3) : parts[0]
}

function isFsStale(error) {
  return error?.code === 'FS_STALE_VERSION' || error?.code === 'FS_NOT_OBSERVED'
}

function validDocumentContent(content) {
  return typeof content === 'string' && Buffer.byteLength(content, 'utf8') <= AGENTS_DOCUMENT_LIMIT
}

export function createAgentsDocumentHandler({ connection, fs, getWorkspace, globalRoot } = {}) {
  if (typeof getWorkspace !== 'function') throw new TypeError('AGENTS document handler requires getWorkspace')

  async function targetFor(scope, workspaceId) {
    let rootPath
    let title
    if (scope === 'global') {
      if (typeof globalRoot !== 'string' || globalRoot.length === 0) return { error: 'agents-root-unavailable', status: 503 }
      rootPath = globalRoot
      title = 'Global AGENTS.md'
    } else if (scope === 'workspace' && typeof workspaceId === 'string' && workspaceId.length > 0 && workspaceId.length <= 200) {
      let workspace
      try { workspace = getWorkspace(workspaceId) } catch { workspace = undefined }
      if (!workspace || typeof workspace.path !== 'string') return { error: 'workspace-not-found', status: 404 }
      rootPath = workspace.path
      title = `${workspace.title || workspace.id} / AGENTS.md`
    } else {
      return { error: 'invalid-scope', status: 400 }
    }

    let processRoot = rootPath
    if (typeof fs?.processPathFromHostPath === 'function') processRoot = fs.processPathFromHostPath(rootPath)
    if (typeof processRoot !== 'string' || processRoot.length === 0) return { error: 'filesystem-unavailable', status: 503 }
    const root = await fs.resolve(processRoot)
    const target = await fs.resolve(join(fs.processPath(root), 'AGENTS.md'))
    if (!fs.contains(root, target)) return { error: 'invalid-agents-path', status: 403 }
    return { root, target, scope, workspaceId: scope === 'workspace' ? workspaceId : undefined, title, path: fs.processPath(target) }
  }

  function responseDocument(target, content, info) {
    return {
      scope: target.scope,
      ...(target.workspaceId ? { workspaceId: target.workspaceId } : {}),
      title: target.title,
      path: target.path,
      exists: info?.type === 'file',
      version: info?.type === 'file' && typeof info.version === 'string' ? info.version : null,
      content: info?.type === 'file' ? content : '',
    }
  }

  return async function handler(req, res, peer) {
    if (peer === undefined && !authorize(connection, req, res)) return
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname !== `${BASE_PATH}/agents`) {
      sendJson(res, 404, { error: 'not-found' })
      return
    }
    if (!['GET', 'PUT', 'DELETE'].includes(req.method)) {
      sendJson(res, 405, { error: 'method-not-allowed' }, { allow: 'GET, PUT, DELETE' })
      return
    }
    if (req.method !== 'GET' && !sameOrigin(req)) {
      sendJson(res, 403, { error: 'cross-origin', message: 'cross-origin AGENTS.md changes are not allowed' })
      return
    }
    if (!fs || typeof fs.resolve !== 'function' || typeof fs.processPath !== 'function' || typeof fs.contains !== 'function' || typeof fs.stat !== 'function' || typeof fs.readText !== 'function' || typeof fs.writeText !== 'function' || typeof fs.deleteFile !== 'function') {
      sendJson(res, 503, { error: 'filesystem-unavailable' })
      return
    }

    const body = req.method === 'GET' ? null : await readJson(req, AGENTS_DOCUMENT_LIMIT + 4_096)
    if (req.method !== 'GET' && body === null) {
      sendJson(res, 400, { error: 'invalid-body', message: 'a bounded JSON object is required' })
      return
    }
    const scope = req.method === 'GET' ? url.searchParams.get('scope') : body.scope
    const workspaceId = req.method === 'GET' ? url.searchParams.get('workspaceId') : body.workspaceId

    try {
      const target = await targetFor(scope, workspaceId)
      if (target.error) {
        sendJson(res, target.status, { error: target.error })
        return
      }
      const info = await fs.stat(target.target)
      if (info && info.type !== 'file') {
        sendJson(res, 409, { error: 'agents-path-not-file' })
        return
      }
      if (req.method === 'GET') {
        if (!info) {
          sendJson(res, 200, { document: responseDocument(target, '', info) })
          return
        }
        const content = await fs.readText(target.target)
        if (!validDocumentContent(content)) {
          sendJson(res, 413, { error: 'agents-document-too-large', message: 'AGENTS.md exceeds 128 KiB' })
          return
        }
        sendJson(res, 200, { document: responseDocument(target, content, info) })
        return
      }

      if (typeof body.version !== 'undefined' && typeof body.version !== 'string') {
        sendJson(res, 400, { error: 'invalid-version' })
        return
      }
      if (req.method === 'PUT') {
        if (!validDocumentContent(body.content)) {
          sendJson(res, 400, { error: 'invalid-document', message: 'content must be a string at most 128 KiB' })
          return
        }
        if ((info?.type === 'file' && body.version !== info.version) || (!info && body.version !== undefined)) {
          sendJson(res, 409, { error: 'stale-agents-document', message: 'reload AGENTS.md before changing it' })
          return
        }
        const operation = info?.type === 'file' ? 'replaceIfVersion' : 'createIfAbsent'
        const outcome = await fs.writeText(target.target, body.content, operation === 'replaceIfVersion' ? { kind: operation, version: info.version } : { kind: operation })
        sendJson(res, info ? 200 : 201, { document: responseDocument(target, body.content, { type: 'file', version: outcome.version }) })
        return
      }

      if (!info || body.version !== info.version) {
        sendJson(res, 409, { error: 'stale-agents-document', message: 'reload AGENTS.md before deleting it' })
        return
      }
      await fs.deleteFile(target.target, { version: info.version })
      sendJson(res, 200, { deleted: true, scope: target.scope, ...(target.workspaceId ? { workspaceId: target.workspaceId } : {}) })
    } catch (error) {
      if (isFsStale(error)) {
        sendJson(res, 409, { error: 'stale-agents-document', message: 'reload AGENTS.md before changing it' })
        return
      }
      if (error?.code === 'FS_OUTSIDE_WORKSPACE') {
        sendJson(res, 403, { error: 'invalid-agents-path' })
        return
      }
      sendJson(res, 500, { error: 'internal-error', message: 'AGENTS.md could not be managed' })
    }
  }
}

export function registerAgentsDocumentRoute(webServer, connection, fs, globalRoot, getWorkspace) {
  return webServer.register({
    kind: 'prefix',
    path: `${BASE_PATH}/agents`,
    auth: 'required',
    handler: createAgentsDocumentHandler({ connection, fs, globalRoot, getWorkspace }),
  })
}

export function createWorkspaceSkillsHandler({ connection, fs, getWorkspace } = {}) {
  if (typeof getWorkspace !== 'function') throw new TypeError('workspace Skill handler requires getWorkspace')

  async function rootFor(workspace) {
    let workspacePath = workspace.path
    if (typeof fs?.processPathFromHostPath === 'function') {
      workspacePath = fs.processPathFromHostPath(workspacePath)
      if (typeof workspacePath !== 'string' || workspacePath.length === 0) throw new Error('workspace is not accessible to filesystem provider')
    }
    const workspaceRoot = await fs.resolve(workspacePath)
    const root = await fs.resolve(join(fs.processPath(workspaceRoot), ...SKILL_ROOT))
    if (!fs.contains(workspaceRoot, root)) throw Object.assign(new Error('Skill directory escapes registered workspace'), { code: 'FS_OUTSIDE_WORKSPACE' })
    const info = await fs.stat(root)
    if (info && info.type !== 'directory') throw new Error('Skill directory is not a directory')
    return { root, info }
  }

  async function entriesFor(root) {
    if (!root) return []
    const entries = []
    for (const child of await fs.listDir(root)) {
      if (child.type === 'file') {
        const file = child.name
        const name = skillNameFromFile(file)
        if (!name || !fs.contains(root, child.target)) continue
        const info = await fs.stat(child.target)
        if (info?.type === 'file' && typeof info.size === 'number' && info.size <= SKILL_LIMIT) {
          entries.push({ file, name, size: info.size, version: info.version, target: child.target })
        }
        continue
      }
      if (child.type !== 'directory' || !SKILL_SLUG.test(child.name) || !fs.contains(root, child.target)) continue
      for (const nested of await fs.listDir(child.target)) {
        if (nested.name !== 'SKILL.md' || nested.type !== 'file' || !fs.contains(root, nested.target) || !fs.contains(child.target, nested.target)) continue
        const info = await fs.stat(nested.target)
        if (info?.type === 'file' && typeof info.size === 'number' && info.size <= SKILL_LIMIT) {
          entries.push({ file: `${child.name}/SKILL.md`, name: child.name, size: info.size, version: info.version, target: nested.target })
        }
      }
    }
    return entries.sort((left, right) => left.file.localeCompare(right.file))
  }

  async function readSkill(root, file) {
    const entry = (await entriesFor(root)).find(item => item.file === file)
    if (!entry) return undefined
    const content = await fs.readText(entry.target)
    if (Buffer.byteLength(content, 'utf8') > SKILL_LIMIT) return undefined
    return { file: entry.file, name: entry.name, content, size: entry.size, version: entry.version }
  }

  return async function handler(req, res, peer) {
    if (peer === undefined && !authorize(connection, req, res)) return
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname !== `${BASE_PATH}/skills`) {
      sendJson(res, 404, { error: 'not-found' })
      return
    }

    const method = req.method
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) {
      sendJson(res, 405, { error: 'method-not-allowed' }, { allow: 'GET, POST, PUT, DELETE' })
      return
    }
    if (method !== 'GET' && !sameOrigin(req)) {
      sendJson(res, 403, { error: 'cross-origin', message: 'cross-origin Skill changes are not allowed' })
      return
    }

    const body = method === 'GET' ? null : await readJson(req, SKILL_LIMIT + 4_096)
    if (method !== 'GET' && body === null) {
      sendJson(res, 400, { error: 'invalid-body', message: 'a bounded JSON object is required' })
      return
    }
    const workspaceId = method === 'GET' ? url.searchParams.get('workspaceId') : body.workspaceId
    if (typeof workspaceId !== 'string' || workspaceId.length === 0 || workspaceId.length > 200) {
      sendJson(res, 400, { error: 'invalid-workspace', message: 'workspaceId is required' })
      return
    }
    let workspace
    try { workspace = getWorkspace(workspaceId) } catch { workspace = undefined }
    if (!workspace || typeof workspace.path !== 'string') {
      sendJson(res, 404, { error: 'workspace-not-found' })
      return
    }
    if (!fs || typeof fs.resolve !== 'function' || typeof fs.processPath !== 'function' || typeof fs.contains !== 'function' || typeof fs.stat !== 'function' || typeof fs.listDir !== 'function') {
      sendJson(res, 503, { error: 'filesystem-unavailable' })
      return
    }

    try {
      const { root, info } = await rootFor(workspace)
      const skillsPathExists = info?.type === 'directory'
      if (method === 'GET') {
        const file = url.searchParams.get('file')
        if (file !== null) {
          if (!skillFileParts(file)) {
            sendJson(res, 400, { error: 'invalid-file' })
            return
          }
          const skill = skillsPathExists ? await readSkill(root, file) : undefined
          sendJson(res, skill ? 200 : 404, skill ? { skill } : { error: 'skill-not-found' })
          return
        }
        sendJson(res, 200, { skills: skillsPathExists ? (await entriesFor(root)).map(({ file, name, size, version }) => ({ file, name, size, version })) : [] })
        return
      }

      if (method === 'POST') {
        if (!skillsPathExists) {
          sendJson(res, 409, { error: 'skills-directory-unavailable', message: 'create .agents/skills in the workspace before adding a Skill' })
          return
        }
        const { name, content } = body
        if (typeof name !== 'string' || !SKILL_SLUG.test(name) || !validSkillContent(content, name)) {
          sendJson(res, 400, { error: 'invalid-skill', message: 'name and Skill frontmatter must match, and content must be at most 128 KiB' })
          return
        }
        const file = `${name}.md`
        if ((await entriesFor(root)).some(item => item.file === file)) {
          sendJson(res, 409, { error: 'skill-exists' })
          return
        }
        const destination = await fs.resolve(join(fs.processPath(root), file))
        if (!fs.contains(root, destination)) {
          sendJson(res, 400, { error: 'invalid-file' })
          return
        }
        const outcome = await fs.writeText(destination, content, { kind: 'createIfAbsent' })
        sendJson(res, 201, { skill: { file, name, content, size: Buffer.byteLength(content, 'utf8'), version: outcome.version } })
        return
      }

      const file = body.file
      const name = skillNameFromFile(file)
      if (!name) {
        sendJson(res, 400, { error: 'invalid-file' })
        return
      }
      const entry = skillsPathExists ? (await entriesFor(root)).find(item => item.file === file) : undefined
      if (!entry) {
        sendJson(res, 404, { error: 'skill-not-found' })
        return
      }
      if (typeof body.version !== 'string' || body.version !== entry.version) {
        sendJson(res, 409, { error: 'stale-skill', message: 'reload the Skill before changing it' })
        return
      }
      if (method === 'PUT') {
        if (!validSkillContent(body.content, name)) {
          sendJson(res, 400, { error: 'invalid-skill', message: 'Skill frontmatter name must match its file and content must be at most 128 KiB' })
          return
        }
        const outcome = await fs.writeText(entry.target, body.content, { kind: 'replaceIfVersion', version: entry.version })
        sendJson(res, 200, { skill: { file, name, content: body.content, size: Buffer.byteLength(body.content, 'utf8'), version: outcome.version } })
        return
      }
      await fs.deleteFile(entry.target, { version: entry.version })
      sendJson(res, 200, { deleted: file })
    } catch (error) {
      if (error?.code === 'FS_OUTSIDE_WORKSPACE') {
        sendJson(res, 403, { error: 'invalid-skills-directory' })
        return
      }
      if (isFsStale(error)) {
        sendJson(res, 409, { error: 'stale-skill', message: 'reload the Skill before changing it' })
        return
      }
      sendJson(res, 500, { error: 'internal-error', message: 'workspace Skills could not be managed' })
    }
  }
}

export function registerWorkspaceSkillsRoute(webServer, connection, fs, getWorkspace) {
  return webServer.register({
    kind: 'prefix',
    path: `${BASE_PATH}/skills`,
    auth: 'required',
    handler: createWorkspaceSkillsHandler({ connection, fs, getWorkspace }),
  })
}
