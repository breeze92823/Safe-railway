import { AI, BOILER, CREW, STATION, WEAPONS } from '../config.js'

// AI crew (Phase 14): the brain of the seats no human sits in. Pure numbers, no three.js, no DOM,
// no clock: the room calls `think(dt)` every sim tick, the solo game every frame; the brain decides
// at AI.thinkHz (4 Hz) and acts ONLY through `gate.command(seat, msg)`, the very function a human's
// message goes through, so every rule, claim, cap and cooldown applies to it unchanged. It reads the
// train through `gate.fillView(v)` (the dials a human reads, the distance to the platform, the
// attack, the stop's outlaw COUNT) and never anything else.
//
// What it may know that a human does not: how many outlaws the stop holds (not who or where: the
// search is a delay and an error rate), and the attack's rider count. It never sees the future, the
// attack schedule or the books. Jobs: 1 engine, 2 station, 3 defence (0 = none). The messages it
// sends are preallocated and mutated: no allocation per think.

export const JOB = { none: 0, engine: 1, station: 2, defence: 3 }
export const ACT = { idle: 0, shovel: 1, lever: 2, hammer: 3, aim: 4, point: 5, rope: 6 }
const ACT_TIME = [0, 0.9, 0.5, 0.45, 0.35, 1.2, 1.5]
const CAB = CREW // (kept so a bundle tree-shakes the same config the sim uses)
void CAB

// The view the gate fills (one object, reused).
export function newView() {
  return {
    t: 0, speed: 0, pressure: 0, fire: 0, water: 0, tank: 0, coal: 0, maxCoal: 1, door: false, valve: false, burst: false, patch: null,
    offset: -999, stopped: false, stopIndex: 0, legsDone: 0, legs: 1, running: false, tow: false, atStop: false,
    outlaws: -1, arrested: 0, wrong: 0,
    waiting: 0, // solo: passengers still on the platform to board (the engineer does not pull out on them)
    attackOn: false, attackId: 0, attackRiders: 0, attackDowns: 0,
    bossPhase: 0, // Phase 16c: 0 no boss, 1 escorts, 2 duel, 3 finish (the AI shoots him in 2 and 3, but never lands the last point)
    // Phase 15: what a human sees of a special bandit or event (the HUD cue, the chip's metres, the sky): kind 0 none 1 uncoupler 2 dynamite 3 herd 4 sand
    hzKind: 0, hzId: 0, hzT: 0, hzPlanted: false, hzDist: -1, wx: 0, ice: 0,
    // Phase 16b: the bridge speed limit as a human reads it off the sign: metres to its start (1e9 = no sign in view), to its end, the limit (m/s)
    limDist: 1e9, limEnd: -1, limSpeed: 0,
    fallen: 0, // bit per seat lying off the train
    held: [false, false, false, false], // [_, engine, station, defence]: a human holds the job
    humans: 0,
  }
}

