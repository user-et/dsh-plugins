export function createExtractionScheduler({
  run, intervalMs = 86_400_000, setTimer = setInterval, clearTimer = clearInterval, onError = () => {},
} = {}) {
  if (typeof run !== 'function') throw new TypeError('extraction scheduler requires a run function')
  let timer = null
  let active = false
  const tick = async () => {
    if (active) return { skipped: true, reason: 'extraction-in-progress' }
    active = true
    try { return await run() }
    catch (error) { onError(error); return { error: error?.message || 'extraction-failed' } }
    finally { active = false }
  }
  const stop = () => {
    if (timer !== null) { clearTimer(timer); timer = null }
  }
  const start = () => {
    if (timer === null) {
      timer = setTimer(() => { void tick() }, intervalMs)
      timer?.unref?.()
    }
    return stop
  }
  return { start, stop, tick }
}
