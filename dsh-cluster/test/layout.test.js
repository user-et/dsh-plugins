import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const pathExists = relativePath => existsSync(fileURLToPath(new URL(relativePath, root)))
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))

test('preserves Cluster public entries and keeps implementations under src', () => {
  for (const entry of ['index.js', 'meta.js', 'scheduler.js', 'worker.js', 'page-token.js', 'client.js']) {
    assert.ok(pathExists(entry), `public entry should remain at root: ${entry}`)
  }
  assert.ok(manifest.files.includes('src'), 'implementation modules should ship under src')
  for (const entry of ['.', './meta', './scheduler', './worker', './page-token']) {
    const target = manifest.exports[entry]
    assert.ok(target && pathExists(target.slice(2)), `manifest entry should resolve: ${entry}`)
  }
  for (const modulePath of [
    'src/runtime/index.js',
    'src/runtime/common/protocol.js',
    'src/runtime/meta/index.js',
    'src/runtime/meta/meta-store.js',
    'src/runtime/scheduler/index.js',
    'src/runtime/scheduler/scheduler.js',
    'src/runtime/worker/index.js',
    'src/runtime/worker/dsh-executor.js',
    'src/runtime/worker/worker-inventory.js',
    'src/runtime/worker/worker-runtime.js',
    'src/runtime/panel/page-token.js',
    'src/runtime/panel/panel-proxy.js',
    'src/client/app/index.js',
    'src/client/app/runtime.js',
    'src/client/features/tasks/index.js',
    'src/client/features/workers/index.js',
    'src/client/shared/index.js',
  ]) {
    assert.ok(pathExists(modulePath), `implementation module should remain under src: ${modulePath}`)
  }
  assert.equal(pathExists('src/host'), false, 'host implementation directory should not remain')
  assert.equal(pathExists('lib'), false, 'old implementation directory should not remain')
  assert.deepEqual(
    readdirSync(new URL('../src/runtime/', import.meta.url)).filter(name => name.endsWith('.js')).sort(),
    ['index.js'],
    'runtime source files should live under their capability directories',
  )
  for (const [entry, modulePath] of [
    ['meta.js', 'meta/index.js'],
    ['scheduler.js', 'scheduler/index.js'],
    ['worker.js', 'worker/index.js'],
    ['page-token.js', 'panel/page-token.js'],
  ]) {
    const source = readFileSync(new URL(`../${entry}`, import.meta.url), 'utf8')
    assert.match(source, new RegExp(`src/runtime/${modulePath.replaceAll('/', '\\/')}`), `${entry} should delegate to its capability`)
  }
})

test('architecture guide links to the runtime capability layout', () => {
  const guide = readFileSync(new URL('../docs/guide.html', import.meta.url), 'utf8')
  assert.doesNotMatch(guide, /src\/host\//)
  for (const modulePath of [
    'src/runtime/index.js',
    'src/runtime/common/protocol.js',
    'src/runtime/meta/index.js',
    'src/runtime/meta/meta-store.js',
    'src/runtime/scheduler/index.js',
    'src/runtime/scheduler/scheduler.js',
    'src/runtime/worker/index.js',
    'src/runtime/worker/worker-runtime.js',
    'src/runtime/panel/page-token.js',
    'src/runtime/panel/page-proxy.js',
  ]) {
    assert.match(guide, new RegExp(`href="\\.\\./${modulePath.replaceAll('/', '\\/')}"`))
    assert.ok(pathExists(modulePath), `guide target should exist: ${modulePath}`)
  }
})

test('current project spec, architecture, and archived v0.1 spec live under docs', () => {
  for (const file of [
    'docs/SPEC.md',
    'docs/ARCHITECTURE.md',
    'docs/history/SPEC-v0.1.md',
  ]) {
    assert.ok(pathExists(file), `documentation should exist: ${file}`)
  }
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  assert.match(readme, /\[SPEC\]\(docs\/SPEC\.md\)/, 'README should link the current spec')
  assert.match(readme, /\[ARCHITECTURE\]\(docs\/ARCHITECTURE\.md\)/, 'README should link the current architecture')
  const rootSpec = readFileSync(new URL('../SPEC.md', import.meta.url), 'utf8')
  assert.match(rootSpec, /docs\/SPEC\.md/, 'root SPEC entry should point to docs/SPEC.md')
  assert.match(rootSpec, /docs\/ARCHITECTURE\.md/, 'root SPEC entry should point to docs/ARCHITECTURE.md')
  assert.match(rootSpec, /docs\/history\/SPEC-v0\.1\.md/, 'root SPEC entry should point to the archived v0.1 spec')
})
