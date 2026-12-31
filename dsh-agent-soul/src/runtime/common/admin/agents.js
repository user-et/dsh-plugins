import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { errorStatus, isSameOrigin, readJsonBody, rejectMethod, sendJson } from '../http.js'
import { writePolicyForRoot } from '../fs-policy.js'

const MAX_DOCUMENT_CHARS = 12_000

export function resolveGlobalAgentsRoot(env = process.env, home = homedir()) {
  const configured = env.DSH_HOME?.trim()
  const root = configured || join(home, '.dsh')
  return resolve(root.startsWith('~') ? join(home, root.slice(1).replace(/^[\\/]/, '')) : root)
}

export async function readAgentsDocument(fs, path, { scope, workspaceId, maxChars = MAX_DOCUMENT_CHARS } = {}) {
  const target = await fs.resolve(path)
  const info = await fs.stat(target)
  if (!info) return { scope, ...(workspaceId ? { workspaceId } : {}), path: target.displayPath, exists: false, content: '', version: undefined, truncated: false }
  if (info.type !== 'file') throw Object.assign(new Error('agents-path-not-file'), { status: 400 })
  const content = await fs.readText(target)
  return {
    scope,
    ...(workspaceId ? { workspaceId } : {}),
    path: target.displayPath,
    exists: true,
    content: content.slice(0, maxChars),
    version: info.version,
    truncated: content.length > maxChars,
  }
}

function selectedDocument({ scope, workspaceId, workspaceRegistry, globalRoot }) {
  if (scope === 'global') return { path: join(globalRoot, 'AGENTS.md'), scope }
  if (scope !== 'workspace' || typeof workspaceId !== 'string' || !workspaceId) {
    throw Object.assign(new Error('invalid-scope'), { status: 400 })
  }
  const workspace = workspaceRegistry?.get?.(workspaceId)
    ?? workspaceRegistry?.list?.().find(item => item.id === workspaceId)
  if (!workspace?.path) throw Object.assign(new Error('workspace-not-found'), { status: 404 })
  return { path: join(workspace.path, 'AGENTS.md'), scope, workspaceId }
}

export function createAgentsDocumentHandler({ connection, fs, workspaceRegistry, globalRoot = resolveGlobalAgentsRoot() }) {
  if (typeof connection?.admit !== 'function') throw new TypeError('createAgentsDocumentHandler requires the DSH connection admission service')
  if (!fs) throw new TypeError('createAgentsDocumentHandler requires the DSH FileSystem service')
  return async (request, response, peer) => {
    const url = new URL(request.url, 'http://localhost')
    if (url.pathname !== '/agent-soul/agents') return sendJson(response, 404, { error: 'not-found' })
    const admission = peer ? { peer } : connection?.admit?.(request)
    if (admission?.rejection) return sendJson(response, admission.rejection, { error: 'unauthorized' })
    if (request.method !== 'GET' && request.method !== 'PUT') return rejectMethod(response, 'GET, PUT')
    if (request.method === 'PUT' && !isSameOrigin(request)) return sendJson(response, 403, { error: 'cross-origin' })

    try {
      const body = request.method === 'PUT' ? await readJsonBody(request, { maxBytes: 64 * 1024 }) : {}
      const selection = selectedDocument({
        scope: request.method === 'GET' ? url.searchParams.get('scope') : body.scope,
        workspaceId: request.method === 'GET' ? url.searchParams.get('workspaceId') : body.workspaceId,
        workspaceRegistry,
        globalRoot,
      })
      const rootPath = selection.scope === 'global' ? globalRoot : dirname(selection.path)
      const root = await fs.resolve(rootPath)
      const rootInfo = await fs.stat(root)
      if (!rootInfo || rootInfo.type !== 'directory') return sendJson(response, 404, { error: 'agents-directory-unavailable' })
      const target = await fs.resolve(selection.path)
      if (!fs.contains(root, target)) return sendJson(response, 403, { error: 'invalid-agents-path' })
      const current = await fs.stat(target)
      if (current && current.type !== 'file') return sendJson(response, 400, { error: 'agents-path-not-file' })

      if (request.method === 'GET') {
        const document = current
          ? await readAgentsDocument(fs, selection.path, selection)
          : { ...selection, path: target.displayPath, exists: false, content: '', version: undefined, truncated: false }
        return sendJson(response, 200, { document })
      }

      if (current) {
        // UTF-8 byte length is never smaller than the corresponding UTF-16
        // code-unit length, so a larger stat size proves this editor's
        // character window is incomplete. When a provider omits size, read
        // and measure before allowing a replacement.
        if (typeof current.size === 'number' && current.size > MAX_DOCUMENT_CHARS) {
          return sendJson(response, 413, { error: 'document-too-large-edit-unavailable' })
        }
        if (typeof current.size !== 'number' && (await fs.readText(target)).length > MAX_DOCUMENT_CHARS) {
          return sendJson(response, 413, { error: 'document-too-large-edit-unavailable' })
        }
      }
      if (typeof body.content !== 'string' || body.content.length > MAX_DOCUMENT_CHARS) {
        return sendJson(response, 400, { error: 'invalid-content' })
      }
      if (current && (typeof body.version !== 'string' || body.version !== current.version)) {
        return sendJson(response, 409, { error: 'stale-version' })
      }
      if (!current && body.version !== undefined) return sendJson(response, 409, { error: 'stale-version' })
      const outcome = await fs.writeText(target, body.content, current
        ? { kind: 'replaceIfVersion', version: body.version }
        : { kind: 'createIfAbsent' }, undefined, writePolicyForRoot(root.displayPath))
      return sendJson(response, current ? 200 : 201, {
        document: {
          ...selection,
          path: target.displayPath,
          exists: true,
          content: body.content,
          version: outcome.version,
          truncated: false,
        },
      })
    } catch (error) {
      const status = errorStatus(error)
      return sendJson(response, status, { error: status === 500 ? 'internal-error' : error.message })
    }
  }
}

