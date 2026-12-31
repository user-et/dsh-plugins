globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createBodyFeature: {
    page({ h, data, t, busy, toggleModule }) {
      const enabled = Boolean(data?.modules?.live2d ?? data?.modules?.body)
      return h('section', { className: 'as-content' }, [
        h('div', { key: 'heading', className: 'heading' }, [
          h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'Presentation Body'), h('h2', { key: 'h2', id: 'as-page-heading' }, t('body')), h('p', { key: 'p' }, 'Live2D 只负责呈现和生命周期。')]),
          h('div', { key: 'control', className: 'as-actions' }, [
            h('span', { key: 'status', className: 'as-note' }, t(enabled ? 'enabled' : 'disabled')),
            h('button', { key: 'switch', type: 'button', className: `switch${enabled ? ' on' : ''}`, role: 'switch', 'aria-labelledby': 'as-module-label-live2d', 'aria-checked': enabled, disabled: Boolean(busy), onClick: () => toggleModule('body') }),
            h('span', { key: 'label', id: 'as-module-label-live2d', className: 'as-sr-only' }, t('body')),
          ]),
        ]),
        h('div', { key: 'grid', className: 'grid' }, [
          h('div', { key: 'visual', className: 'card wide as-body-stage-card' }, [
            h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, t('bodyOverlay'))]),
            h('div', { key: 'stage', className: 'as-body-stage' }, h('div', { key: 'avatar', className: 'as-body-avatar' }, '✦')),
          ]),
          h('div', { key: 'framework', className: 'card' }, [
            h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, '载体配置'), h('span', { key: 'badge', className: 'badge' }, t('body'))]),
            h('div', { key: 'overlay', className: 'setting' }, [h('div', { key: 'body' }, [h('strong', { key: 'label' }, t('bodyOverlay')), h('span', { key: 'value' }, t('bodyOverlayValue'))])]),
            h('div', { key: 'model', className: 'setting' }, [h('div', { key: 'body' }, [h('strong', { key: 'label' }, t('bodyModel')), h('span', { key: 'value' }, t('bodyModelValue'))])]),
            h('p', { key: 'note', className: 'as-note' }, t('bodyConfigNote')),
          ]),
        ]),
      ])
    },
  },
})
