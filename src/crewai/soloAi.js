import { Vector3 } from 'three'
import { AI, CREW, WEAPONS } from '../config.js'
import { createCrewAi } from '../shared/crewAi.js'
import { createAiBody } from '../shared/aiBody.js'
import { createRemoteSounds } from '../net/remoteSounds.js'
import { createAiWorld } from './aiWorld.js'

// The AI crew of a SOLO run (Phase 14): two crew members (seats 1 and 2) beside the player (seat 0), played by the very same brain the
// crew room uses (shared/crewAi.js). Solo is client-simulated and works offline, so this file is the local stand-in for the room's
// `command(seat, msg)`: the AI has no other way to touch the train. Every rule a human meets is applied here too: the 0.3 s between
// shovelfuls, the weapon's rate, claims on the patch, arrests counted against the stop's outlaws, wrong arrests capped, a drop only
// while bandits are in the saddle, a rope only on a fallen player. The room's equivalents are in shared/crewSim.js (a parity test runs the
// same brain over both).
//
// The player is "a human seat": what they do (levers, the shovel, the hammer, inspection, the gun) is noticed (never asked) and holds that
// job for AI.lease seconds; the job chip declares one for good. The AI covers the jobs nobody holds and hands them back at once.

const SEATS = [1, 2]
const SHOVEL_GAP = 0.3

