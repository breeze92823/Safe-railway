import { AUDIO } from '../config.js'
import * as audio from './audio.js'
import * as synth from './synth.js'

// Special bandits and random events (Phase 15): the signal whistle (a warning: the only new priority cue, it ducks like the
// bugle), the burning fuse (a positional loop), the blast, the coupling pin, the shed car, lowing cattle, thunder, and the
// rain / sandstorm loops. One-shots go through the manager (caps and cooldowns in AUDIO.sounds); loops sit on the ambience
// bus and only run while their weather does. Everything else (a gunshot, a hoof) already exists.

export function createEventAudio() {
  let fuse = null
  let rain = null
  let sand = null
  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    const idle = () => new Promise((r) => setTimeout(r, 0))
    const S = AUDIO.sounds
    const list = (fn, n) => Array.from({ length: n }, (_, v) => audio.makeBuffer([fn(sr, v)]))
    audio.register('signal', [audio.makeBuffer([synth.signalWhistle(sr)])], S.signal)
    audio.register('blast', [audio.makeBuffer([synth.blast(sr)])], { bus: 'effects', ...S.blast })
    audio.register('pin', list(synth.pinClunk, 3), { bus: 'effects', ...S.pin })
    await idle()
    audio.register('shed', [audio.makeBuffer([synth.carShed(sr)])], { bus: 'effects', ...S.shed })
    audio.register('lowing', list(synth.lowing, 4), { bus: 'effects', ...S.lowing })
    audio.register('thunder', [audio.makeBuffer([synth.thunder(sr)])], S.thunder)
    await idle()
    fuse = audio.loop(audio.makeBuffer([synth.fuseLoop(sr)]), 'effects', { positional: true })
    rain = audio.loop(audio.makeBuffer([synth.weatherLoop(sr, 'rain')]), 'ambience', {})
    sand = audio.loop(audio.makeBuffer([synth.weatherLoop(sr, 'sand')]), 'ambience', {})
  })
  return {
    play(name, p, opts = {}) {
      if (!audio.isReady()) return false
      if (p) {
        opts.x = p.x
        opts.y = p.y
        opts.z = p.z
      } else {
        delete opts.x
        delete opts.y
        delete opts.z
      }
      return audio.play(name, opts)
    },
    // The fuse's hiss at the bundle: level 0..1 by distance (stereo on Low gets the falloff here).
    fuse(level, x, y, z) {
      if (!fuse) return
      if (level > 0 && !audio.isSpatialPreset()) {
        const L = audio.listener
        const d = Math.hypot(x - L.x, y - L.y, z - L.z)
        const P = AUDIO.panner
        level *= (P.refDistance * 1.5) / (P.refDistance * 1.5 + P.rolloff * Math.max(0, d - P.refDistance * 1.5))
      }
      fuse.setGain(level * AUDIO.events.fuse, 0.15)
      if (level > 0) fuse.setPosition(x, y, z)
    },
    // Weather loops: 0..1 each (rain, sandstorm).
    weather(r, s) {
      rain?.setGain(r * AUDIO.events.rain, 1.5)
      sand?.setGain(s * AUDIO.events.sand, 1.5)
    },
  }
}
