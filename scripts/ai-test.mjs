// Headless: AI seats play a whole route through the crew sim (the bundled copy: run scripts/sync-shared.mjs first).
//   node scripts/ai-test.mjs <route> <seed> [--log]        one run, the books
//   node scripts/ai-test.mjs --sweep [level]               8 seeds per route: the economy and driving numbers the phase reports
import { createCrewSim, createCrewAi } from '../../Safe-railway-backend/src/shared/crewSim.js'

function mulberry(a) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function playRun({ route = 1, seed = 1, level = 'steady', humans = [], seconds = 1800, log = false, extra } = {}) {
  const rand = mulberry(seed)
  const sim = createCrewSim({ routeId: route, rand })
  const ai = createCrewAi({ gate: sim, rand, level })
  for (let i = 0; i < 3; i++) {
    if (humans.includes(i)) sim.setMode(i, 'human')
    else {
      sim.setMode(i, 'ai')
      ai.enable(i, true)
    }
  }
  const stops = { smooth: 0, overshoot: 0, short: 0 }
  const ev = { bounty: 0, penalty: 0, robbed: 0, down: 0, attack: 0, tow: 0, hammer: 0, shovel: 0, fire: 0 }
  const dt = 1 / 30
  let t = 0
  let lastIdx = -2
  let thinkMs = 0
  let thinks = 0
  while (t < seconds && sim.run.state !== 'payout') {
    sim.step(dt)
    extra?.(sim, ai, t)
    const t0 = performance.now()
    if (ai.think(dt)) {
      thinkMs += performance.now() - t0
      thinks++
    }
    t += dt
    // A client reports each stop's crowd.
    if (sim.manifest.index !== lastIdx) {
      lastIdx = sim.manifest.index
      const n = Math.floor(rand() * 3)
      sim.command(0, { c: 'manifest', tiers: Array.from({ length: n }, () => Math.floor(rand() * 3)) })
    }
    for (const e of sim.drainEvents()) {
      if (e.k === 'stop') stops[e.kind]++
      else if (e.k in ev) ev[e.k]++
      if (log && ['stop', 'arrive', 'bounty', 'penalty', 'attack', 'attackEnd', 'tow'].includes(e.k)) console.log(t.toFixed(0) + 's', JSON.stringify(e))
    }
  }
  const r = sim.run.result
  return { state: sim.run.state, time: Math.round(sim.run.time), stops, ev, net: r?.net, cash: sim.economy.cash, players: r?.players, aiPay: r?.aiPay, perThink: thinkMs / Math.max(1, thinks), thinks }
}

const arg = process.argv[2] ?? ''
if (arg === '--sweep') {
  const level = process.argv[3] || 'steady'
  for (const route of (process.argv[4] ? process.argv[4].split(',').map(Number) : [1, 2, 3, 4, 5, 6])) {
    const rows = []
    for (let seed = 1; seed <= 8; seed++) rows.push(playRun({ route, seed, level, seconds: 4500 }))
    const avg = (f) => (rows.reduce((a, r) => a + f(r), 0) / rows.length).toFixed(1)
    console.log(
      `route ${route} ${level}: done ${rows.filter((r) => r.state === 'payout').length}/8, time ${avg((r) => r.time)}s, net $${avg((r) => r.net ?? 0)}, ` +
        `smooth ${avg((r) => r.stops.smooth)} of ${avg((r) => r.stops.smooth + r.stops.overshoot + r.stops.short)} stops, bounty ${avg((r) => r.ev.bounty)} wrong ${avg((r) => r.ev.penalty)} ` +
        `robbed ${avg((r) => r.ev.robbed)} downs ${avg((r) => r.ev.down)}/${avg((r) => r.ev.attack)} attacks, tows ${avg((r) => r.ev.tow)}, wages $${avg((r) => r.aiPay?.wages ?? 0)}, think ${(rows.reduce((a, r) => a + r.perThink, 0) / rows.length * 1000).toFixed(1)} us`,
    )
  }
} else if (process.argv[1]?.endsWith('ai-test.mjs')) {
  console.log(JSON.stringify(playRun({ route: Number(arg || 1), seed: Number(process.argv[3] || 1), log: process.argv.includes('--log') }), null, 1))
}
