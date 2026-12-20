import { BOILER } from '../config.js'
import { zoneOf } from '../train/engine.js'

// The engine of a crew run (Phase 13c): same shape as train/engine.js `createEngineSim()` so the cab,
// the HUD, the gauges and the engine audio keep working unchanged, but the numbers are the ROOM's.
//   - `sim` mirrors the latest snapshot (gauge values ease toward it every frame, switches jump).
//   - The control fields (throttleTarget, brakeTarget, doorOpen, valveOpen, whistle) are accessors:
//     writing one sends a command and shows the player's own value for HOLD seconds (so a lever
//     moves under your hand at once); after that the room's value wins, which is also how another
//     player's hand on the same lever shows. Last writer wins, on the server.
//   - `tick` does not simulate: it returns the acceleration that eases the local train onto the
//     server's (s, speed), critically damped, so the train never snaps or stutters.

const HOLD = 0.7 // s your own control value stands before the room's takes over
const OMEGA = 4 // 1/s: how fast the local train closes on the server's
const SNAP_AT = 40 // m: further off than this (a join, a tow, a long stall) it jumps

export function createRemoteEngine(net) {
  const S = BOILER.start
  const own = { throttleTarget: null, brakeTarget: null, doorOpen: null, valveOpen: null, whistle: null }
  const srv = { throttleTarget: 0, brakeTarget: 1, doorOpen: false, valveOpen: false, whistle: false }
  let now = 0
  const sim = {
    pressure: S.pressure,
    fire: S.fire,
    heat: S.heat,
    water: S.water,
    tank: S.tank,
    coal: S.coal,
    zone: zoneOf(S.pressure),
    throttle: 0,
    brake: 1,
    brakeForce: 1,
    warning: 0,
    burst: false,
    patch: null,
    steamUse: 0,
    greenDistance: 0,
    cleanShovels: 0,
    lastShovel: { clean: false, wasted: false, time: -1 },
  }
  const mine = (key, v) => ({ v, until: now + HOLD })
  for (const key of Object.keys(own)) {
    Object.defineProperty(sim, key, {
      enumerable: true,
      get: () => (own[key] && own[key].until > now ? own[key].v : srv[key]),
      set: (v) => {
        if (key === 'whistle' && (v === (own.whistle?.until > now ? own.whistle.v : srv.whistle))) return
        own[key] = mine(key, v)
        send(key, v)
      },
    })
  }
  const patchSeams = []
  const patch = { time: 0, seams: patchSeams, failed: false }
  const events = { burst: [], patched: [], warning: [], zone: [], shovel: [] }
  const emit = (name, a, b) => {
    for (const fn of events[name]) fn(a, b)
  }

  function send(key, v) {
    switch (key) {
      case 'throttleTarget':
        return net.ctl('throttle', { c: 'throttle', v })
      case 'brakeTarget':
        return net.ctl('brake', { c: 'brake', v })
      case 'doorOpen':
        return net.cmd({ c: 'door', on: v })
      case 'valveOpen':
        return net.cmd({ c: 'valve', on: v })
      case 'whistle':
        return net.cmd({ c: 'whistle', on: v })
    }
  }

  const ease = (a, b, k) => a + (b - a) * k
  let simTime = 0
  let lastWarn = 0
  let lastBurst = false

  function tick(dt, speed, grade, state) {
    simTime += dt
    now += dt
    const snap = net.latest
    if (!snap) return 0
    const e = snap.e
    // Gauges and levers ease toward the snapshot (10 Hz in, 60 Hz out), switches jump.
    const k = Math.min(1, dt * 14)
    sim.pressure = ease(sim.pressure, e.p, k)
    sim.fire = ease(sim.fire, e.f, k)
    sim.heat = ease(sim.heat, e.h, k)
    sim.water = ease(sim.water, e.w, k)
    sim.tank = ease(sim.tank, e.k, k)
    sim.throttle = ease(sim.throttle, e.th, k)
    sim.brake = ease(sim.brake, e.br, k)
    sim.brakeForce = ease(sim.brakeForce, e.bf, k)
    sim.coal = e.c
    sim.warning = e.wn
    srv.throttleTarget = e.tt
    srv.brakeTarget = e.bt
    srv.doorOpen = e.d
    srv.valveOpen = e.vl
    srv.whistle = e.wh
    sim.steamUse = Math.abs(sim.throttle) * (0.5 + 0.5 * Math.min(1, Math.abs(speed) / 12))
    if (e.bu !== sim.burst) {
      sim.burst = e.bu
      if (e.bu) emit('burst')
      else emit('patched', true)
    }
    if (e.pt) {
      patch.time = e.ptTime
      patchSeams.length = e.pt.length
      for (let i = 0; i < e.pt.length; i++) patchSeams[i] = e.pt[i]
      sim.patch = patch
    } else sim.patch = null
    const zone = e.bu ? 'red' : zoneOf(sim.pressure)
    if (zone !== sim.zone) {
      const was = sim.zone
      sim.zone = zone
      emit('zone', zone, was)
    }
    if (e.wn > 0 && lastWarn === 0) emit('warning')
    lastWarn = e.wn
    if (zone === 'green' && !sim.burst) sim.greenDistance += Math.abs(speed) * dt

    // The train: where the room's is now (dead reckoned from its newest snapshot), and how to get there.
    if (!state) return snap.a
    const age = Math.min(0.4, Math.max(0, net.smoothNow - snap.t))
    const sEst = snap.s + snap.v * age + 0.5 * snap.a * age * age
    const vEst = snap.v + snap.a * age
    const err = sEst - state.s
    if (Math.abs(err) > SNAP_AT) {
      state.s = sEst
      state.speed = vEst
      return snap.a
    }
    return snap.a + 2 * OMEGA * (vEst - speed) + OMEGA * OMEGA * err
  }

  // The player's own shovelful: sent to the room, which decides what it did (the coal count and the
  // fire come back in the snapshot); the local answer is only for the sound and the little animation.
  function shovel(clean) {
    if (sim.coal <= 0) return 'empty'
    net.cmd({ c: 'shovel', clean })
    const result = !sim.doorOpen || sim.burst ? 'wasted' : clean ? 'clean' : 'ok'
    sim.lastShovel.clean = result === 'clean'
    sim.lastShovel.wasted = result === 'wasted'
    sim.lastShovel.time = simTime
    emit('shovel', result)
    return result
  }
  function hammer(i) {
    const p = sim.patch
    if (!p || p.seams[i] === undefined || p.seams[i] <= 0) return -1
    net.cmd({ c: 'hammer', seam: i })
    p.seams[i]-- // shown at once; the snapshot has the truth
    return p.seams[i]
  }

  return {
    sim,
    tick,
    shovel,
    hammer,
    on: (name, fn) => events[name].push(fn),
    refill() {},
    setPressure() {},
    pull: () => 0,
    remote: true,
  }
}
