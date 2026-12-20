import { AI } from '../config.js'
import { remoteCount } from '../audio/audio.js'

// What the crew does is heard through the audio manager as `remote` sounds (priority 0, never ducks the music, steals nothing, goes
// after your own sounds when voices run out). Shared by a crew run (crewGame.js) and the AI crew of a solo run (solo/soloAi.js):
// one table, one spacing rule, and a cap on how many of them an AI may hold at once (AI.sound.max, short sounds counted by their length).

const SOUNDS = {
  fire: ['gunshot', 0.25],
  shovel: ['shovel', 0.45],
  door: ['door', 0.4],
  valve: ['valve', 0.5],
  hammer: ['hammer', 0.3],
}
const EVERY = 0.12 // s between two sounds of one kind from teammates (a flurry is one sound)

export function createRemoteSounds({ sfx, remotes, selfSeat = () => -1, aiSeat = () => false }) {
  const last = {}
  let clock = 0
  return {
    tick(dt) {
      clock += dt
    },
    // Returns true when a sound was started.
    handle(ev, vec) {
      if (ev.seat === undefined || ev.seat === selfSeat()) return false // your own sounds already played under your hands
      const def = SOUNDS[ev.k]
      if (!def) return false
      const sound = ev.k === 'fire' ? (ev.gun === 'rifle' ? 'rifle' : 'gunshot') : def[0]
      const key = aiSeat(ev.seat) ? `ai:${ev.k}` : ev.k
      if (clock - (last[key] ?? -9) < (aiSeat(ev.seat) ? AI.sound.every : EVERY)) return false
      // The AI crew holds at most AI.sound.max voices at once (counted from the audio manager's own slots, so a long gunshot tail counts).
      if (aiSeat(ev.seat) && remoteCount() >= AI.sound.max) return false
      last[key] = clock
      const where = remotes.positionOf(ev.seat, vec)
      sfx.play(sound, where, { remote: true, rate: ev.k === 'door' || ev.k === 'valve' ? (ev.on ? 1 : 0.88) : ev.k === 'hammer' && ev.left === 0 ? 0.85 : 1 })
      return true
    },
  }
}
