import { projectGovernanceEvidence, projectSkillList, projectSkillSummary } from '../api.js'
import { projectModules } from '../vocabulary/index.js'

export { projectGovernanceEvidence, projectSkillList, projectSkillSummary }

export function projectStatus({ modules, emotion = null, rules, constraints, governance, skills, memory } = {}) {
  return {
    modules: projectModules(modules),
    emotion,
    rules: rules ?? { candidate: 0, active: 0, paused: 0, archived: 0 },
    constraints: constraints ?? { workspaces: [] },
    governance: governance ?? { sessions: [], agents: { global: null, workspaces: [] }, constraints: { global: null, workspaces: [] }, concepts: [], relations: [] },
    skills: skills ?? { available: false, global: [], workspaces: [] },
    memory: memory ?? { available: false, records: [] },
  }
}
