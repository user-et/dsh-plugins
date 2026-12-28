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
          h('div', { key: 'visual', className: 'card wide', style: { display: 'grid', placeItems: 'center', minHeight: '220px', background: 'radial-gradient(circle at 50% 35%,#e8f1ff,transparent 42%),#f8fafc' } }, [
            h('div', { key: 'avatar', style: { width: '105px', height: '145px', display: 'grid', placeItems: 'center', border: '1px solid #bfdbfe', borderRadius: '52% 52% 42% 42%', color: '#60a5fa', background: 'linear-gradient(145deg,#fff,#dbeafe)', fontSize: '34px', boxShadow: '0 12px 32px rgba(59,130,246,.12)' } }, '✦'),
          ]),
          h('div', { key: 'framework', className: 'card' }, [
            h('div', { key: 'overlay', className: 'setting' }, [h('div', { key: 'body' }, [h('strong', { key: 'label' }, t('bodyOverlay')), h('span', { key: 'value' }, t('bodyOverlayValue'))])]),
            h('div', { key: 'model', className: 'setting' }, [h('div', { key: 'body' }, [h('strong', { key: 'label' }, t('bodyModel')), h('span', { key: 'value' }, t('bodyModelValue'))])]),
            h('p', { key: 'note', className: 'as-note' }, t('bodyConfigNote')),
          ]),
        ]),
      ])
    },
  },
})
