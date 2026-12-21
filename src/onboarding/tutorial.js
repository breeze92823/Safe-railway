import { Vector3 } from 'three'
import { BOILER, LASSO, ONBOARD, TRAIN, TUTORIAL } from '../config.js'
import { addYaw, getYaw } from '../camera.js'
import { isHeld } from '../input.js'
import { timescale } from '../timescale.js'
import { BADGES, createBadge } from './badge.js'

// The scripted first run (Phase 12; stage 1 of the gradual lessons): a brand-new player only learns to DRIVE. Active
// only while the save says onboarding is not done; every override below is undone by `finish()`, and nothing here
// touches ECONOMY / RUN's books, so a normal Route 1 or Route 2 run plays exactly as before.
//
// What it overrides (all through small hooks that default to "off"):
//   stations.setSpacing   the second leg is TUTORIAL.spacing m (the first is STATION.first)
//   passengers.setScript  the first stop: 6 honest passengers who board by themselves (no outlaw, no inspection)
//   director.setScript    no bandit attack at all (the script is never armed)
//   lasso.setLocked       no lasso yet
//   train.setSpeedCap     a gentle top speed while learning (TUTORIAL.pace)
// Water and coal (stage 2, program 'supplies'), inspection (stage 3, 'inspect') and the bandits (stage 4, 'bandits') are
// later short lessons, saved in `onboarding.lessons`, one new thing per run: run 2 supplies (an easy run: no outlaws, no
// bandits), run 3 inspection then the bandit lesson straight after it (or on the run after).
//
// How it teaches:
//   - STEPS: one thing at a time ("STEP 6 of 9: Stop at Coyote Wells (2/2)"). The next step shows only when this one
//     is done (a check mark first). If the player gets ahead (drives off early), it jumps forward.
//   - Every highlight shows HOW (badge.js): the key / mouse button / finger gesture, pointing at the control.
//   - Corrections: whatever the player does wrong gets a red line saying what went wrong and how to fix it, and the
//     badge switches to the fix (door shut -> G; brake on -> Z; past the posts -> Q into REV...). The same mistake
//     again is corrected again at once; a third time brings easier help (Gus throws a scoop).
//   - Stuck: after 10 s the step's line comes back and the badge pulses harder; after 15 s a "Show me" button does
//     the step once (where Gus can) and hands control back.
//   - Old Gus speaks in captions only (gus.js). The tender never runs dry. SKIP finishes the tutorial at once (the tip
//     is forfeited, saved as `skip`).

const T = TUTORIAL
const P = TUTORIAL.pace
const B = ONBOARD.bits
const Z = BOILER.zones
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

// The first lesson (driving). A function title is filled in live.
const DRIVE_GROUPS = [
  'Read the steam gauge',
  'Feed the fire',
  'Release the brake',
  'Open the throttle',
  'Keep her in the green',
  null, // 'Stop at <the station's name>' (set in createTutorial)
  'Passengers board',
  'Back on the road',
  'Stop at the end of the line',
]
// Stage 3: the inspection lesson, on the first run after the driving lesson (ONBOARD.lessons.inspect).
const INSPECT_GROUPS = ['New lesson: catch an outlaw', 'Read the Wanted poster', 'Check the passengers', 'Back on the road']
// Stage 4: the bandit lesson (ONBOARD.lessons.bandits), straight after the inspection lesson (or the next run).
const BANDIT_GROUPS = ['New lesson: bandits', 'Fight off the bandits', 'Back to the cab']
// Stage 2: the supplies lesson (ONBOARD.lessons.supplies), the run after the driving lesson: water and coal at the stop.
const SUPPLY_GROUPS = ['New lesson: water and coal', 'Take on water', 'Buy coal', 'Back on the road']

