// Headless (Phase 15): many AI-played runs through the crew sim (bundled copy: run scripts/sync-shared.mjs first).
//   node scripts/hazard-test.mjs            invariants over 200 runs per route (counts, caps, spacing, books)
import assert from 'node:assert'
import { createCrewSim, createCrewAi, HAZARDS } from '../../Safe-railway-backend/src/shared/crewSim.js'

function mulberry(a) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function run({ route = 2, seed = 1, level = 'steady', noHazards = false, seconds = 1800, onStep } = {}) {
  const rand = mulberry(seed)
  const sim = createCrewSim({ routeId: route, rand, noHazards, serial: seed })
  const ai = createCrewAi({ gate: sim, rand, level })
  for (let i = 0; i < 3; i++) (sim.setMode(i, 'ai'), ai.enable(i, true))
  const log = []
  const dt = 1 / 30
  let t = 0
  let lastIdx = -2
  while (t < seconds && sim.run.state !== 'payout') {
    sim.step(dt)
    ai.think(dt)
    onStep?.(sim, t)
    t += dt
    if (sim.manifest.index !== lastIdx) {
      lastIdx = sim.manifest.index
      sim.command(0, { c: 'manifest', tiers: [] })
    }
    for (const e of sim.drainEvents()) log.push({ ...e, at: t, s: sim.train.s, atkOn: !!sim.attack.active, hzOn: sim.hz.active, off: sim.station.offset })
  }
  return { sim, log, time: sim.run.time, net: sim.run.result?.net, result: sim.run.result }
}

if (process.argv[1]?.endsWith('hazard-test.mjs')) {
  const N = 200
  for (const route of [1, 2, 3, 4, 5, 6]) {
    const kinds = {}
    let total = 0
    let weather = [0, 0, 0, 0]
    let maxPer = 0
    for (let seed = 1; seed <= N; seed++) {
      const { sim, log } = run({ route, seed })
      weather[sim.hz.weather]++
      const hz = log.filter((e) => e.k === 'haz')
      const ends = log.filter((e) => e.k === 'hazEnd')
      maxPer = Math.max(maxPer, hz.length)
      assert.ok(hz.length <= HAZARDS.caps[route], `route ${route} seed ${seed}: ${hz.length} hazards over the cap`)
      assert.ok(new Set(hz.map((e) => e.kind)).size === hz.length, 'a kind twice in one run')
      assert.ok(ends.length >= hz.length - 1 && ends.length <= hz.length, 'every incident ends (or the run did)')
      // one at a time: never start while an attack is active; never overlap; quiet gap
      let prevEnd = -1e9
      for (const h of hz) {
        total++
        kinds[h.kind] = (kinds[h.kind] || 0) + 1
        assert.ok(!h.atkOn, `seed ${seed}: hazard started during an attack`)
        if (h.kind === 'uncoupler' || h.kind === 'dynamite' || h.kind === 'herd' || h.kind === 'sand') {
          const end = ends.find((e) => e.id === h.id)
          if (end) {
            assert.ok(h.at - prevEnd >= HAZARDS.quiet - 0.2, `seed ${seed}: hazards ${h.at - prevEnd}s apart`)
            prevEnd = end.at
          }
        }
      }
      const atks = log.filter((e) => e.k === 'attack')
      for (const a of atks) assert.ok(!a.hzOn, `seed ${seed}: attack started during a hazard`)
      // books: never below $0 and rows add up
      const r = sim.run.result
      if (r) {
        const l = r.ledger
        const sum = r.float + l.fares + l.bounties + l.bandits - l.wrongArrest - l.robbed - l.leftBehind - l.coal - l.water - l.shed - l.blast - l.herd - (l.limit || 0) - (l.rival || 0) - l.tow
        assert.strictEqual(sum, r.cashBox, `seed ${seed}: books ${sum} vs ${r.cashBox}`)
        assert.ok(r.cashBox >= 0)
      }
    }
    console.log(`route ${route}: ${total} hazards in ${N} runs`, kinds, 'weather clear/night/rain/snow', weather, 'max per run', maxPer)
  }
  console.log('hazard invariants ok')
}
