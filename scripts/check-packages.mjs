#!/usr/bin/env node
/**
 * Verify every plugin can be installed on its own from its subdirectory:
 * every file pnpm would pack is tracked by git, and every path the manifest
 * declares (main, bundle patch, files, exports) actually lands in the pack.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)))
const skip = new Set(['templates', 'scripts'])

const run = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options })

const isDirectory = (path) => existsSync(path) && statSync(path).isDirectory()
const normalize = (path) => path.replace(/^\.\//, '').replace(/^\/+/, '')
const escape = (text) => text.replace(/[.+^${}()|[\]\\]/g, '\\$&')
const toRegExp = (path) => new RegExp(`^${escape(path).replace(/\*/g, '[^/]*')}$`)

function packedFiles(dir, plugin) {
  const report = JSON.parse(run('pnpm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: dir }))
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

try {
  run('git', ['-C', root, 'rev-parse', '--is-inside-work-tree'])
} catch {
  console.error(`not a git repository: ${root}`)
  process.exit(1)
}

const plugins = readdirSync(root)
  .filter((entry) => !entry.startsWith('.') && !skip.has(entry) && isDirectory(join(root, entry)))
  .sort()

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
console.log(`package check passed (${plugins.length} plugins)`)
