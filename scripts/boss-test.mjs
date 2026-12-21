// Headless (Phase 16c): the gang boss through whole runs. A scripted crew (no AI crew) can wear him down but never finish him; a human
// seat that ropes him pays the bounty. Money with and without the boss, per route.
//   node scripts/boss-test.mjs [seeds]
import assert from 'node:assert'
import { run } from './hazard-test.mjs'

const N = Number(process.argv[2] || 16)
for (const route of [5, 6]) {
  let ran = 0
  let downs = 0
  let escaped = 0
  let hpLeft = 0
  let netBoss = 0
  let netNone = 0
  let doneBoss = 0
  let doneNone = 0
  let lockedHz = 0
  for (let seed = 1; seed <= N; seed++) {
    const a = run({ route, seed, level: 'veteran', seconds: 4500, onStep: (sim) => { sim.boss.state.planned = true } })
    const log = a.log
    const start = log.find((e) => e.k === 'boss')
    if (start) {
      ran++
      const end = log.find((e) => e.k === 'bossEnd')
      if (end?.how === 'down') downs++
      else escaped++
      hpLeft += a.sim.boss.state.hp
      // one bad thing at a time: no hazard between the boss's start and end
      const t0 = start.at
      const t1 = end ? end.at : 1e9
      for (const h of log) if (h.k === 'haz' && h.at > t0 && h.at < t1) lockedHz++
    }
    if (a.result) { netBoss += a.result.net; doneBoss++ }
    const b = run({ route, seed, level: 'veteran', seconds: 4500, noHazards: true })
    if (b.result) { netNone += b.result.net; doneNone++ }
  }
  assert.strictEqual(downs, 0, 'a crew that only shoots must never finish the boss (a rope or shove ends him)')
  assert.strictEqual(lockedHz, 0, 'no hazard during the boss fight')
  console.log(`route ${route}: boss fights ${ran}/${N}, finished by shooting ${downs}, escaped ${escaped}, hp left avg ${(hpLeft / Math.max(1, ran)).toFixed(1)}, net with boss $${(netBoss / Math.max(1, doneBoss)).toFixed(0)} (${doneBoss}/${N} done) vs no events/boss $${(netNone / Math.max(1, doneNone)).toFixed(0)}`)
}
console.log('boss invariants ok')
