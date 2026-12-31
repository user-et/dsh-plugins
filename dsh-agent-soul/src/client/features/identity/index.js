globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createIdentityFeature({ h, data, t }) {
    const identity = data?.identity || data?.persona || {}
    const enabled = Boolean(data?.modules?.identity ?? true)
    return h('section', { className: 'as-content as-content-narrow' }, [
      h('div', { key: 'heading', className: 'heading' }, [
        h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'Identity'), h('h2', { key: 'h2', id: 'as-page-heading' }, t('identity')), h('p', { key: 'p' }, '身份和表达基调的只读投影。')]),
      ]),
      h('div', { key: 'grid', className: 'grid' }, [
        h('div', { key: 'identity', className: 'card wide' }, [
          h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, t('identityRole')), h('span', { key: 'badge', className: `badge ${enabled ? 'ok' : 'off'}` }, enabled ? t('enabled') : t('disabled'))]),
          h('div', { key: 'name', className: 'as-profile-name' }, identity.name || t('identity')),
          h('p', { key: 'text', className: 'as-profile-description' }, identity.description || identity.persona || identity.name || t('identityUnavailable')),
          h('p', { key: 'note' }, '当前身份没有独立编辑 API，来自 status projection。'),
        ]),
        h('div', { key: 'status', className: 'card' }, [
          h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, '投影状态'), h('span', { key: 'badge', className: `badge ${enabled ? 'ok' : 'off'}` }, enabled ? '在线' : '不可用')]),
          h('div', { key: 'rows', className: 'as-kv-list' }, [
            h('div', { key: 'source', className: 'as-kv' }, [h('span', { key: 'label' }, '来源'), h('b', { key: 'value' }, 'status identity projection')]),
            h('div', { key: 'mode', className: 'as-kv' }, [h('span', { key: 'label' }, '模式'), h('b', { key: 'value' }, '只读')]),
          ]),
        ]),
      ]),
    ])
  },
})