export function createAgentsAdapter({ fs, workspaceRegistry, globalRoot = resolveGlobalAgentsRoot() } = {}) {
  if (!fs) throw new TypeError('createAgentsAdapter requires the DSH FileSystem service')
  const documentTarget = async (scope, workspaceId) => {
    const selection = selectedDocument({ scope, workspaceId, workspaceRegistry, globalRoot })
    const rootPath = selection.scope === 'global' ? globalRoot : dirname(selection.path)
    const root = await fs.resolve(rootPath)
    const rootInfo = await fs.stat(root)
    if (!rootInfo || rootInfo.type !== 'directory') throw Object.assign(new Error('agents-directory-unavailable'), { status: 404 })
    const target = await fs.resolve(selection.path)
    if (!fs.contains(root, target)) throw Object.assign(new Error('invalid-agents-path'), { status: 403 })
    const current = await fs.stat(target)
    if (current && current.type !== 'file') throw Object.assign(new Error('agents-path-not-file'), { status: 400 })
    return { target, current, root }
  }
  return {
    safe: true,
    async readVersioned(scope, workspaceId) {
      const { target, current } = await documentTarget(scope, workspaceId)
      return {
        content: current ? await fs.readText(target) : '',
        version: current?.version,
      }
    },
    async writeCAS(scope, workspaceId, content, version) {
      if (typeof content !== 'string' || content.length > MAX_DOCUMENT_CHARS) {
        throw Object.assign(new Error('invalid-content-or-too-large'), { status: content?.length > MAX_DOCUMENT_CHARS ? 413 : 400 })
      }
      const { target, current, root } = await documentTarget(scope, workspaceId)
      const policy = writePolicyForRoot(root.displayPath)
      if (current) {
        if (typeof version !== 'string' || version !== current.version) throw Object.assign(new Error('stale-version'), { status: 409 })
        return fs.writeText(target, content, { kind: 'replaceIfVersion', version }, undefined, policy)
      }
      if (version !== undefined) throw Object.assign(new Error('stale-version'), { status: 409 })
      return fs.writeText(target, content, { kind: 'createIfAbsent' }, undefined, policy)
    },
  }
}

export function registerAgentsRoute(webServer, connection, options) {
  return webServer.register({
    path: '/agent-soul/agents',
    handler: createAgentsDocumentHandler({ connection, ...options }),
  })
}
