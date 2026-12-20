import { AUDIO } from '../config.js'
import * as audio from './audio.js'
import * as synth from './synth.js'

// Bandit attack sound (Phase 7). One-shots through the audio manager, 3-5 variants each
// with pitch variation and the caps in AUDIO.sounds:
//   bshot (bandit six-guns; shares the 'gun' group cap of 4 with your revolver, which
//   outranks them), hoof (3D, only the AUDIO.hoofVoices nearest horses), snort, whinny,
//   yell and bgrunt (bandits, voice bus, no ducking), thud (a body in the dust), glass,
//   wood, whiz (near misses), hurt (you, ducks the mix), cower (passengers), bugle and
//   shout (the warning: top priority, ducks everything).
// Plus a far-off gallop rumble loop placed at the pack. 3D, or stereo on Low (audio.js).

export function createBanditAudio() {
  let gallop = null
  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    const idle = () => new Promise((r) => setTimeout(r, 0))
    const S = AUDIO.sounds
    const list = (fn, n, off = 0) => Array.from({ length: n }, (_, v) => audio.makeBuffer([fn(sr, v + off)]))
    audio.register('bshot', list(synth.banditShot, 5), { bus: 'effects', ...S.bshot })
    await idle()
    audio.register('hoof', list(synth.hoof, 5), { bus: 'effects', ...S.hoof })
    audio.register('thud', list(synth.thud, 3), { bus: 'effects', ...S.thud })
    await idle()
    audio.register('snort', list(synth.snort, 3), { bus: 'effects', ...S.snort })
    audio.register('whinny', list(synth.whinny, 3), { bus: 'effects', ...S.whinny })
    await idle()
    audio.register('glass', list(synth.glassCrack, 4), { bus: 'effects', ...S.glass })
    audio.register('wood', list(synth.woodHit, 4), { bus: 'effects', ...S.wood })
    audio.register('whiz', list(synth.whiz, 4), { bus: 'effects', ...S.whiz })
    await idle()
    const voices = (kind, n, off) => Array.from({ length: n }, (_, v) => audio.makeBuffer([synth.voice(sr, off + v, kind)]))
    audio.register('yell', voices('yell', 4, 40), S.yell)
    audio.register('bgrunt', voices('hit', 4, 50), S.bgrunt)
    await idle()
    audio.register('hurt', voices('ow', 3, 60), S.hurt)
    audio.register('cower', voices('cower', 5, 70), S.cower)
    await idle()
    audio.register('shout', voices('shout', 3, 80), S.shout)
    audio.register('bugle', [audio.makeBuffer([synth.bugle(sr)])], S.bugle)
    await idle()
    gallop = audio.loop(audio.makeBuffer([synth.gallopLoop(sr)]), 'effects', { positional: true })
  })

  return {
    // p: world position or null (non-positional). opts: gain, rate.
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
    // The far gallop rumble: level 0..1 at a position (the pack's middle).
    gallop(level, x, y, z, rate = 1) {
      if (!gallop) return
      if (level > 0 && !audio.isSpatialPreset()) {
        // Stereo (Low): the loop sits on the listener, so the distance falloff is applied here.
        const L = audio.listener
        const d = Math.hypot(x - L.x, y - L.y, z - L.z)
        const P = AUDIO.panner
        level *= (P.refDistance * 1.5) / (P.refDistance * 1.5 + P.rolloff * Math.max(0, d - P.refDistance * 1.5))
      }
      gallop.setGain(level * AUDIO.gallop.gain, 0.3)
      if (level > 0) {
        gallop.setPosition(x, y, z)
        gallop.setRate(rate)
      }
    },
  }
}
