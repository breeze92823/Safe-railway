// Headless (Phase 15): many scripted crew runs through the crew sim (bundled copy: run scripts/sync-shared.mjs first). No AI crew: the
// players are scripts/crew-pay.mjs's (a full crew of 3 by default; `level` sets how well they play).
//   node scripts/hazard-test.mjs            invariants over 200 runs per route (counts, caps, spacing, books)
import assert from 'node:assert'
import { HAZARDS } from '../../Safe-railway-backend/src/shared/crewSim.js'
import { playRun } from './crew-pay.mjs'

const LEVELS = {
  rookie: { catch: 0.55, wrong: 0.25, drop: 0.07, counter: 0.4 },
  steady: { catch: 0.75, wrong: 0.12, drop: 0.11, counter: 0.6 },
  veteran: { catch: 0.9, wrong: 0.05, drop: 0.16, counter: 0.8 },
}

export function run({ route = 2, seed = 1, level = 'steady', noHazards = false, seconds = 1800, onStep, crew = 3 } = {}) {
  return playRun({ route, seed, crew, noHazards, seconds, onStep, skill: LEVELS[level] ?? LEVELS.steady })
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
