export interface EmotionOptions {
  initialEnergy: number
  baselineMood: number
  moodChangeRange: number
  energyCostPerMessage: number
  recoveryDelayMs: number
  recoveryIntervalMs: number
  energyRecoveryPerInterval: number
  moodRecoveryRatio: number
}

export interface EmotionSnapshot {
  energy: number
  mood: number
}

export interface ToneThresholds {
  tiredEnergyThreshold: number
  highMoodThreshold: number
  lowMoodThreshold: number
}

export function getToneModifier(state: EmotionSnapshot, thresholds: ToneThresholds): string {
  if (state.energy < thresholds.tiredEnergyThreshold) return '（疲惫，回复简短，少用感叹号）'
  if (state.mood > thresholds.highMoodThreshold) return '（心情很好，语气轻快，可用语气词）'
  if (state.mood < thresholds.lowMoodThreshold) return '（心情低落，语气偏冷淡，不主动展开话题）'
  return ''
}

export function formatEmotionStatus(state: EmotionSnapshot, thresholds: ToneThresholds): string {
  const tone = getToneModifier(state, thresholds).replace(/[（）]/g, '') || '语气平稳'
  return `全局共享状态：精力 ${Math.round(state.energy)}/100，心情 ${Math.round(state.mood)}/100；当前语气：${tone}`
}

export const defaultEmotionOptions: EmotionOptions = {
  initialEnergy: 80,
  baselineMood: 65,
  moodChangeRange: 10,
  energyCostPerMessage: 1,
  recoveryDelayMs: 5 * 60 * 1000,
  recoveryIntervalMs: 60 * 1000,
  energyRecoveryPerInterval: 2,
  moodRecoveryRatio: 0.15,
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback

function normalizeOptions(options: EmotionOptions): EmotionOptions {
  return {
    initialEnergy: clamp(finite(options.initialEnergy, defaultEmotionOptions.initialEnergy), 0, 100),
    baselineMood: clamp(finite(options.baselineMood, defaultEmotionOptions.baselineMood), 0, 100),
    moodChangeRange: clamp(finite(options.moodChangeRange, defaultEmotionOptions.moodChangeRange), 0, 200),
    energyCostPerMessage: clamp(finite(options.energyCostPerMessage, defaultEmotionOptions.energyCostPerMessage), 0, 100),
    recoveryDelayMs: Math.max(0, finite(options.recoveryDelayMs, defaultEmotionOptions.recoveryDelayMs)),
    recoveryIntervalMs: Math.max(1, finite(options.recoveryIntervalMs, defaultEmotionOptions.recoveryIntervalMs)),
    energyRecoveryPerInterval: clamp(finite(options.energyRecoveryPerInterval, defaultEmotionOptions.energyRecoveryPerInterval), 0, 100),
    moodRecoveryRatio: clamp(finite(options.moodRecoveryRatio, defaultEmotionOptions.moodRecoveryRatio), 0, 1),
  }
}

export class EmotionState {
  private options: EmotionOptions
  private energy: number
  private mood: number
  private lastInteraction: number
  private lastRecovery: number

  constructor(options: EmotionOptions = defaultEmotionOptions, private readonly random = Math.random, now = Date.now()) {
    this.options = normalizeOptions(options)
    this.energy = this.options.initialEnergy
    this.mood = this.options.baselineMood
    this.lastInteraction = now
    this.lastRecovery = now
  }

  configure(options: EmotionOptions) {
    this.options = normalizeOptions(options)
    this.energy = clamp(this.energy, 0, 100)
    this.mood = clamp(this.mood, 0, 100)
  }

  interact(now = Date.now()) {
    const halfRange = Math.max(0, this.options.moodChangeRange) / 2
    const delta = (clamp(this.random(), 0, 1) * 2 - 1) * halfRange
    this.mood = clamp(this.mood + delta, 0, 100)
    this.energy = clamp(this.energy - Math.max(0, this.options.energyCostPerMessage), 0, 100)
    this.lastInteraction = now
    this.lastRecovery = now
  }

  recover(now = Date.now()) {
    const interval = this.options.recoveryIntervalMs
    const recoveryStart = this.lastInteraction + this.options.recoveryDelayMs
    const anchor = Math.max(this.lastRecovery, recoveryStart)
    const intervals = Math.floor((now - anchor) / interval)
    if (intervals <= 0) return

    this.energy = clamp(this.energy + intervals * this.options.energyRecoveryPerInterval, 0, 100)
    const moodRetention = 1 - this.options.moodRecoveryRatio
    this.mood = this.options.baselineMood + (this.mood - this.options.baselineMood) * moodRetention ** intervals
    this.lastRecovery = anchor + intervals * interval
  }

  snapshot(): EmotionSnapshot {
    return { energy: this.energy, mood: this.mood }
  }
}
