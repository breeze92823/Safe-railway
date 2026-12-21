import { Vector3 } from 'three'
import { ONBOARD, TRAIN, TUTORIAL } from '../config.js'
import { addYaw, getYaw } from '../camera.js'

// The scripted first run (Phase 12). Active only while the save says onboarding is not done; every
// override below is undone by `finish()`, and nothing here touches ECONOMY / RUN / the economy's
// books, so a normal Route 1 or Route 2 run plays exactly as before.
//
// What it overrides (all through small hooks that default to "off"):
//   stations.setSpacing   the second leg is TUTORIAL.spacing m (the first is STATION.first)
//   passengers.setScript  Dry Creek: one outlaw (plain, big scar) + 6 honest passengers who board
//                         without papers
//   director.setScript    random attacks off; one fixed attack of 3 riders after 230 m of leg 2
//   combat.damageScale    the riders' shots hit at 40%
//   lasso.setLocked       the lasso is handed over at the attack
// Old Gus (gus.js voice and captions, a pooled passenger in the cab) answers what the player DOES:
// each hint reads the engine / station / fight state, fires once (a returning player's saved lessons
// skip the explanations), glows the thing to use (the gauge, a cab button) and never blocks. SKIP
// finishes the tutorial at once (the tip is forfeited, saved as `skip`).

const T = TUTORIAL
const B = ONBOARD.bits
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const SEL = { shovel: '.hud-btn.shovel', door: '.hud-btn.door', throttle: '.cab-panel .throttle', brake: '.cab-panel .brake', lasso: '.las-tool', arrest: '.insp-bar .bad' }

