globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createStateFeature({ h, data, t, onRefresh }) {
    const emotion = data?.state || data?.emotion || {}
    const energy = Number(emotion.energy)
    const energyPercent = Number.isFinite(energy) ? Math.max(0, Math.min(100, energy)) : 0
    return h('section', { className: 'as-content' }, [
      h('div', { key: 'heading', className: 'heading' }, [
        h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'State'), h('h2', { key: 'h2', id: 'as-page-heading' }, t('state')), h('p', { key: 'p' }, t('stateRole'))]),
        onRefresh ? h('button', { key: 'refresh', type: 'button', className: 'ghost', onClick: onRefresh }, t('refresh')) : null,
      ]),
      h('div', { key: 'grid', className: 'grid' }, [
        h('div', { key: 'energy', className: 'card' }, [
          h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, t('energy')), h('span', { key: 'badge', className: 'badge ok' }, '当前')]),
          h('div', { key: 'metric', className: 'metric' }, [String(emotion.energy ?? '—'), h('small', { key: 'unit' }, '/100')]),
          h('div', { key: 'meter', className: 'as-meter', role: 'progressbar', 'aria-label': t('energy'), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': energyPercent }, h('span', { key: 'fill', style: { width: `${energyPercent}%` } })),
        ]),
        h('div', { key: 'mood', className: 'card' }, [
          h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, t('mood')), h('span', { key: 'badge', className: 'badge' }, '运行态')]),
          h('div', { key: 'metric', className: 'metric' }, String(emotion.mood ?? '—')),
          h('p', { key: 'note', className: 'as-note' }, '当前会话情绪投影'),
        ]),
        h('div', { key: 'tone', className: 'card' }, [
          h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, t('tone')), h('span', { key: 'badge', className: 'badge' }, '表达')]),
          h('div', { key: 'metric', className: 'metric' }, String(emotion.tone ?? '—')),
          h('p', { key: 'note', className: 'as-note' }, '影响回复语气与节奏'),
        ]),
      ]),
    ])
  },
})
