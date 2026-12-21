// Headless (Phase 16b): tunnels and bridge speed limits through the crew sim (run scripts/sync-shared.mjs first).
//   npx vite-node scripts/feature-test.mjs [seeds]   invariants + what the limit costs per crew skill level
import assert from 'node:assert'
import { run } from './hazard-test.mjs'
import { FEATURES } from '../src/config.js'

const N = Number(process.argv[2] || 24)
for (const route of [3, 4, 5, 6]) {
  for (const level of ['rookie', 'steady', 'veteran']) {
    let fines = 0
    let crossings = 0
    let over = 0
    let maxFine = 0
    let nets = 0
    let done = 0
    for (let seed = 1; seed <= N; seed++) {
      const { sim, log, result } = run({ route, seed, level, seconds: 4500 })
      const f = sim.features
      const lim = log.filter((e) => e.k === 'limit')
      assert.ok(lim.length <= 1, `route ${route} seed ${seed}: ${lim.length} limit events`)
      for (const e of lim) {
        crossings++
        fines += e.amount
        over += e.over
        maxFine = Math.max(maxFine, e.amount)
        assert.ok(e.amount <= FEATURES.limit.cap)
      }
      if (route === 4 || route === 6) assert.ok(lim.length === 1 || !result, `route ${route} seed ${seed}: bridge crossed without a limit event`)
      for (const e of log) {
        // no attack or hazard starts inside or right before a span
        if (e.k === 'attack') for (const sp of f.spans) assert.ok(!(e.s > sp.a - FEATURES.avoid * 3 && e.s < sp.b), `attack at ${e.s} near span ${sp.a}`)
        if (e.k === 'haz') for (const sp of f.spans) assert.ok(!(e.s > sp.a - FEATURES.avoid && e.s <= sp.b), `hazard at ${e.s} near span ${sp.a}`)
      }
      if (result) {
        done++
        nets += result.net
        const l = result.ledger
        const sum = result.float + l.fares + l.bounties + l.bandits - l.wrongArrest - l.robbed - l.leftBehind - l.coal - l.water - l.shed - l.blast - l.herd - l.limit - (l.rival || 0) - l.tow
        assert.strictEqual(sum, result.cashBox, `seed ${seed}: books ${sum} vs ${result.cashBox}`)
        assert.ok(result.cashBox >= 0)
      }
    }
    console.log(`route ${route} ${level.padEnd(7)}: done ${done}/${N} net $${(nets / Math.max(1, done)).toFixed(0)}  limit crossings ${crossings} over ${(over / Math.max(1, crossings)).toFixed(1)}s fine avg $${(fines / Math.max(1, crossings)).toFixed(1)} max $${maxFine}`)
  }
}
console.log('feature invariants ok')
