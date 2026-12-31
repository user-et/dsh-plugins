import test from 'node:test'
import assert from 'node:assert/strict'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { createCapabilityHandler } from '../src/runtime/capability/index.js'
import { createAgentsAdapter, createAgentsDocumentHandler } from '../src/runtime/common/admin/agents.js'
import { createWorkspacesHandler } from '../src/runtime/common/admin/workspaces.js'
import { createMindCapability } from '../src/runtime/mind/index.js'

function response() {
  return {
    writeHead(status) { this.status = status },
    end(body) { this.body = body },
  }
}

function request(url, method = 'GET', body, headers = {}) {
  return {
    url,
    method,
    headers: { host: 'localhost', ...headers },
    async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) },
  }
}

function memoryFs(paths = []) {
  const files = new Map()
  const dirs = new Set(paths.map(item => resolve(item)))
  let serial = 0
  return {
    async resolve(path, opts = {}) {
      const resolved = resolve(opts.cwd || process.cwd(), path)
      return { displayPath: resolved, targetKey: resolved }
    },
    async stat(target) {
      const file = files.get(target.displayPath)
      if (file) return { type: 'file', version: file.version, size: file.content.length }
      return dirs.has(target.displayPath) ? { type: 'directory', version: 'directory' } : undefined
    },
    async readText(target) { return files.get(target.displayPath).content },
    contains(parent, child) {
      const rel = relative(parent.displayPath, child.displayPath)
      return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
    },
    async writeText(target, content, expected) {
      const prior = files.get(target.displayPath)
      if (expected.kind === 'createIfAbsent' && prior) throw Object.assign(new Error('not observed'), { code: 'FS_NOT_OBSERVED' })
      if (expected.kind === 'replaceIfVersion' && prior?.version !== expected.version) throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' })
      if (!dirs.has(dirname(target.displayPath))) throw Object.assign(new Error('missing parent'), { code: 'FS_NOT_FOUND' })
      const version = `v${++serial}`
      files.set(target.displayPath, { content, version })
      return { operation: prior ? 'update' : 'create', version }
    },
    async deleteFile(target, expected) {
      const prior = files.get(target.displayPath)
      if (!prior || prior.version !== expected.version) throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' })
      files.delete(target.displayPath)
      return { before: prior.content }
    },
  }
}

function sandboxedFs(fs) {
  const requireWritablePolicy = async (target, policy) => {
    if (policy?.mode !== 'workspace-write' || typeof policy.workspaceRoot !== 'string') {
      throw Object.assign(new Error('denied under workspace-write mode'), { code: 'FS_SANDBOX_DENIED' })
    }
    const root = await fs.resolve(policy.workspaceRoot)
    if (!fs.contains(root, target)) throw Object.assign(new Error('denied under workspace-write mode'), { code: 'FS_SANDBOX_DENIED' })
  }
  const writeText = fs.writeText.bind(fs)
  fs.writeText = async (target, content, expected, signal, policy) => {
    await requireWritablePolicy(target, policy)
    return writeText(target, content, expected, signal)
  }
  const deleteFile = fs.deleteFile.bind(fs)
  fs.deleteFile = async (target, expected, signal, policy) => {
    await requireWritablePolicy(target, policy)
    return deleteFile(target, expected)
  }
  return fs
}

const skillContent = name => `---\nname: ${name}\ndescription: sample skill\n---\n\nBody.\n`

function invoke(handler, req) {
  const res = response()
  return handler(req, res, {}).then(() => ({ status: res.status, value: JSON.parse(res.body) }))
}

test('native Skill projection is summary-only and CRUD uses DSH guarded filesystem intents', async () => {
  const workspacePath = resolve('fixture/workspace')
  const fs = sandboxedFs(memoryFs([workspacePath, `${workspacePath}/.dsh/skills`, `${workspacePath}/.dsh/skills/review`]))
  const skills = { async list() { return [{ name: 'review', description: 'Review code', source: 'project-dsh', path: '.dsh/skills/review/SKILL.md', provider: 'filesystem', body: 'must-not-leak' }] } }
  const workspaceRegistry = { get(id) { return id === 'w1' ? { id, path: workspacePath } : undefined } }
  const handler = createCapabilityHandler({ connection: { admit: () => ({}) }, skills, workspaceRegistry, fs })

  const listed = await invoke(handler, request('/agent-soul/skills?workspaceId=w1'))
  assert.equal(listed.status, 200)
  assert.equal(listed.value.skills[0].name, 'review')
  assert.equal('provider' in listed.value.skills[0], false)
  assert.equal('path' in listed.value.skills[0], false)
  assert.equal('body' in listed.value.skills[0], false)

  const created = await invoke(handler, request('/agent-soul/skills', 'POST', { workspaceId: 'w1', name: 'review', content: skillContent('review') }))
  assert.equal(created.status, 201)
  const file = created.value.skill.file
  const stale = await invoke(handler, request('/agent-soul/skills', 'PUT', { workspaceId: 'w1', file, version: 'stale', content: skillContent('review') }))
  assert.equal(stale.status, 409)
  const updated = await invoke(handler, request('/agent-soul/skills', 'PUT', { workspaceId: 'w1', file, version: created.value.skill.version, content: `${skillContent('review')}Updated.\n` }))
  assert.equal(updated.status, 200)
  const deleted = await invoke(handler, request('/agent-soul/skills', 'DELETE', { workspaceId: 'w1', file, version: updated.value.skill.version }))
  assert.equal(deleted.status, 200)
})

