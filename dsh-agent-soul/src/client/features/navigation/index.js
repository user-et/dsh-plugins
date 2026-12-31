/* Sidebar navigation capability. The page registry is supplied by the app so
 * the same interaction can be reused without owning page data or API state. */
globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createNavigationFeature({ h, pages, activePage, onNavigate, t }) {
    const icons = {
      overview: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
      identity: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z',
      state: 'M3 12h4l2-6 4 12 2-6h6',
      mind: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 .8 1.5 1.8 1.5 3h5c0-1.2.5-2.2 1.5-3A6 6 0 0 0 12 3z',
      memory: 'M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2zM6 19h12',
      star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z',
      body: 'M4 21c0-4 3-7 8-7s8 3 8 7M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
      settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    }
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
          title: t(page.label),
          'aria-label': t(page.label),
          'aria-current': activePage === page.id ? 'location' : undefined,
          'aria-controls': 'as-panel',
          onClick: () => onNavigate(page.id),
          onKeyDown: event => onKeyDown(event, ordered.indexOf(page.id)),
        }, [
          h('svg', { key: 'icon', className: 'nav-icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' }, [
            h('path', { key: 'path', d: icons[page.id] || icons.overview }),
          ]),
          h('span', { key: 'label', className: 'nav-label' }, t(page.label)),
        ])),
      ]
    }))
  },
})
