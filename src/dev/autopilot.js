import { INSPECTION, TRAIN } from '../config.js'

// Dev only: plays a Route 1 run unattended so the economy can be measured end to end
// (__game.autoRun()). It drives the engine (throttle, brake to the stop mark, keeps the fire fed),
// stands the player at the inspection spot and judges each passenger as a good player would
// (it knows the truth), drops a bandit every few seconds of an attack (a good shot), buys coal
// when low, boards the player before departure, and stops at the payout screen. Not shipped.

export function createAutopilot(g) {
  const { train, stations, inspection, passengers, riders, director, run, riding, stationView } = g
  const sim = train.engineSim.sim
  const I = INSPECTION
  const st = { phase: 'drive', t: 0, armed: false, dropT: 0, boardT: 0, log: [], waitT: 0, aboardOnce: false, leaving: false, legs: 0, shovelT: 0 }
  const log = (m) => st.log.push(`${run.state.time.toFixed(0)}s ${m}`)

  function drive(dt) {
    const off = stations.offset // negative before the stop mark
    const dist = -off
    const v = train.speed
    const cruise = 15
    // Target speed: brake to stop on the mark at ~0.55 m/s^2.
    const target = st.leaving || dist < -3 ? cruise : dist > 0 ? Math.min(cruise, Math.sqrt(2 * 0.55 * Math.max(0, dist - 0.6))) : 0
    if (v < target - 0.5) {
      sim.throttleTarget = 0.8
      sim.brakeTarget = 0
    } else if (v > target + 0.3) {
      sim.throttleTarget = 0
      sim.brakeTarget = Math.min(1, (v - target) * 0.5 + (target < 3 ? 0.4 : 0.1))
    } else {
      sim.throttleTarget = 0.25
      sim.brakeTarget = 0
    }
    // Keep the fire fed (uses tender coal), the boiler watered and out of the red.
    st.shovelT -= dt
    if (st.shovelT <= 0 && sim.fire < 0.4 && sim.coal > 0 && sim.pressure < 0.75) {
      st.shovelT = 2.2
      sim.doorOpen = true
      train.engineSim.shovel(true)
      sim.doorOpen = false
    }
    sim.valveOpen = sim.water < 0.6
    if (sim.pressure > 0.86) sim.doorOpen = true
    else if (sim.doorOpen && sim.pressure < 0.8) sim.doorOpen = false
  }

  function inspect(dt) {
    sim.throttleTarget = 0
    sim.brakeTarget = 1
    const s = inspection.session
    const front = passengers.front
    if (!inspection.engaged) {
      st.who = front
      if (front && front.st === stations.current) {
        stationView(I.spot.u + 1.7, I.spot.v, 0.0, I.spot.u, I.spot.v)
      }
    } else {
      st.t += dt
      if (st.t > 0.6) {
        const p = passengers.pool.find((q) => q.alive && q.focus)
        const outlaw = !!p?.look?.outlaw
        if (outlaw) {
          inspection.dev.decide('arrest')
          inspection.dev.decide('arrest')
          log(`arrest ${p.look.outlaw.name}`)
        } else inspection.dev.decide('board')
        st.t = 0
      }
    }
    const done = !s || s.reported || s.time <= 0
    if (done && !inspection.arrest.busy) {
      st.waitT += dt
      if (st.waitT > 4) {
        sim.tank = 1 // water is free at the tower
        if (sim.coal < 16) run.buyCoal()
        // Back aboard coach 2 before the train leaves.
        const car = train.cars[2]
        const near = riding.stepNear(2, car.x, car.z)
        if (near.step) riding.boardAt(2, near.step, 0.6, 0.45)
        st.phase = 'leave'
        st.waitT = 0
        log(`tally ${JSON.stringify(s?.tally)} t=${s?.time.toFixed(0)} states ${inspection.dossiers().map((d) => (d.outlaw ? 'O:' : '') + d.state).join(',')}`)
      }
    }
  }

  return {
    get log() {
      return st.log
    },
    // Called before each fast-forward frame.
    tick(dt) {
      const R = run.state
      if (R.state !== 'running') return R.state
      if (director.state?.phase === 'attack' || riders.riding > 0) {
        st.dropT -= dt
        if (st.dropT <= 0 && riders.riding > 0) {
          riders.down()
          st.dropT = 3.5
        }
      }
      if (st.phase === 'drive') {
        drive(dt)
        if (st.leaving && stations.offset > 8) st.leaving = false
        if (!st.leaving && stations.stopped && run.state.legsDone !== st.legs) {
          st.legs = run.state.legsDone
          st.phase = 'inspect'
          st.t = 0
          st.waitT = 0
          const ds = inspection.dossiers()
          log(`waiting ${ds.length}, outlaws ${ds.filter((d) => d.outlaw).length}`)
          log(`stopped at ${stations.current.name} (off ${stations.offset.toFixed(1)} m), cash $${R.cash}, coal ${sim.coal.toFixed(1)}`)
        }
      } else if (st.phase === 'inspect') inspect(dt)
      else if (st.phase === 'leave') {
        st.waitT += dt
        if (st.waitT > 1.5) {
          st.phase = 'drive'
          st.leaving = true
          log(`depart, aboard ${passengers.aboard}, cash $${R.cash}`)
        }
      }
      return R.state
    },
    TRAIN,
  }
}
