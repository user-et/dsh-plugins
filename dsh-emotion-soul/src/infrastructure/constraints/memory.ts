import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export type ConstraintScope = 'global' | 'workspace'
export type ConstraintStatus = 'candidate' | 'active' | 'archived'

export interface ConstraintRecord {
  id: string
  text: string
  status: ConstraintStatus
  occurrences: number
  evidence: string[]
  createdAt: string
  updatedAt: string
}

interface ScopeState {
  version: 1
  scope: ConstraintScope
  workspaceId: string | null
  constraints: ConstraintRecord[]
}

export interface ConstraintList {
  persistent: boolean
  candidates: ConstraintRecord[]
  active: ConstraintRecord[]
  archived: ConstraintRecord[]
  error?: 'invalid-state'
}

export class ConstraintMemoryError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'ConstraintMemoryError'
  }
}

const MAX_TEXT = 600
const MAX_EVIDENCE = 1_000
const MAX_SAVED_EVIDENCE = 5
const MAX_CONSTRAINTS = 2_000
const WORKSPACE_ID = /^[A-Za-z0-9_-]{1,128}$/

function normalizeText(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validConstraint(value: unknown): value is ConstraintRecord {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && /^constraint-[0-9a-f-]{12,36}$/.test(value.id)
    && typeof value.text === 'string'
    && value.text.trim().length > 0
    && value.text.length <= MAX_TEXT
    && (value.status === 'candidate' || value.status === 'active' || value.status === 'archived')
    && Number.isSafeInteger(value.occurrences)
    && (value.occurrences as number) > 0
    && Array.isArray(value.evidence)
    && value.evidence.length > 0
    && value.evidence.length <= MAX_SAVED_EVIDENCE
    && value.evidence.every(item => typeof item === 'string' && item.trim().length > 0 && item.length <= MAX_EVIDENCE)
    && typeof value.createdAt === 'string'
    && Number.isFinite(Date.parse(value.createdAt))
    && typeof value.updatedAt === 'string'
    && Number.isFinite(Date.parse(value.updatedAt))
}

function emptyState(scope: ConstraintScope, workspaceId?: string): ScopeState {
  return { version: 1, scope, workspaceId: scope === 'workspace' ? workspaceId! : null, constraints: [] }
}

function validateTarget(scope: ConstraintScope, workspaceId?: string) {
  if (scope !== 'global' && scope !== 'workspace') {
    throw new ConstraintMemoryError('invalid-scope', 'scope must be global or workspace')
  }
  if (scope === 'workspace' && (typeof workspaceId !== 'string' || !WORKSPACE_ID.test(workspaceId))) {
    throw new ConstraintMemoryError('invalid-workspace', 'a valid workspace id is required')
  }
}

export class ConstraintMemory {
  private readonly memory = new Map<string, ScopeState>()

  constructor(private readonly rootDir?: string) {}

  get persistent() {
    return typeof this.rootDir === 'string' && this.rootDir.length > 0
  }

  private key(scope: ConstraintScope, workspaceId?: string) {
    return scope === 'global' ? 'global' : `workspace:${workspaceId}`
  }

  private filePath(scope: ConstraintScope, workspaceId?: string) {
    if (scope === 'global') return join(this.rootDir!, 'global.json')
    return join(this.rootDir!, 'workspaces', `${workspaceId}.json`)
  }

  private read(scope: ConstraintScope, workspaceId?: string): ScopeState {
    validateTarget(scope, workspaceId)
    const key = this.key(scope, workspaceId)
    if (!this.persistent) return structuredClone(this.memory.get(key) ?? emptyState(scope, workspaceId))

    const file = this.filePath(scope, workspaceId)
    if (!existsSync(file)) return emptyState(scope, workspaceId)
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!isRecord(parsed)
        || parsed.version !== 1
        || parsed.scope !== scope
        || parsed.workspaceId !== (scope === 'workspace' ? workspaceId : null)
        || !Array.isArray(parsed.constraints)
        || parsed.constraints.length > MAX_CONSTRAINTS
        || !parsed.constraints.every(validConstraint)) {
        throw new Error('invalid constraint state')
      }
      return parsed as unknown as ScopeState
    } catch (error) {
      throw new ConstraintMemoryError('invalid-state', `constraint state is unreadable: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  private write(scope: ConstraintScope, workspaceId: string | undefined, state: ScopeState) {
    const key = this.key(scope, workspaceId)
    if (!this.persistent) {
      this.memory.set(key, structuredClone(state))
      return
    }

    const file = this.filePath(scope, workspaceId)
    mkdirSync(dirname(file), { recursive: true })
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
    try {
      writeFileSync(temporary, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 })
      renameSync(temporary, file)
    } finally {
      rmSync(temporary, { force: true })
    }
  }

  list(scope: ConstraintScope, workspaceId?: string): ConstraintList {
    try {
      const records = this.read(scope, workspaceId).constraints
      const byText = (left: ConstraintRecord, right: ConstraintRecord) => {
        const a = normalizeText(left.text)
        const b = normalizeText(right.text)
        return a < b ? -1 : a > b ? 1 : left.id.localeCompare(right.id)
      }
      return {
        persistent: this.persistent,
        candidates: records.filter(record => record.status === 'candidate').sort(byText),
        active: records.filter(record => record.status === 'active').sort(byText),
        archived: records.filter(record => record.status === 'archived').sort(byText),
      }
    } catch (error) {
      if (error instanceof ConstraintMemoryError && error.code === 'invalid-state') {
        return { persistent: this.persistent, candidates: [], active: [], archived: [], error: 'invalid-state' }
      }
      throw error
    }
  }

  propose(input: { scope: ConstraintScope; workspaceId?: string; text: string; evidence: string }): ConstraintRecord {
    validateTarget(input.scope, input.workspaceId)
    const text = typeof input.text === 'string' ? input.text.trim().replace(/\s+/g, ' ') : ''
    const evidence = typeof input.evidence === 'string' ? input.evidence.trim() : ''
    if (text.length === 0 || text.length > MAX_TEXT) {
      throw new ConstraintMemoryError('invalid-input', `constraint text must contain 1 to ${MAX_TEXT} characters`)
    }
    if (evidence.length === 0 || evidence.length > MAX_EVIDENCE) {
      throw new ConstraintMemoryError('invalid-input', `evidence must contain 1 to ${MAX_EVIDENCE} characters`)
    }

    const state = this.read(input.scope, input.workspaceId)
    const duplicate = state.constraints.find(record => normalizeText(record.text) === normalizeText(text))
    const now = new Date().toISOString()
    if (duplicate) {
      duplicate.occurrences = Math.min(Number.MAX_SAFE_INTEGER, duplicate.occurrences + 1)
      duplicate.updatedAt = now
      duplicate.evidence = [...duplicate.evidence, evidence].slice(-MAX_SAVED_EVIDENCE)
      this.write(input.scope, input.workspaceId, state)
      return structuredClone(duplicate)
    }
    if (state.constraints.length >= MAX_CONSTRAINTS) {
      throw new ConstraintMemoryError('limit-reached', 'this scope already contains the maximum number of constraints')
    }

    const record: ConstraintRecord = {
      id: `constraint-${randomUUID().slice(0, 12)}`,
      text,
      status: 'candidate',
      occurrences: 1,
      evidence: [evidence],
      createdAt: now,
      updatedAt: now,
    }
    state.constraints.push(record)
    this.write(input.scope, input.workspaceId, state)
    return structuredClone(record)
  }

  setStatus(scope: ConstraintScope, workspaceId: string | undefined, id: string, status: 'active' | 'archived') {
    const state = this.read(scope, workspaceId)
    const record = state.constraints.find(item => item.id === id)
    if (!record) throw new ConstraintMemoryError('not-found', 'constraint was not found in this scope')
    if (status === 'active' && record.status !== 'candidate') {
      throw new ConstraintMemoryError('invalid-transition', 'only a candidate can be approved')
    }
    if (status === 'archived' && record.status === 'archived') {
      throw new ConstraintMemoryError('invalid-transition', 'constraint is already archived')
    }
    record.status = status
    record.updatedAt = new Date().toISOString()
    this.write(scope, workspaceId, state)
    return structuredClone(record)
  }

  deleteArchived(scope: ConstraintScope, workspaceId: string | undefined, id: string) {
    const state = this.read(scope, workspaceId)
    const index = state.constraints.findIndex(item => item.id === id)
    if (index < 0) throw new ConstraintMemoryError('not-found', 'constraint was not found in this scope')
    if (state.constraints[index].status !== 'archived') {
      throw new ConstraintMemoryError('not-archived', 'only archived constraints can be deleted')
    }
    state.constraints.splice(index, 1)
    this.write(scope, workspaceId, state)
  }

  activeForPrompt(scope: ConstraintScope, workspaceId?: string, limit = 8) {
    return this.list(scope, workspaceId).active.slice(0, Math.max(0, Math.min(8, limit)))
  }
}
