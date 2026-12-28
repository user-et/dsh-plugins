window.__ModuleLoader__.load({
  id: 'dsh-agent-soul',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React
    const { NS, API, MODULE_ALIASES, MODULE_META, LIVE2D_MODEL, LIVE2D_STAGE_TIMEOUT, LIVE2D_NOTICE, PAGES } = AgentSoulClientConstants
    const { createNavigationFeature, createMemoryFeature, createCapabilityFeature, createIdentityFeature, createStateFeature, createMindFeature, createBodyFeature } = AgentSoulClientFeatures

    const ZH = {
      panel: 'Agent Soul', title: 'Agent Soul', subtitle: 'Soul 状态与待处理事项', overview: '总览', identity: '灵性体', state: '以太体', mind: '心智体', star: '星光体', memory: '记忆体', body: '肉身体', settings: '设置', rules: '规则', constraints: '约束', skills: '技能', pageNavigation: '侧边栏导航', overviewSummary: '待审摘要',
      refresh: '刷新状态', loading: '正在读取模块状态…', retry: '重试', loadError: '无法读取 Agent Soul 状态', actionError: '操作失败：', modules: '六模块架构', enabled: '运行中', disabled: '已停用', unavailable: '不可用', energy: '精力', mood: '心情', tone: '当前语气', persistent: '持久存储', yes: '是', no: '否',
      runtimeGroup: '运行核心', runtimeGroupHint: '决定 Agent 当前如何表达和保持状态。', governanceGroup: '治理与记忆', governanceGroupHint: '候选规则与约束需要人工确认；记忆体暂未启用。', deliveryGroup: '能力与载体', deliveryGroupHint: '连接原生能力入口和可视化载体。', moduleSettings: '模块启停', memoryBoundary: '记忆保存已发生的项目背景与进度，不会自动升级为规则或约束。', memoryText: '记忆内容', saveMemory: '保存记忆', revokeMemory: '撤销记忆', noMemory: '当前没有会话记忆。', memoryRevoked: '已撤销',
      identityRole: '身份、人设与表达', identityUnavailable: '身份配置暂不可用。', stateRole: '精力、心情与运行状态', capabilityRole: '原生 Skill；MCP 尚未接入', mindRole: '规则、约束与治理', memoryRole: '会话记忆', bodyRole: 'Live2D 载体与呈现', bodyOverlay: '呈现方式', bodyOverlayValue: '独立 shell.overlay 浮层', bodyModel: '示例模型', bodyModelValue: 'Hiyori · 外部加载，需要网络', bodyConfigNote: '当前可查看呈现方式与模型来源并启停肉身模块；浮层位置、缩放等配置尚未开放。',
      live2dTitle: 'Live2D 形象', live2dMove: '移动 Live2D 形象', live2dPause: '暂停 Live2D', live2dResume: '恢复 Live2D', live2dHide: '隐藏 Live2D', live2dShow: '显示 Live2D', live2dCreditNotice: 'Live2D sample model credit and license notice', live2dLoading: '正在载入 Live2D…', live2dError: 'Live2D 载入失败', live2dRetry: '重试载入',
      sessionEvidence: '会话证据', agentsFiles: 'AGENTS.md 治理文件', concepts: '概念', relations: '关系', noSessionEvidence: '没有可展示的会话证据。', noAgentsFiles: '没有读取到 AGENTS.md。', noConcepts: '没有概念记录。', noGovernanceConstraints: '当前没有约束记录；新的约束仍以 AGENTS.md 为治理真源。', relationExplanation: '关系描述两个概念之间的联系。例如：“文件写入” —受限于→ “工作区路径”。这是用途示例，不是实际记录。', noRelations: '当前没有概念关系记录。', constraintStageNote: '候选不会自动生效；审核通过后写入对应 AGENTS.md 才会生效。', constraintText: '约束内容', constraintPending: '待生效', migrateConstraint: '写入 AGENTS.md',
      candidate: '待审核', active: '已启用', paused: '已暂停', archived: '已归档', review: '审核', approve: '启用', archive: '归档', remove: '删除', cancel: '取消', confirmArchive: '确认归档此项？', confirmRemove: '确认永久删除此项？', markEncoded: '标记已固化', checkRef: '固化检查', titleField: '标题', instruction: '规则内容', keywords: '任务关键词', paths: '路径范围', evidence: '依据', submit: '提交候选', createRule: '提交规则候选', noRules: '当前没有规则。', currentWorkspace: '当前工作区',
      readOnlySkills: '此处只展示 Skill 摘要；Skill 正文由 DSH 原生 Skill 系统管理。', projectSkills: '项目 Skill', newSkill: '新建 Skill', chooseWorkspace: '选择工作区', noWorkspaces: '没有已注册工作区。', noProjectSkills: '没有项目 Skill。', skillName: 'Skill 名称', skillContent: 'Skill 内容', saveSkill: '保存 Skill', editSkill: '编辑', deleteSkill: '删除', chooseScope: '展示范围', global: '全局', workspace: '工作区', noSkills: '此范围没有 Skill。', mcpPlaceholder: 'MCP 能力尚未接入此模块。',
      evidenceOccurrences: '次来源', deleteEvidence: '删除整组', confirmEvidenceDelete: '确定删除这组证据？', evidenceSources: '来源记录', sourceMissing: '来源缺失', session: '会话', count: '条', page: '页', previous: '上一页', next: '下一页', sourceEvidenceDeleted: '来源证据已删除',
    }
    const EN = Object.fromEntries(Object.keys(ZH).map(key => [key, key]))

    const CSS = `
.as-root{height:100%;min-height:0;overflow:hidden;display:flex;flex-direction:column;color:var(--ui-text)}
.as-header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid var(--ui-border)}
.as-header h1{margin:0;font-size:18px}.as-header p{margin:3px 0 0;color:var(--ui-text-dim);font-size:12px}
.as-panel-content{flex:1;min-height:0;overflow-y:auto;padding:18px}
.as-wrap{display:grid;grid-template-columns:96px minmax(0,1fr);column-gap:14px;min-width:0}
.as-sidebar-nav{width:96px;flex:0 0 auto;display:flex;flex-direction:column;gap:2px;padding:16px 10px 16px 0;border-right:1px solid var(--ui-border)}
.as-nav-item{font-size:11px;color:var(--ui-text-dim);padding:5px 8px;border:0;border-radius:6px;background:transparent;text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .15s ease,color .15s ease}
.as-nav-item:hover{background:var(--ui-surface-2);color:var(--ui-text)}
.as-nav-item[aria-current="location"]{background:color-mix(in srgb,var(--ui-brand) 9%,transparent);color:var(--ui-brand);font-weight:600}
.as-content{min-width:0;padding-top:2px}.as-content h2{margin:0 0 12px;font-size:16px}.as-section{margin:0 0 16px;padding:14px;border:1px solid var(--ui-border);border-radius:8px}.as-section h3{margin:0 0 8px;font-size:14px}
.as-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}.as-module,.as-row,.as-memory-record{min-width:0;padding:10px;border:1px solid var(--ui-border);border-radius:7px;background:var(--ui-bg)}.as-note,.as-meta{display:block;margin:5px 0 0;color:var(--ui-text-dim);font-size:12px;line-height:1.55}.as-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.as-button{min-height:30px;padding:6px 10px;border:1px solid var(--ui-border);border-radius:6px;background:var(--ui-surface-2);color:var(--ui-text);font:inherit;font-size:12px;cursor:pointer}.as-button:disabled{opacity:.55;cursor:not-allowed}.as-button-secondary{background:transparent}.as-button-danger{color:var(--ui-danger,var(--ui-text))}.as-error{color:var(--ui-danger,var(--ui-text))}
 .as-form{display:grid;gap:10px;margin:10px 0}.as-field{display:grid;gap:5px;min-width:0;color:var(--ui-text-dim);font-size:12px}.as-field input,.as-field textarea,.as-field select{box-sizing:border-box;width:100%;min-width:0;padding:8px 9px;border:1px solid var(--ui-border);border-radius:4px;color:var(--ui-text);background:var(--ui-bg);font:inherit;font-size:13px}.as-field textarea{min-height:72px;resize:vertical}.as-memory-list{display:grid;gap:8px;padding:0;list-style:none}.as-memory-record p{white-space:pre-wrap}.as-confirm{padding:8px;border:1px solid var(--ui-border);border-radius:6px}.as-live2d-credit{font-size:10px;color:var(--ui-text-dim)}.as-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
 .as-form{display:grid;gap:10px;margin:10px 0}.as-field{display:grid;gap:5px;min-width:0;color:var(--ui-text-dim);font-size:12px}.as-field input,.as-field textarea,.as-field select{box-sizing:border-box;width:100%;min-width:0;padding:8px 9px;border:1px solid var(--ui-border);border-radius:4px;color:var(--ui-text);background:var(--ui-bg);font:inherit;font-size:13px}.as-field textarea{min-height:72px;resize:vertical}.as-memory-list{display:grid;gap:8px;padding:0;list-style:none}.as-memory-record p{white-space:pre-wrap}.as-confirm{padding:8px;border:1px solid var(--ui-border);border-radius:6px}.as-page-heading,.as-section-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.as-eyebrow{color:var(--ui-text-dim);font-size:10px;letter-spacing:.06em;text-transform:uppercase}.as-badge{display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border-radius:999px;background:var(--ui-surface-2);color:var(--ui-text-dim);font-size:10px;white-space:nowrap}.as-badge-pending{background:#fff7ed;color:var(--ui-warn)}.as-subnav{display:flex;gap:2px;overflow-x:auto;margin:0 0 12px;padding-bottom:4px;border-bottom:1px solid var(--ui-border)}.as-tab{border:0;border-radius:6px;padding:5px 8px;background:transparent;color:var(--ui-text-dim);font-size:11px;white-space:nowrap}.as-tab:hover{background:var(--ui-surface-2);color:var(--ui-text)}.as-tab.active{background:color-mix(in srgb,var(--ui-brand) 10%,transparent);color:var(--ui-brand);font-weight:600}.as-mind-panel{display:none}.as-mind-panel.active{display:block}.as-live2d-credit{font-size:10px;color:var(--ui-text-dim)}.as-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-height:420px) and (min-width:761px){.as-wrap{grid-template-columns:84px minmax(0,1fr)}.as-sidebar-nav{width:84px;padding-right:8px}.as-nav-item{font-size:10px;padding:4px 7px}}
@media(max-width:760px){.as-wrap{display:block}.as-sidebar-nav{width:auto;flex-direction:row;overflow-x:auto;padding:6px 0;border-right:0;border-bottom:1px solid var(--ui-border)}.as-nav-item{flex:0 0 auto}.as-content{padding-top:14px}}
@media(prefers-reduced-motion:reduce){.as-nav-item{transition:none}}
`

    const pageEntries = PAGES.map(id => ({ id, label: id === 'star' ? 'skills' : id }))
    const moduleKeys = MODULE_META.map(([id]) => id)
    const moduleApiId = id => MODULE_ALIASES[id] || id
    const finiteText = (value, max) => typeof value === 'string' ? value.slice(0, max) : ''
    const formatDate = value => typeof value === 'string' ? value : ''

    function makeRequest() {
      return async (path, options = {}) => {
        const response = await fetch(path, { ...options, credentials: 'same-origin', signal: options.signal || new AbortController().signal })
        if (!response.ok) throw new Error(`${response.status} ${response.statusText || ''}`.trim())
        return response.json()
      }
    }

    function Panel({ t }) {
      const [activePage, setActivePage] = useState('overview')
      const [data, setData] = useState(null)
      const [rules, setRules] = useState({ rules: [] })
      const [constraints, setConstraints] = useState({ global: {}, workspaces: [] })
      const [busy, setBusy] = useState(false)
      const [loadError, setLoadError] = useState('')
      const [actionError, setActionError] = useState('')
      const [workspaceFilter, setWorkspaceFilter] = useState('global')
      const [skillWorkspaceId, setSkillWorkspaceId] = useState('global')
      const [constraintScope, setConstraintScope] = useState('global')
      const [constraintWorkspaceId, setConstraintWorkspaceId] = useState('')
      const [evidencePage, setEvidencePage] = useState(0)
      useState(false)
      useState(false)
      const [skillScope, setSkillScope] = useState('global')
      const [contentTab, setContentTab] = useState('overview')
      const [confirm, setConfirm] = useState(null)
      const [projectWorkspaceId, setProjectWorkspaceId] = useState('')
      const [managedSkills, setManagedSkills] = useState([])
      const [skillDraft, setSkillDraft] = useState({ name: '', content: '', file: '' })
      useState({ title: '', instruction: '', evidence: '', keywords: '', paths: '' })
      const [workspaceConstraints, setWorkspaceConstraints] = useState(null)
      const [ruleDraft, setRuleDraft] = useState({ title: '', instruction: '', evidence: '', keywords: '', paths: '' })
      const [constraintDraft, setConstraintDraft] = useState('')
      const request = useCallback(makeRequest(), [])
      const refreshRevision = useRef(0)
      const live2dRevision = useRef(0)

      const refresh = useCallback(async () => {
        const revision = ++refreshRevision.current
        setLoadError('')
        try {
          const [status, ruleState, constraintState] = await Promise.all([
            request(`${API}/status`), request(`${API}/rules/state`), request(`${API}/constraints`),
          ])
          if (revision !== refreshRevision.current) return
          setData(status)
          setRules(ruleState)
          setConstraints(constraintState)
        } catch (error) {
          if (revision === refreshRevision.current) setLoadError(error?.message || t('loadError'))
        }
      }, [request, t])
      useEffect(() => { void refresh() }, [refresh])

      const mutate = useCallback(async (path, body, method = 'POST') => {
        setBusy(true)
        setActionError('')
        try {
          await request(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
          await refresh()
        } catch (error) {
          setActionError(`${t('actionError')} ${error?.message || ''}`)
        } finally { setBusy(false) }
      }, [refresh, request, t])

      const toggleModule = async id => {
        const moduleId = moduleApiId(id)
        const current = Boolean(data?.modules?.[moduleId] ?? data?.modules?.[id])
        const revision = ++live2dRevision.current
        try {
          const result = await request(`${API}/modules/${moduleId}`, { method: 'POST', body: JSON.stringify({ enabled: !current }) })
          setData(previous => ({ ...(previous || {}), ...(result || {}), modules: { ...(previous?.modules || {}), ...(result?.modules || {}), [moduleId]: !current } }))
          if (id === 'body') window.__AgentSoulLive2DEnabled?.(!current)
          await refresh()
          if (revision !== live2dRevision.current && id === 'body') return
        } catch (error) { setActionError(`${t('actionError')} ${error?.message || ''}`) }
      }

      const nav = createNavigationFeature({ h, pages: pageEntries, activePage, onNavigate: page => { setActivePage(page); setContentTab(page) }, t })
      const overview = () => h('section', { className: 'as-content', 'aria-labelledby': 'as-page-heading' }, [
        h('h2', { key: 'heading', id: 'as-page-heading' }, t('overview')),
        h('section', { key: 'summary', className: 'as-section' }, [h('h3', { key: 'title' }, t('overviewSummary')), h('p', { key: 'state', className: 'as-note' }, `${t('energy')} ${data?.emotion?.energy ?? '—'} · ${t('mood')} ${data?.emotion?.mood ?? '—'} · ${t('tone')} ${data?.emotion?.tone ?? '—'}`), h('p', { key: 'persistent', className: 'as-note' }, `${t('persistent')}: ${data?.persistent ? t('yes') : t('no')}`)]),
        h('section', { key: 'modules', className: 'as-section' }, [h('h3', { key: 'title' }, t('modules')), h('div', { key: 'grid', className: 'as-grid' }, moduleKeys.map(id => h('article', { key: id, className: 'as-module' }, [h('strong', { key: 'name' }, t(id)), h('span', { key: 'status', className: 'as-meta' }, data?.modules?.[moduleApiId(id)] === false ? t('disabled') : t('enabled'))])))])
      ])

      const resolvedPage = PAGES.includes(activePage) ? activePage : 'overview'
      const currentPage = resolvedPage === 'overview' ? overview() : resolvedPage === 'settings' ? createCapabilityFeature.settings({ h, data, moduleKeys, moduleApiId, t, busy, toggleModule }) : resolvedPage === 'identity' ? createIdentityFeature({ h, data, t }) : resolvedPage === 'state' ? createStateFeature({ h, data, t }) : resolvedPage === 'mind' ? createMindFeature({ h, useEffect, request, API, data, rules, constraints, workspaceConstraints, setWorkspaceConstraints, ruleDraft, setRuleDraft, constraintDraft, setConstraintDraft, t, busy, mutate, confirm, setConfirm, constraintScope, setConstraintScope, constraintWorkspaceId, setConstraintWorkspaceId, evidencePage, setEvidencePage, contentTab, setContentTab }) : resolvedPage === 'star' ? createCapabilityFeature.skills({ h, useEffect, data, t, busy, request, skillScope, setSkillScope, skillWorkspaceId, setSkillWorkspaceId, projectWorkspaceId, setProjectWorkspaceId, managedSkills, setManagedSkills, skillDraft, setSkillDraft, api: API, setBusy }) : resolvedPage === 'memory' ? createMemoryFeature({ h, t, data }) : createBodyFeature.page({ h, t, data, busy, toggleModule })

      return h('div', { className: 'as-root' }, [
        h('style', { key: 'style' }, CSS),
        h('header', { key: 'header', className: 'as-header' }, [h('div', { key: 'title' }, [h('h1', { key: 'name' }, t('title')), h('p', { key: 'subtitle' }, t('subtitle'))]), h('button', { key: 'refresh', type: 'button', className: 'as-button', 'aria-label': t('refresh'), onClick: () => void refresh() }, t('refresh'))]),
        loadError ? h('p', { key: 'load-error', role: 'alert', className: 'as-error' }, `${t('loadError')}: ${loadError}`) : null,
        actionError ? h('p', { key: 'action-error', role: 'alert', className: 'as-error' }, actionError) : null,
        h('main', { key: 'content', className: 'as-panel-content' }, [h('div', { key: 'wrap', className: 'as-wrap' }, [nav, currentPage])]),
      ])
    }

    function Live2DOverlay({ t }) {
      const [enabled, setEnabled] = useState(null)
      const [visible, setVisible] = useState(true)
      const [status, setStatus] = useState('idle')
      useState(null)
      const [position, setPosition] = useState({ x: 100, y: 120 })
      const stage = useRef(null)
      const canvas = useRef(null)
      const renderer = useRef(null)
      const requestRef = useRef(0)
      const move = (dx, dy) => setPosition(current => ({ x: Math.max(8, current.x + dx), y: Math.max(8, current.y + dy) }))
      useEffect(() => {
        let cancelled = false
        void fetch(`${API}/status`, { credentials: 'same-origin', signal: new AbortController().signal }).then(response => response.json()).then(value => { if (!cancelled) setEnabled(Boolean(value?.modules?.live2d ?? value?.modules?.body)) }).catch(() => { if (!cancelled) setEnabled(false) })
        return () => { cancelled = true }
      }, [])
      useEffect(() => {
        const resize = () => {
          const bounds = stage.current?.getBoundingClientRect?.()
          const width = bounds?.width || stage.current?.offsetWidth || 82
          setPosition(current => ({ x: Math.max(8, Math.min(current.x, window.innerWidth - width - 8)), y: Math.max(8, Math.min(current.y, window.innerHeight - 40)) }))
        }
        resize()
        window.addEventListener('resize', resize)
        return () => window.removeEventListener('resize', resize)
      }, [])
      useEffect(() => {
        if (!enabled || !visible || !canvas.current || status === 'ready') return
        let disposed = false
        const revision = ++requestRef.current
        const instance = AgentSoulLive2DRenderer.createLive2DRenderer({ canvas: canvas.current, model: LIVE2D_MODEL })
        renderer.current = instance
        setStatus('loading')
        const timeout = window.setTimeout(() => { if (!disposed && revision === requestRef.current) { setStatus('error'); instance.destroy?.() } }, LIVE2D_STAGE_TIMEOUT)
        Promise.resolve(instance.initialize?.()).then(() => instance.loadModel?.(LIVE2D_MODEL)).then(() => {
          window.clearTimeout(timeout)
          if (!disposed) setStatus('ready')
          else instance.destroy?.()
        }).catch(() => { window.clearTimeout(timeout); if (!disposed) setStatus('error'); instance.destroy?.() })
        return () => { disposed = true; window.clearTimeout(timeout); instance.destroy?.(); if (renderer.current === instance) renderer.current = null }
      }, [enabled, visible, status])
      if (!enabled) return null
      return h('div', { className: 'as-live2d', ref: stage, style: { position: 'fixed', left: `${position.x}px`, top: `${position.y}px`, zIndex: 1000 }, role: 'group', 'aria-label': t('live2dTitle') }, [
        h('canvas', { key: 'canvas', ref: canvas, role: 'img', 'aria-label': t('live2dTitle') }),
        h('button', { key: 'move', type: 'button', 'aria-label': t('live2dMove'), 'aria-describedby': 'as-live2d-move-hint', onKeyDown: event => { const directions = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }; if (directions[event.key]) { event.preventDefault(); move(...directions[event.key]) } } }, t('live2dMove')),
        h('span', { key: 'hint', id: 'as-live2d-move-hint', className: 'as-sr-only' }, t('live2dMove')),
        h('button', { key: 'visibility', type: 'button', 'aria-label': t(visible ? 'live2dHide' : 'live2dShow'), onClick: () => { setVisible(value => !value); setStatus('idle') } }, t(visible ? 'live2dHide' : 'live2dShow')),
        status === 'error' ? h('button', { key: 'retry', type: 'button', onClick: () => setStatus('idle') }, t('live2dRetry')) : null,
        h('p', { key: 'credit', className: 'as-live2d-credit' }, t('live2dCreditNotice')),
      ])
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-agent-soul: locale dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'agent-soul', locale: NS }, props => h(Panel, { ...props, t })))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'agent-soul', order: 6, label: () => t('panel'), locale: NS }, props => h('svg', {
          width: props?.size || 24,
          height: props?.size || 24,
          viewBox: '0 0 36 36',
          fill: 'none',
          role: 'img',
          'aria-hidden': true,
          focusable: false,
        }, [
          h('path', { key: 'hex', d: 'M18 5.5 29 12v12L18 30.5 7 24V12L18 5.5Z', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linejoin': 'round' }),
          h('circle', { key: 'core', cx: 18, cy: 18, r: 5, fill: 'currentColor', opacity: .9 }),
          h('path', { key: 'rays', d: 'M18 7v6m9.5 0-5.2 3M27.5 23l-5.2-3M18 29v-6m-9.5 0 5.2-3M8.5 13l5.2 3', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', opacity: .72 }),
        ])))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'agent-soul-live2d', locale: NS }, props => h(Live2DOverlay, { ...props, t })))
      },
    }
  },
})
