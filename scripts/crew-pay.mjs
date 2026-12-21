// Headless crew runs with no AI crew (replaces the Phase 14 AI-played runs): 1-3 scripted players on the crew sim (bundled copy: run
// scripts/sync-shared.mjs first). Used by scripts/hazard-test.mjs and to measure pay per crew size (CREW_SIZE in config.js).
//   node scripts/crew-pay.mjs [runs per case, default 40]
// The players are scripted, not perfect: seat 0 drives (botstep rules); at a stop the crew finds most outlaws (an occasional wrong arrest);
// in an attack they drop riders at a rate that grows with hands aboard; they counter some special bandits. A lone player is the
// engineer AND the defence: while bandits ride, nobody is at the controls (the empty cab holds, BOILER.hold).
import { createCrewSim, CREW_SIZE } from '../../Safe-railway-backend/src/shared/crewSim.js'

const CAB_Z = 3.55

export function mulberry(a) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// skill: chance to catch an outlaw at a stop, per-second chance per player to drop a rider, chance to counter a special bandit.
const SKILL = { catch: 0.75, wrong: 0.12, drop: 0.11, counter: 0.6 }

export function playRun({ route = 1, seed = 1, crew = 1, noHazards = false, seconds = 2400, onStep, skill = SKILL } = {}) {
  const rand = mulberry(seed)
  const roll = mulberry(seed * 7919 + crew)
  const sim = createCrewSim({ routeId: route, rand, noHazards, serial: seed })
  for (let i = 0; i < crew; i++) sim.setSeat(i, 'on')
  const log = []
  const dt = 1 / 30
  const b = { sent: {}, shovelAt: 0, legSeen: 0, waitUntil: 0, leaving: false }
  let t = 0
  let lastIdx = -2
  let stopDone = -1
  let counterAt = -1
  let counterId = -1
  while (t < seconds && sim.run.state !== 'payout') {
    const attack = !!sim.attack.active
    // Who is in the cab: seat 0, unless they are alone and fighting.
    const driving = !(crew === 1 && attack)
    sim.noteGround(0, false, driving ? 0 : 2)
    for (let i = 1; i < crew; i++) sim.noteGround(i, false, 2)
    sim.step(dt)
    if (driving) drive(b, sim, (m) => sim.command(0, m))
    onStep?.(sim, t)
    t += dt
    // A new stop: the crowd's outlaws are reported (fewer for a smaller crew, as passengers.js rolls them).
    if (sim.manifest.index !== lastIdx) {
      lastIdx = sim.manifest.index
      const [lo, hi] = CREW_SIZE.outlaws[crew]
      const k = lo + Math.floor(roll() * (hi - lo + 1))
      sim.command(0, { c: 'manifest', tiers: Array.from({ length: k }, () => Math.floor(roll() * 2)) })
    }
    // Stopped at a boarding stop: inspect once (any seat), arrest what was found, now and then an honest one.
    if (sim.station.stopped && sim.run.legsDone < sim.route.legs && stopDone !== sim.manifest.index && sim.manifest.tiers) {
      stopDone = sim.manifest.index
      for (let i = 0; i < sim.manifest.tiers.length; i++) if (roll() < skill.catch) sim.command(i % crew, { c: 'arrest', ok: true })
      if (roll() < skill.wrong) sim.command(0, { c: 'arrest', ok: false })
    }
    // Bandits: every player aboard who is not driving shoots (a lone player drives nothing while they fight).
    if (attack) {
      const shooters = crew === 1 ? 1 : crew - 1 + 0.3 // in a crew the engineer helps a little from the cab
      if (roll() < skill.drop * shooters * dt) sim.command(Math.floor(roll() * crew), { c: 'down' })
      // The gang boss (Routes 5-6): hits on the rider once his escorts are down (the rules ignore them before that).
      if (sim.attack.active?.boss && roll() < skill.drop * shooters * 4 * dt) sim.command(Math.floor(roll() * crew), { c: 'bossHit', part: 'rider', w: 1 })
    }
    // Special bandits: a try at countering after a few seconds (whistle at a herd, shoot the uncoupler or the bundle).
    const hk = sim.hz.kind
    if (hk && sim.hz.id !== counterId) {
      counterId = sim.hz.id
      counterAt = t + 3 + roll() * 5
    }
    if (hk && counterAt > 0 && t >= counterAt) {
      counterAt = -1
      if (roll() < skill.counter * (crew === 1 ? 0.85 : 1)) {
        if (hk === 'herd') sim.command(0, { c: 'whistle', on: true }), sim.command(0, { c: 'whistle', on: false })
        else if (hk === 'uncoupler') sim.command(0, { c: 'counter', id: sim.hz.id, how: 'shot' })
        else if (hk === 'dynamite') sim.command(0, { c: 'counter', id: sim.hz.id, how: 'bundle' }) || (counterAt = t + 1)
      }
    }
    for (const e of sim.drainEvents()) log.push({ ...e, at: t, s: sim.train.s, atkOn: !!sim.attack.active, hzOn: sim.hz.active, off: sim.station.offset })
  }
  return { sim, log, time: sim.run.time, net: sim.run.result?.net, result: sim.run.result }
}

