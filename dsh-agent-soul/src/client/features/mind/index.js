globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createMindFeature({ h, useEffect, request, API, data, rules, constraints, workspaceConstraints, setWorkspaceConstraints, ruleDraft, setRuleDraft, constraintDraft, setConstraintDraft, t, busy, mutate, confirm, setConfirm, constraintScope, setConstraintScope, constraintWorkspaceId, setConstraintWorkspaceId, evidencePage, setEvidencePage, contentTab, setContentTab }) {
    const governance = data?.governance || {}
    const ruleItems = Array.isArray(rules?.rules) ? rules.rules : Array.isArray(data?.rules?.items) ? data.rules.items : []
    const sessions = Array.isArray(governance.sessions) ? governance.sessions : []
    const agents = governance.agents || {}
    const constraintGroups = governance.constraints || constraints || {}
    const global = constraintGroups.global || {}
    const workspaceGroups = Array.isArray(constraintGroups.workspaces) ? constraintGroups.workspaces : []
    const registeredWorkspace = workspaceGroups.find(group => group.id === constraintWorkspaceId) || workspaceGroups[0]
    const selectedWorkspace = workspaceConstraints?.id === constraintWorkspaceId ? { ...registeredWorkspace, ...workspaceConstraints } : registeredWorkspace
    useEffect(() => {
      if (constraintScope !== 'workspace' || !constraintWorkspaceId || !workspaceGroups.some(group => group.id === constraintWorkspaceId)) return
      let mounted = true
      void request(`${API}/constraints?workspaceId=${encodeURIComponent(constraintWorkspaceId)}`).then(result => {
        if (!mounted || !result.workspace) return
        setWorkspaceConstraints({ id: constraintWorkspaceId, ...result.workspace })
      }).catch(() => {})
      return () => { mounted = false }
    }, [API, request, constraintScope, constraintWorkspaceId])
    const selectedConstraints = constraintScope === 'global' ? global : selectedWorkspace || {}
    const candidateConstraints = selectedConstraints.candidate || []
    const activeConstraints = selectedConstraints.active || []
    const archivedConstraints = selectedConstraints.archived || []
    const concepts = Array.isArray(governance.concepts) ? governance.concepts : []
    const relations = Array.isArray(governance.relations) ? governance.relations : []
    const allEvidence = sessions.flatMap(session => Array.isArray(session.evidence) ? session.evidence : [session]).filter(Boolean)
    const pages = Math.max(1, Math.ceil(allEvidence.length / 8))
    const shownEvidence = allEvidence.slice(evidencePage * 8, evidencePage * 8 + 8)

    const section = (key, title, body) => h('section', { key, className: 'as-section', 'aria-labelledby': `as-mind-${key}` }, [h('h3', { key: 'heading', id: `as-mind-${key}` }, title), body])
    const decide = (id, action, title, run) => h('div', { key: id, className: 'as-row' }, [
      h('strong', { key: 'title' }, title),
      h('span', { key: 'status', className: 'as-meta' }, t('candidate')),
      h('button', { key: 'action', type: 'button', className: 'as-button as-button-secondary', disabled: busy, 'aria-label': action, 'aria-haspopup': 'dialog', onClick: event => { event.stopPropagation?.(); setConfirm({ id, action }) } }, t(action)),
      h('div', { key: 'dialog', className: `as-confirm${confirm?.id === id ? ' show' : ''}`, role: 'dialog', 'aria-labelledby': `as-confirm-${id}`, 'aria-hidden': confirm?.id !== id }, [
        h('p', { key: 'question', id: `as-confirm-${id}` }, action === 'archive' ? t('confirmArchive') : t('confirmRemove')),
        h('button', { key: 'cancel', type: 'button', className: 'as-button', 'aria-label': 'cancel', onClick: () => setConfirm(null) }, t('cancel')),
        h('button', { key: 'confirm', type: 'button', className: 'as-button as-button-danger', 'aria-label': action, disabled: busy, onClick: () => { setConfirm(null); run() } }, t(action)),
      ]),
    ])

    const renderConstraint = (item, status) => h('article', { key: item.id || item.text, className: 'as-row' }, [
      h('strong', { key: 'title' }, item.title || item.text || item.id),
      item.evidence ? h('p', { key: 'evidence', className: 'as-note' }, item.evidence) : null,
      h('span', { key: 'status', className: 'as-meta' }, t(status === 'candidate' ? 'constraintPending' : status)),
      status === 'candidate' ? h('div', { key: 'actions', className: 'as-actions' }, [
        h('button', { key: 'approve', type: 'button', className: 'as-button', disabled: busy, onClick: () => mutate(`${API}/constraints`, { action: 'approve', id: item.id }) }, t('approve')),
        decide(`constraint-${item.id}`, 'archive', item.title || item.text || item.id, () => mutate(`${API}/constraints`, { action: 'archive', id: item.id })),
      ]) : status === 'archived' ? decide(`constraint-${item.id}`, 'remove', item.title || item.text || item.id, () => mutate(`${API}/constraints`, { action: 'delete', id: item.id })) : h('button', { key: 'migrate', type: 'button', className: 'as-button', disabled: busy, onClick: () => mutate(`${API}/constraints`, { action: 'migrate', id: item.id }) }, t('migrateConstraint')),
    ])
    const updateRuleDraft = (field, value) => setRuleDraft(current => ({ ...current, [field]: value }))
    const updateConstraintDraft = value => setConstraintDraft(value)
    const ruleForm = h('form', { className: 'as-form', onSubmit: event => { event.preventDefault(); void mutate(`${API}/rules`, ruleDraft); setRuleDraft({ title: '', instruction: '', evidence: '', keywords: '', paths: '' }) } }, [
      h('label', { key: 'title', className: 'as-field' }, [t('titleField'), h('input', { value: ruleDraft.title, maxLength: 160, onChange: event => updateRuleDraft('title', event.target.value) })]),
      h('label', { key: 'instruction', className: 'as-field' }, [t('instruction'), h('textarea', { value: ruleDraft.instruction, maxLength: 600, onChange: event => updateRuleDraft('instruction', event.target.value) })]),
      h('label', { key: 'evidence', className: 'as-field' }, [t('evidence'), h('textarea', { value: ruleDraft.evidence, maxLength: 1000, onChange: event => updateRuleDraft('evidence', event.target.value) })]),
      h('label', { key: 'keywords', className: 'as-field' }, [t('keywords'), h('input', { value: ruleDraft.keywords, maxLength: 300, onChange: event => updateRuleDraft('keywords', event.target.value) })]),
      h('label', { key: 'paths', className: 'as-field' }, [t('paths'), h('input', { value: ruleDraft.paths, maxLength: 300, onChange: event => updateRuleDraft('paths', event.target.value) })]),
      h('button', { key: 'submit', type: 'submit', className: 'as-button', disabled: busy }, t('createRule')),
    ])
    const constraintForm = h('form', { className: 'as-form', onSubmit: event => { event.preventDefault(); void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? constraintWorkspaceId : undefined, text: constraintDraft }) ; updateConstraintDraft('') } }, [
      h('label', { key: 'text', className: 'as-field' }, [t('constraintText'), h('textarea', { value: constraintDraft, maxLength: 600, onChange: event => updateConstraintDraft(event.target.value) })]),
      h('button', { key: 'submit', type: 'submit', className: 'as-button', disabled: busy || (constraintScope === 'workspace' && !workspaceGroups.some(group => group.id === constraintWorkspaceId)) }, t('submit')),
    ])

    const list = (items, empty) => items.length ? h('div', { className: 'as-list' }, items.map(item => h('article', { key: item.id || item.name || JSON.stringify(item), className: 'as-row' }, [h('strong', { key: 'title' }, item.title || item.name || item.id || ''), item.text ? h('p', { key: 'text', className: 'as-note' }, item.text) : null, item.evidence ? h('p', { key: 'evidence', className: 'as-note' }, item.evidence) : null]))) : h('p', { className: 'as-note' }, t(empty))

    const evidencePanel = h('div', { key: 'evidence-panel' }, [section('evidence', t('sessionEvidence'), shownEvidence.length ? h('div', { className: 'as-list' }, shownEvidence.map((item, index) => h('article', { key: item.id || index, className: 'as-row' }, [h('strong', { key: 'title' }, item.title || item.kind || item.id || ''), h('p', { key: 'text', className: 'as-note' }, item.text || item.summary || ''), item.evidence ? h('p', { key: 'evidence', className: 'as-note' }, item.evidence) : null]))) : h('p', { className: 'as-note' }, t('noSessionEvidence'))), pages > 1 ? h('nav', { key: 'evidence-pages', className: 'as-actions', 'aria-label': t('sessionEvidence') }, [h('button', { key: 'previous', type: 'button', disabled: evidencePage <= 0, onClick: () => setEvidencePage(value => Math.max(0, value - 1)) }, t('previous')), h('span', { key: 'page', className: 'as-meta' }, `${evidencePage + 1} / ${pages}`), h('button', { key: 'next', type: 'button', disabled: evidencePage >= pages - 1, onClick: () => setEvidencePage(value => Math.min(pages - 1, value + 1)) }, t('next'))]) : null])
    const constraintsPanel = section('constraints', t('constraints'), h('div', { className: 'as-list' }, [
        h('p', { key: 'note', className: 'as-note' }, t('constraintStageNote')),
        h('label', { key: 'scope', className: 'as-field' }, [t('global'), h('select', { value: constraintScope, onChange: event => setConstraintScope(event.target.value) }, [h('option', { key: 'global', value: 'global' }, t('global')), h('option', { key: 'workspace', value: 'workspace' }, t('workspace'))])]),
        constraintScope === 'workspace' ? h('label', { key: 'workspace', className: 'as-field' }, [t('currentWorkspace'), h('select', { value: selectedWorkspace?.id || '', onChange: event => setConstraintWorkspaceId(event.target.value) }, workspaceGroups.map(group => h('option', { key: group.id, value: group.id }, group.title || group.id)))]) : null,
        ...candidateConstraints.map(item => renderConstraint(item, 'candidate')),
        ...activeConstraints.map(item => renderConstraint(item, 'active')),
        ...archivedConstraints.map(item => renderConstraint(item, 'archived')),
        !candidateConstraints.length && !activeConstraints.length && !archivedConstraints.length ? h('p', { key: 'empty', className: 'as-note' }, t('noGovernanceConstraints')) : null,
        constraintForm,
      ]))
    const conceptsPanel = section('concepts', t('concepts'), concepts.length ? h('div', { className: 'as-list' }, concepts.map(item => h('article', { key: `concept-${item.id}`, className: 'as-row' }, [h('strong', { key: 'title' }, item.title || item.label || item.name || item.id), item.description || item.text ? h('p', { key: 'text', className: 'as-note' }, item.description || item.text) : null, h('span', { key: 'status', className: 'as-meta' }, t(item.status || 'active')), item.status === 'candidate' ? h('div', { key: 'actions', className: 'as-actions' }, [h('button', { key: 'approve', type: 'button', className: 'as-button', 'aria-label': 'approve', onClick: () => mutate(`${API}/rules/concepts/${encodeURIComponent(item.id)}/status`, { status: 'active' }) }, t('approve')), decide(`concept-${item.id}`, 'archive', item.title || item.label || item.name || item.id, () => mutate(`${API}/rules/concepts/${encodeURIComponent(item.id)}/status`, { status: 'archived' }))]) : null]))) : h('p', { className: 'as-note' }, t('noConcepts')))
    const relationsPanel = section('relations', t('relations'), h('div', { className: 'as-list' }, [h('p', { key: 'description', className: 'as-note' }, t('relationExplanation')), ...relations.map(item => h('article', { key: `relation-${item.id}`, className: 'as-row' }, [h('strong', { key: 'title' }, item.title || `${item.from || ''} ${item.type || ''} ${item.to || ''}`), h('span', { key: 'status', className: 'as-meta' }, t(item.status || 'active')), item.status === 'candidate' ? h('div', { key: 'actions', className: 'as-actions' }, [h('button', { key: 'approve', type: 'button', className: 'as-button', 'aria-label': 'approve', onClick: () => mutate(`${API}/rules/relations/${encodeURIComponent(item.id)}/status`, { status: 'active' }) }, t('approve')), decide(`relation-${item.id}`, 'archive', item.title || item.id, () => mutate(`${API}/rules/relations/${encodeURIComponent(item.id)}/status`, { status: 'archived' }))]) : null])), relations.length ? null : h('p', { key: 'empty', className: 'as-note' }, t('noRelations'))]))
    const agentsPanel = section('agents', t('agentsFiles'), list([agents.global, ...(agents.workspaces || [])].filter(Boolean), 'noAgentsFiles'))
    const rulesPanel = section('rules', t('rules'), h('div', { className: 'as-list' }, [ruleForm, ...ruleItems.map(item => h('article', { key: item.id, className: 'as-row' }, [h('strong', { key: 'title' }, item.title || item.id), h('p', { key: 'instruction', className: 'as-note' }, item.instruction || ''), h('span', { key: 'status', className: 'as-meta' }, t(item.status || 'candidate')), item.status === 'candidate' || item.status === 'paused' ? h('button', { key: 'approve', type: 'button', className: 'as-button', 'aria-label': 'approve', onClick: () => mutate(`${API}/rules/${encodeURIComponent(item.id)}/status`, { status: 'active' }) }, t('approve')) : null, item.status === 'active' ? h('button', { key: 'pause', type: 'button', className: 'as-button', onClick: () => mutate(`${API}/rules/${encodeURIComponent(item.id)}/status`, { status: 'paused' }) }, t('paused')) : null, item.status === 'active' ? h('button', { key: 'encoded', type: 'button', className: 'as-button', onClick: () => { const ref = item.checkRef || ''; return mutate(`${API}/rules/${encodeURIComponent(item.id)}/encoded`, { ref }) } }, t('markEncoded')) : null, item.status === 'archived' ? decide(`rule-${item.id}`, 'remove', item.title || item.id, () => mutate(`${API}/rules/${encodeURIComponent(item.id)}`, undefined, 'DELETE')) : decide(`rule-${item.id}`, 'archive', item.title || item.id, () => mutate(`${API}/rules/${encodeURIComponent(item.id)}/status`, { status: 'archived' }))]))]))
    const tab = typeof contentTab === 'string' && contentTab.startsWith('mind:') ? contentTab.slice(5) : 'summary'
    const tabLabels = [['summary', t('overview')], ['evidence', t('sessionEvidence')], ['constraints', t('constraints')], ['agents', t('agentsFiles')], ['concepts', t('concepts')], ['relations', t('relations')]]
    const summaryPanel = h('div', { key: 'summary-panel' }, [section('summary', t('overviewSummary'), h('div', { className: 'as-grid' }, [h('article', { className: 'as-module' }, [h('strong', null, t('sessionEvidence')), h('span', { className: 'as-meta' }, `${allEvidence.length} ${t('count')}`)]), h('article', { className: 'as-module' }, [h('strong', null, t('constraints')), h('span', { className: 'as-meta' }, `${candidateConstraints.length} ${t('candidate')} · ${activeConstraints.length} ${t('active')}`)]), h('article', { className: 'as-module' }, [h('strong', null, t('concepts')), h('span', { className: 'as-meta' }, `${concepts.filter(item => item.status === 'candidate').length} ${t('candidate')} · ${concepts.filter(item => item.status !== 'candidate').length} ${t('active')}`)]), h('article', { className: 'as-module' }, [h('strong', null, t('relations')), h('span', { className: 'as-meta' }, `${relations.filter(item => item.status === 'candidate').length} ${t('candidate')} · ${relations.filter(item => item.status !== 'candidate').length} ${t('active')}`)])])), candidateConstraints.length ? h('div', { className: 'as-list' }, candidateConstraints.map(item => h('p', { key: item.id, className: 'as-note' }, item.text || item.title || item.id))) : null])
    const panels = { summary: summaryPanel, evidence: evidencePanel, constraints: constraintsPanel, agents: agentsPanel, concepts: conceptsPanel, relations: relationsPanel, rules: rulesPanel }
    return h('section', { className: 'as-content', 'aria-labelledby': 'as-page-heading' }, [
      h('div', { key: 'heading', className: 'as-page-heading' }, [h('div', { key: 'title' }, [h('div', { className: 'as-eyebrow' }, 'Mind Workspace'), h('h2', { id: 'as-page-heading' }, t('mind')), h('p', { className: 'as-note' }, '证据、候选、治理文件和概念关系统一浏览。')]), h('span', { className: 'as-badge as-badge-pending' }, 'extraction provider pending')]),
      h('div', { key: 'tabs', className: 'as-subnav', role: 'tablist', 'aria-label': t('mind') }, tabLabels.map(([id, label]) => h('button', { key: id, type: 'button', role: 'tab', className: `as-tab${tab === id ? ' active' : ''}`, 'data-mind-tab': id, 'aria-selected': tab === id, onClick: () => setContentTab(`mind:${id}`) }, label))),
      ...Object.entries(panels).map(([id, panel]) => h('div', { key: id, className: `as-mind-panel${tab === id ? ' active' : ''}`, 'data-mind-view': id, 'aria-hidden': tab === id ? undefined : true }, panel)),
    ])
  },
})
