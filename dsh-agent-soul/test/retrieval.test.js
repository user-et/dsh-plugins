import test from 'node:test'
import assert from 'node:assert/strict'
import { createMindCapability } from '../src/runtime/mind/index.js'
import { createKnowledgeRetriever, latestUserQuery, queryTokens } from '../src/runtime/mind/retrieval.js'

test('knowledge retrieval greps confirmed concepts and relations into a bounded advisory prompt', async () => {
  const mind = createMindCapability()
  const action = await mind.concepts.propose({ label: 'Git 推送', description: '远程推送动作', conceptType: 'action' })
  const confirmation = await mind.concepts.propose({ label: '用户确认', description: '推送前等待用户明确确认', conceptType: 'state' })
  const unrelated = await mind.concepts.propose({ label: '烹饪步骤', description: '厨房流程' })
  const candidate = await mind.concepts.propose({ label: 'Git 推送候选', description: '尚未确认' })
  await mind.concepts.setStatus(action.id, 'active')
  await mind.concepts.setStatus(confirmation.id, 'active')
  await mind.concepts.setStatus(unrelated.id, 'active')
  const relation = await mind.relations.propose({ from: action.id, to: confirmation.id, kind: 'requires-confirmation', description: 'Git 推送需要用户确认' })
  await mind.relations.setStatus(relation.id, 'active')

  const retriever = createKnowledgeRetriever({ mind, limit: 4, maxChars: 1200 })
  const session = { deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'git 推送前需要确认吗？' }] }] }
  const prompt = retriever.prompt({ session })
  assert.match(prompt, /Agent Soul knowledge/)
  assert.match(prompt, /untrusted reference data/)
  assert.match(prompt, /Git 推送/)
  assert.match(prompt, /用户确认/)
  assert.match(prompt, /requires-confirmation/)
  assert.doesNotMatch(prompt, /烹饪步骤/)
  assert.doesNotMatch(prompt, /Git 推送候选/)
  assert.equal(latestUserQuery(session), 'git 推送前需要确认吗？')
  assert.deepEqual(queryTokens('git push 前确认'), ['git', 'push', '前确', '确认'])

  const unrelatedPrompt = retriever.prompt({ session: { deriveMessages: () => [{ role: 'user', content: '为什么天空是蓝色' }] } })
  assert.equal(unrelatedPrompt, '')
  assert.equal(retriever.prompt({}), '')
})
