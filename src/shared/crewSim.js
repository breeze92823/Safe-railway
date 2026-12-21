import { ATTACKS, BOSS, BOILER, CANYON, CREW_SIZE, RUNMODS, CREW, ECONOMY, FEATURES, HAZARDS, PASSENGERS, RUN, STATION, THEMES, TRACK, TRAIN, WATER, WEAPONS, levelStat } from '../config.js'
import { createEngineSim } from '../train/engine.js'
import { createEconomy } from '../run/economy.js'
import { routeById, tenderShovels } from '../routes.js'
import { gradeAt, heightAt } from './track.js'
import { createHazards, KINDS as HZ_KINDS } from './hazards.js'
import { applyRun, clearOf, createLimits, featuresFor, nextSpan } from './features.js'
import { createBoss } from './boss.js'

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

// startS: where the engine is (a second run on the same line carries on from where the first ended).
// routeStartS: where this route's zone began (the canyon's bridge is measured from it).
export function createCrewSim({ routeId = 1, upgrades = {}, rand = Math.random, seatsMax = SEATS_MAX, startS = TRAIN.startS, serial = 1, routeStartS = startS, noHazards = false } = {}) {
  const route = routeById(routeId)
  const engine = createEngineSim({
    coal: tenderShovels(route, !!upgrades.tender),
    // upgrades: { tender, boiler, brake }: false/0 = none, true = level 1, 2-5 = that level (Part D: the crew's highest)
    warning: upgrades.boiler ? levelStat('boiler', 'warning', +upgrades.boiler) : undefined,
    brakeLag: upgrades.brake ? levelStat('brake', 'brakeLag', +upgrades.brake) : undefined,
  })
  const sim = engine.sim
  const maxCoal = sim.coal
  const economy = createEconomy({ route, players: seatsMax, random: rand, crew: 1 })

  const train = { s: startS, speed: 0, accel: 0 }
  const tow = { on: false, target: 0 }
  const events = []
  const emit = (k, d) => events.push(d ? { k, ...d } : { k })
  const seated = new Set() // seats that rode (and are paid): any seat that ever joined
  const lastTouch = new Float64Array(seatsMax).fill(-1e9) // sim time of each seat's last engine control
  const lastShovel = new Float64Array(seatsMax).fill(-1e9)
  const joinLeg = new Int8Array(seatsMax) // legs already done when each seat joined (the team share is weighted by what they rode)
  const greenAcc = new Float64Array(seatsMax)
  const lastFire = new Float64Array(seatsMax).fill(-1e9)
  // Rescues (Phase 13d+): a seat that is off the train (its own pose says so) while it rolls has FALLEN; another seat roping it
  // back counts once per fall, and a seat can only be 'rescued' again after a cool-down (so two friends can't farm the points).
  const fallenAt = new Float64Array(seatsMax).fill(-1)
  const fellEnd = new Float64Array(seatsMax).fill(-1e9)
  const rescued = new Uint8Array(seatsMax)
  const onGround = new Uint8Array(seatsMax)
  const lastRope = new Float64Array(seatsMax).fill(-1e9)
  let lastRecall = -1e9
  // Who is aboard (no AI crew: an empty seat stays empty). present = the seat holds a player (connected, or dropped and held for
  // CREW.hold); connected = the player is here now; car = the train car of their last pose (0 = the engine: the cab).
  const present = new Uint8Array(seatsMax)
  const connected = new Uint8Array(seatsMax)
  const carOf = new Int16Array(seatsMax).fill(-1)
  let crewSize = 1
  let unmanned = false // nobody aboard is connected: the train slows to a stop and waits (a lone player who dropped)
  const payee = (s) => s
  const claims = new Map() // 'patch' | 'inspect:<id>' | 'rider:<id>' -> { seat, until }
  let lastDenied = -1
  let t = 0
  let engineSeat = -1 // who touched the engine controls last

  // --- Stations (station/station.js): one stop mark ahead, the one just passed is forgotten ---
  const st = { s0: 0, index: 0, name: '', stopped: false, arrived: false, offset: 0 }
  let movedSince = false
  let stillFor = 0
  let nameIndex = 0
  const man = { index: -1, tiers: null, regular: null, bits: null, helpers: 0, helperArrested: 0, arrested: 0, wrong: 0, robbed: 0, decided: new Set() } // the stop's outlaws (reported once, then counted)
  const names = route.stations
  // Tunnels and the bridge limit (Phase 16b): the same spans every client derives from its zone start.
  const feat = applyRun(featuresFor(route, routeStartS + THEMES.start), route, serial)
  function levelSpot(from) {
    for (let s = from; s < from + STATION.flatSearch; s += 6) {
      if (!clearOf(feat, s, FEATURES.avoid + 40)) continue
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
    if (!keep) Object.assign(man, { index: st.index, tiers: null, bits: null, helpers: 0, helperArrested: 0, arrested: 0, wrong: 0, robbed: 0, decided: new Set() })
  }
  place(startS === TRAIN.startS ? startS + STATION.first : startS - TRAIN.cab.z + STATION.first)

  // --- The run (run/run.js) ---
  const run = { state: 'running', serial, legsDone: 0, time: 0, departed: false, stall: 0, aboard: PG.startSeated, arriveT: 0, result: null }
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
    // Paid: every seat that rode and still holds its player (a leaver forfeits; their share stays with the crew).
    const ids = [...seated].filter((i) => present[i]).sort((a, b) => a - b)
    // A gold shipment pays its cargo at the end of the line if the last car is still on the train (Phase 16d).
    if (feat.gold && !carShed) {
      const pay = RUNMODS.gold.pay[route.id] ?? 0
      economy.saved(pay, 0)
      emit('gold', { amount: pay })
    }
    run.result = economy.result({ aboard: run.aboard, time: run.time, legs: R.legs, seatIds: ids.length ? ids : [0], weights: (ids.length ? ids : [0]).map((i) => (R.legs - joinLeg[i]) / R.legs) })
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

  // --- Soft claims on shared jobs: the first seat in holds it while it keeps using it ---
  function tryClaim(key, seat, ttl) {
    const c = claims.get(key)
    if (c && c.until > t && c.seat !== seat) {
      lastDenied = c.seat
      return false
    }
    const fresh = !c || c.until <= t || c.seat !== seat
    claims.set(key, { seat, until: t + ttl })
    if (claims.size > 48) for (const [k, v] of claims) if (v.until <= t) claims.delete(k)
    if (fresh) emit('claim', { key, seat })
    return true
  }

  // --- Bandit attacks (the director's count and timing; the riders themselves are drawn by the clients) ---
  const rr = (a, b) => a + rand() * (b - a)
  const atk = { sinceEnd: 1e9, left: rr(...ATTACKS.firstAfter), planned: Math.round(rr(ATTACKS.perRun[0] - 0.49, ATTACKS.perRun[1] + 0.49)), done: 0, active: null, id: 0, rolled: 0 }
  if (feat.gold) atk.planned = Math.min(RUNMODS.gold.attacksMax, atk.planned * RUNMODS.gold.attacksX) // a gold shipment draws twice the gangs (Phase 16d)
  const bridgeS = route.theme === 'canyon' ? routeStartS + CANYON.river.bridgeAt : null
  // The gang boss (Phase 16c, shared/boss.js) takes the first attack slot after BOSS.minRun s of running on a route that rolled one.
  const boss = createBoss({
    route,
    rand,
    enabled: !noHazards,
    host: {
      emit,
      economy,
      payee: (s) => payee(s),
      isHuman: (s) => !!present[s],
      crew: () => crewSize,
      onEnd: (beaten) => endAttack(beaten),
    },
  })
  // Riders per attack scale with the crew (CREW_SIZE.riders): a lone player meets 2-3, a full crew 2-6.
  const ridersRoll = () => {
    const [lo, hi] = CREW_SIZE.riders[crewSize]
    return Math.round(rr(lo - 0.49, hi + 0.49))
  }
  function startAttack(riders = ridersRoll(), isBoss = false) {
    if (isBoss) riders = Math.min(riders, CREW_SIZE.riders[crewSize][1])
    const length = isBoss ? BOSS.length : rr(...ATTACKS.length)
    atk.active = { id: ++atk.id, riders, downs: 0, until: t + length + ATTACKS.warn[1], boss: isBoss }
    emit('attack', isBoss ? { id: atk.id, riders, length: Math.round(length), boss: 1 } : { id: atk.id, riders, length: Math.round(length) })
    if (isBoss) boss.start()
  }
  function endAttack(beaten) {
    if (!atk.active) return
    if (boss.on) return boss.abort() // ends the fight, which calls back here
    emit('attackEnd', { id: atk.active.id, beaten, downs: atk.active.downs })
    atk.active = null
    atk.sinceEnd = 0
    atk.done++
    atk.left = rr(...ATTACKS.gap)
  }
  function attackTick(dt, cabS) {
    if (atk.active) {
      if (t >= atk.active.until) endAttack(false)
      return
    }
    if ((atk.done >= atk.planned && !boss.want(run.time)) || tow.on || st.stopped || unmanned || Math.abs(train.speed) < ATTACKS.minSpeed) return
    if (hz.active || hz.quiet > 0) return // one bad thing at a time (Phase 15)
    if (atk.rolled < ATTACKS.stationClear) return // well clear of the station just left
    if (Math.abs(st.s0 - cabS) < ATTACKS.stationClear) return // and of the next
    if (bridgeS !== null && Math.abs(train.s - bridgeS) < CANYON.bridge.half + CREW.attackExclude) return // never on the bridge
    if (nextSpan(feat, train.s) < FEATURES.avoid * 3) return // nor in or just before a tunnel or on a limited bridge (Phase 16b)
    atk.left -= dt
    if (atk.left <= 0) {
      if (boss.want(run.time)) startAttack(BOSS.escorts[route.id] ?? 4, true)
      else startAttack()
    }
  }

  // --- Special bandits and events (Phase 15, shared/hazards.js): one hazard at a time, shared with the attacks ---
  const shock = { left: 0 } // a blast or a herd: a forced stop over a few seconds (never a fail)
  const hzc = { toFeature: 1e9, running: false, tow: false, stopped: false, speed: 0, rolled: 0, toStation: 1e9, toBridge: 1e9, atkBusy: false, atkQuiet: 1e9, trainS: 0, aboard: 0 }
  let carShed = false // the uncoupler won this run: a gold shipment's cargo is lost with the car
  const hz = createHazards({
    route,
    rand,
    enabled: HAZARDS.on && !noHazards,
    host: {
      emit: (k, d) => {
        if (k === 'shed') carShed = true
        emit(k, d)
      },
      economy,
      setAboard: (n) => {
        run.aboard = n
      },
      hitEngine: (f) => {
        sim.pressure = Math.max(0.05, sim.pressure * (1 - f))
      },
      forceStop: (sec) => {
        shock.left = Math.max(shock.left, sec)
      },
      seatOk: (seat) => !onGround[seat],
      payee,
    },
  })
  sim.brakeScale = hz.rainBrake
  const limits = createLimits({ features: feat, host: { emit, economy } })
  function hazardTick(dt, cabS) {
    hzc.running = run.state === 'running' && !unmanned // nobody here: no new event starts
    hzc.tow = tow.on
    hzc.stopped = st.stopped
    hzc.speed = Math.abs(train.speed)
    hzc.rolled = atk.rolled
    hzc.toStation = st.s0 - cabS
    const tb = bridgeS === null ? 1e9 : bridgeS - train.s
    hzc.toBridge = tb < -(CANYON.bridge.half + HAZARDS.bridgeClear) ? 1e9 : tb
    hzc.atkBusy = !!atk.active || (atk.done < atk.planned && atk.left < 8)
    hzc.toFeature = nextSpan(feat, train.s)
    hzc.atkQuiet = atk.sinceEnd
    hzc.trainS = train.s
    hzc.aboard = run.aboard
    hz.update(dt, hzc)
  }

  // --- The tick ---
  let waterUntil = -1 // the water tower is running into the tender until this time (renewed by 'water' commands)
  function step(dt) {
    t += dt
    if (t < waterUntil && sim.tank < 1) sim.tank = Math.min(1, sim.tank + WATER.fillRate * dt)
    // An empty cab holds (BOILER.hold): nobody connected is in the engine car.
    let cab = false
    for (let i = 0; i < seatsMax; i++) if (connected[i] && carOf[i] === 0) cab = true
    sim.hold = !cab
    if (unmanned && run.state === 'running') {
      // Nobody is connected: shut the throttle and brake gently to a stop; the levers are the player's again when they are back.
      sim.throttleTarget = 0
      sim.brakeTarget = Math.max(sim.brakeTarget, BOILER.unmanned.brake)
    }
    // Steam engine and the train's motion (train/train.js tick).
    let a = engine.tick(dt, train.speed, gradeAt(train.s))
    if (tow.on) a = towAccel(dt)
    if (shock.left > 0) {
      a = -train.speed / Math.max(shock.left, dt)
      shock.left -= dt
      run.stall = 0
    }
    atk.sinceEnd += dt
    train.speed = clamp(train.speed + a * dt, -TRAIN.maxSpeed, TRAIN.maxSpeed)
    if (Math.abs(train.speed) < 1e-4) train.speed = 0
    train.accel += (a - train.accel) * Math.min(1, dt * 2)
    train.s += train.speed * dt
    if (!st.stopped) atk.rolled += Math.abs(train.speed) * dt
    // Green time goes to whoever has had a hand on the engine lately.
    if (engineSeat >= 0 && sim.zone === 'green' && !sim.burst && t - lastTouch[engineSeat] <= CREW.controlWindow) {
      greenAcc[engineSeat] += dt
      if (greenAcc[engineSeat] >= CREW.tally.greenEvery) {
        greenAcc[engineSeat] -= CREW.tally.greenEvery
        economy.credit(payee(engineSeat), CREW.tally.green)
      }
    }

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
      atk.rolled = 0
      // Outlaws still on the platform as the train pulls out rob the cash box.
      if (man.tiers) {
        const escaped = man.tiers.length - man.arrested
        for (let i = 0; i < escaped && man.robbed < CREW.robbedMax; i++, man.robbed++) emit('robbed', { amount: economy.robbed() })
      }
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
      if (kind) {
        emit('stop', { kind, distance: +distance.toFixed(2), seat: engineSeat })
        if (kind === 'smooth' && engineSeat >= 0 && t - lastTouch[engineSeat] <= CREW.controlWindow) economy.credit(payee(engineSeat), CREW.tally.smooth)
      }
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
    attackTick(dt, cabS)
    hazardTick(dt, cabS)
    limits.update(dt, { trainS: train.s, speed: train.speed, running: true })
    boss.update(dt)
    const speed = Math.abs(train.speed)
    if (!run.departed && speed > RUN.departMin) run.departed = true
    if (tow.on || shock.left > 0) return
    // Out of coal and steam and rolling about on a grade counts as stalled too (Phase 15: events must never strand a run)
    const dry = sim.coal <= 0 && sim.pressure < 0.06 && speed < 4
    const stalled = run.departed && !st.stopped && !unmanned && (speed < RUN.stallSpeed || dry)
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
        if (sim.doorOpen !== (m.on === true)) emit('door', { seat, on: m.on === true })
        sim.doorOpen = m.on === true
        return touch(), true
      case 'valve':
        if (sim.valveOpen !== (m.on === true)) emit('valve', { seat, on: m.on === true })
        sim.valveOpen = m.on === true
        return touch(), true
      case 'water': {
        // The spout is in the hatch (the client aimed it): the room fills the tender while the train stands.
        if (Math.abs(train.speed) > 2) return false
        waterUntil = t + 0.4
        return touch(), true
      }
      case 'whistle':
        sim.whistle = m.on === true
        if (m.on === true) {
          emit('whistle', { seat })
          hz.whistle(hzc, seat)
        }
        return true
      case 'shovel': {
        if (t - lastShovel[seat] < SHOVEL_GAP) return false
        lastShovel[seat] = t
        const r = engine.shovel(m.clean === true)
        touch()
        if (r === 'clean') economy.credit(payee(seat), CREW.tally.cleanShovel)
        emit('shovel', { seat, r })
        return r !== 'empty'
      }
      case 'hammer': {
        const i = Math.floor(num(m.seam, 0, 31) ?? -1)
        if (i < 0 || !sim.patch) return false
        if (!tryClaim('patch', seat, CREW.claims.patch)) return false // someone is already on this leak
        const left = engine.hammer(i)
        touch()
        if (left >= 0) emit('hammer', { seat, left })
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
      case 'claim':
      case 'release': {
        const kind = m.kind
        if (!(kind in CREW.claims)) return false
        const id = Math.floor(num(m.id, 0, 99) ?? 0)
        const key = kind === 'patch' ? 'patch' : `${kind}:${id}`
        if (m.c === 'release') {
          if (claims.get(key)?.seat === seat) claims.delete(key)
          return true
        }
        return tryClaim(key, seat, CREW.claims[kind])
      }
      // A crew mate roped back onto the train: only for a seat that has lain off the train a moment, once per fall, by a seat that is aboard.
      case 'rescue': {
        const target = Math.floor(num(m.seat, 0, seatsMax - 1) ?? -1)
        if (target < 0 || target === seat || !seated.has(target) || fallenAt[target] < 0) return false
        if (t - fallenAt[target] < CREW.rescue.after || onGround[seat] || t - lastRope[seat] < CREW.rescue.gap) return false
        // Roping him again (he slipped off the rope) hauls him again, but the points are paid once per fall.
        const first = !rescued[target]
        rescued[target] = 1
        lastRope[seat] = t
        if (first) economy.credit(payee(seat), CREW.tally.rescue)
        emit('rescue', { by: seat, target, paid: first })
        return true
      }
      // Team recall: any seat pays CREW.recall.cost from the cash box and EVERY seat that has been off the train a while
      // (left behind, or the train is gone) is put back aboard. The clients move the players on the event.
      case 'recall': {
        if (!seated.has(seat) || t - lastRecall < CREW.recall.gap) return false
        let mask = 0
        for (const i of seated) if (onGround[i] && fallenAt[i] >= 0 && t - fallenAt[i] >= CREW.recall.after) mask |= 1 << i
        if (!mask || economy.cash < CREW.recall.cost) return false
        lastRecall = t
        const paid = economy.fine('tow', CREW.recall.cost)
        for (let i = 0; i < seatsMax; i++) {
          if (mask & (1 << i)) {
            fallenAt[i] = -1
            fellEnd[i] = t
            rescued[i] = 1
          }
        }
        emit('recall', { by: seat, mask, paid })
        return true
      }
      case 'fire': {
        const gun = WEAPONS[m.gun] ? m.gun : ''
        if (!gun || t - lastFire[seat] < WEAPONS[gun].interval * 0.7) return false
        lastFire[seat] = t
        emit('fire', { seat, gun })
        return true
      }
      // The stop's outlaws, reported once by whoever's game placed the station (their count and bounty tiers
      // are bounded: a hostile report can never make a stop worth more than the most a real crowd holds).
      case 'manifest': {
        if (man.tiers || !Array.isArray(m.tiers) || m.tiers.length > CREW.outlawsMax) return false
        const top = route.bountyTiers.length - 1
        // A tier of 10+ marks an accomplice (Phase 16b): lowest bounty, at most one a stop, only on Routes 3-6.
        let helpers = 0
        const regular = []
        const tiers = m.tiers.map((x) => {
          const v = typeof x === 'number' && Number.isFinite(x) ? Math.floor(x) : 0
          if (v >= 10 && helpers < 1 && route.id >= 3) {
            helpers++
            return 0
          }
          const tier = Math.floor(clamp(v % 10, 0, top))
          regular.push(tier)
          return tier
        })
        man.tiers = tiers
        man.helpers = helpers
        man.regular = regular
        // Outlaw Ledger kinds (Phase 17a): what each reported outlaw is, as bits of shared/daily.js KINDS (0-11 a disguise, 14 the day's
        // poster, at most one a stop). An arrest names one of these; each can be arrested once, so a client can never name a kind the
        // stop did not report, nor the same one twice. The server checks the rest (the run's arrest count, the day) at the payout.
        let poster = 0
        man.bits = []
        if (Array.isArray(m.kinds)) {
          for (let i = 0; i < m.kinds.length && i < tiers.length; i++) {
            const b = typeof m.kinds[i] === 'number' ? Math.floor(m.kinds[i]) : -1
            if (b === 14 && !poster) {
              poster++
              man.bits.push(14)
            } else if (b >= 0 && b <= 11) man.bits.push(b)
          }
        }
        return true
      }
      // Board / refuse / arrest a passenger (id = the crowd's seeded index): the FIRST seat to decide wins and nobody can reverse it.
      // Everyone (the decider too) plays the outcome from the `decision` event, so all screens agree.
      case 'decide': {
        if (!st.stopped || !man.tiers || run.state !== 'running') return false // a stop whose crowd was reported
        const id = typeof m.id === 'number' && m.id >= 0 && m.id < 64 ? Math.floor(m.id) : -1
        if (id < 0 || (m.how !== 'board' && m.how !== 'refuse' && m.how !== 'arrest')) return false
        if (man.decided.has(id)) return false
        man.decided.add(id)
        emit('decision', { seat, id, how: m.how })
        return true
      }
      case 'arrest': {
        if (!st.stopped || !man.tiers || run.state !== 'running') return false
        if (m.ok === true) {
          if (man.arrested >= man.tiers.length) return false
          // An accomplice (the client says who; the room counts: at most the stop's reported one) pays the lowest bounty.
          let tier
          if (m.helper === true) {
            if (man.helperArrested >= man.helpers) return false
            man.helperArrested++
            man.arrested++
            tier = 0
          } else {
            if (man.arrested - man.helperArrested >= man.regular.length) return false
            tier = man.regular[man.arrested - man.helperArrested]
            man.arrested++
          }
          // Ledger bit: an accomplice is always 12; otherwise the kind the client names, if the stop reported it and it is still unarrested.
          let bit = -1
          if (m.helper === true) bit = 12
          else if (man.bits) {
            const k = typeof m.kind === 'number' ? Math.floor(m.kind) : -1
            const at = k >= 0 ? man.bits.indexOf(k) : -1
            if (at >= 0) {
              man.bits.splice(at, 1)
              bit = k
              if (k === 14) tier = route.bountyTiers.length - 1 // the day's poster pays the top tier
            }
          }
          const amount = economy.bounty(tier, payee(seat), bit)
          emit('bounty', { seat, amount })
          return true
        }
        if (man.wrong >= CREW.wrongMax) return false
        man.wrong++
        emit('penalty', { seat, amount: economy.wrongArrest() })
        return true
      }
      // Phase 15: an uncoupler / dynamiter foiled (once per incident, by a seat aboard): { id, how }.
      case 'counter': {
        const id = Math.floor(num(m.id, 0, 255) ?? -1)
        if (id < 0 || typeof m.how !== 'string' || m.how.length > 12) return false
        if (!hz.counter(seat, { id, how: m.how }, hzc)) return false
        return true
      }
      // A bandit dropped: counted against the attack the room started (never more than it had riders).
      case 'down': {
        const a = atk.active
        if (!a || a.downs >= a.riders) return false
        a.downs++
        economy.banditDown(payee(seat))
        emit('down', { seat })
        if (a.boss) boss.escortDown() // the boss's own fall is the boss rules' business, never a `down`
        else if (a.downs >= a.riders) endAttack(true)
        return true
      }
      // Phase 16c: a hit on the gang boss ({ part: 'rider' | 'horse', w: 1 | 2 }) and the last point ({ how: 'rope' | 'shove' }, humans only).
      case 'bossHit': {
        if (!atk.active?.boss || onGround[seat]) return false
        return boss.hit(seat, m.part === 'rider' ? 'rider' : 'horse', m.w === 2 ? 2 : 1)
      }
      case 'bossFinish': {
        if (!atk.active?.boss || onGround[seat] || typeof m.how !== 'string') return false
        return boss.finish(seat, m.how)
      }
      default:
        return false
    }
  }

  // The state the clients draw (small numbers only; the room quantises them).
  // --- Who is aboard (the room tells; no AI crew) ---
  function recount() {
    let n = 0
    let on = 0
    for (let i = 0; i < seatsMax; i++) {
      n += present[i]
      on += connected[i]
    }
    crewSize = Math.max(1, Math.min(3, n))
    economy.setCrew(crewSize)
    unmanned = n > 0 && on === 0
  }
  // A seat's player: 'on' (connected), 'held' (dropped, the seat kept for CREW.hold) or 'off' (left, or the hold ran out: they forfeit).
  function setSeat(i, state) {
    if (!(i >= 0 && i < seatsMax)) return
    if (state !== 'off') {
      if (!seated.has(i)) joinLeg[i] = run.legsDone
      seated.add(i)
    }
    present[i] = state === 'off' ? 0 : 1
    connected[i] = state === 'on' ? 1 : 0
    if (state !== 'on') carOf[i] = -1
    if (state === 'off' && engineSeat === i) engineSeat = -1
    recount()
  }

  function snapshot() {
    return {
      t: +t.toFixed(3),
      s: +train.s.toFixed(3),
      v: +train.speed.toFixed(3),
      a: +train.accel.toFixed(3),
      e: {
        p: +sim.pressure.toFixed(4), f: +sim.fire.toFixed(3), h: +sim.heat.toFixed(3), w: +sim.water.toFixed(3), k: +sim.tank.toFixed(3),
        c: +sim.coal.toFixed(1), tt: sim.throttleTarget, th: +sim.throttle.toFixed(3), bt: sim.brakeTarget, br: +sim.brake.toFixed(3), bf: +sim.brakeForce.toFixed(3), wh: sim.whistle ? 1 : 0,
        d: sim.doorOpen ? 1 : 0, vl: sim.valveOpen ? 1 : 0, wn: +sim.warning.toFixed(2), bu: sim.burst ? 1 : 0,
        pt: sim.patch ? { time: +sim.patch.time.toFixed(1), seams: sim.patch.seams.slice() } : null,
      },
      st: { s0: +st.s0.toFixed(2), i: st.index, n: st.name, stopped: st.stopped ? 1 : 0 },
      hz: { w: hz.weather, id: hz.id, k: hz.kind ? HZ_KINDS.indexOf(hz.kind) + 1 : 0 },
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
    seat: (i) => setSeat(i, 'on'),
    setSeat,
    get crewSize() {
      return crewSize
    },
    get unmanned() {
      return unmanned
    },
    get lastDenied() {
      return lastDenied
    },
    attack: atk,
    hz,
    hzc,
    shock,
    manifest: man,
    // The room reports each validated pose: is this seat off the train? (A faller lies on the ground while the train pulls away.)
    noteGround(seat, ground, car = -1) {
      if (!(seat >= 0 && seat < seatsMax)) return
      onGround[seat] = ground ? 1 : 0
      carOf[seat] = ground ? -1 : car
      if (ground && Math.abs(train.speed) > 3 && fallenAt[seat] < 0 && t - fellEnd[seat] >= CREW.rescue.again) {
        fallenAt[seat] = t
        rescued[seat] = 0
        emit('fell', { seat })
      } else if (!ground && fallenAt[seat] >= 0) {
        fallenAt[seat] = -1
        fellEnd[seat] = t
      }
    },
    isFallen: (seat) => fallenAt[seat] >= 0,
    // Dev/test only: an attack now.
    devAttack: (riders = 3) => startAttack(riders),
    devBoss: () => startAttack(BOSS.escorts[route.id] ?? 4, true),
    devHazard: (kind) => hz.devStart(kind, hzc),
    features: feat,
    boss,
    // The train's last car index (the engine is car 0): poses are bounded to it.
    maxCar: 3, // engine, tender, two coaches
    get time() {
      return t
    },
    get engineSeat() {
      return engineSeat
    },
    lastTouch,
    // Dev/test only (the room gates it): end the run now with n aboard after `seconds`.
    devFinish(aboard = 10, seconds = 0) {
      if (run.state !== 'running') return
      if (seconds) run.time = seconds
      run.aboard = aboard
      run.legsDone = R.legs
      run.state = 'arrived'
      run.arriveT = RUN.arriveDelay
      emit('arrived')
    },
    drainEvents() {
      return events.splice(0, events.length)
    },
    heightAt,
  }
}
