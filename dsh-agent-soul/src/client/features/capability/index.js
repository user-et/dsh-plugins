globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createCapabilityFeature: {
    switchControl({ h, id, enabled, t, busy, onToggle }) {
      const titleId = `as-module-label-${id}`
      return h('div', { className: 'as-module-switch' }, [
        h('span', { key: 'label', id: titleId }, t(id)),
        h('button', {
          key: 'switch', type: 'button', className: 'as-button', role: 'switch',
          'aria-labelledby': titleId, 'aria-checked': Boolean(enabled), disabled: Boolean(busy),
          onClick: onToggle,
        }, enabled ? t('enabled') : t('disabled')),
      ])
    },

    settings({ h, data, moduleKeys, moduleApiId, t, busy, toggleModule }) {
      return h('section', { className: 'as-content' }, [
        h('div', { key: 'heading', className: 'heading' }, [
          h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'Settings'), h('h2', { key: 'h2', id: 'as-page-heading' }, t('settings')), h('p', { key: 'p' }, '只管理 canonical module enabled 状态。')]),
        ]),
        h('div', { key: 'settings', className: 'card' }, moduleKeys.map(id => {
          const moduleId = moduleApiId(id)
          const enabled = Boolean(data?.modules?.[moduleId] ?? data?.modules?.[id])
          return h('div', { key: id, className: 'setting' }, [
            h('div', { key: 'info' }, [
              h('strong', { key: 'name', id: `as-module-label-${moduleId}` }, t(id)),
              h('span', { key: 'description' }, t(`${id}Role`)),
            ]),
            h('button', {
              key: 'switch', type: 'button', className: `switch${enabled ? ' on' : ''}`, role: 'switch',
              'aria-labelledby': `as-module-label-${moduleId}`,
              'aria-checked': enabled,
              disabled: Boolean(busy || id === 'memory'),
              onClick: () => toggleModule(id),
            }),
          ])
        })),
      ])
    },

    skills({ h, data, workspaces = [], globalSkills = [], t, busy, request, skillScope, setSkillScope, skillWorkspaceId, setSkillWorkspaceId, projectWorkspaceId, setProjectWorkspaceId, managedSkills, setManagedSkills, skillDraft, setSkillDraft, api, setBusy }) {
      const constraintWorkspaces = Array.isArray(data?.constraints?.workspaces) ? data.constraints.workspaces : []
      const providedSkillWorkspaces = Array.isArray(data?.skills?.workspaces) ? data.skills.workspaces : []
      const providedWorkspaces = constraintWorkspaces.length ? constraintWorkspaces : providedSkillWorkspaces
      const workspaceList = Array.isArray(workspaces) && workspaces.length ? workspaces : providedWorkspaces
      const workspaceId = projectWorkspaceId || workspaceList[0]?.id || ''
      const workspaceGroups = workspaceList.map(workspace => {
        const provided = providedSkillWorkspaces.find(group => group.id === workspace.id)
        return {
          id: workspace.id,
          title: workspace.title || workspace.id,
          skills: Array.isArray(provided?.skills) ? provided.skills : (workspace.id === workspaceId ? managedSkills : []),
          readOnly: false,
        }
      })
      const globalSkillList = Array.isArray(globalSkills) && globalSkills.length ? globalSkills : (data?.skills?.global || [])

      const edit = async file => {
        setBusy?.(true)
        try {
          const result = await request(`${api}/skills?workspaceId=${encodeURIComponent(workspaceId)}&file=${encodeURIComponent(file)}`)
          const skill = result.skill
          setSkillDraft({ file: skill.file, name: skill.name || '', content: skill.content || '', version: skill.version })
        } finally { setBusy?.(false) }
      }
      const submit = async event => {
        event.preventDefault()
        if (!workspaceId) return
        setBusy?.(true)
        try {
          const editing = Boolean(skillDraft.file)
          const body = editing
            ? { workspaceId, file: skillDraft.file, version: skillDraft.version, content: skillDraft.content }
            : { workspaceId, name: skillDraft.name, content: skillDraft.content.replace(/(^---\r?\nname:\s*)[^\r\n]+/m, (_line, prefix) => `${prefix}${skillDraft.name}`) }
          const result = await request(`${api}/skills`, { method: editing ? 'PUT' : 'POST', body: JSON.stringify(body) })
          const saved = result.skill
          const summary = { file: saved.file, name: saved.name, size: saved.size, version: saved.version }
          setManagedSkills(current => editing ? current.map(item => item.file === saved.file ? summary : item) : [...current, summary])
          setSkillDraft({ name: '', content: '', file: '' })
        } finally { setBusy?.(false) }
      }
      const remove = async () => {
        if (!skillDraft.file) return
        setBusy?.(true)
        try {
          await request(`${api}/skills`, { method: 'DELETE', body: JSON.stringify({ workspaceId, file: skillDraft.file, version: skillDraft.version }) })
          setManagedSkills(current => current.filter(item => item.file !== skillDraft.file))
          setSkillDraft({ name: '', content: '', file: '' })
        } finally { setBusy?.(false) }
      }
      const effectiveScope = skillWorkspaceId !== 'global' ? 'workspace' : skillScope
      const summaryWorkspaceId = skillWorkspaceId !== 'global' ? skillWorkspaceId : workspaceList[0]?.id || ''
      const allGroups = [{ id: 'global', title: t('global'), skills: globalSkillList, readOnly: true }, ...workspaceGroups]
      const scopeGroups = effectiveScope === 'all' ? allGroups : effectiveScope === 'global' ? [allGroups[0]] : workspaceGroups.filter(group => group.id === summaryWorkspaceId)
      return h('section', { className: 'as-content' }, [
        h('div', { key: 'heading', className: 'heading' }, [
          h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'Native Capability'), h('h2', { key: 'h2', id: 'as-page-heading' }, t('skills')), h('p', { key: 'p' }, '全局 Skill 只读；Workspace Skill 受注册 workspace 和版本保护。')]),
          h('div', { key: 'scope', className: 'skills-scope' }, [
            h('button', { key: 'all', type: 'button', className: `scope${skillScope === 'all' ? ' active' : ''}`, onClick: () => setSkillScope('all') }, '全部'),
            h('button', { key: 'global', type: 'button', className: `scope${skillScope === 'global' ? ' active' : ''}`, onClick: () => setSkillScope('global') }, t('global')),
            h('button', { key: 'workspace', type: 'button', className: `scope${skillScope === 'workspace' ? ' active' : ''}`, onClick: () => setSkillScope('workspace') }, t('workspace')),
          ]),
        ]),
        h('div', { key: 'mcp', className: 'card', 'data-unavailable': true, style: { marginBottom: '12px' } }, [h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, 'MCP'), h('span', { key: 'status', className: 'badge' }, t('unavailable'))]), h('p', { key: 'note' }, t('mcpPlaceholder'))]),
        h('div', { key: 'project', className: 'card' }, [
          h('div', { key: 'head', className: 'card-top' }, [h('h3', { key: 'title' }, t('projectSkills')), workspaceList.length ? h('button', { key: 'new', type: 'button', className: 'ghost', 'aria-label': 'newSkill', onClick: () => setSkillDraft({ name: 'new-skill', file: '', content: '---\nname: new-skill\ndescription: "Project Skill"\n---\n\n# New Skill\n' }) }, t('newSkill')) : null]),
          workspaceList.length ? h('label', { key: 'workspace', className: 'as-field' }, [t('chooseWorkspace'), h('select', { value: workspaceId, disabled: Boolean(busy || skillDraft.file), 'aria-label': 'chooseWorkspace', onChange: event => { setProjectWorkspaceId(event.target.value); setSkillWorkspaceId(event.target.value); setSkillDraft({ name: '', content: '', file: '' }) } }, workspaceList.map(group => h('option', { key: group.id, value: group.id }, group.title)))]) : h('p', { key: 'none', className: 'as-note' }, t('noWorkspaces')),
          managedSkills.length ? h('div', { key: 'list', className: 'as-skill-list' }, managedSkills.slice(0, 250).map(item => h('div', { key: item.file, className: 'row' }, [h('div', { key: 'name' }, [h('strong', { key: 'name' }, limited(item.name, 160)), h('span', { key: 'size' }, `${item.size ?? '—'} bytes`) ]), h('div', { key: 'actions', className: 'as-actions' }, [h('button', { key: 'edit', type: 'button', className: 'ghost', disabled: busy, 'aria-label': 'editSkill', onClick: () => void edit(item.file) }, t('editSkill')), h('button', { key: 'delete', type: 'button', className: 'ghost', disabled: busy, 'aria-label': `${t('deleteSkill')} ${limited(item.name, 80)}`, onClick: () => void request(`${api}/skills`, { method: 'DELETE', body: JSON.stringify({ workspaceId, file: item.file, version: item.version }) }).then(() => setManagedSkills(current => current.filter(skill => skill.file !== item.file))).catch(() => {}) }, t('deleteSkill'))]) ]))) : h('p', { key: 'empty', className: 'as-note' }, t('noProjectSkills')),
          skillDraft.name ? h('form', { key: 'editor', className: 'as-form as-skill-editor', onSubmit: event => void submit(event) }, [
            h('label', { key: 'name', className: 'as-field' }, [t('skillName'), h('input', { value: skillDraft.name, disabled: Boolean(skillDraft.file), maxLength: 80, required: true, pattern: '[a-z0-9]+(-[a-z0-9]+)*', onChange: event => setSkillDraft(current => ({ ...current, name: event.target.value, content: current.file ? current.content : current.content.replace(/(^---\r?\nname:\s*)[^\r\n]+/m, (_line, prefix) => `${prefix}${event.target.value}`) })) })]),
            h('label', { key: 'content', className: 'as-field' }, [t('skillContent'), h('textarea', { value: skillDraft.content, maxLength: 131072, required: true, 'aria-label': 'skillContent', onChange: event => setSkillDraft(current => ({ ...current, content: event.target.value })) })]),
            h('div', { key: 'actions', className: 'as-actions' }, [h('button', { key: 'save', type: 'submit', className: 'as-button', disabled: Boolean(busy || !workspaceId) }, t('saveSkill')), h('button', { key: 'cancel', type: 'button', className: 'as-button as-button-secondary', onClick: () => setSkillDraft({ name: '', content: '', file: '' }) }, t('cancel')), skillDraft.file ? h('button', { key: 'delete', type: 'button', className: 'as-button as-button-danger', 'aria-label': 'deleteSkill', onClick: () => void remove() }, t('deleteSkill')) : null]),
          ]) : null,
        ]),
        h('div', { key: 'summaries', className: 'card', style: { marginTop: '12px' } }, [
          h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, 'Skill 摘要'), h('label', { key: 'scope', className: 'as-field', style: { minWidth: '120px' } }, [t('chooseScope'), h('select', { value: skillScope, onChange: event => setSkillScope(event.target.value) }, [h('option', { key: 'all', value: 'all' }, '全部'), h('option', { key: 'global', value: 'global' }, t('global')), h('option', { key: 'workspace', value: 'workspace' }, t('workspace'))])])]),
          effectiveScope === 'workspace' ? h('label', { key: 'workspace-choice', className: 'as-field' }, [t('chooseWorkspace'), h('select', { value: summaryWorkspaceId, onChange: event => { setSkillWorkspaceId(event.target.value); setProjectWorkspaceId(event.target.value); setSkillDraft({ name: '', content: '', file: '' }) } }, workspaceList.map(group => h('option', { key: group.id, value: group.id }, group.title)))]) : null,
          h('div', { key: 'groups', className: 'list' }, [
            ...scopeGroups.flatMap(group => [
              h('h4', { key: `${group.id}-heading` }, `${group.title}${group.readOnly ? ' · 只读' : ' · 可编辑'}`),
              ...group.skills.slice(0, 250).map(item => h('div', { key: `${group.id}-${item.name}`, className: 'row' }, [h('div', { key: 'body' }, [h('strong', { key: 'name' }, limited(item.name, 160)), h('span', { key: 'description' }, limited(item.description, 500))]), h('span', { key: 'badge', className: 'badge' }, group.readOnly ? 'read-only' : 'workspace')])),
            ]),
            scopeGroups.length && !scopeGroups.some(group => group.skills.length) ? h('p', { key: 'empty', className: 'as-note' }, t('noSkills')) : null,
          ]),
        ]),
      ])
    },
  },
})

function limited(value, length) { return typeof value === 'string' ? value.slice(0, length) : '' }
