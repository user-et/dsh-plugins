globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createIdentityFeature({ h, data, t }) {
    const identity = data?.identity || data?.persona || {}
    return h('section', { className: 'as-content', 'aria-labelledby': 'as-page-heading' }, [
      h('h2', { key: 'heading', id: 'as-page-heading' }, t('identity')),
      h('section', { key: 'identity', className: 'as-section' }, [
        h('h3', { key: 'title' }, t('identityRole')),
        identity.name || identity.description ? h('p', { key: 'text', className: 'as-note' }, identity.description || identity.name) : h('p', { key: 'empty', className: 'as-note' }, t('identityUnavailable')),
      ]),
    ])
  },
})
