import { ECONOMY, PASSENGERS, RUN, STATION, TRACK, TRAIN, UPGRADES } from '../config.js'
import { createEngineSim } from '../train/engine.js'
import { createEconomy } from '../run/economy.js'
import { routeById, tenderShovels } from '../routes.js'
import { gradeAt, heightAt } from './track.js'

// The crew train, headless (Phase 13b): everything the server decides about ONE run, with no
// three.js, no DOM and no clock of its own. The browser's own train (train/train.js, station/,
// run/run.js) stays as it is for solo play; this is the same rules for a room: the steam engine
// (train/engine.js, shared as is), the train's motion by arc length, the station stop rules
// (station/station.js), the cash box and the books (run/economy.js), the run flow (run/run.js:
// arrive, payout), the rescue tow and the coal / loan purchases. It is bundled into the backend by
// scripts/sync-shared.mjs, so the numbers can never drift.
//
// Input is `command(seat, msg)`, output `snapshot()` plus `drainEvents()`. Passengers are a plain
// COUNT here (a stub: waiting / alighting from PASSENGERS, a fare each); the manifest with real
// outlaws, inspection and the director's attacks come in later sub-phases through the same
// economy hooks (`fare`, `bounty`, `banditDown`, `wrongArrest`, `robbed`).

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const PG = PASSENGERS
const T = ECONOMY.tow
const SHOVEL_GAP = 0.3 // s between two shovelfuls from one seat (the animation takes longer)
const SEATS_MAX = 3

