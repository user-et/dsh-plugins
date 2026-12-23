#!/usr/bin/env node
/** Verify the per-plugin ignore file and standard Host composition entrypoint. */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)))
const ignored = new Set(['templates', 'scripts'])
const missing = []
const missingHostEntrypoints = []
for (const entry of readdirSync(root)) {
  if (entry.startsWith('.') || ignored.has(entry)) continue
  const path = join(root, entry)
  if (!statSync(path).isDirectory()) continue
  if (!existsSync(join(path, '.gitignore'))) missing.push(entry)
  if (existsSync(join(path, 'package.json'))) {
    const hostEntrypoints = ['index.js', 'index.mjs', 'index.cjs', 'index.ts', 'index.mts', 'index.cts']
    if (!hostEntrypoints.some(file => existsSync(join(path, 'src', 'host', file)))) {
      missingHostEntrypoints.push(entry)
    }
  }
}
if (missing.length > 0) {
  console.error(`plugin directories missing .gitignore: ${missing.join(', ')}`)
  process.exit(1)
}
if (missingHostEntrypoints.length > 0) {
  console.error(`plugin directories missing src/host/index.{js,mjs,cjs,ts,mts,cts}: ${missingHostEntrypoints.join(', ')}`)
  process.exit(1)
}
console.log(`workspace check passed (${root})`)
