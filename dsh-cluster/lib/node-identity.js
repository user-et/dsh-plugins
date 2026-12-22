/** Persistent default node identity for a DSH profile. */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { hostname as osHostname } from 'node:os'
import { dirname, join } from 'node:path'

const NODE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

export function nodeIdentityPath(profileDir) {
  return join(profileDir, 'cluster', 'node-id')
}

function writeIdentity(filePath, nodeId) {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(temp, `${nodeId}\n`, { mode: 0o600 })
    chmodSync(temp, 0o600)
    renameSync(temp, filePath)
    chmodSync(filePath, 0o600)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

function readIdentity(filePath) {
  if (!existsSync(filePath)) return undefined
  try {
    const value = readFileSync(filePath, 'utf8').trim()
    return NODE_ID_PATTERN.test(value) ? value : undefined
  } catch {
    return undefined
  }
}

export function resolveNodeId(options = {}) {
  if (typeof options.explicit === 'string' && options.explicit.length > 0) return options.explicit
  const filePath = typeof options.profileDir === 'string' && options.profileDir.length > 0
    ? nodeIdentityPath(options.profileDir)
    : undefined
  if (filePath !== undefined) {
    const saved = readIdentity(filePath)
    if (saved !== undefined) return saved
  }
  const host = typeof options.hostname === 'string' && options.hostname.length > 0 ? options.hostname : osHostname()
  const profile = typeof options.profileName === 'string' && options.profileName.length > 0 ? options.profileName : ''
  const generated = `node-${host}${profile ? `-${profile}` : ''}`
  const nodeId = NODE_ID_PATTERN.test(generated) ? generated : `node-${host}-${profile || 'worker'}`.replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 128)
  if (filePath !== undefined) {
    try { writeIdentity(filePath, nodeId) } catch {}
  }
  return nodeId
}
