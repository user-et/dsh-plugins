/** Profile-local marker that switches a DSH node into cluster worker mode. */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { encodeJoinCode, parseJoinCode } from '../scheduler/tailscale.js'

export function workerJoinPath(profileDir) {
  if (typeof profileDir !== 'string' || profileDir.length === 0) {
    throw new TypeError('worker join requires a profile directory')
  }
  return join(profileDir, 'cluster', 'worker-join')
}

export function hasWorkerJoin(profileDir) {
  if (typeof profileDir !== 'string' || profileDir.length === 0) return false
  return existsSync(workerJoinPath(profileDir))
}

export function readWorkerJoin(profileDir) {
  if (!hasWorkerJoin(profileDir)) return undefined
  const filePath = workerJoinPath(profileDir)
  const code = readFileSync(filePath, 'utf8').trim()
  if (code.length === 0) throw new TypeError('worker join file is empty')
  return parseJoinCode(code)
}

export function writeWorkerJoin(profileDir, input) {
  const filePath = workerJoinPath(profileDir)
  const join = parseJoinCode(input)
  const code = encodeJoinCode(join)
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(temp, `${code}\n`, { mode: 0o600 })
    chmodSync(temp, 0o600)
    renameSync(temp, filePath)
    chmodSync(filePath, 0o600)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
  return join
}

export function clearWorkerJoin(profileDir) {
  if (typeof profileDir !== 'string' || profileDir.length === 0) return
  rmSync(workerJoinPath(profileDir), { force: true })
}

export function workerJoinState(profileDir) {
  if (!hasWorkerJoin(profileDir)) {
    return { configured: false, hasFile: false, schedulerUrl: null, error: null }
  }
  try {
    const join = readWorkerJoin(profileDir)
    return {
      configured: true,
      hasFile: true,
      schedulerUrl: join.schedulerUrl,
      error: null,
    }
  } catch (error) {
    return {
      configured: false,
      hasFile: true,
      schedulerUrl: null,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
