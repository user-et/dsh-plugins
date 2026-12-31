/** Explicit write policy for host-admin UI mutations under the selected root. */
export function writePolicyForRoot(root) {
  return { mode: 'workspace-write', workspaceRoot: root }
}
