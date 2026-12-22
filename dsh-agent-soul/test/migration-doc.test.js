import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const agentSoulReadme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
const emotionSoulReadme = readFileSync(new URL('../../dsh-emotion-soul/README.md', import.meta.url), 'utf8')
const ruleMemoryReadme = readFileSync(new URL('../../dsh-rule-memory/README.md', import.meta.url), 'utf8')

test('Agent Soul README foregrounds the supported legacy data migration', () => {
  const migration = agentSoulReadme.match(/## 从旧插件迁移[\s\S]*?(?=\n## |$)/)?.[0]

  assert.ok(migration, 'migration guide should have a dedicated section')
  for (const text of [
    'dsh-emotion-soul',
    'dsh-rule-memory',
    '同一个 DSH profile',
    '<profile>/rule-memory/rules.json',
    '<profile>/emotion-soul/constraints/',
    'agent_soul_<SHA-256(canonical profile path)>',
    'storageDomain',
    '$DSH_HOME/storages/',
    '首次启动',
    '不重新导入或覆盖',
    '不会删除',
    '自定义 `storageDir`',
    '人工合并到默认旧路径',
  ]) assert.ok(migration.includes(text), `migration guide should mention ${text}`)

  assert.ok(agentSoulReadme.indexOf('## 从旧插件迁移') < agentSoulReadme.indexOf('## 插件概览'))
})

test('legacy plugin READMEs route users to the migration guide', () => {
  for (const [readme, pluginName] of [
    [emotionSoulReadme, 'dsh-emotion-soul'],
    [ruleMemoryReadme, 'dsh-rule-memory'],
  ]) {
    assert.ok(readme.indexOf('新安装请直接使用') < readme.indexOf('## 迁移到 dsh-agent-soul'))
    assert.match(readme, /## 迁移到 dsh-agent-soul/)
    assert.match(readme, /\.\.\/dsh-agent-soul\/README\.md#从旧插件迁移/)
    assert.match(readme, /在同一个 profile/)
    assert.match(readme, new RegExp(`dsh plugin --profile web remove ${pluginName}`))
    assert.match(readme, /首次启动/)
    assert.match(readme, /## 旧插件安装与维护/)
  }

  assert.match(emotionSoulReadme, /emotion-soul\/constraints/)
  assert.match(emotionSoulReadme, /自定义 `soul\.json`/)
  assert.match(ruleMemoryReadme, /rule-memory\/rules\.json/)
  assert.match(ruleMemoryReadme, /自定义 `storageDir`/)
  assert.match(ruleMemoryReadme, /导入该 profile 的 DSH storage domain/)
})
