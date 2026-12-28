/** Body is owned by the Client shell overlay; runtime owns no renderer/state. */
export const bodyBoundary = Object.freeze({
  owner: 'client-shell-overlay',
  runtimeState: 'module-status-only',
})
