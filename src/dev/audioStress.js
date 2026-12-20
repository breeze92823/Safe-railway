import * as audio from '../audio/audio.js'

// Phase 17b, dev only (`__game.audioStress()`): proves the voice caps hold under a burst. For `seconds` it fires every registered
// sound over and over (many times a frame, then all of them at once), samples the manager every frame and reports the worst case:
//   - total voices against AUDIO.maxVoices,
//   - each sound's concurrent count against its own `max`, and each group's against the group cap,
//   - how many triggers were accepted vs refused (caps, cooldowns, a full pool),
//   - whether a priority sound (priority >= 1) was ever refused while the pool still had a lower-priority voice to give up.
// It needs the audio context running (a tap first). It says nothing about how anything SOUNDS (see PROGRESS.md: not heard).
export async function audioStress({ seconds = 3, perFrame = 6 } = {}) {
  if (!audio.isRunningNow()) return { ok: false, reason: 'the audio context is not running: tap the page first' }
  const first = audio.inspect()
  const names = first.sounds.map((s) => s.name)
  const rep = { ok: true, names: names.length, tried: 0, played: 0, refused: 0, maxTotal: 0, overSound: [], overGroup: [], priorityRefused: 0, priorityTried: 0 }
  const prio = new Set(first.sounds.filter((s) => s.priority >= 1).map((s) => s.name))
  const t0 = performance.now()
  let phase = 0
  await new Promise((resolve) => {
    const step = () => {
      const t = (performance.now() - t0) / 1000
      if (t > seconds) return resolve()
      phase = t < seconds / 2 ? 0 : 1 // first half: a few random sounds per frame; second: every sound at once, every frame
      const list = phase === 0 ? Array.from({ length: perFrame }, () => names[Math.floor(Math.random() * names.length)]) : names
      for (const n of list) {
        rep.tried++
        const pri = prio.has(n)
        if (pri) rep.priorityTried++
        if (audio.play(n, { x: (Math.random() - 0.5) * 60, y: 2, z: (Math.random() - 0.5) * 60 })) rep.played++
        else {
          rep.refused++
          if (pri) rep.priorityRefused++
        }
      }
      const s = audio.inspect()
      rep.maxTotal = Math.max(rep.maxTotal, s.total)
      for (const x of s.sounds) if (x.active > x.max && !rep.overSound.includes(x.name)) rep.overSound.push(x.name)
      for (const [g, v] of Object.entries(s.groups)) if (v.active > v.max && !rep.overGroup.includes(g)) rep.overGroup.push(g)
      requestAnimationFrame(step)
    }
    step()
  })
  rep.ok = rep.maxTotal <= 24 && !rep.overSound.length && !rep.overGroup.length
  rep.voices = audio.voices()
  return rep
}
