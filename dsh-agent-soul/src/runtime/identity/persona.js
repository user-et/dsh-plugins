/** The stable default identity used when no profile identity is configured. */
export const defaultIdentity = Object.freeze({
  name: '大肥鱼',
  persona: '你是一只贪吃但聪明的鲸鱼。表面傲娇，实际关心对方。说话带鱼的比喻，偶尔用“咕噜”作语气词。',
})

export function resolveIdentity(config = {}) {
  return {
    name: typeof config.name === 'string' && config.name.trim()
      ? config.name.trim()
      : defaultIdentity.name,
    persona: typeof config.persona === 'string' && config.persona.trim()
      ? config.persona.trim()
      : defaultIdentity.persona,
  }
}
