import { AUDIO } from '../config.js'
import * as audio from './audio.js'
import * as synth from './synth.js'

// Cab and boiler sound. One-shots (shovel, coal, door, lever ratchet, valve,
// hammer, burst, warning bell, chime) go through the audio manager with their
// caps, cooldowns and pitch variation (AUDIO.sounds). Continuous sounds are
// loops whose gain follows the engine: whistle, safety valve, brake squeal,
// steam hiss and fire roar (5 loop voices, silent when idle). The warning bell
// has priority, so it ducks the rest of the mix.

export function vibrate(pattern) {
  try {
    // Browsers refuse (and log) vibration before the first tap.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
    navigator.vibrate?.(pattern)
  } catch {
    // Not allowed (iframe policy) or not supported.
  }
}

export function createEngineAudio() {
  let ready = false
  const loops = {}
  let whistleKind = ''
  let builtWhistle = ''

  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    const idle = () => new Promise((r) => setTimeout(r, 0))
    const S = AUDIO.sounds
    const reg = (name, make, variants) => {
      const list = []
      for (let v = 0; v < variants; v++) list.push(audio.makeBuffer([make(sr, v)]))
      audio.register(name, list, { bus: 'effects', ...S[name] })
    }
    reg('shovel', synth.shovel, 4)
    reg('coalHit', synth.coalHit, 3)
    await idle()
    reg('door', synth.clank, 3)
    reg('lever', synth.ratchet, 3)
    reg('valve', synth.valve, 2)
    await idle()
    reg('hammer', synth.hammer, 4)
    reg('burst', synth.burst, 1)
    reg('alarm', synth.alarm, 1)
    reg('chime', synth.chime, 1)
    reg('click', synth.click, 1)
    await idle()
    loops.whistle = audio.loop(audio.makeBuffer([synth.whistleLoop(sr, whistleKind)]), 'effects', { positional: true, echo: 0.9 })
    builtWhistle = whistleKind
    loops.safety = audio.loop(audio.makeBuffer([synth.safetyLoop(sr)]), 'effects', { positional: true })
    await idle()
    loops.squeal = audio.loop(audio.makeBuffer([synth.squealLoop(sr)]), 'effects', { positional: true })
    loops.hiss = audio.loop(audio.makeBuffer([synth.hissLoop(sr)]), 'effects', { positional: true })
    loops.roar = audio.loop(audio.makeBuffer([synth.roarLoop(sr)]), 'effects', { positional: true })
    ready = true
  })

  // Stereo fallback (Low preset): distance falloff by hand for loops.
  function falloff(x, y, z) {
    if (audio.isSpatialPreset()) return 1
    const L = audio.listener
    const d = Math.hypot(x - L.x, y - L.y, z - L.z)
    return 12 / (12 + Math.max(0, d - 6))
  }

  return {
    // Phase 10: the whistle cosmetic. Built when the browser is idle, swapped under the same gain.
    setWhistle(kind) {
      whistleKind = kind || ''
      if (!loops.whistle || builtWhistle === whistleKind) return
      builtWhistle = whistleKind
      const make = () => loops.whistle.setBuffer(audio.makeBuffer([synth.whistleLoop(audio.context().sampleRate, whistleKind)]))
      if (window.requestIdleCallback) requestIdleCallback(make, { timeout: 500 })
      else setTimeout(make, 30)
    },
    // name: registered sound; p: world position {x, y, z} or null (non-positional).
    play(name, p, opts = {}) {
      if (!ready) return false
      if (p) {
        opts.x = p.x
        opts.y = p.y
        opts.z = p.z
      }
      return audio.play(name, opts)
    },
    // Loop level 0..1 (times AUDIO.loops[name]) at world position p.
    loop(name, level, p, rate) {
      const l = loops[name]
      if (!l) return
      const g = level > 0.001 ? level * AUDIO.loops[name] * falloff(p.x, p.y, p.z) : 0
      if (g > 0) l.setPosition(p.x, p.y, p.z)
      l.setGain(g, name === 'whistle' ? 0.03 : 0.12)
      if (rate) l.setRate(rate)
    },
    get ready() {
      return ready
    },
  }
}
