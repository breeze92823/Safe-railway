import { AUDIO } from '../config.js'
import * as audio from './audio.js'
import * as synth from './synth.js'

// Lasso, falling, shoving and riding sound (Phase 8). One-shots through the audio manager
// (3-5 variants, pitch variation, the caps in AUDIO.sounds; 3D, stereo on Low) plus two
// loops with their own gain: the dust scrape while you are towed and the wind rush at a
// gallop on your own horse. whirl's rate follows the swing speed.

export function createLassoAudio() {
  let scrape = null
  let rush = null
  const at = { x: 0, y: 0, z: 0 }
  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    const idle = () => new Promise((r) => setTimeout(r, 0))
    const S = AUDIO.sounds
    const list = (fn, n, off = 0) => Array.from({ length: n }, (_, v) => audio.makeBuffer([fn(sr, v + off)]))
    audio.register('whirl', list(synth.lassoWhirl, 4), { bus: 'effects', ...S.whirl })
    audio.register('throw', list(synth.ropeThrow, 4), { bus: 'effects', ...S.throw })
    await idle()
    audio.register('ropeCreak', list(synth.ropeCreak, 4), { bus: 'effects', ...S.ropeCreak })
    audio.register('ropeSnap', list(synth.ropeSnap, 3), { bus: 'effects', ...S.ropeSnap })
    audio.register('ropeSlap', list(synth.ropeSlap, 3), { bus: 'effects', ...S.ropeSlap })
    await idle()
    audio.register('scrape', list(synth.thud, 3, 8), { bus: 'effects', ...S.scrape })
    audio.register('shove', list(synth.shoveHit, 4), { bus: 'effects', ...S.shove })
    audio.register('ragThud', list(synth.thud, 4, 3), { bus: 'effects', ...S.ragThud })
    audio.register('mash', list(synth.tick, 3), { bus: 'interface', ...S.mash })
    await idle()
    scrape = audio.loop(audio.makeBuffer([synth.scrapeLoop(sr)]), 'effects')
    rush = audio.loop(audio.makeBuffer([synth.roofWindLoop(sr, 0), synth.roofWindLoop(sr, 1)]), 'ambience')
  })
  return {
    // p: world position or null (not positional). opts: gain, rate.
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
    // The dust scrape while you are towed: level 0..1, rate follows the speed.
    scrape(level, rate = 1) {
      if (!scrape) return
      scrape.setGain(level * AUDIO.drag.gain, 0.08)
      if (level > 0) scrape.setRate(rate)
    },
    // Wind rush on a galloping horse: level 0..1.
    rush(level, rate = 1) {
      if (!rush) return
      rush.setGain(level * AUDIO.ride.gain, 0.2)
      if (level > 0) rush.setRate(rate)
    },
    pos: at,
  }
}
