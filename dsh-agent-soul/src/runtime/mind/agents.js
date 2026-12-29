const safeId = id => {
  const value = String(id ?? '')
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new Error('invalid constraint id for AGENTS marker')
  return value
}
const marker = id => `<!-- dsh-agent-soul-constraint:${safeId(id)} -->`
const endMarker = id => `<!-- /dsh-agent-soul-constraint:${safeId(id)} -->`

function assertSafeAdapter(agents) {
  if (agents?.safe !== true || typeof agents.readVersioned !== 'function' || typeof agents.writeCAS !== 'function') {
    throw new Error('safe versioned AGENTS adapter is required')
  }
}

function assertScope(scope, workspaceId) {
  if (scope === 'global' && !workspaceId) return
  if (scope === 'workspace' && typeof workspaceId === 'string' && workspaceId.trim()) return
  throw new Error('invalid AGENTS scope')
}

function assertVersionedDocument(document) {
  if (!document || typeof document.content !== 'string' || !Object.hasOwn(document, 'version')) {
    throw new Error('versioned AGENTS document is unavailable')
  }
}

function assertMarkerPair(content, id) {
  const start = marker(id)
  const end = endMarker(id)
  const escapedStart = start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const escapedEnd = end.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matches = [...content.matchAll(new RegExp(`${escapedStart}|${escapedEnd}`, 'g'))].map(item => item[0])
  if (matches.length !== 0 && (matches.length !== 2 || matches[0] !== start || matches[1] !== end)) {
    throw new Error('AGENTS constraint marker integrity check failed')
  }
  return { start, end, escapedStart, escapedEnd, present: matches.length === 2 }
}

export function markedConstraintBlock(candidate) {
  return `${marker(candidate.id)}\n${candidate.text.trim()}\n${endMarker(candidate.id)}`
}

export async function promoteGovernanceRule({ candidate, agents, archive, scope = candidate.scope, workspaceId = candidate.workspaceId }) {
  if (!candidate || candidate.status !== 'candidate') throw new Error('only a candidate constraint can be promoted')
  assertSafeAdapter(agents)
  assertScope(scope, workspaceId)
  const document = await agents.readVersioned(scope, workspaceId)
  assertVersionedDocument(document)
  const block = markedConstraintBlock(candidate)
  const content = document.content
  const markers = assertMarkerPair(content, candidate.id)
  const next = markers.present ? content : `${content}${content && !content.endsWith('\n') ? '\n' : ''}${block}\n`
  if (next !== content) await agents.writeCAS(scope, workspaceId, next, document.version)
  await archive(candidate.id)
  return { ...candidate, status: 'archived', marker: marker(candidate.id) }
}

export async function revokeGovernanceRule({ candidate, agents, revoke, scope = candidate.scope, workspaceId = candidate.workspaceId, at }) {
  if (!candidate) throw new Error('constraint candidate not found')
  assertSafeAdapter(agents)
  assertScope(scope, workspaceId)
  const document = await agents.readVersioned(scope, workspaceId)
  assertVersionedDocument(document)
  const markers = assertMarkerPair(document.content, candidate.id)
  const next = markers.present
    ? document.content.replace(new RegExp(`\\n?${markers.escapedStart}\\n[\\s\\S]*?${markers.escapedEnd}\\n?`), '')
    : document.content
  if (next !== document.content) await agents.writeCAS(scope, workspaceId, next, document.version)
  if (typeof revoke !== 'function') throw new Error('constraint revoke operation is required')
  return revoke(candidate.id, at)
}

export { marker as constraintMarker }
