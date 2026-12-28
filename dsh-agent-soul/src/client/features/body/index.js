globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createBodyFeature: {
    page({ h, data, t, busy, toggleModule }) {
      const enabled = Boolean(data?.modules?.live2d ?? data?.modules?.body)
      return h('section', { className: 'as-content', 'aria-labelledby': 'as-page-heading' }, [
        h('h2', { key: 'heading', id: 'as-page-heading' }, t('body')),
        h('section', { key: 'framework', className: 'as-section' }, [
          h('h3', { key: 'title' }, t('bodyOverlay')),
          h('p', { key: 'value', className: 'as-note' }, t('bodyOverlayValue')),
          h('h3', { key: 'model' }, t('bodyModel')),
          h('p', { key: 'model-value', className: 'as-note' }, t('bodyModelValue')),
          h('p', { key: 'note', className: 'as-note' }, t('bodyConfigNote')),
        ]),
        h('div', { className: 'as-module-switch' }, [
          h('span', { key: 'label', id: 'as-module-label-live2d' }, t('body')),
          h('button', { key: 'switch', type: 'button', className: 'as-button', role: 'switch', 'aria-labelledby': 'as-module-label-live2d', 'aria-checked': enabled, disabled: busy, onClick: () => toggleModule('body') }, enabled ? t('enabled') : t('disabled')),
        ]),
      ])
    },
  },
})