// The engineer (the same rules as Safe-railway-backend/scripts/botstep.mjs, read straight from the sim).
function drive(b, sim, send) {
  if (sim.run.state !== 'running') return
  const t = sim.time
  const e = sim.engine.sim
  const dist = sim.station.s0 - (sim.train.s - CAB_Z)
  const v = sim.train.speed
  const once = (k, val, m) => {
    if (b.sent[k] !== val) {
      b.sent[k] = val
      send(m)
    }
  }
  const stopped = sim.station.stopped
  if (stopped && sim.run.legsDone !== b.legSeen) {
    b.legSeen = sim.run.legsDone
    b.waitUntil = t + 8
    b.leaving = false
    send({ c: 'buyCoal' })
  }
  if (stopped && t < b.waitUntil) {
    once('th', 0, { c: 'throttle', v: 0 })
    once('br', 1, { c: 'brake', v: 1 })
  } else {
    if (stopped) b.leaving = true
    if (b.leaving && dist < -8) b.leaving = false
    const target = b.leaving || dist < -3 ? 15 : dist > 0 ? Math.min(15, Math.sqrt(2 * 0.55 * Math.max(0, dist - 0.6))) : 0
    let th = 0.25
    let br = 0
    if (v < target - 0.5) th = 0.8
    else if (v > target + 0.3) {
      th = 0
      br = Math.min(1, (v - target) * 0.5 + (target < 3 ? 0.4 : 0.1))
    }
    // The levers are re-sent after a break away from the cab (the room keeps whatever was last set).
    if (e.throttleTarget !== b.sent.th) b.sent.th = undefined
    if (e.brakeTarget !== b.sent.br) b.sent.br = undefined
    once('th', +th.toFixed(2), { c: 'throttle', v: th })
    once('br', +br.toFixed(2), { c: 'brake', v: br })
  }
  if (t >= b.shovelAt && e.fire < 0.4 && e.coal > 0 && e.pressure < 0.75) {
    b.shovelAt = t + 2.2
    send({ c: 'door', on: true })
    send({ c: 'shovel', clean: true })
    send({ c: 'door', on: false })
  }
  once('valve', e.water < 0.6, { c: 'valve', on: e.water < 0.6 })
  if (e.pressure > 0.86) send({ c: 'door', on: true })
  else if (e.doorOpen && e.pressure < 0.8) send({ c: 'door', on: false })
}

if (process.argv[1]?.endsWith('crew-pay.mjs')) {
  const N = Number(process.argv[2]) || 40
  console.log(`pay per head, mean of ${N} scripted runs (no AI crew)`)
  console.log('route | crew | net (whole crew) | per head | vs solo | minutes | per head per min | tows | runs > Route cap?')
  for (const route of [1, 2, 3, 4, 5, 6]) {
    let solo = 0
    for (const crew of [1, 2, 3]) {
      let net = 0
      let mins = 0
      let tows = 0
      let unfinished = 0
      for (let seed = 1; seed <= N; seed++) {
        const r = playRun({ route, seed, crew })
        if (!r.result) {
          unfinished++
          continue
        }
        net += r.result.net
        mins += r.result.time / 60
        tows += r.result.counts.tows ?? 0
      }
      const done = N - unfinished
      const head = net / done / crew
      if (crew === 1) solo = head
      console.log(`${route} | ${crew} | $${Math.round(net / done)} | $${Math.round(head)} | ${Math.round((head / solo) * 100)}% | ${(mins / done).toFixed(1)} | $${(head / (mins / done)).toFixed(0)} | ${tows} | unfinished ${unfinished}`)
    }
  }
}
