/* Sidebar navigation capability. The page registry is supplied by the app so
 * the same interaction can be reused without owning page data or API state. */
globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createNavigationFeature({ h, pages, activePage, onNavigate, t }) {
    const groups = [
      { label: '运行核心', ids: ['overview', 'identity', 'state'] },
      { label: '治理与记忆', ids: ['mind', 'memory'] },
      { label: '能力与载体', ids: ['star', 'body'] },
      { label: '系统', ids: ['settings'] },
    ]
    const byId = new Map(pages.map(page => [page.id, page]))
    const ordered = groups.flatMap(group => group.ids.filter(id => byId.has(id)))
    const onKeyDown = (event, index) => {
      const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }
      if (!(event.key in keys)) return
      event.preventDefault()
      const next = (index + keys[event.key] + ordered.length) % ordered.length
      onNavigate(ordered[next])
      event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
    }

    return h('nav', { className: 'sidebar', 'aria-label': t('pageNavigation') }, groups.flatMap(group => {
      const groupPages = group.ids.map(id => byId.get(id)).filter(Boolean)
      if (!groupPages.length) return []
      return [
        h('div', { key: `group-${group.label}`, className: 'group' }, group.label),
        ...groupPages.map(page => h('button', {
          key: page.id,
          id: `as-nav-${page.id}`,
          type: 'button',
          className: 'nav',
          'data-page-key': page.id,
          'aria-current': activePage === page.id ? 'location' : undefined,
          'aria-controls': 'as-panel',
          onClick: () => onNavigate(page.id),
          onKeyDown: event => onKeyDown(event, ordered.indexOf(page.id)),
        }, t(page.label))),
      ]
    }))
  },
})
