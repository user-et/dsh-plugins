/** SQLite metadata, state transitions, event cursor, and artifact content store. */
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import {
  DEFAULTS,
  ProtocolError,
  normalizeCapabilities,
  normalizeLoad,
  normalizeMaxTasks,
  normalizeRunningTasks,
  normalizeTaskSpec,
  workspaceInsideRoots,
  normalizeWorkerEvents,
  requireEpoch,
  requireId,
  requireObject,
  summarizeText,
  validateDecision,
  validateWaitingDecision,
} from '../common/protocol.js'

const SCHEMA_VERSION = 5

const SCHEMA = `
CREATE TABLE IF NOT EXISTS nodes (
  node_id TEXT PRIMARY KEY,
  capabilities TEXT NOT NULL,
  load TEXT NOT NULL,
  version TEXT NOT NULL,
  max_tasks INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('online', 'offline', 'draining')),
  last_heartbeat INTEGER NOT NULL,
  registered_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hidden_nodes (
  node_id TEXT PRIMARY KEY,
  hidden_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  owner_node TEXT,
  lease_epoch INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'waiting_approval', 'completed', 'failed', 'unassigned')),
  title TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  task_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(session_id),
  spec TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'dispatched', 'running', 'succeeded', 'failed', 'retrying')),
  target_node TEXT,
  lease_epoch INTEGER NOT NULL DEFAULT 0,
  attempt INTEGER NOT NULL DEFAULT 0,
  result_summary TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER,
  cancel_requested_at INTEGER,
  cancelled_at INTEGER,
  waiting TEXT
);
CREATE INDEX IF NOT EXISTS tasks_session_order ON tasks(session_id, created_at, task_id);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks(status, created_at);

CREATE TABLE IF NOT EXISTS leases (
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  lease_epoch INTEGER NOT NULL,
  node_id TEXT NOT NULL REFERENCES nodes(node_id),
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'completed', 'released')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, lease_epoch)
);
CREATE INDEX IF NOT EXISTS leases_node_status ON leases(node_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS leases_one_active ON leases(task_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS dispatch_decisions (
  decision_id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  lease_epoch INTEGER NOT NULL,
  candidates TEXT NOT NULL,
  filtered_out TEXT NOT NULL,
  scores TEXT NOT NULL,
  chosen_node TEXT NOT NULL,
  reason TEXT NOT NULL,
  decided_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS decisions_task ON dispatch_decisions(task_id, decided_at);

CREATE TABLE IF NOT EXISTS artifacts (
  artifact_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  lease_epoch INTEGER NOT NULL,
  kind TEXT NOT NULL,
  name TEXT,
  uri TEXT NOT NULL UNIQUE,
  size INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (task_id, lease_epoch, kind, checksum)
);
CREATE INDEX IF NOT EXISTS artifacts_task ON artifacts(task_id, created_at);

CREATE TABLE IF NOT EXISTS approvals (
  approval_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  lease_epoch INTEGER NOT NULL,
  node_id TEXT NOT NULL REFERENCES nodes(node_id),
  client_approval_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  call_id TEXT,
  reason TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'expired')),
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  UNIQUE (task_id, lease_epoch, client_approval_id)
);
CREATE INDEX IF NOT EXISTS approvals_task ON approvals(task_id, lease_epoch);
CREATE INDEX IF NOT EXISTS approvals_status ON approvals(status, created_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS node_tokens (
  token_hash TEXT PRIMARY KEY,
  node_id TEXT,
  created_at INTEGER NOT NULL,
  bound_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS node_tokens_node ON node_tokens(node_id);

CREATE TABLE IF NOT EXISTS events (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT,
  task_id TEXT,
  lease_epoch INTEGER,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  client_event_id TEXT
);
CREATE INDEX IF NOT EXISTS events_cursor ON events(event_id);
CREATE INDEX IF NOT EXISTS events_session ON events(session_id, event_id);
CREATE INDEX IF NOT EXISTS events_task ON events(task_id, event_id);
CREATE UNIQUE INDEX IF NOT EXISTS events_worker_unique
  ON events(task_id, lease_epoch, client_event_id)
  WHERE client_event_id IS NOT NULL;
`

const plain = row => (row === undefined || row === null ? null : { ...row })
const parseJson = text => (text === null || text === undefined ? null : JSON.parse(text))

export class MetaStore {
  constructor(options = {}) {
    if (typeof options.storageDir !== 'string' || options.storageDir.length === 0) {
      throw new TypeError('MetaStore requires a storageDir')
    }
    this.storageDir = resolve(options.storageDir)
    this.artifactsDir = join(this.storageDir, 'artifacts')
    this.dbPath = join(this.storageDir, 'cluster.sqlite')
    this.clock = options.clock ?? (() => Date.now())
    this.idGenerator = options.idGenerator ?? randomUUID
    this.leaseDurationMs = options.leaseDurationMs ?? DEFAULTS.leaseDurationMs
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? DEFAULTS.heartbeatTimeoutMs
    this.maxEventPayloadBytes = options.maxEventPayloadBytes ?? DEFAULTS.maxEventPayloadBytes
    this.maxArtifactBytes = options.maxArtifactBytes ?? DEFAULTS.maxArtifactBytes
    this.maxSummaryLength = options.maxSummaryLength ?? DEFAULTS.maxSummaryLength

    mkdirSync(this.storageDir, { recursive: true })
    mkdirSync(this.artifactsDir, { recursive: true })
    this.workerTokenPath = join(this.storageDir, 'worker-token')
    this.panelTokenPath = join(this.storageDir, 'panel-token')
    this.workerToken = this._loadOrCreateToken('worker-token', this.workerTokenPath, options.workerToken)
    this.panelToken = this._loadOrCreateToken('panel-token', this.panelTokenPath, options.panelToken)
    if (this.workerToken === this.panelToken) {
      throw new Error('cluster workerToken and panelToken must be different')
    }
    this.db = new DatabaseSync(this.dbPath)
    this.db.exec('PRAGMA journal_mode = WAL;')
    this.db.exec('PRAGMA foreign_keys = ON;')
    this.db.exec('PRAGMA busy_timeout = 5000;')
    this._initSchema()
    this._listeners = new Set()
    this._pendingEvents = []
    this._nodeInventories = new Map()
    this._historyRequests = new Map()
    this._inTransaction = false
    this._closed = false
  }

  _loadOrCreateToken(label, path, configured) {
    if (configured !== undefined) {
      if (typeof configured !== 'string' || configured.length === 0) {
        throw new TypeError(`${label} must be a non-empty string`)
      }
      writeFileSync(path, `${configured}\n`, { mode: 0o600 })
      chmodSync(path, 0o600)
      return configured
    }
    if (existsSync(path)) {
      const token = readFileSync(path, 'utf8').trim()
      if (token.length === 0) throw new Error(`cluster ${label} file ${path} is empty`)
      return token
    }
    const token = randomBytes(32).toString('hex')
    writeFileSync(path, `${token}\n`, { mode: 0o600 })
    chmodSync(path, 0o600)
    return token
  }

  _initSchema() {
    const version = this.db.prepare('PRAGMA user_version').get().user_version
    if (version > SCHEMA_VERSION) {
      throw new Error(`cluster metadata schema ${version} is newer than this plugin supports (${SCHEMA_VERSION})`)
    }
    if (version === 1) {
      const columns = new Set(this.db.prepare('PRAGMA table_info(tasks)').all().map(row => row.name))
      for (const [name, type] of [
        ['cancel_requested_at', 'INTEGER'],
        ['cancelled_at', 'INTEGER'],
        ['waiting', 'TEXT'],
      ]) {
        if (!columns.has(name)) this.db.exec(`ALTER TABLE tasks ADD COLUMN ${name} ${type}`)
      }
    }
    this.db.exec(SCHEMA)
    if (version < SCHEMA_VERSION) this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  }

  _now() {
    return this.clock()
  }

