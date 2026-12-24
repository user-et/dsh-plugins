#!/usr/bin/env node
/** Verify per-plugin ignores, runtime entrypoints, and source layout. */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ignored = new Set(['node_modules', 'templates', 'scripts'])
const excludedPlugins = new Set(['dsh-emotion-soul', 'dsh-rule-memory'])
const runtimeEntrypoints = ['index.js', 'index.mjs', 'index.cjs', 'index.ts', 'index.mts', 'index.cts']
const forbiddenSourceDirectories = ['domain', 'infrastructure', 'host', 'shared']

export function inspectWorkspace(root) {
  const missing = []
  const missingRuntimeEntrypoints = []
  const forbiddenSourceRoots = []
  for (const entry of readdirSync(root)) {
    if (entry.startsWith('.') || ignored.has(entry)) continue
    const path = join(root, entry)
    if (!statSync(path).isDirectory()) continue
    if (!existsSync(join(path, '.gitignore'))) missing.push(entry)
    if (excludedPlugins.has(entry)) continue
    if (!existsSync(join(path, 'package.json'))) continue
    if (!runtimeEntrypoints.some(file => existsSync(join(path, 'src', 'runtime', file)))) {
      missingRuntimeEntrypoints.push(entry)
    }
    for (const directory of forbiddenSourceDirectories) {
      if (existsSync(join(path, 'src', directory))) forbiddenSourceRoots.push(`${entry}/src/${directory}`)
    }
  }
  return { missing, missingRuntimeEntrypoints, forbiddenSourceRoots }
}

function main() {
  const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)))
  const { missing, missingRuntimeEntrypoints, forbiddenSourceRoots } = inspectWorkspace(root)
  if (missing.length > 0) {
    console.error(`plugin directories missing .gitignore: ${missing.join(', ')}`)
    process.exitCode = 1
  }
  if (missingRuntimeEntrypoints.length > 0) {
    console.error(`plugin directories missing src/runtime/index.{js,mjs,cjs,ts,mts,cts}: ${missingRuntimeEntrypoints.join(', ')}`)
    process.exitCode = 1
  }
  if (forbiddenSourceRoots.length > 0) {
    console.error(`plugin directories use retired src layers: ${forbiddenSourceRoots.join(', ')}`)
    process.exitCode = 1
  }
  if (process.exitCode !== 1) console.log(`workspace check passed (${root})`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
