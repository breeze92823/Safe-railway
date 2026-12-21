import { BOILER, ENGINE } from '../config.js'

// Steam engine physics, no drawing. The fire (coal in the firebox) sets the
// heat; heat raises boiler pressure; the throttle spends pressure to pull; an
// open firebox door lets heat out; the injector (water valve) feeds tank water
// into the boiler and cools it a little; a low boiler overheats faster. Too much
// pressure: the safety valve screams, and after BOILER.warning s in the red the
// boiler bursts and must be patched. The train's acceleration comes from
// pull(pressure) through the throttle, minus resistance, grade and the brake,
// whose force lags behind its lever. All state is plain numbers, stepped at the
// physics rate.

const Z = BOILER.zones
export const ZONES = ['cold', 'low', 'green', 'hot', 'red']
export function zoneOf(p) {
  if (p < Z.cold) return 'cold'
  if (p < Z.low) return 'low'
  if (p < Z.green) return 'green'
  if (p < Z.hot) return 'hot'
  return 'red'
}

const PULL = ENGINE.pull
function pull(p) {
  for (let i = 1; i < PULL.length; i++) {
    if (p <= PULL[i][0]) {
      const [p0, v0] = PULL[i - 1]
      const [p1, v1] = PULL[i]
      return v0 + ((p - p0) / (p1 - p0)) * (v1 - v0)
    }
  }
  return PULL[PULL.length - 1][1]
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const MAX_PENDING = 8

// opts (the server, one engine per room): { warning, brakeLag, coal } override the live BOILER / ENGINE
// numbers for THIS sim only. The browser passes nothing and keeps reading the live tunables (loadout.js).
export function createEngineSim(opts = {}) {
  const S = BOILER.start
  const sim = {
    pressure: S.pressure,
    fire: S.fire, // coal burning in the box, 0..1
    heat: S.heat, // 0..1
    water: S.water, // boiler level 0..1
    tank: S.tank, // tender water 0..1
    coal: opts.coal ?? S.coal, // shovels left in the tender
    zone: zoneOf(S.pressure),
    // Controls: *Target is where the lever is pushed, the plain value is the lever itself (eased).
    throttleTarget: 0, // -1 (reverse notch) .. 1
    throttle: 0,
    brakeTarget: 1, // 0..1: starts with the brake on
    brake: 1,
    brakeScale: 1, // Phase 15: rain makes the brake bite less (HAZARDS.rain.brake)
    hold: false, // nobody in the cab (BOILER.hold): slower burn, the safety valve keeps it out of the red
    brakeForce: 1, // lags behind the lever
    doorOpen: false,
    doorOpenFor: 0, // s the door has been open since it opened or the last shovel landed (BOILER.doorGrace)
    valveOpen: false,
    whistle: false,
    // Red-zone warning and burst.
    warning: 0, // s spent in the red
    burst: false,
    patch: null, // { time, seams: [hits left...] } while patching
    // Extras for effects and HUD.
    steamUse: 0, // 0..1 this tick
    greenDistance: 0, // m run in the green zone
    cleanShovels: 0,
    lastShovel: { clean: false, wasted: false, time: -1 },
  }
  // Coal in flight to the fire: [timeLeft, amount] pairs.
  const pending = new Float32Array(MAX_PENDING * 2)
  let pendingCount = 0
  const events = { burst: [], patched: [], warning: [], zone: [], shovel: [] }
  let simTime = 0

  function emit(name, a, b) {
    for (const fn of events[name]) fn(a, b)
  }

  // A shovelful lands: clean = released in the sweet window. Returns 'clean' | 'ok' | 'wasted' | 'empty'.
  function shovel(clean) {
    if (sim.coal <= 0) return 'empty'
    sim.coal = Math.max(0, sim.coal - BOILER.shovel.tenderUse)
    let result
    if (!sim.doorOpen || sim.burst) result = 'wasted' // clangs off the shut door
    else {
      result = clean ? 'clean' : 'ok'
      sim.doorOpenFor = 0 // feeding: the door's grace starts again
      if (pendingCount < MAX_PENDING) {
        pending[pendingCount * 2] = BOILER.shovel.delay
        pending[pendingCount * 2 + 1] = clean ? BOILER.shovel.cleanCoal : BOILER.shovel.coal
        pendingCount++
      }
      if (clean) sim.cleanShovels++
    }
    sim.lastShovel.clean = result === 'clean'
    sim.lastShovel.wasted = result === 'wasted'
    sim.lastShovel.time = simTime
    emit('shovel', result)
    return result
  }

  function startPatch() {
    const P = BOILER.patch
    const seams = []
    for (let i = 0; i < P.seams; i++) seams.push(P.hits)
    sim.patch = { time: P.time, seams, failed: false }
  }

  function doBurst() {
    sim.burst = true
    sim.warning = 0
    sim.throttleTarget = Math.min(sim.throttleTarget, 0)
    startPatch()
    emit('burst')
  }

  function endPatch(success) {
    const P = BOILER.patch
    sim.burst = false
    sim.patch = null
    if (success) {
      sim.pressure = P.recoverPressure
      sim.fire = Math.min(sim.fire, P.recoverFire)
      sim.heat = Math.min(sim.heat, 0.4)
    } else {
      // Failed: the crew drew the fire to stop the leak. Cold start.
      sim.pressure = 0.05
      sim.fire = 0
      sim.heat = 0
      pendingCount = 0
    }
    emit('patched', success)
  }

  // Hammer on seam i. Returns hits left on that seam (-1 if not patching).
  function hammer(i) {
    const p = sim.patch
    if (!p || p.seams[i] === undefined || p.seams[i] <= 0) return -1
    p.seams[i]--
    if (p.seams.every((h) => h <= 0)) endPatch(true)
    return p ? p.seams[i] : 0
  }

  // dt: physics step. speed: m/s (+ forward). grade: dh/ds. Returns the train's acceleration (m/s^2).
  function tick(dt, speed, grade) {
    simTime += dt
    const B = BOILER
    const E = ENGINE

    // Levers ease toward where they are pushed (they have weight).
    const ease = 1 - Math.exp(-E.leverEase * dt)
    sim.throttle += (sim.throttleTarget - sim.throttle) * ease
    sim.brake += (sim.brakeTarget - sim.brake) * ease
    sim.brakeForce += (sim.brake - sim.brakeForce) * (1 - Math.exp(-dt / (opts.brakeLag ?? E.brakeLag)))
    // Snap when settled (no denormal tails).
    if (Math.abs(sim.throttleTarget - sim.throttle) < 1e-4) sim.throttle = sim.throttleTarget
    if (Math.abs(sim.brakeTarget - sim.brake) < 1e-4) sim.brake = sim.brakeTarget
    if (Math.abs(sim.brake - sim.brakeForce) < 1e-4) sim.brakeForce = sim.brake

    // Coal reaching the fire.
    for (let i = 0; i < pendingCount; i++) {
      pending[i * 2] -= dt
      if (pending[i * 2] <= 0) {
        sim.fire = Math.min(1, sim.fire + pending[i * 2 + 1])
        pending[i * 2] = pending[(pendingCount - 1) * 2]
        pending[i * 2 + 1] = pending[(pendingCount - 1) * 2 + 1]
        pendingCount--
        i--
      }
    }

    // Fire and heat.
    const hot = sim.pressure >= Z.green
    sim.fire = Math.max(0, sim.fire - B.burn * (0.25 + sim.heat) * (hot ? B.hotBurn : 1) * (sim.hold ? B.hold.burn : 1) * dt)
    let heatTarget = Math.min(1, sim.fire * B.fireToHeat)
    // The open door bites only above the green or once it has been left open a while with no coal going in.
    sim.doorOpenFor = sim.doorOpen ? sim.doorOpenFor + dt : 0
    const doorBites = sim.doorOpen && (sim.pressure >= Z.green || sim.doorOpenFor > B.doorGrace)
    if (doorBites) heatTarget *= B.doorCool
    sim.heat += (heatTarget - sim.heat) * (1 - Math.exp(-dt / B.heatEase))

    // Pressure.
    const live = !sim.burst
    const forward = Math.max(0, sim.throttle)
    const working = Math.abs(sim.throttle)
    const use = live ? working * (0.5 + 0.5 * Math.min(1, Math.abs(speed) / 12)) : 0
    sim.steamUse = use
    let dp = B.heatGain * sim.heat * (sim.water < B.lowWater ? B.lowWaterGain : 1)
    dp -= B.idleLoss + B.steamUse * use
    if (doorBites) dp -= B.doorLoss * (0.3 + sim.heat)
    if (sim.pressure >= Z.hot) dp -= B.safetyVent
    if (sim.hold && sim.pressure > B.hold.cap) dp = Math.min(dp, -B.hold.vent) // an empty cab never bursts
    // Water: steam use drains the boiler; the injector refills it from the tank.
    sim.water = Math.max(0, sim.water - B.waterUse * use * dt)
    if (sim.valveOpen && sim.tank > 0 && sim.water < 1) {
      const add = Math.min(B.injectorRate * dt, 1 - sim.water, sim.tank / B.tankPerBoiler)
      sim.water += add
      sim.tank = Math.max(0, sim.tank - add * B.tankPerBoiler)
      dp -= B.injectorCool
    }
    if (sim.burst) sim.pressure = Math.max(0, sim.pressure - 0.25 * dt)
    else sim.pressure = clamp(sim.pressure + dp * dt, 0, 1)

    // Zones, warning, burst.
    const zone = sim.burst ? 'red' : zoneOf(sim.pressure)
    if (zone !== sim.zone) {
      const was = sim.zone
      sim.zone = zone
      emit('zone', zone, was)
    }
    if (!sim.burst) {
      if (zone === 'red') {
        if (sim.warning === 0) emit('warning')
        sim.warning += dt
        if (sim.warning >= (opts.warning ?? B.warning) || sim.pressure >= 1) doBurst()
      } else sim.warning = Math.max(0, sim.warning - dt * 2)
    } else if (sim.patch) {
      sim.patch.time -= dt
      if (sim.patch.time <= 0) endPatch(false)
    }
    if (zone === 'green' && !sim.burst) sim.greenDistance += Math.abs(speed) * dt

    // Acceleration of the train.
    const v = speed
    const av = Math.abs(v)
    let a = 0
    if (live) {
      const k = pull(sim.pressure) * Math.min(E.maxAccel, E.power / Math.max(av, 1))
      if (sim.throttle > 0) a += forward * k
      // Reverse notch (throttle -0.35..0): backs up gently, capped at reverseSpeed.
      else if (sim.throttle < -0.02 && v > -E.reverseSpeed) a -= Math.min(1, -sim.throttle / 0.35) * k * E.reversePull * Math.min(1, E.reverseSpeed + v)
    }
    a -= E.gravity * grade
    // Resistance and brake oppose motion; at a standstill they hold the train up to their strength.
    const resist = E.rolling + E.drag * v * v + E.brake * sim.brakeForce * sim.brakeScale
    if (av > E.stopSpeed) a -= Math.sign(v) * resist
    else if (Math.abs(a) <= resist) a = -v / dt // held still
    else a -= Math.sign(a) * resist
    return a
  }

  return {
    sim,
    tick,
    shovel,
    hammer,
    on(name, fn) {
      events[name].push(fn)
    },
    // Dev helpers.
    refill() {
      sim.coal = opts.coal ?? BOILER.start.coal
      sim.tank = 1
      sim.water = Math.max(sim.water, 0.85)
    },
    setPressure(p) {
      sim.pressure = p
      sim.fire = Math.max(sim.fire, 0.45)
      sim.heat = Math.max(sim.heat, 0.7)
      sim.warning = 0
    },
    pull,
  }
}
