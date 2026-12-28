// Body is a Client-owned overlay. Runtime exposes only the module switch and
// status projection; it does not own a renderer or model storage.
export const bodyBoundary = Object.freeze({ owner: 'client-shell-overlay', runtimeState: 'module-status-only' })
