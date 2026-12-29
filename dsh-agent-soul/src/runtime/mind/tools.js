const objectOutput = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
}

const objectParameters = properties => ({ type: 'object', properties, required: [], additionalProperties: false })

export function createMindTools({ mind, enabled = () => true } = {}) {
  if (!mind) throw new TypeError('mind capability is required')
  const gate = () => {
    if (!enabled()) throw new Error('Mind is disabled')
  }
  return [
    {
      name: 'capture_mind_evidence',
      description: 'Store one explicit, typed, source-linked evidence item for later human review. Does not create or activate rules.',
      parameters: objectParameters({
        text: { type: 'string', description: 'A concise evidence excerpt; do not provide a full transcript.' },
        kind: { type: 'string', description: 'Evidence kind, such as user-correction or tool-failure.' },
        scope: { type: 'string', enum: ['global', 'workspace'] },
        workspaceId: { type: 'string' },
        source: { type: 'object', additionalProperties: true },
      }),
      output: objectOutput,
      async execute(args) {
        gate()
        if (!String(args.text ?? '').trim()) throw new Error('evidence text is required')
        return { evidence: await mind.evidence.capture(args) }
      },
    },
    {
      name: 'propose_governance_rule',
      description: 'Create a reviewable governance rule candidate linked to existing evidence IDs. Candidate creation never approves the rule or writes AGENTS.md.',
      parameters: objectParameters({
        title: { type: 'string' }, text: { type: 'string' },
        scope: { type: 'string', enum: ['global', 'workspace'] },
        workspaceId: { type: 'string' },
        evidenceIds: { type: 'array', items: { type: 'string' } },
        checkRef: { type: 'string' },
        source: { type: 'string' },
      }),
      output: objectOutput,
      async execute(args) {
        gate()
        if (!String(args.text ?? args.instruction ?? '').trim()) throw new Error('governance rule text is required')
        return { rule: await mind.governanceRules.propose(args) }
      },
    },
  ]
}

export function registerMindTools(ctx, options) {
  const registrations = createMindTools(options).map(tool => ctx.tools.register(tool))
  return () => registrations.reverse().forEach(dispose => dispose?.())
}
