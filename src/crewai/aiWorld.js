// What an AI crew member's action looks like in the world (Phase 14), shared by a solo run (crewai/soloAi.js) and a crew run (net/crewGame.js).
// The rules and the money are decided elsewhere (the local gate or the room); this only plays the result on THIS screen with the machinery
// the game already has: the sheriff's cuffs for an arrest (inspect/arrest.js), a rider falling for a bandit drop (bandits/riders.js).
// Nothing here allocates per frame: it runs on events.

export function createAiWorld({ passengers, inspection, riders, stations, wanted = null, hud = null }) {
  const caught = new WeakSet() // outlaw looks the AI (or anyone) already took
  const cuffed = new WeakSet() // passengers in the AI's hands
  let rnd = 0
  // Still on the platform and not yet checked: waiting about, or in the game's own inspection line (iqueue, at the spot).
  const isWaiting = (p, st) => p.alive && !p.sheriff && p.space === 'st' && p.st === st && !cuffed.has(p) && (p.state === 'idle' || p.state === 'sitDown' || p.state === 'leftBehind' || p.state === 'iqueue' || p.state === 'atSpot' || (p.state === 'walk' && p.then === 'idle'))

  // A waiting passenger on the platform: an outlaw not yet caught (ok) or an honest traveller (not ok). Reservoir pick, no array.
  function pick(ok) {
    const st = stations.current
    let best = null
    let n = 0
    for (const p of passengers.pool) {
      if (!isWaiting(p, st)) continue
      const outlaw = !!p.look?.outlaw && !caught.has(p.look)
      if (ok ? !outlaw : !!p.look?.outlaw) continue
      n++
      rnd = (rnd * 1664525 + 1013904223) >>> 0
      if (rnd / 4294967296 < 1 / n) best = p
    }
    return best
  }
  return {
    caught,
    waiting() {
      const st = stations.current
      let n = 0
      for (const p of passengers.pool) if (isWaiting(p, st)) n++
      return n
    },
    // Wave one passenger aboard: honest travellers first; an outlaw only once the AI has finished looking (so the ones it missed ride on
    // and reveal themselves later, as when a player lets one through). False when nobody is waiting.
    boardNext(outlawsToo) {
      const st = stations.current
      let best = null
      for (const p of passengers.pool) {
        if (!isWaiting(p, st)) continue
        const outlaw = !!p.look?.outlaw && !caught.has(p.look)
        if (outlaw && !outlawsToo) continue
        if (!best || (best.look?.outlaw && !outlaw)) best = p
      }
      if (!best) return false
      if (best.look?.outlaw && !caught.has(best.look)) best.letThrough = true
      passengers.board(best)
      return true
    },
    // The AI arrests somebody on the platform. cb: { onCuffed(p, honest) }. False when nobody suitable is there.
    arrest(ok, cb) {
      const p = pick(ok)
      if (!p) return false
      cuffed.add(p)
      if (ok && p.look) caught.add(p.look)
      inspection.arrest.arrest(p, !ok, 1, {
        onCuffed: () => {
          if (ok && p.look) wanted?.markCaught(p.look)
          cb?.onCuffed?.(p, !ok)
        },
      })
      return true
    },
    // One bandit falls (shot by the AI). Returns the rider, or null when none is in the saddle.
    dropRider() {
      const list = riders.pool
      const i = list.findIndex((r) => r.alive && r.mount && !r.paid)
      if (i < 0) return null
      const r = list[i]
      r.paid = true // the money was counted by whoever decided this drop: this rider pays nothing again
      riders.down(i)
      return r
    },
    note: (title, text, kind = 'good') => hud?.banner(title, text, kind, 2),
  }
}
