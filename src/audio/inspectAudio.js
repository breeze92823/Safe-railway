import { AUDIO } from '../config.js'
import * as audio from './audio.js'
import * as synth from './synth.js'

// Inspection sound (Phase 6). One-shots through the audio manager with their caps,
// cooldowns and pitch variation (AUDIO.sounds), 3-5 variants each:
//   gunshot, ricochet, thwack (a hat shot off), spin (reload), dryfire;
//   cuffs, clasp (bag), rummage (search), rip (fake beard), whoosh (hat), stamp
//   (decisions), tick (last seconds of the timer), scuffle (struggle; boots),
//   voice (answers: wordless syllables) and grunts (ow, effort, protest, huff) on
//   the voice bus at priority 1, which ducks the music under them.
// A character's voice is the shared buffers played at their own rate (pitch).
// Rendered after the first tap, spread over frames.

export function createInspectAudio() {
  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    const idle = () => new Promise((r) => setTimeout(r, 0))
    const S = AUDIO.sounds
    const list = (fn, n, off = 0) => Array.from({ length: n }, (_, v) => audio.makeBuffer([fn(sr, v + off)]))
    audio.register('cuffs', list(synth.cuffs, 3), { bus: 'effects', ...S.cuffs })
    audio.register('clasp', list(synth.clasp, 3), { bus: 'effects', ...S.clasp })
    await idle()
    audio.register('rummage', list(synth.rummage, 4), { bus: 'effects', ...S.rummage })
    audio.register('rip', list(synth.rip, 3), { bus: 'effects', ...S.rip })
    audio.register('whoosh', list(synth.whoosh, 3), { bus: 'effects', ...S.whoosh })
    await idle()
    audio.register('stamp', list(synth.stampThump, 3), { ...S.stamp })
    audio.register('tick', list(synth.tick, 2), { ...S.tick })
    audio.register('scuffle', list(synth.scuffle, 4), { bus: 'effects', ...S.scuffle })
    await idle()
    audio.register('gunshot', list(synth.gunshot, 4), { bus: 'effects', ...S.gunshot })
    audio.register('rifle', list(synth.rifleShot, 3), { bus: 'effects', ...S.rifle }) // Phase 10
    audio.register('bolt', list(synth.bolt, 2), { bus: 'effects', ...S.bolt })
    audio.register('shotgun', list(synth.shotgunShot, 3), { bus: 'effects', ...S.shotgun }) // Part D
    audio.register('spyglass', list(synth.spyglass, 2), { ...S.spyglass })
    await idle()
    audio.register('ricochet', list(synth.ricochet, 3), { bus: 'effects', ...S.ricochet })
    audio.register('thwack', list(synth.thwack, 3), { bus: 'effects', ...S.thwack })
    audio.register('spin', [audio.makeBuffer([synth.spin(sr)])], { bus: 'effects', ...S.spin })
    audio.register('dryfire', [audio.makeBuffer([synth.dryfire(sr)])], { bus: 'effects', ...S.dryfire })
    await idle()
    audio.register('voice', Array.from({ length: 5 }, (_, v) => audio.makeBuffer([synth.voice(sr, v, 'talk')])), { ...S.voice })
    await idle()
    for (const kind of ['ow', 'effort', 'protest', 'huff']) {
      audio.register(`grunt_${kind}`, Array.from({ length: kind === 'protest' ? 4 : 3 }, (_, v) => audio.makeBuffer([synth.voice(sr, 10 + v, kind)])), { ...S.grunt })
      await idle()
    }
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
  }
}

// A character's voice pitch (playback rate).
export function voiceRate(look) {
  if (look.sheriff) return 0.82
  if (look.female && !look.disguise) return 1.38
  if (look.disguise?.kind === 'lady') return 1.08 // a man pitching his voice up
  return 0.9 + ((look.seed % 100) / 100) * 0.25 - look.face.age * 0.08
}
