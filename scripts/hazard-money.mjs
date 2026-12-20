// Money with and without events (AI crew, no counters yet unless the AI has them): node scripts/hazard-money.mjs [seeds]
import { run } from './hazard-test.mjs'
const N = Number(process.argv[2] || 40)
for (const route of [1, 2, 3, 4, 5, 6]) {
  for (const noHazards of [true, false]) {
    let net = 0, time = 0, shed = 0, blast = 0, herd = 0, done = 0, saved = 0, hit = {}
    for (let seed = 1; seed <= N; seed++) {
      const { sim, log, result } = run({ route, seed, noHazards })
      if (!result) continue
      done++
      net += result.net; time += result.time
      shed += result.ledger.shed; blast += result.ledger.blast; herd += result.ledger.herd
      for (const e of log) if (e.k === 'hazEnd') { hit[e.kind + ':' + e.how] = (hit[e.kind + ':' + e.how] || 0) + 1; if (e.how === 'saved') saved += e.amount || 0 }
    }
    console.log(`route ${route} ${noHazards ? 'NO events' : 'events   '}: n=${done} net $${(net / done).toFixed(0)} time ${(time / done).toFixed(0)}s shed $${(shed / done).toFixed(1)} blast $${(blast / done).toFixed(1)} herd $${(herd / done).toFixed(1)} saved $${(saved / done).toFixed(1)}`, JSON.stringify(hit))
  }
}