  _transaction(fn) {
    if (this._inTransaction) throw new Error('nested cluster metadata transaction')
    this._inTransaction = true
    const pendingStart = this._pendingEvents.length
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      const events = this._pendingEvents.splice(pendingStart)
      this._inTransaction = false
      for (const event of events) this._notify(event)
      return result
    } catch (error) {
      this._pendingEvents.length = pendingStart
      try { this.db.exec('ROLLBACK') } catch {}
      this._inTransaction = false
      throw error
    }
  }

  _notify(event) {
    for (const listener of this._listeners) {
      try {
        listener(event)
      } catch {
        // A failing observer must not roll back or fail a committed state change.
      }
    }
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('listener must be a function')
    this._listeners.add(listener)
    return () => { this._listeners.delete(listener) }
  }

  _insertEvent({
    sessionId = null,
    taskId = null,
    leaseEpoch = null,
    type,
    payload = {},
    payloadJson = undefined,
    clientEventId = null,
    now,
    ignoreDuplicate = false,
  }) {
    const json = payloadJson ?? JSON.stringify(payload ?? {})
    if (json === undefined) throw new Error(`cluster event ${type} payload is not JSON-serializable`)
    const statement = this.db.prepare(
      `${ignoreDuplicate ? 'INSERT OR IGNORE' : 'INSERT'} INTO events
       (session_id, task_id, lease_epoch, type, payload, created_at, client_event_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    const result = statement.run(sessionId, taskId, leaseEpoch, type, json, now, clientEventId)
    if (result.changes === 0) return null
    const event = {
      event_id: Number(result.lastInsertRowid),
      session_id: sessionId,
      task_id: taskId,
      lease_epoch: leaseEpoch,
      type,
      payload,
      created_at: now,
    }
    this._pendingEvents.push(event)
    return event
  }

  _parseNode(row, now = this._now()) {
    if (!row) return null
    const activeLeases = row.active_leases === undefined ? undefined : Number(row.active_leases)
    return {
      node_id: row.node_id,
      capabilities: parseJson(row.capabilities),
      load: parseJson(row.load),
      version: row.version,
      max_tasks: row.max_tasks,
      status: this._effectiveNodeStatus(row, now),
      last_heartbeat: row.last_heartbeat,
      registered_at: row.registered_at,
      updated_at: row.updated_at,
      ...(activeLeases === undefined ? {} : { active_leases: activeLeases }),
    }
  }

  _effectiveNodeStatus(row, now = this._now()) {
    return row.status === 'online' && now - row.last_heartbeat > this.heartbeatTimeoutMs
      ? 'offline'
      : row.status
  }

  _parseTask(row) {
    if (!row) return null
    return { ...row, spec: parseJson(row.spec), waiting: parseJson(row.waiting) }
  }

  _parseSession(row) {
    return row ? { ...row } : null
  }

  _parseDecision(row) {
    return {
      ...row,
      candidates: parseJson(row.candidates),
      filtered_out: parseJson(row.filtered_out),
      scores: parseJson(row.scores),
    }
  }

  _parseEvent(row) {
    return {
      event_id: row.event_id,
      session_id: row.session_id,
      task_id: row.task_id,
      lease_epoch: row.lease_epoch,
      type: row.type,
      payload: parseJson(row.payload),
      created_at: row.created_at,
    }
  }

  _parseArtifact(row) {
    return row ? { ...row } : null
  }

  _parseApproval(row, sessionId) {
    if (!row) return null
    const approval = { ...row }
    if (sessionId !== undefined) approval.session_id = sessionId
    return approval
  }

  _closeApprovalsForTask(taskId, leaseEpoch, status, reason, now, sessionId) {
    const rows = this.db.prepare(
      `SELECT * FROM approvals WHERE task_id = ? AND lease_epoch = ? AND status = 'pending'`,
    ).all(taskId, leaseEpoch)
    let resolvedSessionId = sessionId
    if (resolvedSessionId === undefined) {
      const task = plain(this.db.prepare('SELECT session_id FROM tasks WHERE task_id = ?').get(taskId))
      resolvedSessionId = task?.session_id ?? null
    }
    for (const raw of rows) {
      const approval = plain(raw)
      this.db.prepare('UPDATE approvals SET status = ?, decided_at = ? WHERE approval_id = ?')
        .run(status, now, approval.approval_id)
      this._insertEvent({
        type: 'approval/cancelled',
        sessionId: resolvedSessionId,
        taskId,
        leaseEpoch,
        payload: {
          approval_id: approval.approval_id,
          task_id: taskId,
          session_id: resolvedSessionId,
          lease_epoch: leaseEpoch,
          status,
          reason,
        },
        now,
      })
    }
    return rows.length
  }

  registerNode(input) {
    requireObject(input, 'invalid-node', 'node registration')
    const nodeId = requireId(input.nodeId, 'invalid-node', 'nodeId')
    const capabilities = normalizeCapabilities(input.capabilities)
    const load = normalizeLoad(input.load)
    const version = typeof input.version === 'string' && input.version.length > 0 ? input.version.slice(0, 128) : 'unknown'
    const maxTasks = normalizeMaxTasks(input.maxTasks)
    const now = this._now()
    return this._transaction(() => {
      const existing = plain(this.db.prepare('SELECT * FROM nodes WHERE node_id = ?').get(nodeId))
      this.db.prepare('DELETE FROM hidden_nodes WHERE node_id = ?').run(nodeId)
      this.db.prepare(`
        INSERT INTO nodes (node_id, capabilities, load, version, max_tasks, status, last_heartbeat, registered_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'online', ?, ?, ?)
        ON CONFLICT(node_id) DO UPDATE SET
          capabilities = excluded.capabilities,
          load = excluded.load,
          version = excluded.version,
          max_tasks = excluded.max_tasks,
          status = CASE WHEN nodes.status = 'draining' THEN 'draining' ELSE 'online' END,
          last_heartbeat = excluded.last_heartbeat,
          updated_at = excluded.updated_at
      `).run(nodeId, JSON.stringify(capabilities), JSON.stringify(load), version, maxTasks, now, now, now)
      this._insertEvent({
        type: 'node/registered',
        payload: { node_id: nodeId, capabilities, version, max_tasks: maxTasks },
        now,
      })
      const row = plain(this.db.prepare('SELECT * FROM nodes WHERE node_id = ?').get(nodeId))
      return {
        ...this._parseNode(row, now),
        resumed: existing !== null,
      }
    })
  }

  heartbeatNode(input) {
    requireObject(input, 'invalid-heartbeat', 'heartbeat')
    const nodeId = requireId(input.nodeId, 'invalid-heartbeat', 'nodeId')
    const load = normalizeLoad(input.load)
    const runningTasks = normalizeRunningTasks(input.runningTasks)
    const now = this._now()
    return this._transaction(() => {
      const row = plain(this.db.prepare('SELECT * FROM nodes WHERE node_id = ?').get(nodeId))
      if (!row) throw new ProtocolError(404, 'node-not-found', `node ${nodeId} is not registered`)
      const wasOffline = row.status === 'offline'
        || (row.status === 'online' && now - row.last_heartbeat > this.heartbeatTimeoutMs)
      const nextStatus = row.status === 'draining' ? 'draining' : 'online'
      this.db.prepare(`
        UPDATE nodes SET load = ?, status = ?, last_heartbeat = ?, updated_at = ? WHERE node_id = ?
      `).run(JSON.stringify(load), nextStatus, now, now, nodeId)
      if (wasOffline) {
        this._insertEvent({ type: 'node/online', payload: { node_id: nodeId }, now })
      }
      let renewed = 0
      const renew = this.db.prepare(`
        UPDATE leases SET expires_at = ?, updated_at = ?
        WHERE task_id = ? AND lease_epoch = ? AND node_id = ? AND status = 'active' AND expires_at > ?
          AND EXISTS (
            SELECT 1 FROM tasks t
            WHERE t.task_id = leases.task_id AND t.lease_epoch = leases.lease_epoch
              AND t.target_node = leases.node_id AND t.status IN ('dispatched', 'running')
          )
      `)
      for (const item of runningTasks) {
        const result = renew.run(now + this.leaseDurationMs, now, item.task_id, item.lease_epoch, nodeId, now)
        renewed += Number(result.changes)
      }
      const cancelledTasks = this.db.prepare(`
        SELECT t.task_id, t.lease_epoch FROM tasks t
        JOIN leases l ON l.task_id = t.task_id AND l.lease_epoch = t.lease_epoch
        WHERE t.target_node = ? AND t.status IN ('dispatched', 'running') AND t.cancel_requested_at IS NOT NULL
          AND l.node_id = ? AND l.status = 'active' AND l.expires_at > ?
        ORDER BY t.created_at, t.task_id
      `).all(nodeId, nodeId, now).map(row => ({ task_id: row.task_id, lease_epoch: row.lease_epoch }))
      const updated = plain(this.db.prepare('SELECT * FROM nodes WHERE node_id = ?').get(nodeId))
      return { node: this._parseNode(updated, now), renewed, cancelled_tasks: cancelledTasks, history_requests: this.takeHistoryRequests(nodeId) }
    })
  }

  setNodeStatus(input) {
    requireObject(input, 'invalid-node', 'node status')
    const nodeId = requireId(input.nodeId, 'invalid-node', 'nodeId')
    if (!['online', 'offline', 'draining'].includes(input.status)) {
      throw new ProtocolError(400, 'invalid-node', 'status must be online, offline, or draining')
    }
    const now = this._now()
    return this._transaction(() => {
      const row = plain(this.db.prepare('SELECT * FROM nodes WHERE node_id = ?').get(nodeId))
      if (!row) throw new ProtocolError(404, 'node-not-found', `node ${nodeId} is not registered`)
      this.db.prepare('UPDATE nodes SET status = ?, updated_at = ? WHERE node_id = ?')
        .run(input.status, now, nodeId)
      this._insertEvent({ type: 'node/status', payload: { node_id: nodeId, status: input.status }, now })
      return this._parseNode(plain(this.db.prepare('SELECT * FROM nodes WHERE node_id = ?').get(nodeId)), now)
    })
  }

  deleteNode(input) {
    requireObject(input, 'invalid-node', 'node deletion')
    const nodeId = requireId(input.nodeId, 'invalid-node', 'nodeId')
    const now = this._now()
    return this._transaction(() => {
      const row = plain(this.db.prepare('SELECT * FROM nodes WHERE node_id = ?').get(nodeId))
      const hidden = plain(this.db.prepare('SELECT * FROM hidden_nodes WHERE node_id = ?').get(nodeId))
      if (!row || hidden !== null) throw new ProtocolError(404, 'node-not-found', `node ${nodeId} is not registered`)
      if (row.status !== 'offline') {
        throw new ProtocolError(409, 'node-online', `node ${nodeId} must be offline before deletion`)
      }
      const leaseCount = Number(plain(this.db.prepare(
        "SELECT COUNT(*) AS count FROM leases WHERE node_id = ? AND status = 'active'",
      ).get(nodeId)).count)
      if (leaseCount > 0) {
        throw new ProtocolError(409, 'node-has-active-leases', `node ${nodeId} still has ${leaseCount} active lease(s)`)
      }
      const taskCount = this.db.prepare(
        "SELECT target_node, spec FROM tasks WHERE status IN ('queued', 'dispatched', 'running', 'retrying')",
      ).all().filter(task => {
        if (task.target_node === nodeId) return true
        if (task.target_node !== null) return false
        return parseJson(task.spec)?.targetNode === nodeId
      }).length
      if (taskCount > 0) {
        throw new ProtocolError(409, 'node-has-active-tasks', `node ${nodeId} still has ${taskCount} pending task(s)`)
      }
      this.db.prepare('INSERT INTO hidden_nodes (node_id, hidden_at) VALUES (?, ?)').run(nodeId, now)
      const revokedTokens = Number(this.db.prepare(
        'UPDATE node_tokens SET revoked_at = ? WHERE node_id = ? AND revoked_at IS NULL',
      ).run(now, nodeId).changes)
      this._nodeInventories.delete(nodeId)
      this._insertEvent({ type: 'node/deleted', payload: { node_id: nodeId }, now })
      return { node_id: nodeId, revoked_tokens: revokedTokens }
    })
  }

  createCommand(input) {
    requireObject(input, 'invalid-command', 'command')
    const spec = normalizeTaskSpec(input.spec)
    const providedSessionId = input.sessionId === undefined ? undefined : requireId(input.sessionId, 'invalid-command', 'sessionId')
    const now = this._now()
    return this._transaction(() => {
      let sessionRow
      const createdSession = providedSessionId === undefined
      if (providedSessionId === undefined) {
        const sessionId = `session-${this.idGenerator()}`
        const title = summarizeText(spec.prompt.replace(/\s+/g, ' '), 120)
        this.db.prepare(`
          INSERT INTO sessions (session_id, owner_node, lease_epoch, status, title, created_at, updated_at)
          VALUES (?, NULL, 0, 'pending', ?, ?, ?)
        `).run(sessionId, title, now, now)
        sessionRow = plain(this.db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(sessionId))
      } else {
        sessionRow = plain(this.db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(providedSessionId))
        if (!sessionRow) throw new ProtocolError(404, 'session-not-found', `session ${providedSessionId} does not exist`)
      }
      const effectiveSpec = { ...spec }
      if (!createdSession) {
        const previous = plain(this.db.prepare(`
          SELECT spec FROM tasks WHERE session_id = ? ORDER BY created_at DESC, task_id DESC LIMIT 1
        `).get(sessionRow.session_id))
        if (previous !== undefined) {
          const previousSpec = parseJson(previous.spec) ?? {}
          if (effectiveSpec.targetNode === undefined && previousSpec.targetNode !== undefined) {
            effectiveSpec.targetNode = previousSpec.targetNode
          }
          if (effectiveSpec.cwd === undefined && previousSpec.cwd !== undefined) {
            effectiveSpec.cwd = previousSpec.cwd
          }
          if (effectiveSpec.resumeDshSessionId === undefined && previousSpec.resumeDshSessionId !== undefined) {
            effectiveSpec.resumeDshSessionId = previousSpec.resumeDshSessionId
          }
        }
      }
      const taskId = `task-${this.idGenerator()}`
      this.db.prepare(`
        INSERT INTO tasks (task_id, session_id, spec, status, target_node, lease_epoch, attempt, created_at, updated_at)
        VALUES (?, ?, ?, 'queued', NULL, 0, 0, ?, ?)
      `).run(taskId, sessionRow.session_id, JSON.stringify(effectiveSpec), now, now)
      this._insertEvent({
        type: 'task/queued',
        sessionId: sessionRow.session_id,
        taskId,
        payload: { task_id: taskId, session_id: sessionRow.session_id },
        now,
      })
      return {
        session: this._parseSession(sessionRow),
        task: this._parseTask(plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))),
      }
    })
  }

  recordWaiting(input) {
    requireObject(input, 'invalid-decision', 'waiting')
    const taskId = requireId(input.taskId, 'invalid-decision', 'taskId')
    const decision = validateWaitingDecision(input.decision)
    const now = this._now()
    return this._transaction(() => {
      const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))
      if (!task) throw new ProtocolError(404, 'task-not-found', `task ${taskId} does not exist`)
      if (task.status !== 'queued' && task.status !== 'retrying') return { changed: false }
      if (task.waiting === decision.json) return { changed: false }
      this.db.prepare('UPDATE tasks SET waiting = ?, updated_at = ? WHERE task_id = ?')
        .run(decision.json, now, taskId)
      this._insertEvent({
        type: 'task/waiting',
        sessionId: task.session_id,
        taskId,
        payload: {
          task_id: taskId,
          session_id: task.session_id,
          candidates: decision.candidates,
          filtered_out: decision.filtered_out,
          scores: decision.scores,
          chosen_node: null,
          reason: decision.reason,
        },
        now,
      })
      return { changed: true }
    })
  }

  listSchedulableTasks() {
    const sessionRows = this.db.prepare('SELECT * FROM sessions').all().map(row => this._parseSession(plain(row)))
    const sessionById = new Map(sessionRows.map(session => [session.session_id, session]))
    const groups = new Map()
    const tasks = this.db.prepare('SELECT * FROM tasks ORDER BY session_id, created_at, task_id').all()
    for (const raw of tasks) {
      const task = this._parseTask(plain(raw))
      const group = groups.get(task.session_id)
      if (group) group.push(task)
      else groups.set(task.session_id, [task])
    }
    const result = []
    for (const group of groups.values()) {
      if (group.some(task => task.status === 'dispatched' || task.status === 'running')) continue
      const head = group.find(task => task.status !== 'succeeded' && task.status !== 'failed')
      if (!head) continue
      if (head.status !== 'queued' && head.status !== 'retrying') continue
      result.push({ task: head, session: sessionById.get(head.session_id) })
    }
    result.sort((left, right) => left.task.created_at - right.task.created_at || left.task.task_id.localeCompare(right.task.task_id))
    return result
  }

  dispatchTask(input) {
    requireObject(input, 'invalid-dispatch', 'dispatch')
    const taskId = requireId(input.taskId, 'invalid-dispatch', 'taskId')
    const nodeId = requireId(input.nodeId, 'invalid-dispatch', 'nodeId')
    const decision = validateDecision(input.decision, nodeId)
    const now = this._now()
    return this._transaction(() => {
      const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))
      if (!task) throw new ProtocolError(404, 'task-not-found', `task ${taskId} does not exist`)
      if (task.status !== 'queued' && task.status !== 'retrying') {
        throw new ProtocolError(409, 'dispatch-conflict', `task ${taskId} is ${task.status}, not dispatchable`)
      }
      const active = plain(this.db.prepare(`
        SELECT task_id FROM tasks WHERE session_id = ? AND task_id <> ? AND status IN ('dispatched', 'running') LIMIT 1
      `).get(task.session_id, taskId))
      if (active) throw new ProtocolError(409, 'dispatch-conflict', `session ${task.session_id} already has active task ${active.task_id}`)
      const earlier = plain(this.db.prepare(`
        SELECT task_id FROM tasks
        WHERE session_id = ? AND task_id <> ? AND status IN ('queued', 'retrying', 'dispatched', 'running')
          AND (created_at < ? OR (created_at = ? AND task_id < ?))
        LIMIT 1
      `).get(task.session_id, taskId, task.created_at, task.created_at, taskId))
      if (earlier) throw new ProtocolError(409, 'dispatch-conflict', `task ${earlier.task_id} precedes ${taskId} in session ${task.session_id}`)
      const node = plain(this.db.prepare('SELECT * FROM nodes WHERE node_id = ?').get(nodeId))
      if (!node) throw new ProtocolError(404, 'node-not-found', `node ${nodeId} is not registered`)
      if (this._effectiveNodeStatus(node, now) !== 'online') {
        throw new ProtocolError(409, 'dispatch-conflict', `node ${nodeId} is not online`)
      }
      const spec = parseJson(task.spec)
      const gaps = []
      const capabilities = parseJson(node.capabilities)
      for (const [kind, field] of [['models', 'models'], ['tools', 'tools'], ['tags', 'tags']]) {
        const have = new Set(capabilities[field] ?? [])
        for (const value of spec.required?.[field] ?? []) {
          if (!have.has(value)) gaps.push(`${kind}:${value}`)
        }
      }
      if (gaps.length > 0) {
        throw new ProtocolError(409, 'dispatch-conflict', `node ${nodeId} lacks capabilities ${gaps.join(', ')}`)
      }
      if (spec.targetNode !== undefined && spec.targetNode !== nodeId) {
        throw new ProtocolError(409, 'dispatch-conflict', `task targets node ${spec.targetNode}, not ${nodeId}`)
      }
      if (spec.cwd !== undefined
        && !workspaceInsideRoots(capabilities.roots, spec.cwd, capabilities.hardware?.platform)) {
        throw new ProtocolError(409, 'dispatch-conflict', `node ${nodeId} does not allow workspace ${spec.cwd}`)
      }
      const activeLeases = Number(this.db.prepare(
        `SELECT COUNT(*) AS count FROM leases WHERE node_id = ? AND status = 'active'`,
      ).get(nodeId).count)
      if (activeLeases >= node.max_tasks) {
        throw new ProtocolError(409, 'dispatch-conflict', `node ${nodeId} reached max_tasks ${node.max_tasks}`)
      }
      const leaseEpoch = task.lease_epoch + 1
      const expiresAt = now + this.leaseDurationMs
      this.db.prepare(`UPDATE leases SET status = 'expired', updated_at = ? WHERE task_id = ? AND status = 'active'`)
        .run(now, taskId)
      this.db.prepare(`
        INSERT INTO leases (task_id, lease_epoch, node_id, expires_at, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?)
      `).run(taskId, leaseEpoch, nodeId, expiresAt, now, now)
      this.db.prepare(`
        UPDATE tasks SET status = 'dispatched', target_node = ?, lease_epoch = ?, updated_at = ?, finished_at = NULL, waiting = NULL
        WHERE task_id = ?
      `).run(nodeId, leaseEpoch, now, taskId)
      this.db.prepare(`
        UPDATE sessions SET owner_node = ?, lease_epoch = ?, status = 'pending', updated_at = ? WHERE session_id = ?
      `).run(nodeId, leaseEpoch, now, task.session_id)
      const decisionResult = this.db.prepare(`
        INSERT INTO dispatch_decisions
          (task_id, lease_epoch, candidates, filtered_out, scores, chosen_node, reason, decided_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        taskId,
        leaseEpoch,
        JSON.stringify(decision.candidates),
        JSON.stringify(decision.filtered_out),
        JSON.stringify(decision.scores),
        decision.chosen_node,
        decision.reason,
        now,
      )
      this._insertEvent({
        type: 'task/dispatched',
        sessionId: task.session_id,
        taskId,
        leaseEpoch,
        payload: {
          task_id: taskId,
          session_id: task.session_id,
          node_id: nodeId,
          lease_epoch: leaseEpoch,
          attempt: task.attempt,
          decision_id: Number(decisionResult.lastInsertRowid),
        },
        now,
      })
      return this._parseTask(plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId)))
    })
  }

  claimTasks(input) {
    requireObject(input, 'invalid-claim', 'claim')
    const nodeId = requireId(input.nodeId, 'invalid-claim', 'nodeId')
    const limit = input.limit === undefined ? 1 : input.limit
    if (!Number.isInteger(limit) || limit < 1 || limit > DEFAULTS.maxTasksPerNode) {
      throw new ProtocolError(400, 'invalid-claim', `limit must be an integer from 1 through ${DEFAULTS.maxTasksPerNode}`)
    }
    const now = this._now()
    return this._transaction(() => {
      const node = plain(this.db.prepare('SELECT * FROM nodes WHERE node_id = ?').get(nodeId))
      if (!node) throw new ProtocolError(404, 'node-not-found', `node ${nodeId} is not registered`)
      const rows = this.db.prepare(`
        SELECT t.* FROM tasks t
        JOIN leases l ON l.task_id = t.task_id AND l.lease_epoch = t.lease_epoch
        WHERE t.status = 'dispatched' AND t.target_node = ? AND l.node_id = ?
          AND l.status = 'active' AND l.expires_at > ?
        ORDER BY t.created_at, t.task_id
        LIMIT ?
      `).all(nodeId, nodeId, now, limit)
      const claimed = []
      for (const raw of rows) {
        const task = plain(raw)
        const expiresAt = now + this.leaseDurationMs
        this.db.prepare(`UPDATE leases SET expires_at = ?, updated_at = ? WHERE task_id = ? AND lease_epoch = ? AND status = 'active'`)
          .run(expiresAt, now, task.task_id, task.lease_epoch)
        this.db.prepare(`UPDATE tasks SET status = 'running', updated_at = ? WHERE task_id = ?`)
          .run(now, task.task_id)
        this.db.prepare(`
          UPDATE sessions SET status = 'running', owner_node = ?, lease_epoch = ?, updated_at = ? WHERE session_id = ?
        `).run(nodeId, task.lease_epoch, now, task.session_id)
        this._insertEvent({
          type: 'task/running',
          sessionId: task.session_id,
          taskId: task.task_id,
          leaseEpoch: task.lease_epoch,
          payload: {
            task_id: task.task_id,
            session_id: task.session_id,
            node_id: nodeId,
            lease_epoch: task.lease_epoch,
            attempt: task.attempt,
          },
          now,
        })
        claimed.push(this._parseTask(plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(task.task_id))))
      }
      return claimed
    })
  }

  appendWorkerEvents(input) {
    requireObject(input, 'invalid-event', 'worker events')
    const nodeId = requireId(input.nodeId, 'invalid-event', 'nodeId')
    const taskId = requireId(input.taskId, 'invalid-event', 'taskId')
    const leaseEpoch = requireEpoch(input.leaseEpoch, 'invalid-event', 'leaseEpoch')
    const events = normalizeWorkerEvents(input.events, this.maxEventPayloadBytes)
    const now = this._now()
    return this._transaction(() => {
      const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))
      if (!task) throw new ProtocolError(404, 'task-not-found', `task ${taskId} does not exist`)
      if (task.target_node !== nodeId || task.lease_epoch !== leaseEpoch) {
        throw new ProtocolError(409, 'stale-lease', `task ${taskId} is not leased to ${nodeId} at epoch ${leaseEpoch}`)
      }
      if (task.status !== 'dispatched' && task.status !== 'running') {
        throw new ProtocolError(409, 'stale-lease', `task ${taskId} is ${task.status}`)
      }
      const lease = plain(this.db.prepare(
        'SELECT * FROM leases WHERE task_id = ? AND lease_epoch = ? AND node_id = ?',
      ).get(taskId, leaseEpoch, nodeId))
      if (!lease || lease.status !== 'active') {
        throw new ProtocolError(409, 'stale-lease', `lease ${taskId}/${leaseEpoch} is not active`)
      }
      if (lease.expires_at <= now) {
        throw new ProtocolError(409, 'lease-expired', `lease ${taskId}/${leaseEpoch} expired`)
      }
      let accepted = 0
      let duplicates = 0
      for (const event of events) {
        const inserted = this._insertEvent({
          type: event.type,
          sessionId: task.session_id,
          taskId,
          leaseEpoch,
          payload: event.payload,
          payloadJson: event.payloadJson,
          clientEventId: event.client_event_id,
          now,
          ignoreDuplicate: true,
        })
        if (inserted) accepted += 1
        else duplicates += 1
      }
      return { accepted, duplicates }
    })
  }

  cancelTask(input) {
    requireObject(input, 'invalid-cancel', 'cancel')
    const taskId = requireId(input.taskId, 'invalid-cancel', 'taskId')
    const now = this._now()
    return this._transaction(() => {
      const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))
      if (!task) throw new ProtocolError(404, 'task-not-found', `task ${taskId} does not exist`)
      if (task.status === 'failed' || task.status === 'succeeded') {
        throw new ProtocolError(409, 'task-not-cancellable', `task ${taskId} is already ${task.status}`)
      }
      if (task.status === 'running') {
        if (task.cancel_requested_at !== null) return { task: this._parseTask(task) }
        this.db.prepare('UPDATE tasks SET cancel_requested_at = ?, updated_at = ?, waiting = NULL WHERE task_id = ?')
          .run(now, now, taskId)
        this._insertEvent({
          type: 'task/cancel-requested',
          sessionId: task.session_id,
          taskId,
          leaseEpoch: task.lease_epoch,
          payload: {
            task_id: taskId,
            session_id: task.session_id,
            node_id: task.target_node,
            lease_epoch: task.lease_epoch,
            reason: 'cancelled by user',
          },
          now,
        })
        this._closeApprovalsForTask(taskId, task.lease_epoch, 'cancelled', 'task-cancelled', now, task.session_id)
        const pending = Number(this.db.prepare(
          `SELECT COUNT(*) AS count FROM approvals WHERE task_id = ? AND status = 'pending'`,
        ).get(taskId).count)
        if (pending === 0) {
          this.db.prepare(`
            UPDATE sessions SET status = 'running', updated_at = ? WHERE session_id = ? AND status = 'waiting_approval'
          `).run(now, task.session_id)
        }
        return {
          task: this._parseTask(plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))),
        }
      }
      if (task.status !== 'queued' && task.status !== 'retrying' && task.status !== 'dispatched') {
        throw new ProtocolError(409, 'task-not-cancellable', `task ${taskId} cannot be cancelled while ${task.status}`)
      }
      this.db.prepare(`UPDATE leases SET status = 'released', updated_at = ? WHERE task_id = ? AND status = 'active'`)
        .run(now, taskId)
      this.db.prepare(`
        UPDATE tasks SET status = 'failed', error = 'cancelled by user', cancelled_at = ?, finished_at = ?,
          updated_at = ?, cancel_requested_at = NULL, waiting = NULL, target_node = NULL
        WHERE task_id = ?
      `).run(now, now, now, taskId)
      this.db.prepare(`UPDATE sessions SET status = 'failed', updated_at = ? WHERE session_id = ?`)
        .run(now, task.session_id)
      this._insertEvent({
        type: 'task/cancelled',
        sessionId: task.session_id,
        taskId,
        leaseEpoch: task.lease_epoch,
        payload: {
          task_id: taskId,
          session_id: task.session_id,
          reason: 'cancelled by user',
          cancelled_at: now,
        },
        now,
      })
      this._closeApprovalsForTask(taskId, task.lease_epoch, 'cancelled', 'task-cancelled', now, task.session_id)
      return {
        task: this._parseTask(plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))),
      }
    })
  }

  retryTask(input) {
    requireObject(input, 'invalid-retry', 'retry')
    const taskId = requireId(input.taskId, 'invalid-retry', 'taskId')
    const now = this._now()
    return this._transaction(() => {
      const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))
      if (!task) throw new ProtocolError(404, 'task-not-found', `task ${taskId} does not exist`)
      if (task.status !== 'failed') {
        throw new ProtocolError(409, 'task-not-retryable', `task ${taskId} is ${task.status}, not failed`)
      }
      const attempt = task.attempt + 1
      this._closeApprovalsForTask(taskId, task.lease_epoch, 'cancelled', 'task-retried', now, task.session_id)
      this.db.prepare(`UPDATE leases SET status = 'released', updated_at = ? WHERE task_id = ? AND status = 'active'`)
        .run(now, taskId)
      this.db.prepare(`
        UPDATE tasks SET status = 'queued', attempt = ?, target_node = NULL, result_summary = NULL, error = NULL,
          finished_at = NULL, cancelled_at = NULL, cancel_requested_at = NULL, waiting = NULL, updated_at = ?
        WHERE task_id = ?
      `).run(attempt, now, taskId)
      this.db.prepare(`UPDATE sessions SET status = 'pending', updated_at = ? WHERE session_id = ?`)
        .run(now, task.session_id)
      this._insertEvent({
        type: 'task/retried',
        sessionId: task.session_id,
        taskId,
        payload: {
          task_id: taskId,
          session_id: task.session_id,
          attempt,
          reason: 'manual-retry',
        },
        now,
      })
      return {
        task: this._parseTask(plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))),
      }
    })
  }

  requestApproval(input) {
    requireObject(input, 'invalid-approval', 'approval request')
    const nodeId = requireId(input.nodeId, 'invalid-approval', 'nodeId')
    const taskId = requireId(input.taskId, 'invalid-approval', 'taskId')
    const leaseEpoch = requireEpoch(input.leaseEpoch, 'invalid-approval', 'leaseEpoch')
    const clientApprovalId = requireId(input.clientApprovalId, 'invalid-approval', 'clientApprovalId')
    if (typeof input.toolName !== 'string' || input.toolName.length === 0 || input.toolName.length > 128) {
      throw new ProtocolError(400, 'invalid-approval', 'toolName must be a non-empty string')
    }
    const toolName = input.toolName
    const callId = input.callId === undefined || input.callId === null
      ? null
      : typeof input.callId === 'string' && input.callId.length <= 256
        ? input.callId
        : (() => { throw new ProtocolError(400, 'invalid-approval', 'callId must be a string of at most 256 characters') })()
    const reason = input.reason === undefined || input.reason === null
      ? null
      : summarizeText(String(input.reason), 4_000)
    const now = this._now()
    return this._transaction(() => {
      const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))
      if (!task) throw new ProtocolError(404, 'task-not-found', `task ${taskId} does not exist`)
      if (task.target_node !== nodeId || task.lease_epoch !== leaseEpoch) {
        throw new ProtocolError(409, 'stale-lease', `task ${taskId} is not leased to ${nodeId} at epoch ${leaseEpoch}`)
      }
      const existing = plain(this.db.prepare(`
        SELECT * FROM approvals WHERE task_id = ? AND lease_epoch = ? AND client_approval_id = ?
      `).get(taskId, leaseEpoch, clientApprovalId))
      if (existing) return { approval: this._parseApproval(existing, task.session_id) }
      if (task.status !== 'dispatched' && task.status !== 'running') {
        throw new ProtocolError(409, 'stale-lease', `task ${taskId} is ${task.status}`)
      }
      const lease = plain(this.db.prepare(
        'SELECT * FROM leases WHERE task_id = ? AND lease_epoch = ? AND node_id = ?',
      ).get(taskId, leaseEpoch, nodeId))
      if (!lease || lease.status !== 'active') {
        throw new ProtocolError(409, 'stale-lease', `lease ${taskId}/${leaseEpoch} is not active`)
      }
      if (lease.expires_at <= now) throw new ProtocolError(409, 'lease-expired', `lease ${taskId}/${leaseEpoch} expired`)
      const approvalId = `approval-${this.idGenerator()}`
      this.db.prepare(`
        INSERT INTO approvals
          (approval_id, task_id, lease_epoch, node_id, client_approval_id, tool_name, call_id, reason, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(approvalId, taskId, leaseEpoch, nodeId, clientApprovalId, toolName, callId, reason, now)
      this.db.prepare(`UPDATE sessions SET status = 'waiting_approval', updated_at = ? WHERE session_id = ?`)
        .run(now, task.session_id)
      this._insertEvent({
        type: 'approval/requested',
        sessionId: task.session_id,
        taskId,
        leaseEpoch,
        payload: {
          approval_id: approvalId,
          task_id: taskId,
          session_id: task.session_id,
          lease_epoch: leaseEpoch,
          node_id: nodeId,
          tool_name: toolName,
          call_id: callId,
          reason,
        },
        now,
      })
      const approval = plain(this.db.prepare('SELECT * FROM approvals WHERE approval_id = ?').get(approvalId))
      return { approval: this._parseApproval(approval, task.session_id) }
    })
  }

  pollApprovals(input) {
    requireObject(input, 'invalid-approval', 'approval poll')
    const nodeId = requireId(input.nodeId, 'invalid-approval', 'nodeId')
    if (!Array.isArray(input.approvalIds)) {
      throw new ProtocolError(400, 'invalid-approval', 'approvalIds must be an array')
    }
    if (input.approvalIds.length > 100) {
      throw new ProtocolError(400, 'invalid-approval', 'approvalIds has too many items')
    }
    const ids = [...new Set(input.approvalIds.map(id => requireId(id, 'invalid-approval', 'approvalId')))]
    if (ids.length === 0) return { approvals: [] }
    const placeholders = ids.map(() => '?').join(', ')
    const rows = this.db.prepare(`
      SELECT a.*, t.session_id FROM approvals a JOIN tasks t ON t.task_id = a.task_id
      WHERE a.node_id = ? AND a.approval_id IN (${placeholders})
      ORDER BY a.created_at, a.approval_id
    `).all(nodeId, ...ids).map(raw => {
      const row = plain(raw)
      return this._parseApproval(row, row.session_id)
    })
    return { approvals: rows }
  }

  decideApproval(input) {
    requireObject(input, 'invalid-approval', 'approval decision')
    const approvalId = requireId(input.approvalId, 'invalid-approval', 'approvalId')
    if (input.decision !== 'approved' && input.decision !== 'rejected') {
      throw new ProtocolError(400, 'invalid-approval', 'decision must be approved or rejected')
    }
    const decision = input.decision
    const now = this._now()
    return this._transaction(() => {
      const approval = plain(this.db.prepare('SELECT * FROM approvals WHERE approval_id = ?').get(approvalId))
      if (!approval) throw new ProtocolError(404, 'approval-not-found', `approval ${approvalId} does not exist`)
      const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(approval.task_id))
      const sessionId = task?.session_id
      if (approval.status !== 'pending') {
        if (approval.status === decision) {
          return { approval: this._parseApproval(approval, sessionId), idempotent: true }
        }
        throw new ProtocolError(409, 'approval-already-decided', `approval ${approvalId} is ${approval.status}`)
      }
      this.db.prepare('UPDATE approvals SET status = ?, decided_at = ? WHERE approval_id = ?')
        .run(decision, now, approvalId)
      this._insertEvent({
        type: 'approval/decided',
        sessionId,
        taskId: approval.task_id,
        leaseEpoch: approval.lease_epoch,
        payload: {
          approval_id: approvalId,
          task_id: approval.task_id,
          session_id: sessionId,
          lease_epoch: approval.lease_epoch,
          decision,
          tool_name: approval.tool_name,
          call_id: approval.call_id,
        },
        now,
      })
      const remaining = Number(this.db.prepare(
        `SELECT COUNT(*) AS count FROM approvals WHERE task_id = ? AND status = 'pending'`,
      ).get(approval.task_id).count)
      if (remaining === 0 && task && (task.status === 'dispatched' || task.status === 'running')) {
        this.db.prepare(`
          UPDATE sessions SET status = 'running', updated_at = ? WHERE session_id = ? AND status = 'waiting_approval'
        `).run(now, task.session_id)
      }
      const updated = plain(this.db.prepare('SELECT * FROM approvals WHERE approval_id = ?').get(approvalId))
      return { approval: this._parseApproval(updated, sessionId), idempotent: false }
    })
  }

  completeTask(input) {
    requireObject(input, 'invalid-completion', 'completion')
    const nodeId = requireId(input.nodeId, 'invalid-completion', 'nodeId')
    const taskId = requireId(input.taskId, 'invalid-completion', 'taskId')
    const leaseEpoch = requireEpoch(input.leaseEpoch, 'invalid-completion', 'leaseEpoch')
    if (input.outcome !== 'succeeded' && input.outcome !== 'failed') {
      throw new ProtocolError(400, 'invalid-completion', 'outcome must be succeeded or failed')
    }
    const cancelled = input.cancelled === true
    if (cancelled && input.outcome !== 'failed') {
      throw new ProtocolError(400, 'invalid-completion', 'cancelled completion must have outcome failed')
    }
    const summary = input.summary === undefined ? null : summarizeText(String(input.summary), this.maxSummaryLength)
    const error = input.error === undefined
      ? (cancelled ? 'cancelled by user' : null)
      : summarizeText(String(input.error), this.maxSummaryLength)
    const artifactIds = input.artifacts === undefined ? [] : input.artifacts
    if (!Array.isArray(artifactIds)) throw new ProtocolError(400, 'invalid-completion', 'artifacts must be an array')
    const uniqueArtifactIds = [...new Set(artifactIds.map(id => requireId(id, 'invalid-completion', 'artifact id')))]
    const now = this._now()
    return this._transaction(() => {
      const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))
      if (!task) throw new ProtocolError(404, 'task-not-found', `task ${taskId} does not exist`)
      if (task.status === 'succeeded' || task.status === 'failed') {
        if (task.status === input.outcome && task.lease_epoch === leaseEpoch && task.target_node === nodeId) {
          return { task: this._parseTask(task), idempotent: true }
        }
        throw new ProtocolError(
          409,
          task.status === input.outcome ? 'stale-lease' : 'completion-conflict',
          `task ${taskId} already finished as ${task.status} at epoch ${task.lease_epoch}`,
        )
      }
      if (task.status !== 'dispatched' && task.status !== 'running') {
        throw new ProtocolError(409, 'stale-lease', `task ${taskId} is ${task.status}`)
      }
      if (task.target_node !== nodeId || task.lease_epoch !== leaseEpoch) {
        throw new ProtocolError(409, 'stale-lease', `task ${taskId} is not leased to ${nodeId} at epoch ${leaseEpoch}`)
      }
      const lease = plain(this.db.prepare(
        'SELECT * FROM leases WHERE task_id = ? AND lease_epoch = ? AND node_id = ?',
      ).get(taskId, leaseEpoch, nodeId))
      if (!lease || lease.status !== 'active') {
        throw new ProtocolError(409, 'stale-lease', `lease ${taskId}/${leaseEpoch} is not active`)
      }
      if (lease.expires_at <= now) {
        throw new ProtocolError(409, 'lease-expired', `lease ${taskId}/${leaseEpoch} expired`)
      }
      for (const artifactId of uniqueArtifactIds) {
        const artifact = plain(this.db.prepare('SELECT * FROM artifacts WHERE artifact_id = ?').get(artifactId))
        if (!artifact || artifact.task_id !== taskId || artifact.lease_epoch !== leaseEpoch) {
          throw new ProtocolError(400, 'invalid-artifacts', `artifact ${artifactId} does not belong to this task attempt`)
        }
      }
      this.db.prepare(`
        UPDATE tasks SET status = ?, result_summary = ?, error = ?, finished_at = ?, updated_at = ?,
          cancelled_at = CASE WHEN ? THEN ? ELSE cancelled_at END,
          cancel_requested_at = NULL, waiting = NULL
        WHERE task_id = ?
      `).run(input.outcome, summary, error, now, now, cancelled ? 1 : 0, now, taskId)
      this.db.prepare(`
        UPDATE leases SET status = ?, updated_at = ? WHERE task_id = ? AND lease_epoch = ?
      `).run(input.outcome === 'succeeded' ? 'completed' : 'released', now, taskId, leaseEpoch)
      this.db.prepare('UPDATE sessions SET status = ?, updated_at = ? WHERE session_id = ?')
        .run(input.outcome === 'succeeded' ? 'completed' : 'failed', now, task.session_id)
      this._insertEvent({
        type: input.outcome === 'succeeded'
          ? 'task/succeeded'
          : cancelled ? 'task/cancelled' : 'task/failed',
        sessionId: task.session_id,
        taskId,
        leaseEpoch,
        payload: {
          task_id: taskId,
          session_id: task.session_id,
          node_id: nodeId,
          lease_epoch: leaseEpoch,
          summary,
          error,
          cancelled,
          artifacts: uniqueArtifactIds,
        },
        now,
      })
      this._closeApprovalsForTask(taskId, leaseEpoch, 'cancelled', 'task-completed', now, task.session_id)
      return {
        task: this._parseTask(plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))),
        idempotent: false,
      }
    })
  }

  saveArtifact(input) {
    requireObject(input, 'invalid-artifact', 'artifact')
    const nodeId = requireId(input.nodeId, 'invalid-artifact', 'nodeId')
    const taskId = requireId(input.taskId, 'invalid-artifact', 'taskId')
    const leaseEpoch = requireEpoch(input.leaseEpoch, 'invalid-artifact', 'leaseEpoch')
    if (typeof input.kind !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(input.kind)) {
      throw new ProtocolError(400, 'invalid-artifact', 'kind must be a lowercase identifier')
    }
    const kind = input.kind
    if (typeof input.name !== 'string' || input.name.trim() === '' || input.name.length > 255) {
      throw new ProtocolError(400, 'invalid-artifact', 'name must be a non-empty string of at most 255 characters')
    }
    const name = input.name
    const data = Buffer.isBuffer(input.data)
      ? input.data
      : input.data instanceof Uint8Array
        ? Buffer.from(input.data)
        : typeof input.data === 'string'
          ? Buffer.from(input.data)
          : null
    if (!data) throw new ProtocolError(400, 'invalid-artifact', 'data must be a Buffer, Uint8Array, or string')
    if (data.byteLength > this.maxArtifactBytes) {
      throw new ProtocolError(413, 'artifact-too-large', `artifact exceeds ${this.maxArtifactBytes} bytes`)
    }
    const checksum = createHash('sha256').update(data).digest('hex')
    if (input.checksum !== undefined) {
      if (typeof input.checksum !== 'string' || input.checksum.toLowerCase() !== checksum) {
        throw new ProtocolError(400, 'artifact-checksum-mismatch', 'artifact checksum does not match content')
      }
    }
    const now = this._now()
    return this._transaction(() => {
      const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId))
      if (!task) throw new ProtocolError(404, 'task-not-found', `task ${taskId} does not exist`)
      if (task.target_node !== nodeId || task.lease_epoch !== leaseEpoch) {
        throw new ProtocolError(409, 'stale-lease', `task ${taskId} is not leased to ${nodeId} at epoch ${leaseEpoch}`)
      }
      const existing = plain(this.db.prepare(`
        SELECT * FROM artifacts WHERE task_id = ? AND lease_epoch = ? AND kind = ? AND checksum = ?
      `).get(taskId, leaseEpoch, kind, checksum))
      if (existing) return { artifact: this._parseArtifact(existing), created: false }
      if (task.status !== 'dispatched' && task.status !== 'running') {
        throw new ProtocolError(409, 'stale-lease', `task ${taskId} is ${task.status}`)
      }
      const lease = plain(this.db.prepare(
        'SELECT * FROM leases WHERE task_id = ? AND lease_epoch = ? AND node_id = ?',
      ).get(taskId, leaseEpoch, nodeId))
      if (!lease || lease.status !== 'active') {
        throw new ProtocolError(409, 'stale-lease', `lease ${taskId}/${leaseEpoch} is not active`)
      }
      if (lease.expires_at <= now) throw new ProtocolError(409, 'lease-expired', `lease ${taskId}/${leaseEpoch} expired`)
      const artifactId = `artifact-${this.idGenerator()}`
      const uri = `artifacts/${artifactId}`
      const filePath = join(this.storageDir, uri)
      mkdirSync(dirname(filePath), { recursive: true })
      const temporary = `${filePath}.${process.pid}.${this.idGenerator()}.tmp`
      writeFileSync(temporary, data)
      renameSync(temporary, filePath)
      try {
        this.db.prepare(`
          INSERT INTO artifacts (artifact_id, task_id, lease_epoch, kind, name, uri, size, checksum, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(artifactId, taskId, leaseEpoch, kind, name, uri, data.byteLength, checksum, now)
      } catch (error) {
        rmSync(filePath, { force: true })
        throw error
      }
      this._insertEvent({
        type: 'artifact/created',
        sessionId: task.session_id,
        taskId,
        leaseEpoch,
        payload: {
          artifact_id: artifactId,
          task_id: taskId,
          session_id: task.session_id,
          lease_epoch: leaseEpoch,
          kind,
          name,
          size: data.byteLength,
          checksum,
        },
        now,
      })
      const artifact = plain(this.db.prepare('SELECT * FROM artifacts WHERE artifact_id = ?').get(artifactId))
      return { artifact: this._parseArtifact(artifact), created: true }
    })
  }

  sweep() {
    const now = this._now()
    return this._transaction(() => {
      const expired = this.db.prepare(
        `SELECT * FROM leases WHERE status = 'active' AND expires_at <= ? ORDER BY expires_at, task_id`,
      ).all(now)
      let retriedTasks = 0
      let cancelledTasks = 0
      let approvalsCancelled = 0
      for (const raw of expired) {
        const lease = plain(raw)
        this.db.prepare(`UPDATE leases SET status = 'expired', updated_at = ? WHERE task_id = ? AND lease_epoch = ?`)
          .run(now, lease.task_id, lease.lease_epoch)
        const task = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(lease.task_id))
        if (!task) continue
        approvalsCancelled += this._closeApprovalsForTask(
          lease.task_id, lease.lease_epoch, 'expired', 'lease-expired', now, task.session_id,
        )
        if (task.lease_epoch !== lease.lease_epoch || task.target_node !== lease.node_id) continue
        if (task.status !== 'dispatched' && task.status !== 'running') continue
        if (task.cancel_requested_at !== null) {
          this.db.prepare(`
            UPDATE tasks SET status = 'failed', error = 'cancelled by user', cancelled_at = ?, finished_at = ?,
              updated_at = ?, cancel_requested_at = NULL, waiting = NULL
            WHERE task_id = ?
          `).run(now, now, now, task.task_id)
          this.db.prepare(`UPDATE sessions SET status = 'failed', updated_at = ? WHERE session_id = ?`)
            .run(now, task.session_id)
          this._insertEvent({
            type: 'task/cancelled',
            sessionId: task.session_id,
            taskId: task.task_id,
            leaseEpoch: lease.lease_epoch,
            payload: {
              task_id: task.task_id,
              session_id: task.session_id,
              node_id: lease.node_id,
              lease_epoch: lease.lease_epoch,
              reason: 'cancelled by user',
              cancelled_at: now,
            },
            now,
          })
          cancelledTasks += 1
          continue
        }
        const attempt = task.attempt + 1
        this.db.prepare(`
          UPDATE tasks SET status = 'retrying', attempt = ?, target_node = NULL, updated_at = ?, finished_at = NULL
          WHERE task_id = ?
        `).run(attempt, now, task.task_id)
        this.db.prepare(`
          UPDATE sessions SET owner_node = NULL, status = 'unassigned', updated_at = ? WHERE session_id = ?
        `).run(now, task.session_id)
        this._insertEvent({
          type: 'task/retrying',
          sessionId: task.session_id,
          taskId: task.task_id,
          leaseEpoch: lease.lease_epoch,
          payload: {
            task_id: task.task_id,
            session_id: task.session_id,
            node_id: lease.node_id,
            lease_epoch: lease.lease_epoch,
            attempt,
            reason: 'lease-expired',
          },
          now,
        })
        retriedTasks += 1
      }
      const offline = this.db.prepare(
        `SELECT * FROM nodes WHERE status = 'online' AND last_heartbeat + ? <= ?`,
      ).all(this.heartbeatTimeoutMs, now)
      for (const raw of offline) {
        const node = plain(raw)
        this.db.prepare(`UPDATE nodes SET status = 'offline', updated_at = ? WHERE node_id = ?`).run(now, node.node_id)
        this._insertEvent({
          type: 'node/offline',
          payload: { node_id: node.node_id, last_heartbeat: node.last_heartbeat },
          now,
        })
      }
      return {
        expiredLeases: expired.length,
        retriedTasks,
        cancelledTasks,
        approvalsCancelled,
        offlineNodes: offline.length,
      }
    })
  }

  getNodes() {
    const now = this._now()
    return this.db.prepare(`
      SELECT n.*, (
        SELECT COUNT(*) FROM leases l WHERE l.node_id = n.node_id AND l.status = 'active'
      ) AS active_leases
      FROM nodes n
      WHERE NOT EXISTS (SELECT 1 FROM hidden_nodes h WHERE h.node_id = n.node_id)
      ORDER BY n.node_id
    `).all().map(row => this._parseNode(plain(row), now))
  }

  getSetting(key, fallback = undefined) {
    if (typeof key !== 'string' || key.length === 0) throw new TypeError('setting key must be a non-empty string')
    const row = plain(this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key))
    return row ? row.value : fallback
  }

  setSetting(key, value) {
    if (typeof key !== 'string' || key.length === 0) throw new TypeError('setting key must be a non-empty string')
    if (typeof value !== 'string') throw new TypeError('setting value must be a string')
    const now = this._now()
    return this._transaction(() => {
      this.db.prepare(`
        INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `).run(key, value, now)
      return value
    })
  }

  getTask(taskId) {
    const id = requireId(taskId, 'invalid-task', 'taskId')
    const row = plain(this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(id))
    if (!row) throw new ProtocolError(404, 'task-not-found', `task ${id} does not exist`)
    return this._parseTask(row)
  }

  getSession(sessionId) {
    const id = requireId(sessionId, 'invalid-session', 'sessionId')
    const row = plain(this.db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(id))
    if (!row) throw new ProtocolError(404, 'session-not-found', `session ${id} does not exist`)
    return this._parseSession(row)
  }

  getTaskDetail(taskId) {
    const task = this.getTask(taskId)
    const session = this.getSession(task.session_id)
    const decisions = this.db.prepare(
      'SELECT * FROM dispatch_decisions WHERE task_id = ? ORDER BY lease_epoch, decision_id',
    ).all(task.task_id).map(row => this._parseDecision(plain(row)))
    const leases = this.db.prepare(
      'SELECT * FROM leases WHERE task_id = ? ORDER BY lease_epoch',
    ).all(task.task_id).map(row => plain(row))
    const artifacts = this.db.prepare(
      'SELECT * FROM artifacts WHERE task_id = ? ORDER BY created_at, artifact_id',
    ).all(task.task_id).map(row => this._parseArtifact(plain(row)))
    const events = this.db.prepare(
      'SELECT * FROM events WHERE task_id = ? ORDER BY event_id',
    ).all(task.task_id).map(row => this._parseEvent(plain(row)))
    const approvals = this.db.prepare(
      'SELECT * FROM approvals WHERE task_id = ? ORDER BY created_at, approval_id',
    ).all(task.task_id).map(row => this._parseApproval(plain(row), task.session_id))
    return { task, session, decisions, leases, artifacts, events, approvals }
  }

  getSessionDetail(sessionId) {
    const session = this.getSession(sessionId)
    const tasks = this.db.prepare(
      'SELECT * FROM tasks WHERE session_id = ? ORDER BY created_at, task_id',
    ).all(session.session_id).map(row => this._parseTask(plain(row)))
    const events = this.db.prepare(
      'SELECT * FROM events WHERE session_id = ? ORDER BY event_id',
    ).all(session.session_id).map(row => this._parseEvent(plain(row)))
    const artifacts = this.db.prepare(`
      SELECT a.* FROM artifacts a JOIN tasks t ON t.task_id = a.task_id
      WHERE t.session_id = ? ORDER BY a.created_at, a.artifact_id
    `).all(session.session_id).map(row => this._parseArtifact(plain(row)))
    const approvals = this.db.prepare(`
      SELECT a.* FROM approvals a JOIN tasks t ON t.task_id = a.task_id
      WHERE t.session_id = ? ORDER BY a.created_at, a.approval_id
    `).all(session.session_id).map(row => this._parseApproval(plain(row), session.session_id))
    return { session, tasks, events, artifacts, approvals }
  }

  getArtifactContent(artifactId) {
    const id = requireId(artifactId, 'invalid-artifact', 'artifactId')
    const artifact = plain(this.db.prepare('SELECT * FROM artifacts WHERE artifact_id = ?').get(id))
    if (!artifact) return null
    const filePath = resolve(this.storageDir, artifact.uri)
    if (filePath !== this.storageDir && !filePath.startsWith(`${this.storageDir}${sep}`)) return null
    if (!existsSync(filePath)) return null
    return { artifact: this._parseArtifact(artifact), path: filePath }
  }

  getEventsAfter(after = 0, limit = 500) {
    if (!Number.isInteger(after) || after < 0) throw new ProtocolError(400, 'invalid-cursor', 'after must be a non-negative integer')
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new ProtocolError(400, 'invalid-cursor', 'limit must be an integer from 1 through 1000')
    }
    return this.db.prepare(
      'SELECT * FROM events WHERE event_id > ? ORDER BY event_id LIMIT ?',
    ).all(after, limit).map(row => this._parseEvent(plain(row)))
  }

  getLatestCursor() {
    return Number(this.db.prepare('SELECT COALESCE(MAX(event_id), 0) AS cursor FROM events').get().cursor)
  }

  setNodeInventory(nodeId, inventory) {
    requireId(nodeId, 'invalid-inventory', 'nodeId')
    requireObject(inventory, 'invalid-inventory', 'inventory')
    if (!Array.isArray(inventory.workspaces) || !Array.isArray(inventory.sessions)) {
      throw new ProtocolError(400, 'invalid-inventory', 'inventory.workspaces and inventory.sessions must be arrays')
    }
    if (inventory.workspaces.length > 200 || inventory.sessions.length > 200) {
      throw new ProtocolError(400, 'invalid-inventory', 'inventory contains too many workspaces or sessions')
    }
    const receivedAt = this._now()
    const previous = this._nodeInventories.get(nodeId)
    const previousBySession = new Map((previous?.sessions ?? []).map(session => [session.session_id, session]))
    const sessions = inventory.sessions.map(session => {
      const old = previousBySession.get(session.session_id)
      return old?.history_full === true
        ? { ...session, history: old.history, history_full: true }
        : session
    })
    const normalized = {
      node_id: nodeId,
      received_at: receivedAt,
      generated_at: typeof inventory.generated_at === 'number' ? inventory.generated_at : receivedAt,
      workspaces: inventory.workspaces,
      sessions,
      session_total: Number.isInteger(inventory.session_total) ? inventory.session_total : inventory.sessions.length,
      subagent_total: Number.isInteger(inventory.subagent_total) ? inventory.subagent_total : 0,
      page_proxy: inventory.page_proxy === true,
      ...(typeof inventory.page_proxy_token === 'string' && inventory.page_proxy_token.length > 0 && inventory.page_proxy_token.length <= 4_096
        ? { page_proxy_token: inventory.page_proxy_token }
        : {}),
      truncated: inventory.truncated === true,
      ...(typeof inventory.page_url === 'string' && /^https?:\/\//.test(inventory.page_url) && inventory.page_url.length <= 2_048
        ? { page_url: inventory.page_url }
        : {}),
      ...(typeof inventory.page_error === 'string' && inventory.page_error.length > 0
        ? { page_error: inventory.page_error.slice(0, 500) }
        : {}),
      ...(typeof inventory.page_login_url === 'string' && /^https:\/\//.test(inventory.page_login_url) && inventory.page_login_url.length <= 2_048
        ? { page_login_url: inventory.page_login_url }
        : {}),
      ...(typeof inventory.page_mode === 'string' ? { page_mode: inventory.page_mode.slice(0, 32) } : {}),
      ...(typeof inventory.page_state === 'string' ? { page_state: inventory.page_state.slice(0, 32) } : {}),
    }
    this._nodeInventories.set(nodeId, normalized)
    return normalized
  }

  getNodeInventories() {
    return [...this._nodeInventories.values()]
  }

  requestSessionHistory(input) {
    requireObject(input, 'invalid-history-request', 'history request')
    const nodeId = requireId(input.nodeId, 'invalid-history-request', 'nodeId')
    const sessionId = requireId(input.sessionId, 'invalid-history-request', 'sessionId')
    const inventory = this._nodeInventories.get(nodeId)
    if (inventory === undefined) {
      throw new ProtocolError(409, 'inventory-unavailable', `node ${nodeId} has not reported an inventory`)
    }
    if (!inventory.sessions.some(session => session.session_id === sessionId)) {
      throw new ProtocolError(404, 'session-not-reported', `session ${sessionId} is not in the latest inventory`)
    }
    const now = this._now()
    for (const [requestId, request] of this._historyRequests) {
      if (now - request.createdAt > 60_000) this._historyRequests.delete(requestId)
    }
    if ([...this._historyRequests.values()].some(request => request.nodeId === nodeId && request.sessionId === sessionId)) {
      throw new ProtocolError(409, 'history-request-pending', 'a history request for this session is already pending')
    }
    if (this._historyRequests.size >= 500) {
      throw new ProtocolError(429, 'history-request-limit', 'too many pending history requests')
    }
    const requestId = `hist-${randomUUID()}`
    this._historyRequests.set(requestId, {
      requestId,
      nodeId,
      sessionId,
      full: input.full === true,
      delivered: false,
      createdAt: now,
    })
    return { request_id: requestId, node_id: nodeId, session_id: sessionId, full: input.full === true }
  }

  takeHistoryRequests(nodeId) {
    const selected = []
    const now = this._now()
    for (const [requestId, request] of this._historyRequests) {
      if (now - request.createdAt > 60_000) {
        this._historyRequests.delete(requestId)
        continue
      }
      if (request.nodeId !== nodeId || request.delivered === true) continue
      request.delivered = true
      selected.push({ request_id: requestId, session_id: request.sessionId, full: request.full === true })
    }
    return selected.sort((left, right) => left.request_id.localeCompare(right.request_id))
  }

  completeHistoryRequest(input) {
    requireObject(input, 'invalid-history-result', 'history result')
    const requestId = requireId(input.requestId, 'invalid-history-result', 'requestId')
    const nodeId = requireId(input.nodeId, 'invalid-history-result', 'nodeId')
    const sessionId = requireId(input.sessionId, 'invalid-history-result', 'sessionId')
    const request = this._historyRequests.get(requestId)
    this._historyRequests.delete(requestId)
    const inventory = this._nodeInventories.get(nodeId)
    const session = inventory?.sessions.find(item => item.session_id === sessionId)
    if (session === undefined) {
      return { updated: false, request_id: requestId }
    }
    if (Array.isArray(input.history)) {
      const full = request?.full === true
      session.history = input.history.slice(-(full ? 1_000 : 50))
      session.history_full = full
      delete session.history_error
      return { updated: true, request_id: requestId, history_full: full }
    }
    if (typeof input.error === 'string' && input.error.length > 0) {
      session.history_error = input.error.slice(0, 500)
    } else {
      return { updated: false, request_id: requestId }
    }
    return { updated: true, request_id: requestId }
  }

  getSnapshot(options = {}) {
    const now = this._now()
    const inventoryMode = options.inventory === 'summary' ? 'summary' : 'full'
    const nodes = this.getNodes()
    const nodeIds = new Set(nodes.map(node => node.node_id))
    const sessions = this.db.prepare(
      'SELECT * FROM sessions ORDER BY updated_at DESC, session_id DESC',
    ).all().map(row => this._parseSession(plain(row)))
    const tasks = this.db.prepare(
      'SELECT * FROM tasks ORDER BY created_at DESC, task_id DESC',
    ).all().map(row => this._parseTask(plain(row)))
    const decisions = this.db.prepare(
      'SELECT * FROM dispatch_decisions ORDER BY decided_at DESC, decision_id DESC LIMIT 100',
    ).all().map(row => this._parseDecision(plain(row)))
    const activeLeases = this.db.prepare(
      `SELECT * FROM leases WHERE status = 'active' ORDER BY expires_at, task_id`,
    ).all().map(row => plain(row))
    const pendingApprovals = this.db.prepare(`
      SELECT a.*, t.session_id FROM approvals a JOIN tasks t ON t.task_id = a.task_id
      WHERE a.status = 'pending' ORDER BY a.created_at, a.approval_id
    `).all().map(raw => {
      const row = plain(raw)
      return this._parseApproval(row, row.session_id)
    })
    const counts = { queued: 0, active: 0, succeeded: 0, failed: 0 }
    for (const task of tasks) {
      if (task.status === 'queued') counts.queued += 1
      else if (task.status === 'dispatched' || task.status === 'running' || task.status === 'retrying') counts.active += 1
      else if (task.status === 'succeeded') counts.succeeded += 1
      else if (task.status === 'failed') counts.failed += 1
    }
    const inventories = [...this._nodeInventories.values()].filter(inventory => nodeIds.has(inventory.node_id))
    const nodeInventories = inventoryMode === 'summary'
      ? inventories.map(inventory => ({
        node_id: inventory.node_id,
        received_at: inventory.received_at,
        generated_at: inventory.generated_at,
        page_proxy: inventory.page_proxy === true,
        ...(typeof inventory.page_proxy_token === 'string' ? { page_proxy_token: inventory.page_proxy_token } : {}),
        page_mode: inventory.page_mode,
        page_state: inventory.page_state,
        session_total: inventory.session_total,
        subagent_total: inventory.subagent_total,
        truncated: inventory.truncated,
      }))
      : inventories
    return {
      cursor: this.getLatestCursor(),
      now,
      nodes,
      node_inventories: nodeInventories,
      sessions,
      tasks,
      decisions,
      active_leases: activeLeases,
      pending_approvals: pendingApprovals,
      summary: {
        nodes_total: nodes.length,
        nodes_online: nodes.filter(node => node.status === 'online').length,
        active_tasks: counts.active,
        queued_tasks: counts.queued,
        succeeded_tasks: counts.succeeded,
        failed_tasks: counts.failed,
        pending_approvals: pendingApprovals.length,
      },
    }
  }

  createEnrollmentToken() {
    const token = `dshnode1.${randomBytes(32).toString('hex')}`
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const now = this._now()
    this._transaction(() => {
      this.db.prepare('INSERT INTO node_tokens (token_hash, node_id, created_at, bound_at, revoked_at) VALUES (?, NULL, ?, NULL, NULL)')
        .run(tokenHash, now)
    })
    return token
  }

  verifyNodeToken(token) {
    if (typeof token !== 'string' || !token.startsWith('dshnode1.')) return undefined
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const row = plain(this.db.prepare('SELECT * FROM node_tokens WHERE token_hash = ?').get(tokenHash))
    if (!row || row.revoked_at !== null) return undefined
    return { tokenHash, nodeId: row.node_id, bound: row.node_id !== null }
  }

  bindNodeToken(tokenHash, nodeId) {
    requireId(nodeId, 'invalid-node', 'nodeId')
    return this._transaction(() => {
      const row = plain(this.db.prepare('SELECT * FROM node_tokens WHERE token_hash = ?').get(tokenHash))
      if (!row) throw new ProtocolError(401, 'worker-token-not-found', 'worker token was not issued by this cluster')
      if (row.revoked_at !== null) throw new ProtocolError(403, 'worker-token-revoked', 'worker token was revoked')
      if (row.node_id !== null && row.node_id !== nodeId) {
        throw new ProtocolError(403, 'worker-token-mismatch', 'worker token is bound to another node')
      }
      if (row.node_id === null) {
        this.db.prepare('UPDATE node_tokens SET node_id = ?, bound_at = ? WHERE token_hash = ?')
          .run(nodeId, this._now(), tokenHash)
      }
      return { tokenHash, nodeId, bound: true }
    })
  }

  revokeNodeTokens(nodeId) {
    requireId(nodeId, 'invalid-node', 'nodeId')
    return this._transaction(() => {
      const result = this.db.prepare('UPDATE node_tokens SET revoked_at = ? WHERE node_id = ? AND revoked_at IS NULL')
        .run(this._now(), nodeId)
      return Number(result.changes)
    })
  }

  close() {
    if (this._closed) return
    this._closed = true
    this._listeners.clear()
    try { this.db.close() } catch {}
  }
}
