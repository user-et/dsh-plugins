globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createMindFeature({ h, request, API, data, rules, constraints, workspaceConstraints, agentsDocuments, selectedAgentsDocument = '', setSelectedAgentsDocument = () => {}, selectedEvidenceIds = [], setSelectedEvidenceIds = () => {}, expandedEvidenceId = null, setExpandedEvidenceId = () => {}, extractEvidence = () => {}, ruleDraft, setRuleDraft, constraintDraft, setConstraintDraft, t, busy, mutate, confirm, setConfirm, constraintScope, setConstraintScope, constraintWorkspaceId, setConstraintWorkspaceId, evidencePage, setEvidencePage, contentTab, setContentTab }) {
    const governance = data?.governance || {}
    const mind = data?.mind || {}
    const displayText = value => {
      if (Array.isArray(value)) return value.map(displayText).filter(Boolean).join(', ')
      if (value === null || value === undefined) return ''
      if (typeof value === 'object') return displayText(value.type || value.kind || value.label || value.message)
      return String(value)
    }
    const detailedText = value => {
      if (Array.isArray(value)) return value.map(detailedText).filter(Boolean).join(' · ')
      if (value === null || value === undefined || value === '') return ''
      if (typeof value === 'object') {
        const parts = [value.type || value.kind, value.message || value.summary || value.text || value.label].map(detailedText).filter(Boolean)
        return parts.length ? [...new Set(parts)].join(' · ') : JSON.stringify(value)
      }
      return String(value)
    }
    const ruleItems = Array.isArray(rules?.rules) ? rules.rules : Array.isArray(data?.rules?.items) ? data.rules.items : Array.isArray(mind.rules) ? mind.rules : []
    const sessions = Array.isArray(governance.sessions) ? governance.sessions : []
    const agents = governance.agents || {}
    const documentAgents = agentsDocuments && typeof agentsDocuments === 'object' ? agentsDocuments : null
    const agentDocuments = documentAgents && (documentAgents.global || (Array.isArray(documentAgents.workspaces) && documentAgents.workspaces.length))
      ? [documentAgents.global, ...(documentAgents.workspaces || [])].filter(Boolean)
      : [agents.global, ...(agents.workspaces || [])].filter(Boolean)
    const constraintGroups = governance.constraints || constraints || {}
    const globalConstraints = constraintGroups.global || {
      candidate: Array.isArray(constraintGroups.constraints) ? constraintGroups.constraints.filter(item => item.status === 'candidate') : [],
      active: Array.isArray(constraintGroups.constraints) ? constraintGroups.constraints.filter(item => item.status === 'active') : [],
      archived: Array.isArray(constraintGroups.constraints) ? constraintGroups.constraints.filter(item => item.status === 'archived') : [],
    }
    const workspaceGroups = Array.isArray(constraintGroups.workspaces) ? constraintGroups.workspaces : []
    const registeredWorkspace = workspaceGroups.find(group => group.id === constraintWorkspaceId) || workspaceGroups[0]
    const selectedWorkspace = workspaceConstraints?.id === constraintWorkspaceId ? { ...registeredWorkspace, ...workspaceConstraints } : registeredWorkspace
    const selectedConstraints = constraintScope === 'global' ? globalConstraints : selectedWorkspace || {}
    const candidateConstraints = selectedConstraints.candidate || []
    const activeConstraints = selectedConstraints.active || []
    const archivedConstraints = selectedConstraints.archived || []
    const concepts = Array.isArray(governance.concepts) ? governance.concepts : Array.isArray(mind.concepts) ? mind.concepts : []
    const relations = Array.isArray(governance.relations) ? governance.relations : Array.isArray(mind.relations) ? mind.relations : []
    const sessionEvidence = sessions.flatMap(session => Array.isArray(session?.evidence) ? session.evidence : [session]).filter(Boolean)
    const statusEvidence = Array.isArray(mind.evidence) ? mind.evidence : []
    const allEvidence = sessionEvidence.length ? sessionEvidence : statusEvidence
    const pages = Math.max(1, Math.ceil(allEvidence.length / 8))
    const shownEvidence = allEvidence.slice(evidencePage * 8, evidencePage * 8 + 8)

    const section = (key, title, body, badge = null) => h('section', { key, className: 'card', 'aria-labelledby': `as-mind-${key}` }, [
      h('div', { key: 'head', className: 'card-top' }, [h('h3', { key: 'title', id: `as-mind-${key}` }, title), badge]),
      body,
    ])
    const badge = (text, tone = '') => h('span', { key: 'badge', className: `badge${tone ? ` ${tone}` : ''}` }, text)
    const empty = text => h('div', { key: 'empty', className: 'empty' }, [h('strong', { key: 'title' }, text)])

    const decide = (id, action, title, run) => h('div', { key: id, className: 'as-actions' }, [
      h('button', { key: 'action', type: 'button', className: 'as-button as-button-secondary', disabled: busy, 'aria-label': action, 'aria-haspopup': 'dialog', onClick: event => { event.stopPropagation?.(); setConfirm({ id, action }) } }, t(action)),
      h('div', { key: 'dialog', className: `as-confirm${confirm?.id === id ? ' show' : ''}`, role: 'dialog', 'aria-labelledby': `as-confirm-${id}`, 'aria-hidden': confirm?.id !== id }, [
        h('p', { key: 'question', id: `as-confirm-${id}` }, action === 'archive' ? t('confirmArchive') : t('confirmRemove')),
        h('button', { key: 'cancel', type: 'button', className: 'as-button', 'aria-label': 'cancel', onClick: () => setConfirm(null) }, t('cancel')),
        h('button', { key: 'confirm', type: 'button', className: 'as-button as-button-danger', 'aria-label': action, disabled: busy, onClick: () => { setConfirm(null); run() } }, t(action)),
      ]),
    ])

    const renderConstraint = (item, status) => h('article', { key: item.id || item.text, className: 'row' }, [
      h('div', { key: 'body' }, [
        h('strong', { key: 'title' }, item.title || item.text || item.id),
        item.evidence ? h('span', { key: 'evidence' }, displayText(item.evidence)) : null,
      ]),
      h('span', { key: 'status', className: `badge${status === 'candidate' ? ' pending' : status === 'active' ? ' ok' : ''}` }, t(status === 'candidate' ? 'constraintPending' : status)),
      status === 'candidate' ? h('div', { key: 'actions', className: 'as-actions' }, [
        h('button', { key: 'approve', type: 'button', className: 'as-button', disabled: busy, onClick: () => mutate(`${API}/constraints`, { action: 'approve', id: item.id }) }, t('approve')),
        decide(`constraint-${item.id}`, 'archive', item.title || item.text || item.id, () => mutate(`${API}/constraints`, { action: 'archive', id: item.id })),
      ]) : status === 'archived' ? decide(`constraint-${item.id}`, 'remove', item.title || item.text || item.id, () => mutate(`${API}/constraints`, { action: 'delete', id: item.id })) : h('button', { key: 'migrate', type: 'button', className: 'as-button', disabled: busy, onClick: () => mutate(`${API}/constraints`, { action: 'migrate', id: item.id }) }, t('migrateConstraint')),
    ])
    const updateRuleDraft = (field, value) => setRuleDraft(current => ({ ...current, [field]: value }))
    const updateConstraintDraft = value => setConstraintDraft(value)
    const ruleForm = h('form', { key: 'form', className: 'as-form', onSubmit: event => { event.preventDefault(); void mutate(`${API}/rules`, ruleDraft); setRuleDraft({ title: '', instruction: '', evidence: '', keywords: '', paths: '' }) } }, [
      h('label', { key: 'title', className: 'as-field' }, [t('titleField'), h('input', { value: ruleDraft.title, maxLength: 160, onChange: event => updateRuleDraft('title', event.target.value) })]),
      h('label', { key: 'instruction', className: 'as-field' }, [t('instruction'), h('textarea', { value: ruleDraft.instruction, maxLength: 600, onChange: event => updateRuleDraft('instruction', event.target.value) })]),
      h('label', { key: 'evidence', className: 'as-field' }, [t('evidence'), h('textarea', { value: ruleDraft.evidence, maxLength: 1000, onChange: event => updateRuleDraft('evidence', event.target.value) })]),
      h('label', { key: 'keywords', className: 'as-field' }, [t('keywords'), h('input', { value: ruleDraft.keywords, maxLength: 300, onChange: event => updateRuleDraft('keywords', event.target.value) })]),
      h('label', { key: 'paths', className: 'as-field' }, [t('paths'), h('input', { value: ruleDraft.paths, maxLength: 300, onChange: event => updateRuleDraft('paths', event.target.value) })]),
      h('button', { key: 'submit', type: 'submit', className: 'as-button', disabled: busy }, t('createRule')),
    ])
    const constraintForm = h('form', { key: 'form', className: 'as-form', onSubmit: event => { event.preventDefault(); void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? constraintWorkspaceId : undefined, text: constraintDraft }); updateConstraintDraft('') } }, [
      h('label', { key: 'text', className: 'as-field' }, [t('constraintText'), h('textarea', { value: constraintDraft, maxLength: 600, onChange: event => updateConstraintDraft(event.target.value) })]),
      h('button', { key: 'submit', type: 'submit', className: 'as-button', disabled: busy || (constraintScope === 'workspace' && !workspaceGroups.some(group => group.id === constraintWorkspaceId)) }, t('submit')),
    ])
    const list = (items, emptyText) => items.length
      ? h('div', { className: 'list' }, items.map((item, index) => h('div', { key: item.id || item.name || index, className: 'row' }, [h('div', { key: 'body' }, [h('strong', { key: 'title' }, item.title || item.name || item.id || ''), item.text ? h('span', { key: 'text' }, item.text) : null, item.evidence ? h('span', { key: 'evidence' }, displayText(item.evidence)) : null])])) )
      : empty(t(emptyText))

    const evidencePanel = h('div', { key: 'evidence-panel' }, [
      section('evidence', t('sessionEvidence'), h('div', { key: 'body', className: 'list' }, [
        h('div', { key: 'actions', className: 'as-actions' }, [
          h('button', { key: 'extract', type: 'button', className: 'as-button', disabled: busy || !selectedEvidenceIds.length, onClick: () => void extractEvidence(selectedEvidenceIds) }, t('extractSelected')),
          h('span', { key: 'note', className: 'as-meta' }, '提炼只生成候选，不会自动启用。'),
        ]),
        shownEvidence.length ? h('div', { key: 'table-wrap', className: 'table-wrap' }, [
          h('table', { key: 'table' }, [
            h('thead', { key: 'head' }, h('tr', { key: 'row' }, [h('th', { key: 'select' }, '选择'), h('th', { key: 'id' }, 'ID'), h('th', { key: 'summary' }, '摘要'), h('th', { key: 'source' }, '来源'), h('th', { key: 'scope' }, 'Scope'), h('th', { key: 'status' }, '状态'), h('th', { key: 'details' }, '详情')])),
            h('tbody', { key: 'body' }, shownEvidence.flatMap((item, index) => {
              const detailId = `as-evidence-detail-${item.id || index}`
              const expanded = expandedEvidenceId === item.id
              const row = h('tr', { key: item.id || index }, [
                h('td', { key: 'select' }, h('input', {
                  key: 'select', type: 'checkbox', 'aria-label': `${t('selectEvidence')} ${item.id || ''}`,
                  checked: selectedEvidenceIds.includes(item.id),
                  onChange: event => setSelectedEvidenceIds(current => event.target.checked ? [...new Set([...current, item.id])] : current.filter(id => id !== item.id)),
                })),
                h('td', { key: 'id' }, item.id || '—'),
                h('td', { key: 'summary', title: displayText(item.summary || item.text || item.title || item.kind) }, displayText(item.summary || item.text || item.title || item.kind).slice(0, 80) || '—'),
                h('td', { key: 'source' }, displayText(item.source) || 'session'),
                h('td', { key: 'scope' }, displayText(item.scope) || 'workspace'),
                h('td', { key: 'status' }, badge(item.status || 'active', 'ok')),
                h('td', { key: 'details' }, h('button', {
                  key: 'toggle', type: 'button', className: 'as-button as-button-secondary',
                  'aria-expanded': expanded, 'aria-controls': detailId,
                  onClick: () => setExpandedEvidenceId(expanded ? null : item.id),
                }, expanded ? '收起' : '详情')),
              ])
              if (!expanded) return [row]
              return [row, h('tr', { key: `${item.id || index}-detail`, className: 'as-evidence-expanded' }, [
                h('td', { key: 'detail', id: detailId, colSpan: 7 }, [
                  h('div', { key: 'inner', className: 'as-evidence-expanded-inner' }, [
                    h('div', { key: 'text', className: 'as-evidence-expanded-text' }, displayText(item.text) || '—'),
                    h('div', { key: 'meta', className: 'as-evidence-expanded-meta' }, [
                      h('strong', { key: 'kind' }, `类型：${displayText(item.kind) || '—'}`),
                      h('span', { key: 'source' }, `来源：${detailedText(item.source) || '—'}`),
                      h('span', { key: 'occurrences' }, `出现：${displayText(item.occurrences ?? 1)}`),
                      h('span', { key: 'createdAt' }, `创建：${displayText(item.createdAt) || '—'}`),
                      ...(Array.isArray(item.sources) && item.sources.length
                        ? item.sources.map((source, sourceIndex) => h('span', { key: `source-${sourceIndex}` }, `记录：${detailedText(source) || '—'}`))
                        : []),
                    ]),
                  ]),
                ]),
              ])]
            })),
          ]),
        ]) : empty(t('noSessionEvidence')),
        pages > 1 ? h('nav', { key: 'evidence-pages', className: 'as-actions', 'aria-label': t('sessionEvidence') }, [h('button', { key: 'previous', type: 'button', className: 'as-button', disabled: evidencePage <= 0, onClick: () => setEvidencePage(value => Math.max(0, value - 1)) }, t('previous')), h('span', { key: 'page', className: 'as-meta' }, `${evidencePage + 1} / ${pages}`), h('button', { key: 'next', type: 'button', className: 'as-button', disabled: evidencePage >= pages - 1, onClick: () => setEvidencePage(value => Math.min(pages - 1, value + 1)) }, t('next'))]) : null,
      ]), badge(`${allEvidence.length} 组`, 'ok')),
    ])

    const constraintsPanel = section('constraints', t('constraints'), h('div', { key: 'body', className: 'list' }, [
      h('p', { key: 'note', className: 'as-note' }, t('constraintStageNote')),
      h('label', { key: 'scope', className: 'as-field' }, [t('global'), h('select', { value: constraintScope, onChange: event => setConstraintScope(event.target.value) }, [h('option', { key: 'global', value: 'global' }, t('global')), h('option', { key: 'workspace', value: 'workspace' }, t('workspace'))])]),
      constraintScope === 'workspace' ? h('label', { key: 'workspace', className: 'as-field' }, [t('currentWorkspace'), h('select', { value: selectedWorkspace?.id || '', onChange: event => setConstraintWorkspaceId(event.target.value) }, workspaceGroups.map(group => h('option', { key: group.id, value: group.id }, group.title || group.id)))]) : null,
      ...candidateConstraints.map(item => renderConstraint(item, 'candidate')),
      ...activeConstraints.map(item => renderConstraint(item, 'active')),
      ...archivedConstraints.map(item => renderConstraint(item, 'archived')),
      !candidateConstraints.length && !activeConstraints.length && !archivedConstraints.length ? empty(t('noGovernanceConstraints')) : null,
      constraintForm,
    ]), h('div', { key: 'badges', className: 'as-actions' }, [badge(`${candidateConstraints.length} ${t('candidate')}`, 'pending'), badge(`${activeConstraints.length} ${t('active')}`, 'ok')]))

    const agentDocumentKey = (doc, index) => doc.scope === 'global' ? 'global' : `workspace:${doc.workspaceId || index}`
    const orderedAgentDocuments = agentDocuments.slice().sort((left, right) => {
      if (left.scope === 'global' && right.scope !== 'global') return -1
      if (right.scope === 'global' && left.scope !== 'global') return 1
      return Number(left.exists === false) - Number(right.exists === false)
    })
    const selectedAgentKey = orderedAgentDocuments.some((doc, index) => agentDocumentKey(doc, index) === selectedAgentsDocument) ? selectedAgentsDocument : ''
    const activeAgentDocument = orderedAgentDocuments.find((doc, index) => agentDocumentKey(doc, index) === selectedAgentKey) || orderedAgentDocuments[0] || null
    const agentDocumentTitle = doc => doc.scope === 'global' ? `${t('global')} AGENTS.md` : `${doc.title || doc.workspaceId || t('workspace')} AGENTS.md`
    const agentsPanel = section('agents', t('agentsFiles'), h('div', { key: 'body', className: 'list' }, [
      orderedAgentDocuments.length ? h('label', { key: 'picker', className: 'as-field' }, [
        '选择文档',
        h('select', {
          key: 'select', 'aria-label': '选择 AGENTS.md',
          value: activeAgentDocument ? agentDocumentKey(activeAgentDocument, orderedAgentDocuments.indexOf(activeAgentDocument)) : '',
          onChange: event => setSelectedAgentsDocument(event.target.value),
        }, orderedAgentDocuments.map((doc, index) => h('option', { key: agentDocumentKey(doc, index), value: agentDocumentKey(doc, index) }, `${agentDocumentTitle(doc)}${doc.exists === false ? '（未找到）' : ''}`))),
      ]) : null,
      activeAgentDocument ? h('div', { key: 'preview', className: 'as-agents-preview' }, [
        h('div', { key: 'head', className: 'as-agents-head' }, [
          h('strong', { key: 'title' }, agentDocumentTitle(activeAgentDocument)),
          h('span', { key: 'path', className: 'as-meta' }, displayText(activeAgentDocument.path) || '—'),
          activeAgentDocument.truncated ? h('span', { key: 'truncated', className: 'as-meta' }, '内容已截断') : null,
        ]),
        activeAgentDocument.exists === false
          ? h('div', { key: 'missing', className: 'as-agents-missing' }, [h('strong', { key: 'title' }, '未找到 AGENTS.md'), h('span', { key: 'path', className: 'as-meta' }, displayText(activeAgentDocument.path) || '—')])
          : h('pre', { key: 'content', className: 'as-agents-content' }, displayText(activeAgentDocument.content ?? activeAgentDocument.text) || '（空）'),
      ]) : empty(t('noAgentsFiles')),
      h('p', { key: 'note', className: 'as-note' }, 'AGENTS.md 是原生治理真源；此处为只读预览。'),
    ]), badge(`${agentDocuments.filter(doc => doc.exists !== false).length}`, 'ok'))

    const conceptsPanel = section('concepts', t('concepts'), h('div', { key: 'body', className: 'list' }, concepts.length ? concepts.map(item => h('article', { key: `concept-${item.id}`, className: 'row' }, [
      h('div', { key: 'body' }, [h('strong', { key: 'title' }, item.title || item.label || item.name || item.id), item.description || item.text ? h('span', { key: 'text' }, item.description || item.text) : null]),
      h('span', { key: 'status', className: `badge${item.status === 'candidate' ? ' pending' : ' ok'}` }, t(item.status || 'active')),
      item.status === 'candidate' ? h('div', { key: 'actions', className: 'as-actions' }, [
        h('button', { key: 'approve', type: 'button', className: 'as-button', 'aria-label': 'approve', onClick: () => mutate(`${API}/rules/concepts/${encodeURIComponent(item.id)}/status`, { status: 'active' }) }, t('approve')),
        decide(`concept-${item.id}`, 'archive', item.title || item.label || item.name || item.id, () => mutate(`${API}/rules/concepts/${encodeURIComponent(item.id)}/status`, { status: 'archived' })),
      ]) : null,
    ])) : empty(t('noConcepts'))), h('div', { key: 'badges', className: 'as-actions' }, [badge(`${concepts.filter(item => item.status === 'candidate').length} ${t('candidate')}`, 'pending'), badge(`${concepts.filter(item => item.status !== 'candidate').length} ${t('active')}`, 'ok')]))

    const relationsPanel = section('relations', t('relations'), h('div', { key: 'body', className: 'list' }, [
      h('p', { key: 'description', className: 'as-note' }, t('relationExplanation')),
      relations.length ? h('div', { key: 'table-wrap', className: 'table-wrap' }, [h('table', { key: 'table' }, [
        h('thead', { key: 'head' }, h('tr', { key: 'row' }, [h('th', { key: 'relation' }, '关系'), h('th', { key: 'source' }, 'Source'), h('th', { key: 'target' }, 'Target'), h('th', { key: 'evidence' }, '来源证据'), h('th', { key: 'status' }, '状态'), h('th', { key: 'actions' }, '操作')])),
        h('tbody', { key: 'body' }, relations.map(item => h('tr', { key: `relation-${item.id}` }, [
          h('td', { key: 'relation' }, [h('strong', { key: 'type' }, item.type || item.title || 'related'), h('span', { key: 'id', className: 'as-meta' }, item.id)]),
          h('td', { key: 'source' }, item.from || item.sourceConceptId || '—'),
          h('td', { key: 'target' }, item.to || item.targetConceptId || '—'),
          h('td', { key: 'evidence' }, displayText(item.evidence) || '—'),
          h('td', { key: 'status' }, badge(t(item.status || 'active'), item.status === 'candidate' ? 'pending' : 'ok')),
          item.status === 'candidate' ? h('td', { key: 'actions' }, h('div', { className: 'as-actions' }, [h('button', { type: 'button', className: 'as-button', 'aria-label': 'approve', onClick: () => mutate(`${API}/rules/relations/${encodeURIComponent(item.id)}/status`, { status: 'active' }) }, t('approve')), decide(`relation-${item.id}`, 'archive', item.title || item.id, () => mutate(`${API}/rules/relations/${encodeURIComponent(item.id)}/status`, { status: 'archived' }))])) : null,
        ]))),
      ])]) : empty(t('noRelations')),
    ]), h('div', { key: 'badges', className: 'as-actions' }, [badge(`${relations.filter(item => item.status === 'candidate').length} ${t('candidate')}`, 'pending'), badge(`${relations.filter(item => item.status !== 'candidate').length} ${t('active')}`, 'ok')]))

    const rulesPanel = section('rules', t('rules'), h('div', { key: 'body', className: 'list' }, [ruleForm, ...ruleItems.map(item => h('article', { key: item.id, className: 'row' }, [
      h('div', { key: 'body' }, [h('strong', { key: 'title' }, item.title || item.id), h('span', { key: 'instruction' }, item.instruction || '')]),
      h('span', { key: 'status', className: `badge${item.status === 'candidate' || item.status === 'paused' ? ' pending' : ' ok'}` }, t(item.status || 'candidate')),
      h('div', { key: 'actions', className: 'as-actions' }, [
        item.status === 'candidate' || item.status === 'paused' ? h('button', { key: 'approve', type: 'button', className: 'as-button', 'aria-label': 'approve', onClick: () => mutate(`${API}/rules/${encodeURIComponent(item.id)}/status`, { status: 'active' }) }, t('approve')) : null,
        item.status === 'active' ? h('button', { key: 'pause', type: 'button', className: 'as-button', onClick: () => mutate(`${API}/rules/${encodeURIComponent(item.id)}/status`, { status: 'paused' }) }, t('paused')) : null,
        item.status === 'active' ? h('button', { key: 'encoded', type: 'button', className: 'as-button', onClick: () => { const ref = item.checkRef || ''; return mutate(`${API}/rules/${encodeURIComponent(item.id)}/encoded`, { ref }) } }, t('markEncoded')) : null,
        item.status === 'archived' ? decide(`rule-${item.id}`, 'remove', item.title || item.id, () => mutate(`${API}/rules/${encodeURIComponent(item.id)}`, undefined, 'DELETE')) : decide(`rule-${item.id}`, 'archive', item.title || item.id, () => mutate(`${API}/rules/${encodeURIComponent(item.id)}/status`, { status: 'archived' })),
      ]),
    ]))]))

    const tab = typeof contentTab === 'string' && contentTab.startsWith('mind:') ? contentTab.slice(5) : 'summary'
    const tabLabels = [['summary', t('overview')], ['evidence', t('sessionEvidence')], ['constraints', t('constraints')], ['rules', t('rules')], ['agents', t('agentsFiles')], ['concepts', t('concepts')], ['relations', t('relations')]]
    const candidateRuleCount = ruleItems.filter(item => item.status === 'candidate').length
    const evidenceCount = allEvidence.length
    const conceptCandidates = concepts.filter(item => item.status === 'candidate').length
    const conceptActive = concepts.filter(item => item.status !== 'candidate').length
    const relationCandidates = relations.filter(item => item.status === 'candidate').length
    const relationActive = relations.filter(item => item.status !== 'candidate').length
    const agentFiles = agentDocuments.filter(doc => doc.exists !== false).length
    const flowCard = (step, title, detail, tone, status) => h('div', { key: step, className: 'card' }, [h('div', { key: 'step', className: 'step' }, step), h('h3', { key: 'title' }, title), h('p', { key: 'detail' }, detail), badge(status, tone)])
    const graphNodes = concepts.slice(0, 5)
    const summaryPanel = h('div', { key: 'summary-panel' }, [
      h('div', { key: 'flow', className: 'flow' }, [
        flowCard('01 · SOURCE', t('sessionEvidence'), `${evidenceCount} 组 typed evidence`, 'ok', '可查看'),
        flowCard('02 · CANDIDATE', t('constraints'), `${candidateConstraints.length} 个等待审核`, 'pending', 'candidate'),
        flowCard('03 · GOVERNANCE', 'AGENTS.md', `${agentFiles} 个治理文件`, 'ok', 'CAS 保护'),
        flowCard('04 · CONCEPT', t('concepts'), `${conceptCandidates} 候选 · ${conceptActive} 生效`, conceptCandidates ? 'pending' : 'ok', conceptCandidates ? '有待审' : 'active'),
        flowCard('05 · RELATION', t('relations'), `${relationCandidates} 候选 · ${relationActive} 生效`, relationCandidates ? 'pending' : 'ok', relationCandidates ? '有待审' : 'active'),
      ]),
      h('div', { key: 'graph-card', className: 'card', style: { marginTop: '12px' } }, [
        h('h3', { key: 'title' }, '概念关系概览'),
        h('p', { key: 'note' }, '关系图只展示已选 scope 的有限节点；详细审核请进入“关系”页。'),
        h('div', { key: 'graph', className: 'graph' }, [
          ...graphNodes.map((concept, index) => h('div', { key: concept.id || index, className: `node ${'abcde'[index]}` }, concept.name || concept.label || concept.id || '—')),
          h('div', { key: 'note', className: 'graph-note' }, `${concepts.length} 节点 · ${relations.length} 条关系`),
        ]),
      ]),
    ])

    const panels = { summary: summaryPanel, evidence: evidencePanel, constraints: constraintsPanel, agents: agentsPanel, concepts: conceptsPanel, relations: relationsPanel, rules: rulesPanel }
    return h('section', { className: 'as-content' }, [
      h('div', { key: 'heading', className: 'heading' }, [
        h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'Mind Workspace'), h('h2', { key: 'h2', id: 'as-page-heading' }, t('mind')), h('p', { key: 'p' }, '证据、候选、治理文件和概念关系统一浏览。')]),
        h('span', { key: 'badge', className: 'badge' }, t('extractionMode')),
      ]),
      h('div', { key: 'tabs', className: 'subnav', role: 'tablist', 'aria-label': t('mind') }, tabLabels.map(([id, label]) => h('button', { key: id, type: 'button', role: 'tab', className: tab === id ? 'active' : '', 'data-mind-tab': id, 'aria-selected': tab === id, onClick: () => setContentTab(`mind:${id}`) }, label))),
      ...Object.entries(panels).map(([id, panel]) => h('div', { key: id, className: `mind-panel${tab === id ? ' active' : ''}`, 'data-mind-view': id, 'aria-hidden': tab === id ? undefined : true }, panel)),
    ])
  },
})
