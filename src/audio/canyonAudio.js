import { AUDIO } from '../config.js'
import * as audio from './audio.js'
import * as synth from './synth.js'

// Canyon ambience (Phase 11): a river loop that sits where the river is (positional; centred with a
// hand falloff on Low, like the other loops) and a wind loop between the walls. Both are looping
// buffers with their own gain, outside the 24 one-shot voices, and silent on the flats. `echo` is
// the shared echo bus's level (audio.setEcho): the walls throw the whistle and gunshots back.
export function createCanyonAudio() {
  let river = null
  let wind = null
  let level = 0
  let wl = 0
  let sl = 0
  let el = 0
  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    river = audio.loop(audio.makeBuffer([synth.riverLoop(sr, 0), synth.riverLoop(sr, 1)]), 'ambience', { positional: true })
    await new Promise((r) => setTimeout(r, 0))
    wind = audio.loop(audio.makeBuffer([synth.canyonWindLoop(sr, 0), synth.canyonWindLoop(sr, 1)]), 'ambience')
  })
  const wind0 = () => wind
  return {
    // canyon: 0..1 how canyon the ground under the train is; p: the nearest river point (render space)
    // with `d` its distance from the listener; speed: m/s.
    update(canyon, p, d, speed) {
      if (!river || !wind) return
      level += (canyon - level) * 0.05
      const near = Math.max(0, 1 - d / AUDIO.canyon.riverRange)
      river.setGain(level * near * near * AUDIO.canyon.river, 0.3)
      if (p && level > 0.02) river.setPosition(p.x, p.y, p.z)
      wind.setGain(level * AUDIO.canyon.wind * (0.6 + Math.min(0.4, speed / 40)), 0.5)
      audio.setEcho(level)
    },
    // Routes 3-6: wind, surf (the river loop, placed at the sea) and the echo send, eased. p = the sea point.
    ambient(wind, surf, echo, p, speed) {
      if (!river || !wind0()) return
      wl += (wind - wl) * 0.05
      sl += (surf - sl) * 0.05
      el += (echo - el) * 0.05
      river.setGain(sl * AUDIO.canyon.river, 0.4)
      if (p && sl > 0.02) river.setPosition(p.x, p.y, p.z)
      wind0().setGain(wl * AUDIO.canyon.wind * (0.6 + Math.min(0.4, speed / 40)), 0.5)
      audio.setEcho(el)
    },
  }
}
