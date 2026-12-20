import { AUDIO } from '../config.js'
import * as audio from './audio.js'
import * as synth from './synth.js'

// Station sound. One-shots through the audio manager with their caps (AUDIO.sounds):
// passengers' footsteps on the boards and the coach iron (`pstep_*`, their own
// voices so the player's steps are never starved), the station bell, the spout
// chain, the spout clank, splashes and the bench creak as someone sits. Two
// loops: the crowd murmur at the waiting crowd and the water tower's gush
// (both positional; on Low a hand falloff like the cab loops).
// The work of rendering is spread over frames after the first tap.

export function createStationAudio() {
  let ready = false
  const loops = { murmur: null, gush: null }

  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    const idle = () => new Promise((r) => setTimeout(r, 0))
    const S = AUDIO.sounds
    const list = (fn, n) => Array.from({ length: n }, (_, v) => audio.makeBuffer([fn(sr, v)]))
    for (const mat of ['wood', 'metal']) {
      // Lighter than the player's own steps (variant offset keeps them distinct).
      audio.register(`pstep_${mat}`, Array.from({ length: 4 }, (_, v) => audio.makeBuffer([synth.footstep(sr, mat, v + 5)])), { bus: 'effects', ...S.pstep })
      await idle()
    }
    audio.register('bell', [audio.makeBuffer([synth.bell(sr)])], { bus: 'effects', ...S.bell })
    await idle()
    audio.register('chain', list(synth.chainRattle, 3), { bus: 'effects', ...S.chain })
    audio.register('spout', list(synth.clank, 2), { bus: 'effects', ...S.spout })
    audio.register('splash', list(synth.splash, 4), { bus: 'effects', ...S.splash })
    audio.register('seat', list(synth.creak, 2), { bus: 'effects', ...S.seat })
    audio.register('paper_open', [audio.makeBuffer([synth.paper(sr, 0)]), audio.makeBuffer([synth.paper(sr, 3)])], { bus: 'interface', ...S.paper })
    audio.register('paper_close', [audio.makeBuffer([synth.paper(sr, 1)]), audio.makeBuffer([synth.paper(sr, 4)])], { bus: 'interface', ...S.paper })
    audio.register('paper_turn', list((r, v) => synth.paper(r, 2 + v * 3), 3), { bus: 'interface', ...S.paper })
    await idle()
    loops.gush = audio.loop(audio.makeBuffer([synth.gushLoop(sr, 0), synth.gushLoop(sr, 1)]), 'effects', { positional: true })
    await idle()
    const n = Math.floor(sr * synth.MURMUR_SECONDS)
    const chans = [new Float32Array(n), new Float32Array(n)]
    for (let v = 0; v < 8; v++) {
      synth.murmurVoice(sr, v, chans[v & 1])
      await idle()
    }
    loops.murmur = audio.loop(audio.makeBuffer([synth.murmurFinish(sr, chans[0]), synth.murmurFinish(sr, chans[1])]), 'ambience', { positional: true })
    ready = true
  })

  function falloff(p, ref) {
    if (audio.isSpatialPreset()) return 1
    const L = audio.listener
    const d = Math.hypot(p.x - L.x, p.y - L.y, p.z - L.z)
    return ref / (ref + Math.max(0, d - ref * 0.5))
  }

  return {
    play(name, p, opts = {}) {
      if (!audio.isReady()) return false
      if (p) {
        opts.x = p.x
        opts.y = p.y
        opts.z = p.z
      }
      return audio.play(name, opts)
    },
    // level 0..1 at world position p (null = silent).
    murmur(level, p) {
      const l = loops.murmur
      if (!l) return
      const g = p && level > 0.001 ? level * AUDIO.murmur.gain * falloff(p, 10) : 0
      if (g > 0) l.setPosition(p.x, p.y, p.z)
      l.setGain(g, 0.6)
    },
    gush(level, p, rate = 1) {
      const l = loops.gush
      if (!l) return
      const g = p && level > 0.001 ? level * AUDIO.gush.gain * falloff(p, 8) : 0
      if (g > 0) l.setPosition(p.x, p.y, p.z)
      l.setGain(g, 0.12)
      l.setRate(rate)
    },
    get ready() {
      return ready
    },
  }
}
