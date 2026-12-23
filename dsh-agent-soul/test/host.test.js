import test from 'node:test'
import assert from 'node:assert/strict'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createModulesHandler, createStatusHandler, createWorkspaceSkillsHandler, findWorkspaceAgentScope, projectSkillList, registerWorkspaceSkillsRoute } from '../src/host/api.js'
import { registerConstraintRoute } from '../src/host/constraints/http.js'
import { createRuleMemoryHttpHandler } from '../src/host/rules/http.js'

function response() {
  return {
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(text) {
      this.body = text
      this.writableEnded = true
    },
  }
}

function request(url, method, body, headers = {}) {
  const bytes = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  return {
    url,
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    async *[Symbol.asyncIterator]() { yield* bytes },
  }
}

function memorySkillFs(workspacePath, initialFiles = {}) {
  const root = resolve(workspacePath, '.agents', 'skills')
  const directories = new Set([resolve(workspacePath), resolve(workspacePath, '.agents'), root])
  let nextVersion = 0
  const files = new Map(Object.entries(initialFiles).map(([name, content]) => [resolve(root, name), { content, version: `v${++nextVersion}` }]))
  const target = path => ({ path: resolve(path), targetKey: resolve(path) })
  for (const path of files.keys()) {
    let parent = resolve(path, '..')
    while (parent.startsWith(root) && parent !== root) {
      directories.add(parent)
      parent = resolve(parent, '..')
    }
  }
  return {
    resolve: async path => target(path),
    processPath: item => item.path,
    contains(parent, child) {
      const path = relative(parent.path, child.path)
      return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`))
    },
    async stat(item) {
      if (directories.has(item.path)) return { type: 'directory', version: 'directory', size: 0 }
      const file = files.get(item.path)
      return file ? { type: 'file', version: file.version, size: Buffer.byteLength(file.content) } : undefined
    },
    async listDir(item) {
      return [...new Set([...directories, ...files.keys()])]
        .filter(path => path !== item.path && resolve(path, '..') === item.path)
        .map(path => ({ name: path.slice(item.path.length + 1), type: directories.has(path) ? 'directory' : 'file', target: target(path) }))
        .sort((left, right) => left.name.localeCompare(right.name))
    },
    async readText(item) {
      const file = files.get(item.path)
      if (!file) throw new Error('missing file')
      return file.content
    },
    async writeText(item, content, expected) {
      const current = files.get(item.path)
      if (expected?.kind === 'createIfAbsent' && current) throw new Error('exists')
      if (expected?.kind === 'replaceIfVersion' && current?.version !== expected.version) throw new Error('stale')
      const version = `v${++nextVersion}`
      files.set(item.path, { content, version })
      return { operation: current ? 'update' : 'create', version, before: current?.content ?? null, after: content }
    },
    async deleteFile(item, expected) {
      const current = files.get(item.path)
      if (!current || current.version !== expected?.version) throw new Error('stale')
      files.delete(item.path)
      return { before: current.content }
    },
  }
}

const skillText = name => `---\nname: ${name}\ndescription: "A managed project skill"\n---\n\n# ${name}\n`

test('workspace Skill manager requires authentication and same-origin writes', async () => {
  const workspacePath = resolve('fixture', 'managed-workspace')
  const fs = memorySkillFs(workspacePath)
  const handler = createWorkspaceSkillsHandler({
    connection: { admit: () => ({ rejection: 401 }) },
    fs,
    getWorkspace: id => id === 'workspace-1' ? { id, path: workspacePath } : undefined,
  })
  const deniedRead = response()
  await handler(request('/agent-soul/skills?workspaceId=workspace-1', 'GET'), deniedRead)
  assert.equal(deniedRead.status, 401)

  const allowedHandler = createWorkspaceSkillsHandler({
    connection: { admit: () => ({}) },
    fs,
    getWorkspace: id => id === 'workspace-1' ? { id, path: workspacePath } : undefined,
  })
  const crossOrigin = response()
  await allowedHandler(request('/agent-soul/skills', 'POST', { workspaceId: 'workspace-1', name: 'example', content: skillText('example') }, { origin: 'https://evil.invalid', host: 'localhost' }), crossOrigin, {})
  assert.equal(crossOrigin.status, 403)
  const unknownWorkspace = response()
  await allowedHandler(request('/agent-soul/skills?workspaceId=unregistered', 'GET'), unknownWorkspace, {})
  assert.equal(unknownWorkspace.status, 404)
})

test('registers workspace Skill management behind the authenticated prefix route', () => {
  let registered
  const dispose = registerWorkspaceSkillsRoute({ register(route) { registered = route; return () => {} } }, { admit: () => ({}) }, memorySkillFs(resolve('fixture', 'managed-workspace')), () => undefined)
  assert.equal(typeof dispose, 'function')
  assert.equal(registered.kind, 'prefix')
  assert.equal(registered.path, '/agent-soul/skills')
  assert.equal(registered.auth, 'required')
})

test('workspace Skill manager creates, reads, updates, and deletes with version guards', async () => {
  const workspacePath = resolve('fixture', 'managed-workspace')
  const fs = memorySkillFs(workspacePath)
  const handler = createWorkspaceSkillsHandler({
    connection: { admit: () => ({}) },
    fs,
    getWorkspace: id => id === 'workspace-1' ? { id, path: workspacePath } : undefined,
  })

  const created = response()
  await handler(request('/agent-soul/skills', 'POST', { workspaceId: 'workspace-1', name: 'example-skill', content: skillText('example-skill') }), created, {})
  assert.equal(created.status, 201)
  const createdSkill = JSON.parse(created.body).skill
  assert.equal(createdSkill.file, 'example-skill.md')
  assert.equal(createdSkill.content, skillText('example-skill'))

  const staleUpdate = response()
  await handler(request('/agent-soul/skills', 'PUT', { workspaceId: 'workspace-1', file: createdSkill.file, version: 'old-version', content: skillText('example-skill') }), staleUpdate, {})
  assert.equal(staleUpdate.status, 409)

  const updated = response()
  await handler(request('/agent-soul/skills', 'PUT', { workspaceId: 'workspace-1', file: createdSkill.file, version: createdSkill.version, content: `${skillText('example-skill')}Updated.\n` }), updated, {})
  assert.equal(updated.status, 200)
  const updatedSkill = JSON.parse(updated.body).skill

  const deleted = response()
  await handler(request('/agent-soul/skills', 'DELETE', { workspaceId: 'workspace-1', file: updatedSkill.file, version: updatedSkill.version }), deleted, {})
  assert.equal(deleted.status, 200)
  const listed = response()
  await handler(request('/agent-soul/skills?workspaceId=workspace-1', 'GET'), listed, {})
  assert.deepEqual(JSON.parse(listed.body).skills, [])
})

test('workspace Skill manager rejects unsafe paths and invalid Skill frontmatter', async () => {
  const workspacePath = resolve('fixture', 'managed-workspace')
  const fs = memorySkillFs(workspacePath, { 'nested/SKILL.md': skillText('nested') })
  const handler = createWorkspaceSkillsHandler({
    connection: { admit: () => ({}) },
    fs,
    getWorkspace: id => id === 'workspace-1' ? { id, path: workspacePath } : undefined,
  })

  const invalid = response()
  await handler(request('/agent-soul/skills', 'POST', { workspaceId: 'workspace-1', name: 'example', content: 'not a Skill' }), invalid, {})
  assert.equal(invalid.status, 400)

  const traversal = response()
  await handler(request('/agent-soul/skills', 'DELETE', { workspaceId: 'workspace-1', file: '../outside.md', version: 'v1' }), traversal, {})
  assert.equal(traversal.status, 400)

  const nestedRead = response()
  await handler(request('/agent-soul/skills?workspaceId=workspace-1&file=nested%2FSKILL.md', 'GET'), nestedRead, {})
  assert.equal(nestedRead.status, 200)
  assert.equal(JSON.parse(nestedRead.body).skill.file, 'nested/SKILL.md')
})

test('workspace Skill manager rejects a Skill directory outside the registered workspace', async () => {
  const workspacePath = resolve('fixture', 'managed-workspace')
  const fs = memorySkillFs(workspacePath, { 'example.md': skillText('example') })
  const contains = fs.contains.bind(fs)
  fs.contains = (parent, child) => {
    if (parent.path === resolve(workspacePath) && child.path === resolve(workspacePath, '.agents', 'skills')) return false
    return contains(parent, child)
  }
  const handler = createWorkspaceSkillsHandler({
    connection: { admit: () => ({}) },
    fs,
    getWorkspace: id => id === 'workspace-1' ? { id, path: workspacePath } : undefined,
  })

  const escapedRoot = response()
  await handler(request('/agent-soul/skills?workspaceId=workspace-1', 'GET'), escapedRoot, {})
  assert.equal(escapedRoot.status, 403)
  assert.equal(JSON.parse(escapedRoot.body).error, 'invalid-skills-directory')
})

test('skill status is a summary projection with no provider, path, or body', () => {
  const projected = projectSkillList([{
    name: 'review',
    description: 'Review changes',
    whenToUse: 'Before merge',
    source: 'project-dsh',
    provider: 'filesystem',
    path: 'C:/private/.dsh/skills/review/SKILL.md',
    body: 'private skill contents',
    invocation: { kind: 'manual', userInvocable: true, modelInvocable: false, options: { cwd: 'secret' } },
  }])
  assert.deepEqual(projected, [{
    name: 'review',
    description: 'Review changes',
    whenToUse: 'Before merge',
    source: 'project-dsh',
    invocation: { kind: 'manual', userInvocable: true, modelInvocable: false },
  }])
})

test('preserves DSH Skill sources and orders project Skills before lower-priority sources', () => {
  const sources = ['bundled', 'user-agents', 'user-dsh', 'custom', 'runtime', 'project-agents']
  const projected = projectSkillList([
    ...sources.map(source => ({ name: source, description: source, source })),
    { name: 'zeta-project', description: 'zeta', source: 'project-dsh' },
    { name: 'alpha-project', description: 'alpha', source: 'project-dsh' },
  ])

  assert.deepEqual(projected.map(skill => skill.name), [
    'alpha-project', 'zeta-project', 'project-agents', 'runtime', 'custom', 'user-dsh', 'user-agents', 'bundled',
  ])
  assert.equal(projected[2].source, 'project-agents')
})

test('selects the latest live Agent whose cwd is within the registered workspace', () => {
  const workspacePath = resolve('fixture', 'project')
  const outsideAgent = { session: { header: { cwd: resolve('fixture', 'other') } } }
  const earlierAgent = { session: { header: { cwd: workspacePath } } }
  const currentAgent = { session: { header: { cwd: resolve(workspacePath, 'packages', 'plugin') } } }

  assert.equal(findWorkspaceAgentScope(workspacePath, [outsideAgent, earlierAgent, currentAgent]), currentAgent)
  assert.equal(findWorkspaceAgentScope(workspacePath, [outsideAgent]), undefined)
})

test('status handler requires authentication unless WebServer supplied a peer', async () => {
  let reads = 0
  const handler = createStatusHandler({ connection: { admit: () => ({ rejection: 401 }) }, readStatus: () => { reads += 1; return {} } })
  const res = response()
  await handler({ url: '/agent-soul/status', method: 'GET', headers: {} }, res)
  assert.equal(res.status, 401)
  assert.equal(reads, 0)
})

test('status handler only serves the exact GET endpoint', async () => {
  const handler = createStatusHandler({ connection: { admit: () => ({}) }, readStatus: () => ({ ok: true }) })
  const wrongPath = response()
  await handler({ url: '/agent-soul/status/extra', method: 'GET', headers: {} }, wrongPath, {})
  assert.equal(wrongPath.status, 404)
  const wrongMethod = response()
  await handler({ url: '/agent-soul/status', method: 'POST', headers: {} }, wrongMethod, {})
  assert.equal(wrongMethod.status, 405)
  assert.equal(wrongMethod.headers.allow, 'GET')
})

test('module handler authenticates and validates IDs and boolean values', async () => {
  let enabled = true
  const handler = createModulesHandler({
    connection: { admit: () => ({ rejection: 401 }) },
    getModules: () => ({ identity: true, state: true, constraints: true, rules: true, skills: enabled }),
    setModule: (id, value) => { assert.equal(id, 'skills'); enabled = value },
  })
  const denied = response()
  await handler(request('/agent-soul/modules/skills', 'POST', { enabled: false }), denied)
  assert.equal(denied.status, 401)

  const unknown = response()
  await handler(request('/agent-soul/modules/nope', 'POST', { enabled: false }), unknown, {})
  assert.equal(unknown.status, 400)

  const invalid = response()
  await handler(request('/agent-soul/modules/skills', 'POST', { enabled: 'false' }), invalid, {})
  assert.equal(invalid.status, 400)
  assert.equal(enabled, true)
})

test('module handler accepts only same-origin boolean POST and returns all modules', async () => {
  let enabled = true
  const handler = createModulesHandler({
    connection: { admit: () => ({}) },
    getModules: () => ({ identity: true, state: true, constraints: true, rules: true, skills: enabled }),
    setModule: (id, value) => { assert.equal(id, 'skills'); enabled = value },
  })
  const crossOrigin = response()
  await handler(request('/agent-soul/modules/skills', 'POST', { enabled: false }, { origin: 'https://evil.invalid', host: 'localhost' }), crossOrigin, {})
  assert.equal(crossOrigin.status, 403)

  const accepted = response()
  await handler(request('/agent-soul/modules/skills', 'POST', { enabled: false }, { origin: 'http://localhost', host: 'localhost' }), accepted, {})
  assert.equal(accepted.status, 200)
  assert.deepEqual(JSON.parse(accepted.body), { modules: { identity: true, state: true, constraints: true, rules: true, skills: false } })
})

test('constraint overview reports per-workspace status counts without exposing records', async () => {
  let handler
  const memory = {
    persistent: true,
    list(scope, workspaceId) {
      if (scope === 'global') return { persistent: true, candidates: [], active: [], archived: [] }
      assert.equal(workspaceId, 'workspace-1')
      return { persistent: true, candidates: [{ text: 'private candidate' }], active: [{ text: 'private active' }], archived: [] }
    },
  }
  registerConstraintRoute({ register: entry => { handler = entry.handler } }, { admit: () => ({}) }, memory, () => [{ id: 'workspace-1', path: 'C:/repo/project' }])
  const res = response()
  await handler(request('/agent-soul/constraints', 'GET'), res, {})
  assert.deepEqual(JSON.parse(res.body).workspaces, [{ id: 'workspace-1', title: 'project', candidate: 1, active: 1, archived: 0 }])
  assert.equal(res.body.includes('private candidate'), false)
})

test('rule state uses the Agent Soul namespace and rejects the legacy path', async () => {
  const handler = createRuleMemoryHttpHandler({ store: { listState: () => ({ rules: [] }) } })
  const current = response()
  await handler({ url: '/agent-soul/rules/state', method: 'GET', headers: {} }, current, {})
  assert.equal(current.status, 200)
  assert.deepEqual(JSON.parse(current.body), { rules: [] })

  const legacy = response()
  await handler({ url: '/rule-memory/state', method: 'GET', headers: {} }, legacy, {})
  assert.equal(legacy.status, 404)
})
