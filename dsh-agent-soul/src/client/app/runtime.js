window.__ModuleLoader__.load({
  id: 'dsh-agent-soul',
  factory(require) {
    const React = require('react')
    const { createLive2DRenderer } = AgentSoulLive2DRenderer
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React
    const NS = 'agentSoul'
    const API = '/agent-soul'
    const MODULE_ALIASES = { capability: 'skills', mind: 'rules', memory: null, body: 'live2d' }
    const moduleValue = (modules, id) => modules?.[id] ?? (MODULE_ALIASES[id] ? modules?.[MODULE_ALIASES[id]] : undefined)
    const modulePath = id => `${API}/modules/${MODULE_ALIASES[id] || id}`
    const MODULE_META = [
      ['identity', 'identityRole'], ['state', 'stateRole'], ['capability', 'capabilityRole'],
      ['mind', 'mindRole'], ['memory', 'memoryRole'], ['body', 'bodyRole'],
    ]
    const LIVE2D_MODEL = 'https://raw.githubusercontent.com/Live2D/CubismWebSamples/b1de66b0b1f1cb881d95fb6158622aeb6a2827bd/Samples/Resources/Hiyori/Hiyori.model3.json'
    const LIVE2D_STAGE_TIMEOUT = 15000
    const LIVE2D_NOTICE = 'This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.'
  const PAGES = ['overview', 'identity', 'state', 'mind', 'star', 'memory', 'body', 'settings']
    const live2dSubscribers = new Set()
    let live2dEnabled = null
    let live2dRevision = 0
    const publishLive2DEnabled = enabled => {
      if (typeof enabled !== 'boolean') return
      live2dEnabled = enabled
      live2dRevision += 1
      for (const subscriber of live2dSubscribers) subscriber(enabled)
    }

    const ZH = {
       panel: 'Agent Soul', title: 'Agent Soul', subtitle: 'Soul 状态与待处理事项', overview: '总览', identity: '灵性体', state: '以太体', mind: '心智体', star: '星光体', memory: '记忆体', body: '肉身体', settings: '设置', rules: '治理链', constraints: '约束', skills: '技能', pageNavigation: '模块导航', overviewSummary: '待审摘要',
      refresh: '刷新状态', loading: '正在读取模块状态…', retry: '重试', loadError: '无法读取 Agent Soul 状态', actionError: '操作失败：',
       modules: '六模块架构', identityModule: '灵性体 / 身份', emotion: '以太体', rulesModule: '心智体 / 规则', constraintsModule: '心智体 / 约束', skillsModule: '星光体 / 技能', memoryModule: '记忆体 / 未实现', live2dModule: '肉身体 / Live2D',
       identityRole: '身份、人设与表达', stateRole: '精力、心情与运行状态', capabilityRole: '原生 Skill；MCP 尚未接入', mindRole: '规则、约束与治理', memoryRole: '会话记忆（尚未实现）', bodyRole: 'Live2D 载体与呈现',
      runtimeGroup: '运行核心', runtimeGroupHint: '决定 Agent 当前如何表达和保持状态。', governanceGroup: '治理与记忆', governanceGroupHint: '候选规则与约束需要人工确认；记忆体暂未启用。', deliveryGroup: '能力与载体', deliveryGroupHint: '连接原生能力入口和可视化载体。',
      moduleSettings: '模块启停', soulState: '当前状态', reviewQueue: '待你确认', ruleSummary: '规则概况', constraintSummary: '约束概况', noPending: '当前没有待确认事项。', workspacePending: '工作区待审核约束', openRules: '查看全部规则', openConstraints: '查看全部约束', review: '审核',
      enabled: '运行中', disabled: '已停用', unavailable: '不可用', energy: '精力', mood: '心情', tone: '当前语气', persistent: '持久存储', yes: '是', no: '否',
      candidate: '待审核', active: '已启用', paused: '已暂停', archived: '已归档', migrateConstraint: '写入 AGENTS.md', count: '条', global: '全局', workspace: '工作区', currentWorkspace: '当前工作区',
         governanceChain: '治理链', sessionEvidence: '会话证据', evidenceOccurrences: '次来源', deleteEvidence: '删除整组', confirmEvidenceDelete: '确定删除这组证据？', evidenceSources: '来源记录', agentsFiles: 'AGENTS.md 治理文件', concepts: '从约束提炼的概念 / 规则', relations: '概念之间的关系', noSessionEvidence: '没有可展示的会话证据。', noAgentsFiles: '没有读取到 AGENTS.md。', noConcepts: '没有概念记录。', noGovernanceConstraints: '当前没有约束记录；新的约束仍以 AGENTS.md 为治理真源。', relationExplanation: '关系描述两个概念之间的联系。例如：“文件写入” —受限于→ “工作区路径”。这是用途示例，不是实际记录。', noRelations: '当前没有概念关系记录。', documentGlobal: '全局 AGENTS.md', documentWorkspace: '工作区 AGENTS.md', saveDocument: '保存 AGENTS.md', page: '页', previous: '上一页', next: '下一页', constraintCandidates: '约束候选与历史', constraintPending: '待生效', constraintStageNote: '候选不会自动生效；审核通过后写入对应 AGENTS.md 才会生效。',
         identityUnavailable: '当前状态 API 未提供身份档案字段。', memoryUnavailable: '记忆体尚未实现；此页仅保留结构，不展示虚构记录。', mcpPlaceholder: 'MCP 能力尚未接入此模块。', bodyOverlay: '呈现方式', bodyOverlayValue: '独立 shell.overlay 浮层', bodyModel: '示例模型', bodyModelValue: 'Hiyori · 外部加载，需要网络', bodyConfigNote: '当前可查看呈现方式与模型来源并启停肉身模块；浮层位置、缩放等配置尚未开放。',
       createRule: '提交规则候选', ruleTitle: '标题', instruction: '规则内容', keywords: '任务关键词（逗号分隔）', paths: '路径范围（逗号分隔）', evidence: '依据',
       submit: '提交候选', approve: '启用', pause: '暂停', archive: '归档', remove: '删除', confirmArchive: '确认归档此项？', confirmRemove: '确认永久删除此项？', markEncoded: '标记已固化', checkRef: '固化检查引用', noRules: '没有规则记录。',
       encoded: '已固化', severity: '严重度', mode: '模式', globalConstraints: '全局约束', workspaceConstraints: '工作区约束', noConstraints: '没有约束记录。',
      proposeConstraint: '提交约束候选', constraintText: '约束内容', scope: '范围', chooseWorkspace: '选择工作区', noWorkspaces: '没有可用工作区。',
      noSkills: '此范围没有可展示的 Skill。', globalSkills: '全局 Skill', chooseScope: '查看范围', readOnlySkills: 'Skill 摘要只读；项目文件可在下方管理。',
      projectSkills: '项目 Skills', noProjectSkills: '此工作区没有项目 Skill。', newSkill: '新建 Skill', editSkill: '编辑', skillName: '文件名', skillContent: 'Skill 内容', saveSkill: '保存', deleteSkill: '删除', confirmSkillDelete: '删除此项目 Skill？',
       source: '来源', unknown: '未知', status: '状态', cancel: '取消', success: '操作已完成。', ruleEvidence: '规则证据', session: '会话', documentPath: '文件路径', truncated: '内容已截断',
      live2dTitle: 'Hiyori Momose', live2dDescription: 'Live2D 角色 Hiyori Momose', live2dMove: '移动', live2dMoveHint: '使用方向键移动角色', live2dHide: '隐藏', live2dShow: '显示 Hiyori', live2dLoading: '正在载入角色…', live2dError: '角色载入失败。', live2dRetry: '重试', live2dCreditNotice: '本内容使用的示例素材归 Live2D Inc. 所有并受其版权保护。示例素材依照 Live2D Inc. 制定的条款和条件使用。本内容本身由作者自行决定创作。', live2dTerms: '模型使用条款',
    }
    const EN = {
       panel: 'Agent Soul', title: 'Agent Soul', subtitle: 'Soul status and items needing review', overview: 'Overview', identity: 'Soul', state: 'Ether', mind: 'Mind', star: 'Astral', memory: 'Memory', body: 'Body', settings: 'Settings', rules: 'Governance chain', constraints: 'Constraints', skills: 'Skills', pageNavigation: 'Module navigation', overviewSummary: 'Review summary',
      refresh: 'Refresh status', loading: 'Loading module status…', retry: 'Retry', loadError: 'Could not load Agent Soul status', actionError: 'Action failed: ',
       modules: 'Six-module architecture', identityModule: 'Soul / identity', emotion: 'Ether / state', rulesModule: 'Mind / rules', constraintsModule: 'Mind / constraints', skillsModule: 'Astral / Skills', memoryModule: 'Memory / not implemented', live2dModule: 'Body / Live2D',
       identityRole: 'Identity, persona and expression', stateRole: 'Energy, mood and runtime state', capabilityRole: 'Native Skills; MCP not connected', mindRole: 'Rules, constraints and governance', memoryRole: 'Session memory (not implemented)', bodyRole: 'Live2D carrier and presentation',
      runtimeGroup: 'Runtime core', runtimeGroupHint: 'Controls how the Agent expresses itself and maintains state.', governanceGroup: 'Governance and memory', governanceGroupHint: 'Rules and constraints remain subject to human review; memory is not implemented.', deliveryGroup: 'Capability and body', deliveryGroupHint: 'Connects native capability entry points and the visual carrier.',
      moduleSettings: 'Module switches', soulState: 'Current state', reviewQueue: 'Needs your review', ruleSummary: 'Rules summary', constraintSummary: 'Constraints summary', noPending: 'Nothing needs your review.', workspacePending: 'Workspace constraints pending review', openRules: 'View all rules', openConstraints: 'View all constraints', review: 'Review',
      enabled: 'Running', disabled: 'Disabled', unavailable: 'Unavailable', energy: 'Energy', mood: 'Mood', tone: 'Current tone', persistent: 'Persistent storage', yes: 'Yes', no: 'No',
      candidate: 'Candidates', active: 'Active', paused: 'Paused', archived: 'Archived', migrateConstraint: 'Write to AGENTS.md', count: 'items', global: 'Global', workspace: 'Workspace', currentWorkspace: 'Current workspace',
          governanceChain: 'Governance chain', sessionEvidence: 'Session evidence', evidenceOccurrences: 'source occurrences', deleteEvidence: 'Delete group', confirmEvidenceDelete: 'Delete this evidence group?', evidenceSources: 'Source records', agentsFiles: 'AGENTS.md governance files', concepts: 'Concepts / rules derived from constraints', relations: 'Relations between concepts', noSessionEvidence: 'No session evidence to show.', noAgentsFiles: 'No AGENTS.md files were read.', noConcepts: 'No concept records.', noGovernanceConstraints: 'No constraint records. AGENTS.md remains the source of truth for governance constraints.', relationExplanation: 'A relation describes how two concepts connect. Example: “File write” —limited by→ “Workspace path.” This illustrates the purpose; it is not a stored record.', noRelations: 'No concept relations recorded.', documentGlobal: 'Global AGENTS.md', documentWorkspace: 'Workspace AGENTS.md', saveDocument: 'Save AGENTS.md', page: 'Page', previous: 'Previous', next: 'Next', constraintCandidates: 'Constraint candidates and history', constraintPending: 'Pending; not effective', constraintStageNote: 'Candidates do not take effect automatically. They become effective only after review writes them to the corresponding AGENTS.md.',
         identityUnavailable: 'No identity profile fields are exposed by the current status API.', memoryUnavailable: 'Memory is not implemented yet; this page is reserved and does not show fabricated records.', mcpPlaceholder: 'MCP capability is not connected in this module yet.', bodyOverlay: 'Presentation', bodyOverlayValue: 'Independent shell.overlay', bodyModel: 'Sample model', bodyModelValue: 'Hiyori · externally loaded; network required', bodyConfigNote: 'This page reports presentation and model source and can enable the Body module. Overlay position and scale controls are not exposed yet.',
       createRule: 'Propose a rule', ruleTitle: 'Title', instruction: 'Rule content', keywords: 'Task keywords (comma separated)', paths: 'Path scope (comma separated)', evidence: 'Evidence',
       submit: 'Submit candidate', approve: 'Enable', pause: 'Pause', archive: 'Archive', remove: 'Delete', confirmArchive: 'Archive this item?', confirmRemove: 'Permanently delete this item?', markEncoded: 'Mark encoded', checkRef: 'Enforcing check reference', noRules: 'No rule records.',
       encoded: 'Encoded', severity: 'Severity', mode: 'Mode', globalConstraints: 'Global constraints', workspaceConstraints: 'Workspace constraints', noConstraints: 'No constraint records.',
      proposeConstraint: 'Propose a constraint', constraintText: 'Constraint', scope: 'Scope', chooseWorkspace: 'Choose workspace', noWorkspaces: 'No available workspaces.',
      noSkills: 'No skills to show in this scope.', globalSkills: 'Global skills', chooseScope: 'View scope', readOnlySkills: 'Skill summaries are read-only; project files can be managed below.',
      projectSkills: 'Project Skills', noProjectSkills: 'No project Skills in this workspace.', newSkill: 'New Skill', editSkill: 'Edit', skillName: 'File name', skillContent: 'Skill content', saveSkill: 'Save', deleteSkill: 'Delete', confirmSkillDelete: 'Delete this project Skill?',
       source: 'Source', unknown: 'Unknown', status: 'Status', cancel: 'Cancel', success: 'Action completed.', ruleEvidence: 'Rule evidence', session: 'Session', documentPath: 'File path', truncated: 'Content truncated',
      live2dTitle: 'Hiyori Momose', live2dDescription: 'Live2D character Hiyori Momose', live2dMove: 'Move', live2dMoveHint: 'Use the arrow keys to move the character', live2dHide: 'Hide', live2dShow: 'Show Hiyori', live2dLoading: 'Loading character…', live2dError: 'Could not load the character.', live2dRetry: 'Retry', live2dCreditNotice: LIVE2D_NOTICE, live2dTerms: 'Model terms',
    }

    function Icon({ name }) {
      const paths = name === 'refresh'
        ? [h('path', { key: 'a', d: 'M20 7v5h-5M4 17v-5h5' }), h('path', { key: 'b', d: 'M5.6 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.4-3' })]
        : name === 'archive'
          ? [h('path', { key: 'a', d: 'M4 7h16v13H4zM3 4h18v3H3zM9 11h6' })]
          : name === 'check'
          ? [h('path', { key: 'a', d: 'm5 12 4 4L19 6' })]
          : name === 'trash'
            ? [h('path', { key: 'a', d: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3' })]
            : [h('path', { key: 'a', d: 'M12 5v14M5 12h14' })]
      return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, paths)
    }

    function Panel({ t }) {
      const [tab, setTab] = useState('overview')
      const [data, setData] = useState(null)
      const [rules, setRules] = useState(null)
      const [constraints, setConstraints] = useState(null)
      const [workspaceConstraints, setWorkspaceConstraints] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState(false)
      const [skillScope, setSkillScope] = useState('global')
      const [constraintScope, setConstraintScope] = useState('global')
      const [workspaceId, setWorkspaceId] = useState('')
      const [constraintText, setConstraintText] = useState('')
      const [constraintEvidence, setConstraintEvidence] = useState('')
      const [evidencePage, setEvidencePage] = useState(0)
      const [evidenceDeleteOpen, setEvidenceDeleteOpen] = useState('')
      const [contentTab, setContentTab] = useState('overview')
      const [contentVisible, setContentVisible] = useState(true)
      const [managedWorkspaceId, setManagedWorkspaceId] = useState('')
      const [managedSkills, setManagedSkills] = useState([])
      const [managedSkill, setManagedSkill] = useState(null)
      const [managedSkillName, setManagedSkillName] = useState('')
      const [managedSkillDraft, setManagedSkillDraft] = useState('')
      const [managedSkillsLoading, setManagedSkillsLoading] = useState(false)
      const [openSettingsGroups, setOpenSettingsGroups] = useState({ runtime: true, governance: true, delivery: true })
      const [pendingConfirm, setPendingConfirm] = useState(null)
      const controllers = useRef(new Set())
      const encodingRefs = useRef({})
      const tabsRef = useRef(null)
      const contentTimer = useRef(null)
      const evidenceAnchors = useRef(new Map())
      const evidenceWraps = useRef(new Map())
      const evidencePop = useRef(null)
      const evidenceArrow = useRef(null)
      const confirmWraps = useRef(new Map())
      const confirmAnchors = useRef(new Map())
      const confirmPop = useRef(null)
      const confirmArrow = useRef(null)
      const confirmRestore = useRef(null)

      const request = useCallback(async (path, options = {}) => {
        const response = await fetch(path, {
          credentials: 'same-origin',
          ...options,
          headers: { accept: 'application/json', ...(options.headers || {}) },
        })
        const body = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(body.message || body.error || String(response.status))
        return body
      }, [])

      const load = useCallback(async signal => {
        const live2dRevisionAtStart = live2dRevision
        setError('')
        try {
          const [status, ruleState, constraintState] = await Promise.all([
            request(`${API}/status`, { signal }),
            request(`${API}/rules/state`, { signal }),
            request(`${API}/constraints`, { signal }),
          ])
          const canPublishLive2D = live2dRevisionAtStart === live2dRevision
           if (canPublishLive2D) publishLive2DEnabled(status?.modules?.body)
          const currentStatus = canPublishLive2D || typeof live2dEnabled !== 'boolean'
            ? status
             : { ...status, modules: { ...status?.modules, body: live2dEnabled } }
          setData(currentStatus)
          setRules(ruleState)
          setConstraints(constraintState)
        } catch (cause) {
          if (cause?.name !== 'AbortError') setError(`${t('loadError')}: ${cause.message}`)
        }
      }, [request, t])

      useEffect(() => {
        const controller = new AbortController()
        controllers.current.add(controller)
        void load(controller.signal).finally(() => controllers.current.delete(controller))
        return () => {
          for (const active of controllers.current) active.abort()
          controllers.current.clear()
        }
      }, [load])

      useEffect(() => {
        const registered = data?.constraints?.workspaces || []
        if (constraintScope !== 'workspace' || !registered.some(item => item.id === workspaceId)) {
          setWorkspaceConstraints(null)
          return
        }
        const controller = new AbortController()
        controllers.current.add(controller)
        request(`${API}/constraints?workspaceId=${encodeURIComponent(workspaceId)}`, { signal: controller.signal })
          .then(result => setWorkspaceConstraints(result.workspace || null))
          .catch(cause => { if (cause?.name !== 'AbortError') setError(`${t('loadError')}: ${cause.message}`) })
          .finally(() => controllers.current.delete(controller))
        return () => {
          controller.abort()
          controllers.current.delete(controller)
        }
      }, [constraintScope, data, request, t, workspaceId])

      useEffect(() => () => {
        if (contentTimer.current) clearTimeout(contentTimer.current)
      }, [])

      const refresh = () => {
        const controller = new AbortController()
        controllers.current.add(controller)
        void load(controller.signal).finally(() => controllers.current.delete(controller))
      }
      const reload = async () => {
        const controller = new AbortController()
        controllers.current.add(controller)
        try { await load(controller.signal) } finally { controllers.current.delete(controller) }
      }
      const selectTab = next => {
        if (next === tab) return
        setTab(next)
        setContentVisible(false)
        if (contentTimer.current) clearTimeout(contentTimer.current)
        contentTimer.current = setTimeout(() => {
          setContentTab(next)
          setContentVisible(true)
          contentTimer.current = null
        }, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 120)
      }
      const handleTabKey = (event, currentIndex) => {
        let nextIndex = currentIndex
        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % PAGES.length
        else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + PAGES.length) % PAGES.length
        else if (event.key === 'Home') nextIndex = 0
        else if (event.key === 'End') nextIndex = PAGES.length - 1
        else return
        event.preventDefault()
        const next = PAGES[nextIndex]
        tabsRef.current?.querySelector(`[data-page-key="${next}"]`)?.focus()
        selectTab(next)
      }
      const renderConstraintCandidates = () => h('section', { key: 'constraint-candidates', className: 'as-section' }, [
        h('h3', { key: 'heading' }, t('constraintCandidates')),
        h('p', { key: 'note', className: 'as-note' }, t('constraintStageNote')),
        h('form', { key: 'form', className: 'as-form', onSubmit: event => { event.preventDefault(); void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: 'propose', text: limited(constraintText, 600), evidence: limited(constraintEvidence, 1000) }).then(succeeded => { if (succeeded) { setConstraintText(''); setConstraintEvidence('') } }) } }, [
          h('label', { key: 'text', className: 'as-field' }, [t('constraintText'), h('textarea', { value: constraintText, maxLength: 600, required: true, onChange: event => setConstraintText(event.target.value) })]),
          h('label', { key: 'evidence', className: 'as-field' }, [t('evidence'), h('textarea', { value: constraintEvidence, maxLength: 1000, required: true, onChange: event => setConstraintEvidence(event.target.value) })]),
          h('div', { key: 'submit', className: 'as-wide' }, h('button', { className: 'as-button', disabled: busy || (constraintScope === 'workspace' && !workspaceId) }, [h(Icon, { name: 'plus' }), t('proposeConstraint')])),
        ]),
        h('div', { key: 'scopes', className: 'as-segment', role: 'group', 'aria-label': t('chooseScope') }, [
          h('button', { key: 'global', type: 'button', className: 'as-segment-btn', 'aria-pressed': constraintScope === 'global', onClick: () => setConstraintScope('global') }, t('global')),
          h('button', { key: 'workspace', type: 'button', className: 'as-segment-btn', 'aria-pressed': constraintScope === 'workspace', onClick: () => { setConstraintScope('workspace'); setWorkspaceId(data?.currentWorkspaceId || constraintGroups[0]?.id || '') } }, t('workspace')),
        ]),
        constraintScope === 'workspace' && constraintGroups.length ? h('label', { key: 'select', className: 'as-field' }, [t('chooseWorkspace'), h('select', { value: workspaceId || data?.currentWorkspaceId || constraintGroups[0]?.id, onChange: event => setWorkspaceId(event.target.value) }, constraintGroups.map(group => h('option', { key: group.id, value: group.id }, limited(group.title, 160))))]) : null,
        constraintScope === 'workspace' && !constraintGroups.length ? h('p', { key: 'none', className: 'as-note' }, t('noWorkspaces')) : null,
        showConstraints && ['candidate', 'active', 'archived'].some(status => (showConstraints[status] || []).length) ? h('div', { key: 'list', className: 'as-list' }, ['candidate', 'active', 'archived'].flatMap(status => (showConstraints[status] || []).slice(0, 250).map(item => {
          const action = status === 'archived' ? 'remove' : 'archive'
          const key = `constraint:${constraintScope}:${workspaceId}:${item.id}:${action}`
          const title = limited(item.text, 200)
          return confirmRow(key, h('article', { key: item.id, className: 'as-row' }, [
            h('div', { key: 'main', className: 'as-main' }, [
              h('strong', { key: 'title' }, status === 'candidate' ? t('constraintPending') : t(status)),
              h('p', { key: 'text', className: 'as-text' }, limited(item.text, 600)),
              h('span', { key: 'meta', className: 'as-meta' }, `${t('evidence')}: ${typeof item.evidence === 'string' && item.evidence.trim() ? limited(item.evidence, 1_000) : Array.isArray(item.evidence) && item.evidence.length ? `${item.evidence.length} ${t('evidenceOccurrences')}` : t('sourceMissing')}`),
            ]),
            h('div', { key: 'actions', className: 'as-actions' }, [status === 'candidate' ? button(t('migrateConstraint'), () => void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: 'approve', id: item.id })) : null, confirmButton(key, action, title, () => mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: action === 'remove' ? 'delete' : 'archive', id: item.id }))]),
          ]), action, title)
        }))) : h('p', { key: 'empty', className: 'as-note' }, t(constraintScope === 'global' ? 'noGovernanceConstraints' : 'noConstraints')),
      ])
      const mutate = async (path, payload, method = 'POST') => {
        const controller = new AbortController()
        controllers.current.add(controller)
        setBusy(true)
        setError('')
        setNotice('')
        let succeeded = false
        try {
          const result = await request(path, { method, signal: controller.signal, ...(payload === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }) })
           if (path === modulePath('body') && typeof moduleValue(result?.modules, 'body') === 'boolean') {
             publishLive2DEnabled(moduleValue(result.modules, 'body'))
             setData(current => current ? { ...current, modules: { ...current.modules, body: moduleValue(result.modules, 'body') } } : current)
           }
           succeeded = true
           setNotice(t('success'))
           if (!path.startsWith(`${API}/modules/`)) await reload()
        } catch (cause) {
          if (cause?.name !== 'AbortError') setError(`${t('actionError')}${cause.message}`)
        } finally { controllers.current.delete(controller); setBusy(false) }
        return succeeded
      }

      const openManagedSkill = async file => {
        const controller = new AbortController()
        controllers.current.add(controller)
        setBusy(true)
        setError('')
        try {
          const result = await request(`${API}/skills?workspaceId=${encodeURIComponent(managedWorkspaceId)}&file=${encodeURIComponent(file)}`, { signal: controller.signal })
          setManagedSkill(result.skill)
          setManagedSkillName(result.skill.name)
          setManagedSkillDraft(result.skill.content)
        } catch (cause) {
          if (cause?.name !== 'AbortError') setError(`${t('actionError')}${cause.message}`)
        } finally { controllers.current.delete(controller); setBusy(false) }
      }

      const saveManagedSkill = async () => {
        const creating = !managedSkill
        const payload = creating
          ? { workspaceId: managedWorkspaceId, name: managedSkillName.trim(), content: managedSkillDraft }
          : { workspaceId: managedWorkspaceId, file: managedSkill.file, version: managedSkill.version, content: managedSkillDraft }
        const controller = new AbortController()
        controllers.current.add(controller)
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const result = await request(`${API}/skills`, { method: creating ? 'POST' : 'PUT', signal: controller.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
          setManagedSkill(result.skill)
          setManagedSkillName(result.skill.name)
          setManagedSkillDraft(result.skill.content)
          setManagedSkills(current => [
            ...current.filter(item => item.file !== result.skill.file),
            { file: result.skill.file, name: result.skill.name, size: result.skill.size, version: result.skill.version },
          ].sort((left, right) => left.file.localeCompare(right.file)))
          setNotice(t('success'))
        } catch (cause) {
          if (cause?.name !== 'AbortError') setError(`${t('actionError')}${cause.message}`)
        } finally { controllers.current.delete(controller); setBusy(false) }
      }

      const deleteManagedSkill = async () => {
        if (!managedSkill || !window.confirm(t('confirmSkillDelete'))) return
        const controller = new AbortController()
        controllers.current.add(controller)
        setBusy(true)
        setError('')
        setNotice('')
        try {
          await request(`${API}/skills`, { method: 'DELETE', signal: controller.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspaceId: managedWorkspaceId, file: managedSkill.file, version: managedSkill.version }) })
          const deletedFile = managedSkill.file
          setManagedSkill(null)
          setManagedSkillName('')
          setManagedSkillDraft('')
          setManagedSkills(current => current.filter(item => item.file !== deletedFile))
          setNotice(t('success'))
        } catch (cause) {
          if (cause?.name !== 'AbortError') setError(`${t('actionError')}${cause.message}`)
        } finally { controllers.current.delete(controller); setBusy(false) }
      }

      const button = (label, action, icon = 'plus', extraProps = {}) => h('button', { type: 'button', className: 'as-button', disabled: busy, onClick: action, 'aria-label': label, title: label, ...extraProps }, [h(Icon, { key: 'i', name: icon }), h('span', { key: 't' }, label)])
      const confirmButton = (key, action, title, run) => {
        const open = pendingConfirm?.key === key
        const actionLabel = t(action)
        const prompt = `${t(action === 'archive' ? 'confirmArchive' : 'confirmRemove')} · ${title}`
        return button(actionLabel, event => {
          event?.stopPropagation?.()
          confirmRestore.current = event?.currentTarget || confirmAnchors.current.get(key) || null
          setPendingConfirm(current => current?.key === key ? null : { key, prompt, actionLabel, run })
        }, action === 'archive' ? 'archive' : 'trash', {
          ref: node => {
            if (node) confirmAnchors.current.set(key, node)
            else confirmAnchors.current.delete(key)
          },
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
        })
      }
      const confirmRow = (key, row, action, title) => {
        const open = pendingConfirm?.key === key
        const safeKey = key.replace(/[^a-z\d_-]/gi, '-')
        const prompt = `${t(action === 'archive' ? 'confirmArchive' : 'confirmRemove')} · ${title}`
        return h('div', {
          key: `${safeKey}-wrap`,
          className: `as-confirm-wrap${open ? ' open' : ''}`,
          ref: node => {
            if (node) confirmWraps.current.set(key, node)
            else confirmWraps.current.delete(key)
          },
        }, [row, h('div', {
          key: 'confirm',
          ref: open ? confirmPop : null,
          className: `as-confirm-pop${open ? ' show' : ''}`,
          role: 'dialog',
          'aria-labelledby': `governance-confirm-${safeKey}`,
          'aria-hidden': !open,
          tabIndex: open ? -1 : undefined,
          onPointerDown: event => event.stopPropagation(),
        }, [
          h('span', { key: 'question', id: `governance-confirm-${safeKey}`, className: 'as-confirm-question' }, prompt),
          h('button', { key: 'cancel', type: 'button', className: 'cancel', 'aria-label': t('cancel'), tabIndex: open ? 0 : -1, onClick: () => setPendingConfirm(null) }, t('cancel')),
          h('button', { key: 'ok', type: 'button', className: 'ok', 'aria-label': t(action), tabIndex: open ? 0 : -1, onClick: () => {
            const confirmation = pendingConfirm
            setPendingConfirm(null)
            if (confirmation?.key === key) void confirmation.run()
          } }, t(action)),
          h('span', { key: 'arrow', ref: open ? confirmArrow : null, className: 'arrow', 'aria-hidden': true }),
        ])])
      }
      const statuses = data?.modules || {}
      const limited = (value, max = 1000) => typeof value === 'string' ? value.slice(0, max) : ''
        const conceptsById = new Map((data?.governance?.concepts || []).map(concept => [concept.id, concept.label]))
      const reviewEntityActions = (kind, item) => {
        const path = `${API}/rules/${kind}/${encodeURIComponent(item.id)}/status`
        if (item.status === 'candidate') return [
          button(t('approve'), () => void mutate(path, { status: 'active' }), 'check'),
          confirmButton(`${kind}:${item.id}:archive`, 'archive', limited(item.label || `${item.from} ${item.type} ${item.to}`, 200), () => mutate(path, { status: 'archived' })),
        ]
        return []
      }
       const ruleRecords = rules?.rules || []
        const constraintGroups = constraints?.workspaces || data?.constraints?.workspaces || []
       const globalConstraintGroups = constraints?.global || {}
      const showConstraints = constraintScope === 'global' ? constraints?.global : workspaceConstraints
      const skillRows = skillScope === 'global'
        ? (data?.skills?.global || []).map(item => ({ ...item, scopeLabel: t('global') }))
        : (data?.skills?.workspaces || []).flatMap(group => group.skills.map(item => ({ ...item, scopeId: group.id, scopeLabel: group.title })))
        const visibleSkillRows = skillRows.filter(item => skillScope === 'global' ? item.scopeLabel === t('global') : item.scopeId === skillScope)
       const evidenceRows = data?.governance?.sessions || []
       const evidencePageSize = 8
      const evidencePageCount = Math.ceil(evidenceRows.length / evidencePageSize)
      const visibleEvidence = evidenceRows.slice(evidencePage * evidencePageSize, (evidencePage + 1) * evidencePageSize)

      useEffect(() => {
        if (!evidenceDeleteOpen) return undefined
        const place = () => {
          const wrap = evidenceWraps.current.get(evidenceDeleteOpen)
          const trigger = evidenceAnchors.current.get(evidenceDeleteOpen)
          const pop = evidencePop.current
          const arrow = evidenceArrow.current
          if (!wrap || !trigger || !pop || !arrow) return
          const wr = wrap.getBoundingClientRect()
          const br = trigger.getBoundingClientRect()
          if (!wr.width || !br.width || !pop.offsetWidth || !pop.offsetHeight) return
          const center = br.left + br.width / 2 - wr.left
          const left = Math.max(6, Math.min(center - pop.offsetWidth / 2, wr.width - pop.offsetWidth - 6))
          pop.style.left = `${left}px`
          pop.style.top = `${br.top - wr.top - pop.offsetHeight - 9}px`
          arrow.style.left = `${Math.max(7, Math.min(center - left, pop.offsetWidth - 7))}px`
        }
        const frame = requestAnimationFrame(place)
        const onKey = event => { if (event.key === 'Escape') setEvidenceDeleteOpen('') }
        const onPointer = event => {
          if (evidencePop.current?.contains(event.target) || evidenceAnchors.current.get(evidenceDeleteOpen)?.contains(event.target)) return
          setEvidenceDeleteOpen('')
        }
        window.addEventListener('resize', place)
        document.addEventListener('keydown', onKey)
        document.addEventListener('pointerdown', onPointer)
        return () => {
          cancelAnimationFrame(frame)
          window.removeEventListener('resize', place)
          document.removeEventListener('keydown', onKey)
          document.removeEventListener('pointerdown', onPointer)
        }
      }, [evidenceDeleteOpen])

      useEffect(() => {
        if (!pendingConfirm?.key) return undefined
        const key = pendingConfirm.key
        const place = () => {
          const wrap = confirmWraps.current.get(key)
          const trigger = confirmAnchors.current.get(key)
          const pop = confirmPop.current
          const arrow = confirmArrow.current
          if (!wrap || !trigger || !pop || !arrow) return
          const wr = wrap.getBoundingClientRect()
          const br = trigger.getBoundingClientRect()
          if (!wr.width || !br.width || !pop.offsetWidth || !pop.offsetHeight) return
          const center = br.left + br.width / 2 - wr.left
          const requestedLeft = Math.max(6, Math.min(center - pop.offsetWidth / 2, wr.width - pop.offsetWidth - 6))
          const viewportLeft = Math.max(12, Math.min(wr.left + requestedLeft, window.innerWidth - pop.offsetWidth - 12))
          const left = viewportLeft - wr.left
          pop.style.left = `${left}px`
          const above = br.top - wr.top - pop.offsetHeight - 9
          const below = br.bottom - wr.top + 9
          pop.style.top = `${Math.max(6, Math.min(above >= 6 ? above : below, wr.height - pop.offsetHeight - 6))}px`
          arrow.style.left = `${Math.max(9, Math.min(center - left, pop.offsetWidth - 9))}px`
          const focusTarget = pop.querySelector?.('button.cancel')
          if (focusTarget && document.activeElement !== focusTarget) focusTarget.focus?.()
        }
        const frame = requestAnimationFrame(place)
        const onKey = event => { if (event.key === 'Escape') setPendingConfirm(null) }
        const onPointer = event => {
          if (confirmWraps.current.get(key)?.contains(event.target)) return
          setPendingConfirm(null)
        }
        window.addEventListener('resize', place)
        document.addEventListener('keydown', onKey)
        document.addEventListener('pointerdown', onPointer)
        return () => {
          cancelAnimationFrame(frame)
          window.removeEventListener('resize', place)
          document.removeEventListener('keydown', onKey)
          document.removeEventListener('pointerdown', onPointer)
          if (confirmRestore.current?.focus) confirmRestore.current.focus()
        }
      }, [pendingConfirm?.key])

      useEffect(() => {
        const workspaces = data?.constraints?.workspaces || []
        if (!workspaces.some(item => item.id === managedWorkspaceId)) {
          const next = workspaces[0]?.id || ''
          setManagedWorkspaceId(next)
          setManagedSkill(null)
          setManagedSkillName('')
          setManagedSkillDraft('')
          setManagedSkills([])
          return
        }
        if (contentTab !== 'star' || !managedWorkspaceId) return
        const controller = new AbortController()
        controllers.current.add(controller)
        setManagedSkillsLoading(true)
        request(`${API}/skills?workspaceId=${encodeURIComponent(managedWorkspaceId)}`, { signal: controller.signal })
          .then(result => setManagedSkills(result.skills || []))
          .catch(cause => { if (cause?.name !== 'AbortError') setError(`${t('actionError')}${cause.message}`) })
          .finally(() => { controllers.current.delete(controller); setManagedSkillsLoading(false) })
        return () => { controller.abort(); controllers.current.delete(controller) }
      }, [contentTab, managedWorkspaceId, data?.constraints?.workspaces, request, t])

      return h('main', { className: 'as-root' }, [
        h('style', { key: 'style' }, `
           .as-root{--ui-text:var(--dsw-alias-label-primary);--ui-text-dim:var(--dsw-alias-label-secondary);--ui-bg:var(--dsw-alias-bg-base);--ui-surface:var(--dsw-alias-bg-layer-1);--ui-surface-2:var(--dsw-alias-bg-layer-2);--ui-border:var(--dsw-alias-border-l1);--ui-brand:var(--dsw-alias-brand-primary);--ui-danger:var(--dsw-alias-state-error-primary);box-sizing:border-box;display:block;height:100%;min-height:0;overflow:hidden;padding:0;color:var(--ui-text);background:var(--ui-bg);font:inherit;font-size:13px;line-height:1.5}
          .as-wrap{display:grid;grid-template-columns:96px minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);width:min(100%,1120px);min-width:0;height:100%;min-height:0;overflow:hidden;margin:0 auto;padding:0}.as-head{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 28px 18px;border-bottom:1px solid var(--ui-border)}.as-head h1{margin:0;font-size:20px;line-height:1.3;font-weight:650}.as-sub{margin:4px 0 0;color:var(--ui-text-dim);font-size:12px}
           .as-sidebar-nav{grid-column:1;grid-row:2;display:flex;flex-direction:column;align-items:stretch;gap:2px;width:96px;min-height:0;overflow-y:auto;padding:16px 10px 16px 0;border-right:1px solid var(--ui-border);background:var(--ui-surface)}.as-nav-item{appearance:none;display:block;width:100%;min-width:0;padding:5px 8px;border:0;border-radius:6px;color:var(--ui-text-dim);background:transparent;text-align:left;text-decoration:none;font:inherit;font-size:11px;line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;transition:background .15s ease,color .15s ease}.as-nav-item:hover{color:var(--ui-text);background:var(--ui-surface-2)}.as-nav-item[aria-current="page"]{color:var(--ui-brand);background:color-mix(in srgb,var(--ui-brand) 9%,transparent);font-weight:600}.as-nav-item:active{transform:scale(.97)}.as-nav-item[data-page-key="settings"]{margin-top:auto}.as-button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:34px;padding:6px 11px;border:1px solid var(--ui-border);border-radius:6px;color:var(--ui-text);background:var(--dsw-alias-bg-layer-1);font:inherit;font-size:12px;cursor:pointer;transition:background .16s ease,border-color .16s ease,opacity .16s ease}.as-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2)}.as-button:disabled{opacity:.55;cursor:default}.as-button:focus-visible,.as-nav-item:focus-visible,.as-segment-btn:focus-visible,.as-field input:focus-visible,.as-field textarea:focus-visible,.as-field select:focus-visible{outline:2px solid var(--ui-brand);outline-offset:2px}
          .as-panel-content{grid-column:2;grid-row:2;min-width:0;min-height:0;overflow-y:auto;padding:18px 28px;opacity:0;transform:translateY(6px);transition:opacity .24s,transform .24s}.as-panel-content.show{opacity:1;transform:none}.as-panel-content h2{margin:0 0 12px;font-size:15px;line-height:1.4;font-weight:600}.as-error{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;margin:0 0 12px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 32%,transparent);border-radius:6px;color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,var(--ui-bg))}.as-note{margin:10px 0;color:var(--ui-text-dim);font-size:12px}.as-panel-content>[role=status]{margin:14px 0;color:var(--ui-text-dim)}
          .as-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;border:0;overflow:visible}.as-module{min-width:0;min-height:86px;padding:14px 15px;border:1px solid var(--ui-border);border-radius:6px;background:var(--dsw-alias-bg-layer-1)}.as-module strong{display:block;font-size:13px;font-weight:600}.as-status{display:inline-block;margin-top:6px;color:var(--ui-text-dim);font-size:12px}.as-module-control{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px}.as-switch{appearance:none;position:relative;flex:0 0 44px;width:44px;height:26px;padding:0;border:1px solid var(--ui-border);border-radius:13px;background:color-mix(in srgb,var(--ui-text) 18%,var(--ui-bg));cursor:pointer;transition:background-color .2s ease,border-color .2s ease}.as-switch::after{content:'';position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:var(--ui-text-dim);transition:transform .3s cubic-bezier(.2,.8,.2,1),background-color .2s ease}.as-switch.on{border-color:var(--ui-brand);background:var(--ui-brand)}.as-switch.on::after{transform:translateX(18px);background:var(--ui-bg)}.as-switch:focus-visible{outline:2px solid var(--ui-brand);outline-offset:2px}.as-switch:disabled{cursor:default;opacity:.55}
          .as-overview{display:grid;gap:24px}.as-overview-section{min-width:0}.as-overview-section h2,.as-section h2{margin:0 0 11px;font-size:15px;line-height:1.4;font-weight:600}.as-overview-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}.as-stat{min-width:0;padding:11px 12px;border-left:2px solid var(--ui-border);background:var(--dsw-alias-bg-layer-1)}.as-stat span{display:block;color:var(--ui-text-dim);font-size:11px}.as-stat strong{display:block;margin-top:3px;font-size:13px;font-weight:600;overflow-wrap:anywhere}.as-storage{display:flex;align-items:center;gap:18px;margin-top:9px;padding:9px 1px;border-top:1px solid var(--ui-border);border-bottom:1px solid var(--ui-border)}.as-storage-label{flex:0 0 auto;color:var(--ui-text-dim);font-size:11px}.as-storage-item{display:flex;align-items:center;gap:6px;color:var(--ui-text-dim);font-size:11px}.as-storage-item strong{color:var(--ui-text);font-weight:600}.as-section-head{display:flex;align-items:center;gap:8px}.as-section-head h2{margin:0}.as-review-count{display:inline-flex;justify-content:center;align-items:center;min-width:22px;height:22px;padding:0 5px;box-sizing:border-box;border-radius:11px;color:var(--ui-text);background:var(--dsw-alias-bg-layer-2);font-size:11px}.as-review-row{align-items:center}.as-status-on{color:var(--dsw-alias-state-success-primary)}
           .as-section{margin:4px 0 18px}.as-document{margin:8px 0;border:1px solid var(--ui-border);border-radius:6px;background:var(--ui-surface);overflow:hidden}.as-document summary{padding:10px 12px;color:var(--ui-text);cursor:pointer;font-weight:600}.as-document[open] summary{border-bottom:1px solid var(--ui-border)}.as-document>form{margin:0;border:0;border-radius:0}.as-list{border-top:1px solid var(--ui-border)}.as-row{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:14px 2px;border-bottom:1px solid var(--ui-border)}.as-main{min-width:0;flex:1}.as-main strong{display:block;font-weight:600}.as-text{white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0;color:var(--ui-text-dim);max-width:80ch}.as-meta{font-size:11px;color:var(--ui-text-dim)}.as-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end}.as-actions .as-button{min-height:30px;font-size:11px}.as-pagination{display:flex;align-items:center;justify-content:flex-end;gap:5px;padding:10px 0}.as-pagination button{display:inline-grid;place-items:center;min-width:30px;height:30px;padding:0 7px;border:1px solid var(--ui-border);border-radius:5px;background:var(--dsw-alias-bg-layer-1);color:var(--ui-text);font:inherit;font-size:12px}.as-pagination button[aria-current=page]{border-color:var(--ui-brand);color:var(--ui-brand)}.as-pagination button:disabled{opacity:.5}.as-pagination button:focus-visible{outline:2px solid var(--ui-brand);outline-offset:2px}
            .as-evidence-wrap,.as-confirm-wrap{position:relative}.as-evidence-delete{color:var(--ui-danger);border-color:color-mix(in srgb,var(--ui-danger) 42%,transparent);background:color-mix(in srgb,var(--ui-danger) 9%,transparent)}.as-evidence-delete:hover:not(:disabled){background:color-mix(in srgb,var(--ui-danger) 16%,transparent)}.as-evidence-pop,.as-confirm-pop{position:absolute;z-index:6;display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:11px;white-space:nowrap;background:var(--ui-surface-2);border:1px solid var(--ui-border);box-shadow:0 12px 32px color-mix(in srgb,#000 20%,transparent);opacity:0;transform:translateY(4px) scale(.96);pointer-events:none;transition:opacity .15s ease,transform .18s cubic-bezier(.2,.8,.25,1)}.as-evidence-pop.show,.as-confirm-pop.show{opacity:1;transform:none;pointer-events:auto}.as-evidence-pop .as-evidence-question,.as-confirm-pop .as-confirm-question{font-size:11px;font-weight:600;color:var(--ui-text)}.as-evidence-pop button,.as-confirm-pop button{appearance:none;font:inherit;font-size:10.5px;font-weight:600;cursor:pointer;padding:5px 10px;border-radius:7px;transition:transform .12s ease,background .15s ease,color .15s ease}.as-evidence-pop .cancel,.as-confirm-pop .cancel{border:1px solid var(--ui-border);background:transparent;color:var(--ui-text-dim)}.as-evidence-pop .cancel:hover,.as-confirm-pop .cancel:hover{color:var(--ui-text);background:var(--ui-surface)}.as-evidence-pop .ok,.as-confirm-pop .ok{border:1px solid transparent;color:var(--ui-bg);background:var(--ui-danger)}.as-evidence-pop .arrow,.as-confirm-pop .arrow{position:absolute;bottom:-5px;width:9px;height:9px;margin-left:-4.5px;background:var(--ui-surface-2);border-right:1px solid var(--ui-border);border-bottom:1px solid var(--ui-border);transform:rotate(45deg)}.as-evidence-delete:active,.as-evidence-pop button:active,.as-confirm-pop button:active{transform:scale(.95)}
           .as-architecture{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}.as-architecture .as-module{min-height:112px;padding:12px;background:var(--dsw-alias-bg-layer-1)}.as-module-role{display:block;margin-top:7px;color:var(--ui-text-dim);font-size:11px;line-height:1.45}.as-module[data-unavailable=true]{opacity:.72}.as-accordion{border:1px solid var(--ui-border);border-radius:8px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}.as-accordion+.as-accordion{margin-top:10px}.as-accordion-trigger{display:flex;width:100%;align-items:center;justify-content:space-between;gap:12px;padding:13px 15px;border:0;background:color-mix(in srgb,var(--ui-text) 4%,transparent);color:var(--ui-text);text-align:left;font:inherit;font-weight:600;cursor:pointer;backdrop-filter:blur(12px) saturate(135%);transition:background .2s ease}.as-accordion-trigger:hover{background:color-mix(in srgb,var(--ui-text) 8%,transparent)}.as-accordion-trigger:focus-visible{outline:2px solid var(--ui-brand);outline-offset:-2px}.as-accordion-icon{font-size:16px;color:var(--ui-text-dim);transition:transform .2s ease}.as-accordion-trigger[aria-expanded=true] .as-accordion-icon{transform:rotate(180deg)}.as-accordion-hint{display:block;margin-top:2px;color:var(--ui-text-dim);font-size:11px;font-weight:400}.as-accordion-body{padding:12px 15px 15px;background:var(--dsw-alias-bg-layer-1)}.as-accordion-body[hidden]{display:none}.as-accordion-body .as-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
          .as-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:15px;margin:0 0 16px;border:1px solid var(--ui-border);border-radius:6px;background:var(--dsw-alias-bg-layer-1)}.as-field{display:grid;gap:5px;min-width:0;color:var(--ui-text-dim);font-size:12px}.as-field input,.as-field textarea,.as-field select{box-sizing:border-box;width:100%;min-width:0;padding:8px 9px;border:1px solid var(--ui-border);border-radius:4px;color:var(--ui-text);background:var(--ui-bg);font:inherit;font-size:13px}.as-field textarea{min-height:72px;resize:vertical}.as-wide{grid-column:1/-1}.as-form .as-wide{display:flex;justify-content:flex-start}
          .as-segment{display:inline-flex;gap:2px;padding:3px;margin:0 0 12px;border:1px solid var(--ui-border);border-radius:6px;background:var(--dsw-alias-bg-layer-1)}.as-segment-btn{min-height:30px;padding:5px 12px;border:0;border-radius:4px;color:var(--ui-text-dim);background:transparent;font:inherit;font-size:12px;cursor:pointer}.as-segment-btn[aria-pressed=true]{color:var(--ui-text);background:var(--dsw-alias-bg-layer-2);font-weight:600}.as-skill-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}.as-skill{min-width:0;padding:12px;border:1px solid var(--ui-border);border-radius:6px;background:var(--dsw-alias-bg-layer-1)}.as-skill strong{display:block;overflow-wrap:anywhere;font-size:13px}.as-skill-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.as-skill-editor{margin-top:14px}.as-skill-editor textarea{min-height:260px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.5;white-space:pre}
          @media(max-width:850px){.as-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.as-overview-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
            @media(max-width:560px){.as-wrap{padding:14px}.as-head{align-items:center}.as-grid,.as-overview-stats,.as-skill-list{grid-template-columns:1fr}.as-form{grid-template-columns:1fr;padding:12px}.as-wide{grid-column:auto}.as-row{flex-direction:column}.as-actions{justify-content:flex-start}.as-storage{align-items:flex-start;flex-direction:column;gap:8px}}
           @media(prefers-reduced-motion:reduce){.as-evidence-delete,.as-evidence-pop,.as-evidence-pop button{transition:none}}
           @media(prefers-reduced-motion:reduce){.as-switch,.as-switch::after{transition:none}}
            @media(max-width:760px){.as-wrap{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr);width:100%;height:100%;padding:0}.as-head{grid-column:1;grid-row:1;padding:14px 16px}.as-sidebar-nav{grid-column:1;grid-row:2;flex-direction:row;align-items:center;width:100%;min-height:0;overflow-x:auto;overflow-y:hidden;padding:8px 12px;border-right:0;border-bottom:1px solid var(--ui-border)}.as-nav-item{flex:0 0 auto;width:auto;max-width:96px;padding:8px}.as-nav-item[data-page-key="settings"]{margin-top:0;margin-left:auto}.as-panel-content{grid-column:1;grid-row:3;padding:18px 16px}.as-architecture{grid-template-columns:repeat(2,minmax(0,1fr))}.as-accordion-body .as-grid{grid-template-columns:1fr}.as-overview-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.as-storage{align-items:flex-start;flex-direction:column;gap:6px}}
             @media(max-height:420px){.as-wrap{padding:12px 16px}.as-panel-content{padding:2px 4px}.as-panel-content h2{font-size:13px}.as-note{font-size:11px;line-height:1.55}}
             @media(max-height:420px) and (min-width:761px){.as-wrap{grid-template-columns:84px minmax(0,1fr)}.as-sidebar-nav{width:84px;padding-right:8px}.as-nav-item{font-size:10px;padding:4px 7px}}
           @media(prefers-reduced-motion:reduce){.as-nav-item,.as-panel-content,.as-button,.as-evidence-pop,.as-confirm-pop,.as-evidence-pop button,.as-confirm-pop button{transition:none}}
        `),
        h('div', { key: 'wrap', className: 'as-wrap' }, [
          h('header', { key: 'head', className: 'as-head' }, [h('div', { key: 'title' }, [h('h1', { key: 'h' }, t('title')), h('p', { key: 'sub', className: 'as-sub' }, t('subtitle'))]), button(t('refresh'), refresh, 'refresh')]),
          h('nav', { key: 'navigation', ref: tabsRef, className: 'as-sidebar-nav', 'aria-label': t('pageNavigation') }, PAGES.map((key, index) => h('button', { key, id: `as-nav-${key}`, type: 'button', 'data-page-key': key, 'aria-controls': 'as-panel', 'aria-current': tab === key ? 'page' : undefined, className: 'as-nav-item', onClick: () => selectTab(key), onKeyDown: event => handleTabKey(event, index) }, t(key)))),
          h('div', { key: 'content', id: 'as-panel', role: 'region', tabIndex: -1, 'aria-labelledby': `as-nav-${tab}`, className: contentVisible ? 'as-panel-content show' : 'as-panel-content' }, [
          error ? h('div', { key: 'error', className: 'as-error', role: 'alert' }, [error, button(t('retry'), refresh, 'refresh')]) : null,
          notice ? h('div', { key: 'notice', role: 'status', className: 'as-note' }, notice) : null,
          !data && !error ? h('p', { key: 'loading', role: 'status' }, t('loading')) : null,
          data && contentTab === 'identity' ? h('section', { key: 'identity', className: 'as-section', 'aria-label': t('identity') }, [
            h('h2', { key: 'heading' }, t('identity')),
            h('div', { key: 'summary', className: 'as-module', 'data-unavailable': moduleValue(statuses, 'identity') == null }, [
              h('strong', { key: 'name' }, t('identityModule')),
              h('span', { key: 'status', className: 'as-status' }, moduleValue(statuses, 'identity') == null ? t('unavailable') : moduleValue(statuses, 'identity') ? t('enabled') : t('disabled')),
              h('p', { key: 'note', className: 'as-note' }, t('identityUnavailable')),
            ]),
          ]) : null,
          data && contentTab === 'state' ? h('section', { key: 'ether', className: 'as-section', 'aria-label': t('soulState') }, [
            h('h2', { key: 'heading' }, t('soulState')),
            h('div', { key: 'stats', className: 'as-overview-stats' }, [
              ['energy', t('energy'), data.emotion?.energy ?? t('unavailable')], ['mood', t('mood'), data.emotion?.mood ?? t('unavailable')], ['tone', t('tone'), limited(data.emotion?.tone || t('unavailable'), 120)],
            ].map(([key, label, value]) => h('div', { key, className: 'as-stat' }, [h('span', { key: 'label' }, label), h('strong', { key: 'value' }, value)]))),
            h('div', { key: 'storage', className: 'as-storage' }, [
              h('span', { key: 'label', className: 'as-storage-label' }, t('persistent')),
              h('span', { key: 'rules', className: 'as-storage-item' }, [t('rulesModule'), h('strong', { key: 'value' }, data.persistent?.rules ? t('yes') : t('no'))]),
              h('span', { key: 'constraints', className: 'as-storage-item' }, [t('constraintsModule'), h('strong', { key: 'value' }, data.persistent?.constraints ? t('yes') : t('no'))]),
            ]),
          ]) : null,
          data && contentTab === 'memory' ? h('section', { key: 'memory', className: 'as-section', 'aria-label': t('memoryModule') }, [
            h('h2', { key: 'heading' }, t('memoryModule')),
            h('p', { key: 'note', className: 'as-note' }, t('memoryUnavailable')),
          ]) : null,
          data && contentTab === 'body' ? h('section', { key: 'body', className: 'as-section', 'aria-label': t('live2dModule') }, [
            h('h2', { key: 'heading' }, t('live2dModule')),
            h('div', { key: 'summary', className: 'as-module', 'data-unavailable': moduleValue(statuses, 'body') == null }, [
              h('strong', { key: 'name' }, t('live2dModule')),
              h('div', { key: 'control', className: 'as-module-control' }, [h('span', { key: 'status', className: 'as-status' }, moduleValue(statuses, 'body') == null ? t('unavailable') : moduleValue(statuses, 'body') ? t('enabled') : t('disabled')), h('button', { key: 'toggle', type: 'button', className: `as-switch${moduleValue(statuses, 'body') === true ? ' on' : ''}`, role: 'switch', 'aria-checked': moduleValue(statuses, 'body') === true, 'aria-label': t('live2dModule'), disabled: busy || moduleValue(statuses, 'body') == null, onClick: () => void mutate(modulePath('body'), { enabled: moduleValue(statuses, 'body') !== true }) })]),
            ]),
            h('div', { key: 'presentation', className: 'as-grid' }, [
              h('article', { key: 'overlay', className: 'as-module' }, [h('strong', { key: 'label' }, t('bodyOverlay')), h('p', { key: 'value', className: 'as-note' }, t('bodyOverlayValue'))]),
              h('article', { key: 'model', className: 'as-module' }, [h('strong', { key: 'label' }, t('bodyModel')), h('p', { key: 'value', className: 'as-note' }, t('bodyModelValue'))]),
            ]),
            h('p', { key: 'note', className: 'as-note' }, t('bodyConfigNote')),
          ]) : null,
          data && contentTab === 'overview' ? h('div', { key: 'overview', className: 'as-overview' }, [
            h('section', { key: 'state', className: 'as-overview-section', 'aria-label': t('soulState') }, [
              h('h2', { key: 'heading' }, t('soulState')),
              h('div', { key: 'stats', className: 'as-overview-stats' }, [
                ['energy', t('energy'), data.emotion?.energy ?? t('unavailable')], ['mood', t('mood'), data.emotion?.mood ?? t('unavailable')], ['tone', t('tone'), limited(data.emotion?.tone || t('unavailable'), 120)],
                ['rules', t('ruleSummary'), `${data.rules?.active ?? 0} · ${t('active')}`], ['constraints', t('constraintSummary'), `${globalConstraintGroups.active?.length ?? 0} · ${t('active')}`],
              ].map(([key, label, value]) => h('div', { key, className: 'as-stat' }, [h('span', { key: 'label' }, label), h('strong', { key: 'value' }, value)]))),
              h('div', { key: 'storage', className: 'as-storage' }, [
                h('span', { key: 'label', className: 'as-storage-label' }, t('persistent')),
                h('span', { key: 'rules', className: 'as-storage-item' }, [t('rulesModule'), h('strong', { key: 'value' }, data.persistent?.rules ? t('yes') : t('no'))]),
                h('span', { key: 'constraints', className: 'as-storage-item' }, [t('constraintsModule'), h('strong', { key: 'value' }, data.persistent?.constraints ? t('yes') : t('no'))]),
              ]),
            ]),
             h('section', { key: 'modules', className: 'as-overview-section', 'aria-label': t('modules') }, [
               h('h2', { key: 'heading' }, t('modules')),
               h('div', { key: 'grid', className: 'as-architecture' }, MODULE_META.map(([key, role]) => {
                 const state = moduleValue(statuses, key)
                 const enabled = state === true || state?.enabled === true || state?.status === 'active'
                 return h('div', { key, className: 'as-module', 'data-unavailable': state == null || key === 'memory' }, [h('strong', { key: 'label' }, t(key === 'state' ? 'emotion' : key === 'capability' ? 'skillsModule' : key === 'mind' ? 'rulesModule' : key === 'memory' ? 'memoryModule' : key === 'body' ? 'live2dModule' : key)), h('span', { key: 'role', className: 'as-module-role' }, t(role)), h('span', { key: 'state', className: enabled ? 'as-status as-status-on' : 'as-status' }, state == null || key === 'memory' ? t('unavailable') : enabled ? t('enabled') : t('disabled'))])
               })),
             ]),
          ]) : null,
           data && contentTab === 'settings' ? h('section', { key: 'settings', className: 'as-section', 'aria-label': t('moduleSettings') }, [
             h('h2', { key: 'heading' }, t('moduleSettings')),
             [['runtime', 'runtimeGroup', ['identity', 'state']], ['governance', 'governanceGroup', ['mind', 'memory']], ['delivery', 'deliveryGroup', ['capability', 'body']]].map(([group, title, ids]) => h('section', { key: group, className: 'as-accordion' }, [
               h('button', { key: 'trigger', type: 'button', className: 'as-accordion-trigger', 'aria-expanded': Boolean(openSettingsGroups[group]), 'aria-controls': `as-settings-${group}`, onClick: () => setOpenSettingsGroups(current => ({ ...current, [group]: !current[group] })) }, [h('span', { key: 'text' }, [t(title), h('span', { key: 'hint', className: 'as-accordion-hint' }, t(`${title}Hint`))]), h('span', { key: 'icon', className: 'as-accordion-icon', 'aria-hidden': true }, '⌄')]),
               h('div', { key: 'body', id: `as-settings-${group}`, className: 'as-accordion-body', hidden: !openSettingsGroups[group] }, h('div', { className: 'as-grid' }, ids.map(key => {
                 const state = moduleValue(statuses, key)
                 const enabled = state === true || state?.enabled === true || state?.status === 'active'
                 const domKey = MODULE_ALIASES[key] || key
                 const label = key === 'state' ? 'emotion' : key === 'capability' ? 'skillsModule' : key === 'mind' ? 'rulesModule' : key === 'memory' ? 'memoryModule' : key === 'body' ? 'live2dModule' : key
                 return h('div', { key, className: 'as-module', 'data-unavailable': state == null || key === 'memory' }, [h('strong', { key: 'label', id: `as-module-label-${domKey}` }, t(label)), h('span', { key: 'role', className: 'as-module-role' }, t(`${key}Role`)), h('div', { key: 'control', className: 'as-module-control' }, [h('span', { key: 'state', className: 'as-status', 'aria-hidden': true }, state == null || key === 'memory' ? t('unavailable') : enabled ? t('enabled') : t('disabled')), h('button', { key: 'toggle', type: 'button', className: `as-switch${enabled ? ' on' : ''}`, role: 'switch', 'aria-labelledby': `as-module-label-${domKey}`, 'aria-checked': enabled, disabled: busy || state == null || key === 'memory', onClick: () => void mutate(modulePath(key), { enabled: !enabled }) })])])
               }))),
             ])),
           ]) : null,
           contentTab === 'mind' ? h('section', { key: 'rules', className: 'as-section' }, [
             h('h2', { key: 'heading' }, t('governanceChain')),
             h('section', { key: 'sessions', className: 'as-section' }, [
               h('h3', { key: 'heading' }, t('sessionEvidence')),
                 data.governance?.sessions?.length ? h('div', { key: 'list', className: 'as-list' }, visibleEvidence.map((item, index) => h('div', {
                   key: `${item.source}-${evidencePage}-${index}`,
                   className: 'as-evidence-wrap',
                   ref: node => node ? evidenceWraps.current.set(item.id || item.source, node) : evidenceWraps.current.delete(item.id || item.source),
                 }, [
                   h('article', { key: 'row', className: 'as-row' }, [
                     h('div', { key: 'main', className: 'as-main' }, [
                       h('strong', { key: 'title' }, limited(item.title, 200)),
                        h('p', { key: 'text', className: 'as-text' }, limited(item.text, 1_000) + (item.textMissing ? ` · ${t('evidenceTextMissing')}` : '')),
                       h('span', { key: 'meta', className: 'as-meta' }, `${item.kind}${item.scope ? ` · ${t(item.scope)}` : ''}${item.occurrences ? ` · ${item.occurrences} ${t('evidenceOccurrences')}` : ''}${item.sessionId ? ` · ${t('session')}: ${limited(item.sessionId, 160)}` : ''}${item.cwd ? ` · ${limited(item.cwd, 240)}` : ''}`),
                       item.sources?.length ? h('details', { key: 'sources', className: 'as-evidence-sources' }, [
                         h('summary', { key: 'summary' }, `${t('evidenceSources')} (${item.sources.length})`),
                          h('ol', { key: 'items' }, item.sources.map((source, sourceIndex) => h('li', { key: `${item.id}-${sourceIndex}` }, [source.at || '', source.sessionId ? ` · ${t('session')}: ${source.sessionId}` : '', source.cwd ? ` · ${source.cwd}` : '', source.tool ? ` · ${source.tool}` : '', source.missing ? ` · ${t('sourceMissing')}` : ''].join('')))),
                       ]) : null,
                     ]),
                     item.id ? h('button', {
                       key: 'delete', type: 'button', className: 'as-button as-evidence-delete',
                       'aria-haspopup': 'dialog', 'aria-expanded': evidenceDeleteOpen === item.id,
                       'aria-label': `${t('deleteEvidence')}: ${limited(item.title, 120)}`,
                       ref: node => node ? evidenceAnchors.current.set(item.id, node) : evidenceAnchors.current.delete(item.id),
                       onClick: event => { event.stopPropagation(); setEvidenceDeleteOpen(current => current === item.id ? '' : item.id) },
                     }, t('deleteEvidence')) : null,
                   ]),
                   item.id ? h('div', {
                     key: 'confirm', ref: evidenceDeleteOpen === item.id ? evidencePop : null,
                     className: `as-evidence-pop${evidenceDeleteOpen === item.id ? ' show' : ''}`,
                     role: 'dialog', 'aria-labelledby': `evidence-confirm-${item.id}`,
                     onPointerDown: event => event.stopPropagation(),
                   }, [
                     h('span', { key: 'question', id: `evidence-confirm-${item.id}`, className: 'as-evidence-question' }, `${t('confirmEvidenceDelete')} · ${item.occurrences} ${t('count')}`),
                     h('button', { key: 'cancel', type: 'button', className: 'cancel', onClick: () => setEvidenceDeleteOpen('') }, t('cancel')),
                     h('button', { key: 'ok', type: 'button', className: 'ok', onClick: () => { setEvidenceDeleteOpen(''); void mutate(`${API}/rules/evidence/${encodeURIComponent(item.id)}`, undefined, 'DELETE') } }, t('remove')),
                     h('span', { key: 'arrow', ref: evidenceDeleteOpen === item.id ? evidenceArrow : null, className: 'arrow', 'aria-hidden': true }),
                   ]) : null,
                  ]))) : h('p', { key: 'empty', className: 'as-note' }, t('noSessionEvidence')),
                evidencePageCount > 1 ? h('nav', { key: 'pagination', className: 'as-pagination', 'aria-label': t('sessionEvidence') }, [
                  h('button', { key: 'previous', type: 'button', disabled: evidencePage === 0, 'aria-label': t('previous'), onClick: () => setEvidencePage(page => Math.max(0, page - 1)) }, t('previous')),
                  ...Array.from({ length: evidencePageCount }, (_, index) => index).map(index => h('button', { key: index, type: 'button', 'aria-current': evidencePage === index ? 'page' : undefined, 'aria-label': `${t('page')} ${index + 1}`, onClick: () => setEvidencePage(index) }, String(index + 1))),
                  h('button', { key: 'next', type: 'button', disabled: evidencePage >= evidencePageCount - 1, 'aria-label': t('next'), onClick: () => setEvidencePage(page => Math.min(evidencePageCount - 1, page + 1)) }, t('next')),
                ]) : null,
             ]),
              renderConstraintCandidates(),
              h('section', { key: 'agents', className: 'as-section' }, [
                h('h3', { key: 'heading' }, t('agentsFiles')),
                !data.governance?.agents?.global && !(data.governance?.agents?.workspaces || []).length ? h('p', { key: 'empty', className: 'as-note' }, t('noAgentsFiles')) : null,
                 data.governance?.agents?.global ? h('details', { key: 'global', className: 'as-document' }, [h('summary', { key: 'summary' }, t('documentGlobal')), h('form', { key: 'form', className: 'as-form', onSubmit: event => { event.preventDefault(); const content = new FormData(event.currentTarget).get('content'); void mutate(`${API}/agents`, { scope: 'global', version: data.governance.agents.global.version ?? undefined, content }, 'PUT') } }, [h('span', { key: 'path', className: 'as-meta' }, `${t('documentPath')}: ${limited(data.governance.agents.global.path, 1_000)}`), h('label', { key: 'content', className: 'as-field as-wide' }, [t('documentGlobal'), h('textarea', { name: 'content', defaultValue: data.governance.agents.global.content, maxLength: 12000, rows: 12, 'aria-label': t('documentGlobal') })]), data.governance.agents.global.truncated ? h('span', { key: 'truncated', className: 'as-meta' }, t('truncated')) : null, h('div', { key: 'save', className: 'as-wide' }, h('button', { type: 'submit', className: 'as-button', disabled: busy || data.governance.agents.global.truncated }, t('saveDocument')))])]) : null,
                 ...(data.governance?.agents?.workspaces || []).map(item => h('details', { key: item.id, className: 'as-document' }, [h('summary', { key: 'summary' }, `${t('documentWorkspace')} · ${limited(item.title, 200)}`), h('form', { key: 'form', className: 'as-form', onSubmit: event => { event.preventDefault(); const content = new FormData(event.currentTarget).get('content'); void mutate(`${API}/agents`, { scope: 'workspace', workspaceId: item.id, version: item.agents?.version ?? undefined, content }, 'PUT') } }, [h('span', { key: 'path', className: 'as-meta' }, `${t('documentPath')}: ${limited(item.agents?.path, 1_000)}`), h('label', { key: 'content', className: 'as-field as-wide' }, [t('documentWorkspace'), h('textarea', { name: 'content', defaultValue: item.agents?.content || '', maxLength: 12000, rows: 12, 'aria-label': `${t('documentWorkspace')} ${item.title}` })]), item.agents?.truncated ? h('span', { key: 'truncated', className: 'as-meta' }, t('truncated')) : null, h('div', { key: 'save', className: 'as-wide' }, h('button', { type: 'submit', className: 'as-button', disabled: busy || item.agents?.truncated }, t('saveDocument')))])])),
             ]),
                h('section', { key: 'concepts', className: 'as-section' }, [
                  h('h3', { key: 'heading' }, t('concepts')),
                   data.governance?.concepts?.length ? h('div', { key: 'list', className: 'as-list' }, data.governance.concepts.slice(0, 100).map(item => {
                     const title = limited(item.label, 200)
                     const key = `concepts:${item.id}:archive`
                     const row = h('article', { key: `concept-${item.id}`, className: 'as-row as-review-row' }, [
                       h('div', { key: 'main', className: 'as-main' }, [
                         h('strong', { key: 'title' }, title),
                         h('p', { key: 'text', className: 'as-text' }, limited(item.description, 2_000)),
                         h('span', { key: 'meta', className: 'as-meta' }, t(item.status)),
                       ]),
                       h('div', { key: 'actions', className: 'as-actions' }, reviewEntityActions('concepts', item)),
                     ])
                     return item.status === 'candidate' ? confirmRow(key, row, 'archive', title) : row
                   })) : h('p', { key: 'empty', className: 'as-note' }, t('noConcepts')),
                  h('section', { key: 'relations', className: 'as-section' }, [
                    h('h3', { key: 'heading' }, t('relations')),
                    h('p', { key: 'explanation', className: 'as-note' }, t('relationExplanation')),
                    data.governance?.relations?.length ? h('div', { key: 'list', className: 'as-list' }, data.governance.relations.slice(0, 100).map(item => {
                       const from = conceptsById.get(item.from) || item.from
                       const to = conceptsById.get(item.to) || item.to
                       const title = `${limited(from, 200)} · ${limited(item.type, 80)} · ${limited(to, 200)}`
                       const key = `relations:${item.id}:archive`
                       const row = h('article', { key: `relation-${item.id}`, className: 'as-row as-review-row' }, [
                       h('div', { key: 'main', className: 'as-main' }, [
                         h('strong', { key: 'title' }, title),
                         h('span', { key: 'meta', className: 'as-meta' }, t(item.status)),
                       ]),
                         h('div', { key: 'actions', className: 'as-actions' }, reviewEntityActions('relations', item)),
                       ])
                       return item.status === 'candidate' ? confirmRow(key, row, 'archive', title) : row
                     })) : h('p', { key: 'empty', className: 'as-note' }, t('noRelations')),
                  ]),
                ]),
             h('form', { key: 'form', className: 'as-form', onSubmit: event => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); const evidenceValue = limited(form.get('evidence'), 1000).trim(); void mutate(`${API}/rules`, { title: limited(form.get('title'), 200), instruction: limited(form.get('instruction'), 2000), keywords: String(form.get('keywords') || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 20), paths: String(form.get('paths') || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 20), ...(evidenceValue ? { evidence: evidenceValue } : {}) }).then(succeeded => { if (succeeded) formElement?.reset?.() }) } }, [
              h('label', { key: 'title', className: 'as-field' }, [t('ruleTitle'), h('input', { name: 'title', maxLength: 200, required: true })]),
              h('label', { key: 'keywords', className: 'as-field' }, [t('keywords'), h('input', { name: 'keywords', maxLength: 2000 })]),
              h('label', { key: 'paths', className: 'as-field' }, [t('paths'), h('input', { name: 'paths', maxLength: 2000 })]),
              h('label', { key: 'instruction', className: 'as-field as-wide' }, [t('instruction'), h('textarea', { name: 'instruction', maxLength: 2000, required: true })]),
              h('label', { key: 'evidence', className: 'as-field as-wide' }, [t('evidence'), h('textarea', { name: 'evidence', maxLength: 1000 })]),
              h('div', { key: 'submit', className: 'as-wide' }, h('button', { className: 'as-button', disabled: busy }, [h(Icon, { name: 'plus' }), t('submit')])),
            ]),
            ruleRecords.length ? h('div', { key: 'list', className: 'as-list' }, ruleRecords.slice(0, 250).map(rule => {
              const action = rule.status === 'archived' ? 'remove' : 'archive'
              const title = limited(rule.title, 200)
              const key = `rule:${rule.id}:${action}`
              const path = `${API}/rules/${encodeURIComponent(rule.id)}`
              const row = h('article', { key: rule.id, className: 'as-row' }, [
                h('div', { key: 'main', className: 'as-main' }, [h('strong', { key: 'title' }, title), h('p', { key: 'text', className: 'as-text' }, limited(rule.instruction, 2000)), h('div', { key: 'meta', className: 'as-meta' }, `${t(rule.status)} · ${t('severity')}: ${limited(rule.severity, 40)}${rule.encoded ? ` · ${t('encoded')}` : ''}${rule.missingEvidenceGroupIds?.length ? ` · ${t('sourceEvidenceDeleted')}: ${rule.missingEvidenceGroupIds.length}` : ''}`)]),
                h('div', { key: 'actions', className: 'as-actions' }, [rule.status === 'candidate' ? button(t('approve'), () => void mutate(`${path}/status`, { status: 'active' })) : null, rule.status === 'active' && !rule.encoded ? h('label', { key: 'ref', className: 'as-field' }, [t('checkRef'), h('input', { value: encodingRefs.current[rule.id] || '', maxLength: 300, onChange: event => { encodingRefs.current[rule.id] = event.target.value }, 'aria-label': t('checkRef') })]) : null, rule.status === 'active' && !rule.encoded ? button(t('markEncoded'), () => { const ref = (encodingRefs.current[rule.id] || '').trim(); if (ref) void mutate(`${path}/encoded`, { ref }) }) : null, rule.status === 'active' ? button(t('pause'), () => void mutate(`${path}/status`, { status: 'paused' })) : null, confirmButton(key, action, title, () => mutate(action === 'remove' ? path : `${path}/status`, action === 'remove' ? undefined : { status: 'archived' }, action === 'remove' ? 'DELETE' : 'POST'))]),
              ])
              return confirmRow(key, row, action, title)
            })) : h('p', { key: 'empty', className: 'as-note' }, t('noRules')),
          ]) : null,
          data && contentTab === 'star' ? h('section', { key: 'skills', className: 'as-section' }, [
            h('h2', { key: 'heading' }, t('skills')),
            h('p', { key: 'note', className: 'as-note' }, t('readOnlySkills')),
            h('section', { key: 'mcp', className: 'as-module', 'data-unavailable': true }, [h('strong', { key: 'title' }, 'MCP'), h('span', { key: 'status', className: 'as-status' }, t('unavailable')), h('p', { key: 'note', className: 'as-note' }, t('mcpPlaceholder'))]),
            h('section', { key: 'project-skills', className: 'as-section' }, [
              h('div', { key: 'head', className: 'as-section-head' }, [h('h3', { key: 'title' }, t('projectSkills')), data.constraints?.workspaces?.length ? button(t('newSkill'), () => { setManagedSkill(null); setManagedSkillName('new-skill'); setManagedSkillDraft('---\nname: new-skill\ndescription: "Project Skill"\n---\n\n# New Skill\n') }) : null]),
              data.constraints?.workspaces?.length ? h('label', { key: 'workspace', className: 'as-field' }, [t('chooseWorkspace'), h('select', { value: managedWorkspaceId, disabled: busy, onChange: event => { setManagedWorkspaceId(event.target.value); setManagedSkill(null); setManagedSkillName(''); setManagedSkillDraft('') }, 'aria-label': t('chooseWorkspace') }, data.constraints.workspaces.map(group => h('option', { key: group.id, value: group.id }, limited(group.title, 160))))]) : h('p', { key: 'none', className: 'as-note' }, t('noWorkspaces')),
              managedSkillsLoading ? h('p', { key: 'loading', className: 'as-note' }, t('loading')) : managedSkills.length ? h('div', { key: 'list', className: 'as-skill-list' }, managedSkills.slice(0, 250).map(item => h('article', { key: item.file, className: 'as-skill' }, [h('div', { key: 'head', className: 'as-skill-head' }, [h('strong', { key: 'name' }, limited(item.name, 160)), h('button', { key: 'edit', type: 'button', className: 'as-button', disabled: busy, onClick: () => void openManagedSkill(item.file), 'aria-label': t('editSkill'), title: t('editSkill') }, t('editSkill'))]), h('span', { key: 'meta', className: 'as-meta' }, `${limited(item.file, 160)} · ${item.size} B`) ]))) : h('p', { key: 'empty', className: 'as-note' }, t('noProjectSkills')),
              managedSkillName ? h('form', { key: 'editor', className: 'as-form as-skill-editor', onSubmit: event => { event.preventDefault(); void saveManagedSkill() } }, [
                h('label', { key: 'name', className: 'as-field' }, [t('skillName'), h('input', { value: managedSkillName, disabled: Boolean(managedSkill), maxLength: 80, required: true, pattern: '[a-z0-9]+(-[a-z0-9]+)*', onChange: event => { const nextName = event.target.value; setManagedSkillName(nextName); if (!managedSkill) setManagedSkillDraft(current => current.replace(/(^---\r?\nname:\s*)[^\r\n]+/m, (_line, prefix) => `${prefix}${nextName}`)) } })]),
                h('label', { key: 'content', className: 'as-field as-wide' }, [t('skillContent'), h('textarea', { value: managedSkillDraft, maxLength: 131072, required: true, onChange: event => setManagedSkillDraft(event.target.value), 'aria-label': 'skillContent' })]),
                h('div', { key: 'actions', className: 'as-wide as-actions' }, [h('button', { key: 'save', type: 'submit', className: 'as-button', disabled: busy || !managedWorkspaceId }, t('saveSkill')), h('button', { key: 'cancel', type: 'button', className: 'as-button as-button-secondary', disabled: busy, onClick: () => { setManagedSkill(null); setManagedSkillName(''); setManagedSkillDraft('') } }, t('cancel')), managedSkill ? h('button', { key: 'delete', type: 'button', className: 'as-button as-button-danger', disabled: busy, onClick: () => void deleteManagedSkill() }, t('deleteSkill')) : null]),
              ]) : null,
            ]),
            h('label', { key: 'scope', className: 'as-field' }, [t('chooseScope'), h('select', { value: skillScope, onChange: event => setSkillScope(event.target.value) }, [h('option', { key: 'global', value: 'global' }, t('global')), ...(data.skills?.workspaces || []).map(group => h('option', { key: group.id, value: group.id }, limited(group.title, 160)))])]),
            h('div', { key: 'list', className: 'as-skill-list' }, visibleSkillRows.slice(0, 250).map((item, index) => h('article', { key: `${item.name}-${index}`, className: 'as-skill' }, [h('strong', { key: 'name' }, limited(item.name, 160)), h('p', { key: 'desc', className: 'as-text' }, limited(item.description, 500)), h('span', { key: 'meta', className: 'as-meta' }, `${item.scopeLabel} · ${t('source')}: ${limited(item.source || t('unknown'), 160)}`)]))),
            visibleSkillRows.length === 0 ? h('p', { key: 'empty', className: 'as-note' }, t('noSkills')) : null,
          ]) : null,
          ]),
        ]),
      ])
    }

    function Live2DOverlay({ t }) {
      const [enabled, setEnabled] = useState(live2dEnabled)
      const [open, setOpen] = useState(true)
      const [status, setStatus] = useState('idle')
      const [retry, setRetry] = useState(0)
      const [position, setPosition] = useState(null)
      const rootRef = useRef(null)
      const canvasRef = useRef(null)
      const rendererRef = useRef(null)
      const dragRef = useRef(null)
      const positionStyle = position ? { left: `${position.x}px`, top: `${position.y}px`, right: 'auto', bottom: 'auto' } : undefined
      const withLoadTimeout = promise => new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Live2D load timed out')), LIVE2D_STAGE_TIMEOUT)
        Promise.resolve(promise).then(resolve, reject).finally(() => window.clearTimeout(timer))
      })

      useEffect(() => {
        let observedRevision = live2dRevision
        const update = value => {
          observedRevision = live2dRevision
          setEnabled(value)
        }
        live2dSubscribers.add(update)
        if (live2dEnabled !== null) update(live2dEnabled)
        const controller = new AbortController()
        fetch(`${API}/status`, { credentials: 'same-origin', signal: controller.signal })
          .then(response => { if (!response.ok) throw new Error('Could not load module status'); return response.json() })
           .then(result => { if (observedRevision === live2dRevision) publishLive2DEnabled(moduleValue(result?.modules, 'body')) })
          .catch(cause => { if (cause?.name !== 'AbortError') setEnabled(false) })
        return () => {
          controller.abort()
          live2dSubscribers.delete(update)
        }
      }, [])

      const clampPosition = (candidate, bounds) => {
        const width = bounds?.width || 192
        const height = bounds?.height || 340
        const maxX = Math.max(8, (window.innerWidth || width + 16) - width - 8)
        const maxY = Math.max(8, (window.innerHeight || height + 16) - height - 8)
        return { x: Math.max(8, Math.min(maxX, candidate.x)), y: Math.max(8, Math.min(maxY, candidate.y)) }
      }

      useEffect(() => {
        if (!enabled) return
        const keepVisible = () => {
          const bounds = rootRef.current?.getBoundingClientRect()
          if (!bounds) return
          setPosition(current => current ? clampPosition(current, bounds) : current)
        }
        window.addEventListener('resize', keepVisible)
        keepVisible()
        return () => window.removeEventListener('resize', keepVisible)
      }, [enabled, open])

      useEffect(() => {
        if (!enabled || !open || !canvasRef.current) return
        let cancelled = false
        let instance
        let destroyed = false
        const destroy = () => {
          if (!instance || destroyed) return
          destroyed = true
          try { instance.destroy?.() } catch {}
          if (rendererRef.current === instance) rendererRef.current = null
        }
        setStatus('loading')
        void (async () => {
          try {
            instance = createLive2DRenderer({ canvas: canvasRef.current })
            rendererRef.current = instance
            await withLoadTimeout(instance.initialize())
            if (cancelled) { destroy(); return }
            instance.setGazeOrigin?.({ x: 0.5, y: 0.15 })
            await withLoadTimeout(instance.loadModel(LIVE2D_MODEL))
            if (!cancelled) setStatus('ready')
          } catch {
            destroy()
            if (!cancelled) setStatus('error')
          }
        })()
        return () => {
          cancelled = true
          destroy()
        }
      }, [enabled, open, retry])

      const startDrag = event => {
        if (event.button !== 0) return
        const bounds = rootRef.current?.getBoundingClientRect()
        if (!bounds) return
        dragRef.current = { pointerId: event.pointerId, offsetX: event.clientX - bounds.left, offsetY: event.clientY - bounds.top }
        event.currentTarget.setPointerCapture?.(event.pointerId)
      }
      const moveDrag = event => {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== event.pointerId) return
        const bounds = rootRef.current?.getBoundingClientRect()
        setPosition(clampPosition({ x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY }, bounds))
      }
      const nudgePosition = event => {
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
        if (!direction) return
        event.preventDefault()
        const bounds = rootRef.current?.getBoundingClientRect()
        if (!bounds) return
        const step = event.shiftKey ? 32 : 10
        const current = position || { x: bounds.left, y: bounds.top }
        setPosition(clampPosition({ x: current.x + direction[0] * step, y: current.y + direction[1] * step }, bounds))
      }
      const endDrag = event => {
        if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
      }
      const statusText = status === 'loading' ? t('live2dLoading') : status === 'error' ? t('live2dError') : ''
      const style = `
        .as-live2d-shell{position:fixed;z-index:1200;right:12px;bottom:12px;max-width:calc(100vw - 24px);color:var(--dsw-alias-label-primary);font:inherit;pointer-events:none}
        .as-live2d-widget{box-sizing:border-box;width:192px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:auto;padding:7px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 6px 22px rgb(0 0 0 / .18);pointer-events:auto}
        .as-live2d-header{display:flex;align-items:center;justify-content:space-between;gap:3px;min-height:30px}
        .as-live2d-control{appearance:none;display:inline-flex;align-items:center;justify-content:center;min-width:0;min-height:28px;padding:3px 6px;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;font-size:11px;line-height:1.2;white-space:nowrap;cursor:pointer}
        .as-live2d-control:hover{background:var(--dsw-alias-bg-layer-2)}.as-live2d-control:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
        .as-live2d-move{flex:1;justify-content:flex-start;touch-action:none;cursor:move;color:var(--dsw-alias-label-secondary)}.as-live2d-actions{display:flex;align-items:center;gap:2px}
        .as-live2d-stage{display:flex;align-items:center;justify-content:center;width:100%;height:252px;overflow:hidden}
        .as-live2d-canvas{display:block;width:100%;height:100%;touch-action:pan-y}
        .as-live2d-status{min-height:16px;margin:2px 0 4px;color:var(--dsw-alias-label-secondary);font-size:10px;line-height:1.35;text-align:center}
        .as-live2d-status:empty{display:none}.as-live2d-footer{display:flex;align-items:center;justify-content:center;min-width:0}
        .as-live2d-credit{max-width:100%;margin:5px 0;color:var(--dsw-alias-label-secondary);font-size:10px;line-height:1.35;overflow-wrap:anywhere;text-align:left}
        .as-live2d-credit a{color:var(--dsw-alias-brand-primary)}
        .as-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
        .as-live2d-restore{appearance:none;max-width:calc(100vw - 24px);min-height:38px;padding:7px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 6px 22px rgb(0 0 0 / .18);color:inherit;font:inherit;font-size:12px;cursor:pointer;pointer-events:auto}
        .as-live2d-restore:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
        @media(max-width:480px){.as-live2d-widget{width:132px;padding:5px}.as-live2d-stage{height:184px}.as-live2d-header{gap:2px}.as-live2d-control{padding:3px 4px}.as-live2d-status{font-size:9px}}
        @media(max-height:420px){.as-live2d-stage{height:142px}}
      `

      if (!enabled) return null

      if (!open) return h('div', { className: 'as-live2d-shell', ref: rootRef, style: positionStyle }, [
        h('style', { key: 'style' }, style),
        h('button', { key: 'restore', type: 'button', className: 'as-live2d-restore', onClick: () => setOpen(true), 'aria-label': t('live2dShow') }, t('live2dShow')),
      ])

      return h('div', { className: 'as-live2d-shell', ref: rootRef, style: positionStyle }, [
          h('style', { key: 'style' }, style),
          h('section', { key: 'widget', className: 'as-live2d-widget', role: 'group', 'aria-label': t('live2dTitle') }, [
            h('header', { key: 'header', className: 'as-live2d-header' }, [
              h('span', { key: 'movehint', id: 'as-live2d-move-hint', className: 'as-sr-only' }, t('live2dMoveHint')),
              h('button', { key: 'move', type: 'button', className: 'as-live2d-control as-live2d-move', title: t('live2dMoveHint'), 'aria-label': t('live2dMove'), 'aria-describedby': 'as-live2d-move-hint', 'aria-keyshortcuts': 'ArrowLeft ArrowRight ArrowUp ArrowDown', onKeyDown: nudgePosition, onPointerDown: startDrag, onPointerMove: moveDrag, onPointerUp: endDrag, onPointerCancel: endDrag, onLostPointerCapture: endDrag }, t('live2dMove')),
            h('div', { key: 'actions', className: 'as-live2d-actions' }, [
              h('button', { key: 'hide', type: 'button', className: 'as-live2d-control', title: t('live2dHide'), 'aria-label': t('live2dHide'), onClick: () => setOpen(false) }, t('live2dHide')),
            ]),
          ]),
          h('div', { key: 'stage', className: 'as-live2d-stage' }, h('canvas', { ref: canvasRef, className: 'as-live2d-canvas', width: 356, height: 520, role: 'img', 'aria-label': t('live2dDescription'), onPointerMove: event => rendererRef.current?.updateViewWithMouse?.({ clientX: event.clientX, clientY: event.clientY }), onPointerDown: event => rendererRef.current?.handleMouseTap?.({ clientX: event.clientX, clientY: event.clientY }) })),
          h('p', { key: 'status', className: 'as-live2d-status', role: 'status', 'aria-live': 'polite' }, statusText),
          status === 'error' ? h('div', { key: 'retry', className: 'as-live2d-footer' }, h('button', { type: 'button', className: 'as-live2d-control', onClick: () => setRetry(value => value + 1) }, t('live2dRetry'))) : null,
          h('footer', { key: 'credit', className: 'as-live2d-footer' }, [
            h('p', { key: 'notice', className: 'as-live2d-credit' }, t('live2dCreditNotice')),
            h('a', { key: 'terms', href: 'https://www.live2d.com/eula/live2d-sample-model-terms_en.html', target: '_blank', rel: 'noopener noreferrer' }, t('live2dTerms')),
          ]),
        ]),
      ])
    }

    function AgentSoulIcon() {
      return h('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, [h('circle', { key: 'a', cx: 12, cy: 12, r: 8 }), h('path', { key: 'b', d: 'M8 14c1.2 1 2.4 1.5 4 1.5s2.8-.5 4-1.5M9 9h.01M15 9h.01' })])
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-agent-soul: locale dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'agent-soul', locale: NS }, props => h(Panel, { ...props, t })))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'agent-soul', order: 6, label: () => t('panel'), locale: NS }, AgentSoulIcon))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'agent-soul-live2d', locale: NS }, props => h(Live2DOverlay, { ...props, t })))
      },
    }
  },
})
