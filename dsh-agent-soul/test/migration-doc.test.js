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
    '<profile>/agent-soul/rules.json',
    '<profile>/agent-soul/constraints/',
    '首次启动',
    '不覆盖',
    '不会删除',
    '自定义 `storageDir`',
    '与 `<profile>/rule-memory/rules.json` 及已有的 `<profile>/agent-soul/rules.json` 人工合并',
  ]) assert.ok(migration.includes(text), `migration guide should mention ${text}`)

  assert.ok(agentSoulReadme.indexOf('## 从旧插件迁移') < agentSoulReadme.indexOf('## 插件概览'))
})

test('legacy plugin READMEs route users to the migration guide', () => {
  for (const readme of [emotionSoulReadme, ruleMemoryReadme]) {
    assert.match(readme, /## 迁移到 Agent Soul/)
    assert.match(readme, /\.\.\/dsh-agent-soul\/README\.md#从旧插件迁移/)
    assert.match(readme, /首次启动/)
  }

  assert.match(emotionSoulReadme, /emotion-soul\/constraints/)
  assert.match(ruleMemoryReadme, /rule-memory\/rules\.json/)
})
