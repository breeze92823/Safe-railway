import { AUDIO, TRAIN } from '../config.js'
import * as audio from './audio.js'
import { chuff, clack, rollLoop, windLoop } from './synth.js'

// Train and desert sound: chuffs from the stack (4 per driver turn, so they
// quicken with speed), clickety-clack from every axle crossing a rail joint,
// a rolling rumble whose level and pitch follow the speed, and desert wind.
// Effects are positioned where they happen; event times come stamped from the
// physics tick and are mapped onto the audio clock by audio.at().

export function createTrainAudio(train) {
  let roll = null
  let wind = null
  let ready = false

  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    const idle = () => new Promise((r) => setTimeout(r, 0))
    const S = AUDIO.sounds
    const chuffs = []
    for (let v = 0; v < 4; v++) chuffs.push(audio.makeBuffer([chuff(sr, v)]))
    audio.register('chuff', chuffs, { bus: 'effects', ...S.chuff })
    await idle()
    const clacks = []
    for (let v = 0; v < 4; v++) clacks.push(audio.makeBuffer([clack(sr, v)]))
    audio.register('clack', clacks, { bus: 'effects', ...S.clack })
    await idle()
    roll = audio.loop(audio.makeBuffer([rollLoop(sr)]), 'effects', { positional: true })
    await idle()
    wind = audio.loop(audio.makeBuffer([windLoop(sr, 0), windLoop(sr, 1)]), 'ambience')
    wind.setGain(AUDIO.wind.gain, 1.5)
    ready = true
  })

  train.onChuff((simTime, strength, x, y, z) => {
    if (!ready) return
    // Each chuff softens as they run together at speed.
    const v = Math.abs(train.speed)
    const gain = strength * (1 - Math.min(0.55, v / 40))
    audio.play('chuff', { when: audio.at(simTime), x, y, z, gain, rate: 0.92 + Math.min(0.2, v / 100) })
  })

  const range2 = AUDIO.clatterRange * AUDIO.clatterRange
  train.onClack((simTime, x, y, z) => {
    if (!ready) return
    const L = audio.listener
    const dx = x - L.x
    const dz = z - L.z
    if (dx * dx + dz * dz > range2) return
    const v = Math.abs(train.speed)
    audio.play('clack', { when: audio.at(simTime), x, y, z, gain: 0.45 + Math.min(0.55, v / 25), rate: 0.95 + Math.min(0.15, v / 120) })
  })

  return {
    update() {
      if (!ready) return
      const v = Math.abs(train.speed)
      const mid = train.cars[1].root.position
      roll.setPosition(mid.x, 1, mid.z)
      let g = AUDIO.roll.gain * Math.min(1, v / AUDIO.roll.refSpeed)
      if (!audio.isSpatialPreset()) {
        // Stereo fallback: distance falloff by hand.
        const L = audio.listener
        const d = Math.hypot(mid.x - L.x, mid.z - L.z)
        g *= 15 / (15 + Math.max(0, d - 15))
      }
      roll.setGain(g)
      roll.setRate(0.75 + Math.min(0.6, v / TRAIN.maxSpeed) * 0.6)
    },
  }
}
