import { errorStatus, isSameOrigin, readJsonBody, rejectMethod, sendJson } from '../common/http.js'
import { writePolicyForRoot } from '../common/fs-policy.js'
import { join, relative, sep } from 'node:path'

const SKILL_LIMIT = 128 * 1024
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const PROJECT_SKILL_SOURCES = new Set(['project-dsh', 'project-agents'])

/** Capability content remains owned by DSH's native Skill registry and filesystem provider. */
export const capabilityBoundary = Object.freeze({ owner: 'dsh-native-registry', manages: false })

export function canProjectSkills(registry) {
  return typeof registry?.list === 'function'
}

export function projectSkillSummaries(skills) {
  if (!Array.isArray(skills)) return []
  return skills.map(skill => ({
    name: skill.name,
    description: skill.description,
    whenToUse: skill.whenToUse,
    source: skill.source,
    invocation: skill.invocation,
  }))
}

function slashPath(value) {
  return value.split(sep).join('/')
}

function validSkillDocument(content, name) {
  if (typeof content !== 'string' || content.length > SKILL_LIMIT) return false
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)
  if (!match) return false
  const frontmatter = match[1]
  const skillName = /^name:\s*([a-z0-9]+(?:-[a-z0-9]+)*)\s*$/m.exec(frontmatter)?.[1]
  const description = /^description:\s*\S/m.test(frontmatter)
  return skillName === name && description
}

function workspaceFor(registry, id) {
  if (typeof id !== 'string' || !id) return undefined
  return registry?.get?.(id) ?? registry?.list?.().find(workspace => workspace.id === id)
}

async function existingSkillRoots(fs, workspace) {
  const roots = []
  for (const folder of ['.dsh/skills', '.agents/skills']) {
    const target = await fs.resolve(join(workspace.path, folder))
    const info = await fs.stat(target)
    if (info?.type === 'directory' && fs.contains(await fs.resolve(workspace.path), target)) roots.push({ folder, target })
  }
  return roots
}

async function managedFile(fs, workspace, relativeFile) {
  if (typeof relativeFile !== 'string' || relativeFile.includes('\\') || relativeFile.startsWith('/')) return undefined
  const parts = relativeFile.split('/')
  if (parts.length !== 4 || !['.dsh', '.agents'].includes(parts[0]) || parts[1] !== 'skills'
    || !SKILL_NAME.test(parts[2]) || parts[3] !== 'SKILL.md') return undefined
  const rootFolder = `${parts[0]}/${parts[1]}`
  const root = await fs.resolve(join(workspace.path, rootFolder))
  const rootInfo = await fs.stat(root)
  if (!rootInfo || rootInfo.type !== 'directory') return undefined
  const rootDirectory = await fs.resolve(join(workspace.path, relativeFile.slice(0, relativeFile.lastIndexOf('/'))))
  const directoryInfo = await fs.stat(rootDirectory)
  if (!directoryInfo || directoryInfo.type !== 'directory' || !fs.contains(root, rootDirectory)) return undefined
  const target = await fs.resolve(join(workspace.path, relativeFile))
  if (!fs.contains(root, target)) return undefined
  return { root, target, name: parts[2], directory: rootDirectory }
}

async function listNativeSkills(skills, agentPresets, lookup = {}) {
  let lease
  try {
    if (typeof agentPresets?.acquireScope === 'function') {
      try { lease = await agentPresets.acquireScope() } catch {}
    }
    return await skills.list({ ...lookup, ...(lease?.key ? { scope: lease.key } : {}) })
  } finally {
    if (lease?.[Symbol.asyncDispose]) await lease[Symbol.asyncDispose]().catch(() => {})
  }
}

async function nativeWorkspaceSkills(skills, fs, workspace, agentPresets) {
  const native = await listNativeSkills(skills, agentPresets, { cwd: workspace.path })
  const workspaceTarget = await fs.resolve(workspace.path)
  const result = []
  for (const summary of native) {
    if (!PROJECT_SKILL_SOURCES.has(summary.source) || !summary.path) continue
    let target
    try { target = await fs.resolve(summary.path, { cwd: workspace.path }) } catch { continue }
    if (!fs.contains(workspaceTarget, target)) continue
    const file = slashPath(relative(workspaceTarget.displayPath, target.displayPath))
    const managed = await managedFile(fs, workspace, file)
    if (!managed) continue
    const info = await fs.stat(managed.target)
    result.push({
      name: summary.name,
      description: summary.description,
      whenToUse: summary.whenToUse,
      source: summary.source,
      file,
      version: info?.type === 'file' ? info.version : undefined,
    })
  }
  return result
}

