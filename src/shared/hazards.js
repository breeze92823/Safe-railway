import { FEATURES, HAZARDS as H, RIVAL } from '../config.js'

// Special bandits and random events (Phase 15), headless: the SAME rules run in the crew room (shared/crewSim.js)
// and in the solo game (client). Nobody draws anything here. The owner ticks `update(dt, ctx)` with a reused ctx
// object (no allocation per frame) and listens to `host.emit`:
//   haz     { id, kind, seed, ...}  an event begins (clients draw it from the seed: same on every screen)
//   hazEnd  { id, kind, how, ... }  it ended: how = saved | lost | hit | braked | scattered | waited | nudged | spooked | over
//   shed    { id, lost, amount }    the uncoupler won: the last car and its passengers are gone
//   blast   { id, hit, amount }     the dynamite went off (hit = it caught the train)
//   hazAct  { id, k }               something visible changed (plant, spook ...)
// ONE hazard at a time, never during a bandit attack (ctx.atkBusy), `quiet` s clear around each. The room owns
// when, how many and every dollar; counters come in as commands (`counter`) and each incident pays once.
//
// ctx (set by the owner each tick): running, tow, stopped, speed, rolled (m since the last departure),
// toStation (m of line to the next stop mark ahead), toBridge (m to the canyon bridge, 1e9 if none), atkBusy,
// atkQuiet (s since the last attack ended), trainS (the train's front, arc length), aboard.
// host: { emit(k, d), economy, setAboard(n), hitEngine(frac), forceStop(sec), seatOk(seat), payee(seat) }

export const KINDS = ['uncoupler', 'dynamite', 'herd', 'sand', 'rival']

// Where the rival train's front is `t` s into the race (pure: the clients draw it from the same numbers the room announced).
export function rivalPos(r, t) {
  const k = Math.min(t, RIVAL.ramp)
  return r.s0 + r.v0 * t + (r.vr - r.v0) * (t - k + (k * k) / (2 * RIVAL.ramp))
}

