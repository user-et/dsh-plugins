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
    const TABS = ['overview', 'settings', 'rules', 'skills']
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
       panel: 'Agent Soul', title: 'Agent Soul', subtitle: 'Soul 状态与待处理事项', overview: '总览', settings: '设置', rules: '治理链', constraints: '约束', skills: '技能',
      refresh: '刷新状态', loading: '正在读取模块状态…', retry: '重试', loadError: '无法读取 Agent Soul 状态', actionError: '操作失败：',
      modules: '六模块架构', identity: '灵性体', emotion: '以太体', rulesModule: '心智体 / 规则', constraintsModule: '心智体 / 约束', skillsModule: '星光体 / 技能', memoryModule: '记忆体 / 未实现', live2dModule: '肉身体 / Live2D',
      identityRole: '身份、人设与表达', stateRole: '精力、心情与运行状态', capabilityRole: '原生 Skill / MCP 能力', mindRole: '规则、约束与治理', memoryRole: '会话记忆（尚未实现）', bodyRole: 'Live2D 载体与呈现',
      runtimeGroup: '运行核心', runtimeGroupHint: '决定 Agent 当前如何表达和保持状态。', governanceGroup: '治理与记忆', governanceGroupHint: '候选规则与约束需要人工确认；记忆体暂未启用。', deliveryGroup: '能力与载体', deliveryGroupHint: '连接原生能力入口和可视化载体。',
      moduleSettings: '模块启停', soulState: '当前状态', reviewQueue: '待你确认', ruleSummary: '规则概况', constraintSummary: '约束概况', noPending: '当前没有待确认事项。', workspacePending: '工作区待审核约束', openRules: '查看全部规则', openConstraints: '查看全部约束', review: '审核',
      enabled: '运行中', disabled: '已停用', unavailable: '不可用', energy: '精力', mood: '心情', tone: '当前语气', persistent: '持久存储', yes: '是', no: '否',
      candidate: '待审核', active: '已启用', paused: '已暂停', archived: '已归档', migrateConstraint: '写入 AGENTS.md', count: '条', global: '全局', workspace: '工作区', currentWorkspace: '当前工作区',
        governanceChain: '治理链', sessionEvidence: '会话证据', agentsFiles: 'AGENTS.md 治理文件', concepts: '从约束提炼的概念 / 规则', relations: '关系', noSessionEvidence: '没有可展示的会话证据。', noAgentsFiles: '没有读取到 AGENTS.md。', noConcepts: '没有概念或关系记录。', documentGlobal: '全局 AGENTS.md', documentWorkspace: '工作区 AGENTS.md', saveDocument: '保存 AGENTS.md', page: '页', previous: '上一页', next: '下一页', legacyConstraints: '兼容约束记忆',
       createRule: '提交规则候选', ruleTitle: '标题', instruction: '规则内容', keywords: '任务关键词（逗号分隔）', paths: '路径范围（逗号分隔）', evidence: '依据',
      submit: '提交候选', approve: '启用', pause: '暂停', archive: '归档', remove: '删除', markEncoded: '标记已固化', checkRef: '固化检查引用', noRules: '没有规则记录。',
      encoded: '已固化', severity: '严重度', mode: '模式', globalConstraints: '全局约束', workspaceConstraints: '工作区约束', noConstraints: '没有约束记录。',
      proposeConstraint: '提交约束候选', constraintText: '约束内容', scope: '范围', chooseWorkspace: '选择工作区', noWorkspaces: '没有可用工作区。',
      noSkills: '此范围没有可展示的 Skill。', globalSkills: '全局 Skill', chooseScope: '查看范围', readOnlySkills: 'Skill 摘要只读；项目文件可在下方管理。',
      projectSkills: '项目 Skills', noProjectSkills: '此工作区没有项目 Skill。', newSkill: '新建 Skill', editSkill: '编辑', skillName: '文件名', skillContent: 'Skill 内容', saveSkill: '保存', deleteSkill: '删除', confirmSkillDelete: '删除此项目 Skill？',
       source: '来源', unknown: '未知', status: '状态', cancel: '取消', success: '操作已完成。', ruleEvidence: '规则证据', session: '会话', documentPath: '文件路径', truncated: '内容已截断',
      live2dTitle: 'Hiyori Momose', live2dDescription: 'Live2D 角色 Hiyori Momose', live2dMove: '移动', live2dMoveHint: '使用方向键移动角色', live2dHide: '隐藏', live2dShow: '显示 Hiyori', live2dLoading: '正在载入角色…', live2dError: '角色载入失败。', live2dRetry: '重试', live2dCreditNotice: '本内容使用的示例素材归 Live2D Inc. 所有并受其版权保护。示例素材依照 Live2D Inc. 制定的条款和条件使用。本内容本身由作者自行决定创作。', live2dTerms: '模型使用条款',
    }
    const EN = {
       panel: 'Agent Soul', title: 'Agent Soul', subtitle: 'Soul status and items needing review', overview: 'Overview', settings: 'Settings', rules: 'Governance chain', constraints: 'Constraints', skills: 'Skills',
      refresh: 'Refresh status', loading: 'Loading module status…', retry: 'Retry', loadError: 'Could not load Agent Soul status', actionError: 'Action failed: ',
      modules: 'Six-module architecture', identity: 'Soul / identity', emotion: 'Ether / state', rulesModule: 'Mind / rules', constraintsModule: 'Mind / constraints', skillsModule: 'Capability / skills', memoryModule: 'Memory / not implemented', live2dModule: 'Body / Live2D',
      identityRole: 'Identity, persona and expression', stateRole: 'Energy, mood and runtime state', capabilityRole: 'Native Skill / MCP capability', mindRole: 'Rules, constraints and governance', memoryRole: 'Session memory (not implemented)', bodyRole: 'Live2D carrier and presentation',
      runtimeGroup: 'Runtime core', runtimeGroupHint: 'Controls how the Agent expresses itself and maintains state.', governanceGroup: 'Governance and memory', governanceGroupHint: 'Rules and constraints remain subject to human review; memory is not implemented.', deliveryGroup: 'Capability and body', deliveryGroupHint: 'Connects native capability entry points and the visual carrier.',
      moduleSettings: 'Module switches', soulState: 'Current state', reviewQueue: 'Needs your review', ruleSummary: 'Rules summary', constraintSummary: 'Constraints summary', noPending: 'Nothing needs your review.', workspacePending: 'Workspace constraints pending review', openRules: 'View all rules', openConstraints: 'View all constraints', review: 'Review',
      enabled: 'Running', disabled: 'Disabled', unavailable: 'Unavailable', energy: 'Energy', mood: 'Mood', tone: 'Current tone', persistent: 'Persistent storage', yes: 'Yes', no: 'No',
      candidate: 'Candidates', active: 'Active', paused: 'Paused', archived: 'Archived', migrateConstraint: 'Write to AGENTS.md', count: 'items', global: 'Global', workspace: 'Workspace', currentWorkspace: 'Current workspace',
        governanceChain: 'Governance chain', sessionEvidence: 'Session evidence', agentsFiles: 'AGENTS.md governance files', concepts: 'Concepts / rules derived from constraints', relations: 'Relations', noSessionEvidence: 'No session evidence to show.', noAgentsFiles: 'No AGENTS.md files were read.', noConcepts: 'No concepts or relations recorded.', documentGlobal: 'Global AGENTS.md', documentWorkspace: 'Workspace AGENTS.md', saveDocument: 'Save AGENTS.md', page: 'Page', previous: 'Previous', next: 'Next', legacyConstraints: 'Compatible constraint memory',
       createRule: 'Propose a rule', ruleTitle: 'Title', instruction: 'Rule content', keywords: 'Task keywords (comma separated)', paths: 'Path scope (comma separated)', evidence: 'Evidence',
      submit: 'Submit candidate', approve: 'Enable', pause: 'Pause', archive: 'Archive', remove: 'Delete', markEncoded: 'Mark encoded', checkRef: 'Enforcing check reference', noRules: 'No rule records.',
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
      const [contentTab, setContentTab] = useState('overview')
      const [contentVisible, setContentVisible] = useState(true)
      const [managedWorkspaceId, setManagedWorkspaceId] = useState('')
      const [managedSkills, setManagedSkills] = useState([])
      const [managedSkill, setManagedSkill] = useState(null)
      const [managedSkillName, setManagedSkillName] = useState('')
      const [managedSkillDraft, setManagedSkillDraft] = useState('')
      const [managedSkillsLoading, setManagedSkillsLoading] = useState(false)
      const [openSettingsGroups, setOpenSettingsGroups] = useState({ runtime: true, governance: true, delivery: true })
      const controllers = useRef(new Set())
      const encodingRefs = useRef({})
      const tabsRef = useRef(null)
      const underlineRef = useRef(null)
      const contentTimer = useRef(null)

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
        if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % TABS.length
        else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + TABS.length) % TABS.length
        else if (event.key === 'Home') nextIndex = 0
        else if (event.key === 'End') nextIndex = TABS.length - 1
        else return
        event.preventDefault()
        const next = TABS[nextIndex]
        tabsRef.current?.querySelector(`[data-tab-key="${next}"]`)?.focus()
        selectTab(next)
      }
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

      const button = (label, action, icon = 'plus') => h('button', { type: 'button', className: 'as-button', disabled: busy, onClick: action, 'aria-label': label, title: label }, [h(Icon, { key: 'i', name: icon }), h('span', { key: 't' }, label)])
      const statuses = data?.modules || {}
      const limited = (value, max = 1000) => typeof value === 'string' ? value.slice(0, max) : ''
      const conceptsById = new Map((data?.governance?.concepts || []).map(concept => [concept.id, concept.label]))
      const reviewEntityActions = (kind, item) => {
        const path = `${API}/rules/${kind}/${encodeURIComponent(item.id)}/status`
        if (item.status === 'candidate') return [
          button(t('approve'), () => void mutate(path, { status: 'active' }), 'check'),
          button(t('archive'), () => void mutate(path, { status: 'archived' }), 'archive'),
        ]
        return []
      }
       const ruleRecords = rules?.rules || []
        const constraintGroups = constraints?.workspaces || data?.constraints?.workspaces || []
       const globalConstraintGroups = constraints?.global || {}
       const pendingRules = ruleRecords.filter(item => item.status === 'candidate')
       const pendingConstraints = globalConstraintGroups.candidate || []
       const workspacePendingCount = constraintGroups.reduce((sum, item) => sum + (Number(item.candidate) || 0), 0)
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
        if (contentTab !== 'skills' || !managedWorkspaceId) return
        const controller = new AbortController()
        controllers.current.add(controller)
        setManagedSkillsLoading(true)
        request(`${API}/skills?workspaceId=${encodeURIComponent(managedWorkspaceId)}`, { signal: controller.signal })
          .then(result => setManagedSkills(result.skills || []))
          .catch(cause => { if (cause?.name !== 'AbortError') setError(`${t('actionError')}${cause.message}`) })
          .finally(() => { controllers.current.delete(controller); setManagedSkillsLoading(false) })
        return () => { controller.abort(); controllers.current.delete(controller) }
      }, [contentTab, managedWorkspaceId, data?.constraints?.workspaces, request, t])

      useEffect(() => {
        const tablist = tabsRef.current
        const underline = underlineRef.current
        if (!tablist || !underline) return
        const update = () => {
          const active = tablist.querySelector(`[data-tab-key="${tab}"]`)
          if (!active) return
          const width = active.offsetWidth * 0.62
          underline.style.width = `${width}px`
          underline.style.left = `${active.offsetLeft + (active.offsetWidth - width) / 2}px`
        }
        const schedule = window.requestAnimationFrame || (callback => setTimeout(callback, 0))
        const cancel = window.cancelAnimationFrame || clearTimeout
        const frame = schedule(update)
        window.addEventListener('resize', update)
        return () => {
          cancel(frame)
          window.removeEventListener('resize', update)
        }
      }, [tab, t])

      return h('main', { className: 'as-root' }, [
        h('style', { key: 'style' }, `
          .as-root{--ui-text:var(--dsw-alias-label-primary);--ui-text-dim:var(--dsw-alias-label-secondary);--ui-bg:var(--dsw-alias-bg-base);--ui-border:var(--dsw-alias-border-l1);--ui-brand:var(--dsw-alias-brand-primary);box-sizing:border-box;height:100%;min-height:0;overflow-y:auto;padding:24px 28px;color:var(--ui-text);background:var(--ui-bg);font:inherit;font-size:13px;line-height:1.5}
          .as-wrap{width:min(100%,1120px);margin:0 auto}.as-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:2px 0 18px;border-bottom:1px solid var(--ui-border)}.as-head h1{margin:0;font-size:20px;line-height:1.3;font-weight:650}.as-sub{margin:4px 0 0;color:var(--ui-text-dim);font-size:12px}
          .as-button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:34px;padding:6px 11px;border:1px solid var(--ui-border);border-radius:6px;color:var(--ui-text);background:var(--dsw-alias-bg-layer-1);font:inherit;font-size:12px;cursor:pointer;transition:background .16s ease,border-color .16s ease,opacity .16s ease}.as-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2)}.as-button:disabled{opacity:.55;cursor:default}.as-button:focus-visible,.as-tab:focus-visible,.as-segment-btn:focus-visible,.as-field input:focus-visible,.as-field textarea:focus-visible,.as-field select:focus-visible{outline:2px solid var(--ui-brand);outline-offset:2px}
          .as-tabs{position:relative;display:flex;gap:6px;padding:10px 12px 16px;margin:14px 0 18px;overflow-x:auto;scrollbar-width:thin;border-bottom:1px solid color-mix(in srgb,var(--ui-border) 70%,transparent)}.as-tab{appearance:none;flex:0 0 auto;border:0;background:transparent;color:var(--ui-text-dim);font:inherit;font-size:13px;font-weight:500;padding:6px 14px;cursor:pointer;transition:color .2s ease,transform .12s ease;white-space:nowrap}.as-tab:hover{color:var(--ui-text)}.as-tab[aria-selected=true]{color:var(--ui-text);font-weight:600}.as-tab:active{transform:scale(.95)}.as-underline{position:absolute;bottom:6px;left:0;width:0;height:3px;border-radius:2px;background:var(--ui-brand);transition:left .28s cubic-bezier(.2,.8,.25,1),width .28s cubic-bezier(.2,.8,.25,1);pointer-events:none}
          .as-panel-content{padding:4px 6px;opacity:0;transform:translateY(6px);transition:opacity .24s,transform .24s}.as-panel-content.show{opacity:1;transform:none}.as-panel-content h2{margin:0 0 12px;font-size:15px;line-height:1.4;font-weight:600}.as-error{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;margin:0 0 12px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 32%,transparent);border-radius:6px;color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,var(--ui-bg))}.as-note{margin:10px 0;color:var(--ui-text-dim);font-size:12px}.as-panel-content>[role=status]{margin:14px 0;color:var(--ui-text-dim)}
          .as-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;border:0;overflow:visible}.as-module{min-width:0;min-height:86px;padding:14px 15px;border:1px solid var(--ui-border);border-radius:6px;background:var(--dsw-alias-bg-layer-1)}.as-module strong{display:block;font-size:13px;font-weight:600}.as-status{display:inline-block;margin-top:6px;color:var(--ui-text-dim);font-size:12px}.as-module-control{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px}.as-switch{appearance:none;position:relative;flex:0 0 44px;width:44px;height:26px;padding:0;border:1px solid var(--ui-border);border-radius:13px;background:color-mix(in srgb,var(--ui-text) 18%,var(--ui-bg));cursor:pointer;transition:background-color .2s ease,border-color .2s ease}.as-switch::after{content:'';position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:var(--ui-text-dim);transition:transform .3s cubic-bezier(.2,.8,.2,1),background-color .2s ease}.as-switch.on{border-color:var(--ui-brand);background:var(--ui-brand)}.as-switch.on::after{transform:translateX(18px);background:var(--ui-bg)}.as-switch:focus-visible{outline:2px solid var(--ui-brand);outline-offset:2px}.as-switch:disabled{cursor:default;opacity:.55}
          .as-overview{display:grid;gap:24px}.as-overview-section{min-width:0}.as-overview-section h2,.as-section h2{margin:0 0 11px;font-size:15px;line-height:1.4;font-weight:600}.as-overview-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}.as-stat{min-width:0;padding:11px 12px;border-left:2px solid var(--ui-border);background:var(--dsw-alias-bg-layer-1)}.as-stat span{display:block;color:var(--ui-text-dim);font-size:11px}.as-stat strong{display:block;margin-top:3px;font-size:13px;font-weight:600;overflow-wrap:anywhere}.as-storage{display:flex;align-items:center;gap:18px;margin-top:9px;padding:9px 1px;border-top:1px solid var(--ui-border);border-bottom:1px solid var(--ui-border)}.as-storage-label{flex:0 0 auto;color:var(--ui-text-dim);font-size:11px}.as-storage-item{display:flex;align-items:center;gap:6px;color:var(--ui-text-dim);font-size:11px}.as-storage-item strong{color:var(--ui-text);font-weight:600}.as-section-head{display:flex;align-items:center;gap:8px}.as-section-head h2{margin:0}.as-review-count{display:inline-flex;justify-content:center;align-items:center;min-width:22px;height:22px;padding:0 5px;box-sizing:border-box;border-radius:11px;color:var(--ui-text);background:var(--dsw-alias-bg-layer-2);font-size:11px}.as-review-row{align-items:center}.as-status-on{color:var(--dsw-alias-state-success-primary)}
           .as-section{margin:4px 0 18px}.as-list{border-top:1px solid var(--ui-border)}.as-row{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:14px 2px;border-bottom:1px solid var(--ui-border)}.as-main{min-width:0;flex:1}.as-main strong{display:block;font-weight:600}.as-text{white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0;color:var(--ui-text-dim);max-width:80ch}.as-meta{font-size:11px;color:var(--ui-text-dim)}.as-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end}.as-actions .as-button{min-height:30px;font-size:11px}.as-pagination{display:flex;align-items:center;justify-content:flex-end;gap:5px;padding:10px 0}.as-pagination button{display:inline-grid;place-items:center;min-width:30px;height:30px;padding:0 7px;border:1px solid var(--ui-border);border-radius:5px;background:var(--dsw-alias-bg-layer-1);color:var(--ui-text);font:inherit;font-size:12px}.as-pagination button[aria-current=page]{border-color:var(--ui-brand);color:var(--ui-brand)}.as-pagination button:disabled{opacity:.5}.as-pagination button:focus-visible{outline:2px solid var(--ui-brand);outline-offset:2px}
           .as-architecture{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}.as-architecture .as-module{min-height:112px;padding:12px;background:var(--dsw-alias-bg-layer-1)}.as-module-role{display:block;margin-top:7px;color:var(--ui-text-dim);font-size:11px;line-height:1.45}.as-module[data-unavailable=true]{opacity:.72}.as-accordion{border:1px solid var(--ui-border);border-radius:8px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}.as-accordion+.as-accordion{margin-top:10px}.as-accordion-trigger{display:flex;width:100%;align-items:center;justify-content:space-between;gap:12px;padding:13px 15px;border:0;background:color-mix(in srgb,var(--ui-text) 4%,transparent);color:var(--ui-text);text-align:left;font:inherit;font-weight:600;cursor:pointer;backdrop-filter:blur(12px) saturate(135%);transition:background .2s ease}.as-accordion-trigger:hover{background:color-mix(in srgb,var(--ui-text) 8%,transparent)}.as-accordion-trigger:focus-visible{outline:2px solid var(--ui-brand);outline-offset:-2px}.as-accordion-icon{font-size:16px;color:var(--ui-text-dim);transition:transform .2s ease}.as-accordion-trigger[aria-expanded=true] .as-accordion-icon{transform:rotate(180deg)}.as-accordion-hint{display:block;margin-top:2px;color:var(--ui-text-dim);font-size:11px;font-weight:400}.as-accordion-body{padding:12px 15px 15px;background:var(--dsw-alias-bg-layer-1)}.as-accordion-body[hidden]{display:none}.as-accordion-body .as-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
          .as-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:15px;margin:0 0 16px;border:1px solid var(--ui-border);border-radius:6px;background:var(--dsw-alias-bg-layer-1)}.as-field{display:grid;gap:5px;min-width:0;color:var(--ui-text-dim);font-size:12px}.as-field input,.as-field textarea,.as-field select{box-sizing:border-box;width:100%;min-width:0;padding:8px 9px;border:1px solid var(--ui-border);border-radius:4px;color:var(--ui-text);background:var(--ui-bg);font:inherit;font-size:13px}.as-field textarea{min-height:72px;resize:vertical}.as-wide{grid-column:1/-1}.as-form .as-wide{display:flex;justify-content:flex-start}
          .as-segment{display:inline-flex;gap:2px;padding:3px;margin:0 0 12px;border:1px solid var(--ui-border);border-radius:6px;background:var(--dsw-alias-bg-layer-1)}.as-segment-btn{min-height:30px;padding:5px 12px;border:0;border-radius:4px;color:var(--ui-text-dim);background:transparent;font:inherit;font-size:12px;cursor:pointer}.as-segment-btn[aria-pressed=true]{color:var(--ui-text);background:var(--dsw-alias-bg-layer-2);font-weight:600}.as-skill-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}.as-skill{min-width:0;padding:12px;border:1px solid var(--ui-border);border-radius:6px;background:var(--dsw-alias-bg-layer-1)}.as-skill strong{display:block;overflow-wrap:anywhere;font-size:13px}.as-skill-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.as-skill-editor{margin-top:14px}.as-skill-editor textarea{min-height:260px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.5;white-space:pre}
          @media(max-width:850px){.as-root{padding:20px}.as-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.as-overview-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
          @media(max-width:560px){.as-root{padding:14px}.as-head{align-items:center}.as-tabs{gap:4px;padding:7px 10px 13px}.as-tab{font-size:12px;padding:5px 11px}.as-underline{bottom:5px;height:2.5px}.as-grid,.as-overview-stats,.as-skill-list{grid-template-columns:1fr}.as-form{grid-template-columns:1fr;padding:12px}.as-wide{grid-column:auto}.as-row{flex-direction:column}.as-actions{justify-content:flex-start}.as-storage{align-items:flex-start;flex-direction:column;gap:8px}}
           @media(prefers-reduced-motion:reduce){.as-switch,.as-switch::after{transition:none}}
           @media(max-width:760px){.as-root{padding:18px 16px}.as-architecture{grid-template-columns:repeat(2,minmax(0,1fr))}.as-accordion-body .as-grid{grid-template-columns:1fr}.as-overview-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.as-storage{align-items:flex-start;flex-direction:column;gap:6px}}
           @media(max-height:420px){.as-root{padding:12px 16px}.as-tabs{padding:7px 10px 13px;gap:4px}.as-tab{font-size:12px;padding:5px 11px}.as-underline{bottom:5px;height:2.5px}.as-panel-content{padding:2px 4px}.as-panel-content h2{font-size:13px}.as-note{font-size:11px;line-height:1.55}}
          @media(prefers-reduced-motion:reduce){.as-tab,.as-underline,.as-panel-content,.as-button{transition:none}}
        `),
        h('div', { key: 'wrap', className: 'as-wrap' }, [
          h('header', { key: 'head', className: 'as-head' }, [h('div', { key: 'title' }, [h('h1', { key: 'h' }, t('title')), h('p', { key: 'sub', className: 'as-sub' }, t('subtitle'))]), button(t('refresh'), refresh, 'refresh')]),
          h('nav', { key: 'tabs', ref: tabsRef, className: 'as-tabs', role: 'tablist', 'aria-label': t('title') }, [TABS.map((key, index) => h('button', { key, id: `as-tab-${key}`, type: 'button', role: 'tab', 'data-tab-key': key, 'aria-controls': 'as-panel', 'aria-selected': tab === key, tabIndex: tab === key ? 0 : -1, className: 'as-tab', onClick: () => selectTab(key), onKeyDown: event => handleTabKey(event, index) }, t(key))), h('span', { key: 'underline', ref: underlineRef, className: 'as-underline', 'aria-hidden': true })]),
          h('div', { key: 'content', id: 'as-panel', role: 'tabpanel', tabIndex: 0, 'aria-labelledby': `as-tab-${tab}`, className: contentVisible ? 'as-panel-content show' : 'as-panel-content' }, [
          error ? h('div', { key: 'error', className: 'as-error', role: 'alert' }, [error, button(t('retry'), refresh, 'refresh')]) : null,
          notice ? h('div', { key: 'notice', role: 'status', className: 'as-note' }, notice) : null,
          !data && !error ? h('p', { key: 'loading', role: 'status' }, t('loading')) : null,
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
            h('section', { key: 'review', className: 'as-overview-section', 'aria-label': t('reviewQueue') }, [
              h('div', { key: 'section-head', className: 'as-section-head' }, [h('h2', { key: 'heading' }, t('reviewQueue')), h('strong', { key: 'count', className: 'as-review-count' }, pendingRules.length + pendingConstraints.length + workspacePendingCount)]),
              pendingRules.length || pendingConstraints.length || workspacePendingCount ? h('div', { key: 'queue', className: 'as-list' }, [
                ...pendingRules.slice(0, 8).map(rule => h('article', { key: `rule-${rule.id}`, className: 'as-row as-review-row' }, [h('div', { key: 'main', className: 'as-main' }, [h('strong', { key: 'title' }, limited(rule.title, 200)), h('p', { key: 'text', className: 'as-text' }, limited(rule.instruction, 600)), h('span', { key: 'meta', className: 'as-meta' }, t('rules'))]), h('div', { key: 'actions', className: 'as-actions' }, button(t('approve'), () => void mutate(`${API}/rules/${encodeURIComponent(rule.id)}/status`, { status: 'active' })))])),
                ...pendingConstraints.slice(0, 8).map(item => h('article', { key: `constraint-${item.id}`, className: 'as-row as-review-row' }, [h('div', { key: 'main', className: 'as-main' }, [h('strong', { key: 'title' }, t('constraints')), h('p', { key: 'text', className: 'as-text' }, limited(item.text, 600)), h('span', { key: 'meta', className: 'as-meta' }, t('global'))]), h('div', { key: 'actions', className: 'as-actions' }, button(t('migrateConstraint'), () => void mutate(`${API}/constraints`, { scope: 'global', action: 'approve', id: item.id })))])),
                ...constraintGroups.filter(item => Number(item.candidate) > 0).map(item => h('article', { key: `workspace-${item.id}`, className: 'as-row as-review-row' }, [h('div', { key: 'main', className: 'as-main' }, [h('strong', { key: 'title' }, t('workspacePending')), h('span', { key: 'meta', className: 'as-meta' }, `${item.title} · ${item.candidate} ${t('count')}`)]), button(t('review'), () => { setConstraintScope('workspace'); setWorkspaceId(item.id); selectTab('rules') })])),
              ]) : h('p', { key: 'empty', className: 'as-note' }, t('noPending')),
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
           contentTab === 'rules' ? h('section', { key: 'rules', className: 'as-section' }, [
             h('h2', { key: 'heading' }, t('governanceChain')),
             h('section', { key: 'sessions', className: 'as-section' }, [
               h('h3', { key: 'heading' }, t('sessionEvidence')),
                data.governance?.sessions?.length ? h('div', { key: 'list', className: 'as-list' }, visibleEvidence.map((item, index) => h('article', { key: `${item.source}-${evidencePage}-${index}`, className: 'as-row' }, [
                  h('div', { key: 'main', className: 'as-main' }, [h('strong', { key: 'title' }, limited(item.title, 200)), h('p', { key: 'text', className: 'as-text' }, limited(item.text, 1_000)), h('span', { key: 'meta', className: 'as-meta' }, `${item.kind}${item.sessionId ? ` · ${t('session')}: ${limited(item.sessionId, 160)}` : ''}${item.cwd ? ` · ${limited(item.cwd, 240)}` : ''}`)]),
                ]))) : h('p', { key: 'empty', className: 'as-note' }, t('noSessionEvidence')),
                evidencePageCount > 1 ? h('nav', { key: 'pagination', className: 'as-pagination', 'aria-label': t('sessionEvidence') }, [
                  h('button', { key: 'previous', type: 'button', disabled: evidencePage === 0, 'aria-label': t('previous'), onClick: () => setEvidencePage(page => Math.max(0, page - 1)) }, t('previous')),
                  ...Array.from({ length: evidencePageCount }, (_, index) => index).map(index => h('button', { key: index, type: 'button', 'aria-current': evidencePage === index ? 'page' : undefined, 'aria-label': `${t('page')} ${index + 1}`, onClick: () => setEvidencePage(index) }, String(index + 1))),
                  h('button', { key: 'next', type: 'button', disabled: evidencePage >= evidencePageCount - 1, 'aria-label': t('next'), onClick: () => setEvidencePage(page => Math.min(evidencePageCount - 1, page + 1)) }, t('next')),
                ]) : null,
             ]),
             h('section', { key: 'agents', className: 'as-section' }, [
               h('h3', { key: 'heading' }, t('agentsFiles')),
                data.governance?.agents?.global ? h('form', { key: 'global', className: 'as-form', onSubmit: event => { event.preventDefault(); const content = new FormData(event.currentTarget).get('content'); void mutate(`${API}/agents`, { scope: 'global', version: data.governance.agents.global.version ?? undefined, content }, 'PUT') } }, [h('strong', { key: 'title' }, t('documentGlobal')), h('span', { key: 'path', className: 'as-meta' }, `${t('documentPath')}: ${limited(data.governance.agents.global.path, 1_000)}`), h('label', { key: 'content', className: 'as-field as-wide' }, [t('documentGlobal'), h('textarea', { name: 'content', defaultValue: data.governance.agents.global.content, maxLength: 12000, rows: 12, 'aria-label': t('documentGlobal') })]), data.governance.agents.global.truncated ? h('span', { key: 'truncated', className: 'as-meta' }, t('truncated')) : null, h('div', { key: 'save', className: 'as-wide' }, h('button', { type: 'submit', className: 'as-button', disabled: busy || data.governance.agents.global.truncated }, t('saveDocument')))]) : null,
                ...(data.governance?.agents?.workspaces || []).map(item => h('form', { key: item.id, className: 'as-form', onSubmit: event => { event.preventDefault(); const content = new FormData(event.currentTarget).get('content'); void mutate(`${API}/agents`, { scope: 'workspace', workspaceId: item.id, version: item.agents?.version ?? undefined, content }, 'PUT') } }, [h('strong', { key: 'title' }, `${t('documentWorkspace')} · ${limited(item.title, 200)}`), h('span', { key: 'path', className: 'as-meta' }, `${t('documentPath')}: ${limited(item.agents?.path, 1_000)}`), h('label', { key: 'content', className: 'as-field as-wide' }, [t('documentWorkspace'), h('textarea', { name: 'content', defaultValue: item.agents?.content || '', maxLength: 12000, rows: 12, 'aria-label': `${t('documentWorkspace')} ${item.title}` })]), item.agents?.truncated ? h('span', { key: 'truncated', className: 'as-meta' }, t('truncated')) : null, h('div', { key: 'save', className: 'as-wide' }, h('button', { type: 'submit', className: 'as-button', disabled: busy || item.agents?.truncated }, t('saveDocument')))])),
             ]),
             h('section', { key: 'constraints-chain', className: 'as-section' }, [
               h('h3', { key: 'heading' }, t('constraints')),
               ...['global', ...((data.governance?.constraints?.workspaces || []).map(item => item.id))].flatMap(scope => {
                 const group = scope === 'global' ? data.governance?.constraints?.global : data.governance?.constraints?.workspaces?.find(item => item.id === scope)?.constraints
                 const label = scope === 'global' ? t('global') : data.governance?.constraints?.workspaces?.find(item => item.id === scope)?.title || scope
                 return ['candidate', 'active', 'archived'].flatMap(status => (group?.[status] || []).slice(0, 250).map(item => h('article', { key: `chain-${scope}-${item.id}`, className: 'as-row' }, [
                   h('div', { key: 'main', className: 'as-main' }, [
                     h('strong', { key: 'title' }, `${label} · ${t(status)}`),
                     h('p', { key: 'text', className: 'as-text' }, limited(item.text, 600)),
                     h('span', { key: 'meta', className: 'as-meta' }, `${t('source')}: ${item.evidence?.length || 0} ${t('count')}`),
                   ]),
                 ])))
               }),
             ]),
               h('section', { key: 'concepts', className: 'as-section' }, [
                 h('h3', { key: 'heading' }, t('concepts')),
                 data.governance?.concepts?.length ? h('div', { key: 'list', className: 'as-list' }, data.governance.concepts.slice(0, 100).map(item => h('article', { key: `concept-${item.id}`, className: 'as-row as-review-row' }, [
                     h('div', { key: 'main', className: 'as-main' }, [
                       h('strong', { key: 'title' }, limited(item.label, 200)),
                       h('p', { key: 'text', className: 'as-text' }, limited(item.description, 2_000)),
                       h('span', { key: 'meta', className: 'as-meta' }, t(item.status)),
                     ]),
                     h('div', { key: 'actions', className: 'as-actions' }, reviewEntityActions('concepts', item)),
                   ]))) : null,
                 data.governance?.relations?.length ? h('section', { key: 'relations', className: 'as-section' }, [
                   h('h3', { key: 'heading' }, t('relations')),
                   h('div', { key: 'list', className: 'as-list' }, data.governance.relations.slice(0, 100).map(item => {
                     const from = conceptsById.get(item.from) || item.from
                     const to = conceptsById.get(item.to) || item.to
                     return h('article', { key: `relation-${item.id}`, className: 'as-row as-review-row' }, [
                      h('div', { key: 'main', className: 'as-main' }, [
                        h('strong', { key: 'title' }, `${limited(from, 200)} · ${limited(item.type, 80)} · ${limited(to, 200)}`),
                        h('span', { key: 'meta', className: 'as-meta' }, t(item.status)),
                      ]),
                       h('div', { key: 'actions', className: 'as-actions' }, reviewEntityActions('relations', item)),
                     ])
                   })),
                 ]) : null,
                 !data.governance?.concepts?.length && !data.governance?.relations?.length ? h('p', { key: 'empty', className: 'as-note' }, t('noConcepts')) : null,
               ]),
             h('form', { key: 'form', className: 'as-form', onSubmit: event => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); const evidenceValue = limited(form.get('evidence'), 1000).trim(); void mutate(`${API}/rules`, { title: limited(form.get('title'), 200), instruction: limited(form.get('instruction'), 2000), keywords: String(form.get('keywords') || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 20), paths: String(form.get('paths') || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 20), ...(evidenceValue ? { evidence: evidenceValue } : {}) }).then(succeeded => { if (succeeded) formElement?.reset?.() }) } }, [
              h('label', { key: 'title', className: 'as-field' }, [t('ruleTitle'), h('input', { name: 'title', maxLength: 200, required: true })]),
              h('label', { key: 'keywords', className: 'as-field' }, [t('keywords'), h('input', { name: 'keywords', maxLength: 2000 })]),
              h('label', { key: 'paths', className: 'as-field' }, [t('paths'), h('input', { name: 'paths', maxLength: 2000 })]),
              h('label', { key: 'instruction', className: 'as-field as-wide' }, [t('instruction'), h('textarea', { name: 'instruction', maxLength: 2000, required: true })]),
              h('label', { key: 'evidence', className: 'as-field as-wide' }, [t('evidence'), h('textarea', { name: 'evidence', maxLength: 1000 })]),
              h('div', { key: 'submit', className: 'as-wide' }, h('button', { className: 'as-button', disabled: busy }, [h(Icon, { name: 'plus' }), t('submit')])),
            ]),
            ruleRecords.length ? h('div', { key: 'list', className: 'as-list' }, ruleRecords.slice(0, 250).map(rule => h('article', { key: rule.id, className: 'as-row' }, [
              h('div', { key: 'main', className: 'as-main' }, [h('strong', { key: 'title' }, limited(rule.title, 200)), h('p', { key: 'text', className: 'as-text' }, limited(rule.instruction, 2000)), h('div', { key: 'meta', className: 'as-meta' }, `${t(rule.status)} · ${t('severity')}: ${limited(rule.severity, 40)}${rule.encoded ? ` · ${t('encoded')}` : ''}`)]),
              h('div', { key: 'actions', className: 'as-actions' }, [rule.status === 'candidate' ? button(t('approve'), () => void mutate(`${API}/rules/${encodeURIComponent(rule.id)}/status`, { status: 'active' })) : null, rule.status === 'active' && !rule.encoded ? h('label', { key: 'ref', className: 'as-field' }, [t('checkRef'), h('input', { value: encodingRefs.current[rule.id] || '', maxLength: 300, onChange: event => { encodingRefs.current[rule.id] = event.target.value }, 'aria-label': t('checkRef') })]) : null, rule.status === 'active' && !rule.encoded ? button(t('markEncoded'), () => { const ref = (encodingRefs.current[rule.id] || '').trim(); if (ref) void mutate(`${API}/rules/${encodeURIComponent(rule.id)}/encoded`, { ref }) }) : null, rule.status === 'active' ? button(t('pause'), () => void mutate(`${API}/rules/${encodeURIComponent(rule.id)}/status`, { status: 'paused' })) : null, rule.status !== 'archived' ? button(t('archive'), () => void mutate(`${API}/rules/${encodeURIComponent(rule.id)}/status`, { status: 'archived' })) : button(t('remove'), () => void mutate(`${API}/rules/${encodeURIComponent(rule.id)}`, undefined, 'DELETE'))]),
            ]))) : h('p', { key: 'empty', className: 'as-note' }, t('noRules')),
          ]) : null,
          contentTab === 'rules' ? h('section', { key: 'constraints-chain', className: 'as-section' }, [
            h('h2', { key: 'heading' }, t('legacyConstraints')),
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
            showConstraints ? h('div', { key: 'list', className: 'as-list' }, ['candidate', 'active', 'archived'].flatMap(status => (showConstraints[status] || []).slice(0, 250).map(item => h('article', { key: item.id, className: 'as-row' }, [h('div', { key: 'main', className: 'as-main' }, [h('strong', { key: 'title' }, t(status)), h('p', { key: 'text', className: 'as-text' }, limited(item.text, 600))]), h('div', { key: 'actions', className: 'as-actions' }, [status === 'candidate' ? button(t('migrateConstraint'), () => void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: 'approve', id: item.id })) : null, status !== 'archived' ? button(t('archive'), () => void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: 'archive', id: item.id })) : button(t('remove'), () => void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: 'delete', id: item.id }))])])))) : h('p', { key: 'empty', className: 'as-note' }, t('noConstraints')),
          ]) : null,
          data && contentTab === 'skills' ? h('section', { key: 'skills', className: 'as-section' }, [
            h('h2', { key: 'heading' }, t('skills')),
            h('p', { key: 'note', className: 'as-note' }, t('readOnlySkills')),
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
