// Game time scale: hit-stop (a catch, a shove: the world freezes for a few frames) and
// slow motion (someone tipping over a roof edge). The loop multiplies its frame time by
// `scale`; real time keeps running for the effects' own timers. Pooled: no allocation.
//
//   hitStop(s)            freeze (a tiny scale) for s real seconds; the longest request wins
//   slow(scale, hold, ease) ease to `scale`, stay for `hold` real seconds, ease back
const state = { scale: 1, target: 1, hold: 0, ease: 0.12, stop: 0, floor: 0.04 }

export const timescale = {
  get scale() {
    return state.scale
  },
  get active() {
    return state.scale < 0.999
  },
  hitStop(seconds) {
    state.stop = Math.max(state.stop, seconds)
  },
  slow(scale, hold, ease = 0.12) {
    state.target = Math.min(state.target, scale)
    state.hold = Math.max(state.hold, hold)
    state.ease = ease
  },
  cancel() {
    state.stop = state.hold = 0
    state.target = 1
  },
  // Real frame time in; the scale to apply to game time out.
  update(realDt) {
    if (state.stop > 0) {
      state.stop -= realDt
      state.scale = state.floor
      return state.scale
    }
    if (state.hold > 0) state.hold -= realDt
    else state.target = 1
    const k = 1 - Math.exp(-realDt / Math.max(0.01, state.ease))
    state.scale += (state.target - state.scale) * k
    if (Math.abs(state.scale - 1) < 0.004 && state.target === 1) state.scale = 1
    return state.scale
  },
}