export function createHazards({ route, rand = Math.random, host, enabled = true }) {
  const rr = (a, b) => a + rand() * (b - a)
  const U = H.uncoupler
  const D = H.dynamite
  const Hd = H.herd

  let on = enabled && H.on
  let t = 0
  let quiet = 0 // s of calm still owed after the last hazard
  let next = rr(...H.firstAfter)
  let serial = 0
  let shedDone = false
  const plan = []
  const rid = route.id
  // The run's weather: 0 clear, 1 night, 2 rain (one roll, exclusive).
  let weather = 0
  function roll() {
    plan.length = 0
    weather = 0
    shedDone = false
    const w = H.weather[rid] || {}
    const r = rand()
    let acc = 0
    for (const k of ['night', 'rain', 'snow']) {
      acc += w[k] || 0
      if (r < acc) {
        weather = k === 'night' ? 1 : k === 'rain' ? 2 : 3
        break
      }
    }
    const ch = H.chance[rid] || {}
    const cap = H.caps[rid] ?? 0
    for (const k of KINDS) if (rand() < (ch[k] || 0)) plan.push(k)
    // herd and sand are alternatives on a long route: keep the cap by dropping extras at random
    while (plan.length > cap) plan.splice(Math.floor(rand() * plan.length), 1)
    // shuffle: the order of a run's hazards is its own
    for (let i = plan.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      const x = plan[i]
      plan[i] = plan[j]
      plan[j] = x
    }
    next = rr(...H.firstAfter)
    quiet = 0
  }
  roll()

  // The one live incident (reused).
  const inc = { on: false, id: 0, kind: '', t: 0, seed: 0, at: 0, len: 0, phase: 0, fuse: 0, spooked: false, willSpook: false, spookAt: 0, cows: 0, waitT: 0, countered: false, how: '' }
  const rainK = () => (weather === 2 ? H.rain.brake : weather === 3 ? H.snow.brake : 1)

  function finish(how, extra) {
    host.emit('hazEnd', extra ? { id: inc.id, kind: inc.kind, how, ...extra } : { id: inc.id, kind: inc.kind, how })
    const i = plan.indexOf(inc.kind)
    if (i >= 0) plan.splice(i, 1)
    inc.on = false
    quiet = H.quiet
    next = rr(...H.gap)
  }

  function canStart(kind, c) {
    if (c.speed < H.speedMin || c.rolled < H.minRolled || c.toStation < H.need[kind] || c.toBridge < H.need[kind] + H.bridgeClear || (c.toFeature ?? 1e9) < FEATURES.avoid) return false
    if (kind === 'rival' && c.toStation > RIVAL.maxStart) return false
    if (kind === 'uncoupler' && (shedDone || c.aboard < 1)) return false
    return true
  }

  function start(kind, c) {
    inc.on = true
    inc.id = ++serial
    inc.kind = kind
    inc.t = 0
    inc.seed = (rand() * 2147483647) >>> 0
    inc.phase = 0
    inc.countered = false
    inc.spooked = false
    const d = { id: inc.id, kind, seed: inc.seed }
    if (kind === 'uncoupler') {
      d.ride = U.ride
      d.pull = U.pull
    } else if (kind === 'dynamite') {
      // Far enough that braking (rain-adjusted) stops the train clear of the blast, at the speed it has now (never under 11 m/s).
      const v = Math.max(c.speed, 11)
      const dist = ((v * v) / (2 * D.brakeDecel * rainK())) * D.margin + D.near + D.radius
      inc.at = c.trainS + Math.min(D.max, Math.max(D.min, dist))
      inc.willSpook = rand() < D.spook
      d.ride = D.ride
      d.at = Math.round(inc.at * 10) / 10
    } else if (kind === 'herd') {
      const v = Math.max(c.speed, 9)
      const dist = ((v * v) / (2 * D.brakeDecel * rainK())) * D.margin + D.near
      inc.at = c.trainS + Math.min(Hd.max, Math.max(Hd.min, dist))
      inc.cows = Math.round(rr(Hd.cows[0] - 0.49, Hd.cows[1] + 0.49))
      inc.waitT = 0
      d.at = Math.round(inc.at * 10) / 10
      d.cows = inc.cows
    } else if (kind === 'rival') {
      inc.s0 = c.trainS + RIVAL.gap
      inc.v0 = Math.max(c.speed, 4)
      inc.vr = rr(...RIVAL.pace)
      inc.line = c.trainS + c.toStation - RIVAL.line
      inc.won = null
      inc.endT = 0
      d.s0 = Math.round(inc.s0 * 10) / 10
      d.v0 = Math.round(inc.v0 * 10) / 10
      d.vr = Math.round(inc.vr * 100) / 100
      d.line = Math.round(inc.line * 10) / 10
      d.side = rand() < 0.5 ? -1 : 1
    } else {
      inc.len = rr(...H.sand.len)
      d.len = Math.round(inc.len)
    }
    host.emit('haz', d)
  }

  function blast(c) {
    const dist = inc.at - c.trainS
    const hit = dist < D.radius
    let amount = 0
    if (hit) {
      amount = host.economy.fine('blast', Math.min(D.fineCap, Math.round(host.economy.cash * D.finePct)))
      host.hitEngine(D.pressure)
      host.forceStop(D.stop)
    }
    host.emit('blast', { id: inc.id, hit, amount })
    finish(hit ? 'hit' : 'braked', hit ? { amount } : undefined)
  }

  function shed(c) {
    const n = Math.round(c.aboard * U.share)
    const refund = Math.min(U.refundCap, n * route.fare)
    const amount = host.economy.fine('shed', Math.min(U.total, refund + U.fine))
    host.setAboard(Math.max(0, c.aboard - n))
    shedDone = true
    host.emit('shed', { id: inc.id, lost: n, amount })
    finish('lost', { amount })
  }

  function tickIncident(dt, c) {
    inc.t += dt
    switch (inc.kind) {
      case 'uncoupler':
        if (inc.t >= U.ride + U.pull + U.grace) shed(c)
        break
      case 'dynamite': {
        if (inc.phase === 0 && inc.t >= D.ride) {
          // Planted: the fuse is as long as the train needs at its present speed to come within the blast radius.
          inc.phase = 1
          inc.fuse = Math.min(D.fuseMax, Math.max(D.fuseMin, (inc.at - c.trainS - D.radius + 9) / Math.max(c.speed, 5)))
          inc.t = 0
          host.emit('hazAct', { id: inc.id, k: 'plant', fuse: Math.round(inc.fuse * 10) / 10 })
        } else if (inc.phase === 1 && (inc.t >= inc.fuse || inc.at - c.trainS < D.trigger)) blast(c)
        break
      }
      case 'herd': {
        const dist = inc.at - c.trainS
        if (inc.spooked && inc.t >= inc.spookAt) {
          finish('scattered')
          break
        }
        if (dist < 6) {
          if (c.speed > Hd.hitSpeed) {
            const amount = host.economy.fine('herd', Math.min(Hd.fineCap, Math.round(host.economy.cash * Hd.finePct)))
            host.hitEngine(Hd.pressure)
            host.forceStop(Hd.stop)
            host.emit('hazAct', { id: inc.id, k: 'hit', amount })
            finish('hit', { amount })
          } else finish('nudged')
          break
        }
        if (c.speed < 0.5 && dist < 250) {
          inc.waitT += dt
          if (inc.waitT >= Hd.wait) finish('waited')
        } else inc.waitT = 0
        if (inc.t >= Hd.timeout) finish('over')
        break
      }
      case 'rival': {
        if (inc.won === null) {
          const pos = rivalPos(inc, inc.t)
          if (c.trainS >= inc.line) {
            inc.won = true
            const amount = host.economy.saved(RIVAL.win[rid] ?? 0, 0)
            host.emit('hazAct', { id: inc.id, k: 'raceEnd', won: 1, amount })
            inc.endT = inc.t + RIVAL.endAfter
          } else if (pos >= inc.line || inc.t > 150) {
            inc.won = false
            const amount = host.economy.fine('rival', Math.min(RIVAL.lose[rid] ?? 0, Math.round(host.economy.cash * 0.2)))
            host.emit('hazAct', { id: inc.id, k: 'raceEnd', won: 0, amount })
            inc.endT = inc.t + RIVAL.endAfter
          }
        } else if (inc.t >= inc.endT) finish(inc.won ? 'won' : 'lost')
        break
      }
      default:
        if (inc.t >= inc.len || c.toStation < H.sand.endBefore) finish('over')
    }
  }

  return {
    get weather() {
      return weather
    },
    get rainBrake() {
      return rainK()
    },
    get active() {
      return inc.on
    },
    get id() {
      return inc.on ? inc.id : 0
    },
    get kind() {
      return inc.on ? inc.kind : ''
    },
    get bundle() {
      return inc.on && inc.kind === 'dynamite' ? inc.at : -1
    },
    get herdAt() {
      return inc.on && inc.kind === 'herd' ? inc.at : -1
    },
    get quiet() {
      return inc.on ? 0 : quiet
    },
    get planned() {
      return plan.slice()
    },
    get inc() {
      return inc
    },
    setEnabled(v) {
      on = v && H.on
    },
    reset: roll,
    // Dev/test only: begin this hazard now, whatever the conditions.
    devStart(kind, c) {
      if (inc.on || !KINDS.includes(kind)) return false
      if (!plan.includes(kind)) plan.push(kind)
      start(kind, c)
      return true
    },
    // A new run on the same sim (solo): roll again.
    update(dt, c) {
      if (!on) return
      t += dt
      if (inc.on) return tickIncident(dt, c)
      if (quiet > 0) quiet -= dt
      if (!c.running || c.tow || c.stopped || plan.length === 0) return
      if (next > 0) return void (next -= dt)
      if (quiet > 0 || c.atkBusy || c.atkQuiet < H.quiet) return
      for (let i = 0; i < plan.length; i++) {
        if (canStart(plan[i], c)) return void start(plan[i], c)
      }
    },
    // The engineer's whistle: scares a dynamiter still riding in, and a herd that is far enough ahead.
    whistle(c, seat = 0) {
      if (!inc.on) return false
      if (inc.kind === 'dynamite' && inc.phase === 0 && inc.willSpook && !inc.countered) {
        inc.countered = true
        host.emit('hazAct', { id: inc.id, k: 'spooked' })
        finish('spooked', { by: seat, amount: host.economy.saved(D.reward, host.payee(seat)) })
        return true
      }
      if (inc.kind === 'herd' && !inc.spooked) {
        const dist = inc.at - c.trainS
        if (dist >= Hd.whistle[0] && dist <= Hd.whistle[1]) {
          inc.spooked = true
          inc.spookAt = inc.t + Hd.scatter
          host.emit('hazAct', { id: inc.id, k: 'spook' })
          return true
        }
      }
      return false
    },
    // A seat says it foiled the incident (shot/roped/shoved the uncoupler, shot the bundle, dropped the dynamiter).
    // Checked here: it is the live incident, the way is allowed for that kind, the seat is aboard, once per incident.
    counter(seat, m, c) {
      if (!inc.on || inc.countered || m.id !== inc.id || !host.seatOk(seat)) return false
      if (inc.kind === 'uncoupler') {
        if (!U.hows.includes(m.how)) return false
        inc.countered = true
        const bounty = host.economy.banditDown(host.payee(seat))
        const bonus = host.economy.saved(U.reward, host.payee(seat))
        finish('saved', { by: seat, amount: bounty + bonus })
        return true
      }
      if (inc.kind === 'dynamite') {
        if (!D.hows.includes(m.how)) return false
        if (m.how === 'bundle' && !(inc.phase === 1 && inc.at - c.trainS <= D.shootRange && inc.at - c.trainS > 0)) return false
        if (m.how === 'down' && inc.phase !== 0) return false
        inc.countered = true
        let amount = host.economy.saved(D.reward, host.payee(seat))
        if (m.how === 'down') amount += host.economy.banditDown(host.payee(seat))
        host.emit('hazAct', { id: inc.id, k: m.how === 'bundle' ? 'defused' : 'downed' })
        finish('saved', { by: seat, amount })
        return true
      }
      return false
    },
  }
}
