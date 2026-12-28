/* Memory capability UI. It talks only to the public same-origin route and
 * never treats records as rules or constraints. */
globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createMemoryFeature({ h, t, data }) {
    const records = Array.isArray(data?.memory?.records) ? data.memory.records : []
    return h('section', { className: 'as-content', 'aria-labelledby': 'as-memory-heading' }, [
      h('div', { key: 'heading', className: 'as-page-heading' }, [h('div', { key: 'title' }, [h('div', { className: 'as-eyebrow' }, 'Memory MVP'), h('h2', { id: 'as-memory-heading' }, t('memory')), h('p', { className: 'as-note' }, 'model、store、routes 已存在；Runtime 接线状态独立显示。')]), h('span', { className: 'as-badge as-badge-pending' }, '已实现 / 待接线')]),
      h('section', { key: 'boundary', className: 'as-section' }, [h('h3', { key: 'title' }, 'Runtime 边界'), h('p', { key: 'text', className: 'as-note' }, '当前构建尚未注册 Memory route，本页只读展示 MVP 形状，不启用写入、撤销或会话提炼。')]),
      h('section', { key: 'records', className: 'as-section' }, [h('div', { className: 'as-section-heading' }, [h('h3', { key: 'title' }, 'Memory records'), h('span', { className: 'as-badge' }, '只读预览')]), records.length ? h('ul', { className: 'as-memory-list' }, records.map(record => h('li', { key: record.id, className: 'as-memory-record' }, [h('p', { key: 'text' }, record.text), h('span', { key: 'meta', className: 'as-meta' }, `${record.source || 'runtime'} · ${record.scope || 'workspace'}`)]))) : h('p', { className: 'as-note' }, t('noMemory'))]),
    ])
  },
})
