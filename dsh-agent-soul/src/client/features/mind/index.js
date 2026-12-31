globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createMindFeature({ h, request, API, data, governanceRules = [], evidence = [], workspaces = [], agentsDocuments, selectedAgentsDocument = '', setSelectedAgentsDocument = () => {}, selectedEvidenceIds = [], setSelectedEvidenceIds = () => {}, expandedEvidenceId = null, setExpandedEvidenceId = () => {}, extractEvidence = () => {}, governanceRuleTitle = '', setGovernanceRuleTitle = () => {}, governanceRuleText = '', setGovernanceRuleText = () => {}, governanceRuleEvidenceText = '', setGovernanceRuleEvidenceText = () => {}, governanceRuleCheckRef = '', setGovernanceRuleCheckRef = () => {}, governanceScope = 'global', setGovernanceScope = () => {}, governanceWorkspaceId = '', setGovernanceWorkspaceId = () => {}, governanceDrawerOpen = false, setGovernanceDrawerOpen = () => {}, governanceDrawerRef = null, t, busy, mutate, confirm, setConfirm, evidencePage, setEvidencePage, contentTab, setContentTab }) {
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
    const allEvidence = Array.isArray(evidence) ? evidence : []
    const concepts = Array.isArray(mind.concepts) ? mind.concepts : []
    const relations = Array.isArray(mind.relations) ? mind.relations : []
    const rules = Array.isArray(governanceRules) ? governanceRules : []
    const ontology = mind.ontology && typeof mind.ontology === 'object' ? mind.ontology : {}
    const conceptTypes = Array.isArray(ontology.conceptTypes) ? ontology.conceptTypes : []
    const relationTypes = Array.isArray(ontology.relationTypes) ? ontology.relationTypes : []
    const conceptTypeName = item => {
      const id = item?.conceptType || 'term'
      return conceptTypes.find(type => type.id === id)?.label || id
    }
    const relationTypeName = kind => relationTypes.find(type => type.id === kind)?.label || kind || 'relation'
    const sortedConceptTypes = [...conceptTypes].sort((a, b) => Number(b.status === 'candidate') - Number(a.status === 'candidate'))
    const sortedRelationTypes = [...relationTypes].sort((a, b) => Number(b.status === 'candidate') - Number(a.status === 'candidate'))
    const typeCount = (types, key) => h('div', { key: `${key}-counts`, className: 'as-actions' }, [
      types.some(type => type.status === 'candidate') ? badge(`${types.filter(type => type.status === 'candidate').length} ${t('candidate')}`, 'pending', `${key}-candidate-count`) : null,
      badge(`${types.filter(type => type.status === 'confirmed').length} ${t('confirmed')}`, 'ok', `${key}-confirmed-count`),
    ])
    const pages = Math.max(1, Math.ceil(allEvidence.length / 8))
    const shownEvidence = allEvidence.slice(evidencePage * 8, evidencePage * 8 + 8)
    const documentAgents = agentsDocuments && typeof agentsDocuments === 'object' ? agentsDocuments : null
    const agentDocuments = documentAgents
      ? [documentAgents.global, ...(documentAgents.workspaces || [])].filter(Boolean)
      : []
    const markerFor = id => `<!-- dsh-agent-soul-constraint:${id} -->`
    const ruleWritten = item => item.status === 'archived' && (
      item.archiveReason === 'approved'
      || agentDocuments.some(doc => typeof doc.content === 'string' && doc.content.includes(markerFor(item.id)))
    )

    const section = (key, title, body, badge = null) => h('section', { key, className: 'card', 'aria-labelledby': `as-mind-${key}` }, [
      h('div', { key: 'head', className: 'card-top' }, [h('h3', { key: 'title', id: `as-mind-${key}` }, title), badge]),
      body,
    ])
    const badge = (text, tone = '', key = 'badge') => h('span', { key, className: `badge${tone ? ` ${tone}` : ''}` }, text)
    const empty = text => h('div', { key: 'empty', className: 'empty' }, [h('strong', { key: 'title' }, text)])
    const knowledgeStatus = status => status === 'candidate' ? 'candidate' : status === 'archived' ? 'archived' : 'confirmed'

    const decide = (id, action, title, run, confirmKey = action === 'archive' ? 'confirmArchive' : 'confirmRemove') => h('button', {
      key: id, type: 'button', className: `as-button ${action === 'remove' ? 'as-button-danger' : 'as-button-secondary'}`,
      disabled: busy, 'aria-label': action, 'aria-haspopup': 'dialog',
      onClick: event => { event.stopPropagation?.(); setConfirm({ id, action, title, run, confirmKey }) },
    }, t(action))

    const renderGovernanceRule = item => {
      const written = ruleWritten(item)
      const statusKey = written ? 'writtenToAgents' : item.status === 'candidate' ? 'candidate' : 'archived'
      return h('article', { key: item.id, className: 'as-rule-row' }, [
        h('div', { key: 'body', className: 'as-rule-body' }, [
          h('div', { key: 'top', className: 'as-rule-top' }, [
            h('strong', { key: 'title', className: 'as-rule-title' }, item.title || item.text || item.id),
            badge(t(statusKey), item.status === 'candidate' ? 'pending' : 'ok', 'status'),
          ]),
          item.title ? h('p', { key: 'text', className: 'as-rule-text' }, item.text || '') : null,
          h('div', { key: 'meta', className: 'as-rule-meta' }, [
            h('span', { key: 'scope' }, `${t(item.scope === 'workspace' ? 'workspace' : 'global')}${item.scope === 'workspace' && item.workspaceId ? ` · ${item.workspaceId}` : ''}`),
            item.evidenceIds?.length ? h('span', { key: 'evidence' }, `证据 ${item.evidenceIds.length}`) : null,
            item.checkRef ? h('span', { key: 'check' }, `检查：${item.checkRef}`) : null,
          ]),
        ]),
        h('div', { key: 'actions', className: 'as-actions as-rule-actions' }, item.status === 'candidate' ? [
          h('button', { key: 'approve', type: 'button', className: 'as-button as-button-primary', disabled: busy, onClick: () => void mutate(`${API}/mind/governance-rules`, { action: 'approve', id: item.id }) }, t('approve')),
          decide(`governance-rule-${item.id}`, 'archive', item.title || item.text || item.id, () => mutate(`${API}/mind/governance-rules`, { action: 'archive', id: item.id }), 'confirmArchive'),
        ] : [
          decide(`governance-rule-${item.id}`, 'remove', item.title || item.text || item.id, () => mutate(`${API}/mind/governance-rules`, { action: 'delete', id: item.id }), written ? 'confirmRevokeDelete' : 'confirmRemove'),
        ]),
      ])
    }

    const selectedGovernanceWorkspace = governanceWorkspaceId || workspaces[0]?.id || ''
    const governanceRuleForm = h('form', { key: 'form', className: 'as-form as-governance-rule-form', onSubmit: event => {
      event.preventDefault()
      const payload = {
        action: 'propose',
        title: governanceRuleTitle,
        text: governanceRuleText,
        scope: governanceScope,
        ...(governanceScope === 'workspace' ? { workspaceId: selectedGovernanceWorkspace } : {}),
        ...(governanceRuleEvidenceText ? { evidence: governanceRuleEvidenceText } : {}),
        evidenceIds: selectedEvidenceIds,
        ...(governanceRuleCheckRef ? { checkRef: governanceRuleCheckRef } : {}),
      }
      void mutate(`${API}/mind/governance-rules`, payload).then(ok => {
        if (!ok) return
        setGovernanceRuleTitle('')
        setGovernanceRuleText('')
        setGovernanceRuleEvidenceText('')
        setGovernanceRuleCheckRef('')
        setGovernanceDrawerOpen(false)
      })
    } }, [
      h('p', { key: 'note', className: 'as-note' }, t('governanceRuleNote')),
      h('div', { key: 'fields', className: 'as-form-grid' }, [
        h('label', { key: 'title', className: 'as-field' }, [t('titleField'), h('input', { value: governanceRuleTitle, maxLength: 160, onChange: event => setGovernanceRuleTitle(event.target.value) })]),
        h('label', { key: 'scope', className: 'as-field' }, [t('chooseScope'), h('select', { value: governanceScope, onChange: event => setGovernanceScope(event.target.value) }, [h('option', { key: 'global', value: 'global' }, t('global')), h('option', { key: 'workspace', value: 'workspace' }, t('workspace'))])]),
        governanceScope === 'workspace' ? h('label', { key: 'workspace', className: 'as-field as-field-full' }, [t('chooseWorkspace'), h('select', { value: selectedGovernanceWorkspace, onChange: event => setGovernanceWorkspaceId(event.target.value) }, workspaces.map(group => h('option', { key: group.id, value: group.id }, group.title || group.id)))]) : null,
        h('label', { key: 'text', className: 'as-field as-field-full' }, [t('instruction'), h('textarea', { className: 'as-rule-content-textarea', value: governanceRuleText, maxLength: 600, onChange: event => setGovernanceRuleText(event.target.value) })]),
        h('label', { key: 'evidence', className: 'as-field' }, [t('evidence'), h('textarea', { value: governanceRuleEvidenceText, maxLength: 1000, onChange: event => setGovernanceRuleEvidenceText(event.target.value) })]),
        h('label', { key: 'checkRef', className: 'as-field' }, [t('checkRef'), h('input', { value: governanceRuleCheckRef, maxLength: 300, onChange: event => setGovernanceRuleCheckRef(event.target.value) })]),
      ]),
      h('div', { key: 'footer', className: 'as-form-actions' }, [
        h('button', { key: 'cancel', type: 'button', className: 'as-button as-button-secondary', onClick: () => setGovernanceDrawerOpen(false) }, t('cancel')),
        h('button', { key: 'submit', type: 'submit', className: 'as-button as-button-primary', disabled: busy || !governanceRuleText.trim() || (governanceScope === 'workspace' && !selectedGovernanceWorkspace) }, t('createGovernanceRule')),
      ]),
    ])

    const evidencePanel = h('div', { key: 'evidence-panel' }, [
      section('evidence', t('sessionEvidence'), h('div', { key: 'body', className: 'list' }, [
        h('div', { key: 'actions', className: 'as-evidence-toolbar' }, [
          h('div', { key: 'primary', className: 'as-actions' }, [
            h('button', { key: 'extract', type: 'button', className: 'as-button as-button-primary', disabled: busy || !selectedEvidenceIds.length, onClick: () => void extractEvidence(selectedEvidenceIds) }, t('extractSelected')),
          ]),
          h('span', { key: 'note', className: 'as-meta' }, '提炼只生成候选，不会自动启用。'),
        ]),
        shownEvidence.length ? h('div', { key: 'table-wrap', className: 'table-wrap' }, [
          h('table', { key: 'table', className: 'as-evidence-table' }, [
            h('thead', { key: 'head' }, h('tr', { key: 'row' }, [h('th', { key: 'select' }, '选择'), h('th', { key: 'summary' }, '摘要'), h('th', { key: 'source' }, '来源'), h('th', { key: 'scope' }, 'Scope'), h('th', { key: 'status' }, '提炼'), h('th', { key: 'details' }, '详情')])),
            h('tbody', { key: 'body' }, shownEvidence.flatMap((item, index) => {
              const detailId = `as-evidence-detail-${item.id || index}`
              const expanded = expandedEvidenceId === item.id
              const extracted = item.extracted === true
              const row = h('tr', { key: item.id || index }, [
                h('td', { key: 'select' }, h('input', {
                  key: 'select', type: 'checkbox', 'aria-label': `${t('selectEvidence')} ${item.id || ''}`,
                  checked: selectedEvidenceIds.includes(item.id),
                  onChange: event => setSelectedEvidenceIds(current => event.target.checked ? [...new Set([...current, item.id])] : current.filter(id => id !== item.id)),
                })),
                h('td', { key: 'summary', className: 'as-evidence-summary', title: displayText(item.summary || item.text || item.title || item.kind) }, [
                  h('span', { key: 'text' }, displayText(item.summary || item.text || item.title || item.kind).slice(0, 120) || '—'),
                  h('span', { key: 'id', className: 'as-meta as-evidence-id' }, item.id || '—'),
                ]),
                h('td', { key: 'source', className: 'as-evidence-source', title: displayText(item.source) }, displayText(item.source) || 'session'),
                h('td', { key: 'scope', className: 'as-evidence-scope' }, displayText(item.scope) || 'workspace'),
                h('td', { key: 'status' }, badge(t(extracted ? 'extracted' : 'pendingExtraction'), extracted ? 'ok' : 'pending')),
                h('td', { key: 'details' }, h('button', {
                  key: 'toggle', type: 'button', className: 'as-button as-button-secondary',
                  'aria-expanded': expanded, 'aria-controls': detailId,
                  onClick: () => setExpandedEvidenceId(expanded ? null : item.id),
                }, expanded ? '收起' : '详情')),
              ])
              if (!expanded) return [row]
              return [row, h('tr', { key: `${item.id || index}-detail`, className: 'as-evidence-expanded' }, [
                h('td', { key: 'detail', id: detailId, colSpan: 6 }, [
                  h('div', { key: 'inner', className: 'as-evidence-expanded-inner' }, [
                    h('div', { key: 'text', className: 'as-evidence-expanded-text' }, displayText(item.text) || '—'),
                    h('div', { key: 'meta', className: 'as-evidence-expanded-meta' }, [
                      h('strong', { key: 'id' }, `ID：${item.id || '—'}`),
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
        pages > 1 ? h('nav', { key: 'evidence-pages', className: 'as-actions', 'aria-label': t('sessionEvidence') }, [h('button', { key: 'previous', type: 'button', className: 'as-button as-button-secondary', disabled: evidencePage <= 0, onClick: () => setEvidencePage(value => Math.max(0, value - 1)) }, t('previous')), h('span', { key: 'page', className: 'as-meta' }, `${evidencePage + 1} / ${pages}`), h('button', { key: 'next', type: 'button', className: 'as-button as-button-secondary', disabled: evidencePage >= pages - 1, onClick: () => setEvidencePage(value => Math.min(pages - 1, value + 1)) }, t('next'))]) : null,
      ]), badge(`${allEvidence.length} 组`, 'ok', 'evidence-count')),
    ])

    const governanceHeaderActions = h('div', { key: 'head-actions', className: 'as-section-actions' }, [
      badge(`${rules.filter(item => item.status === 'candidate').length} ${t('candidate')}`, 'pending', 'candidate-count'),
      badge(`${rules.filter(item => item.status === 'archived').length} ${t('archived')}`, 'ok', 'archived-count'),
      h('button', { key: 'new-rule', type: 'button', className: 'as-button as-button-primary', onClick: () => setGovernanceDrawerOpen(true) }, t('newGovernanceRule')),
    ])
    const governanceRulesPanel = section('governance-rules', t('governanceRules'), h('div', { key: 'body', className: 'list' }, [
      rules.length ? h('div', { key: 'items', className: 'as-rule-list' }, rules.map(renderGovernanceRule)) : empty(t('noGovernanceRules')),
    ]), governanceHeaderActions)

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
    ]), badge(`${agentDocuments.filter(doc => doc.exists !== false).length}`, 'ok', 'agents-count'))

    const conceptsPanel = section('concepts', t('concepts'), h('div', { key: 'body', className: 'list' }, [
      h('p', { key: 'note', className: 'as-note' }, t('knowledgeLayerNote')),
      concepts.length ? h('div', { key: 'items', className: 'list' }, concepts.map(item => h('article', { key: `concept-${item.id}`, className: 'row' }, [
        h('div', { key: 'body' }, [h('strong', { key: 'title' }, item.title || item.label || item.name || item.id), h('span', { key: 'text' }, `${conceptTypeName(item)}${item.description || item.text ? ` · ${item.description || item.text}` : ''}`)]),
        h('span', { key: 'status', className: `badge${item.status === 'candidate' ? ' pending' : ' ok'}` }, t(knowledgeStatus(item.status))),
        item.status === 'candidate' ? h('div', { key: 'actions', className: 'as-actions' }, [
          h('button', { key: 'approve', type: 'button', className: 'as-button', 'aria-label': 'confirm', onClick: () => mutate(`${API}/mind/concepts/${encodeURIComponent(item.id)}/status`, { status: 'active' }) }, t('confirm')),
          decide(`concept-${item.id}`, 'archive', item.title || item.label || item.name || item.id, () => mutate(`${API}/mind/concepts/${encodeURIComponent(item.id)}/status`, { status: 'archived' })),
        ]) : null,
      ]))) : empty(t('noConcepts')),
    ]), h('div', { key: 'badges', className: 'as-actions' }, [badge(`${concepts.filter(item => item.status === 'candidate').length} ${t('candidate')}`, 'pending', 'concept-candidate-count'), badge(`${concepts.filter(item => item.status !== 'candidate').length} ${t('confirmed')}`, 'ok', 'concept-active-count')]))

    const relationsPanel = section('relations', t('relations'), h('div', { key: 'body', className: 'list' }, [
      h('p', { key: 'description', className: 'as-note' }, t('relationExplanation')),
      h('p', { key: 'layer-note', className: 'as-note' }, t('knowledgeLayerNote')),
      relations.length ? h('div', { key: 'table-wrap', className: 'table-wrap' }, [h('table', { key: 'table' }, [
        h('thead', { key: 'head' }, h('tr', { key: 'row' }, [h('th', { key: 'relation' }, '关系'), h('th', { key: 'source' }, 'Source'), h('th', { key: 'target' }, 'Target'), h('th', { key: 'evidence' }, '来源证据'), h('th', { key: 'status' }, '状态'), h('th', { key: 'actions' }, '操作')])),
        h('tbody', { key: 'body' }, relations.map(item => h('tr', { key: `relation-${item.id}` }, [
          h('td', { key: 'relation' }, [h('strong', { key: 'type' }, relationTypeName(item.kind) || item.type || 'related'), h('span', { key: 'id', className: 'as-meta' }, item.id)]),
          h('td', { key: 'source' }, item.from || item.sourceConceptId || '—'),
          h('td', { key: 'target' }, item.to || item.targetConceptId || '—'),
          h('td', { key: 'evidence' }, displayText(item.evidence) || '—'),
          h('td', { key: 'status' }, badge(t(knowledgeStatus(item.status)), item.status === 'candidate' ? 'pending' : 'ok', 'relation-status')),
          item.status === 'candidate' ? h('td', { key: 'actions' }, h('div', { className: 'as-actions' }, [h('button', { type: 'button', className: 'as-button', 'aria-label': 'confirm', onClick: () => mutate(`${API}/mind/relations/${encodeURIComponent(item.id)}/status`, { status: 'active' }) }, t('confirm')), decide(`relation-${item.id}`, 'archive', item.title || item.id, () => mutate(`${API}/mind/relations/${encodeURIComponent(item.id)}/status`, { status: 'archived' }))])) : null,
        ]))),
      ])]) : empty(t('noRelations')),
    ]), h('div', { key: 'badges', className: 'as-actions' }, [badge(`${relations.filter(item => item.status === 'candidate').length} ${t('candidate')}`, 'pending', 'relation-candidate-count'), badge(`${relations.filter(item => item.status !== 'candidate').length} ${t('confirmed')}`, 'ok', 'relation-active-count')]))

    const ontologyFormValue = (form, name) => String(form?.elements?.[name]?.value ?? '').trim()
    const ontologyFormList = (form, name) => ontologyFormValue(form, name).split(',').map(value => value.trim()).filter(Boolean)
    const ontologyTypeActions = (kind, type) => type.status !== 'candidate' ? null : h('div', { key: 'actions', className: 'as-actions' }, [
      h('button', { key: 'confirm', type: 'button', className: 'as-button', 'aria-label': `confirm-${kind}-type-${type.id}`, disabled: busy, onClick: () => void mutate(`${API}/mind/ontology`, { action: kind === 'concept' ? 'confirmConceptType' : 'confirmRelationType', id: type.id }) }, t('confirm')),
      decide(`${kind}-type-${type.id}`, 'archive', type.label || type.id, () => mutate(`${API}/mind/ontology`, { action: kind === 'concept' ? 'archiveConceptType' : 'archiveRelationType', id: type.id })),
    ])
    const ontologyPanel = h('div', { key: 'ontology-panel', className: 'list' }, [
      h('p', { key: 'note', className: 'as-note' }, t('ontologyNote')),
      h('p', { key: 'candidate-note', className: 'as-note' }, t('ontologyCandidateNote')),
      section('concept-types', t('conceptTypes'), h('div', { key: 'body', className: 'list' }, [
        conceptTypes.length ? h('div', { key: 'items', className: 'list' }, sortedConceptTypes.map(type => h('div', { key: type.id, className: 'row' }, [
          h('div', { key: 'body' }, [h('strong', { key: 'title' }, type.label || type.id), h('span', { key: 'id', className: 'as-meta' }, type.id), type.description ? h('span', { key: 'description' }, type.description) : null]),
          badge(t(knowledgeStatus(type.status)), type.status === 'candidate' ? 'pending' : type.status === 'archived' ? '' : 'ok', `concept-type-${type.id}`),
          ontologyTypeActions('concept', type),
        ]))) : empty('当前没有概念类型。'),
        h('form', { key: 'form', className: 'as-form as-ontology-form', onSubmit: event => {
          event.preventDefault()
          const form = event.currentTarget || event.target
          const id = ontologyFormValue(form, 'id')
          const label = ontologyFormValue(form, 'label')
          if (!id || !label) return
          void mutate(`${API}/mind/ontology`, { action: 'addConceptType', id, label, description: ontologyFormValue(form, 'description') }).then(ok => { if (ok) form.reset?.() })
        } }, [
          h('div', { key: 'fields', className: 'as-form-grid' }, [
            h('label', { key: 'id', className: 'as-field' }, [t('typeId'), h('input', { name: 'id', placeholder: 'action', maxLength: 64 })]),
            h('label', { key: 'label', className: 'as-field' }, [t('typeLabel'), h('input', { name: 'label', maxLength: 120 })]),
            h('label', { key: 'description', className: 'as-field as-field-full' }, [t('typeDescription'), h('input', { name: 'description', maxLength: 300 })]),
          ]),
          h('div', { key: 'actions', className: 'as-form-actions' }, [h('button', { key: 'add', type: 'submit', className: 'as-button as-button-primary', disabled: busy }, t('addConceptType'))]),
        ]),
      ]), typeCount(conceptTypes, 'concept-type')),
      section('relation-types', t('relationTypes'), h('div', { key: 'body', className: 'list' }, [
        relationTypes.length ? h('div', { key: 'items', className: 'list' }, sortedRelationTypes.map(type => h('div', { key: type.id, className: 'row' }, [
          h('div', { key: 'body' }, [h('strong', { key: 'title' }, type.label || type.id), h('span', { key: 'id', className: 'as-meta' }, `${type.id} · ${type.fromTypes?.length ? type.fromTypes.join(', ') : '任意'} → ${type.toTypes?.length ? type.toTypes.join(', ') : '任意'}`), type.description ? h('span', { key: 'description' }, type.description) : null]),
          badge(t(knowledgeStatus(type.status)), type.status === 'candidate' ? 'pending' : type.status === 'archived' ? '' : 'ok', `relation-type-${type.id}`),
          ontologyTypeActions('relation', type),
        ]))) : empty('当前没有关系类型。'),
        h('form', { key: 'form', className: 'as-form as-ontology-form', onSubmit: event => {
          event.preventDefault()
          const form = event.currentTarget || event.target
          const id = ontologyFormValue(form, 'id')
          const label = ontologyFormValue(form, 'label')
          if (!id || !label) return
          void mutate(`${API}/mind/ontology`, {
            action: 'addRelationType', id, label,
            description: ontologyFormValue(form, 'description'),
            fromTypes: ontologyFormList(form, 'fromTypes'),
            toTypes: ontologyFormList(form, 'toTypes'),
          }).then(ok => { if (ok) form.reset?.() })
        } }, [
          h('div', { key: 'fields', className: 'as-form-grid' }, [
            h('label', { key: 'id', className: 'as-field' }, [t('typeId'), h('input', { name: 'id', placeholder: 'requires', maxLength: 64 })]),
            h('label', { key: 'label', className: 'as-field' }, [t('typeLabel'), h('input', { name: 'label', maxLength: 120 })]),
            h('label', { key: 'fromTypes', className: 'as-field' }, [t('relationFromTypes'), h('input', { name: 'fromTypes', placeholder: 'action, term', maxLength: 300 })]),
            h('label', { key: 'toTypes', className: 'as-field' }, [t('relationToTypes'), h('input', { name: 'toTypes', placeholder: 'state, entity', maxLength: 300 })]),
            h('label', { key: 'description', className: 'as-field as-field-full' }, [t('typeDescription'), h('input', { name: 'description', maxLength: 300 })]),
          ]),
          h('div', { key: 'actions', className: 'as-form-actions' }, [h('button', { key: 'add', type: 'submit', className: 'as-button as-button-primary', disabled: busy }, t('addRelationType'))]),
        ]),
      ]), typeCount(relationTypes, 'relation-type')),
    ])

    const governanceDrawer = h('div', { key: 'governance-drawer', className: `as-drawer-layer${governanceDrawerOpen ? ' open' : ''}`, 'aria-hidden': governanceDrawerOpen ? undefined : true }, [
      h('div', { key: 'scrim', className: 'as-drawer-scrim', onClick: () => setGovernanceDrawerOpen(false) }),
      h('aside', { key: 'panel', ref: governanceDrawerRef, className: 'as-side-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'as-side-drawer-title', tabIndex: -1, inert: governanceDrawerOpen ? undefined : '' }, [
        h('div', { key: 'head', className: 'as-drawer-head' }, [
          h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, t('governanceRules')), h('h3', { key: 'heading', id: 'as-side-drawer-title' }, t('newGovernanceRule'))]),
          h('button', { key: 'close', type: 'button', className: 'as-drawer-close', 'aria-label': t('close'), onClick: () => setGovernanceDrawerOpen(false) }, '✕'),
        ]),
        h('div', { key: 'body', className: 'as-drawer-body' }, [governanceRuleForm]),
      ]),
    ])

    const confirmation = h('div', { key: 'confirm-layer', className: `as-confirm-layer${confirm?.id ? ' show' : ''}`, 'aria-hidden': confirm?.id ? undefined : true }, [
      h('div', { key: 'scrim', className: 'as-confirm-scrim', onClick: () => setConfirm(null) }),
      h('div', { key: 'dialog', className: `as-confirm-modal${confirm?.id ? ' show' : ''}`, role: 'dialog', 'aria-modal': confirm?.id ? 'true' : undefined, 'aria-labelledby': 'as-confirm-title', 'aria-hidden': confirm?.id ? undefined : true }, [
        h('h3', { key: 'title', id: 'as-confirm-title' }, confirm ? t(confirm.confirmKey || 'confirmRemove') : t('confirmRemove')),
        confirm?.title ? h('p', { key: 'target' }, confirm.title) : null,
        h('div', { key: 'actions', className: 'as-actions' }, [
          h('button', { key: 'cancel', type: 'button', className: 'as-button as-button-secondary', 'aria-label': 'cancel', onClick: () => setConfirm(null) }, t('cancel')),
          h('button', { key: 'confirm', type: 'button', className: `as-button ${confirm?.action === 'remove' ? 'as-button-danger' : 'as-button-primary'}`, 'aria-label': confirm?.action || 'remove', disabled: busy, onClick: () => { const run = confirm?.run; setConfirm(null); if (typeof run === 'function') run() } }, t(confirm?.action || 'remove')),
        ]),
      ]),
    ])

    const tab = typeof contentTab === 'string' && contentTab.startsWith('mind:') ? contentTab.slice(5) : 'summary'
    const tabLabels = [['summary', t('overview')], ['evidence', t('sessionEvidence')], ['governanceRules', t('governanceRules')], ['agents', t('agentsFiles')], ['knowledge', t('knowledge')], ['ontology', t('ontology')]]
    const candidateRuleCount = rules.filter(item => item.status === 'candidate').length
    const evidenceCount = allEvidence.length
    const conceptCandidates = concepts.filter(item => item.status === 'candidate').length
    const conceptConfirmed = concepts.filter(item => item.status !== 'candidate').length
    const relationCandidates = relations.filter(item => item.status === 'candidate').length
    const relationConfirmed = relations.filter(item => item.status !== 'candidate').length
    const agentFiles = agentDocuments.filter(doc => doc.exists !== false).length
    const flowCard = (step, title, detail, tone, status) => h('div', { key: step, className: 'card' }, [h('div', { key: 'step', className: 'step' }, step), h('h3', { key: 'title' }, title), h('p', { key: 'detail' }, detail), badge(status, tone, 'status')])
    const graphNodes = concepts.slice(0, 5)
    const summaryPanel = h('div', { key: 'summary-panel', className: 'list' }, [
      h('div', { key: 'flow', className: 'flow' }, [
        flowCard('01 · SOURCE', t('sessionEvidence'), `${evidenceCount} 组 typed evidence`, 'ok', '可查看'),
        flowCard('02 · CANDIDATE', t('governanceRules'), `${candidateRuleCount} 个等待审核`, 'pending', 'candidate'),
        flowCard('03 · GOVERNANCE', 'AGENTS.md', `${agentFiles} 个治理文件`, 'ok', 'CAS 保护'),
        flowCard('04 · CONCEPT', t('concepts'), `${conceptCandidates} 候选 · ${conceptConfirmed} 已确认`, conceptCandidates ? 'pending' : 'ok', conceptCandidates ? '有待审' : t('confirmed')),
        flowCard('05 · RELATION', t('relations'), `${relationCandidates} 候选 · ${relationConfirmed} 已确认`, relationCandidates ? 'pending' : 'ok', relationCandidates ? '有待审' : t('confirmed')),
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

    const knowledgePanel = h('div', { key: 'knowledge-panel', className: 'list' }, [conceptsPanel, relationsPanel])
    const panels = { summary: summaryPanel, evidence: evidencePanel, governanceRules: governanceRulesPanel, agents: agentsPanel, knowledge: knowledgePanel, ontology: ontologyPanel }
    return h('section', { className: 'as-content' }, [
      h('div', { key: 'heading', className: 'heading' }, [
        h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'Mind Workspace'), h('h2', { key: 'h2', id: 'as-page-heading' }, t('mind')), h('p', { key: 'p' }, '证据、候选、治理文件和概念关系统一浏览。')]),
        h('span', { key: 'badge', className: 'badge' }, t('extractionMode')),
      ]),
      h('div', { key: 'tabs', className: 'subnav', role: 'tablist', 'aria-label': t('mind') }, tabLabels.map(([id, label]) => h('button', { key: id, type: 'button', role: 'tab', className: tab === id ? 'active' : '', 'data-mind-tab': id, 'aria-selected': tab === id, onClick: () => setContentTab(`mind:${id}`) }, label))),
      ...Object.entries(panels).map(([id, panel]) => h('div', { key: id, className: `mind-panel${tab === id ? ' active' : ''}`, 'data-mind-view': id, 'aria-hidden': tab === id ? undefined : true }, panel)),
      governanceDrawer,
      confirmation,
    ])
  },
})
