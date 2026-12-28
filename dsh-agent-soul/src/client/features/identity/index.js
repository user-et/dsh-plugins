globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createIdentityFeature({ h, data, t }) {
    const identity = data?.identity || data?.persona || {}
    return h('section', { className: 'as-content' }, [
      h('div', { key: 'heading', className: 'heading' }, [
        h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'Identity'), h('h2', { key: 'h2', id: 'as-page-heading' }, t('identity')), h('p', { key: 'p' }, '身份和表达基调的只读投影。')]),
      ]),
      h('div', { key: 'grid', className: 'grid' }, [
        h('div', { key: 'identity', className: 'card wide' }, [
          h('h3', { key: 'title' }, identity.name || t('identityRole')),
          h('div', { key: 'metric', className: 'metric' }, identity.description || identity.persona || identity.name || t('identityUnavailable')),
          h('p', { key: 'text' }, '当前身份没有独立编辑 API，来自 status projection。'),
        ]),
        h('div', { key: 'status', className: 'card' }, [
          h('h3', { key: 'title' }, '状态'),
          h('div', { key: 'metric', className: 'metric' }, '在线'),
          h('p', { key: 'note' }, '来自 status projection。'),
        ]),
      ]),
    ])
  },
})
