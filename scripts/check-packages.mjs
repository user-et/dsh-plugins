#!/usr/bin/env node
/**
 * Verify every active plugin can be installed on its own from its subdirectory:
 * every file pnpm would pack is tracked by git, and every path the manifest
 * declares (main, bundle patch, files, exports) actually lands in the pack.
 */
import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const skip = new Set(['dsh-emotion-soul', 'dsh-rule-memory', 'node_modules', 'scripts', 'templates'])

const run = (command, args, options = {}) => {
  const temp = mkdtempSync(join(tmpdir(), 'dsh-check-packages-'))
  const stdoutPath = join(temp, 'stdout')
  const stderrPath = join(temp, 'stderr')
  const stdoutFd = openSync(stdoutPath, 'w')
  const stderrFd = openSync(stderrPath, 'w')
  try {
    const windowsCommand = process.platform === 'win32' && command === 'pnpm'
    execFileSync(windowsCommand ? 'pnpm.cmd' : command, args, {
      encoding: 'utf8',
      stdio: ['ignore', stdoutFd, stderrFd],
      shell: windowsCommand,
      ...options,
    })
    return readFileSync(stdoutPath, 'utf8')
  } catch (error) {
    const stderr = readFileSync(stderrPath, 'utf8').trim()
    if (stderr) error.message = `${error.message}\n${stderr}`
    throw error
  } finally {
    closeSync(stdoutFd)
    closeSync(stderrFd)
    rmSync(temp, { recursive: true, force: true })
  }
}

const isDirectory = (path) => existsSync(path) && statSync(path).isDirectory()
const normalize = (path) => path.replace(/^\.\//, '').replace(/^\/+/, '')
const escape = (text) => text.replace(/[.+^${}()|[\]\\]/g, '\\$&')
const toRegExp = (path) => new RegExp(`^${escape(path).replace(/\*/g, '[^/]*')}$`)

function packedFiles(dir, plugin) {
  const report = JSON.parse(run('pnpm', ['--config.ignore-scripts=true', 'pack', '--dry-run', '--json'], { cwd: dir }))
  const files = Array.isArray(report) ? report[0]?.files : report.files
  if (!Array.isArray(files)) throw new Error(`${plugin}: pnpm pack returned no file list`)
  return new Set(files.map((file) => file.path))
}

function exportTargets(value, targets = []) {
  if (typeof value === 'string') targets.push(value)
  else if (value && typeof value === 'object') for (const child of Object.values(value)) exportTargets(child, targets)
  return targets
}

function declaredPaths(manifest) {
  const paths = ['package.json']
  if (typeof manifest.main === 'string') paths.push(manifest.main)
  if (typeof manifest.dsh?.bundle?.patch === 'string') paths.push(manifest.dsh.bundle.patch)
  for (const entry of manifest.files ?? []) paths.push(entry)
  for (const target of exportTargets(manifest.exports)) paths.push(target)
  return [...new Set(paths.map(normalize))]
}

function packedEntry(dir, packed, entry) {
  if (entry.includes('*')) {
    const pattern = toRegExp(entry)
    return [...packed].some((file) => pattern.test(file))
  }
  if (entry.endsWith('/') || isDirectory(join(dir, entry))) {
    return [...packed].some((file) => file.startsWith(`${entry.replace(/\/+$/, '')}/`))
  }
  return packed.has(entry)
}

export function listPluginDirs(root) {
  return readdirSync(root)
    .filter((entry) => !entry.startsWith('.') && !skip.has(entry) && isDirectory(join(root, entry)))
    .sort()
}

function main(root) {
  try {
    run('git', ['-C', root, 'rev-parse', '--is-inside-work-tree'])
  } catch {
    console.error(`not a git repository: ${root}`)
    process.exit(1)
  }

  const plugins = listPluginDirs(root)

  const failures = []
  for (const plugin of plugins) {
    const dir = join(root, plugin)
    const manifestPath = join(dir, 'package.json')
    if (!existsSync(manifestPath)) {
      failures.push(`${plugin}: missing package.json`)
      continue
    }

    let manifest
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    } catch (error) {
      failures.push(`${plugin}: package.json is not valid JSON (${error.message})`)
      continue
    }

    let packed
    try {
      packed = packedFiles(dir, plugin)
    } catch (error) {
      failures.push(`${plugin}: pnpm pack failed (${error.message})`)
      continue
    }

    const before = failures.length
    for (const entry of declaredPaths(manifest)) {
      if (!packedEntry(dir, packed, entry)) {
        failures.push(`${plugin}: manifest declares ${entry} but pnpm pack leaves it out`)
      }
    }

    const tracked = new Set(
      run('git', ['-C', root, 'ls-files', '-z', '--', plugin]).split('\0').filter(Boolean),
    )
    for (const file of packed) {
      if (!tracked.has(`${plugin}/${file}`)) failures.push(`${plugin}: packed file ${file} is not tracked by git`)
    }

    if (failures.length === before) console.log(`ok ${plugin} (${packed.size} packed files)`)
  }

  if (failures.length > 0) {
    console.error(failures.join('\n'))
    process.exit(1)
  }
  console.log(`package check passed (${plugins.length} active plugins)`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url))))
}
