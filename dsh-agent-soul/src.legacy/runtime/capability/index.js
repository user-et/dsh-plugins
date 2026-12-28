/**
 * Capability boundary.
 *
 * Agent Soul does not own a second Skill or MCP registry. The runtime API
 * projects the DSH-native registries through this capability boundary.
 */
export const capabilityBoundary = Object.freeze({
  owner: 'dsh-native-registry',
  manages: false,
})

export function canProjectSkills(skills) {
  return typeof skills?.list === 'function'
}
