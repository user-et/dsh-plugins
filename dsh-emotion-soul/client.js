window.__ModuleLoader__.load({
  id: 'dsh-emotion-soul',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React
    const NS = 'emotionSoul'
    const API = '/emotion-soul/constraints'
    const FIELDS = [
      ['initialEnergy', 'initialEnergy', 0, 100],
      ['baselineMood', 'baselineMood', 0, 100],
      ['moodChangeRange', 'moodChangeRange', 0, 200],
      ['energyCostPerMessage', 'energyCostPerMessage', 0, 100],
      ['recoveryDelayMs', 'recoveryDelayMs', 0, 86400000],
      ['recoveryIntervalMs', 'recoveryIntervalMs', 1, 86400000],
      ['energyRecoveryPerInterval', 'energyRecoveryPerInterval', 0, 100],
      ['moodRecoveryRatio', 'moodRecoveryRatio', 0, 1],
      ['tiredEnergyThreshold', 'tiredEnergyThreshold', 0, 100],
      ['highMoodThreshold', 'highMoodThreshold', 0, 100],
      ['lowMoodThreshold', 'lowMoodThreshold', 0, 100],
    ]
    const CONFIG_DEFAULTS = {
      enabled: true,
      initialEnergy: 80,
      baselineMood: 65,
      moodChangeRange: 10,
      energyCostPerMessage: 1,
      recoveryDelayMs: 300000,
      recoveryIntervalMs: 60000,
      energyRecoveryPerInterval: 2,
      moodRecoveryRatio: 0.15,
      tiredEnergyThreshold: 30,
      highMoodThreshold: 80,
      lowMoodThreshold: 40,
    }

    const ZH = {
      summary: '情绪参数与持续约束', title: '情绪与约束记忆', settings: '情绪参数', memory: '约束记忆',
      enabled: '启用情绪变化与状态提示', initialEnergy: '初始精力', baselineMood: '基准心情',
      enabledNote: '关闭后会暂停情绪更新、人设/状态提示和已启用约束注入；已保存约束不会删除。',
      moodChangeRange: '每条消息的心情变化范围', energyCostPerMessage: '每条消息消耗精力',
      recoveryDelayMs: '恢复等待时间 (毫秒)', recoveryIntervalMs: '恢复间隔 (毫秒)',
      energyRecoveryPerInterval: '每次恢复的精力', moodRecoveryRatio: '每次恢复的心情比例',
      tiredEnergyThreshold: '疲惫阈值', highMoodThreshold: '高心情阈值', lowMoodThreshold: '低心情阈值',
      save: '保存设置', saved: '设置已保存', saveFailed: '设置未保存，请重试。',
      loadingConfig: '正在读取设置…', unavailableConfig: '此配置当前不可编辑。',
      scopeGlobal: '全局', scopeWorkspace: '工作区', memoryScope: '记忆范围', selectWorkspace: '选择工作区',
      noWorkspaces: '当前没有已注册工作区。注册工作区后才能保存工作区约束。',
      candidateSaved: '候选已提交审核。', approvedNotice: '约束已启用并将注入提示词。',
      archivedNotice: '约束已归档，不再注入提示词。', deletedNotice: '已删除归档约束。',
      loadingMemory: '正在读取约束记忆…',
      newConstraint: '新增约束候选', constraintText: '约束内容', evidence: '依据', propose: '提交审核',
      candidates: '待审核', active: '已启用', archived: '已归档', emptyCandidates: '没有待审核候选。',
      statCandidates: '待审核候选', statActive: '已启用约束', statArchived: '已归档',
      candidateNote: '候选不会注入提示词；审核确认后才会启用。',
      activeNote: '已启用约束会在情绪插件开启时注入提示词。',
      memoryScopeNote: '这里只保存你明确表达或确认的长期偏好与约束，不会自动从对话提取；纠错与代码习惯规则由 dsh-rule-memory 管理。',
      archivedNote: '归档约束不再注入提示词；确认不需要后可删除。',
      injectionDisabledNote: '情绪功能当前已关闭；已启用约束会保留，但暂不注入提示词。',
      emptyActive: '没有已启用约束。', emptyArchived: '没有已归档约束。', approve: '启用', archive: '归档', remove: '删除',
      persistenceWarning: '当前配置未提供持久存储，重启后记忆会清空。', damagedState: '此范围的记忆文件无法读取，已停止注入。',
      requestFailed: '操作失败：',
    }
    const EN = {
      summary: 'Emotion settings and constraint memory', title: 'Emotion and constraint memory', settings: 'Emotion settings', memory: 'Constraint memory',
      enabled: 'Enable emotion changes and status prompt', initialEnergy: 'Initial energy', baselineMood: 'Baseline mood',
      enabledNote: 'When off, emotion updates, persona/status prompts, and active constraint injection pause. Saved constraints remain.',
      moodChangeRange: 'Mood change range per message', energyCostPerMessage: 'Energy cost per message',
      recoveryDelayMs: 'Recovery delay (ms)', recoveryIntervalMs: 'Recovery interval (ms)',
      energyRecoveryPerInterval: 'Energy recovered per interval', moodRecoveryRatio: 'Mood recovery ratio per interval',
      tiredEnergyThreshold: 'Tired threshold', highMoodThreshold: 'High mood threshold', lowMoodThreshold: 'Low mood threshold',
      save: 'Save settings', saved: 'Settings saved', saveFailed: 'Settings were not saved. Try again.',
      loadingConfig: 'Loading settings…', unavailableConfig: 'These settings are not currently editable.',
      scopeGlobal: 'Global', scopeWorkspace: 'Workspace', memoryScope: 'Memory scope', selectWorkspace: 'Select workspace',
      noWorkspaces: 'No registered workspaces. Register a workspace before saving workspace constraints.',
      candidateSaved: 'Candidate submitted for review.', approvedNotice: 'Constraint enabled and will be injected into prompts.',
      archivedNotice: 'Constraint archived and will no longer be injected.', deletedNotice: 'Archived constraint deleted.',
      loadingMemory: 'Loading constraint memory…',
      newConstraint: 'New constraint candidate', constraintText: 'Constraint', evidence: 'Evidence', propose: 'Submit for review',
      candidates: 'Candidates', active: 'Enabled', archived: 'Archived', emptyCandidates: 'No candidates to review.',
      statCandidates: 'Pending review', statActive: 'Enabled constraints', statArchived: 'Archived',
      candidateNote: 'Candidates are not injected into prompts; approve one before it becomes active.',
      activeNote: 'Enabled constraints are injected while the emotion plugin is enabled.',
      memoryScopeNote: 'Only explicitly stated or confirmed durable preferences and constraints are stored here; conversations are not mined automatically. Corrections and coding rules belong in dsh-rule-memory.',
      archivedNote: 'Archived constraints are no longer injected and can be deleted when no longer needed.',
      injectionDisabledNote: 'Emotion behavior is disabled. Enabled constraints are kept but are not injected right now.',
      emptyActive: 'No enabled constraints.', emptyArchived: 'No archived constraints.', approve: 'Enable', archive: 'Archive', remove: 'Delete',
      persistenceWarning: 'Persistent storage is unavailable; memory will be cleared on restart.', damagedState: 'This scope file cannot be read. Prompt injection is disabled for it.',
      requestFailed: 'Operation failed: ',
    }

    async function request(url, options) {
      const response = await fetch(url, {
        credentials: 'same-origin',
        headers: options?.body ? { 'content-type': 'application/json' } : undefined,
        ...options,
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.message || body.error || String(response.status))
      return body
    }

    function EmotionSoulPage({ view, form, t = key => key, memoryTab, setMemoryTab }) {
      const snapshot = form?.state
      const [draft, setDraft] = useState(() => ({ ...CONFIG_DEFAULTS, ...(snapshot?.value || {}) }))
      const [dirty, setDirty] = useState(false)
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState(false)
      const [memory, setMemory] = useState(null)
      const [memoryLoading, setMemoryLoading] = useState(true)
      const [scope, setScope] = useState('global')
      const [workspaceId, setWorkspaceId] = useState('')
      const memoryRequest = useRef(0)
      const changedFields = useRef(new Set())

      useEffect(() => {
        if (!dirty && snapshot?.value) setDraft({ ...CONFIG_DEFAULTS, ...snapshot.value })
      }, [snapshot?.revision, dirty])

      const reloadMemory = async (nextScope = scope, nextWorkspace = workspaceId) => {
        const requestId = ++memoryRequest.current
        setMemoryLoading(true)
        setMemory(null)
        setNotice('')
        setScope(nextScope)
        setWorkspaceId(nextScope === 'workspace' ? nextWorkspace : '')
        try {
          const base = await request(API)
          if (requestId !== memoryRequest.current) return
          const selectedWorkspace = nextScope === 'workspace' ? nextWorkspace || base.workspaces[0]?.id || '' : ''
          setWorkspaceId(selectedWorkspace)
          if (nextScope === 'workspace' && !selectedWorkspace) {
            setMemory({ persistent: base.persistent, workspaces: base.workspaces, workspaceId: '', workspace: { candidates: [], active: [], archived: [] } })
            return
          }
          const query = nextScope === 'workspace' ? `?workspaceId=${encodeURIComponent(selectedWorkspace)}` : ''
          const selected = query ? await request(`${API}${query}`) : base
          if (requestId === memoryRequest.current) setMemory({ ...selected, workspaces: base.workspaces })
        } catch (error) {
          if (requestId === memoryRequest.current) setNotice(`${t('requestFailed')}${error.message}`)
        } finally {
          if (requestId === memoryRequest.current) setMemoryLoading(false)
        }
      }

      useEffect(() => {
        void reloadMemory('global', '')
        return () => { memoryRequest.current++ }
      }, [])

      if (view === 'summary') return h('span', null, t('summary'))

      const onSave = async event => {
        event.preventDefault()
        if (!form || !snapshot?.writable || snapshot.revision === undefined || busy) return
        setBusy(true)
        setNotice('')
        try {
          const ops = [...changedFields.current].map(key => ({
            op: 'set',
            path: [key],
            value: key === 'enabled' ? Boolean(draft.enabled) : Number(draft[key]),
          }))
          const ok = await form.mutate(ops, snapshot.revision)
          if (!ok) throw new Error(t('saveFailed'))
          changedFields.current.clear()
          setDirty(false)
          setNotice(t('saved'))
        } catch (error) {
          setNotice(`${t('requestFailed')}${error.message}`)
        } finally {
          setBusy(false)
        }
      }

      const mutateConstraint = async payload => {
        setBusy(true)
        setNotice('')
        try {
          const body = await request(API, { method: 'POST', body: JSON.stringify({ ...payload, scope, workspaceId: scope === 'workspace' ? workspaceId : undefined }) })
          const list = body.state
          setMemory(current => scope === 'workspace'
            ? { ...current, workspace: list }
            : { ...current, global: list })
          const successKey = {
            propose: 'candidateSaved', approve: 'approvedNotice', archive: 'archivedNotice', delete: 'deletedNotice',
          }[payload.action]
          setNotice(successKey ? t(successKey) : '')
          return true
        } catch (error) {
          setNotice(`${t('requestFailed')}${error.message}`)
          return false
        } finally {
          setBusy(false)
        }
      }

      const selected = scope === 'workspace' ? memory?.workspace : memory?.global
      const noWorkspaceAvailable = !memoryLoading && scope === 'workspace' && memory?.workspaces?.length === 0
      const state = snapshot?.status === 'ready' ? snapshot.value : undefined
      const updateDraft = (key, value) => {
        changedFields.current.add(key)
        setDraft(current => ({ ...current, [key]: value }))
        setDirty(true)
        setNotice('')
      }
      const renderRecord = (record, actions) => h('article', { className: 'es-record', key: record.id },
        h('div', { className: 'es-record-main' },
          h('p', { className: 'es-record-text' }, record.text),
          record.evidence?.length ? h('p', { className: 'es-record-evidence' }, `${t('evidence')}: ${record.evidence.join(' | ')}`) : null,
        ),
        h('div', { className: 'es-record-actions' }, actions.map(action => h('button', {
          key: action.label,
          type: 'button',
          disabled: busy,
          onClick: () => void mutateConstraint({ action: action.action, id: record.id }),
        }, t(action.label)))),
      )

      return h('main', { className: 'es-page' },
        h('style', null, `
          .es-page{color:var(--dsw-alias-label-primary);font:inherit;max-width:820px}
          .es-tabs{display:flex;gap:8px;border-bottom:1px solid var(--dsw-alias-border-l3);margin-bottom:20px}
          .es-tabs button{padding:9px 12px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;cursor:pointer}
          .es-tabs button[aria-selected=true]{border-bottom-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}
          .es-section{margin:0 0 24px}
          .es-heading{font-size:16px;font-weight:600;margin:0 0 12px}
          .es-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 18px}
          .es-field{display:flex;flex-direction:column;gap:5px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:13px}
          .es-field input,.es-field select,.es-field textarea{box-sizing:border-box;width:100%;min-height:36px;padding:7px 9px;border:1px solid var(--dsw-alias-border-l3);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit}
          .es-check{display:flex;align-items:center;gap:8px;margin:0 0 14px;color:var(--dsw-alias-label-primary)}
          .es-button{min-height:34px;padding:6px 12px;border:1px solid var(--dsw-alias-border-l3);border-radius:6px;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer}
          .es-button:disabled{opacity:.55;cursor:default}
          .es-primary{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground)}
          .es-field input:focus-visible,.es-field select:focus-visible,.es-field textarea:focus-visible,.es-button:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
          .es-controls{display:flex;gap:8px;align-items:end;flex-wrap:wrap}
          .es-note{margin:10px 0;color:var(--dsw-alias-label-secondary);font-size:13px}
          .es-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:16px 0 20px;border:1px solid var(--dsw-alias-border-l3);border-radius:8px;background:var(--dsw-alias-card-fill);overflow:hidden}
          .es-stat{display:flex;flex-direction:column;gap:3px;min-width:0;padding:12px 14px}
          .es-stat+.es-stat{border-left:1px solid var(--dsw-alias-border-l3)}
          .es-stat-label{color:var(--dsw-alias-label-tertiary);font-size:12px}
          .es-stat-value{font-variant-numeric:tabular-nums;font-size:18px;font-weight:600;line-height:1.3}
          .es-section-note{margin:-6px 0 8px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5}
          .es-record{display:flex;justify-content:space-between;gap:12px;align-items:start;padding:12px 0;border-bottom:1px solid var(--dsw-alias-border-l3)}
          .es-record-main{flex:1;min-width:0}
          .es-record-text{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}
          .es-record-evidence{margin:6px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;overflow-wrap:anywhere}
          .es-record-actions{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
          .es-compose{display:grid;grid-template-columns:1fr 1fr auto;gap:10px;align-items:end;margin:0 0 22px}
          .es-compose textarea{min-height:72px;resize:vertical}
          @media(max-width:620px){.es-grid{grid-template-columns:1fr}.es-compose{grid-template-columns:1fr}.es-record{flex-direction:column}.es-record-actions{justify-content:flex-start}.es-stat{padding:10px 8px}.es-stat-label{font-size:11px}}
        `),
        h('div', { className: 'es-tabs', role: 'tablist' },
          h('button', { type: 'button', role: 'tab', 'aria-selected': memoryTab === 'settings', onClick: () => setMemoryTab('settings') }, t('settings')),
          h('button', { type: 'button', role: 'tab', 'aria-selected': memoryTab === 'memory', onClick: () => { setMemoryTab('memory'); void reloadMemory(scope, workspaceId) } }, t('memory')),
        ),
        memoryTab === 'memory'
          ? h(React.Fragment, null,
              notice ? h('p', { className: 'es-note', role: 'status' }, notice) : null,
              state?.enabled === false ? h('p', { className: 'es-note', role: 'status' }, t('injectionDisabledNote')) : null,
              h('section', { className: 'es-section' },
              h('div', { className: 'es-controls' },
                h('label', { className: 'es-field' }, t('memoryScope'), h('select', {
                  value: scope,
                  onChange: event => { const value = event.target.value; void reloadMemory(value, value === 'workspace' ? memory?.workspaces?.[0]?.id || '' : '') },
                }, h('option', { value: 'global' }, t('scopeGlobal')), h('option', { value: 'workspace' }, t('scopeWorkspace')))),
                scope === 'workspace' ? h('label', { className: 'es-field' }, t('selectWorkspace'), h('select', {
                  value: workspaceId,
                  onChange: event => void reloadMemory('workspace', event.target.value),
                }, (memory?.workspaces || []).map(item => h('option', { key: item.id, value: item.id }, item.title)))) : null,
              ),
              h('p', { className: 'es-section-note' }, t('memoryScopeNote')),
              memory?.persistent === false ? h('p', { className: 'es-note' }, t('persistenceWarning')) : null,
              selected?.error ? h('p', { className: 'es-note', role: 'alert' }, t('damagedState')) : null,
              memoryLoading ? h('p', { className: 'es-note', role: 'status' }, t('loadingMemory')) : null,
              noWorkspaceAvailable ? h('p', { className: 'es-note' }, t('noWorkspaces')) : null,
              !memoryLoading && selected && !selected.error ? h('div', { className: 'es-stats', 'aria-label': t('memory') },
                [['candidates', 'statCandidates'], ['active', 'statActive'], ['archived', 'statArchived']].map(([key, label]) =>
                  h('div', { className: 'es-stat', key },
                    h('span', { className: 'es-stat-label' }, t(label)),
                    h('strong', { className: 'es-stat-value' }, selected[key].length),
                  ),
                ),
              ) : null,
            ),
            !memoryLoading && !noWorkspaceAvailable ? h(React.Fragment, null,
            h('form', { className: 'es-compose', onSubmit: event => { event.preventDefault(); const target = event.currentTarget; const data = new FormData(target); void mutateConstraint({ action: 'propose', text: data.get('text'), evidence: data.get('evidence') }).then(ok => { if (ok) target.reset() }) } },
              h('label', { className: 'es-field' }, t('constraintText'), h('textarea', { name: 'text', maxLength: 600, required: true })),
              h('label', { className: 'es-field' }, t('evidence'), h('textarea', { name: 'evidence', maxLength: 1000, required: true })),
              h('button', { className: 'es-button es-primary', type: 'submit', disabled: busy || (scope === 'workspace' && !workspaceId) }, t('propose')),
            ),
            h('section', { className: 'es-section' }, h('h2', { className: 'es-heading' }, t('candidates')),
              h('p', { className: 'es-section-note' }, t('candidateNote')),
              selected?.candidates?.length ? selected.candidates.map(record => renderRecord(record, [{ action: 'approve', label: 'approve' }, { action: 'archive', label: 'archive' }])) : h('p', { className: 'es-note' }, t('emptyCandidates'))),
            h('section', { className: 'es-section' }, h('h2', { className: 'es-heading' }, t('active')),
              h('p', { className: 'es-section-note' }, t('activeNote')),
              selected?.active?.length ? selected.active.map(record => renderRecord(record, [{ action: 'archive', label: 'archive' }])) : h('p', { className: 'es-note' }, t('emptyActive'))),
            h('section', { className: 'es-section' }, h('h2', { className: 'es-heading' }, t('archived')),
              h('p', { className: 'es-section-note' }, t('archivedNote')),
              selected?.archived?.length ? selected.archived.map(record => renderRecord(record, [{ action: 'delete', label: 'remove' }])) : h('p', { className: 'es-note' }, t('emptyArchived'))),
            ) : null)
          : h('form', { onSubmit: onSave },
            snapshot?.status === 'loading' ? h('p', { className: 'es-note' }, t('loadingConfig')) : null,
            snapshot?.status === 'unavailable' || !form ? h('p', { className: 'es-note' }, t('unavailableConfig')) : null,
            state ? h(React.Fragment, null,
              h('label', { className: 'es-check' }, h('input', { type: 'checkbox', checked: Boolean(draft.enabled), onChange: event => updateDraft('enabled', event.target.checked) }), t('enabled')),
              h('p', { className: 'es-note' }, t('enabledNote')),
              h('div', { className: 'es-grid' }, FIELDS.map(([key, label, min, max]) => h('label', { className: 'es-field', key }, t(label), h('input', {
                type: 'number', min, max, step: key === 'moodRecoveryRatio' ? 0.01 : 1,
                value: draft[key] ?? state[key] ?? '',
                onChange: event => updateDraft(key, Number(event.target.value)),
              })))),
              h('p', { className: 'es-note', role: 'status' }, notice),
              h('button', { className: 'es-button es-primary', type: 'submit', disabled: busy || !snapshot?.writable || !dirty }, t('save')),
            ) : null,
          ),
      )
    }

    function BundleConfigPage(props) {
      const [memoryTab, setMemoryTab] = useState('settings')
      return h(EmotionSoulPage, { ...props, memoryTab, setMemoryTab })
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-emotion-soul: locale dictionaries')
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: 'dsh-emotion-soul#emotion-soul',
          locale: NS,
        }, BundleConfigPage))
      },
    }
  },
})