export function createTutorial({ train, cab, riding, stations, passengers, inspection, director, riders, combat, lasso, run, saves, hud, gus, player }) {
  const sim = train.engineSim.sim
  const S = {
    active: false,
    started: false,
    t: 0,
    taught: 0, // lessons saved before this session
    seen: 0, // lessons completed now
    low: 0, // s the needle has been low
    lowEpisode: 0, // reminders this dip
    attention: '', // 'coal' | 'red' | 'brake' | 'throttle' | 'arrest' | 'lasso' | '': what is glowing
    shovelT: -1,
    released: false,
    throttled: false,
    rolled: false,
    redT: 0,
    doorT: 0,
    legs: 0,
    inRed: false,
    arrested: false,
    att: { on: false, t: 0, helpT: 0, lassoUsed: false, down: 0 },
    lookT: 0,
    placed: 0,
    stopAt: 0,
    approachSaid: false,
    away: 0,
    wave: 0,
    chip: 0,
    skipSure: 0,
    gusP: null,
    glowEl: null,
    glowKey: '',
    pulse: 0,
    busy: false,
  }
  const els = {}
  const q = (k) => els[k] ?? (els[k] = document.querySelector(SEL[k]))

  // --- Gauge chip: a pressure bar at the caption, so the lesson works wherever the player looks ---
  const chip = document.createElement('div')
  chip.className = 'gus-gauge hidden'
  chip.innerHTML = '<i></i>'
  const chipMark = chip.firstChild
  gus.stack.insertBefore(chip, gus.stack.firstChild) // above the caption, same column
  let chipOn = false
  let chipP = -1

  // --- The step list (Phase 17): the lessons in the order they come, shown as "STEP 2 of 7" with the one thing to do now. It only READS
  // the flags the hints already keep, so it never changes what Gus does; it is DOM only and rewrites text when the step changes. ---
  const STEPS = [
    // `tap`: the same line for touch controls (the on-screen button names instead of keys).
    { id: 'coal', title: 'Feed the fire', how: 'Open the firebox door (G), hold C and let go in the green', tap: 'Tap DOOR, then hold SHOVEL and let go in the green', done: () => !!(S.seen & B.coal) || known(B.coal) },
    { id: 'brake', title: 'Release the brake', how: 'Hold Z until the brake lever is off', tap: 'Slide BRK all the way down', done: () => S.released || known(B.throttle) },
    { id: 'go', title: 'Open the throttle', how: 'Hold E and pull away from the depot', tap: 'Push THR up and pull away from the depot', done: () => S.rolled },
    { id: 'stop', title: 'Stop at Dry Creek', how: 'Brake early with X and stop on the platform mark', tap: 'Pull THR down, brake early with BRK, stop on the mark', done: () => run.legsDone >= 1 && stations.stopped },
    { id: 'arrest', title: 'Catch the outlaw', how: 'Read the Wanted board, inspect passengers, arrest the match', done: () => S.arrested },
    { id: 'rope', title: 'Beat the bandits', how: 'Climb out, take the lasso (2) and rope a rider', tap: 'Climb out, tap LASSO and rope a rider', done: () => S.att.down > 0 || (S.arrested && !S.att.on && run.legsDone >= 1 && S.attSeen) },
    { id: 'end', title: 'Reach the end of the line', how: 'Keep her moving and stop at the last station', done: () => false },
  ]
  const stepEl = document.createElement('div')
  stepEl.className = 'gus-steps hidden'
  stepEl.innerHTML = '<b></b><span></span><i></i>'
  const stepHead = stepEl.children[0]
  const stepHow = stepEl.children[1]
  const stepBar = stepEl.children[2]
  gus.stack.insertBefore(stepEl, gus.stack.firstChild)
  let stepNow = -2
  let stepTap = null
  function refreshStep() {
    if (!S.active) {
      if (stepNow !== -2) {
        stepNow = -2
        stepEl.classList.add('hidden')
      }
      return
    }
    let i = 0
    while (i < STEPS.length - 1 && STEPS[i].done()) i++
    const tap = document.body.classList.contains('touch-ui') // the controls on screen now (touch.js)
    if (i === stepNow && tap === stepTap) return
    stepNow = i
    stepTap = tap
    stepEl.classList.remove('hidden')
    stepHead.textContent = `STEP ${i + 1} of ${STEPS.length}: ${STEPS[i].title}`
    stepHow.textContent = (tap && STEPS[i].tap) || STEPS[i].how
    stepBar.style.setProperty('--p', `${Math.round((i / STEPS.length) * 100)}%`)
  }

  function glow(key) {
    if (S.glowKey === key) return
    if (S.glowEl) S.glowEl.classList.remove('hint-glow')
    S.glowKey = key
    S.glowEl = key ? q(key) : null
    if (S.glowEl) S.glowEl.classList.add('hint-glow')
  }
  function attend(what, glowKey = '') {
    S.attention = what
    glow(glowKey)
  }

  function learn(bit) {
    S.seen |= bit
    if ((S.taught & bit) !== bit) {
      S.taught |= bit
      saves.act({ kind: 'onboard', taught: bit })
    }
  }
  const known = (bit) => (S.taught & bit) !== 0 // the saved lessons of an earlier session: shorter coaching

  // --- Setup / teardown ---
  const look = new Vector3()
  const here = new Vector3()
  function placeInCab() {
    const C = TRAIN.cab
    riding.placeOnCar(0, 0.72, C.floor + 0.04, C.z - 0.1) // the driver's (right) side, with the view out of the front window
    // Face the way the train points (car -Z).
    const m = train.cars[0].body.matrixWorld
    here.set(0, 2.2, C.z - 0.1).applyMatrix4(m)
    look.set(0, 2.2, C.z - 6).applyMatrix4(m)
    addYaw(Math.atan2(-(look.x - here.x), -(look.z - here.z)) - getYaw())
  }
  function gusTick(p, dt) {
    if (gus.speaking) p.talkFor = Math.max(p.talkFor, 0.25)
    S.wave = Math.max(0, S.wave - dt)
    p.pose.wave += ((S.wave > 0 ? 1 : 0) - p.pose.wave) * Math.min(1, dt * 8)
  }

  function begin() {
    S.active = true
    S.started = true
    S.t = 0
    S.taught = saves.progress.onboarding.taught
    S.seen = 0
    gus.setFast(S.taught !== 0)
    stations.setSpacing(() => T.spacing)
    passengers.setScript((st) => (stations.current === st && run.legsDone === 0 ? { waiting: T.waiting } : null))
    director.setScript({ riders: T.attack.riders, after: T.attack.after, length: 75 })
    combat.damageScale = T.damage
    lasso.setLocked(true)
    // The first station was placed with a random crowd at boot: place it again, in the same spot.
    const cabS = train.s - TRAIN.cab.z
    const ahead = stations.distanceTo(cabS)
    if (ahead !== null) stations.placeAhead(cabS, ahead)
    sim.brakeTarget = 1
    train.engineSim.setPressure(T.start.pressure)
    sim.fire = T.start.fire
    sim.heat = T.start.heat
    placeInCab()
    S.gusP = passengers.spawnGus(-0.8, TRAIN.cab.floor, TRAIN.cab.z + 0.95, 0.25, gusTick)
    gus.skip.classList.remove('hidden')
    S.skipSure = 0
    gus.say(known(B.coal) ? 'resume' : 'intro')
  }

  function finish() {
    if (!S.active) return
    S.active = false
    stations.setSpacing(null)
    passengers.setScript(null)
    director.setScript(null)
    director.armScript(false)
    combat.damageScale = 1
    lasso.setLocked(false)
    glow('')
    cab.setHint(0)
    chipSet(false)
    gus.skip.classList.add('hidden')
    refreshStep()
    if (S.gusP) {
      passengers.despawn(S.gusP)
      S.gusP = null
    }
  }

  function chipSet(on) {
    if (on === chipOn) return
    chipOn = on
    chip.classList.toggle('hidden', !on)
  }

  // --- Skip: tap, then tap again ---
  gus.skip.addEventListener('click', () => {
    if (!S.active) return
    if (!S.skipSure) {
      S.skipSure = 4
      gus.skip.textContent = 'Tap again to skip'
      gus.skip.classList.add('sure')
      return
    }
    saves.act({ kind: 'skip' })
    gus.clear()
    finish()
    gus.say('skipped')
  })

  // --- Events from the rest of the game ---
  stations.onStop((r) => {
    if (!S.active) return
    if (r.kind === 'smooth') {
      gus.say('stopSmooth')
      learn(B.stop)
    } else if (r.kind === 'overshoot') gus.say('overshoot')
    else gus.say('short')
    attend('')
  })
  stations.onArrive(() => {
    if (!S.active) return
    S.approachSaid = false
    attend('')
    if (run.legsDone >= run.legs) gus.say('arrive')
    else {
      gus.say('climbDown')
      S.away = 0
    }
  })
  stations.onDepart(() => {
    if (!S.active) return
    if (run.legsDone === 1) director.armScript(true)
  })
  run.onBounty(() => {
    if (!S.active) return
    S.arrested = true
    learn(B.arrest)
    attend('')
    gus.say('arrested')
  })
  director.onWarn(() => {
    if (!S.active) return
    S.att.on = true
    S.attSeen = true
    S.att.t = 0
    S.att.helpT = T.attack.give
    S.att.lassoUsed = false
    S.wave = 2.2
    lasso.setLocked(false)
    gus.say('bandits')
  })
  director.onEnd((beaten) => {
    if (!S.active || !S.att.on) return
    S.att.on = false
    attend('')
    if (beaten) gus.say('beaten')
  })
  riders.onDown(() => {
    if (!S.active || !S.att.on) return
    S.att.down++
    if (S.att.lassoUsed) {
      learn(B.lasso)
      gus.say('lassoGood')
    }
  })

  // --- Per-frame hints (cheap comparisons; the DOM and the queue change only on events) ---
  function update(dt, realDt) {
    gus.update(realDt)
    if (S.skipSure > 0 && (S.skipSure -= realDt) <= 0) {
      gus.skip.textContent = 'Skip tutorial'
      gus.skip.classList.remove('sure')
    }
    if (!S.active) {
      // Begin once the save is known and the run is at the depot (a new player: no finished run).
      if (!S.started && saves.synced && run.atDepot && !saves.progress.onboarding.done && !run.payoutOpen) {
        if (++S.placed > 20) begin() // a few frames in, once the train's pose is drawn
      } else S.placed = 0
      return
    }
    S.t += dt
    refreshStep()
    const speed = Math.abs(train.speed)
    const inCab = riding.inCab
    const p = sim.pressure

    // Tutorial idle: nothing to do while a menu / the store is up.
    // --- The gauge: low needle (coal) ---
    const low = p < 0.45 && !sim.burst && sim.coal > 0
    if (sim.lastShovel.time !== S.shovelT) {
      S.shovelT = sim.lastShovel.time
      S.low = Math.min(S.low, 0.2) // he is on it: no nagging
    }
    if (low) {
      S.low += dt
      const grace = S.t < 8 ? 1.0 : 2.4
      if (S.low > grace) {
        if (S.attention !== 'coal') {
          S.attention = 'coal'
          S.lowEpisode = 0
        }
        if (gus.say('needle')) S.lowEpisode++
        if (!sim.doorOpen) {
          glow('door')
          if (!known(B.coal)) gus.say('door')
        } else {
          glow('shovel')
          gus.say('shovelNow')
        }
      }
    } else if (S.attention === 'coal' && p >= 0.5) {
      attend('')
      S.low = 0
      gus.drop('needle')
      gus.drop('shovelNow')
      if (S.seen & B.coal || sim.cleanShovels > 0 || S.shovelT >= 0) {
        gus.say('needleOk')
        learn(B.coal)
      }
    } else if (!low && S.attention !== 'coal') S.low = Math.max(0, S.low - dt)
    // The door left open while she is happy (not while venting the red): the heat runs out of her.
    if (sim.doorOpen && p > 0.6 && p < 0.8 && !S.inRed && !low) S.doorT += dt
    else S.doorT = 0
    if (S.doorT > 7) gus.say('doorShut')

    // --- The red ---
    if (p > 0.86 && !sim.burst) {
      if (!S.inRed) {
        S.inRed = true
        gus.say('red')
      }
      if (S.attention !== 'red') attend('red', 'door')
      else if (gus.say('red')) S.redT++
    } else if (S.inRed && p < 0.78) {
      S.inRed = false
      if (S.attention === 'red') attend('')
      gus.drop('red')
      gus.say('redOk')
    }

    // --- Brake off, throttle, rolling ---
    if (sim.brake < 0.3) S.released = true
    if (sim.throttle > 0.2) S.throttled = true
    if (!S.rolled && inCab && run.legsDone === 0) {
      if (speed > 3) {
        S.rolled = true
        learn(B.throttle)
        if (S.attention === 'throttle' || S.attention === 'brake') attend('')
        gus.say('rolling')
      } else if (!S.released && S.t > (known(B.throttle) ? 4 : 14) && S.attention !== 'coal') {
        gus.say('brakeOff')
        attend('brake', 'brake')
      } else if (S.released && !S.throttled && S.attention !== 'coal') {
        gus.say('throttle')
        attend('throttle', 'throttle')
      }
    }
    if (S.rolled && (S.attention === 'throttle' || S.attention === 'brake')) attend('')

    // --- Coming into a station ---
    const d = stations.distanceTo(train.s - TRAIN.cab.z)
    if (d !== null && d > 0 && d < 300 && speed > 3 && !stations.stopped) {
      if (!S.approachSaid) {
        S.approachSaid = true
        if (!known(B.brake)) gus.say('approach')
        if (S.attention === '') attend('brake', 'brake')
      }
      if (sim.brake > 0.3) {
        learn(B.brake)
        if (S.attention === 'brake') attend('')
      }
      // Too fast for the distance left: v^2 / (2 d) over a comfortable 0.7 m/s^2.
      if (d < 220 && speed * speed / (2 * Math.max(d, 1)) > 0.9) gus.say('brakeMore')
    }

    // --- At Dry Creek: step down, the poster, the table, the arrest ---
    if (stations.stopped && run.legsDone === 1 && !S.arrested) {
      if (!inCab && !player.riding) {
        gus.say('poster')
        gus.say('walkUp')
      }
      if (inspection.engaged) {
        gus.say('arrest')
        attend('arrest', 'arrest')
      }
    }
    if (S.arrested && run.legsDone === 1 && stations.stopped) {
      if (!inCab) {
        S.away += dt
        if (passengers.iq.length === 0 && S.away > 3) gus.say('boardingDone')
        if (S.away > 22) gus.say('backToCab')
      } else gus.say('goAgain')
    }

    // --- The attack: lasso, help ---
    const A = S.att
    if (A.on) {
      A.t += dt
      if (lasso.selected || lasso.holding) A.lassoUsed = true
      if (riders.riding > 0) {
        if (inCab) {
          if (A.t > 4) gus.say('outCab')
        } else if (!lasso.selected && A.t > 4) {
          gus.say('lassoGive')
          S.wave = 1.6
          if (A.t > 12) {
            gus.say('lassoSwing')
            attend('lasso', 'lasso')
          }
        } else if (lasso.selected && A.t > 10) {
          gus.say('lassoSwing')
        }
        // The safety net: Gus drops one rider every few seconds once the player has had their chance.
        if (A.t > A.helpT) {
          A.helpT = A.t + 7
          gus.say('gusHelp')
          riders.down()
        }
      }
      if (lasso.selected && S.glowKey === 'lasso') glow('')
    }

    // In a fight or at the inspection table the pads fill the lower screen: lift the caption above them and drop the skip chip.
    const busy = A.on || inspection.engaged
    if (busy !== S.busy) {
      S.busy = busy
      gus.stack.classList.toggle('mid', busy)
    }

    // --- Glows: the dial pulses, the caption chip shows the pressure bar ---
    S.pulse += dt
    const wantGauge = S.attention === 'coal' || S.attention === 'red'
    cab.setHint(wantGauge ? 0.5 + 0.5 * Math.sin(S.pulse * 6.5) : 0)
    chipSet(wantGauge)
    if (wantGauge) {
      const pc = Math.round(clamp(p, 0, 1) * 100)
      if (pc !== chipP) {
        chipP = pc
        chipMark.style.left = `${pc}%`
      }
    }
  }

  return {
    update,
    finish,
    begin,
    get active() {
      return S.active
    },
    get started() {
      return S.started
    },
    // The payout (main.js): the tip line, then the tutorial's overrides are undone.
    onPayout(tip) {
      if (!S.active) return
      learn(ONBOARD.mask)
      if (tip > 0) gus.say('tip', { tip })
      finish()
    },
    get state() {
      return { active: S.active, t: +S.t.toFixed(1), attention: S.attention, seen: S.seen, taught: S.taught, att: { ...S.att }, arrested: S.arrested, low: +S.low.toFixed(1), voice: gus.stats }
    },
  }
}