test('global Skill summaries are read-only and exclude project Skills', async () => {
  const skills = {
    async list() {
      return [
        { name: 'global-skill', description: 'Global summary', source: 'user-dsh', invocation: { model: true }, body: 'must-not-leak' },
        { name: 'project-skill', description: 'Project summary', source: 'project-dsh', body: 'must-not-leak' },
      ]
    },
  }
  const handler = createCapabilityHandler({ connection: { admit: () => ({}) }, skills, workspaceRegistry: {}, fs: {} })
  const result = await invoke(handler, request('/agent-soul/skills'))
  assert.equal(result.status, 200)
  assert.deepEqual(result.value.skills.map(item => item.name), ['global-skill'])
  assert.equal('body' in result.value.skills[0], false)
})

test('global Skill summaries read user Skills from the default agent preset scope', async () => {
  let seenOptions
  let disposed = false
  const skills = {
    async list(options = {}) {
      seenOptions = options
      return options.scope === 'preset-scope'
        ? [{ name: 'tdd-and-encode', description: 'User Skill', source: 'user-dsh', invocation: { model: true } }]
        : [{ name: 'office', description: 'Bundled Skill', source: 'bundled', invocation: { model: true } }]
    },
  }
  const handler = createCapabilityHandler({
    connection: { admit: () => ({}) },
    skills,
    workspaceRegistry: {},
    fs: {},
    agentPresets: {
      async acquireScope() {
        return {
          key: 'preset-scope',
          async [Symbol.asyncDispose]() { disposed = true },
        }
      },
    },
  })
  const result = await invoke(handler, request('/agent-soul/skills'))
  assert.equal(result.status, 200)
  assert.equal(seenOptions.scope, 'preset-scope')
  assert.equal(seenOptions.cwd, undefined)
  assert.deepEqual(result.value.skills.map(item => item.name), ['tdd-and-encode'])
  assert.equal(disposed, true)
})

test('workspace Skill listing uses the default agent preset scope', async () => {
  const workspacePath = resolve('fixture/workspace')
  const fs = memoryFs([workspacePath, `${workspacePath}/.dsh/skills`, `${workspacePath}/.dsh/skills/review`])
  let seenOptions
  let disposed = false
  const skills = {
    async list(options) {
      seenOptions = options
      return [{ name: 'review', description: 'Review code', source: 'project-dsh', path: '.dsh/skills/review/SKILL.md' }]
    },
  }
  const handler = createCapabilityHandler({
    connection: { admit: () => ({}) },
    skills,
    workspaceRegistry: { get: id => id === 'w1' ? { id, path: workspacePath } : undefined },
    fs,
    agentPresets: {
      async acquireScope() {
        return {
          key: 'preset-scope',
          async [Symbol.asyncDispose]() { disposed = true },
        }
      },
    },
  })
  const result = await invoke(handler, request('/agent-soul/skills?workspaceId=w1'))
  assert.equal(result.status, 200)
  assert.equal(seenOptions.scope, 'preset-scope')
  assert.equal(seenOptions.cwd, workspacePath)
  assert.equal(result.value.skills[0].name, 'review')
  assert.equal(disposed, true)
})

test('workspaces route returns registered workspace summaries without leaking paths', async () => {
  const handler = createWorkspacesHandler({
    connection: { admit: () => ({}) },
    workspaceRegistry: { list: () => [{ id: 'w1', title: 'Project', path: '/private/project' }] },
  })
  const result = await invoke(handler, request('/agent-soul/workspaces'))
  assert.equal(result.status, 200)
  assert.deepEqual(result.value, { workspaces: [{ id: 'w1', title: 'Project' }] })
})

