import { EmotionState, defaultEmotionOptions, formatEmotionStatus, getToneModifier } from './emotion.js'

export { EmotionState, defaultEmotionOptions, formatEmotionStatus, getToneModifier }

/**
 * Create state for one runtime/profile. Deliberately no module-level instance:
 * profile state must never leak across runtime creation or plugin reloads.
 */
export function createState(options = {}) {
  return new EmotionState(options)
}

export function apply(ctx, config = {}) {
  const state = createState(config.emotion ?? config)
  const enabled = () => config.enabled !== false && config.stateEnabled?.() !== false
  const thresholds = config.thresholds ?? config
  const disposers = []

  if (ctx?.on) {
    disposers.push(ctx.on('session/event', (_session, event) => {
      if (enabled() && event?.type === 'user/message') state.interact()
    }))
  }
  const installPrompt = systemPrompt => {
    if (typeof systemPrompt?.section !== 'function') return
    disposers.push(systemPrompt.section({
      name: 'agent-soul-state',
      order: 45,
      text: () => enabled() ? getToneModifier(state.snapshot(), thresholds) : '',
    }))
  }
  // Cordis services must be obtained through inject; direct property access
  // throws when the optional service is not present in the host composition.
  if (typeof ctx?.inject === 'function') ctx.inject(['systemPrompt'], installPrompt)
  else installPrompt(ctx?.systemPrompt)

  const dispose = () => disposers.splice(0).forEach(item => item?.())
  dispose.state = state
  dispose.snapshot = () => state.snapshot()
  dispose.checkEmotion = () => {
    state.recover()
    return formatEmotionStatus(state.snapshot(), thresholds)
  }
  return dispose
}
