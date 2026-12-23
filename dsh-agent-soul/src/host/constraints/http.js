import { ConstraintMemoryError } from '../../infrastructure/constraints/memory.js';
export function registerConstraintRoute(webServer, connection, memory, registeredWorkspaces) {
    return webServer.register({
        kind: 'prefix',
        path: '/agent-soul/constraints',
        auth: 'required',
        handler: async (req, res, peer) => {
            const url = new URL(req.url ?? '/', 'http://localhost');
            const send = (status, body) => {
                if (res.headersSent || res.writableEnded)
                    return;
                res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
                res.end(JSON.stringify(body));
            };
            if (peer === undefined) {
                try {
                    const rejection = connection.admit({ headers: req.headers })?.rejection;
                    if (rejection !== undefined)
                        return send(rejection, { error: 'unauthorized' });
                }
                catch {
                    return send(401, { error: 'unauthorized' });
                }
            }
            if (url.pathname !== '/agent-soul/constraints')
                return send(404, { error: 'not-found' });
            if (req.method === 'GET') {
                const workspaceId = url.searchParams.get('workspaceId') ?? undefined;
                const workspaces = registeredWorkspaces();
                if (workspaceId !== undefined && !workspaces.some(item => item.id === workspaceId)) {
                    return send(404, { error: 'unknown-workspace' });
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
                return send(200, workspaceId === undefined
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
                        return send(403, { error: 'cross-origin' });
                    }
                }
                catch {
                    return send(403, { error: 'cross-origin' });
                }
            }
            try {
                const chunks = [];
                let size = 0;
                for await (const chunk of req) {
                    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                    size += buffer.length;
                    if (size > 16 * 1024)
                        return send(413, { error: 'body-too-large' });
                    chunks.push(buffer);
                }
                const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                if (typeof body !== 'object' || body === null || Array.isArray(body))
                    return send(400, { error: 'invalid-request' });
                const input = body;
                const scope = input.scope;
                const workspaceId = typeof input.workspaceId === 'string' ? input.workspaceId : undefined;
                const workspaces = registeredWorkspaces();
                if (scope !== 'global' && scope !== 'workspace')
                    return send(400, { error: 'invalid-scope' });
                if (scope === 'workspace' && (workspaceId === undefined || !workspaces.some(item => item.id === workspaceId))) {
                    return send(404, { error: 'unknown-workspace' });
                }
                if (input.action === 'propose') {
                    const candidate = await memory.propose({ scope: scope, workspaceId, text: String(input.text ?? ''), evidence: String(input.evidence ?? '') });
                    return send(200, { candidate, state: memory.list(scope, workspaceId) });
                }
                if (typeof input.id !== 'string')
                    return send(400, { error: 'invalid-id' });
                if (input.action === 'approve' || input.action === 'archive') {
                    const record = await memory.setStatus(scope, workspaceId, input.id, input.action === 'approve' ? 'active' : 'archived');
                    return send(200, { record, state: memory.list(scope, workspaceId) });
                }
                if (input.action === 'delete') {
                    await memory.deleteArchived(scope, workspaceId, input.id);
                    return send(200, { state: memory.list(scope, workspaceId) });
                }
                return send(400, { error: 'invalid-action' });
            }
            catch (error) {
                const status = error instanceof ConstraintMemoryError
                    ? error.code === 'not-found' ? 404 : error.code === 'invalid-state' ? 409 : 400
                    : 400;
                return send(status, { error: error instanceof ConstraintMemoryError ? error.code : 'invalid-request', message: error instanceof Error ? error.message : 'invalid request' });
            }
        },
    });
}
