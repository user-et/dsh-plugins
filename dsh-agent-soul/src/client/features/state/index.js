globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createStateFeature({ h, data, t }) {
    const emotion = data?.emotion || {}
    return h('section', { className: 'as-content', 'aria-labelledby': 'as-page-heading' }, [
      h('h2', { key: 'heading', id: 'as-page-heading' }, t('state')),
      h('section', { key: 'state', className: 'as-section' }, [
        h('h3', { key: 'title' }, t('stateRole')),
        h('p', { key: 'energy', className: 'as-note' }, `${t('energy')} ${emotion.energy ?? '—'}`),
        h('p', { key: 'mood', className: 'as-note' }, `${t('mood')} ${emotion.mood ?? '—'}`),
        h('p', { key: 'tone', className: 'as-note' }, `${t('tone')} ${emotion.tone ?? '—'}`),
      ]),
    ])
  },
})
