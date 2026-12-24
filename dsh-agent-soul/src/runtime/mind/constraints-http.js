import { join } from 'node:path'
import { authorize, readJson, sendJson } from '../common/http.js'
const CONSTRAINT_ID = /^constraint-[0-9a-f-]{12,36}$/

async function writeConstraintToAgents({ fs, globalRoot, getWorkspace, scope, workspaceId, record }) {
    if (!fs || typeof fs.resolve !== 'function' || typeof fs.processPath !== 'function' || typeof fs.contains !== 'function' || typeof fs.stat !== 'function' || typeof fs.readText !== 'function' || typeof fs.writeText !== 'function') {
        throw Object.assign(new Error('AGENTS.md filesystem is unavailable'), { code: 'filesystem-unavailable' })
    }
    const rootPath = scope === 'global' ? globalRoot : getWorkspace?.(workspaceId)?.path
    if (typeof rootPath !== 'string' || rootPath.length === 0) throw Object.assign(new Error('constraint target is unavailable'), { code: 'target-unavailable' })
    const processRoot = typeof fs.processPathFromHostPath === 'function' ? fs.processPathFromHostPath(rootPath) : rootPath
    const root = await fs.resolve(processRoot)
    const target = await fs.resolve(join(fs.processPath(root), 'AGENTS.md'))
    if (!fs.contains(root, target)) throw Object.assign(new Error('AGENTS.md path is outside its root'), { code: 'invalid-agents-path' })
    const info = await fs.stat(target)
    if (info && info.type !== 'file') throw Object.assign(new Error('AGENTS.md is not a file'), { code: 'agents-path-not-file' })
    const content = info ? await fs.readText(target) : ''
    if (Buffer.byteLength(content, 'utf8') > 128 * 1024) throw Object.assign(new Error('AGENTS.md exceeds 128 KiB'), { code: 'agents-document-too-large' })
    const marker = `<!-- dsh-agent-soul-constraint:${record.id} -->`
    if (content.includes(marker)) return
    const separator = content.length === 0 || content.endsWith('\n') ? '' : '\n'
    const block = `${marker}\n- ${record.text.replace(/\s+/g, ' ').trim()}\n<!-- /dsh-agent-soul-constraint:${record.id} -->\n`
    await fs.writeText(target, `${content}${separator}${block}`, info
        ? { kind: 'replaceIfVersion', version: info.version }
        : { kind: 'createIfAbsent' })
}

export function registerConstraintRoute(webServer, connection, memory, registeredWorkspaces, options = {}) {
    return webServer.register({
        kind: 'prefix',
        path: '/agent-soul/constraints',
        auth: 'required',
        handler: async (req, res, peer) => {
            const url = new URL(req.url ?? '/', 'http://localhost');
            if (peer === undefined) {
                if (!authorize(connection, req, res)) return
            }
            if (url.pathname !== '/agent-soul/constraints')
                return sendJson(res, 404, { error: 'not-found' });
            if (req.method === 'GET') {
                const workspaceId = url.searchParams.get('workspaceId') ?? undefined;
                const workspaces = registeredWorkspaces();
                if (workspaceId !== undefined && !workspaces.some(item => item.id === workspaceId)) {
                    return sendJson(res, 404, { error: 'unknown-workspace' });
                }
                const options = workspaces.map(item => {
                    const state = memory.list('workspace', item.id);
                    return {
                        id: item.id,
                        title: item.path.split(/[\\/]/).filter(Boolean).at(-1) || item.id,
                        candidate: state.candidates?.length ?? 0,
                        active: state.active?.length ?? 0,
                        archived: state.archived?.length ?? 0,
                    };
                });
                return sendJson(res, 200, workspaceId === undefined
                    ? { persistent: memory.persistent, workspaces: options, global: memory.list('global') }
                    : { persistent: memory.persistent, workspaces: options, workspaceId, workspace: memory.list('workspace', workspaceId) });
            }
            if (req.method !== 'POST') {
                res.writeHead(405, { allow: 'GET, POST' });
                res.end();
                return;
            }
            const origin = req.headers.origin;
            const host = req.headers.host;
            if (origin !== undefined) {
                try {
                    if (typeof origin !== 'string' || typeof host !== 'string' || new URL(origin).host !== host) {
                return sendJson(res, 403, { error: 'cross-origin' });
                    }
                }
                catch {
                    return sendJson(res, 403, { error: 'cross-origin' });
                }
            }
            try {
                const body = await readJson(req, 16 * 1024);
                if (body === null)
                    return sendJson(res, 400, { error: 'invalid-request' });
                const input = body;
                const scope = input.scope;
                const workspaceId = typeof input.workspaceId === 'string' ? input.workspaceId : undefined;
                const workspaces = registeredWorkspaces();
                if (scope !== 'global' && scope !== 'workspace')
                    return sendJson(res, 400, { error: 'invalid-scope' });
                if (scope === 'workspace' && (workspaceId === undefined || !workspaces.some(item => item.id === workspaceId))) {
                    return sendJson(res, 404, { error: 'unknown-workspace' });
                }
                if (input.action === 'propose') {
                    const candidate = await memory.propose({ scope: scope, workspaceId, text: String(input.text ?? ''), evidence: String(input.evidence ?? '') });
                    return sendJson(res, 200, { candidate, state: memory.list(scope, workspaceId) });
                }
                if (typeof input.id !== 'string')
                    return sendJson(res, 400, { error: 'invalid-id' });
                if (input.action === 'approve' || input.action === 'archive') {
                    if (input.action === 'approve') {
                        const state = memory.list(scope, workspaceId)
                        const record = state.candidates?.find(item => item.id === input.id)
                        if (!record) return sendJson(res, 404, { error: 'not-found' })
                        await writeConstraintToAgents({ ...options, scope, workspaceId, record })
                        await memory.setStatus(scope, workspaceId, input.id, 'archived')
                        return sendJson(res, 200, { record: { ...record, status: 'archived' }, state: memory.list(scope, workspaceId), migratedTo: scope === 'global' ? 'global AGENTS.md' : 'workspace AGENTS.md' })
                    }
                    const record = await memory.setStatus(scope, workspaceId, input.id, 'archived');
                    return sendJson(res, 200, { record, state: memory.list(scope, workspaceId) });
                }
                if (input.action === 'delete') {
                    await memory.deleteArchived(scope, workspaceId, input.id);
                    return sendJson(res, 200, { state: memory.list(scope, workspaceId) });
                }
                return sendJson(res, 400, { error: 'invalid-action' });
            }
            catch (error) {
                const status = error?.code === 'FS_STALE_VERSION' || error?.code === 'FS_NOT_OBSERVED' ? 409
                    : error?.code === 'filesystem-unavailable' || error?.code === 'target-unavailable' ? 503
                    : error?.code === 'invalid-agents-path' ? 403
                    : error?.code === 'agents-path-not-file' || error?.code === 'agents-document-too-large' ? 409
                    : 400;
                const code = error?.code ?? 'invalid-request'
                return sendJson(res, status, { error: code, message: error instanceof Error ? error.message : 'invalid request' });
            }
        },
    });
}
