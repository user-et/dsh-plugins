// Shared administration boundary. Storage ownership remains in each capability;
// this module only names the public operations used by Host routes and Client.
export const ADMIN_OPERATIONS = Object.freeze({
  modules: Object.freeze(['read', 'set']),
  agents: Object.freeze(['read', 'replace']),
  skills: Object.freeze(['list', 'create', 'replace', 'delete']),
})

export function isAdminOperation(area, operation) {
  return ADMIN_OPERATIONS[area]?.includes(operation) === true
}
