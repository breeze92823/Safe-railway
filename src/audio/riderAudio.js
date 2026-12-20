import { AUDIO, RIDE } from '../config.js'
import * as audio from './audio.js'
import * as synth from './synth.js'
import { vibrate } from './engineAudio.js'
import { player } from '../player.js'
import { feel, kickDip } from '../camera.js'

// The player moving about, on the train and off it: footsteps by surface
// (wood, metal, coal, sand; 3-5 variants each, pitch varied, capped), the head
// bob that goes with them, landings (thump by surface, eye squash, a dust puff
// that keeps the floor's speed, a short vibration on big ones), and a gusty
// wind layer while on a roof that rises with the train's speed. Ladder rungs,
// door creaks and latches and the duck rustle are registered here and played
// by riding.js / doors.js.

const SURFACES = ['wood', 'metal', 'coal', 'sand']

export function createRiderAudio({ particles, train }) {
  let ready = false
  let wind = null

  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    const idle = () => new Promise((r) => setTimeout(r, 0))
    const S = AUDIO.sounds
    for (const mat of SURFACES) {
      const n = mat === 'wood' || mat === 'metal' ? 5 : 3
      const steps = []
      const lands = []
      for (let v = 0; v < n; v++) steps.push(audio.makeBuffer([synth.footstep(sr, mat, v)]))
      for (let v = 0; v < 3; v++) lands.push(audio.makeBuffer([synth.footstep(sr, mat, v, true)]))
      audio.register(`step_${mat}`, steps, { bus: 'effects', ...S.step })
      audio.register(`land_${mat}`, lands, { bus: 'effects', ...S.land })
      await idle()
    }
    const list = (fn, n) => Array.from({ length: n }, (_, v) => audio.makeBuffer([fn(sr, v)]))
    audio.register('rung', list(synth.rung, 4), { bus: 'effects', ...S.rung })
    audio.register('creak', list(synth.creak, 3), { bus: 'effects', ...S.creak })
    audio.register('latch', list(synth.clank, 2), { bus: 'effects', ...S.latch })
    audio.register('rustle', list(synth.rustle, 3), { bus: 'effects', ...S.rustle })
    await idle()
    wind = audio.loop(audio.makeBuffer([synth.roofWindLoop(sr, 0), synth.roofWindLoop(sr, 1)]), 'ambience')
    ready = true
  })

  const F = RIDE.feel
  let phase = 0 // footfalls so far (fractional): the bob follows it
  let amp = 0
  let roof = 0
  const at = { x: 0, y: 0, z: 0, gain: 1, rate: 1 }

  function play(name, gain, rate) {
    const p = player.renderPosition
    at.x = p.x
    at.y = p.y + 0.1
    at.z = p.z
    at.gain = gain
    at.rate = rate
    audio.play(name, at)
  }

  return {
    update(dt) {
      // --- Footsteps and bob ---
      const v = player.velocity
      const speed = Math.hypot(v.x, v.z)
      const walking = player.grounded && !player.climbing && speed > 0.4
      const surface = player.riding ? player.surface : player.offSurface
      if (walking) {
        const stride = F.stride.base + F.stride.perSpeed * speed
        const before = Math.floor(phase)
        phase += (speed * dt) / stride
        if (Math.floor(phase) !== before && ready) {
          const g = Math.min(1, 0.45 + speed / 10) * (player.ducking ? 0.55 : 1)
          play(`step_${surface}`, g, 1 + Math.min(0.08, speed / 120))
        }
      }
      const run = Math.max(0, Math.min(1, (speed - 3) / 5))
      const targetAmp = walking ? (F.bob + (F.runBob - F.bob) * run) * Math.min(1, speed / 2.5) : 0
      amp += (targetAmp - amp) * (1 - Math.exp(-10 * dt))
      if (!player.climbing) {
        feel.bobY = -amp * (1 + Math.cos(phase * 2 * Math.PI)) * 0.5
        feel.bobX = (amp / F.bob) * F.bobSide * Math.sin(phase * Math.PI)
      }

      // --- Landing: thump, squash, dust, buzz ---
      const impact = player.landImpact
      if (impact > 0) {
        player.landImpact = 0
        if (impact > 2.5) {
          kickDip(impact)
          phase = Math.ceil(phase) // the next footfall comes a full stride later
          if (ready) play(`land_${surface}`, Math.min(1, 0.35 + impact / 12), 1)
          if (impact > 7) {
            vibrate(AUDIO.vibrate.land)
            const p = player.renderPosition
            const n = particles.scale > 0.8 ? 5 : 2
            const c = player.carry
            for (let i = 0; i < n; i++) {
              const a = (i / n) * Math.PI * 2 + Math.random()
              particles.emit('dust', p.x + Math.cos(a) * 0.25, p.y + 0.05, p.z + Math.sin(a) * 0.25, c.x + Math.cos(a) * 1.2, 0.4, c.z + Math.sin(a) * 1.2, surface === 'coal' ? 0.35 : 0.45)
            }
          }
        }
      }

      // --- Wind on the roof ---
      if (wind) {
        roof += ((player.riding && player.onRoof ? 1 : 0) - roof) * (1 - Math.exp(-dt / AUDIO.roofWind.ease))
        const sp = Math.min(1, Math.abs(train.speed) / AUDIO.roofWind.refSpeed)
        wind.setGain(roof * sp * AUDIO.roofWind.gain, 0.2)
        wind.setRate(0.85 + sp * 0.3)
      }
    },
  }
}
