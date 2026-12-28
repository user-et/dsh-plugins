/* Memory capability UI. It talks only to the public same-origin route and
 * never treats records as rules or constraints. */
globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createMemoryFeature({ h, t, data }) {
    const records = Array.isArray(data?.memory?.records) ? data.memory.records : []
    return h('section', { className: 'as-content' }, [
      h('div', { key: 'heading', className: 'heading' }, [
        h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'Memory MVP'), h('h2', { key: 'h2', id: 'as-memory-heading' }, t('memory')), h('p', { key: 'p' }, '模型、store、routes 已存在；Runtime 接线状态独立显示。')]),
        h('span', { key: 'badge', className: 'badge pending' }, '已实现 / 待接线'),
      ]),
      h('div', { key: 'grid', className: 'grid' }, [
        h('div', { key: 'capability', className: 'card' }, [h('h3', { key: 'title' }, '当前能力'), h('div', { key: 'metric', className: 'metric' }, [String(records.length), h('small', { key: 'unit' }, '条记录')]), h('p', { key: 'note' }, '展示来源、时间、scope 和撤销状态。')]),
        h('div', { key: 'boundary', className: 'card wide' }, [h('h3', { key: 'title' }, 'Runtime 边界'), h('p', { key: 'text' }, '当前构建尚未注册 Memory route，本页只读展示 MVP 形状，不启用写入、撤销或会话提炼。')]),
      ]),
      h('div', { key: 'records', className: 'card', style: { marginTop: '12px' } }, [
        h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, 'Memory records'), h('span', { key: 'badge', className: 'badge' }, '只读预览')]),
        records.length ? h('div', { key: 'list', className: 'list' }, records.map(record => h('div', { key: record.id, className: 'row' }, [h('div', { key: 'body' }, [h('strong', { key: 'text' }, record.text), h('span', { key: 'meta' }, `${record.source || 'runtime'} · ${record.scope || 'workspace'}`)])]))) : h('p', { key: 'empty', className: 'as-note' }, t('noMemory')),
      ]),
    ])
  },
})