export function createCrewSim({ routeId = 1, upgrades = {}, rand = Math.random, seatsMax = SEATS_MAX } = {}) {
  const route = routeById(routeId)
  const engine = createEngineSim({
    coal: tenderShovels(route, !!upgrades.tender),
    warning: upgrades.boiler ? UPGRADES.boiler.warning : undefined,
    brakeLag: upgrades.brake ? UPGRADES.brake.brakeLag : undefined,
  })
  const sim = engine.sim
  const maxCoal = sim.coal
  const economy = createEconomy({ route, players: seatsMax, random: rand })

  const train = { s: TRAIN.startS, speed: 0, accel: 0 }
  const tow = { on: false, target: 0 }
  const events = []
  const emit = (k, d) => events.push(d ? { k, ...d } : { k })
  const seated = new Set() // seats that rode (and are paid): any seat that ever joined
  const lastTouch = new Float64Array(seatsMax).fill(-1e9) // sim time of each seat's last engine control
  const lastShovel = new Float64Array(seatsMax).fill(-1e9)
  let t = 0
  let engineSeat = -1 // who touched the engine controls last

  // --- Stations (station/station.js): one stop mark ahead, the one just passed is forgotten ---
  const st = { s0: 0, index: 0, name: '', stopped: false, arrived: false, offset: 0 }
  let movedSince = false
  let stillFor = 0
  let nameIndex = 0
  const names = route.stations
  function levelSpot(from) {
    for (let s = from; s < from + STATION.flatSearch; s += 6) {
      const pole = ((s % TRACK.pole.spacing) + TRACK.pole.spacing) % TRACK.pole.spacing
      if (pole < 6 || pole > TRACK.pole.spacing - 6) continue
      let ok = true
      for (let u = s + STATION.platform.u0 - 30; u <= s + 12 + 30 && ok; u += 5) if (Math.abs(gradeAt(u)) > 0.0008) ok = false
      if (ok) return s
    }
    return from
  }
  function place(from, keep = false) {
    st.s0 = levelSpot(from)
    if (!keep) {
      st.index = nameIndex
      st.name = names[nameIndex % names.length]
      nameIndex++
    }
    st.stopped = st.arrived = false
  }
  place(TRAIN.startS + STATION.first)

  // --- The run (run/run.js) ---
  const run = { state: 'running', serial: 1, legsDone: 0, time: 0, departed: false, stall: 0, aboard: PG.startSeated, arriveT: 0, result: null }
  const R = route
  const intIn = ([a, b]) => a + Math.floor(rand() * (b - a + 1))

  const atStop = () => run.state === 'running' && st.stopped && run.legsDone < R.legs

  function onArrive() {
    if (run.state !== 'running') return
    run.legsDone++
    run.stall = 0
    run.departed = true
    emit('arrive', { leg: run.legsDone, name: st.name })
    if (run.legsDone >= R.legs) {
      run.state = 'arrived'
      run.arriveT = 0
      emit('arrived')
      return
    }
    // A boarding stop (stub crowd): some alight, the waiting ones board and pay their fare.
    const out = Math.min(run.aboard, intIn(PG.alight))
    run.aboard -= out
    const inn = intIn(PG.waiting)
    for (let i = 0; i < inn; i++) economy.fare()
    run.aboard += inn
    emit('board', { alight: out, board: inn, aboard: run.aboard })
  }

  function finish() {
    run.state = 'payout'
    const ids = [...seated].sort((a, b) => a - b)
    run.result = economy.result({ aboard: run.aboard, time: run.time, legs: R.legs, seatIds: ids.length ? ids : [0] })
    run.result.at = Date.now()
    emit('payout')
  }

  // The rescue tow: a scripted pull to a stop mark.
  function towAccel(dt) {
    const dist = tow.target - train.s
    if (dist < 0.4 && train.speed < 0.2) {
      tow.on = false
      return -train.speed / dt
    }
    const want = dist <= 0.05 ? 0 : Math.min(T.speed, Math.sqrt(2 * T.brake * 0.85 * Math.max(0, dist)) + 0.3)
    const dv = Math.max(-T.brake * 1.6 * dt, Math.min(T.accel * dt, want - train.speed))
    return dv / dt
  }
  function startTow() {
    const paid = economy.tow()
    emit('tow', { paid })
    place(train.s - TRAIN.cab.z + T.ahead, true)
    tow.on = true
    tow.target = st.s0 + TRAIN.cab.z
    run.stall = 0
  }

  // --- The tick ---
  function step(dt) {
    t += dt
    // Steam engine and the train's motion (train/train.js tick).
    let a = engine.tick(dt, train.speed, gradeAt(train.s))
    if (tow.on) a = towAccel(dt)
    train.speed = clamp(train.speed + a * dt, -TRAIN.maxSpeed, TRAIN.maxSpeed)
    if (Math.abs(train.speed) < 1e-4) train.speed = 0
    train.accel += (a - train.accel) * Math.min(1, dt * 2)
    train.s += train.speed * dt

    // Stop detection (station.js update): cab centre against the stop mark.
    const cabS = train.s - TRAIN.cab.z
    const off = cabS - st.s0
    st.offset = off
    if (Math.abs(train.speed) > 0.5) movedSince = true
    if (Math.abs(train.speed) < STATION.stopSpeed) stillFor += dt
    else stillFor = 0
    const still = stillFor > 0.5
    const atPlatform = still && Math.abs(off) <= STATION.boardWindow
    if (atPlatform !== st.stopped) {
      st.stopped = atPlatform
      if (atPlatform && !st.arrived) {
        st.arrived = true
        onArrive()
      }
    }
    if (st.arrived && !atPlatform && Math.abs(train.speed) > 0.6 && off > -STATION.boardWindow) {
      st.arrived = false
      run.departed = true
      emit('depart')
    }
    if (off > 650) {
      // Well past: the next stop mark.
      const old = st.s0
      place(Math.max(cabS + 400, old + R.spacing))
    }
    if (movedSince && still) {
      movedSince = false
      let kind = ''
      let distance = 0
      if (Math.abs(off) <= STATION.window) (kind = 'smooth'), (distance = Math.abs(off))
      else if (off > STATION.window && off < 500) (kind = 'overshoot'), (distance = off - STATION.window)
      else if (off < -STATION.window && off > -400) (kind = 'short'), (distance = -STATION.window - off)
      if (kind) emit('stop', { kind, distance: +distance.toFixed(2), seat: engineSeat })
    }

    // The run's flow (run.js update).
    if (run.state === 'arrived') {
      run.arriveT += dt
      if (run.arriveT > RUN.arriveDelay) finish()
      return
    }
    if (run.state !== 'running') return
    run.time += dt
    economy.state.time = run.time
    const speed = Math.abs(train.speed)
    if (!run.departed && speed > RUN.departMin) run.departed = true
    if (tow.on) return
    const stalled = run.departed && !st.stopped && speed < RUN.stallSpeed
    run.stall = stalled ? run.stall + dt : 0
    if (run.stall >= T.stall) startTow()
  }

  // --- Commands: every one is checked here, never trusted from the client ---
  // Returns true when it did something (the room answers `no` otherwise).
  function command(seat, m) {
    if (!(seat >= 0 && seat < seatsMax) || !m || typeof m !== 'object') return false
    if (run.state === 'payout') return false
    const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : null)
    const touch = () => {
      lastTouch[seat] = t
      engineSeat = seat
    }
    switch (m.c) {
      case 'throttle': {
        const v = num(m.v, -1, 1)
        if (v === null || sim.burst) return false
        sim.throttleTarget = v
        return touch(), true
      }
      case 'brake': {
        const v = num(m.v, 0, 1)
        if (v === null) return false
        sim.brakeTarget = v
        return touch(), true
      }
      case 'door':
        sim.doorOpen = m.on === true
        return touch(), true
      case 'valve':
        sim.valveOpen = m.on === true
        return touch(), true
      case 'whistle':
        sim.whistle = m.on === true
        if (m.on === true) emit('whistle', { seat })
        return true
      case 'shovel': {
        if (t - lastShovel[seat] < SHOVEL_GAP) return false
        lastShovel[seat] = t
        const r = engine.shovel(m.clean === true)
        touch()
        emit('shovel', { seat, r })
        return r !== 'empty'
      }
      case 'hammer': {
        const i = Math.floor(num(m.seam, 0, 31) ?? -1)
        if (i < 0 || !sim.patch) return false
        const left = engine.hammer(i)
        touch()
        return left >= 0
      }
      case 'buyCoal': {
        if (!atStop()) return false
        const n = economy.buyCoal(sim.coal, maxCoal)
        sim.coal = Math.min(maxCoal, sim.coal + n)
        emit('coal', { seat, n })
        return n > 0
      }
      case 'loan': {
        if (!atStop() || !economy.canLoan(sim.coal, maxCoal)) return false
        const n = economy.takeLoan(sim.coal, maxCoal)
        sim.coal = Math.min(maxCoal, sim.coal + n)
        emit('loan', { seat, n })
        return n > 0
      }
      default:
        return false
    }
  }

  // The state the clients draw (small numbers only; the room quantises them).
  function snapshot() {
    return {
      t: +t.toFixed(3),
      s: +train.s.toFixed(3),
      v: +train.speed.toFixed(3),
      a: +train.accel.toFixed(3),
      e: {
        p: +sim.pressure.toFixed(4), f: +sim.fire.toFixed(3), h: +sim.heat.toFixed(3), w: +sim.water.toFixed(3), k: +sim.tank.toFixed(3),
        c: +sim.coal.toFixed(1), th: +sim.throttle.toFixed(3), br: +sim.brake.toFixed(3), bf: +sim.brakeForce.toFixed(3),
        d: sim.doorOpen ? 1 : 0, vl: sim.valveOpen ? 1 : 0, wn: +sim.warning.toFixed(2), bu: sim.burst ? 1 : 0,
        pt: sim.patch ? { time: +sim.patch.time.toFixed(1), seams: sim.patch.seams.slice() } : null,
      },
      st: { s0: +st.s0.toFixed(2), i: st.index, n: st.name, stopped: st.stopped ? 1 : 0 },
      run: { state: run.state, leg: run.legsDone, legs: R.legs, cash: economy.cash, aboard: run.aboard, stall: +run.stall.toFixed(1), tow: tow.on ? 1 : 0, serial: run.serial },
    }
  }

  return {
    route,
    economy,
    engine,
    train,
    station: st,
    run,
    step,
    command,
    snapshot,
    seat: (i) => seated.add(i),
    get time() {
      return t
    },
    get engineSeat() {
      return engineSeat
    },
    lastTouch,
    drainEvents() {
      return events.splice(0, events.length)
    },
    heightAt,
  }
}
