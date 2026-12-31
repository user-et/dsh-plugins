import { GovernanceRuleStore, migrateLegacyGovernanceRules } from './governance-rule-store.js'
import { EvidenceStore } from './evidence-store.js'
import { ConceptStore } from './concept-store.js'
import { RelationStore } from './relation-store.js'
import { OntologyStore } from './ontology-store.js'
import { promoteGovernanceRule, revokeGovernanceRule } from './agents.js'
import { createMindHandler, registerMindRoute } from './routes.js'
import { createMindTools, registerMindTools } from './tools.js'
import { createMindExtractor } from './extraction.js'
import { BoundedStore } from './bounded-store.js'

export function createMindCapability(options = {}) {
  const governanceRules = new GovernanceRuleStore({
    limit: options.limit,
    initial: migrateLegacyGovernanceRules(options.initial ?? {}, { now: options.now }),
    persist: options.persist?.governanceRules,
    idFactory: options.idFactory,
    now: options.now,
  })
  const evidence = options.evidence ?? new EvidenceStore({ limit: options.evidenceLimit, initial: options.initial?.evidence, persist: options.persist?.evidence, idFactory: options.idFactory, now: options.now })
  const concepts = options.concepts ?? new ConceptStore({ limit: options.limit, initial: options.initial?.concepts, persist: options.persist?.concepts, idFactory: options.idFactory, now: options.now })
  const relations = options.relations ?? new RelationStore({ limit: options.limit, initial: options.initial?.relations, persist: options.persist?.relations, idFactory: options.idFactory, now: options.now })
  const ontology = options.ontology ?? new OntologyStore({ initial: options.initial?.ontology, persist: options.persist?.ontology, now: options.now })
  const extractions = options.extractions ?? new BoundedStore({ limit: options.extractionLimit, initial: options.initial?.extractions, persist: options.persist?.extractions, idFactory: options.idFactory, now: options.now })
  return {
    governanceRules,
    evidence,
    concepts,
    relations,
    ontology,
    extractions,
    list() {
      const extracted = new Set(extractions.list()
        .filter(run => run.status === 'completed')
        .flatMap(run => Array.isArray(run.evidenceIds) ? run.evidenceIds : []))
      return {
        governanceRules: governanceRules.list(),
        evidence: evidence.list().map(item => ({ ...item, extracted: extracted.has(item.id) })),
        concepts: concepts.list(),
        relations: relations.list(),
        ontology: ontology.get(),
      }
    },
    async promoteGovernanceRule(id, agents) {
      const candidate = governanceRules.get(id)
      return promoteGovernanceRule({ candidate, agents, archive: value => governanceRules.archive(value, 'approved') })
    },
    async revokeGovernanceRule(id, agents) {
      const candidate = governanceRules.get(id)
      return revokeGovernanceRule({ candidate, agents, revoke: (candidateId, at) => governanceRules.revoke(candidateId, at) })
    },
  }
}

/** Public runtime boundary: install route and optional DSH tools without
 * reaching into Mind's private stores from composition code. */
export function applyMind(ctx, {
  mind, connection, webServer = ctx?.webServer, enabled, agents,
  extract, extractCandidates, extractionOptions,
} = {}) {
  if (!mind) throw new TypeError('mind capability is required')
  const extraction = typeof extract === 'function'
    ? extract
    : typeof extractCandidates === 'function'
      ? createMindExtractor(mind, { ...extractionOptions, extractCandidates })
      : undefined
  const disposers = []
  if (webServer?.register) disposers.push(registerMindRoute(webServer, { connection, mind, enabled, agents, extract: extraction }))
  if (ctx?.tools?.register) disposers.push(registerMindTools(ctx, { mind, enabled }))
  return () => disposers.splice(0).reverse().forEach(dispose => dispose?.())
}

export { BoundedStore } from './bounded-store.js'
export { GovernanceRuleStore, migrateLegacyGovernanceRules } from './governance-rule-store.js'
export { EvidenceStore } from './evidence-store.js'
export { ConceptStore } from './concept-store.js'
export { RelationStore } from './relation-store.js'
export { OntologyStore } from './ontology-store.js'
export { markedConstraintBlock, promoteGovernanceRule, revokeGovernanceRule, constraintMarker } from './agents.js'
export { createMindHandler, registerMindRoute } from './routes.js'
export { createMindTools, registerMindTools } from './tools.js'
export { createMindExtractor } from './extraction.js'
export { createLlmExtractCandidates } from './llm-extractor.js'
export { createMindExtractionRunner } from './extraction-runner.js'
export { createExtractionScheduler } from './extraction-scheduler.js'