export function createSoloAi({ train, run, stations, passengers, inspection, riders, recover, wanted, hud, sfx, gun }) {
  const engine = train.engineSim
  const sim = engine.sim
  const econ = run.economy
  const world = createAiWorld({ passengers, inspection, riders, stations, wanted, hud })
  const bodies = [createAiBody(1), createAiBody(2)]
  const tmp = new Vector3()
  const tmpDrop = new Vector3()
  let remotes = null
  let voices = null
  let bossApi = null // Phase 16c: { hit(seat, part, w) } from events/boss.js
  let hzApi = null // Phase 15: { counter(seat, m), fill(v) } from events/events.js (the shared hazard rules)
  let enabled = false
  let clock = 0
  let level = AI.level

  // --- what the player did lately (noticed from the game, never queried from the player's input) ---
  const declared = [1, 0, 0] // the player starts as the engineer; the chip changes it
  let hEng = -1e9
  let hSta = -1e9
  let hDef = -1e9
  let aiThr = sim.throttleTarget
  let aiBrk = sim.brakeTarget
  let aiDoor = sim.doorOpen
  let aiValve = sim.valveOpen
  let patchSum = -1
  let inAiShovel = false
  let engineSeat = -1
  const lastTouch = [-1e9, -1e9, -1e9]
  const lastShovel = [-1e9, -1e9, -1e9]
  const lastFire = [-1e9, -1e9, -1e9]
  const lastRope = [-1e9, -1e9, -1e9]
  let greenAcc = 0
  let ropedThisFall = false
  let patchClaim = 0 // clock until which the AI that is patching holds the leak
  let patchSeat = -1

  // --- the stop and the attack, as the room's `man` and `atk` ---
  let stopIdx = 0
  let arrestedHere = 0
  let pendingArrests = 0
  let wrongHere = 0
  let outlawsHere = -1
  let attackOn = false
  let attackId = 0
  let downs = 0
  let runSerial = -1
  let wasRunning = false
  let iceFlag = 0 // snow: the roofs are icy (Phase 16c)
  const iceNow = () => iceFlag
  let boardT = 0

  stations.onPlace(() => {
    stopIdx++
    arrestedHere = 0
    pendingArrests = 0
    wrongHere = 0
  })
  run.onBounty(() => {
    arrestedHere++
  })
  riders.onDown(() => {
    downs++
  })
  gun.aim.onFire(() => {
    hDef = clock
  })
  engine.on('shovel', (r) => {
    if (inAiShovel) return
    hEng = clock
    engineSeat = 0
    lastTouch[0] = clock
    if (r === 'clean' && enabled) econ.credit(0, CREW.tally.cleanShovel)
  })
  stations.onStop((res) => {
    if (!enabled || res.kind !== 'smooth' || engineSeat < 0) return
    if (clock - lastTouch[engineSeat] <= CREW.controlWindow) econ.credit(engineSeat, CREW.tally.smooth)
  })

  const events = [] // reused: at most a handful per frame, drained at once (no per-frame allocation when quiet)
  const emit = (k, d) => {
    const ev = d ? { k, ...d } : { k }
    voices?.handle(ev, tmp)
  }

  const name = (seat) => AI.personas[seat]?.name ?? 'Crew'
  const isMine = (seat) => seat === 1 || seat === 2

  // ------------------------------------------------------------------------------------------------------------
  // The local gate: `command(seat, msg)` and `fillView(v)`, the shapes shared/crewAi.js is written against.
  // ------------------------------------------------------------------------------------------------------------
  const gate = {
    command(seat, m) {
      if (!enabled || !isMine(seat) || !m || run.phase === 'payout') return false
      const touch = () => {
        lastTouch[seat] = clock
        engineSeat = seat
      }
      switch (m.c) {
        case 'throttle':
          if (!(m.v >= -1 && m.v <= 1) || sim.burst) return false
          sim.throttleTarget = aiThr = m.v
          return touch(), true
        case 'brake':
          if (!(m.v >= 0 && m.v <= 1)) return false
          sim.brakeTarget = aiBrk = m.v
          return touch(), true
        case 'door':
          if (sim.doorOpen !== (m.on === true)) emit('door', { seat, on: m.on === true })
          sim.doorOpen = aiDoor = m.on === true
          return touch(), true
        case 'valve':
          if (sim.valveOpen !== (m.on === true)) emit('valve', { seat, on: m.on === true })
          sim.valveOpen = aiValve = m.on === true
          return touch(), true
        case 'whistle':
          sim.whistle = m.on === true
          return true
        case 'shovel': {
          if (clock - lastShovel[seat] < SHOVEL_GAP) return false
          lastShovel[seat] = clock
          inAiShovel = true
          const r = engine.shovel(m.clean === true)
          inAiShovel = false
          touch()
          if (r === 'clean') econ.credit(seat, CREW.tally.cleanShovel)
          emit('shovel', { seat, r })
          return r !== 'empty'
        }
        case 'hammer': {
          const i = Math.floor(m.seam)
          if (!(i >= 0) || !sim.patch) return false
          if (clock < patchClaim && patchSeat !== seat) return false // the player is on the leak: a soft claim, never a lock
          patchSeat = seat
          patchClaim = clock + CREW.claims.patch
          const left = engine.hammer(i)
          touch()
          if (left >= 0) emit('hammer', { seat, left })
          patchSum = patchHits()
          return left >= 0
        }
        case 'buyCoal':
          return run.aiBuyCoal()
        case 'loan':
          return run.aiLoan()
        case 'rescue': {
          if (m.seat !== 0 || (recover.mode !== 'ground' && recover.mode !== 'rise')) return false
          if (clock - lastRope[seat] < CREW.rescue.gap) return false
          lastRope[seat] = clock
          if (!recover.haul()) return false
          if (!ropedThisFall) {
            ropedThisFall = true
            econ.credit(seat, CREW.tally.rescue)
          }
          hud.banner(`${name(seat)} roped you!`, 'Hold on: mash to climb aboard', 'good', 2.4)
          return true
        }
        case 'fire': {
          const w = WEAPONS[m.gun]
          if (!w || clock - lastFire[seat] < w.interval * 0.7) return false
          lastFire[seat] = clock
          emit('fire', { seat, gun: m.gun })
          return true
        }
        case 'arrest': {
          if (!stations.stopped || run.phase !== 'running' || inspection.engaged) return false
          if (m.ok === true) {
            if (arrestedHere + pendingArrests >= outlawsHere) return false
            pendingArrests++
            const started = world.arrest(true, {
              onCuffed: (p) => {
                pendingArrests--
                run.bounty(p.look, null, seat)
                hud.banner('Outlaw caught!', `${name(seat)} made the arrest`, 'good', 2.4)
              },
            })
            if (!started) pendingArrests--
            return started
          }
          if (wrongHere >= CREW.wrongMax) return false
          wrongHere++
          return world.arrest(false, {
            onCuffed: () => {
              const fine = run.wrongArrest(null, seat)
              hud.banner('Wrong arrest!', fine ? `${name(seat)} arrested an honest traveller. Fined $${fine}` : `${name(seat)} arrested an honest traveller`, 'bad', 2.6)
            },
          })
        }
        // Phase 15: foiling an uncoupler / dynamiter goes through the very rules the crew room runs.
        case 'counter':
          return hzApi ? hzApi.counter(seat, m) : false
        case 'bossHit':
          return bossApi ? bossApi.hit(seat, m.part, m.w) : false
        case 'down': {
          if (!attackOn) return false
          const r = world.dropRider()
          if (!r) return false
          tmpDrop.set(r.x, r.y + 1, r.z)
          run.banditDown(tmpDrop, seat)
          return true
        }
        default:
          return false
      }
    },
    fillView(v) {
      v.t = clock
      v.speed = train.speed
      v.pressure = sim.pressure
      v.fire = sim.fire
      v.water = sim.water
      v.tank = sim.tank
      v.coal = sim.coal
      v.maxCoal = run.maxCoal
      v.door = sim.doorOpen
      v.valve = sim.valveOpen
      v.burst = sim.burst
      v.patch = sim.patch ? sim.patch.seams : null
      v.offset = stations.offset
      v.stopped = stations.stopped
      v.stopIndex = stopIdx
      v.legsDone = run.legsDone
      v.legs = run.legs
      v.running = run.phase === 'running'
      v.tow = train.towing
      v.atStop = run.atStop
      const cur = stations.current
      outlawsHere = cur?.outlaws ? cur.outlaws.length : -1
      v.outlaws = outlawsHere
      v.waiting = stations.stopped ? world.waiting() : 0
      v.arrested = arrestedHere + pendingArrests
      v.wrong = wrongHere
      // The attack: bandits in the saddle (jumpers on the roof are the player's to shove).
      const riding = riders.riding
      const on = riding > 0
      if (on && !attackOn) {
        attackId++
        downs = 0
      }
      attackOn = on
      v.attackOn = on
      v.attackId = attackId
      v.attackDowns = downs
      v.attackRiders = downs + riding
      // A player lying beside the line (not yet roped).
      const lying = recover.mode === 'ground' || recover.mode === 'rise'
      if (!lying) ropedThisFall = false
      v.fallen = lying ? 1 : 0
      // The player's hands on the controls: a lever or valve that is not where the AI left it, a shovelful, a hammer hit.
      if (sim.throttleTarget !== aiThr || sim.brakeTarget !== aiBrk || sim.doorOpen !== aiDoor || sim.valveOpen !== aiValve) {
        aiThr = sim.throttleTarget
        aiBrk = sim.brakeTarget
        aiDoor = sim.doorOpen
        aiValve = sim.valveOpen
        hEng = clock
        engineSeat = 0
        lastTouch[0] = clock
      }
      const hits = patchHits()
      if (hits !== patchSum) {
        if (patchSum >= 0 && hits < patchSum) {
          hEng = clock
          patchClaim = clock + CREW.claims.patch // a leak the player is hammering is theirs for a moment
          patchSeat = 0
        }
        patchSum = hits
      }
      if (inspection.engaged) hSta = clock
      if (hzApi) {
        hzApi.fill(v)
        iceFlag = v.wx === 3 ? 1 : 0
      }
      v.humans = 1
      const grace = clock < AI.idleBack
      v.held[1] = grace || declared[0] === 1 || clock - hEng < AI.lease
      v.held[2] = grace || declared[0] === 2 || clock - hSta < AI.lease
      v.held[3] = grace || declared[0] === 3 || clock - hDef < AI.lease
    },
  }
  function patchHits() {
    const p = sim.patch
    if (!p) return -1
    let n = 0
    for (let i = 0; i < p.seams.length; i++) n += p.seams[i]
    return n
  }

  const brain = createCrewAi({ gate, level, seats: 3 })

  function start() {
    clock = 0
    brain.reset()
    for (const s of SEATS) {
      brain.enable(s, true)
      bodies[s - 1].show()
    }
    run.setAiSeats(SEATS)
    stopIdx = stopIdx || 0
    hEng = hSta = hDef = -1e9
    aiThr = sim.throttleTarget
    aiBrk = sim.brakeTarget
    aiDoor = sim.doorOpen
    aiValve = sim.valveOpen
    patchSum = -1
  }
  function stop() {
    for (const s of SEATS) {
      brain.enable(s, false)
      bodies[s - 1].hide()
    }
    run.setAiSeats([])
  }

  // The local stand-in for the room, as remotes.js wants it (the same pooled avatars, drawn with no delay).
  const source = {
    roster(seat) {
      return enabled && isMine(seat) && bodies[seat - 1].on ? { seat, name: name(seat), on: 1, ai: 1, job: brain.brain(seat).job } : null
    },
    profile: (seat) => (isMine(seat) ? { avatar: '', gun: 'revolver', coat: '', ai: 1, tint: AI.personas[seat].tint } : null),
    pose(seat, out) {
      if (!enabled || !isMine(seat)) return false
      const b = bodies[seat - 1]
      if (!b.on) return false
      b.pose(out, brain.brain(seat).act)
      out.on = true
      return true
    },
  }

  return {
    source,
    world,
    // The remote avatars exist after this is built (main.js): sounds are positioned at them.
    attachHazards(api) {
      hzApi = api
    },
    attachBoss(api) {
      bossApi = api
    },
    attach(r) {
      remotes = r
      voices = createRemoteSounds({ sfx, remotes: r, selfSeat: () => 0, aiSeat: isMine })
    },
    // On while this is a normal solo run (not Old Gus's lesson, not a crew run).
    setEnabled(on) {
      if (on === enabled) return
      enabled = on
      if (on) start()
      else stop()
    },
    get enabled() {
      return enabled
    },
    update(dt) {
      if (!enabled) return
      clock += dt
      voices?.tick(dt)
      // A new run (RUN AGAIN, a route switch): the crew starts over at the depot.
      if (run.serial !== runSerial) {
        runSerial = run.serial
        const c = clock
        brain.reset()
        for (const s of SEATS) brain.enable(s, true)
        clock = c
      }
      const running = run.phase === 'running'
      if (running) {
        // Green-band time and Smooth Stops count for whoever is on the engine controls (as in the room).
        if (engineSeat >= 0 && sim.zone === 'green' && !sim.burst && clock - lastTouch[engineSeat] <= CREW.controlWindow) {
          greenAcc += dt
          if (greenAcc >= CREW.tally.greenEvery) {
            greenAcc -= CREW.tally.greenEvery
            econ.credit(engineSeat, CREW.tally.green)
          }
        }
        brain.think(dt)
      }
      // The AI conductor waves the passengers aboard (a player does it by inspecting each one): one every second or so, honest ones first.
      boardT -= dt
      if (running && stations.stopped && boardT <= 0 && !inspection.engaged && !inspection.arrest.busy) {
        let conductor = false
        for (const s of SEATS) if (brain.brain(s).job === 2 && clock >= brain.brain(s).readyAt) conductor = true
        if (conductor) {
          world.boardNext(brain.stationDone())
          boardT = 0.9 + Math.random() * 0.9
        } else boardT = 0.5
      }
      wasRunning = running
      for (const s of SEATS) {
        const b = brain.brain(s)
        bodies[s - 1].update(dt, b.job, b.act, iceNow())
      }
    },
    // The job chip: 0 none, 1 engineer, 2 conductor, 3 marshal.
    setJob(j) {
      declared[0] = Math.max(0, Math.min(3, j | 0))
    },
    get job() {
      return declared[0]
    },
    setLevel(l) {
      level = l
      brain.setLevel(l)
    },
    brain,
    gate,
    get level() {
      return level
    },
    stats: () => brain.stats(),
    // Dev.
    bodies,
    get wasRunning() {
      return wasRunning
    },
    events,
  }
}