export function createCrewAi({ gate, rand = Math.random, level = AI.level, seats = 3 } = {}) {
  let L = AI.levels[level] ?? AI.levels.steady
  const v = newView()
  const brains = []
  const shared = { stationDone: -1 }
  const urg = new Float64Array(4)
  let acc = 0
  let now = 0
  let thinkMs = 0
  let thinks = 0

  const rr = (a, b) => a + rand() * (b - a)
  const gauss = () => {
    let u = 0
    while (u === 0) u = rand()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand())
  }
  // Preallocated messages (mutated, never rebuilt).
  const M = {
    throttle: { c: 'throttle', v: 0 },
    brake: { c: 'brake', v: 0 },
    door: { c: 'door', on: false },
    valve: { c: 'valve', on: false },
    whistle: { c: 'whistle', on: false },
    shovel: { c: 'shovel', clean: false },
    hammer: { c: 'hammer', seam: 0 },
    buyCoal: { c: 'buyCoal' },
    loan: { c: 'loan' },
    fire: { c: 'fire', gun: 'revolver' },
    down: { c: 'down' },
    bossHit: { c: 'bossHit', part: 'rider', w: 1 },
    arrestOk: { c: 'arrest', ok: true },
    arrestBad: { c: 'arrest', ok: false },
    rescue: { c: 'rescue', seat: 0 },
    counter: { c: 'counter', id: 0, how: 'shot' },
  }

  function make(seat) {
    return {
      seat, on: false, job: 0, since: 0, readyAt: 0, act: 0, actUntil: 0,
      // engine
      fix: 0, lastThr: 9, lastBrk: 9, err: 0, late: false, errStop: -1, leaving: false, shovelAt: 0, doorShutAt: 0, hammerAt: 0,
      whistleStop: -1, whistleOff: 0, boughtLeg: -1, dwellFrom: -1, dwellStop: -1, venting: false,
      // station
      stopLeg: -1, nextAt: 0, idx: 0, missed: 0, wrongAt: -1, wrongDone: true, manifestWait: 0,
      // defence
      attackId: -1, engageAt: 0, shotAt: 0, reloadUntil: 0, shots: 0, hits: 0,
      // events (Phase 15)
      hzSeen: -1, hzBlind: false, hzReactAt: 0, hzWhistled: -1, hzWalkAt: 0, hzDone: -1, hzErr: 0,
      // rescue
      rescueAt: -1, rescueSeat: -1, nextRope: 0,
    }
  }
  for (let i = 0; i < seats; i++) brains.push(make(i))

  const act = (b, a) => {
    b.act = a
    b.actUntil = now + ACT_TIME[a]
  }
  const send = (b, msg) => gate.command(b.seat, msg)

  // ---- job assignment -------------------------------------------------------------------------
  function assign() {
    urg[1] = v.running && !v.tow ? (v.stopped ? 1 : 2) : 0
    urg[2] = v.running && v.stopped && v.legsDone < v.legs && shared.stationDone !== v.legsDone ? 2.5 : 0
    urg[3] = v.attackOn && (v.attackDowns < v.attackRiders || v.bossPhase >= 2) ? 4 : v.hzKind === 1 ? 4.5 : v.hzKind === 2 && v.hzPlanted && v.hzDist > 0 && v.hzDist < 125 ? 3 : 0
    // An AI that holds a job a human now holds, or that no longer has work, lets go (the human sees no jerk: the levers stay put).
    for (const b of brains) {
      if (!b.on || !b.job) continue
      if (v.held[b.job] || (urg[b.job] <= 0 && now - b.since >= AI.hold)) b.job = 0
    }
    for (let pass = 0; pass < 3; pass++) {
      // The most urgent job nobody (human or AI) holds.
      let best = 0
      for (let j = 1; j <= 3; j++) {
        if (urg[j] <= 0 || v.held[j] || brains.some((b) => b.on && b.job === j)) continue
        if (!best || urg[j] > urg[best]) best = j
      }
      if (!best) break
      // A free AI, else the one whose job is least urgent (and has held it long enough).
      let pick = null
      let low = urg[best]
      for (const b of brains) {
        if (!b.on) continue
        if (b.job === 0) {
          pick = b
          low = -1
          break
        }
        const u = urg[b.job]
        if (u < low && now - b.since >= AI.hold) (pick = b), (low = u)
      }
      if (!pick) break
      pick.job = best
      pick.since = now
      pick.readyAt = now + rr(L.react[0], L.react[1])
      pick.lastThr = pick.lastBrk = 9
    }
  }

  // ---- engine -----------------------------------------------------------------------------------
  function engine(b) {
    if (v.burst) return patch(b)
    const dist = -v.offset + b.err // m to the mark as the AI judges it
    if (v.stopIndex !== b.errStop) {
      b.errStop = v.stopIndex
      b.err = gauss() * L.stopErr
      b.late = rand() < (L.late ?? 0.06)
      b.leaving = false
      b.dwellStop = -1
    }
    // --- the platform: hold, buy coal, wait for the station job, then go.
    if (v.stopped && v.running) {
      if (b.dwellStop !== v.stopIndex) {
        b.dwellStop = v.stopIndex
        b.dwellFrom = now
      }
      lever(b, 0, 1)
      if (b.boughtLeg !== v.legsDone && v.atStop) {
        b.boughtLeg = v.legsDone
        if (v.coal < v.maxCoal * L.buyAt) {
          if (!send(b, M.buyCoal) && v.coal < v.maxCoal * 0.2) send(b, M.loan)
        }
      }
      const waited = now - b.dwellFrom
      const done = (v.outlaws >= 0 && v.arrested >= v.outlaws) || shared.stationDone === v.legsDone || v.held[2] === false && v.outlaws === 0
      if (waited >= AI.dwell.max || (waited >= AI.dwell.min && done && v.waiting === 0)) b.leaving = true
      fireAndWater(b) // the fire needs feeding at the platform too
      if (!b.leaving) return
    }
    // Past the mark by more than a car's length (the next mark is not placed yet): that stop is behind us, drive on.
    if (!b.leaving && v.offset > 40) b.leaving = true
    if (b.leaving && v.offset > 8 && v.stopIndex !== b.errStop) b.leaving = false
    // --- the whistle on the approach.
    if (dist < 250 && dist > 120 && b.whistleStop !== v.stopIndex && !b.leaving) {
      b.whistleStop = v.stopIndex
      M.whistle.on = true
      send(b, M.whistle)
      b.whistleOff = now + 1.1
    }
    if (b.whistleOff && now >= b.whistleOff) {
      b.whistleOff = 0
      M.whistle.on = false
      send(b, M.whistle)
    }
    // --- speed: cruise, brake to the mark on the planned curve, creep, back up a little if it overshot.
    const cruise = L.cruise * (v.hzKind === 5 ? L.race : 1) // a rival train alongside: the engineer pushes (Phase 16d)
    const plan = b.late ? 0.95 : AI.brakePlan
    let target
    if (b.leaving) target = cruise
    else if (dist > 0) target = Math.min(cruise, Math.sqrt(2 * plan * Math.max(0, dist - 0.6)))
    else target = 0
    const hzCap = hazardBrake(b)
    if (hzCap < target) target = hzCap
    const limCap = limitCap(b)
    if (limCap < target) target = limCap
    let thr
    let brk
    // Standing outside the platform window: creep back (or on) to the mark itself, with a little hysteresis so it never hunts.
    if (!b.leaving && v.speed < 0.6 && !v.stopped && Math.abs(v.offset) < 40 && Math.abs(v.offset) > STATION.boardWindow - 2) b.fix = v.offset > 0 ? -1 : 1
    else if (b.fix && Math.abs(v.offset) < 3) b.fix = 0
    if (!b.leaving && b.fix) {
      thr = b.fix < 0 ? -0.3 : 0.3
      brk = 0
    } else if (v.speed < target - 0.5) {
      // Too little steam to pull: let the fire catch up instead of spending what there is.
      thr = v.pressure < 0.42 && v.speed < 3 ? 0 : v.pressure < 0.55 ? 1 : 0.8
      brk = 0
    } else if (v.speed > target + 0.3) {
      thr = 0
      brk = Math.min(1, (v.speed - target) * 0.5 + (target < 3 ? 0.4 : 0.1))
    } else {
      thr = 0.25
      brk = 0
    }
    lever(b, thr, brk)
    fireAndWater(b)
  }

  // A planted bundle or a herd ahead: the engineer slows to stop clear of it, after a reaction (and sometimes it simply misses
  // the cue). It reads only what a human sees: the cue, the metres on the chip, its own dials. In a sandstorm the metres are noisier.
  function hazardBrake(b) {
    if (v.hzId === 0 || (v.hzKind !== 2 && v.hzKind !== 3)) {
      if (b.hzSeen >= 0 && v.hzId === 0) b.hzSeen = -1
      return 99
    }
    if (b.hzSeen !== v.hzId) {
      b.hzSeen = v.hzId
      b.hzBlind = rand() < L.hzMiss
      b.hzReactAt = now + rr(L.react[0], L.react[1])
      b.hzErr = gauss() * L.stopErr * (v.wx === 3 ? 2 : 1)
    }
    if (b.hzBlind || now < b.hzReactAt || (v.hzKind === 2 && !v.hzPlanted)) return 99
    if (v.hzKind === 3 && v.hzDist > 100 && v.hzDist < 320 && b.hzWhistled !== v.hzId && rand() < L.detect) {
      b.hzWhistled = v.hzId
      M.whistle.on = true
      send(b, M.whistle)
      b.whistleOff = now + 0.9
    }
    const d = v.hzDist - (v.hzKind === 2 ? 60 : 30) + b.hzErr
    return d > 0 ? Math.max(0, Math.sqrt(2 * AI.brakePlan * L.brakeAt * d)) : 0
  }

  // The bridge speed limit: from the sign on, slow so the limit holds at the span's start (planned like a stop), then stay at it.
  // Each engineer reads the sign with its own error (limOff m/s: a rookie drifts over, a veteran keeps a little under).
  function limitCap(b) {
    if (v.limSpeed <= 0) return 99
    if (b.limFor !== v.limSpeed) {
      b.limFor = v.limSpeed
      b.limErr = L.limOff + gauss() * 0.25
    }
    const lim = v.limSpeed + b.limErr
    if (v.limDist <= 0) return v.limEnd > 0 ? lim : 99
    if (v.limDist >= 1e8) return 99
    return Math.sqrt(lim * lim + 2 * AI.brakePlan * L.brakeAt * Math.max(0, v.limDist - 8))
  }

  function lever(b, thr, brk) {
    if (Math.abs(thr - b.lastThr) > 0.04) {
      M.throttle.v = thr
      if (send(b, M.throttle)) b.lastThr = thr
      act(b, ACT.lever)
    }
    if (Math.abs(brk - b.lastBrk) > 0.06) {
      M.brake.v = brk
      if (send(b, M.brake)) b.lastBrk = brk
      act(b, ACT.lever)
    }
  }

  function setDoor(b, on) {
    if (v.door === on) return
    M.door.on = on
    send(b, M.door)
    act(b, ACT.lever)
  }
  function valveDoor(b, vent) {
    // Water: the injector from 0.55 to 0.9.
    const wantValve = v.valve ? v.water < 0.9 && v.tank > 0.02 : v.water < 0.55 && v.tank > 0.05
    if (wantValve !== v.valve) {
      M.valve.on = wantValve
      send(b, M.valve)
      act(b, ACT.lever)
    }
    // The door: shut, except to feed the fire or to let the boiler breathe.
    const hot = v.pressure > 0.86 || (v.door && v.pressure > 0.8)
    setDoor(b, vent || hot || now < b.doorShutAt)
  }
  function fireAndWater(b) {
    const feed = v.fire < 0.4 && v.coal > 0 && v.pressure < 0.75
    if (feed && now >= b.shovelAt) {
      if (!v.door && rand() >= L.doorMiss) {
        setDoor(b, true) // open, shovel on the next think
        b.doorShutAt = now + 1.2
        return valveDoor(b, true)
      }
      M.shovel.clean = rand() < L.clean
      send(b, M.shovel)
      act(b, ACT.shovel)
      b.shovelAt = now + L.shovelEvery * rr(0.85, 1.25)
      b.doorShutAt = now + 0.9
    }
    valveDoor(b, false)
  }

  // A burst boiler: hammer the seams. The AI is slower than a good player and sometimes misses a seam.
  function patch(b) {
    lever(b, 0, 1)
    const p = v.patch
    if (!p || now < b.hammerAt) return
    b.hammerAt = now + rr(0.42, 0.7)
    let i = -1
    for (let k = 0; k < p.length; k++) if (p[k] > 0) (i = k), (k = p.length)
    if (i < 0) return
    if (rand() < L.hammerMiss) i = Math.min(p.length - 1, Math.floor(rand() * p.length))
    M.hammer.seam = i
    send(b, M.hammer)
    act(b, ACT.hammer)
  }

  // ---- station ----------------------------------------------------------------------------------
  function station(b) {
    if (b.stopLeg !== v.legsDone) {
      b.stopLeg = v.legsDone
      b.idx = 0
      b.missed = 0
      b.manifestWait = 0
      b.nextAt = now + rr(2.5, 4) // walk to the coach, look around
      b.wrongDone = rand() >= L.wrong
      b.wrongAt = -1
    }
    if (now < b.nextAt || now < b.readyAt) return
    if (v.outlaws < 0) {
      // The crowd has not been counted yet: look for a few seconds, then call it a quiet stop.
      b.manifestWait += 0.25
      if (b.manifestWait > 8) shared.stationDone = v.legsDone
      return
    }
    if (b.wrongAt < 0) b.wrongAt = Math.floor(rand() * (v.outlaws + 1))
    // A wrong arrest at its turn (an honest man with a nervous look), then the real ones, each found with a chance.
    if (!b.wrongDone && b.idx + b.missed === b.wrongAt) {
      b.wrongDone = true
      send(b, M.arrestBad)
      act(b, ACT.point)
      b.nextAt = now + rr(L.inspect[0], L.inspect[1])
      return
    }
    if (b.idx + b.missed >= v.outlaws) {
      if (b.wrongDone) shared.stationDone = v.legsDone
      else b.wrongAt = b.idx + b.missed // the wrong arrest was still to come
      return
    }
    if (rand() < L.detect) {
      send(b, M.arrestOk)
      b.idx++
    } else b.missed++
    act(b, ACT.point)
    b.nextAt = now + rr(L.inspect[0], L.inspect[1])
  }

  // ---- defence ----------------------------------------------------------------------------------
  // The uncoupler on the last car / the bundle in sight: walk there, then shoot; counted by the room once.
  function defenceHazard(b) {
    if (b.hzDone === v.hzId) return
    if (b.hzSeen !== -2 - v.hzId) {
      b.hzSeen = -2 - v.hzId
      b.hzWalkAt = now + rr(L.hzWalk[0], L.hzWalk[1])
      b.shots = 0
      b.hits = 0
      b.reloadUntil = 0
    }
    if (now < b.hzWalkAt || now < b.shotAt || now < b.reloadUntil) return
    if (!send(b, M.fire)) return
    act(b, ACT.aim)
    b.shotAt = now + rr(L.shotGap[0], L.shotGap[1])
    if (++b.shots % WEAPONS.revolver.rounds === 0) b.reloadUntil = now + WEAPONS.revolver.reloadTime + 0.4
    if (rand() < L.aim * (v.hzKind === 2 ? 0.5 : 1) && ++b.hits >= AI.hitsPerDown) {
      b.hits = 0
      M.counter.id = v.hzId
      M.counter.how = v.hzKind === 2 ? 'bundle' : 'shot'
      if (send(b, M.counter)) b.hzDone = v.hzId
    }
  }

  function defence(b) {
    if (!v.attackOn && (v.hzKind === 1 || (v.hzKind === 2 && v.hzPlanted))) return defenceHazard(b)
    if (!v.attackOn) {
      b.attackId = -1
      return
    }
    if (b.attackId !== v.attackId) {
      b.attackId = v.attackId
      b.engageAt = now + rr(2, 5) + rr(L.react[0], L.react[1])
      b.shots = 0
      b.hits = 0
      b.reloadUntil = 0
    }
    if (now < b.engageAt || now < b.shotAt || now < b.reloadUntil || (v.attackDowns >= v.attackRiders && v.bossPhase < 2)) return
    if (!send(b, M.fire)) return
    act(b, ACT.aim)
    b.shotAt = now + rr(L.shotGap[0], L.shotGap[1])
    if (++b.shots % WEAPONS.revolver.rounds === 0) b.reloadUntil = now + WEAPONS.revolver.reloadTime + 0.4
    if (v.bossPhase >= 2) {
      if (rand() < L.aim * 0.5) send(b, M.bossHit) // the armoured boss: half the accuracy, and only the rider counts
    } else if (rand() < L.aim && ++b.hits >= AI.hitsPerDown) {
      b.hits = 0
      send(b, M.down)
    }
  }

  // ---- a mate who fell off: rope him back (any AI that is not driving) ------------------------------
  function rescue(b) {
    let seat = -1
    for (let s = 0; s < seats; s++) if (s !== b.seat && v.fallen & (1 << s)) seat = s
    if (seat < 0) {
      b.rescueAt = -1
      return
    }
    if (b.rescueSeat !== seat || b.rescueAt < 0) {
      b.rescueSeat = seat
      b.rescueAt = now + rr(L.rescue[0], L.rescue[1])
    }
    if (now < b.rescueAt || now < b.nextRope) return
    M.rescue.seat = seat
    if (send(b, M.rescue)) {
      act(b, ACT.rope)
      b.nextRope = now + CREW.rescue.gap + 0.5
    }
  }

  function think(dt) {
    acc += dt
    const step = 1 / AI.thinkHz
    if (acc < step) return false
    acc = Math.min(acc - step, step)
    now += step
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0
    gate.fillView(v)
    now = v.t
    assign()
    for (const b of brains) {
      if (!b.on) continue
      if (now >= b.readyAt) {
        if (b.job === JOB.engine) engine(b)
        else if (b.job === JOB.station) station(b)
        else if (b.job === JOB.defence) defence(b)
        if (b.job !== JOB.engine) rescue(b)
      }
      if (b.act && now >= b.actUntil) b.act = 0
    }
    if (t0) {
      thinkMs += performance.now() - t0
      thinks++
    }
    return true
  }

  return {
    think,
    brain: (seat) => brains[seat],
    // The station job of this stop is finished (every outlaw looked for).
    stationDone: () => shared.stationDone === v.legsDone,
    view: v,
    // Seat i is (or is no longer) played by the AI. Taking a seat from a human starts it idle.
    enable(seat, on) {
      const b = brains[seat]
      if (!b || b.on === on) return
      b.on = on
      b.job = 0
      b.act = 0
      b.readyAt = now + (on ? rr(L.react[0], L.react[1]) : 0)
      b.lastThr = b.lastBrk = 9
      b.rescueAt = -1
    },
    setLevel(name) {
      if (AI.levels[name]) L = AI.levels[name]
    },
    get level() {
      return L
    },
    stats: () => ({ thinks, ms: thinkMs, perThink: thinks ? thinkMs / thinks : 0 }),
    resetStats() {
      thinks = 0
      thinkMs = 0
    },
    // A new stop / run: the brains forget their per-stop notes.
    reset() {
      shared.stationDone = -1
      for (let i = 0; i < brains.length; i++) {
        const on = brains[i].on
        brains[i] = make(i)
        brains[i].on = on
      }
    },
  }
}

// The AI seats' pay (Phase 14): every seat's books are computed as for a human, but an AI seat's money never reaches an
// account. `returnShare` of it goes back to the humans (split equally), the rest is the company's wages. The server's own
// checks (books add up, per-player total <= net) hold unchanged: only a human's `personal` part grows.
export function settleAi(result, aiIds, returnShare = AI.pay.returnShare) {
  const ai = new Set(aiIds)
  const humans = result.players.filter((p) => !ai.has(p.id))
  let pool = 0
  let wages = 0
  for (const p of result.players) {
    if (!ai.has(p.id)) continue
    p.ai = true
    const back = Math.round(p.total * returnShare)
    pool += back
    wages += p.total - back
  }
  if (humans.length && pool > 0) {
    const each = Math.floor(pool / humans.length)
    humans.forEach((h, i) => {
      const x = i === 0 ? pool - each * (humans.length - 1) : each
      h.personal += x
      h.total += x
      h.bonusFromAi = x
    })
  } else wages += pool
  result.aiPay = { returned: humans.length ? pool : 0, wages }
  return result
}

void BOILER
