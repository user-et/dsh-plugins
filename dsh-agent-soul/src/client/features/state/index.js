globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createStateFeature({ h, data, t, onRefresh }) {
    const emotion = data?.state || data?.emotion || {}
    return h('section', { className: 'as-content' }, [
      h('div', { key: 'heading', className: 'heading' }, [
        h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'State'), h('h2', { key: 'h2', id: 'as-page-heading' }, t('state')), h('p', { key: 'p' }, t('stateRole'))]),
        onRefresh ? h('button', { key: 'refresh', type: 'button', className: 'ghost', onClick: onRefresh }, t('refresh')) : null,
      ]),
      h('div', { key: 'grid', className: 'grid' }, [
        h('div', { key: 'energy', className: 'card' }, [h('h3', { key: 'title' }, t('energy')), h('div', { key: 'metric', className: 'metric' }, [String(emotion.energy ?? '—'), h('small', { key: 'unit' }, '/100')])]),
        h('div', { key: 'mood', className: 'card' }, [h('h3', { key: 'title' }, t('mood')), h('div', { key: 'metric', className: 'metric' }, String(emotion.mood ?? '—'))]),
        h('div', { key: 'tone', className: 'card' }, [h('h3', { key: 'title' }, t('tone')), h('div', { key: 'metric', className: 'metric' }, String(emotion.tone ?? '—'))]),
      ]),
    ])
  },
})
