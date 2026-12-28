import { RuleStore } from './rule-store.js'
import { ConstraintStore } from './constraint-store.js'
import { EvidenceStore } from './evidence-store.js'
import { ConceptStore } from './concept-store.js'
import { RelationStore } from './relation-store.js'
import { promoteConstraint, revokeConstraint } from './agents.js'
import { createMindHandler, registerMindRoute } from './routes.js'
import { createMindTools, registerMindTools } from './tools.js'
import { createMindExtractor } from './extraction.js'
import { BoundedStore } from './bounded-store.js'

export function createMindCapability(options = {}) {
  const rules = options.rules ?? new RuleStore({ limit: options.limit, initial: options.initial?.rules, persist: options.persist?.rules, idFactory: options.idFactory, now: options.now })
  const constraints = options.constraints ?? new ConstraintStore({ limit: options.limit, initial: options.initial?.constraints, persist: options.persist?.constraints, idFactory: options.idFactory, now: options.now })
  const evidence = options.evidence ?? new EvidenceStore({ limit: options.evidenceLimit, initial: options.initial?.evidence, persist: options.persist?.evidence, idFactory: options.idFactory, now: options.now })
  const concepts = options.concepts ?? new ConceptStore({ limit: options.limit, initial: options.initial?.concepts, persist: options.persist?.concepts, idFactory: options.idFactory, now: options.now })
  const relations = options.relations ?? new RelationStore({ limit: options.limit, initial: options.initial?.relations, persist: options.persist?.relations, idFactory: options.idFactory, now: options.now })
  const extractions = options.extractions ?? new BoundedStore({ limit: options.extractionLimit, initial: options.initial?.extractions, persist: options.persist?.extractions, idFactory: options.idFactory, now: options.now })
  return {
    rules,
    constraints,
    evidence,
    concepts,
    relations,
    extractions,
    list() { return { rules: rules.list(), constraints: constraints.list(), evidence: evidence.list(), concepts: concepts.list(), relations: relations.list() } },
    async promoteConstraint(id, agents) {
      const candidate = constraints.get(id)
      return promoteConstraint({ candidate, agents, archive: value => constraints.archive(value) })
    },
    async revoke(kind, id, at, agents) {
      const store = { rules, constraints, evidence }[kind]
      if (!store) throw new Error(`unknown mind store ${kind}`)
      if (kind === 'constraints' && agents) {
        return revokeConstraint({ candidate: constraints.get(id), agents, revoke: value => constraints.revoke(value, at), at })
      }
      return store.revoke ? store.revoke(id, at) : store.remove(id)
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
export { RuleStore } from './rule-store.js'
export { ConstraintStore } from './constraint-store.js'
export { EvidenceStore } from './evidence-store.js'
export { ConceptStore } from './concept-store.js'
export { RelationStore } from './relation-store.js'
export { markedConstraintBlock, promoteConstraint, constraintMarker } from './agents.js'
export { createMindHandler, registerMindRoute } from './routes.js'
export { createMindTools, registerMindTools } from './tools.js'
export { createMindExtractor } from './extraction.js'
export { createLlmExtractCandidates } from './llm-extractor.js'
export { createMindExtractionRunner } from './extraction-runner.js'
export { createExtractionScheduler } from './extraction-scheduler.js'