/** Native project Skill projection and guarded edits; all route operations keep DSH's public registry/filesystem as the source. */
export function createCapabilityHandler({ connection, skills, workspaceRegistry, fs, agentPresets }) {
  if (typeof connection?.admit !== 'function') throw new TypeError('createCapabilityHandler requires the DSH connection admission service')
  if (!skills || !fs || !workspaceRegistry) throw new TypeError('createCapabilityHandler requires skills, workspaceRegistry, and fs')
  return async (request, response, peer) => {
    const url = new URL(request.url, 'http://localhost')
    if (url.pathname !== '/agent-soul/skills') return sendJson(response, 404, { error: 'not-found' })
    let admission
    try { admission = peer ? { peer } : connection?.admit?.(request) }
    catch { return sendJson(response, 401, { error: 'unauthorized' }) }
    if (admission?.rejection) return sendJson(response, admission.rejection, { error: 'unauthorized' })
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(request.method)) return rejectMethod(response, 'GET, POST, PUT, DELETE')
    if (request.method !== 'GET' && !isSameOrigin(request)) return sendJson(response, 403, { error: 'cross-origin' })

    try {
      const body = request.method === 'GET' ? {} : await readJsonBody(request, { maxBytes: SKILL_LIMIT + 4096 })
      if (request.method === 'GET' && !url.searchParams.has('workspaceId') && !url.searchParams.has('file')) {
        const listed = await listNativeSkills(skills, agentPresets)
        return sendJson(response, 200, {
          skills: projectSkillSummaries(Array.isArray(listed) ? listed.filter(skill => !PROJECT_SKILL_SOURCES.has(skill.source)) : []),
        })
      }
      const workspaceId = request.method === 'GET' ? url.searchParams.get('workspaceId') : body.workspaceId
      const workspace = workspaceFor(workspaceRegistry, workspaceId)
      if (!workspace?.path) return sendJson(response, 404, { error: 'workspace-not-found' })
      if (request.method === 'GET' && !url.searchParams.has('file')) {
        return sendJson(response, 200, { workspaceId, skills: await nativeWorkspaceSkills(skills, fs, workspace, agentPresets) })
      }
      const file = request.method === 'GET' ? url.searchParams.get('file') : body.file
      if (request.method === 'POST') {
        if (typeof body.name !== 'string' || !SKILL_NAME.test(body.name) || !validSkillDocument(body.content, body.name)) {
          return sendJson(response, 400, { error: 'invalid-skill' })
        }
        const roots = await existingSkillRoots(fs, workspace)
        const rootChoice = body.root === '.agents/skills' ? '.agents/skills' : '.dsh/skills'
        const root = roots.find(item => item.folder === rootChoice)
        if (!root) return sendJson(response, 503, { error: 'skill-directory-unavailable' })
        const directory = await fs.resolve(join(workspace.path, rootChoice, body.name))
        const directoryInfo = await fs.stat(directory)
        if (!directoryInfo || directoryInfo.type !== 'directory' || !fs.contains(root.target, directory)) {
          return sendJson(response, 503, { error: 'skill-directory-unavailable' })
        }
        const target = await fs.resolve(join(directory.displayPath, 'SKILL.md'))
        if (!fs.contains(root.target, target)) return sendJson(response, 400, { error: 'invalid-skill-path' })
        const outcome = await fs.writeText(target, body.content, { kind: 'createIfAbsent' }, undefined, writePolicyForRoot(root.target.displayPath))
        return sendJson(response, 201, { skill: { name: body.name, file: `${rootChoice}/${body.name}/SKILL.md`, content: body.content, version: outcome.version } })
      }

      const managed = await managedFile(fs, workspace, file)
      if (!managed) return sendJson(response, 400, { error: 'invalid-skill-path' })
      const info = await fs.stat(managed.target)
      if (request.method === 'GET') {
        if (!info || info.type !== 'file') return sendJson(response, 404, { error: 'skill-not-found' })
        const content = await fs.readText(managed.target)
        return sendJson(response, 200, { skill: { name: managed.name, file, content, version: info.version } })
      }
      if (!info || info.type !== 'file' || typeof body.version !== 'string' || body.version !== info.version) {
        return sendJson(response, 409, { error: 'stale-version' })
      }
      if (request.method === 'PUT') {
        if (!validSkillDocument(body.content, managed.name)) return sendJson(response, 400, { error: 'invalid-skill' })
        const outcome = await fs.writeText(managed.target, body.content, { kind: 'replaceIfVersion', version: body.version }, undefined, writePolicyForRoot(managed.root.displayPath))
        return sendJson(response, 200, { skill: { name: managed.name, file, content: body.content, version: outcome.version } })
      }
      await fs.deleteFile(managed.target, { version: body.version }, undefined, writePolicyForRoot(managed.root.displayPath))
      return sendJson(response, 200, { deleted: true, file })
    } catch (error) {
      const status = errorStatus(error)
      return sendJson(response, status, { error: status === 500 ? 'internal-error' : error.message })
    }
  }
}

export function registerCapabilityRoutes(webServer, connection, options) {
  return webServer.register({ kind: 'prefix', path: '/agent-soul/skills', handler: createCapabilityHandler({ connection, ...options }) })
}
