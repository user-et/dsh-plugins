window.__ModuleLoader__.load({
  id: 'dsh-agent-soul',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React
    const NS = 'agentSoul'
    const API = '/agent-soul'
    const TABS = ['overview', 'rules', 'constraints', 'skills']

    const ZH = {
      panel: 'Agent Soul', title: 'Agent Soul', subtitle: '六层架构运行总览', overview: '总览', rules: '规则', constraints: '约束', skills: '技能',
      refresh: '刷新状态', loading: '正在读取模块状态…', retry: '重试', loadError: '无法读取 Agent Soul 状态', actionError: '操作失败：',
      modules: '模块状态', identity: '灵性体', emotion: '以太体', rulesModule: '心智体 / 规则', constraintsModule: '记忆体 / 约束', skillsModule: '星光体 / 技能',
      enabled: '运行中', disabled: '已停用', unavailable: '不可用', energy: '精力', mood: '心情', tone: '当前语气', persistent: '持久存储', yes: '是', no: '否',
      candidate: '待审核', active: '已启用', paused: '已暂停', archived: '已归档', count: '条', global: '全局', workspace: '工作区', currentWorkspace: '当前工作区',
      createRule: '提交规则候选', ruleTitle: '标题', instruction: '规则内容', keywords: '任务关键词（逗号分隔）', paths: '路径范围（逗号分隔）', evidence: '依据',
      submit: '提交候选', approve: '启用', pause: '暂停', archive: '归档', remove: '删除', markEncoded: '标记已固化', checkRef: '固化检查引用', noRules: '没有规则记录。',
      encoded: '已固化', severity: '严重度', mode: '模式', globalConstraints: '全局约束', workspaceConstraints: '工作区约束', noConstraints: '没有约束记录。',
      proposeConstraint: '提交约束候选', constraintText: '约束内容', scope: '范围', chooseWorkspace: '选择工作区', noWorkspaces: '没有可用工作区。',
      noSkills: '此范围没有可展示的 Skill。', globalSkills: '全局 Skill', chooseScope: '查看范围', readOnlySkills: '只读摘要；不会读取或展示 Skill 正文。',
      source: '來源', unknown: '未知', status: '状态', cancel: '取消', success: '操作已完成。', ruleEvidence: '规则证据',
    }
    const EN = {
      panel: 'Agent Soul', title: 'Agent Soul', subtitle: 'Six-layer architecture dashboard', overview: 'Overview', rules: 'Rules', constraints: 'Constraints', skills: 'Skills',
      refresh: 'Refresh status', loading: 'Loading module status…', retry: 'Retry', loadError: 'Could not load Agent Soul status', actionError: 'Action failed: ',
      modules: 'Module status', identity: 'Identity', emotion: 'Emotion', rulesModule: 'Mind / rules', constraintsModule: 'Memory / constraints', skillsModule: 'Starlight / skills',
      enabled: 'Running', disabled: 'Disabled', unavailable: 'Unavailable', energy: 'Energy', mood: 'Mood', tone: 'Current tone', persistent: 'Persistent storage', yes: 'Yes', no: 'No',
      candidate: 'Candidates', active: 'Active', paused: 'Paused', archived: 'Archived', count: 'items', global: 'Global', workspace: 'Workspace', currentWorkspace: 'Current workspace',
      createRule: 'Propose a rule', ruleTitle: 'Title', instruction: 'Rule', keywords: 'Task keywords (comma separated)', paths: 'Path scope (comma separated)', evidence: 'Evidence',
      submit: 'Submit candidate', approve: 'Enable', pause: 'Pause', archive: 'Archive', remove: 'Delete', markEncoded: 'Mark encoded', checkRef: 'Enforcing check reference', noRules: 'No rule records.',
      encoded: 'Encoded', severity: 'Severity', mode: 'Mode', globalConstraints: 'Global constraints', workspaceConstraints: 'Workspace constraints', noConstraints: 'No constraint records.',
      proposeConstraint: 'Propose a constraint', constraintText: 'Constraint', scope: 'Scope', chooseWorkspace: 'Choose workspace', noWorkspaces: 'No available workspaces.',
      noSkills: 'No skills to show in this scope.', globalSkills: 'Global skills', chooseScope: 'View scope', readOnlySkills: 'Read-only summaries; Skill bodies are not read or displayed.',
      source: 'Source', unknown: 'Unknown', status: 'Status', cancel: 'Cancel', success: 'Action completed.', ruleEvidence: 'Rule evidence',
    }

    function Icon({ name }) {
      const paths = name === 'refresh'
        ? [h('path', { key: 'a', d: 'M20 7v5h-5M4 17v-5h5' }), h('path', { key: 'b', d: 'M5.6 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.4-3' })]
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
      const controllers = useRef(new Set())
      const encodingRefs = useRef({})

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
        setError('')
        try {
          const [status, ruleState, constraintState] = await Promise.all([
            request(`${API}/status`, { signal }),
            request(`${API}/rules/state`, { signal }),
            request(`${API}/constraints`, { signal }),
          ])
          setData(status)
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
      const mutate = async (path, payload, method = 'POST') => {
        const controller = new AbortController()
        controllers.current.add(controller)
        setBusy(true)
        setError('')
        setNotice('')
        let succeeded = false
        try {
          await request(path, { method, signal: controller.signal, ...(payload === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }) })
          succeeded = true
          setNotice(t('success'))
          await reload()
        } catch (cause) {
          if (cause?.name !== 'AbortError') setError(`${t('actionError')}${cause.message}`)
        } finally { controllers.current.delete(controller); setBusy(false) }
        return succeeded
      }

      const button = (label, action, icon = 'plus') => h('button', { type: 'button', className: 'as-button', disabled: busy, onClick: action, 'aria-label': label, title: label }, [h(Icon, { key: 'i', name: icon }), h('span', { key: 't' }, label)])
      const statuses = data?.modules || {}
      const moduleRows = [
        ['identity', 'identity'], ['state', 'emotion'], ['skills', 'skillsModule'], ['rules', 'rulesModule'], ['constraints', 'constraintsModule'], ['panel', 'panelLayer'],
      ]
      const limited = (value, max = 1000) => typeof value === 'string' ? value.slice(0, max) : ''
      const ruleRecords = rules?.rules || []
      const constraintGroups = data?.constraints?.workspaces || []
      const showConstraints = constraintScope === 'global' ? constraints?.global : workspaceConstraints
      const skillRows = skillScope === 'global'
        ? (data?.skills?.global || []).map(item => ({ ...item, scopeLabel: t('global') }))
        : (data?.skills?.workspaces || []).flatMap(group => group.skills.map(item => ({ ...item, scopeId: group.id, scopeLabel: group.title })))
      const visibleSkillRows = skillRows.filter(item => skillScope === 'global' ? item.scopeLabel === t('global') : item.scopeId === skillScope)

      return h('main', { className: 'as-root' }, [
        h('style', { key: 'style' }, `
          .as-root{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);min-height:100%;padding:20px 24px;box-sizing:border-box;font:14px/1.5 inherit}
          .as-wrap{max-width:1180px;margin:0 auto}.as-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;border-bottom:1px solid var(--dsw-alias-border-l3);padding:0 0 16px}
          .as-head h1{font-size:22px;line-height:1.25;margin:0}.as-sub{color:var(--dsw-alias-label-secondary);margin:5px 0 0}.as-button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:34px;padding:6px 11px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l3);border-radius:5px;cursor:pointer}.as-button:disabled{opacity:.55;cursor:default}.as-tabs{display:flex;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l3);margin:14px 0 18px}.as-tab{border:0;border-bottom:2px solid transparent;padding:9px 13px;color:var(--dsw-alias-label-secondary);background:transparent;cursor:pointer}.as-tab[aria-selected=true]{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-label-primary)}
          .as-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--dsw-alias-border-l3);border-radius:5px;overflow:hidden}.as-module{padding:13px;border-right:1px solid var(--dsw-alias-border-l3);border-bottom:1px solid var(--dsw-alias-border-l3);min-width:0}.as-module:nth-child(3n){border-right:0}.as-module strong{display:block;font-size:14px}.as-status{display:inline-block;margin-top:6px;color:var(--dsw-alias-label-secondary)}.as-module-control{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px}.as-module-control input{width:18px;height:18px;accent-color:var(--dsw-alias-label-primary);cursor:pointer}.as-module-control input:disabled{cursor:default}.as-section{margin:20px 0}.as-section h2{font-size:16px;margin:0 0 10px}.as-statline{display:flex;flex-wrap:wrap;gap:18px;padding:10px 0;color:var(--dsw-alias-label-secondary)}.as-list{border-top:1px solid var(--dsw-alias-border-l3)}.as-row{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:12px 2px;border-bottom:1px solid var(--dsw-alias-border-l3)}.as-main{min-width:0;flex:1}.as-main strong{display:block}.as-text{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0;color:var(--dsw-alias-label-secondary);max-width:80ch}.as-meta{font-size:12px;color:var(--dsw-alias-label-tertiary)}.as-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end}.as-actions .as-button{min-height:30px;font-size:12px}.as-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:12px 0 18px}.as-field{display:grid;gap:4px;color:var(--dsw-alias-label-secondary)}.as-field input,.as-field textarea,.as-field select{font:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l3);border-radius:4px;padding:7px 8px;min-width:0}.as-field textarea{min-height:64px;resize:vertical}.as-wide{grid-column:1/-1}.as-error{color:var(--dsw-alias-label-danger);padding:9px 0}.as-note{color:var(--dsw-alias-label-secondary);font-size:12px}.as-skill{padding:10px 0;border-bottom:1px solid var(--dsw-alias-border-l3)}
          @media(max-width:850px){.as-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.as-module:nth-child(3n){border-right:1px solid var(--dsw-alias-border-l3)}.as-module:nth-child(2n){border-right:0}}@media(max-width:560px){.as-root{padding:14px}.as-head{align-items:center}.as-form{grid-template-columns:1fr}.as-wide{grid-column:auto}.as-row{flex-direction:column}.as-actions{justify-content:flex-start}}
        `),
        h('div', { key: 'wrap', className: 'as-wrap' }, [
          h('header', { key: 'head', className: 'as-head' }, [h('div', { key: 'title' }, [h('h1', { key: 'h' }, t('title')), h('p', { key: 'sub', className: 'as-sub' }, t('subtitle'))]), button(t('refresh'), refresh, 'refresh')]),
          h('nav', { key: 'tabs', className: 'as-tabs', role: 'tablist', 'aria-label': t('title') }, TABS.map(key => h('button', { key, type: 'button', role: 'tab', className: 'as-tab', 'aria-selected': tab === key, onClick: () => setTab(key) }, t(key)))),
          error ? h('div', { key: 'error', className: 'as-error', role: 'alert' }, [error, button(t('retry'), refresh, 'refresh')]) : null,
          notice ? h('div', { key: 'notice', role: 'status', className: 'as-note' }, notice) : null,
          !data && !error ? h('p', { key: 'loading', role: 'status' }, t('loading')) : null,
          data && tab === 'overview' ? h('section', { key: 'overview', 'aria-label': t('modules') }, [
            h('div', { key: 'grid', className: 'as-grid' }, moduleRows.map(([key, label]) => {
              const managed = key !== 'panel'
              const state = managed ? statuses[key] : true
              const enabled = state === true || state?.enabled === true || state?.status === 'active'
              return h('div', { key, className: 'as-module' }, [h('strong', { key: 'label' }, t(label)), managed ? h('div', { key: 'control', className: 'as-module-control' }, [h('span', { key: 'state', className: 'as-status' }, state == null ? t('unavailable') : enabled ? t('enabled') : t('disabled')), h('input', { key: 'toggle', type: 'checkbox', role: 'switch', checked: enabled, disabled: busy || state == null, 'aria-label': t(label), 'aria-checked': enabled, onChange: event => void mutate(`${API}/modules/${key}`, { enabled: event.target.checked }) })]) : h('span', { key: 'state', className: 'as-status' }, t('alwaysAvailable'))])
            })),
            data.emotion ? h('div', { key: 'emotion', className: 'as-statline' }, [`${t('energy')}: ${data.emotion.energy}`, `${t('mood')}: ${data.emotion.mood}`, `${t('tone')}: ${limited(data.emotion.tone, 120)}`]) : null,
            h('div', { key: 'storage', className: 'as-statline' }, [`${t('persistent')} · ${t('rulesModule')}: ${data.persistent?.rules ? t('yes') : t('no')}`, `${t('persistent')} · ${t('constraintsModule')}: ${data.persistent?.constraints ? t('yes') : t('no')}`]),
          ]) : null,
          tab === 'rules' ? h('section', { key: 'rules' }, [
            h('h2', { key: 'heading' }, t('rules')),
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
          tab === 'constraints' ? h('section', { key: 'constraints' }, [
            h('h2', { key: 'heading' }, t('constraints')),
            h('form', { key: 'form', className: 'as-form', onSubmit: event => { event.preventDefault(); void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: 'propose', text: limited(constraintText, 600), evidence: limited(constraintEvidence, 1000) }).then(succeeded => { if (succeeded) { setConstraintText(''); setConstraintEvidence('') } }) } }, [
              h('label', { key: 'text', className: 'as-field' }, [t('constraintText'), h('textarea', { value: constraintText, maxLength: 600, required: true, onChange: event => setConstraintText(event.target.value) })]),
              h('label', { key: 'evidence', className: 'as-field' }, [t('evidence'), h('textarea', { value: constraintEvidence, maxLength: 1000, required: true, onChange: event => setConstraintEvidence(event.target.value) })]),
              h('div', { key: 'submit', className: 'as-wide' }, h('button', { className: 'as-button', disabled: busy || (constraintScope === 'workspace' && !workspaceId) }, [h(Icon, { name: 'plus' }), t('proposeConstraint')])),
            ]),
            h('div', { key: 'scopes', className: 'as-actions' }, [button(t('global'), () => setConstraintScope('global')), button(t('workspace'), () => { setConstraintScope('workspace'); setWorkspaceId(data?.currentWorkspaceId || constraintGroups[0]?.id || '') })]),
            constraintScope === 'workspace' && constraintGroups.length ? h('label', { key: 'select', className: 'as-field' }, [t('chooseWorkspace'), h('select', { value: workspaceId || data?.currentWorkspaceId || constraintGroups[0]?.id, onChange: event => setWorkspaceId(event.target.value) }, constraintGroups.map(group => h('option', { key: group.id, value: group.id }, limited(group.title, 160))))]) : null,
            constraintScope === 'workspace' && !constraintGroups.length ? h('p', { key: 'none', className: 'as-note' }, t('noWorkspaces')) : null,
            showConstraints ? h('div', { key: 'list', className: 'as-list' }, ['candidate', 'active', 'archived'].flatMap(status => (showConstraints[status] || []).slice(0, 250).map(item => h('article', { key: item.id, className: 'as-row' }, [h('div', { key: 'main', className: 'as-main' }, [h('strong', { key: 'title' }, t(status)), h('p', { key: 'text', className: 'as-text' }, limited(item.text, 600))]), h('div', { key: 'actions', className: 'as-actions' }, [status === 'candidate' ? button(t('approve'), () => void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: 'approve', id: item.id })) : null, status !== 'archived' ? button(t('archive'), () => void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: 'archive', id: item.id })) : button(t('remove'), () => void mutate(`${API}/constraints`, { scope: constraintScope, workspaceId: constraintScope === 'workspace' ? workspaceId : undefined, action: 'delete', id: item.id }))])])))) : h('p', { key: 'empty', className: 'as-note' }, t('noConstraints')),
          ]) : null,
          data && tab === 'skills' ? h('section', { key: 'skills' }, [
            h('h2', { key: 'heading' }, t('skills')),
            h('p', { key: 'note', className: 'as-note' }, t('readOnlySkills')),
            h('label', { key: 'scope', className: 'as-field' }, [t('chooseScope'), h('select', { value: skillScope, onChange: event => setSkillScope(event.target.value) }, [h('option', { key: 'global', value: 'global' }, t('global')), ...(data.skills?.workspaces || []).map(group => h('option', { key: group.id, value: group.id }, limited(group.title, 160)))])]),
            visibleSkillRows.slice(0, 250).map((item, index) => h('article', { key: `${item.name}-${index}`, className: 'as-skill' }, [h('strong', { key: 'name' }, limited(item.name, 160)), h('p', { key: 'desc', className: 'as-text' }, limited(item.description, 500)), h('span', { key: 'meta', className: 'as-meta' }, `${item.scopeLabel} · ${t('source')}: ${limited(item.source || t('unknown'), 160)}`)])),
            visibleSkillRows.length === 0 ? h('p', { key: 'empty', className: 'as-note' }, t('noSkills')) : null,
          ]) : null,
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
      },
    }
  },
})
