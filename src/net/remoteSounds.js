
// What the crew does is heard through the audio manager as `remote` sounds (priority 0, never ducks the music, steals nothing, goes
// after your own sounds when voices run out): one table and one spacing rule.

const SOUNDS = {
  fire: ['gunshot', 0.25],
  shovel: ['shovel', 0.45],
  door: ['door', 0.4],
  valve: ['valve', 0.5],
  hammer: ['hammer', 0.3],
}
const EVERY = 0.12 // s between two sounds of one kind from teammates (a flurry is one sound)

export function createRemoteSounds({ sfx, remotes, selfSeat = () => -1 }) {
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
      const sound = ev.k === 'fire' ? (ev.gun === 'rifle' || ev.gun === 'shotgun' ? ev.gun : 'gunshot') : def[0]
      if (clock - (last[ev.k] ?? -9) < EVERY) return false
      last[ev.k] = clock
      const where = remotes.positionOf(ev.seat, vec)
      sfx.play(sound, where, { remote: true, rate: ev.k === 'door' || ev.k === 'valve' ? (ev.on ? 1 : 0.88) : ev.k === 'hammer' && ev.left === 0 ? 0.85 : 1 })
      return true
    },
  }
}
