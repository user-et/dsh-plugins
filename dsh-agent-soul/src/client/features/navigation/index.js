/* Sidebar navigation capability. The page registry is supplied by the app so
 * the same interaction can be reused without owning page data or API state. */
globalThis.AgentSoulClientFeatures = Object.assign(globalThis.AgentSoulClientFeatures || {}, {
  createNavigationFeature({ h, pages, activePage, onNavigate, t }) {
    const onKeyDown = (event, index) => {
      const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }
      if (!(event.key in keys)) return
      event.preventDefault()
      const next = (index + keys[event.key] + pages.length) % pages.length
      onNavigate(pages[next].id)
      event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
    }

    return h('nav', { className: 'as-sidebar-nav', 'aria-label': t('pageNavigation') }, pages.map((page, index) => h('button', {
      key: page.id,
      id: `as-nav-${page.id}`,
      type: 'button',
      className: 'as-nav-item',
      'data-page-key': page.id,
      'aria-current': activePage === page.id ? 'location' : undefined,
      'aria-controls': 'as-panel',
      onClick: () => onNavigate(page.id),
      onKeyDown: event => onKeyDown(event, index),
    }, t(page.label))))
  },
})
