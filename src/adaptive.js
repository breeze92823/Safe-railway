// Adaptive quality's decision logic (Phase 17d), pure so scripts/adaptive-test.mjs can drive it with a fake clock.
// `sample(seconds, fps)` is called about once a second with the frame rate of that second. It answers 'down' (the rate stayed under
// `target` for `window` seconds: step the preset down one notch), 'up' (it stayed above target x `up.margin` for `up.window` seconds,
// at least `up.cooldown` seconds after the last change, and only when `canUp` says there is a notch to give back: hysteresis, so a
// device on the edge does not flip-flop), or null. A change resets both timers and the warm-up (shaders compile, the world loads).
export function createAdaptive({ target, window, warmup, up }) {
  let low = 0
  let high = 0
  let warm = warmup
  let since = 0
  return {
    reset(w = warmup) {
      low = high = 0
      warm = w
      since = 0
    },
    // A tab switch or a load is not slowness.
    hold(w = 3) {
      warm = Math.max(warm, w)
    },
    sample(seconds, fps, canUp = false) {
      since += seconds
      if (warm > 0) {
        warm -= seconds
        return null
      }
      if (fps < target) {
        high = 0
        low += seconds
        if (low >= window) {
          low = 0
          this.reset()
          return 'down'
        }
        return null
      }
      low = 0
      if (canUp && fps >= target * up.margin && since >= up.cooldown) {
        high += seconds
        if (high >= up.window) {
          this.reset()
          return 'up'
        }
      } else high = 0
      return null
    },
    get state() {
      return { low, high, warm, since }
    },
  }
}