test('Skill create reports unavailable rather than creating a missing native directory', async () => {
  const workspacePath = resolve('fixture/no-skill-dir')
  const handler = createCapabilityHandler({
    connection: { admit: () => ({}) },
    skills: { async list() { return [] } },
    workspaceRegistry: { get: id => id === 'w1' ? { id, path: workspacePath } : undefined },
    fs: memoryFs([workspacePath]),
  })
  const result = await invoke(handler, request('/agent-soul/skills', 'POST', { workspaceId: 'w1', name: 'review', content: skillContent('review') }))
  assert.equal(result.status, 503)
  assert.equal(result.value.error, 'skill-directory-unavailable')
})

test('AGENTS documents create and update atomically with versions; same-origin is mandatory', async () => {
  const globalRoot = resolve('fixture/dsh-home')
  const workspacePath = resolve('fixture/project')
  const fs = sandboxedFs(memoryFs([globalRoot, workspacePath]))
  const handler = createAgentsDocumentHandler({
    connection: { admit: () => ({}) }, fs, globalRoot,
    workspaceRegistry: { get: id => id === 'w1' ? { id, path: workspacePath } : undefined },
  })
  const crossOrigin = await invoke(handler, request('/agent-soul/agents', 'PUT', { scope: 'global', content: 'Denied' }, { origin: 'https://evil.invalid' }))
  assert.equal(crossOrigin.status, 403)
  const created = await invoke(handler, request('/agent-soul/agents', 'PUT', { scope: 'global', content: 'Global rule.' }, { origin: 'http://localhost' }))
  assert.equal(created.status, 201)
  const stale = await invoke(handler, request('/agent-soul/agents', 'PUT', { scope: 'global', version: 'old', content: 'No.' }, { origin: 'http://localhost' }))
  assert.equal(stale.status, 409)
  const updated = await invoke(handler, request('/agent-soul/agents', 'PUT', { scope: 'global', version: created.value.document.version, content: 'Updated.' }, { origin: 'http://localhost' }))
  assert.equal(updated.status, 200)
  const read = await invoke(handler, request('/agent-soul/agents?scope=global'))
  assert.equal(read.value.document.content, 'Updated.')
})

test('AGENTS truncated reads cannot be saved back as destructive prefixes', async () => {
  const globalRoot = resolve('fixture/large-dsh-home')
  const baseFs = memoryFs([globalRoot])
  const file = await baseFs.resolve(`${globalRoot}/AGENTS.md`)
  await baseFs.writeText(file, 'x'.repeat(12_001), { kind: 'createIfAbsent' })
  const fs = sandboxedFs(baseFs)
  const handler = createAgentsDocumentHandler({ connection: { admit: () => ({}) }, fs, globalRoot, workspaceRegistry: { list: () => [] } })

  const read = await invoke(handler, request('/agent-soul/agents?scope=global'))
  assert.equal(read.status, 200)
  assert.equal(read.value.document.truncated, true)
  assert.equal(read.value.document.content.length, 12_000)
  const attemptedSave = await invoke(handler, request('/agent-soul/agents', 'PUT', {
    scope: 'global', version: read.value.document.version, content: read.value.document.content,
  }, { origin: 'http://localhost' }))
  assert.equal(attemptedSave.status, 413)
  assert.equal(attemptedSave.value.error, 'document-too-large-edit-unavailable')
  assert.equal((await fs.readText(file)).length, 12_001)
})

test('AGENTS adapter writes governance rules with version protection and archives the candidate', async () => {
  const globalRoot = resolve('fixture/dsh-home')
  const fs = sandboxedFs(memoryFs([globalRoot]))
  const workspaceRegistry = { list: () => [], get: () => undefined }
  const adapter = createAgentsAdapter({ fs, workspaceRegistry, globalRoot })
  const empty = await adapter.readVersioned('global')
  assert.equal(empty.version, undefined)
  assert.equal(empty.content, '')
  await adapter.writeCAS('global', undefined, 'Rule one\n', undefined)
  const first = await adapter.readVersioned('global')
  assert.equal(first.version, 'v1')
  assert.equal(first.content, 'Rule one\n')
  await assert.rejects(() => adapter.writeCAS('global', undefined, 'Stale\n', 'old'), /stale-version/)
  await adapter.writeCAS('global', undefined, 'Rule two\n', first.version)

  const mind = createMindCapability({ idFactory: () => 'rule-approved' })
  const candidate = await mind.governanceRules.propose({ scope: 'global', text: 'Keep candidate' })
  const promoted = await mind.promoteGovernanceRule(candidate.id, adapter)
  assert.equal(promoted.status, 'archived')
  const finalDocument = await adapter.readVersioned('global')
  assert.match(finalDocument.content, /Keep candidate/)
  assert.match(finalDocument.content, /dsh-agent-soul-constraint:rule-approved/)
  assert.equal(mind.governanceRules.get(candidate.id).status, 'archived')
})
