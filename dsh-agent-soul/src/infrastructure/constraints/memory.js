import { randomUUID } from 'node:crypto';
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
export class ConstraintMemoryError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = 'ConstraintMemoryError';
    }
}
const MAX_TEXT = 600;
const MAX_EVIDENCE = 1_000;
const MAX_SAVED_EVIDENCE = 5;
const MAX_CONSTRAINTS = 2_000;
const WORKSPACE_ID = /^[A-Za-z0-9_-]{1,128}$/;
function normalizeText(value) {
    return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function validConstraint(value) {
    if (!isRecord(value))
        return false;
    return typeof value.id === 'string'
        && /^constraint-[0-9a-f-]{12,36}$/.test(value.id)
        && typeof value.text === 'string'
        && value.text.trim().length > 0
        && value.text.length <= MAX_TEXT
        && (value.status === 'candidate' || value.status === 'active' || value.status === 'archived')
        && Number.isSafeInteger(value.occurrences)
        && value.occurrences > 0
        && Array.isArray(value.evidence)
        && value.evidence.length > 0
        && value.evidence.length <= MAX_SAVED_EVIDENCE
        && value.evidence.every(item => typeof item === 'string' && item.trim().length > 0 && item.length <= MAX_EVIDENCE)
        && typeof value.createdAt === 'string'
        && Number.isFinite(Date.parse(value.createdAt))
        && typeof value.updatedAt === 'string'
        && Number.isFinite(Date.parse(value.updatedAt));
}
function emptyState(scope, workspaceId) {
    return { version: 1, scope, workspaceId: scope === 'workspace' ? workspaceId : null, constraints: [] };
}
function copyLegacyFile(source, destination) {
    let sourceStat;
    try {
        sourceStat = lstatSync(source);
    }
    catch (error) {
        if (error?.code === 'ENOENT')
            return;
        throw error;
    }
    if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) {
        throw new ConstraintMemoryError('invalid-state', 'legacy constraint state must be a regular file');
    }
    try {
        lstatSync(destination);
        return;
    }
    catch (error) {
        if (error?.code !== 'ENOENT')
            throw error;
    }
    mkdirSync(dirname(destination), { recursive: true });
    const temporary = `${destination}.${process.pid}.${randomUUID()}.migration`;
    try {
        writeFileSync(temporary, readFileSync(source), { mode: 0o600 });
        try {
            linkSync(temporary, destination);
        }
        catch (error) {
            if (error?.code !== 'EEXIST')
                throw error;
        }
    }
    finally {
        rmSync(temporary, { force: true });
    }
}
function validateTarget(scope, workspaceId) {
    if (scope !== 'global' && scope !== 'workspace') {
        throw new ConstraintMemoryError('invalid-scope', 'scope must be global or workspace');
    }
    if (scope === 'workspace' && (typeof workspaceId !== 'string' || !WORKSPACE_ID.test(workspaceId))) {
        throw new ConstraintMemoryError('invalid-workspace', 'a valid workspace id is required');
    }
}
export class ConstraintMemory {
    rootDir;
    legacyRootDir;
    memory = new Map();
    persistState;
    writeTail = Promise.resolve();
    constructor(rootDir, { legacyRootDir, initialState, persist } = {}) {
        this.rootDir = rootDir;
        this.legacyRootDir = legacyRootDir;
        this.persistState = typeof persist === 'function' ? persist : undefined;
        if (this.persistState) {
            if (isRecord(initialState)) {
                for (const [key, state] of Object.entries(initialState))
                    this.memory.set(key, structuredClone(state));
            }
        }
        else {
            this.migrateLegacyFiles();
        }
    }
    get persistent() {
        return typeof this.persistState === 'function' || (typeof this.rootDir === 'string' && this.rootDir.length > 0);
    }
    key(scope, workspaceId) {
        return scope === 'global' ? 'global' : `workspace:${workspaceId}`;
    }
    filePath(scope, workspaceId) {
        if (scope === 'global')
            return join(this.rootDir, 'global.json');
        return join(this.rootDir, 'workspaces', `${workspaceId}.json`);
    }
    migrateLegacyFiles() {
        if (!this.persistent || typeof this.legacyRootDir !== 'string' || this.legacyRootDir.length === 0 || this.legacyRootDir === this.rootDir)
            return;
        copyLegacyFile(join(this.legacyRootDir, 'global.json'), this.filePath('global'));
        const legacyWorkspaces = join(this.legacyRootDir, 'workspaces');
        let directory;
        try {
            directory = lstatSync(legacyWorkspaces);
        }
        catch (error) {
            if (error?.code === 'ENOENT')
                return;
            throw error;
        }
        if (!directory.isDirectory() || directory.isSymbolicLink())
            throw new ConstraintMemoryError('invalid-state', 'legacy workspace constraint state must be a directory');
        for (const filename of readdirSync(legacyWorkspaces)) {
            const match = filename.match(/^([A-Za-z0-9_-]{1,128})\.json$/);
            if (!match)
                continue;
            copyLegacyFile(join(legacyWorkspaces, filename), this.filePath('workspace', match[1]));
        }
    }
    read(scope, workspaceId) {
        validateTarget(scope, workspaceId);
        const key = this.key(scope, workspaceId);
        if (this.persistState) {
            const state = structuredClone(this.memory.get(key) ?? emptyState(scope, workspaceId));
            if (!isRecord(state)
                || state.version !== 1
                || state.scope !== scope
                || state.workspaceId !== (scope === 'workspace' ? workspaceId : null)
                || !Array.isArray(state.constraints)
                || state.constraints.length > MAX_CONSTRAINTS
                || !state.constraints.every(validConstraint)) {
                throw new ConstraintMemoryError('invalid-state', 'constraint state is unreadable: invalid constraint state');
            }
            return state;
        }
        if (!this.persistent)
            return structuredClone(this.memory.get(key) ?? emptyState(scope, workspaceId));
        const file = this.filePath(scope, workspaceId);
        if (!existsSync(file))
            return emptyState(scope, workspaceId);
        try {
            const parsed = JSON.parse(readFileSync(file, 'utf8'));
            if (!isRecord(parsed)
                || parsed.version !== 1
                || parsed.scope !== scope
                || parsed.workspaceId !== (scope === 'workspace' ? workspaceId : null)
                || !Array.isArray(parsed.constraints)
                || parsed.constraints.length > MAX_CONSTRAINTS
                || !parsed.constraints.every(validConstraint)) {
                throw new Error('invalid constraint state');
            }
            return parsed;
        }
        catch (error) {
            throw new ConstraintMemoryError('invalid-state', `constraint state is unreadable: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    write(scope, workspaceId, state) {
        const key = this.key(scope, workspaceId);
        if (!this.persistent) {
            this.memory.set(key, structuredClone(state));
            return;
        }
        const file = this.filePath(scope, workspaceId);
        mkdirSync(dirname(file), { recursive: true });
        const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
        try {
            writeFileSync(temporary, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
            renameSync(temporary, file);
        }
        finally {
            rmSync(temporary, { force: true });
        }
    }
    writePersisted(scope, workspaceId, update) {
        const key = this.key(scope, workspaceId);
        const pending = this.writeTail.then(async () => {
            const current = this.read(scope, workspaceId);
            const next = update(current);
            const mirror = Object.fromEntries([...this.memory].map(([entryKey, value]) => [entryKey, structuredClone(value)]));
            mirror[key] = structuredClone(next);
            await this.persistState(mirror);
            this.memory.set(key, structuredClone(next));
            return next;
        });
        this.writeTail = pending.then(() => {}, () => {});
        return pending;
    }
    list(scope, workspaceId) {
        try {
            const records = this.read(scope, workspaceId).constraints;
            const byText = (left, right) => {
                const a = normalizeText(left.text);
                const b = normalizeText(right.text);
                return a < b ? -1 : a > b ? 1 : left.id.localeCompare(right.id);
            };
            return {
                persistent: this.persistent,
                candidates: records.filter(record => record.status === 'candidate').sort(byText),
                active: records.filter(record => record.status === 'active').sort(byText),
                archived: records.filter(record => record.status === 'archived').sort(byText),
            };
        }
        catch (error) {
            if (error instanceof ConstraintMemoryError && error.code === 'invalid-state') {
                return { persistent: this.persistent, candidates: [], active: [], archived: [], error: 'invalid-state' };
            }
            throw error;
        }
    }
    propose(input) {
        validateTarget(input.scope, input.workspaceId);
        const text = typeof input.text === 'string' ? input.text.trim().replace(/\s+/g, ' ') : '';
        const evidence = typeof input.evidence === 'string' ? input.evidence.trim() : '';
        if (text.length === 0 || text.length > MAX_TEXT) {
            throw new ConstraintMemoryError('invalid-input', `constraint text must contain 1 to ${MAX_TEXT} characters`);
        }
        if (evidence.length === 0 || evidence.length > MAX_EVIDENCE) {
            throw new ConstraintMemoryError('invalid-input', `evidence must contain 1 to ${MAX_EVIDENCE} characters`);
        }
        if (this.persistState) {
            return this.writePersisted(input.scope, input.workspaceId, state => {
                const duplicate = state.constraints.find(record => normalizeText(record.text) === normalizeText(text));
                const now = new Date().toISOString();
                if (duplicate) {
                    duplicate.occurrences = Math.min(Number.MAX_SAFE_INTEGER, duplicate.occurrences + 1);
                    duplicate.updatedAt = now;
                    duplicate.evidence = [...duplicate.evidence, evidence].slice(-MAX_SAVED_EVIDENCE);
                    return state;
                }
                if (state.constraints.length >= MAX_CONSTRAINTS) {
                    throw new ConstraintMemoryError('limit-reached', 'this scope already contains the maximum number of constraints');
                }
                state.constraints.push({
                    id: `constraint-${randomUUID().slice(0, 12)}`,
                    text,
                    status: 'candidate',
                    occurrences: 1,
                    evidence: [evidence],
                    createdAt: now,
                    updatedAt: now,
                });
                return state;
            }).then(state => structuredClone(state.constraints.find(record => normalizeText(record.text) === normalizeText(text))));
        }
        const state = this.read(input.scope, input.workspaceId);
        const duplicate = state.constraints.find(record => normalizeText(record.text) === normalizeText(text));
        const now = new Date().toISOString();
        if (duplicate) {
            duplicate.occurrences = Math.min(Number.MAX_SAFE_INTEGER, duplicate.occurrences + 1);
            duplicate.updatedAt = now;
            duplicate.evidence = [...duplicate.evidence, evidence].slice(-MAX_SAVED_EVIDENCE);
            this.write(input.scope, input.workspaceId, state);
            return structuredClone(duplicate);
        }
        if (state.constraints.length >= MAX_CONSTRAINTS) {
            throw new ConstraintMemoryError('limit-reached', 'this scope already contains the maximum number of constraints');
        }
        const record = {
            id: `constraint-${randomUUID().slice(0, 12)}`,
            text,
            status: 'candidate',
            occurrences: 1,
            evidence: [evidence],
            createdAt: now,
            updatedAt: now,
        };
        state.constraints.push(record);
        this.write(input.scope, input.workspaceId, state);
        return structuredClone(record);
    }
    setStatus(scope, workspaceId, id, status) {
        validateTarget(scope, workspaceId);
        if (this.persistState) {
            return this.writePersisted(scope, workspaceId, state => {
                const record = state.constraints.find(item => item.id === id);
                if (!record)
                    throw new ConstraintMemoryError('not-found', 'constraint was not found in this scope');
                if (status === 'active' && record.status !== 'candidate') {
                    throw new ConstraintMemoryError('invalid-transition', 'only a candidate can be approved');
                }
                if (status === 'archived' && record.status === 'archived') {
                    throw new ConstraintMemoryError('invalid-transition', 'constraint is already archived');
                }
                record.status = status;
                record.updatedAt = new Date().toISOString();
                return state;
            }).then(state => structuredClone(state.constraints.find(item => item.id === id)));
        }
        const state = this.read(scope, workspaceId);
        const record = state.constraints.find(item => item.id === id);
        if (!record)
            throw new ConstraintMemoryError('not-found', 'constraint was not found in this scope');
        if (status === 'active' && record.status !== 'candidate') {
            throw new ConstraintMemoryError('invalid-transition', 'only a candidate can be approved');
        }
        if (status === 'archived' && record.status === 'archived') {
            throw new ConstraintMemoryError('invalid-transition', 'constraint is already archived');
        }
        record.status = status;
        record.updatedAt = new Date().toISOString();
        this.write(scope, workspaceId, state);
        return structuredClone(record);
    }
    deleteArchived(scope, workspaceId, id) {
        validateTarget(scope, workspaceId);
        if (this.persistState) {
            return this.writePersisted(scope, workspaceId, state => {
                const index = state.constraints.findIndex(item => item.id === id);
                if (index < 0)
                    throw new ConstraintMemoryError('not-found', 'constraint was not found in this scope');
                if (state.constraints[index].status !== 'archived') {
                    throw new ConstraintMemoryError('not-archived', 'only archived constraints can be deleted');
                }
                state.constraints.splice(index, 1);
                return state;
            });
        }
        const state = this.read(scope, workspaceId);
        const index = state.constraints.findIndex(item => item.id === id);
        if (index < 0)
            throw new ConstraintMemoryError('not-found', 'constraint was not found in this scope');
        if (state.constraints[index].status !== 'archived') {
            throw new ConstraintMemoryError('not-archived', 'only archived constraints can be deleted');
        }
        state.constraints.splice(index, 1);
        this.write(scope, workspaceId, state);
    }
    activeForPrompt(scope, workspaceId, limit = 8) {
        return this.list(scope, workspaceId).active.slice(0, Math.max(0, Math.min(8, limit)));
    }
}
