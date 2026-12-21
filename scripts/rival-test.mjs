// Headless (Phase 16d): the rival train and the run modifiers (gold shipment, damaged bridge) through whole scripted crew runs.
//   node scripts/rival-test.mjs [seeds]
import assert from 'node:assert'
import { run } from './hazard-test.mjs'

const N = Number(process.argv[2] || 40)
for (const route of [5, 6]) {
  for (const level of ['rookie', 'steady', 'veteran']) {
    let races = 0, won = 0, net = 0, done = 0, gold = 0, goldPaid = 0
    for (let seed = 1; seed <= N; seed++) {
      const { sim, log, result } = run({ route, seed, level, seconds: 5000 })
      for (const e of log) if (e.k === 'hazEnd' && e.kind === 'rival') { races++; won += e.how === 'won' ? 1 : 0 }
      for (const e of log) if (e.k === 'hazEnd' && e.kind === 'rival') assert.ok(e.how === 'won' || e.how === 'lost', 'a race always ends won or lost')
      if (result) { done++; net += result.net }
      if (sim.features.gold) { gold++; if (log.some((e) => e.k === 'gold')) goldPaid++ }
    }
    console.log(`route ${route} ${level.padEnd(7)}: races ${races}, won ${(won / Math.max(1, races) * 100).toFixed(0)}%, net $${(net / Math.max(1, done)).toFixed(0)} (${done}/${N}), gold runs ${gold} paid ${goldPaid}`)
  }
}
console.log('rival invariants ok')
