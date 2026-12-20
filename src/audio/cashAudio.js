import { AUDIO } from '../config.js'
import * as audio from './audio.js'
import * as synth from './synth.js'

// Money sounds (Phase 9), all on the interface bus through the audio manager: a coin tick for
// the count-up (a rate that rises with `progress`, so a long count climbs in pitch), a jingle
// for bounties, a dull drop for losses and the payout bell. The coin has a 35 ms cooldown and
// two voices at most, so a fast count can never stack into noise.
export function createCashAudio() {
  let ready = false
  const previews = new Set()
  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    const S = AUDIO.sounds
    const reg = (name, make, n) => audio.register(name, Array.from({ length: n }, (_, v) => audio.makeBuffer([make(sr, v)])), { bus: 'interface', ...S[name] })
    reg('coin', synth.coin, 4)
    reg('coins', synth.coins, 1)
    reg('cashLoss', synth.cashLoss, 1)
    reg('kaching', synth.kaching, 1)
    // Phase 10 shop: the till (3 voicings), a tap, a refusal.
    reg('till', synth.till, 3)
    reg('shopTap', synth.click, 1)
    reg('shopNo', synth.shopNo, 1)
    ready = true
  })
  return {
    // progress 0..1 through a count: the pitch climbs a fifth.
    tick(progress = 0) {
      return ready && audio.play('coin', { rate: 1 + progress * 0.5 })
    },
    jingle: () => ready && audio.play('coins', {}),
    loss: () => ready && audio.play('cashLoss', {}),
    kaching: () => ready && audio.play('kaching', {}),
    till: () => ready && audio.play('till', {}),
    tap: () => ready && audio.play('shopTap', {}),
    no: () => ready && audio.play('shopNo', {}),
    // A whistle cosmetic heard in the shop: its loop, faded in and out (built once per kind).
    whistle(kind) {
      if (!ready) return false
      const name = `whistlePreview:${kind}`
      if (!previews.has(name)) {
        const d = synth.whistleLoop(audio.context().sampleRate, kind)
        const n = d.length
        const fade = Math.floor(n * 0.12)
        for (let i = 0; i < fade; i++) {
          d[i] *= i / fade
          d[n - 1 - i] *= i / fade
        }
        audio.register(name, [audio.makeBuffer([d])], { bus: 'interface', ...AUDIO.sounds.whistlePreview })
        previews.add(name)
      }
      return audio.play(name, {})
    },
    get ready() {
      return ready
    },
  }
}