export function createTutorial({ train, cab, riding, stations, passengers, inspection, director, riders, combat, lasso, run, saves, gus, player, wanted }) {
  const engineSim = train.engineSim
  const sim = engineSim.sim
  const S = {
    active: false,
    started: false,
    t: 0,
    taught: 0, // lessons saved before this session
    seen: 0, // lessons completed now
    i: 0, // the step
    subT: 0, // s on this step
    flash: 0, // s of the check mark before the next step
    stuckSaid: false,
    scoops: 0,
    rolled: false,
    approach: false, // leg 1: inside 300 m of Dry Creek
    approach2: false, // leg 2: inside 300 m of the end
    arrived: 0, // stations reached this run
    boarded: 0, // passengers aboard at the first stop
    program: 'drive', // 'drive' (the first lesson) | 'inspect' (stage 3)
    lessonTried: false,
    posterSeen: false,
    arrested: false,
    missedOutlaw: false,
    pointOutlaw: false, // after two wrong arrests, Gus says which one it is
    pointed: null,
    tally: 0, // letThrough + outlawRefused seen
    banditTried: false,
    suppliesTried: false,
    tank0: 0,
    coal0: 0,
    att: { on: false, t: 0, helpT: 0, down: 0, mine: 0, thrown: 0, misses: 0, catchT: -9, blank: false },
    attDone: false,
    lassoEasy: false,
    gusDowning: false,
    stopFix: '', // 'overshoot' | 'short' after a bad stop, until the train reaches the posts
    fails: {}, // id -> times corrected
    fixT: 0, // s the badge stays urgent after a correction
    // Driving watch.
    low: 0,
    coalMode: false,
    closeDoorT: 0,
    inRed: false,
    override: '',
    badgeShown: '',
    badgeWant: '',
    badgeT: 0,
    wantT: 0,
    badgeNow: false,
    wave: 0,
    gusP: null,
    glowEl: null,
    glowSel: '',
    pulse: 0,
    busy: false,
    placed: 0,
    skipSure: 0,
  }
  const A = S.att
  const BL = T.bandits
  const TS = T.supplies
  const speedOf = () => Math.abs(train.speed)
  const known = (bit) => (S.taught & bit) !== 0
  function learn(bit) {
    S.seen |= bit
    if ((S.taught & bit) !== bit) {
      S.taught |= bit
      saves.act({ kind: 'onboard', taught: bit })
    }
  }
  const distToStop = () => stations.distanceTo(train.s - TRAIN.cab.z)

  // --- The steps. badge: a BADGES name (or a function giving one, '' = none); done(): finished; tick(dt): watch for
  // mistakes on this step; assist(): what "Show me" does; how: [keyboard, touch] text (a function for live text). ---
  const brakeDyn = () => {
    // Coming in to a station: close the throttle, brake, and after a bad stop put it right.
    const d = distToStop() ?? 0
    if (S.stopFix === 'overshoot') {
      if (train.speed < -0.3) return d > -6 ? 'brakeOn' : '' // backing up: brake once the posts come back
      if (sim.throttleTarget > -0.05) return 'reverse'
      return sim.brakeTarget > 0.3 ? 'brakeOff' : ''
    }
    if (S.stopFix === 'short') {
      if (train.speed > 0.3) return d < 6 ? 'brakeOn' : '' // creeping up: brake at the posts
      return sim.brakeTarget > 0.3 ? 'brakeOff' : 'creep'
    }
    return sim.throttleTarget > 0.02 ? 'throttleDown' : 'brakeOn'
  }
  const brakeHow = () => {
    if (S.stopFix === 'overshoot') return ['Past the posts! Hold Q past 0 (REV) to back up, then X between the posts', 'Past the posts! Pull THR below 0 (REV), then brake between the posts']
    if (S.stopFix === 'short') return ['A bit short: Z brake off, tap E to creep, X between the posts', 'A bit short: brake off, nudge THR up, brake between the posts']
    return ['Hold X to brake when the bar says BRAKE. Stop between the striped posts', 'Push BRK up when the bar says BRAKE. Stop between the striped posts']
  }
  function brakeTick() {
    const d = distToStop()
    const v = speedOf()
    if (sim.brake > 0.3) learn(B.brake)
    if (!S.stopFix && sim.throttleTarget > 0.05 && S.subT > 1.5 && d !== null && d > 0) fix('fixThrottleOpen')
    // Too fast for the distance left: v^2 / (2 d) over a comfortable ~0.7 m/s^2.
    if (!S.stopFix && d !== null && d > 0 && d < 220 && (v * v) / (2 * Math.max(d, 1)) > 0.9) fix('fixTooFast')
  }
  const DRIVE_STEPS = [
    { id: 'gauge', g: 0, line: 's_gauge', badge: 'gauge', chip: true, how: ['This needle is your steam. Keep it in the GREEN', 'This needle is your steam. Keep it in the GREEN'], done: () => S.subT > 12 || (S.subT > (known(B.coal) ? 2.5 : 4) && !gus.busy) }, // once Gus's lines are read
    { id: 'door', g: 1, line: 's_door', badge: 'door', chip: true, how: ['Press G to open the firebox door', 'Tap DOOR to open the firebox door'], done: () => sim.doorOpen, assist: () => !sim.doorOpen && cab.toggleDoor() },
    {
      id: 'shovel', g: 1, line: 's_shovel', chip: true,
      badge: () => (sim.doorOpen ? 'shovel' : 'door'),
      how: () => (sim.doorOpen ? [`Hold C, let go when the ring turns GREEN (scoop ${Math.min(S.scoops + 1, 2)} of 2)`, `Hold SHOVEL, let go when the ring turns GREEN (scoop ${Math.min(S.scoops + 1, 2)} of 2)`] : ['The door is shut: press G first', 'The door is shut: tap DOOR first']),
      enter: () => (S.scoops = 0),
      done: () => S.scoops >= 2,
      assist: () => gusShovel(),
    },
    { id: 'doorClose', g: 1, line: 's_doorClose', badge: 'door', chip: true, how: ['Press G again to shut the door', 'Tap DOOR again to shut it'], done: () => !sim.doorOpen, assist: () => sim.doorOpen && cab.toggleDoor(), leave: () => learn(B.coal) },
    {
      id: 'brakeOff', g: 2, line: 's_brakeOff', badge: 'brakeOff', how: ['Hold Z until the brake lever is all the way off', 'Slide BRK all the way down'],
      done: () => sim.brakeTarget <= 0.05 || S.rolled,
      tick: () => {
        if (isHeld('KeyX')) fix('fixWrongBrakeKey')
        if (sim.throttleTarget > 0.1 && sim.brake > 0.3 && S.subT > 1) fix('fixBrakeOn')
      },
      assist: () => cab.setBrake(0),
    },
    {
      id: 'throttle', g: 3, line: 's_throttle', how: () => (sim.brakeTarget > 0.3 ? ['The brake is on again: hold Z first', 'The brake is on again: slide BRK down first'] : ['Hold E to open the throttle and pull away', 'Push THR up to pull away']),
      badge: () => (sim.brakeTarget > 0.3 ? 'brakeOff' : 'throttleUp'),
      done: () => S.rolled,
      tick: () => {
        if (sim.throttleTarget < -0.05 && speedOf() < 1) fix('fixReverse')
        if (sim.brakeTarget > 0.3 && sim.throttleTarget > 0.1 && S.subT > 1) fix('fixBrakeOn')
        if (isHeld('KeyX') && sim.throttleTarget > 0.1) fix('fixWrongBrakeKey')
      },
      assist: () => {
        cab.setBrake(0)
        cab.setThrottle(0.45)
      },
    },
    {
      id: 'cruise', g: 4, line: 's_cruise', badge: '', how: ['Needle low? G, hold C, G. In the red? Hold Q', 'Needle low? DOOR, SHOVEL, DOOR. In the red? Pull THR down'],
      done: () => S.approach,
      tick: () => {
        if (sim.throttleTarget > 0.8 && sim.pressure < 0.5) fix('fixTooMuch')
      },
    },
    { id: 'thrClose', g: 5, line: 's_thrClose', badge: 'throttleDown', bar: true, how: ['Hold Q until the throttle is at 0', 'Pull THR all the way down to 0'], done: () => sim.throttleTarget <= 0.02, assist: () => cab.setThrottle(0) },
    { id: 'brakeIn', g: 5, line: 's_brakeIn', badge: brakeDyn, bar: true, how: brakeHow, done: () => S.arrived >= 1, tick: brakeTick },
    {
      // The passengers walk up and board by themselves; each one pays a fare into the cash box. Stay at the controls.
      id: 'board', g: 6, line: 's_board', badge: () => (speedOf() > 0.6 && S.boarded < T.waiting ? 'brakeOn' : sim.throttleTarget > 0.02 ? 'throttleDown' : ''),
      leave: () => gus.say('boardDone'),
      how: () => [`Stay in the cab and wait: ${S.boarded} of ${T.waiting} aboard, each pays a fare`, `Stay in the cab and wait: ${S.boarded} of ${T.waiting} aboard, each pays a fare`],
      done: () => S.boarded >= T.waiting || S.subT > 45, // (45 s: never stuck if one wanders off)
      tick: () => {
        // Pulling away before everyone is on leaves them behind (a fine): keep her still.
        if (speedOf() > 0.6 && S.boarded < T.waiting) fix('fixLeaveEarly')
      },
    },
    {
      id: 'goAgain', g: 7, line: 's_goAgain', badge: () => (!riding.inCab ? 'board' : sim.brakeTarget > 0.3 ? 'brakeOff' : 'throttleUp'),
      how: () => (!riding.inCab ? ['Back in the cab: F', 'Back in the cab: tap the button'] : sim.brakeTarget > 0.3 ? ['Brake off: hold Z', 'Brake off: slide BRK down'] : ['Throttle: hold E', 'Throttle: push THR up']),
      done: () => riding.inCab && speedOf() > 2,
      tick: () => {
        if (isHeld('KeyX')) fix('fixWrongBrakeKey')
        if (sim.throttleTarget < -0.05 && speedOf() < 1) fix('fixReverse')
      },
      assist: () => {
        cab.setBrake(0)
        cab.setThrottle(0.45)
      },
    },
    { id: 'cruise2', g: 8, line: 's_cruise2', badge: '', how: ['Keep her in the green. The end of the line is ahead', 'Keep her in the green. The end of the line is ahead'], done: () => S.approach2 },
    { id: 'thrClose2', g: 8, line: 's_thrClose', badge: 'throttleDown', bar: true, how: ['Hold Q until the throttle is at 0', 'Pull THR all the way down to 0'], done: () => sim.throttleTarget <= 0.02, assist: () => cab.setThrottle(0) },
    { id: 'brakeIn2', g: 8, line: 's_brakeIn', badge: brakeDyn, bar: true, how: brakeHow, done: () => false, tick: brakeTick },
  ]
  // --- Stage 3: the inspection lesson (the first run after the driving lesson). One obvious outlaw (plain, the big
  // scar) and 3 honest passengers with papers at the first stop; a wrong arrest is forgiven; no bandits until it is over.
  const nearStop = () => {
    const d = distToStop()
    return d !== null && d < 300 && d > -60 && !stations.stopped
  }
  const outlawAtTable = () => !!inspection.current?.look?.outlaw
  const INSPECT_STEPS = [
    { id: 'iIntro', g: 0, line: 's_iIntro', badge: '', how: ['At the next stop you check the passengers. One of them is a wanted man', 'At the next stop you check the passengers. One of them is a wanted man'], done: () => (S.subT > 4 && !gus.busy) || S.subT > 10 || speedOf() > 2 },
    {
      id: 'iDrive', g: 0, line: 's_iDrive', bar: true,
      badge: () => (nearStop() ? brakeDyn() : ''),
      how: () => (nearStop() ? brakeHow() : ['Drive to the station as usual and stop between the posts', 'Drive to the station as usual and stop between the posts']),
      done: () => S.arrived >= 1,
      tick: () => nearStop() && brakeTick(),
    },
    { id: 'stepOff', g: 1, line: 's_stepOff', badge: 'board', how: ['Press F to climb down to the platform', 'Tap the button to climb down'], done: () => !riding.inCab && !player.riding },
    {
      id: 'poster', g: 1, line: 's_poster', badge: () => (wanted?.isOpen ? '' : 'read'),
      how: () => (wanted?.isOpen ? ['Remember the big scar, then close the board (Esc)', 'Remember the big scar, then close the board'] : ['Walk to the Wanted board on the platform, press E', 'Walk to the Wanted board on the platform, tap READ POSTERS']),
      tick: () => {
        if (wanted?.isOpen && !S.posterSeen) {
          S.posterSeen = true
          gus.say('s_posterOpen')
        }
      },
      done: () => (S.posterSeen && !wanted?.isOpen) || inspection.engaged || S.arrested,
    },
    { id: 'table', g: 2, line: 's_table', badge: 'table', how: ['Walk up to the table beside the train', 'Walk up to the table beside the train'], done: () => inspection.engaged || S.arrested || S.missedOutlaw },
    {
      id: 'decide', g: 2, line: 's_arrest',
      badge: () => (!inspection.engaged ? 'table' : S.pointOutlaw && outlawAtTable() ? 'arrest' : 'decide'),
      how: ['No scar: B to let them board. The scar: M, then M again', 'No scar: Board. The scar: Arrest, then Arrest again'],
      done: () => S.arrested || S.missedOutlaw,
      tick: () => {
        const t = inspection.session?.tally
        if (t) {
          const n = t.letThrough + t.outlawRefused
          if (n > S.tally) {
            S.tally = n
            fix('fixLetThrough', true)
            S.missedOutlaw = true
          }
        }
        if (S.pointOutlaw && outlawAtTable() && S.pointed !== inspection.current) {
          S.pointed = inspection.current
          fix('fixPoint')
        }
        // Everyone is through and the outlaw is not caught (he walked): no use waiting.
        if (!inspection.engaged && passengers.iq.length === 0 && S.subT > 8) S.missedOutlaw = true
      },
    },
    { id: 'backCab', g: 3, line: 's_backCab', badge: () => (riding.inCab ? '' : 'board'), how: ['Walk back to the engine, press F at the cab', 'Walk back to the engine, tap the button at the cab'], done: () => riding.inCab },
  ]
  // --- Stage 4: the bandit lesson. One easy attack (BL.riders, shots at T.damage), a moment of slow motion when they come,
  // then step out, lasso, swing, throw; the revolver for the rest. Gus drops a rider if it drags on (or after 3 misses). ---
  const fightBadge = () => (riding.inCab ? 'outCab' : !lasso.selected ? 'lasso' : lasso.state === 'swing' ? (lasso.swingT >= LASSO.swing.grow ? 'throw' : 'swing') : 'swing')
  const BANDIT_STEPS = [
    { id: 'bIntro', g: 0, line: 's_bIntro', badge: '', how: ['Bandits ride this stretch. When they come, Gus throws you the lasso', 'Bandits ride this stretch. When they come, Gus throws you the lasso'], done: () => (S.subT > 4 && !gus.busy) || S.subT > 10 || A.on },
    { id: 'bWatch', g: 0, line: 's_watch', badge: () => (riding.inCab && speedOf() < 1 && !stations.stopped ? (sim.brakeTarget > 0.3 ? 'brakeOff' : 'throttleUp') : ''), how: ['Keep her rolling and watch for riders', 'Keep her rolling and watch for riders'], done: () => A.on || S.attDone },
    { id: 'outCab', g: 1, line: 's_outCab', badge: () => (riding.inCab ? 'outCab' : ''), how: ['Bandits! Press F to step out of the cab', 'Bandits! Tap LEAVE to step out of the cab'], done: () => !riding.inCab || S.attDone },
    {
      id: 'lassoPick', g: 1, line: 's_lassoPick', badge: () => (riding.inCab ? 'outCab' : 'lasso'), how: ['Press 2 (or Tab) to take the lasso', 'Tap LASSO'],
      done: () => lasso.selected || A.down > 0 || S.attDone,
      tick: () => riding.inCab && S.subT > 2 && fix('fixInCab'),
    },
    {
      id: 'swing', g: 1, line: 's_swing', badge: fightBadge, how: ['Hold the LEFT mouse button: the loop swings over your head', 'Hold SWING: the loop swings over your head'],
      done: () => (lasso.state === 'swing' && lasso.swingT >= LASSO.swing.grow) || A.thrown > 0 || A.down > 0 || S.attDone,
      tick: () => {
        if (riding.inCab && S.subT > 2) fix('fixInCab')
        else if (!lasso.selected && S.subT > 2) fix('fixNoLasso')
      },
    },
    {
      id: 'throw', g: 1, line: 's_throw', badge: fightBadge, how: ['Point at a rider (red outline), then LET GO of the mouse button', 'Point at a rider (red outline), then let go of SWING'],
      done: () => A.down > 0 || S.attDone,
      tick: () => {
        if (riding.inCab && S.subT > 2) fix('fixInCab')
        else if (!lasso.selected && S.subT > 2) fix('fixNoLasso')
      },
    },
    {
      id: 'rest', g: 1, line: 's_rest',
      badge: () => (riding.inCab ? 'outCab' : S.subT < 7 || (!lasso.selected && !combat.armed) ? 'gun' : lasso.selected ? fightBadge() : ''),
      how: () => [`Riders down: ${A.down} of ${BL.riders}. Rope them, or the revolver: 1 / V, right-click aim, left-click fire, Q reload`, `Riders down: ${A.down} of ${BL.riders}. Rope them, or GUN: ZOOM to aim, FIRE to shoot`],
      done: () => S.attDone,
      tick: () => riding.inCab && S.subT > 3 && fix('fixInCab'),
    },
    {
      id: 'end1', g: 2, line: 's_end1',
      badge: () => (!riding.inCab ? 'board' : sim.brakeTarget > 0.3 ? 'brakeOff' : sim.throttleTarget < 0.1 ? 'throttleUp' : ''),
      how: () => (riding.inCab ? ['Brake off (Z), throttle (E), keep her rolling', 'Brake off, THR up, keep her rolling'] : ['Walk to the engine, press F at the cab', 'Walk to the engine, tap the button at the cab']),
      done: () => riding.inCab && (speedOf() > 2 || stations.stopped),
    },
  ]
  // --- Stage 2: the supplies lesson. The tender starts part-empty; at the first stop: step down, water at the tower
  // (hold E at the chain), buy coal (I / BUY COAL), back on the road. The whole run stays easy. ---
  const pullShown = () => {
    for (const e of document.querySelectorAll('.hud .prompt.second')) if (!e.classList.contains('hidden') && /spout/i.test(e.textContent)) return true
    const b = document.querySelector('.hud-btn.climb.pull:not(.read)')
    return !!b && !b.classList.contains('hidden') && b.offsetParent !== null
  }
  const tankPct = () => Math.round(sim.tank * 100)
  function saveSupplies() {
    if (!S.suppliesSaved) {
      S.suppliesSaved = true
      saves.act({ kind: 'lesson', bit: ONBOARD.lessons.supplies })
    }
  }
  const SUPPLY_STEPS = [
    { id: 'sIntro', g: 0, line: 's_sIntro', badge: '', how: ['Out on the line the tender runs low. At the stations you fill her up', 'Out on the line the tender runs low. At the stations you fill her up'], done: () => (S.subT > 4 && !gus.busy) || S.subT > 10 || speedOf() > 2 },
    {
      id: 'sDrive', g: 0, line: 's_iDrive', bar: true,
      badge: () => (nearStop() ? brakeDyn() : ''),
      how: () => (nearStop() ? brakeHow() : ['Drive to the station and stop between the posts', 'Drive to the station and stop between the posts']),
      done: () => S.arrived >= 1,
      tick: () => nearStop() && brakeTick(),
    },
    { id: 'sOff', g: 1, line: 's_sOff', badge: 'board', how: ['Press F to climb down to the platform', 'Tap the button to climb down'], done: () => !riding.inCab },
    {
      id: 'sWater', g: 1, line: 's_sWater',
      badge: () => (pullShown() ? 'pull' : 'tower'),
      enter: () => (S.tank0 = sim.tank),
      how: () => (pullShown() ? [`Hold E until the tank is full: ${tankPct()}%`, `Hold PULL CHAIN until the tank is full: ${tankPct()}%`] : [`Walk to the water tower by the tender, to its chain. Tank ${tankPct()}%`, `Walk to the water tower by the tender, to its chain. Tank ${tankPct()}%`]),
      done: () => sim.tank >= 0.97 || sim.tank - S.tank0 >= 0.4,
    },
    {
      id: 'sCoal', g: 2, line: 's_sCoal', badge: 'buyCoal',
      enter: () => (S.coal0 = sim.coal),
      how: () => [`Press I to buy coal, paid from the cash box (tender ${Math.round(sim.coal)} shovels)`, `Tap BUY COAL, paid from the cash box (tender ${Math.round(sim.coal)} shovels)`],
      done: () => sim.coal > S.coal0 + 0.5,
    },
    {
      id: 'sBack', g: 3, line: 's_backCab',
      badge: () => (!riding.inCab ? 'board' : sim.brakeTarget > 0.3 ? 'brakeOff' : 'throttleUp'),
      how: () => (!riding.inCab ? ['Walk back to the engine, press F at the cab', 'Walk back to the engine, tap the button at the cab'] : ['Brake off (Z), throttle (E)', 'Brake off, THR up']),
      done: () => riding.inCab && speedOf() > 2,
      leave: saveSupplies,
    },
    {
      id: 'sEnd', g: 3, line: 's_sEnd', bar: true,
      badge: () => (nearStop() ? brakeDyn() : ''),
      how: () => (nearStop() ? brakeHow() : ['Keep her in the green and drive to the end of the line', 'Keep her in the green and drive to the end of the line']),
      done: () => false, // the run's end closes the lesson
      tick: () => nearStop() && brakeTick(),
    },
  ]
  DRIVE_GROUPS[5] = () => `Stop at ${stations.current?.name ?? 'the station'}`
  const PROGRAMS = { drive: { groups: DRIVE_GROUPS, steps: DRIVE_STEPS }, inspect: { groups: INSPECT_GROUPS, steps: INSPECT_STEPS }, bandits: { groups: BANDIT_GROUPS, steps: BANDIT_STEPS }, supplies: { groups: SUPPLY_GROUPS, steps: SUPPLY_STEPS } }
  let GROUPS = DRIVE_GROUPS
  let STEPS = DRIVE_STEPS
  let SUBS = []
  let SUBI = []
  function setProgram(name) {
    S.program = name
    GROUPS = PROGRAMS[name].groups
    STEPS = PROGRAMS[name].steps
    SUBS = GROUPS.map((_, g) => STEPS.filter((x) => x.g === g).length)
    SUBI = STEPS.map((x, i) => STEPS.slice(0, i).filter((y) => y.g === x.g).length)
  }
  setProgram('drive')
  const idx = (id) => STEPS.findIndex((s) => s.id === id)
  const DRIVING = new Set(['brakeOff', 'throttle', 'cruise', 'thrClose', 'brakeIn', 'goAgain', 'cruise2', 'thrClose2', 'brakeIn2', 'bWatch', 'sDrive', 'sEnd'])
  const COAL = new Set(['gauge', 'door', 'shovel', 'doorClose'])
  // The first drive: the brake and throttle lessons are not interrupted by the needle unless it is really low.
  const FIRST = new Set(['brakeOff', 'throttle'])

  // --- DOM: the step box, the gauge chip, the distance bar, "Show me" ---
  const chip = document.createElement('div')
  chip.className = 'gus-gauge hidden'
  chip.innerHTML = '<i></i><b>+</b>'
  const chipMark = chip.firstChild
  const chipPlus = chip.lastChild
  gus.stack.insertBefore(chip, gus.stack.firstChild)
  let chipOn = false
  let chipP = -1

  const dist = document.createElement('div')
  dist.className = 'tut-dist hidden'
  dist.innerHTML = '<div class="td-top"><b></b><span></span><em></em></div><div class="td-bar"><i class="td-brake"></i><i class="td-posts"></i><i class="td-train"></i></div>'
  const distName = dist.querySelector('b')
  const distM = dist.querySelector('span')
  const distCall = dist.querySelector('em')
  const distBrake = dist.querySelector('.td-brake')
  const distTrain = dist.querySelector('.td-train')
  gus.stack.insertBefore(dist, gus.stack.firstChild)
  const distLast = { on: false, m: -1, call: '', bx: -1, tx: -1, name: '' }

  const stepEl = document.createElement('div')
  stepEl.className = 'gus-steps hidden'
  stepEl.innerHTML = '<b></b><span></span><i></i>'
  const stepHead = stepEl.children[0]
  const stepHow = stepEl.children[1]
  const stepBar = stepEl.children[2]
  gus.stack.insertBefore(stepEl, gus.stack.firstChild)
  let stepKey = ''

  const showMe = document.createElement('button')
  showMe.type = 'button'
  showMe.className = 'tut-showme hidden'
  showMe.textContent = 'Show me'
  gus.stack.insertBefore(showMe, gus.skip)
  showMe.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    const st = STEPS[S.i]
    if (!S.active || !st?.assist) return
    gus.say('showMe')
    st.assist()
    S.subT = 0 // the stuck clock starts again
    S.stuckSaid = false
    showMe.classList.add('hidden')
  })

  // A phone (or a short landscape screen): the step box + badge carry the instruction, Gus only corrects.
  const compact = () => (document.body.classList.contains('touch-ui') && window.innerWidth <= 700) || window.innerHeight <= 520
  gus.setQuiet(() => S.active && compact())
  const badge = createBadge({ cab, dock: gus.stack, dockBefore: gus.cap }) // docked: under the step box, above Gus's line

  function glowSel(sel) {
    if (S.glowSel === sel) return
    if (S.glowEl) S.glowEl.classList.remove('hint-glow')
    S.glowSel = sel
    S.glowEl = sel ? document.querySelector(sel) : null
    if (S.glowEl) S.glowEl.classList.add('hint-glow')
  }
  function chipSet(on) {
    if (on === chipOn) return
    chipOn = on
    chip.classList.toggle('hidden', !on)
  }

  // A correction: say what went wrong (red caption), make the badge pulse harder, count it. The third time the same
  // mistake happens, easier help kicks in.
  // event: a one-off mistake (a wasted scoop, a miss, a wrong arrest) always counts, even while the last correction
  // is still on screen; a watched state (the red, the door left open) counts once per line said.
  function fix(id, event = false) {
    if (!gus.say(id) && !event) return false
    const n = (S.fails[id] = (S.fails[id] ?? 0) + 1)
    S.fixT = 3
    if (n >= 3) easier(id)
    return true
  }
  function easier(id) {
    if (id === 'fixEarly' || id === 'fixLate' || id === 'fixDoorShut') {
      if (gus.say('shovelEasy')) gusShovel()
    } else if (id === 'fixMiss' || id === 'fixNothing' || id === 'fixShort_lasso') {
      if (!S.lassoEasy) {
        S.lassoEasy = true
        gus.say('lassoEasy')
      }
      A.helpT = Math.min(A.helpT, A.t + 4)
    }
  }
  function gusShovel() {
    if (!sim.doorOpen) cab.toggleDoor()
    engineSim.shovel(true)
  }

  // --- Setup / teardown ---
  const look = new Vector3()
  const here = new Vector3()
  function placeInCab() {
    const C = TRAIN.cab
    riding.placeOnCar(0, 0.72, C.floor + 0.04, C.z - 0.1) // the driver's (right) side, with the view out of the front window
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

  function enterStep(i) {
    S.i = i
    S.subT = 0
    S.flash = 0
    S.stuckSaid = false
    S.badgeNow = true // the new step's badge shows at once
    stepEl.classList.remove('done')
    showMe.classList.add('hidden')
    const st = STEPS[i]
    st.enter?.()
    // The earlier steps' lines are stale now: never let them talk over this one.
    // A new instruction beats small talk: a line still on screen that is not a correction makes way.
    if (gus.current && !gus.currentFix) gus.next()
    for (let k = 0; k < i; k++) {
      const l = STEPS[k].line
      if (!l || l === st.line) continue
      gus.drop(l)
      if (gus.current === l) gus.next()
    }
    if (st.line) gus.say(st.line)
    stepKey = ''
  }
  // Something happened that is further along (drove off early, the bandits came): skip ahead.
  function jumpTo(id) {
    const j = idx(id)
    if (j > S.i) {
      for (let k = S.i; k < j; k++) STEPS[k].leave?.()
      enterStep(j)
    }
  }

  function begin() {
    setProgram('drive')
    S.active = true
    S.started = true
    S.t = 0
    S.taught = saves.progress.onboarding.taught
    S.seen = 0
    gus.setFast(S.taught !== 0)
    stations.setSpacing(() => T.spacing)
    passengers.setScript((st) => (stations.current === st && run.legsDone === 0 ? { waiting: T.waiting, outlaws: 0 } : null))
    director.setScript({ riders: 0, after: 1e9, length: 1 }) // random attacks off; never armed: no bandits in the first lesson
    S.boarded = 0
    train.setSpeedCap?.(P.speedCap) // a gentler drive while learning
    lasso.setLocked(true)
    // The first station was placed with a random crowd at boot: place it again, in the same spot.
    const cabS = train.s - TRAIN.cab.z
    const ahead = stations.distanceTo(cabS)
    if (ahead !== null) stations.placeAhead(cabS, ahead)
    sim.brakeTarget = 1
    engineSim.setPressure(T.start.pressure)
    sim.fire = T.start.fire
    sim.heat = T.start.heat
    placeInCab()
    S.gusP = passengers.spawnGus(-0.8, TRAIN.cab.floor, TRAIN.cab.z + 0.95, 0.25, gusTick)
    gus.skip.classList.remove('hidden')
    S.skipSure = 0
    document.body.classList.add('tut-on')
    gus.say(known(B.coal) ? 'resume' : 'intro')
    enterStep(0)
  }

  function finish() {
    if (!S.active) return
    S.active = false
    stations.setSpacing(null)
    passengers.setScript(null)
    director.setScript(null)
    director.armScript(false)
    train.setSpeedCap?.(0)
    lasso.setLocked(false)
    combat.damageScale = 1
    glowSel('')
    badge.hide()
    cab.setHint(0)
    chipSet(false)
    dist.classList.add('hidden')
    distLast.on = false
    showMe.classList.add('hidden')
    stepEl.classList.add('hidden')
    gus.skip.classList.add('hidden')
    document.body.classList.remove('tut-on')
    unfit()
    if (S.gusP) {
      passengers.despawn(S.gusP)
      S.gusP = null
    }
  }

  // Stage 3: the inspection lesson. Starts at the depot of the first run after the driving lesson.
  function beginInspect() {
    setProgram('inspect')
    S.active = true
    S.lessonTried = true
    S.t = 0
    S.arrived = 0
    S.stopFix = ''
    S.posterSeen = S.arrested = S.missedOutlaw = S.pointOutlaw = false
    S.pointed = null
    S.tally = 0
    S.fails = {}
    passengers.setScript((st) => (stations.current === st && run.legsDone === 0 ? { waiting: 3, outlaws: 1, papers: true } : null))
    director.setScript({ riders: 0, after: 1e9, length: 1 }) // no bandits until the lesson is over
    run.setForgiveWrong?.(true)
    // The first station was placed with a random crowd: place it again, in the same spot, with the lesson's crowd.
    const cabS = train.s - TRAIN.cab.z
    const ahead = stations.distanceTo(cabS)
    if (ahead !== null) stations.placeAhead(cabS, ahead)
    gus.skip.textContent = 'Skip lesson'
    gus.skip.classList.remove('hidden')
    S.skipSure = 0
    document.body.classList.add('tut-on')
    enterStep(0)
  }
  // The lesson is over (back in the cab, pulled out, skipped): saved, and the run goes on as normal (bandits and all).
  // Stage 2: the supplies lesson, the run after the driving lesson. The whole run stays easy: no outlaws, no bandits,
  // the tutorial's top speed; the tender starts part-empty (TUTORIAL.supplies).
  function beginSupplies() {
    setProgram('supplies')
    S.active = true
    S.suppliesTried = true
    S.suppliesSaved = false
    S.t = 0
    S.arrived = 0
    S.stopFix = ''
    S.fails = {}
    passengers.setScript(() => ({ waiting: TS.waiting, outlaws: 0 })) // every stop of this run: honest folk who board by themselves
    director.setScript({ riders: 0, after: 1e9, length: 1 }) // no bandits this run
    train.setSpeedCap?.(P.speedCap)
    const cabS = train.s - TRAIN.cab.z
    const ahead = stations.distanceTo(cabS)
    if (ahead !== null) stations.placeAhead(cabS, ahead)
    sim.tank = Math.min(sim.tank, TS.tank)
    sim.coal = Math.min(sim.coal, TS.coal)
    gus.skip.textContent = 'Skip lesson'
    gus.skip.classList.remove('hidden')
    S.skipSure = 0
    document.body.classList.add('tut-on')
    enterStep(0)
  }
  // Stage 4: the bandit lesson. chained: straight after the inspection lesson, in the same run (armed at once: the
  // attack comes `BL.after` m of running later, so never at the platform).
  function beginBandits() {
    setProgram('bandits')
    S.active = true
    S.banditTried = true
    S.t = 0
    S.fails = {}
    S.attDone = false
    S.lassoEasy = false
    Object.assign(A, { on: false, t: 0, helpT: BL.give, down: 0, mine: 0, thrown: 0, misses: 0, catchT: -9, blank: false })
    director.setScript({ riders: BL.riders, after: BL.after, length: BL.length })
    director.armScript(true)
    combat.damageScale = T.damage
    lasso.setLocked(false)
    gus.skip.textContent = 'Skip lesson'
    gus.skip.classList.remove('hidden')
    S.skipSure = 0
    document.body.classList.add('tut-on')
    enterStep(0)
  }
  // A later lesson is over (finished, the run ended, or Skip lesson): saved, and the run goes on as normal. The inspection
  // lesson leads straight into the bandit lesson when that one is still to come.
  function completeLesson(said) {
    if (!S.active || S.program === 'drive') return
    const prog = S.program
    saves.act({ kind: 'lesson', bit: ONBOARD.lessons[prog] })
    if (prog === 'inspect' && S.arrested) learn(B.arrest)
    finish()
    run.setForgiveWrong?.(false)
    gus.skip.textContent = 'Skip tutorial'
    if (said === undefined) said = prog === 'inspect' ? 'iDone' : prog === 'bandits' ? 'bDone' : ''
    if (said) gus.say(said)
    if (prog === 'inspect' && said !== 'lessonSkipped' && run.legsDone < run.legs && !S.banditTried) beginBandits()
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
    gus.clear()
    if (S.program !== 'drive') return void completeLesson(S.program === 'inspect' ? 'lessonSkipped' : S.program === 'bandits' ? 'bSkipped' : 'sSkipped')
    saves.act({ kind: 'skip' })
    finish()
    gus.say('skipped')
  })

  // --- Events from the rest of the game ---
  engineSim.on('shovel', (result) => {
    if (!S.active) return
    if (result === 'empty') return void fix('fixNoCoal', true)
    if (result === 'wasted') {
      if (!sim.burst) fix('fixDoorShut', true)
      return
    }
    S.scoops++
    chipPlus.classList.remove('pop')
    void chipPlus.offsetWidth
    chipPlus.classList.add('pop')
    const th = cab.lastThrow
    if (result === 'clean') gus.say('scoopGood')
    else if (th.charge < th.w0) fix('fixEarly', true)
    else if (th.charge > th.w1) fix('fixLate', true)
    else gus.say('scoopOk')
  })
  engineSim.on('burst', () => S.active && fix('fixBurst'))
  stations.onStop((r) => {
    if (!S.active) return
    if (r.kind === 'smooth') {
      gus.say('stopSmooth')
      learn(B.stop)
    } else if (r.kind === 'overshoot') {
      S.stopFix = 'overshoot'
      fix('fixOvershoot', true)
    } else {
      S.stopFix = 'short'
      fix('fixShort', true)
    }
  })
  stations.onArrive(() => {
    if (!S.active) return
    S.arrived++
    S.stopFix = ''
    if (S.program !== 'drive') return void jumpTo(S.program === 'supplies' ? 'sOff' : 'stepOff')
    if (run.legsDone >= run.legs) gus.say('arrive')
    else jumpTo('board')
  })
  stations.onDepart(() => {
    if (!S.active) return
    if (S.program === 'inspect') return void completeLesson() // pulled out: the lesson is over either way
    if (S.program === 'bandits') return
    if (S.program === 'supplies') {
      // Pulled out without filling up: the lesson was seen; on to the end of the line.
      if (S.i < idx('sBack')) {
        saveSupplies()
        jumpTo('sEnd')
      }
      return
    }
    if (run.legsDone === 1) jumpTo('goAgain')
  })
  run.onBounty(() => {
    if (!S.active || S.program !== 'inspect') return
    S.arrested = true
    gus.say('arrested')
  })
  run.onWrongArrest?.(() => {
    if (!S.active || S.program !== 'inspect') return
    fix('fixWrongArrest', true)
    if ((S.fails.fixWrongArrest ?? 0) >= 2) S.pointOutlaw = true
  })
  director.onWarn(() => {
    if (!S.active || S.program !== 'bandits') return
    A.on = true
    A.t = 0
    A.helpT = BL.give
    timescale.slow(0.35, 2.2) // a moment to read what to do
    jumpTo('outCab')
  })
  director.onEnd((beaten) => {
    if (!S.active || S.program !== 'bandits' || !A.on) return
    A.on = false
    S.attDone = true
    if (beaten) gus.say('beaten')
    jumpTo('end1')
  })
  riders.onDown(() => {
    if (!S.active || S.program !== 'bandits' || !A.on) return
    A.down++
    if (!S.gusDowning) {
      A.mine++
      if (A.t - A.catchT < 4) {
        learn(B.lasso)
        gus.say('lassoGood')
      }
    }
  })
  lasso.onThrow?.((what, kind) => {
    if (!S.active || S.program !== 'bandits' || !A.on) return
    if (what === 'short') {
      A.misses++
      fix('fixShort_lasso', true)
    } else if (what === 'throw') {
      A.thrown++
      A.blank = !kind
      if (kind === 'rider') A.catchT = A.t
      else if (!kind) {
        A.misses++
        fix('fixNothing', true)
      }
    } else if (what === 'miss' && !A.blank) {
      A.misses++ // (a throw at nothing was already corrected as such)
      fix('fixMiss', true)
    }
  })
  passengers.onBoarded(() => {
    if (S.active && S.program === 'drive' && run.legsDone === 1) S.boarded++
  })

  // --- Driving watch: the needle, the red, the door, a burst, water, coal, leaving the cab, getting hurt. It can
  // put a correction badge over the step's own (S.override). ---
  function watch(dt, step) {
    const inCab = riding.inCab
    const p = sim.pressure
    const id = step.id
    let ov = ''
    // A burst: hammer the leaks.
    if (sim.burst) {
      ov = 'hammer'
      fix('fixBurst')
    }
    // The red.
    if (!ov && p > 0.86 && !sim.burst && inCab) { // (an empty cab vents itself under the red: BOILER.hold)
      S.inRed = true
      fix('fixRed')
      if (inCab) ov = sim.throttleTarget > 0.1 ? 'throttleDown' : !sim.doorOpen ? 'door' : ''
    } else if (S.inRed && p < 0.78) S.inRed = false
    // The coal and first-drive lessons are not interrupted by anything but a burst or the red (one thing at a time).
    if (COAL.has(id) || FIRST.has(id)) {
      S.override = ov
      S.coalMode = false
      return
    }
    // The needle low (outside the coal steps): door, shovel, door.
    const low = p < 0.45 && !sim.burst && sim.coal > 0
    if (low && inCab && !COAL.has(id) && !stations.stopped) S.low += dt // parked at a platform: no need to feed her yet
    else if (!low) S.low = Math.max(0, S.low - dt)
    if (!COAL.has(id) && inCab) {
      if (S.low > 2.4 && !S.coalMode) {
        S.coalMode = true
        fix('fixLow')
      }
      if (S.coalMode && p >= 0.5) {
        S.coalMode = false
        S.low = 0
        gus.say('needleOk')
        if (sim.doorOpen) S.closeDoorT = 6
      }
      if (!ov && S.coalMode) ov = sim.doorOpen ? 'shovel' : 'door'
      if (S.closeDoorT > 0) {
        S.closeDoorT -= dt
        if (!sim.doorOpen) S.closeDoorT = 0
        else if (!ov) ov = 'door'
      }
      // The door left open with no coal going in: the heat runs out.
      if (!ov && sim.doorOpen && sim.doorOpenFor > BOILER.doorGrace && p < Z.green && !S.coalMode) {
        fix('fixDoorOpen')
        ov = 'door'
      }
      // Water.
      if (!ov && sim.water < 0.3 && !sim.valveOpen && sim.tank > 0) {
        fix('fixWater')
        ov = 'valve'
      }
    } else if (!inCab) S.coalMode = false
    // Walked out of the cab while she rolls, with nobody driving (not at a stop), or got down short of the platform:
    // back in the cab.
    S.outT = !inCab && !A.on && DRIVING.has(id) && !stations.stopped ? (S.outT ?? 0) + dt : 0
    if (!ov && S.outT > 0 && (speedOf() > 2 || S.outT > 3)) {
      fix('fixLeftCab')
      ov = 'board'
    }
    // Hurt in the fight.
    if (!ov && A.on && combat.health < 40) {
      fix('fixCover')
      ov = 'cover'
    }
    S.override = ov
  }

  // --- The fight (bandit lesson): slow motion after misses, and Gus's safety net ---
  function fight(dt) {
    if (!A.on) return
    A.t += dt
    if (S.lassoEasy && (lasso.state === 'swing' || lasso.state === 'throw')) timescale.slow(0.55, 0.25)
    // Gus drops a rider every few seconds once the player has had their chance (or missed three times).
    if (riders.riding > 0 && A.t > A.helpT) {
      A.helpT = A.t + 8
      gus.say('gusHelp')
      S.gusDowning = true
      riders.down()
      S.gusDowning = false
    }
  }

  // --- The step box, the badge, the glows, the gauge chip, the distance bar ---
  function draw(step, realDt) {
    const touch = document.body.classList.contains('touch-ui')
    // Step box.
    const how = typeof step.how === 'function' ? step.how() : step.how
    const gt = GROUPS[step.g]
    const title = typeof gt === 'function' ? gt() : gt
    const head = S.flash > 0 ? `✓ STEP ${step.g + 1} of ${GROUPS.length}: ${title}` : `STEP ${step.g + 1} of ${GROUPS.length}: ${title}${SUBS[step.g] > 1 ? ` (${SUBI[S.i] + 1}/${SUBS[step.g]})` : ''}`
    const key = head + '|' + how[touch ? 1 : 0]
    if (key !== stepKey) {
      stepKey = key
      stepEl.classList.remove('hidden')
      stepHead.textContent = head
      stepHow.textContent = S.flash > 0 ? 'Done!' : how[touch ? 1 : 0]
      stepBar.style.setProperty('--p', `${Math.round(((step.g + (S.flash > 0 ? 1 : SUBI[S.i] / SUBS[step.g])) / GROUPS.length) * 100)}%`)
    }
    // Badge: a correction first, else the step's own.
    let name = ''
    if (S.flash <= 0) {
      name = S.override || (typeof step.badge === 'function' ? step.badge() : step.badge)
      // Cab controls only make sense from the cab.
      const b = BADGES[name]
      if (b?.cab && !riding.inCab && name !== 'gauge') name = S.override ? name : ''
    }
    // One highlight at a time and no flicker: a new badge must be wanted for a moment, and a shown badge stays at
    // least P.badgeHold s, before it is replaced (a new step replaces it at once).
    S.badgeT += realDt
    if (name !== S.badgeWant) {
      S.badgeWant = name
      S.wantT = 0
    } else S.wantT += realDt
    if (name !== S.badgeShown && (S.badgeNow || !S.badgeShown || (S.wantT >= 0.4 && S.badgeT >= P.badgeHold))) {
      S.badgeShown = name
      S.badgeT = 0
    }
    S.badgeNow = false
    name = S.badgeShown
    S.fixT = Math.max(0, S.fixT - realDt)
    const urgent = S.fixT > 0 || (S.stuckSaid && S.flash <= 0)
    badge.show(name, urgent)
    badge.update()
    // A docked badge already says what to do: the step box keeps only its title line.
    const dockedBadge = !!name && badge.el.classList.contains('docked')
    if (dockedBadge !== S.dockedBadge) {
      S.dockedBadge = dockedBadge
      gus.stack.classList.toggle('has-badge', dockedBadge)
    }
    glowSel(touch && name && BADGES[name]?.dom ? BADGES[name].dom : '')
    // Gauge: the dial glows and the caption chip shows the pressure.
    const wantGauge = S.flash <= 0 && (step.chip || S.coalMode || S.inRed)
    const dial = S.flash <= 0 && (step.id === 'gauge' || S.inRed) // the dial itself glows only when it IS the lesson
    S.pulse += realDt
    cab.setHint(dial ? 0.5 + 0.5 * Math.sin(S.pulse * 6.5) : 0)
    chipSet(wantGauge)
    if (wantGauge) {
      const pc = Math.round(clamp(sim.pressure, 0, 1) * 100)
      if (pc !== chipP) {
        chipP = pc
        chipMark.style.left = `${pc}%`
      }
    }
    // Distance bar into the station: where the train is, where to start braking, the posts.
    const d = step.bar ? distToStop() : null
    const on = d !== null && d < 320 && d > -60
    if (on !== distLast.on) {
      distLast.on = on
      dist.classList.toggle('hidden', !on)
    }
    if (on) {
      const v = speedOf()
      const stopD = (v * v) / (2 * 0.6) + 12 // m it takes to stop from here, braking firmly, plus a margin
      const m = Math.round(d)
      const call = d < -4 ? 'PAST THE POSTS' : sim.throttleTarget > 0.02 && d > 0 ? 'CLOSE THE THROTTLE' : d <= stopD && v > 0.5 ? 'BRAKE NOW!' : v < 0.3 && Math.abs(d) <= 4 ? 'IN THE POSTS' : ''
      const tx = Math.round(clamp(1 - d / 300, 0, 1.06) * 940) / 10
      const bx = Math.round(clamp(1 - stopD / 300, 0, 1) * 940) / 10
      const nm = stations.current?.name ?? ''
      if (nm !== distLast.name) distName.textContent = distLast.name = nm
      if (m !== distLast.m) distM.textContent = `${(distLast.m = m) >= 0 ? m : 0} m`
      if (call !== distLast.call) {
        distCall.textContent = distLast.call = call
        dist.classList.toggle('hot', call === 'BRAKE NOW!' || call === 'PAST THE POSTS')
      }
      if (tx !== distLast.tx) distTrain.style.left = `${(distLast.tx = tx)}%`
      if (bx !== distLast.bx) distBrake.style.left = `${(distLast.bx = bx)}%`
    }
  }

  // --- Never overlap (phones above all): the caption column is placed in the free band between whatever HUD is
  // above it (station panel, chips, the inspection bar...) and the controls below it (cab panel, sticks, pads), and
  // tightened (no gauge chip / face, smaller text, then no step detail line) when the band is short. Checked a few
  // times a second, not every frame. ---
  const AVOID = '.run-shop-info, .run-btn, .echo, .hz-chip, .boss-bar, .insp-bar, .insp-timer, .hud-chips > *, .touch-top > *, .patch-bar, .cab-panel, .touch-cluster > *, .joy-base, .hud-btn.climb, .insp-pad .pad, .las-tool, .las-swing, .las-shove, .cmb-gun, .readout, .keys, .shovel-ring, .prompt'
  const fitS = { t: 0, level: 0, bottom: '' }
  const shown = (e) => {
    if (e.offsetParent === null && getComputedStyle(e).position !== 'fixed') return null
    const cs = getComputedStyle(e)
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return null
    const r = e.getBoundingClientRect()
    return r.width > 2 && r.height > 2 ? r : null
  }
  function fit(realDt) {
    if ((fitS.t -= realDt) > 0) return
    fitS.t = 0.25
    const st = gus.stack
    // The CSS place first (inline style off), then the obstacles around it.
    st.style.bottom = ''
    const cs = getComputedStyle(st)
    // Portrait phones (hud.css): the column is a fixed middle band between the top HUD and the controls and clips what
    // does not fit, so only tighten until the content fits. Elsewhere it is placed by its bottom: find the free band.
    const boxed = cs.top !== 'auto' && cs.bottom !== 'auto'
    for (let level = 0; level <= 3; level++) {
      st.classList.toggle('tight', level >= 1)
      st.classList.toggle('tighter', level >= 2)
      st.classList.toggle('tightest', level >= 3)
      if (boxed) {
        if (st.scrollHeight <= st.clientHeight + 1 || level === 3) break
        continue
      }
      const r = st.getBoundingClientRect()
      const mid = (r.top + r.bottom) / 2
      let top = 4
      let bottom = window.innerHeight - 4
      for (const e of document.querySelectorAll(AVOID)) {
        if (e.closest('.gus-stack')) continue
        const o = shown(e)
        if (!o || o.right <= r.left || o.left >= r.right) continue // not in the column
        if ((o.top + o.bottom) / 2 < mid) top = Math.max(top, o.bottom + 6)
        else bottom = Math.min(bottom, o.top - 6)
      }
      const h = r.height
      if (h <= bottom - top || level === 3) {
        // Stay at the CSS place if it is free, else slide into the band (lowest point first: closest to the thumb).
        const y = Math.min(Math.max(r.bottom, top + h), bottom)
        if (Math.abs(y - r.bottom) > 1) st.style.bottom = `${Math.round(window.innerHeight - y)}px`
        break
      }
    }
  }
  function unfit() {
    gus.stack.style.bottom = ''
    gus.stack.classList.remove('tight', 'tighter', 'tightest', 'has-badge')
    S.dockedBadge = false
  }

  // --- Per frame (cheap comparisons; the DOM changes only when something it shows changes) ---
  function update(dt, realDt) {
    gus.update(realDt)
    if (S.skipSure > 0 && (S.skipSure -= realDt) <= 0) {
      gus.skip.textContent = S.program !== 'drive' ? 'Skip lesson' : 'Skip tutorial'
      gus.skip.classList.remove('sure')
    }
    if (!S.active) {
      // Begin once the save is known and the run is at the depot (a new player: no finished run).
      const ob = saves.progress.onboarding
      if (!S.started && saves.synced && run.atDepot && !ob.done && !run.payoutOpen) {
        if (++S.placed > 20) begin() // a few frames in, once the train's pose is drawn
      } else if (!S.suppliesTried && saves.synced && run.atDepot && ob.done && !((ob.lessons ?? 0) & ONBOARD.lessons.supplies) && !run.payoutOpen) {
        if (++S.placed > 20) beginSupplies() // stage 2: the run after the driving lesson
      } else if (!S.lessonTried && saves.synced && run.atDepot && ob.done && (ob.lessons ?? 0) & ONBOARD.lessons.supplies && !((ob.lessons ?? 0) & ONBOARD.lessons.inspect) && !run.payoutOpen) {
        if (++S.placed > 20) beginInspect() // stage 3: the first run after the driving lesson
      } else if (!S.banditTried && saves.synced && run.atDepot && ob.done && (ob.lessons ?? 0) & ONBOARD.lessons.inspect && !((ob.lessons ?? 0) & ONBOARD.lessons.bandits) && !run.payoutOpen) {
        if (++S.placed > 20) beginBandits() // stage 4: the bandit lesson did not happen last run (skipped, or the run ended first)
      } else S.placed = 0
      return
    }
    S.t += dt
    const speed = speedOf()
    // Facts the steps read.
    if (S.program !== 'drive' && (run.legsDone >= run.legs || run.payoutOpen)) return void completeLesson('') // the run is over: never left hanging
    if (S.program === 'drive' && !S.rolled && riding.inCab && run.legsDone === 0 && speed > 2) {
      S.rolled = true
      learn(B.throttle)
      gus.say('rolling')
    }
    const d = distToStop()
    const near = d !== null && d > 0 && d < 300 && speed > 2 && !stations.stopped
    if (near && run.legsDone === 0 && !S.approach) {
      S.approach = true
      if (S.i < idx('thrClose')) jumpTo('thrClose')
    }
    if (near && run.legsDone === 1 && !S.approach2) {
      S.approach2 = true
      if (S.i < idx('thrClose2')) jumpTo('thrClose2')
    }

    let step = STEPS[S.i]
    if (S.flash > 0) {
      S.flash -= realDt
      if (S.flash <= 0 && S.i < STEPS.length - 1) {
        step.leave?.()
        enterStep(S.i + 1)
        step = STEPS[S.i]
      } else if (S.flash <= 0 && S.program !== 'drive') return void completeLesson()
    } else {
      S.subT += realDt
      step.tick?.(dt)
      // Each step stays up a little while even if it is done at once: time to read it before the next one.
      // (in a fight there is no time to wait: shorter)
      const fast = S.program === 'bandits' && step.g === 1
      if (S.subT >= (fast ? 1 : P.minStep) && step.done()) {
        S.flash = fast ? 0.8 : P.flash
        stepEl.classList.add('done')
        showMe.classList.add('hidden')
      } else {
        // Stuck: the line again and a harder pulse at 10 s; "Show me" at 15 s.
        if (S.subT > 10 && !S.stuckSaid) {
          S.stuckSaid = true
          if (step.line) {
            gus.forget(step.line)
            gus.say(step.line)
          } else gus.say('stuck')
        }
        if (S.subT > 15 && step.assist && showMe.classList.contains('hidden')) showMe.classList.remove('hidden')
      }
    }
    // The tutorial never runs dry: Gus tops the tender up (once said; it is a lesson, not a coal budget).
    if (S.program === 'drive' && sim.coal < P.coalFloor) {
      sim.coal = Math.max(sim.coal, BOILER.start.coal)
      gus.say('coalTopUp')
    }
    watch(dt, step)
    if (S.program === 'bandits') fight(dt)
    draw(step, realDt)
    fit(realDt)

    // At the inspection table the pads fill the lower screen: lift the captions above them.
    const busy = A.on || inspection.engaged
    if (busy !== S.busy) {
      S.busy = busy
      gus.stack.classList.toggle('mid', busy)
    }
  }

  return {
    update,
    finish,
    begin,
    // The first (driving) lesson: main.js reports its payout as the tutorial's and keeps special events off.
    get active() {
      return S.active && S.program === 'drive'
    },
    // Any lesson running (the driving lesson or a later one).
    get lesson() {
      return S.active ? S.program : ''
    },
    get started() {
      return S.started
    },
    // The payout (main.js): the tip line, then the tutorial's overrides are undone.
    onPayout(tip) {
      if (!S.active || S.program !== 'drive') return
      learn(ONBOARD.mask)
      if (tip > 0) gus.say('tip', { tip })
      finish()
    },
    get state() {
      return { active: S.active, program: S.program, t: +S.t.toFixed(1), step: STEPS[S.i]?.id, group: STEPS[S.i]?.g + 1, subT: +S.subT.toFixed(1), override: S.override, badge: badge.name, fails: { ...S.fails }, seen: S.seen, taught: S.taught, boarded: S.boarded, att: { ...A }, voice: gus.stats }
    },
    // Dev: jump to a step by id.
    dev: { jumpTo, steps: () => STEPS.map((s) => s.id), beginInspect, beginBandits, beginSupplies },
  }
}
