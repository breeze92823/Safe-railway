import { Euler, Matrix4, Vector3 } from 'three'
import { AUDIO, CHARACTER, CREW_SIZE, DISGUISE, INSPECTION, LEDGER, OUTLAWS, PASSENGERS, STATION } from '../config.js'
import { crewSize } from '../crewSize.js'
import { currentRoute } from '../routes.js'
import { onRebase } from '../origin.js'
import { player } from '../player.js'
import { mulberry32 } from '../textures.js'
import { createCrowd } from './crowd.js'
import { makeGus, makeOutlaw, makeSheriff, shareTraits } from './character.js'
import { lineStops, makeDossier } from '../inspect/dossier.js'
import { BONE, makeLook, partsFor } from './look.js'
import { mulAffine, newBones, newPose, partMatrix, poseBones } from './rig.js'

// Passengers. A pooled crowd that waits at stations, queues at the coach doors,
// climbs the step, walks in through the end door and sits on the coach benches;
// at each stop the leaving passengers get off first and walk into the station.
//
// Spaces: a passenger is either on a station (x = v across, z = u along, y up,
// in that station's bent frame) or on a coach (car space of that car), so the
// ones aboard ride the coach's sway exactly and the ones on the platform stay
// put however the floating origin moves. They move on scripted waypoint paths,
// never through physics, so they cannot jam on the deck; a watchdog moves on
// anyone stuck on a waypoint. They never block the player: nothing of theirs
// collides with the player, they stop and wait, step aside into a bench gap
// in the aisle, or shuffle away on the platform, and vanish if the camera ends
// up inside them.
//
// Cost: the closest few (PASSENGERS.lod.full) are full rigs updated every frame
// (face, hands, coat-tail spring, head turning to the player, blinking,
// footsteps); mid ones skip the face and hands; far ones are posed every third
// frame, seated far ones only when they sit. Detail parts shrink away over
// PASSENGERS.lod.band, so nothing pops. All are drawn by crowd.js in five
// instanced draw calls.

const PG = PASSENGERS
const STP = STATION.platform
const SB = STATION.building
const FL = 1.47 // coach floor top (car space)
const HALF = 6.3 // coach body half length
const ROWS = 10
const rowZ = (i) => -5.45 + i * 1.21
const gapZ = (i) => rowZ(i) - 0.62 // standing room in front of bench row i
const SEAT_X = 0.93
const IN = INSPECTION
const BD = CHARACTER.body
export const EYE_Y = BD.hipY + 0.05 + BD.neck + BD.headY + 0.2 // eye height at scale 1 (big heads on short bodies)
const GOALS = ['present', 'hatLift', 'cuffed', 'struggle', 'drag', 'protest', 'cross', 'shake', 'nod', 'hold', 'cower'] // pose channels eased toward p.goal
const slipR = (() => {
  const m = new Matrix4().makeRotationFromEuler(new Euler(0.32, 0, 0.34)).elements
  return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]])
})() // a tugged fake beard hangs off askew
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))

export function createPassengers({ scene, stations, train, riding, camera, sfx, hud, quality }) {
  const rand = mulberry32(4242)
  const crowd = createCrowd(scene, PG.max)
  const coaches = [2, 3] // car indices with seats
  const seats = coaches.map(() => new Int16Array(ROWS * 2).fill(-1)) // row * 2 + (side < 0 ? 0 : 1)

  // --- Pool ---
  const pool = []
  for (let i = 0; i < PG.max; i++) {
    pool.push({
      id: i,
      alive: false,
      idx: -1,
      look: null,
      parts: null,
      pose: newPose(),
      bones: newBones(),
      local: null,
      space: 'st',
      st: null,
      ci: 0,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      maxSpeed: 1.3,
      state: 'off',
      t: 0,
      delay: 0,
      path: [],
      pi: 0,
      then: '',
      seat: null, // { k (coach index into coaches), row, side }
      door: null, // { ci, e, step, key }
      spot: -1,
      lod: 2,
      dist: 999,
      frame: i % 3,
      posed: false,
      hidden: false,
      foot: 0,
      blinkT: 1 + rand() * 4,
      lookT: rand() * 3,
      lookGoal: 0,
      watchT: 8 + rand() * 12,
      stuck: 0,
      best: 1e9,
      aside: null,
      cl: { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, cx: 0, cy: 0, cz: 0, dur: 1, down: false },
      sitFrom: { x: 0, z: 0, yaw: 0 },
      sitTo: { x: 0, y: 0, z: 0, yaw: 0 },
      tail: 0,
      tailV: 0,
      lastYaw: 0,
      waitT: 0,
      asideT: 0,
      talkT: 3 + rand() * 10,
      talkFor: 0,
      greetT: 0,
      limpSide: 1, // a faked limp's current side
      limpStrides: 6,
      squeeze: 0,
      fadeFace: 0,
      fadeMid: 0,
      boarded: false,
      // Inspection (Phase 6).
      dossier: null,
      script: null, // fn(p, dt) while state === 'script' (inspection, arrest)
      goal: Object.fromEntries(GOALS.map((k) => [k, 0])), // pose channels ease toward these
      ctlYaw: null, // head yaw override (rad, body relative), or null
      ctlPitch: 0, // added to the head pitch
      faceYaw: null, // body yaw while standing at the spot, or null (face the track)
      focus: false, // always a full rig (under inspection, being arrested)
      hiHead: false, // drawn by the inspection close-up's own head (its instance is hidden)
      headM: new Float32Array(16), // head part matrix (render space) while hiHead
      beardSlip: 0,
      bagOff: 0, // 1: the bag is on the table
      sheriff: false,
      noYield: false,
      free: false, // scripted off the platform (the arrest leaves by the end steps)
      ticketOut: 0, // 0..1 the ticket shown in the left hand
      cowerDelay: 0, // Phase 7: s before ducking / sitting up (staggered)
      cowerWant: 0,
      alightThen: null,
      yellT: 0,
      extra: null, // extra parts (a revealed outlaw's gun) added by redress()
      hatOff: null, // the hat shot off: { u, v, y, vu, vv, vy, rx, rz, wx, wz, t, landed } (station space)
    })
  }
  const slipPart = { type: 'box', bone: 0, x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0, r: null, slot: 0 }

  const T = { x: 0, y: 0, z: 0, yaw: 0 }
  const tmpL = { u: 0, v: 0 }
  const root = new Matrix4()
  const ry = new Matrix4()
  const sc = new Matrix4()
  const inv = new Matrix4()
  const v3 = new Vector3()
  const w3 = new Vector3()
  const cam = new Vector3()

  function spawn(look) {
    const p = pool.find((q) => !q.alive)
    if (!p) return null
    p.look = look
    p.parts = partsFor(look)
    p.idx = crowd.alloc(p.parts)
    if (p.idx < 0) return null
    crowd.faces.paint(p.idx, look) // the face is painted once, into this slot's atlas cell
    p.alive = true
    p.limpSide = look.face.limp === 'R' ? -1 : 1
    p.limpStrides = DISGUISE.limpSwitch[0] + Math.floor(rand() * (DISGUISE.limpSwitch[1] - DISGUISE.limpSwitch[0] + 1))
    p.local = new Float32Array(p.parts.length * 16)
    p.pose = newPose()
    p.pose.shift = rand() * 6
    p.pose.breath = rand() * 6
    p.maxSpeed = (PG.walkSpeed[0] + rand() * (PG.walkSpeed[1] - PG.walkSpeed[0])) * look.pace
    p.posed = false
    p.hidden = false
    p.path.length = 0
    p.pi = 0
    p.seat = null
    p.door = null
    p.spot = -1
    p.aside = null
    p.boarded = false
    p.speed = 0
    p.state = 'idle'
    p.dossier = look.dossier ?? null
    p.script = null
    for (const k of GOALS) p.goal[k] = 0
    p.ctlYaw = null
    p.ctlPitch = 0
    p.faceYaw = null
    p.focus = false
    p.hiHead = false
    p.beardSlip = 0
    p.bagOff = 0
    p.sheriff = !!look.sheriff
    p.noYield = false
    p.free = false
    p.gus = false
    p.ticketOut = 0
    p.hatOff = null
    p.cowerWant = 0
    p.cowerDelay = 0
    p.alightThen = null
    p.extra = null
    return p
  }
  function kill(p) {
    if (!p.alive) return
    if (p.seat) releaseSeat(p)
    leaveQueue(p)
    leaveIQ(p)
    dropSpot(p)
    crowd.free(p.idx, p.parts)
    p.alive = false
    p.state = 'off'
  }

  // --- Seats ---
  function freeSeats() {
    let n = 0
    for (const s of seats) for (let i = 0; i < s.length; i++) if (s[i] < 0) n++
    return n
  }
  function takeSeat(p, k, nearZ) {
    const s = seats[k]
    let best = -1
    let bd = 1e9
    for (let i = 0; i < s.length; i++) {
      if (s[i] >= 0) continue
      const d = Math.abs(rowZ(i >> 1) - nearZ) + rand() * 9 // mostly near the door they came in by
      if (d < bd) {
        bd = d
        best = i
      }
    }
    if (best < 0) return false
    s[best] = p.id
    p.seat = { k, row: best >> 1, side: best & 1 ? 1 : -1 }
    return true
  }
  function releaseSeat(p) {
    const s = p.seat
    if (!s) return
    const i = s.row * 2 + (s.side < 0 ? 0 : 1)
    if (seats[s.k][i] === p.id) seats[s.k][i] = -1
    p.seat = null
  }

  // --- Station spots: bench seats and standing places on the platform ---
  const spots = []
  for (const u of STATION.benches) for (const du of [-0.45, 0.45]) spots.push({ u: u + du, v: STATION.benchV - 0.02, sit: true })
  for (let u = STP.u0 + 3; u < STP.u1 - 1.5; u += 2.4) {
    for (const v of [3.35, 4.25]) {
      let ok = true
      for (const b of STATION.benches) if (Math.abs(u - b) < 1.4 && v > 3.9) ok = false
      for (const l of STATION.lamps) if (Math.abs(u - l) < 1) ok = false
      if (u > SB.u0 - 0.5 && u < SB.u1 + 0.5 && Math.abs(v - STATION.porch.v) < 0.5) ok = false
      if (u < STP.u0 + 3.6 && v > 4) ok = false // milk cans
      if (u > IN.table.u - 1.2 && u < IN.sheriff.u + 1) ok = false // the inspection post (table, spot, sheriff)
      if (ok) spots.push({ u, v, sit: false })
    }
  }
  const spotUsed = stations.pool.map(() => new Int16Array(spots.length).fill(-1)) // per pooled station
  function freeSpot(p) {
    const used = spotUsed[p.st.id]
    for (let tries = 0; tries < 40; tries++) {
      const i = Math.floor(rand() * spots.length)
      if (used[i] < 0) {
        used[i] = p.id
        p.spot = i
        return spots[i]
      }
    }
    return null
  }
  function dropSpot(p) {
    if (p.spot >= 0 && p.st) spotUsed[p.st.id][p.spot] = -1
    p.spot = -1
  }

  // Round obstacles on the platform (station x = v, z = u).
  const obstacles = []
  for (const u of [SB.u0, SB.u0 + (SB.u1 - SB.u0) / 3, SB.u0 + (2 * (SB.u1 - SB.u0)) / 3, SB.u1]) obstacles.push(STATION.porch.v, u, 0.35)
  for (const u of STATION.lamps) obstacles.push(STATION.benchV + 0.35, u, 0.35)
  for (const u of STATION.benches) for (const du of [-0.7, 0, 0.7]) obstacles.push(STATION.benchV + 0.1, u + du, 0.42)
  obstacles.push(SB.v0 - 0.6, SB.u0 - 2, 0.9, SB.v0 - 0.5, SB.u1 + 2, 0.7, STP.v1 - 0.6, STP.u0 + 2.45, 0.6)
  for (const du of [-0.5, 0, 0.5]) obstacles.push(IN.table.v, IN.table.u + du, 0.4) // the inspection table

  // --- Spaces: root matrices and world positions ---
  function rootOf(p, out) {
    const s = p.look.scale
    if (p.space === 'st') {
      stations.toRender(p.st, p.z, p.x, p.y, T)
      out.makeRotationY(T.yaw + p.yaw)
      sc.makeScale(s, s, s)
      out.multiply(sc)
      out.elements[12] = T.x
      out.elements[13] = T.y
      out.elements[14] = T.z
    } else {
      // Car space (the body's matrix is applied when writing).
      out.makeRotationY(p.yaw)
      sc.makeScale(s, s, s)
      out.multiply(sc)
      out.elements[12] = p.x
      out.elements[13] = p.y
      out.elements[14] = p.z
    }
    return out
  }
  function worldPos(p, y, out) {
    if (p.space === 'st') {
      stations.toRender(p.st, p.z, p.x, p.y + y, T)
      return out.set(T.x, T.y, T.z)
    }
    return out.set(p.x, p.y + y, p.z).applyMatrix4(train.cars[p.ci].body.matrixWorld)
  }
  // Station point -> car space of car ci.
  function stToCar(st, u, v, y, ci, out) {
    stations.toRender(st, u, v, y, T)
    inv.copy(train.cars[ci].body.matrixWorld).invert()
    return out.set(T.x, T.y, T.z).applyMatrix4(inv)
  }
  // Car point -> station (u, v): out.x = v, out.z = u.
  function carToSt(ci, x, y, z, st, out) {
    w3.set(x, y, z).applyMatrix4(train.cars[ci].body.matrixWorld)
    stations.toLocal(st, w3.x, w3.z, tmpL)
    return out.set(tmpL.v, w3.y - st.y, tmpL.u)
  }

  // --- Paths ---
  function go(p, pts, then) {
    p.path.length = 0
    for (let i = 0; i < pts.length; i += 2) p.path.push(pts[i], pts[i + 1])
    p.pi = 0
    p.then = then
    p.state = 'walk'
    p.stuck = 0
    p.best = 1e9
  }

  // The platform-side step of a coach door: { ci, e, step, key, u, v } at the current stop.
  function doorInfo(ci, e, st) {
    const steps = train.cars[ci].def.deck.steps
    let step = null
    for (const s of steps) if (!s.cab && s.side < 0 && Math.sign(s.z) === e) step = s
    if (!step) return null
    carToSt(ci, step.x, step.y, step.z, st, v3)
    return { ci, e, step, key: ci * 2 + (e > 0 ? 1 : 0), u: v3.z, v: v3.x }
  }

  // --- Queues per boarding door ---
  const queues = new Map() // key -> [passenger]
  const lastStart = new Map()
  function joinQueue(p) {
    const k = p.door.key
    if (!queues.has(k)) queues.set(k, [])
    const q = queues.get(k)
    if (!q.includes(p)) q.push(p)
  }
  function leaveQueue(p) {
    if (!p.door) return
    const q = queues.get(p.door.key)
    if (!q) return
    const i = q.indexOf(p)
    if (i >= 0) q.splice(i, 1)
  }
  // Queue slot k for a door, station (x = v, z = u): out from the step, then along the platform.
  function slotOf(door, k, out) {
    const dir = door.u > (STP.u0 + STP.u1) / 2 ? -1 : 1
    if (k <= 2) return out.set(2.4 + k * 0.78, 0, door.u)
    return out.set(3.95, 0, door.u + dir * (k - 2) * PG.queueGap)
  }

  // --- The inspection queue: one line to the inspection spot (INSPECTION) ---
  // Slot 0 is the spot itself; the next stands a step behind, the rest along the platform.
  const iq = []
  function joinIQ(p) {
    if (!iq.includes(p)) iq.push(p)
  }
  function leaveIQ(p) {
    const i = iq.indexOf(p)
    if (i >= 0) iq.splice(i, 1)
    p.noYield = false
  }
  function iqSlot(k, out) {
    if (k === 0) return out.set(IN.spot.v, 0, IN.spot.u)
    return out.set(IN.queue.v, 0, IN.spot.u - (k - 1) * IN.queue.gap)
  }
  // Approaching the spot from the line (behind the table): round the back of the table first.
  const behindTable = (p) => p.z < IN.spot.u - 0.6 && Math.abs(p.x - IN.queue.v) > 0.3
  // From the inspection spot into the station building: along the track side of the
  // table (clear of the line behind it), then in at the door.
  function toBuilding(p) {
    return [2.6, p.z - 0.8, 2.6, SB.door + 2.2, SB.v0 - 0.4, SB.door, SB.v0 + 1.4, SB.door]
  }
  function toIQ(p) {
    dropSpot(p)
    joinIQ(p)
    const k = iq.indexOf(p)
    p.noYield = k === 0
    iqSlot(k, w3)
    if (k <= 1) go(p, [IN.queue.v, IN.spot.u - 0.4, w3.x, w3.z], 'iqueue')
    else go(p, [IN.queue.v, w3.z, w3.x, w3.z], 'iqueue')
  }

  // --- A stop ---
  const stop = { st: null, alighting: 0, boarding: 0, boarded: 0, told: false, timer: 0 }
  const alarm = { on: false }
  const listeners = { leftBehind: [], boarded: [] }

  stations.onArrive((st) => {
    stop.st = st
    stop.told = false
    stop.boarded = 0
    stop.timer = 0
    sfx.play('bell', stations.toRender(st, SB.door, SB.v0 - 0.2, STP.top + 2.8, {}))
    // Leaving passengers first.
    const seated = pool.filter((p) => p.alive && p.state === 'seated' && p.space === 'car')
    let n = Math.min(seated.length, PG.alight[0] + Math.floor(rand() * (PG.alight[1] - PG.alight[0] + 1)))
    if (seated.length > 28) n = Math.max(n, seated.length - 26) // keep room aboard
    stop.alighting = 0
    for (let i = 0; i < n; i++) {
      const p = seated.splice(Math.floor(rand() * seated.length), 1)[0]
      p.state = 'leaveSoon'
      p.delay = 0.4 + i * 0.9 + rand() * 0.6
      stop.alighting++
    }
    // Then the waiting ones, each to a coach with a free seat.
    const doors = [doorInfo(2, -1, st), doorInfo(3, 1, st)]
    const waiting = pool.filter((p) => p.alive && !p.sheriff && p.space === 'st' && p.st === st && (p.state === 'idle' || p.state === 'sitDown' || p.state === 'leftBehind' || (p.state === 'walk' && p.then === 'idle')))
    // Nearest to the inspection spot first, so the line fills front to back.
    waiting.sort((a, b) => Math.abs(a.z - IN.spot.u) - Math.abs(b.z - IN.spot.u))
    stop.boarding = 0
    let order = 0
    for (const p of waiting) {
      // Nearer door, unless its coach is full.
      const near = Math.abs(p.z - doors[0].u) < Math.abs(p.z - doors[1].u) ? 0 : 1
      let k = near
      if (!takeSeat(p, k, doors[k].e * HALF)) {
        k = 1 - near
        if (!takeSeat(p, k, doors[k].e * HALF)) continue
      }
      p.door = doors[k]
      p.state = 'boardSoon'
      p.delay = 0.6 + order++ * 0.45 + rand() * 0.8
      stop.boarding++
    }
  })

  stations.onDepart((st) => {
    for (const p of pool) {
      if (!p.alive) continue
      if (p.space === 'st' && p.st === st && (p.state === 'boardSoon' || p.then === 'queue' || p.state === 'queue' || p.then === 'climbUp' || p.state === 'iqueue' || p.then === 'iqueue' || p.state === 'atSpot')) {
        // Missed the train: wave it off, then wait for the next one.
        const inspected = p.state !== 'iqueue' && p.then !== 'iqueue' && p.state !== 'atSpot' && p.state !== 'boardSoon'
        leaveQueue(p)
        leaveIQ(p)
        releaseSeat(p)
        p.faceYaw = null
        p.then = ''
        if (!inspected) for (const fn of listeners.leftBehind) fn(p)
        p.door = null
        p.state = 'leftBehind'
        p.t = 0
        p.speed = 0
      } else if (p.space === 'car' && p.state === 'leaveSoon') {
        p.state = 'seated' // never got up
      } else if (p.space === 'car' && p.state === 'standUp' && p.then === 'exit') {
        p.then = 'reseat'
      } else if (p.space === 'car' && p.state === 'walk' && p.then === 'climbDown') {
        // Still aboard: back to a seat (their own if it is still free).
        p.door = null
        if (p.seat || takeSeat(p, coaches.indexOf(p.ci), p.z)) toSeat(p)
        else p.state = 'idle'
      }
    }
    stop.st = null
    queues.clear()
    iq.length = 0
  })

  stations.onPlace((st) => {
    for (const p of pool) if (p.alive && p.space === 'st' && p.st === st) kill(p)
    spotUsed[st.id].fill(-1)
    populate(st)
  })

  // A station's crowd: its outlaws first (2-4, all but maybe one in disguise), then
  // honest travellers, some of whom share a trait or two with a poster.
  // Phase 12: the scripted first run asks for one obvious outlaw (a big scar, no disguise) and a few
  // honest passengers who board freely (no papers). `scripted(st)` returns { waiting, outlaws? (default 1), papers? (honest ones go to the table) } or null.
  let scripted = null
  let crowdSeed = 0
  let dailyNow = null // Phase 17a: { stop, kind, seed, name } or null (set by main from the server day)
  function populate(st) {
    const R = crowdSeed ? mulberry32(crowdSeed) : rand // crew run: one seed per stop, so everyone sees (and is judged on) the same crowd
    crowdSeed = 0
    const sc = scripted ? scripted(st) : null
    const [k0, k1] = CREW_SIZE.outlaws[crewSize()] // fewer outlaws for fewer hands (a full crew: OUTLAWS.perStation)
    const k = sc ? (sc.outlaws ?? 1) : k0 + Math.floor(R() * (k1 - k0 + 1)) // the scripted run says how many (the first lesson: none)
    const kinds = DISGUISE.kinds.slice()
    const outlaws = []
    for (let i = 0; i < k; i++) {
      const kind = sc ? 'plain' : i === 0 && R() < OUTLAWS.plain ? 'plain' : kinds.splice(Math.floor(R() * kinds.length), 1)[0]
      let o = makeOutlaw(R, kind)
      for (let tries = 0; sc && !o.face.scar && tries < 40; tries++) o = makeOutlaw(R, kind) // the big scar everyone can see
      outlaws.push(o)
    }
    // Phase 17a: the day's wanted poster waits at its stop (the same outlaw for everyone: seeded by the server day). It replaces the
    // first outlaw, so the crowd's random stream and size stay the same on every screen.
    if (!sc && dailyNow && st.nameIndex === dailyNow.stop && k > 0) {
      const o = makeOutlaw(mulberry32(dailyNow.seed), dailyNow.kind)
      o.outlaw.daily = true
      o.outlaw.name = LEDGER.daily.names[dailyNow.name % LEDGER.daily.names.length]
      o.outlaw.crime = LEDGER.daily.crime
      o.noPapers = false
      outlaws[0] = o
    }
    // Phase 16b: on Routes 3-6 one of a stop's outlaws can be an accomplice (the last one, never the lesson's): a helper whose poster
    // says so, who pays the lowest bounty and stays quiet until the next bandit attack (bandits/reveal.js).
    if (!sc && k > 1 && R() < (OUTLAWS.accomplice[currentRoute().id] ?? 0) * CREW_SIZE.accomplice[crewSize()]) {
      const h = outlaws[outlaws.length - 1]
      h.outlaw.helper = true
      h.outlaw.crime = OUTLAWS.helperCrime
    }
    const n = k + (sc ? sc.waiting : PG.waiting[0] + Math.floor(R() * (PG.waiting[1] - PG.waiting[0] + 1))) // honest travellers on top of the outlaws
    st.outlaws = []
    // The sheriff first (always there), by the inspection table.
    st.sheriff = null
    const sh = spawn(makeSheriff(R))
    if (sh) {
      sh.space = 'st'
      sh.st = st
      sh.x = IN.sheriff.v
      sh.z = IN.sheriff.u
      sh.y = STP.top
      sh.yaw = -Math.PI / 2 - 0.5
      sh.state = 'guard'
      st.sheriff = sh
    }
    const line = { stops: lineStops(st), here: st.name }
    // Outlaws spawn first, so a full pool never leaves a poster without its passenger;
    // where each one waits is random (freeSpot), so they are spread through the crowd.
    const looks = outlaws.slice()
    for (let i = k; i < n; i++) {
      const c = makeLook(R)
      if (sc && !sc.papers) c.noPapers = true // boards without papers (the first lesson); `papers: true` sends them to the table (the inspection lesson)
      looks.push(!sc && R() < OUTLAWS.lookalike ? shareTraits(c, outlaws[Math.floor(R() * k)], R) : c)
    }
    // Papers, answer, bag and nerves (may hand an outlaw a bag, so before dressing).
    for (const look of looks) look.dossier = makeDossier(R, look, line)
    looks.forEach((look, i) => (look.cid = i)) // the same on every screen of a crew (seeded crowd): what a shared decision names
    for (const look of looks) {
      const p = spawn(look)
      if (!p) continue
      if (look.outlaw) st.outlaws.push(look)
      p.space = 'st'
      p.st = st
      const s = freeSpot(p)
      if (!s) {
        kill(p)
        if (look.outlaw) st.outlaws.pop()
        continue
      }
      p.x = s.sit ? s.v - 0.45 : s.v
      p.z = s.u
      p.y = STP.top
      p.yaw = -Math.PI / 2 + (s.sit ? 0 : (rand() - 0.5) * 1.2)
      p.state = 'idle'
      if (s.sit) beginSit(p, s.v, STP.top, s.u, -Math.PI / 2, true)
    }
  }

  // --- Sitting ---
  function beginSit(p, x, y, z, yaw, instant = false) {
    if (instant) {
      p.x = x
      p.z = z
      p.yaw = yaw
      p.pose.sit = 1
      p.state = p.space === 'car' ? 'seated' : 'idle'
      return
    }
    p.sitFrom.x = p.x
    p.sitFrom.z = p.z
    p.sitFrom.yaw = p.yaw
    p.sitTo.x = x
    p.sitTo.y = y
    p.sitTo.z = z
    p.sitTo.yaw = yaw
    p.state = 'sitDown'
    p.t = instant ? 1 : 0
    p.speed = 0
  }
  function beginStand(p, x, z, yaw, then) {
    p.sitFrom.x = p.x
    p.sitFrom.z = p.z
    p.sitFrom.yaw = p.yaw
    p.sitTo.x = x
    p.sitTo.z = z
    p.sitTo.yaw = yaw
    p.state = 'standUp'
    p.then = then
    p.t = 0
  }
  // Walk (car space) to the passenger's seat and sit.
  function toSeat(p) {
    const s = p.seat
    const gz = gapZ(s.row)
    const pts = []
    if (Math.abs(p.x) > 0.3) pts.push(0, Math.abs(p.z) > HALF ? Math.sign(p.z) * (HALF + 0.45) : p.z)
    if (Math.abs(p.z) > HALF - 0.2) pts.push(0, Math.sign(p.z) * (HALF - 0.6))
    pts.push(0, gz, s.side * 0.5, gz)
    go(p, pts, 'sit')
  }

  // Start everyone's journey: a few already aboard.
  for (let i = 0; i < PG.startSeated; i++) {
    const p = spawn(makeLook(rand))
    if (!p) break
    p.space = 'car'
    const k = i % 2
    p.ci = coaches[k]
    if (!takeSeat(p, k, (rand() - 0.5) * 10)) {
      kill(p)
      continue
    }
    p.y = FL
    p.x = p.seat.side * SEAT_X
    p.z = rowZ(p.seat.row) + 0.06
    p.yaw = Math.PI
    beginSit(p, p.x, FL, p.z, Math.PI, true)
  }
  populate(stations.current)

  // --- Behaviour ---
  const rider = { on: false, ci: -1, x: 0, z: 0, stU: 0, stV: 0, onSt: null }

  function updateRider() {
    rider.on = player.riding && riding.mode === 'walk'
    rider.ci = rider.on ? riding.carIndex : -1
    rider.x = riding.x
    rider.z = riding.z
    rider.onSt = null
    if (!player.riding) {
      const st = stations.current
      stations.toLocal(st, player.position.x, player.position.z, tmpL)
      if (tmpL.u > STP.u0 - 3 && tmpL.u < STP.u1 + 3 && Math.abs(tmpL.v) < 12) {
        rider.onSt = st
        rider.stU = tmpL.u
        rider.stV = tmpL.v
      }
    }
  }

  // Player position in p's space (x, z), or null if not near in the same space.
  function playerIn(p) {
    if (p.space === 'car') return rider.ci === p.ci ? (v3.set(rider.x, 0, rider.z), v3) : null
    return rider.onSt === p.st ? (v3.set(rider.stV, 0, rider.stU), v3) : null
  }

  // One step along the path. Returns true when the path is done.
  function walkStep(p, dt) {
    if (p.pi >= p.path.length) return true
    const tx = p.path[p.pi]
    const tz = p.path[p.pi + 1]
    let dx = tx - p.x
    let dz = tz - p.z
    const d = Math.hypot(dx, dz)
    if (d < 0.08) {
      p.pi += 2
      p.stuck = 0
      p.best = 1e9
      return p.pi >= p.path.length
    }
    dx /= d
    dz /= d
    let want = p.maxSpeed * Math.min(1, 0.35 + d * 1.2)

    // Yield to the player: wait if they are in the way, step aside in a coach aisle
    // (not the one stepping up to the inspection spot: the inspector stands right there).
    const pl = p.noYield || iq[0] === p ? null : playerIn(p)
    let yielding = false
    if (p.squeeze > 0) p.squeeze -= dt
    // Squeezing past (the player stood in the way too long): shoulders turned, no waiting.
    const near = pl ? Math.hypot(pl.x - p.x, pl.z - p.z) : 99
    p.pose.aside += ((p.squeeze > 0 && near < 1.1 ? 1 : 0) - p.pose.aside) * Math.min(1, dt * 6)
    if (pl && p.squeeze <= 0) {
      const ox = pl.x - p.x
      const oz = pl.z - p.z
      const pd = Math.hypot(ox, oz)
      const ahead = (ox * dx + oz * dz) / (pd || 1)
      if (p.space === 'car' && pd < PG.yield.aside && Math.abs(p.x) < 0.5 && Math.abs(p.z) < HALF - 0.4 && !p.aside) {
        // Into the nearest bench gap that is not toward the player, on the side away from them.
        const away = Math.sign(p.z - pl.z) || 1
        let best = -1
        for (let i = 0; i < ROWS; i++) {
          if ((gapZ(i) - p.z) * away < -0.15) continue
          if (best < 0 || Math.abs(gapZ(i) - p.z) < Math.abs(gapZ(best) - p.z)) best = i
        }
        if (best < 0) best = away > 0 ? ROWS - 1 : 0
        const side = pl.x > p.x ? -1 : 1
        p.aside = { x: side * 0.78, z: gapZ(best) - 0.08 }
        p.path.splice(p.pi, 0, p.aside.x, p.aside.z, 0, p.aside.z)
        p.state = 'walk'
        return false
      }
      const toAside = p.aside && tx === p.aside.x && tz === p.aside.z
      if (pd < PG.yield.pause && ahead > 0.2 && !toAside) {
        p.waitT += dt
        if (p.space === 'car' && p.waitT > PG.yield.squeeze * 1.6) {
          p.squeeze = 3 // the player stays put in the aisle: squeeze past
          p.waitT = 0
        } else if (p.waitT < 1.2 || p.space === 'car') {
          want = 0
          yielding = true
        } else {
          // Waited long enough: walk round the player instead.
          let px = -dz
          let pz = dx
          if (px * ox + pz * oz > 0) {
            px = -px
            pz = -pz
          }
          dx += px * 1.3
          dz += pz * 1.3
          want = p.maxSpeed * 0.7
          yielding = true
        }
      } else p.waitT = 0
      if (p.space === 'st' && pd < 0.85) {
        // Shuffle away on the platform.
        const k = (0.85 - pd) * 3
        dx -= (ox / (pd || 1)) * k
        dz -= (oz / (pd || 1)) * k
        want = p.maxSpeed
        yielding = true
      }
    }
    // Waiting in a bench gap until the player has gone by.
    if (p.aside && Math.abs(p.x - p.aside.x) < 0.1 && Math.abs(p.z - p.aside.z) < 0.1) {
      p.asideT += dt
      if (pl && near < PG.yield.back && p.asideT < PG.yield.squeeze) {
        want = 0
        yielding = true
      } else {
        if (p.asideT >= PG.yield.squeeze) p.squeeze = 3
        p.aside = null
        p.asideT = 0
      }
    }

    // Steer round the platform's posts, benches and each other.
    if (p.space === 'st') {
      for (let i = 0; i < obstacles.length; i += 3) {
        const ox = p.x - obstacles[i]
        const oz = p.z - obstacles[i + 1]
        const r = obstacles[i + 2] + 0.25
        const od = Math.hypot(ox, oz)
        if (od < r && od > 1e-3) {
          dx += (ox / od) * (r - od) * 3
          dz += (oz / od) * (r - od) * 3
        }
      }
      for (const q of pool) {
        if (q === p || !q.alive || q.space !== 'st' || q.st !== p.st) continue
        const ox = p.x - q.x
        const oz = p.z - q.z
        const od = Math.hypot(ox, oz)
        if (od < 0.55 && od > 1e-3) {
          dx += (ox / od) * (0.55 - od) * 2
          dz += (oz / od) * (0.55 - od) * 2
        }
      }
    }
    const dn = Math.hypot(dx, dz) || 1
    p.speed += (want - p.speed) * Math.min(1, dt * 6)
    p.x += (dx / dn) * p.speed * dt
    p.z += (dz / dn) * p.speed * dt
    if (p.space === 'st' && !p.free) {
      p.x = clamp(p.x, STP.v0 + 0.3, SB.v0 + (Math.abs(p.z - SB.door) < 0.6 ? 2 : -0.15))
      p.z = clamp(p.z, STP.u0 + 0.3, STP.u1 - 0.3)
    }
    if (p.speed > 0.05) p.yaw += wrap(Math.atan2(dx, dz) - p.yaw) * Math.min(1, dt * PG.turnRate)

    // Watchdog: no progress on this waypoint for a while (and not waiting on the player): move on to it.
    if (!yielding) {
      if (d < p.best - 0.05) {
        p.best = d
        p.stuck = 0
      } else p.stuck += dt
      if (p.stuck > PG.watchdog) {
        p.x = tx
        p.z = tz
        p.stuck = 0
      }
    }
    return false
  }

  function arrive(p) {
    const then = p.then
    p.then = ''
    p.speed = 0
    switch (then) {
      case 'idle':
        p.state = 'idle'
        if (p.spot >= 0 && spots[p.spot].sit) beginSit(p, spots[p.spot].v, STP.top, spots[p.spot].u, -Math.PI / 2)
        break
      case 'queue':
        p.state = 'queue'
        break
      case 'iqueue':
        p.state = 'iqueue'
        break
      case 'climbUp':
        startClimb(p, false)
        break
      case 'sit': {
        const s = p.seat
        beginSit(p, s.side * SEAT_X, FL, rowZ(s.row) + 0.06, Math.PI)
        break
      }
      case 'climbDown':
        startClimb(p, true)
        break
      case 'gone':
        kill(p)
        break
      default:
        p.state = 'idle'
    }
  }

  // Climb between the platform and a coach's end platform through the step.
  function startClimb(p, down) {
    const d = p.door
    const st = down ? stations.current : p.st
    const c = p.cl
    const s = d.step
    stToCar(st, d.u, Math.max(STP.v0 + 0.35, d.v + 0.9), STP.top, d.ci, w3)
    const ax = w3.x
    const ay = w3.y
    const az = w3.z
    c.bx = s.x - 0.05
    c.by = s.y
    c.bz = s.z
    c.cx = s.to.x
    c.cy = FL
    c.cz = s.to.z
    if (!down) {
      c.ax = ax
      c.ay = ay
      c.az = az
      p.space = 'car'
      p.ci = d.ci
      p.x = ax
      p.y = ay
      p.z = az
      p.yaw = Math.PI / 2
    } else {
      c.ax = c.cx
      c.ay = c.cy
      c.az = c.cz
      c.cx = ax
      c.cy = ay
      c.cz = az
      p.yaw = -Math.PI / 2
    }
    c.down = down
    c.dur = PG.climbTime
    p.state = 'climb'
    p.t = 0
    p.pose.lead = rand() < 0.5 ? 1 : -1
    lastStart.set(d.key, now)
  }

  function climbTick(p, dt) {
    const c = p.cl
    p.t = Math.min(1, p.t + dt / c.dur)
    const t = p.t
    const k = t < 0.45 ? smooth(t / 0.45) : smooth((t - 0.45) / 0.55)
    const fx = t < 0.45 ? c.ax : c.bx
    const fy = t < 0.45 ? c.ay : c.by
    const fz = t < 0.45 ? c.az : c.bz
    const tx = t < 0.45 ? c.bx : c.cx
    const ty = t < 0.45 ? c.by : c.cy
    const tz = t < 0.45 ? c.bz : c.cz
    p.x = fx + (tx - fx) * k
    p.z = fz + (tz - fz) * k
    // Up: the body rises as the foot plants; down: it drops after the foot.
    const ky = c.down ? k * k : Math.sqrt(k)
    p.y = fy + (ty - fy) * ky
    p.pose.climb = t
    p.pose.grab = Math.min(1, t * 4, (1 - t) * 4)
    p.pose.walk *= 1 - Math.min(1, dt * 8)
    if (t < 1) return
    p.pose.climb = -1
    p.pose.grab = 0
    if (!c.down) {
      // Aboard: through the end door to the seat.
      leaveQueue(p)
      p.boarded = true
      stop.boarded++
      if (listeners.boarded.length) worldPos(p, 1.6, w3)
      for (const fn of listeners.boarded) fn(p, w3) // the fare goes into the cash box (Phase 9)
      toSeat(p)
    } else {
      // On the platform (station space): into the station building.
      const st = stations.current
      carToSt(p.ci, p.x, p.y, p.z, st, w3)
      p.space = 'st'
      p.st = st
      p.x = w3.x
      p.y = STP.top
      p.z = w3.z
      p.yaw = Math.PI / 2
      p.door = null
      stop.alighting = Math.max(0, stop.alighting - 1)
      if (p.alightThen) {
        const fn = p.alightThen
        p.alightThen = null
        p.state = 'idle'
        fn(p)
      } else go(p, [3.3, p.z + (SB.door - p.z) * 0.5, SB.v0 - 0.4, SB.door, SB.v0 + 1.4, SB.door], 'gone')
    }
  }

  let now = 0

  function behave(p, dt) {
    p.t += dt
    switch (p.state) {
      case 'idle':
      case 'seated':
        p.speed = 0
        break
      case 'walk':
        if (walkStep(p, dt)) arrive(p)
        break
      case 'sitDown': {
        p.t = Math.min(1, p.t)
        const k = smooth(Math.min(1, p.t / PG.sitTime))
        p.x = p.sitFrom.x + (p.sitTo.x - p.sitFrom.x) * k
        p.z = p.sitFrom.z + (p.sitTo.z - p.sitFrom.z) * k
        p.yaw = p.sitFrom.yaw + wrap(p.sitTo.yaw - p.sitFrom.yaw) * Math.min(1, k * 1.6)
        p.pose.sit = smooth(Math.min(1, (p.t / PG.sitTime) * 1.2 - 0.2))
        if (p.t >= PG.sitTime || p.t >= 1) {
          p.pose.sit = 1
          p.x = p.sitTo.x
          p.z = p.sitTo.z
          p.yaw = p.sitTo.yaw
          p.state = p.space === 'car' ? 'seated' : 'idle'
          if (p.space === 'car') {
            sfx.play('seat', worldPos(p, 0.5, w3), { rate: 0.55 })
            p.boarded = false
          }
        }
        break
      }
      case 'standUp': {
        const k = smooth(Math.min(1, p.t / PG.sitTime))
        p.pose.sit = 1 - k
        p.x = p.sitFrom.x + (p.sitTo.x - p.sitFrom.x) * k
        p.z = p.sitFrom.z + (p.sitTo.z - p.sitFrom.z) * k
        p.yaw = p.sitFrom.yaw + wrap(p.sitTo.yaw - p.sitFrom.yaw) * k
        if (k >= 1) {
          p.pose.sit = 0
          const then = p.then
          if (then === 'exit') exitCoach(p)
          else if (then === 'reseat') beginSit(p, p.seat.side * SEAT_X, FL, rowZ(p.seat.row) + 0.06, Math.PI)
          else if (then === 'queue') toQueue(p)
          else if (then === 'iqueue') toIQ(p)
          else if (then === 'script' && p.script) p.state = 'script'
          else p.state = 'idle'
        }
        break
      }
      case 'leaveSoon':
        p.delay -= dt
        if (p.delay <= 0) {
          // Stand up into the gap in front of the bench, then out.
          const s = p.seat
          beginStand(p, s.side * 0.5, gapZ(s.row), 0, 'exit')
        }
        break
      case 'boardSoon':
        p.delay -= dt
        // To the inspection line at once (it is away from the doors, so no need to wait for
        // the passengers getting off).
        if (p.delay <= 0 && stations.stopped && p.look.noPapers) toQueue(p) // the scripted first run: no papers
        else if (p.delay <= 0 && stations.stopped) {
          if (p.pose.sit > 0.5) beginStand(p, p.x - 0.42, p.z, -Math.PI / 2, 'iqueue')
          else toIQ(p)
        }
        break
      case 'queue': {
        const q = queues.get(p.door.key)
        const k = q ? q.indexOf(p) : 0
        slotOf(p.door, Math.max(0, k), w3)
        const d = Math.hypot(w3.x - p.x, w3.z - p.z)
        if (d > 0.2) {
          p.path.length = 0
          p.path.push(w3.x, w3.z)
          p.pi = 0
          walkStep(p, dt)
        } else {
          p.speed = 0
          p.yaw += wrap(-Math.PI / 2 - p.yaw) * Math.min(1, dt * 4) // face the train
          // Front of the queue: up the step once the one before is aboard.
          const last = lastStart.get(p.door.key) ?? -99
          let climbing = false
          for (const o of pool) if (o.alive && o.state === 'climb' && o.door && o.door.key === p.door.key) climbing = true
          if (k === 0 && !climbing && now - last > PG.boardGap && stations.stopped) {
            go(p, [STP.v0 + 0.45, p.door.u], 'climbUp')
            p.speed = 0.4
          }
        }
        break
      }
      case 'iqueue':
      case 'atSpot': {
        // In line for inspection: step up a slot as the line moves; the front one
        // waits on the spot for the inspector (inspect/inspection.js takes over).
        const k = iq.indexOf(p)
        if (k < 0) {
          p.state = 'idle'
          break
        }
        iqSlot(k, w3)
        p.noYield = k === 0
        const d = Math.hypot(w3.x - p.x, w3.z - p.z)
        if (d > 0.15) {
          p.state = 'iqueue'
          p.path.length = 0
          if (k === 0 && behindTable(p)) p.path.push(IN.queue.v, IN.spot.u - 0.4)
          else p.path.push(w3.x, w3.z)
          p.pi = 0
          walkStep(p, dt)
        } else {
          p.speed = 0
          p.state = k === 0 ? 'atSpot' : 'iqueue'
          const yaw = k === 0 && p.faceYaw !== null ? p.faceYaw : -Math.PI / 2
          p.yaw += wrap(yaw - p.yaw) * Math.min(1, dt * 4)
        }
        break
      }
      case 'guard': {
        // The sheriff: stands by the table, turned toward whoever is on the spot.
        p.speed = 0
        const front = iq[0]
        const yaw = front && front.state === 'atSpot' ? Math.atan2(front.x - p.x, front.z - p.z) : -Math.PI / 2 - 0.5
        p.yaw += wrap(yaw - p.yaw) * Math.min(1, dt * 2.5)
        break
      }
      case 'script':
        p.script?.(p, dt)
        break
      case 'climb':
        climbTick(p, dt)
        break
      case 'leftBehind':
        p.speed = 0
        p.pose.wave = p.t < 3.5 ? Math.min(1, p.t * 2) : Math.max(0, 1 - (p.t - 3.5) * 2)
        p.yaw += wrap(-Math.PI / 2 - p.yaw) * Math.min(1, dt * 3)
        if (p.t > 4.2) {
          p.pose.wave = 0
          dropSpot(p)
          const s = freeSpot(p)
          if (s) go(p, [s.sit ? s.v - 0.45 : s.v, s.u], 'idle')
          else p.state = 'idle'
        }
        break
    }
  }

  function toQueue(p) {
    dropSpot(p)
    leaveIQ(p)
    joinQueue(p)
    const q = queues.get(p.door.key)
    slotOf(p.door, q.indexOf(p), w3)
    go(p, [w3.x, w3.z], 'queue')
  }

  function exitCoach(p) {
    // Nearest end door of the coach, then down its platform-side step.
    const e = p.z > 0 ? 1 : -1
    const st = stations.current
    p.door = doorInfo(p.ci, e, st)
    releaseSeat(p)
    go(p, [0, p.z, 0, e * (HALF - 0.6), 0, e * (HALF + 0.45), p.door.step.to.x, p.door.step.to.z], 'climbDown')
  }

  // --- Idle life: looks, blinks, the pocket watch, springs ---
  function life(p, dt, full) {
    const pose = p.pose
    pose.breath += dt * (1.6 + p.speed)
    pose.shift += dt * 0.55
    // Walk cycle from the distance covered.
    const moving = p.speed > 0.05 && (p.state === 'walk' || p.state === 'queue' || p.state === 'iqueue' || p.state === 'script')
    pose.walk += ((moving ? Math.min(1, p.speed / 0.9) : 0) - pose.walk) * Math.min(1, dt * 7)
    const stride = CHARACTER.body.stride * p.look.scale
    const before = Math.floor(pose.phase / Math.PI)
    pose.phase += (p.speed * dt * Math.PI) / stride
    if (Math.floor(pose.phase / Math.PI) !== before) {
      if (pose.walk > 0.3 && full && p.dist < PG.step.range) {
        const metal = p.space === 'car' && Math.abs(p.z) > HALF
        sfx.play(metal ? 'pstep_metal' : 'pstep_wood', worldPos(p, 0, w3), { gain: p.look.items.heavyBoots ? 1.15 : 0.8 })
      }
      // A faked limp forgets which leg it was after a few strides.
      if (p.look.limpSwitch && pose.walk > 0.3 && --p.limpStrides <= 0) {
        p.limpSide = -p.limpSide
        p.limpStrides = DISGUISE.limpSwitch[0] + Math.floor(rand() * (DISGUISE.limpSwitch[1] - DISGUISE.limpSwitch[0] + 1))
      }
    }
    const limpGoal = p.look.face.limp ? p.limpSide * (p.look.limpSwitch ? 1 : 0.85) : 0
    pose.limp += (limpGoal - pose.limp) * Math.min(1, dt * 2.5)
    // Talking: idle chatter now and then; full rigs greet a player who walks up.
    const TK = PG.talk
    p.talkT -= dt
    p.greetT -= dt
    if (p.talkFor <= 0 && p.talkT <= 0 && (p.state === 'idle' || p.state === 'seated' || p.state === 'queue')) {
      p.talkFor = TK.time[0] + rand() * (TK.time[1] - TK.time[0])
      p.talkT = TK.every[0] + rand() * (TK.every[1] - TK.every[0])
    }
    if (full && p.greetT <= 0 && p.dist < TK.greet && pose.walk < 0.3) {
      p.talkFor = Math.max(p.talkFor, 1.3)
      p.greetT = TK.greetGap
    }
    p.talkFor -= dt
    const talking = p.talkFor > 0 ? 0.55 + 0.45 * Math.sin(pose.breath * 7.3 + p.id) * Math.sin(pose.breath * 3.1) : 0
    pose.talk += (Math.max(0, talking) - pose.talk) * Math.min(1, dt * 14)
    // Head: look at the player when close (full rigs), else look around now and then.
    p.lookT -= dt
    if (p.lookT <= 0) {
      p.lookT = 1.5 + rand() * 3.5
      p.lookGoal = (rand() - 0.5) * (pose.sit > 0.5 ? 1.4 : 1.0)
    }
    let goal = pose.walk > 0.5 ? 0 : p.lookGoal
    let pitch = 0
    if (p.ctlYaw !== null) goal = p.ctlYaw
    else if (full && p.dist < PG.look.range) {
      worldPos(p, EYE_Y * p.look.scale, w3)
      const dx = cam.x - w3.x
      const dz = cam.z - w3.z
      const bodyYaw = p.space === 'st' ? (stations.toRender(p.st, p.z, p.x, 0, T), T.yaw + p.yaw) : train.cars[p.ci].yaw + p.yaw
      goal = clamp(wrap(Math.atan2(dx, dz) - bodyYaw), -PG.look.max, PG.look.max)
      pitch = clamp(-Math.atan2(cam.y - w3.y, Math.hypot(dx, dz)), -0.5, 0.4)
    }
    pitch += p.ctlPitch
    pose.lookYaw += (goal - pose.lookYaw) * Math.min(1, dt * 4)
    pose.lookPitch += (pitch - pose.lookPitch) * Math.min(1, dt * 4)
    // Inspection channels ease toward their goals (cuffs snap faster than a huff).
    pose.tick += dt
    const g = p.goal
    // An attack (Phase 7): those seated aboard duck below the windows and cower, yelling
    // now and then; they sit up again once it has been quiet a while.
    if (p.space === 'car' && !p.script) {
      const want = alarm.on && (p.state === 'seated' || p.state === 'sitDown') ? 1 : 0
      if (want !== p.cowerWant) {
        p.cowerWant = want
        p.cowerDelay = want ? rand() * 0.9 : rand() * 1.5
      }
      if (p.cowerDelay > 0) p.cowerDelay -= dt
      else g.cower = p.cowerWant
      if (pose.cower > 0.5 && alarm.on) {
        p.yellT -= dt
        if (p.yellT <= 0) {
          p.yellT = 3 + rand() * 7
          if (p.dist < 18) sfx.play('cower', worldPos(p, 1.2, w3), { rate: p.look.female ? 1.25 : 0.95 })
        }
      }
    } else if (p.goal.cower && !alarm.on) p.goal.cower = 0
    for (let i = 0; i < GOALS.length; i++) {
      const k = GOALS[i]
      const before = pose[k]
      pose[k] += clamp(g[k] - pose[k], -dt * 4, dt * 4)
      if (before !== pose[k]) p.posed = false // a far seated passenger still redraws while it changes
    }
    // Blink.
    p.blinkT -= dt
    if (p.blinkT <= 0) {
      p.blinkT = 2 + rand() * 4.5
      pose.blink = 1
    }
    pose.blink = Math.max(0, pose.blink - dt * 8)
    // Pocket watch while standing about.
    if (p.look.watch && p.state === 'idle' && pose.sit < 0.1) {
      p.watchT -= dt
      if (p.watchT < 0) pose.watch = Math.min(1, pose.watch + dt * 3)
      if (p.watchT < -2.6) p.watchT = 10 + rand() * 14
    }
    if (p.watchT >= 0 || p.state !== 'idle') pose.watch = Math.max(0, pose.watch - dt * 3)
    // Coat tails and hat: springs driven by the turn and the stride.
    const turn = wrap(p.yaw - p.lastYaw) / Math.max(dt, 1e-3)
    p.lastYaw = p.yaw
    const target = pose.walk * (0.14 + 0.06 * Math.sin(pose.phase * 2)) + Math.abs(turn) * 0.04
    p.tailV += ((target - p.tail) * 60 - p.tailV * 9) * dt
    p.tail += p.tailV * dt
    pose.tail = p.tail
    pose.hatBob = pose.walk * 0.008 * Math.abs(Math.sin(pose.phase))
    pose.lean = pose.walk * 0.04
  }

  // --- LOD ---
  let lodTimer = 0
  const nearest = []
  function assignLod() {
    cam.setFromMatrixPosition(camera.matrixWorld)
    nearest.length = 0
    for (const p of pool) {
      if (!p.alive) continue
      p.dist = worldPos(p, 1, w3).distanceTo(cam)
      if (p.focus) continue // always a full rig (below)
      if (p.dist >= PG.lod.near) continue
      // Keep the `full` closest within range (hysteresis: a current full rig counts 1 m closer).
      const d = p.dist - (p.lod === 0 ? 1 : 0)
      if (nearest.length < PG.lod.full) nearest.push(p)
      else {
        let far = 0
        for (let i = 1; i < nearest.length; i++) if (nearest[i].dist > nearest[far].dist) far = i
        if (d < nearest[far].dist) nearest[far] = p
      }
    }
    for (const p of pool) {
      if (!p.alive) continue
      const lod = p.focus || nearest.includes(p) ? 0 : p.dist < PG.lod.mid ? 1 : 2
      if (lod !== p.lod) p.posed = false
      p.lod = lod
    }
  }

  // --- A hat shot off (Phase 6): it flies and spins free, lands on the boards ---
  const hatR = new Matrix4()
  const hatE = new Euler()
  const HAT_G = 14 // m/s^2: a little floaty, so the flip reads
  function hatTick(p, dt) {
    const h = p.hatOff
    if (h.landed >= 1) return
    h.t += dt
    h.vy -= HAT_G * dt
    h.u += h.vu * dt
    h.v += h.vv * dt
    h.y += h.vy * dt
    h.rx += h.wx * dt
    h.rz += h.wz * dt
    const floor = STP.top + 0.05
    if (h.y < floor) {
      h.y = floor
      if (h.vy < -1.5 && h.bounces < 1) {
        h.bounces++
        h.vy *= -0.32
        h.vu *= 0.5
        h.vv *= 0.5
        h.wx *= 0.4
        h.wz *= 0.4
        h.onLand?.(p, false)
      } else {
        // Settle on its brim (or upside down, whichever is nearer).
        h.vy = h.vu = h.vv = 0
        h.wx = h.wz = 0
        const flip = Math.abs(wrap(h.rx)) > Math.PI / 2 ? Math.PI : 0
        h.rx += (wrap(h.rx - flip) * -1) * Math.min(1, dt * 10)
        h.rz += -wrap(h.rz) * Math.min(1, dt * 10)
        h.landed = Math.min(1, (h.landed ?? 0) + dt * 3)
        if (h.landed >= 1) h.onLand?.(p, true)
      }
    }
    p.posed = false
  }
  function hatBone(p) {
    const h = p.hatOff
    const s = p.look.scale
    stations.toRender(p.st, h.u, h.v, h.y, T)
    hatR.makeRotationFromEuler(hatE.set(h.rx, T.yaw + h.ry, h.rz, 'YXZ'))
    hatR.scale(v3.set(s, s, s))
    const m = hatR.elements
    const hy = p.look.hatY ?? 0.5
    // The hat's middle sits at the hat point: move the bone back down its own up axis.
    m[12] = T.x - m[4] * hy
    m[13] = T.y - m[5] * hy
    m[14] = T.z - m[6] * hy
    p.bones[BONE.hat].copy(hatR)
  }
  // Shoot p's hat off: from its place on the head, away along (du, dv) (station space).
  function shootHat(p, du, dv, onLand) {
    if (p.hatOff || p.look.hat === 'none' || p.space !== 'st') return false
    worldPos(p, 0, w3) // feet (render space)
    v3.setFromMatrixPosition(p.bones[BONE.hat])
    const hy = p.look.hatY ?? 0.5
    const hb = p.bones[BONE.hat].elements
    const hx = v3.x + hb[4] * hy
    const hyW = v3.y + hb[5] * hy
    const hz = v3.z + hb[6] * hy
    stations.toLocal(p.st, hx, hz, tmpL)
    const n = Math.hypot(du, dv) || 1
    const sp = 1.6 + rand() * 0.8
    p.hatOff = { u: tmpL.u, v: tmpL.v, y: hyW - p.st.y, vu: (du / n) * sp + (rand() - 0.5) * 0.6, vv: (dv / n) * sp, vy: 3.6 + rand(), rx: 0, ry: p.yaw, rz: 0, wx: (rand() < 0.5 ? -1 : 1) * (9 + rand() * 5), wz: (rand() - 0.5) * 6, t: 0, landed: 0, bounces: 0, onLand }
    p.posed = false
    return true
  }

  // --- Drawing ---
  let frame = 0
  function draw(p, dt) {
    const pose = p.pose
    // Fades: the face over the near band (full rigs only, easing in and out when the
    // full set changes), hands and the rest over the mid band.
    const faceGoal = p.focus ? 1 : p.lod === 0 ? 1 - smooth((p.dist - (PG.lod.near - PG.lod.band)) / PG.lod.band) : 0
    p.fadeFace += clamp(faceGoal - p.fadeFace, -dt * 2.5, dt * 2.5)
    p.fadeMid = 1 - smooth((p.dist - (PG.lod.mid - PG.lod.band)) / PG.lod.band)
    rootOf(p, root)
    poseBones(pose, root, p.bones, p.look.build)
    if (p.hatOff && p.space === 'st') hatBone(p)
    const arr = p.space === 'st' ? null : p.local
    const parts = p.parts
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      let fade = part.lod === 2 ? p.fadeFace : part.lod === 1 ? p.fadeMid : 1
      let sy = 1
      if (part.tag === 'eye') sy = 1 - pose.blink * 0.85
      else if (part.tag === 'mouth') {
        // The gap opens when they talk. Closed, it is scaled away on every axis: a box
        // flat in one axis only would get NaN normals (and bloom spreads NaN everywhere).
        sy = Math.max(0.05, pose.talk)
        if (pose.talk < 0.05) fade = 0
      }
      else if (part.tag === 'tooth') fade *= smooth((pose.talk - 0.15) / 0.3) // the gold glints only with the mouth open
      else if (part.tag === 'watch') fade *= pose.watch
      else if (part.tag === 'bag' || part.tag === 'cane') fade *= 1 - smooth((pose.sit - 0.35) / 0.35) // set down while sitting
      if (part.tag === 'ticket') fade *= p.ticketOut // held out at the inspection spot
      if (part.tag === 'bag') fade *= (1 - p.bagOff) * (1 - pose.hatHand) // on the inspection table, or set down to hold the hat
      if (part.tag === 'bag' || part.tag === 'cane') fade *= 1 - smooth(Math.max(pose.present, pose.cuffed) * 2) // set down: showing both hands, or cuffed
      const out = arr ?? crowd.arrays[part.type]
      let q = part
      if (part.tag === 'beard' && p.beardSlip > 0) {
        // A tugged fake beard: dropped, slewed and tipped off the chin.
        const k = p.beardSlip
        Object.assign(slipPart, part)
        slipPart.y = part.y - 0.065 * k
        slipPart.x = part.x + 0.03 * k
        slipPart.z = part.z + 0.02 * k
        slipPart.r = k > 0.3 ? slipR : part.r
        q = slipPart
      }
      partMatrix(p.bones[part.bone], q, fade < 0.02 ? 0 : fade, sy, out, arr ? i * 16 : part.slot * 16)
      if (part.type === 'head' && p.hiHead && !arr) {
        // The close-up draws this head with its own sharp face: keep its matrix, hide the instance.
        partMatrix(p.bones[part.bone], part, 1, 1, p.headM, 0)
        out.fill(0, part.slot * 16, part.slot * 16 + 16)
      }
    }
    p.posed = true
  }

  function writeCar(p) {
    const body = train.cars[p.ci].body.matrixWorld
    const parts = p.parts
    for (let i = 0; i < parts.length; i++) mulAffine(body, p.local, i * 16, crowd.arrays[parts[i].type], parts[i].slot * 16)
  }

  // Camera inside (or nearly inside) a passenger: hide them.
  function cameraInside(p) {
    if (p.dist > 2.5) return false
    const head = p.bones[BONE.head].elements
    const chest = p.bones[BONE.spine].elements
    if (p.space === 'car') {
      const body = train.cars[p.ci].body.matrixWorld
      w3.set(head[12], head[13], head[14]).applyMatrix4(body)
      if (w3.distanceTo(cam) < PG.yield.hideCam + 0.1) return true
      w3.set(chest[12], chest[13] + 0.3, chest[14]).applyMatrix4(body)
      return w3.distanceTo(cam) < PG.yield.hideCam + 0.05
    }
    if (Math.hypot(head[12] - cam.x, head[13] + 0.12 - cam.y, head[14] - cam.z) < PG.yield.hideCam + 0.1) return true
    return Math.hypot(chest[12] - cam.x, chest[13] + 0.3 - cam.y, chest[14] - cam.z) < PG.yield.hideCam + 0.05
  }

  // Station passengers are drawn in render space: redraw after the origin moves.
  onRebase(() => {
    for (const p of pool) if (p.space === 'st') p.posed = false
  })

  // Murmur at the waiting crowd.
  const mur = new Vector3()
  let murTimer = 0

  function update(dt) {
    now += dt
    crowd.setQuality(quality() < 0.2 ? 'low' : 'high')
    frame++
    if (stop.st) stop.timer += dt
    updateRider()
    cam.setFromMatrixPosition(camera.matrixWorld)
    lodTimer -= dt
    if (lodTimer <= 0) {
      lodTimer = 0.2
      assignLod()
    }

    for (const p of pool) {
      if (!p.alive) continue
      behave(p, dt)
      if (!p.alive) continue
      if (p.hatOff) hatTick(p, dt)
      const full = p.lod === 0
      life(p, dt, full)
      // Doors open for passengers walking through them.
      if (p.space === 'car' && p.state === 'walk' && Math.abs(p.x) < 1 && Math.abs(Math.abs(p.z) - HALF) < 1.6) riding.doors.hold(p.ci, Math.sign(p.z) * HALF)
    }

    // Pose and write.
    for (const p of pool) {
      if (!p.alive) continue
      const still = p.state === 'seated' || (p.state === 'idle' && p.pose.sit > 0.99)
      const due = p.lod === 0 || p.lod === 1 || (frame + p.frame) % 3 === 0
      const need = !p.posed || (due && !(p.lod === 2 && still))
      if (need) draw(p, p.lod === 2 ? dt * 3 : dt)
      if (p.lod === 0 && cameraInside(p)) {
        crowd.hide(p.parts)
        p.hidden = true
        p.posed = false
        continue
      }
      if (p.hidden) {
        p.hidden = false
        if (!need) draw(p, dt)
      }
      if (p.space === 'car') writeCar(p)
    }
    crowd.touch()
    crowd.faces.flush()

    // Crowd murmur and the all-aboard bell.
    murTimer -= dt
    if (murTimer <= 0) {
      murTimer = 0.25
      const st = stations.current
      let n = 0
      mur.set(0, 0, 0)
      for (const p of pool) {
        if (!p.alive || p.space !== 'st' || p.st !== st) continue
        mur.add(worldPos(p, 1.5, w3))
        n++
      }
      if (n) mur.multiplyScalar(1 / n)
      sfx.murmur(n ? Math.min(1, n * AUDIO.murmur.perPerson) : 0, n ? mur : null)
    }
    if (stop.st && !stop.told && stop.boarded > 0) {
      let pending = false
      for (const p of pool) if (p.alive && (p.state === 'boardSoon' || p.state === 'queue' || p.state === 'climb' || p.then === 'queue' || p.then === 'climbUp' || p.state === 'iqueue' || p.then === 'iqueue' || p.state === 'atSpot' || p.state === 'script')) pending = true
      if (!pending) {
        stop.told = true
        sfx.play('bell', stations.toRender(stop.st, SB.door, SB.v0 - 0.2, STP.top + 2.8, {}))
      }
    }
  }

  return {
    update,
    pool,
    crowd,
    // --- Inspection (inspect/inspection.js, inspect/arrest.js) ---
    get iq() {
      return iq
    },
    get stop() {
      return stop
    },
    // The passenger standing on the inspection spot, or null.
    get front() {
      const p = iq[0]
      return p && p.state === 'atSpot' ? p : null
    },
    onLeftBehind(fn) {
      listeners.leftBehind.push(fn)
    },
    // A passenger has climbed aboard and will take a seat: fn(p, worldPos) (Phase 9: the fare).
    onBoarded(fn) {
      listeners.boarded.push(fn)
    },
    // Passengers riding the train now (leaving ones count until they step off).
    get aboard() {
      let n = 0
      for (const p of pool) if (p.alive && p.space === 'car' && !p.gus) n++
      return n
    },
    // Dossier for a passenger made without one (dev showcase).
    ensureDossier(p) {
      if (!p.dossier) p.dossier = makeDossier(rand, p.look, { stops: lineStops(p.st ?? stations.current), here: (p.st ?? stations.current).name })
      return p.dossier
    },
    // Hand a passenger to a script (fn(p, dt) each frame). keep: they hold their place
    // at the front of the line (the next one waits behind them).
    script(p, fn, keep = false) {
      if (!keep) leaveIQ(p)
      p.script = fn
      p.state = 'script'
      p.speed = 0
    },
    dropFromLine(p) {
      leaveIQ(p)
    },
    // Missed the train (the departure timer ran out): wave it off, wait for the next.
    leftBehind(p) {
      leaveIQ(p)
      leaveQueue(p)
      releaseSeat(p)
      p.door = null
      p.script = null
      p.faceYaw = null
      p.focus = false
      p.state = 'leftBehind'
      p.then = ''
      p.t = 0
      p.speed = 0
      for (const fn of listeners.leftBehind) fn(p)
    },
    // The waiting passenger a crew decision names (look.cid), at the station now.
    byCid(cid) {
      return pool.find((p) => p.alive && p.look?.cid === cid && p.st === stop.st && p.dossier) ?? null
    },
    // Back to the line's front (an inspection left without a decision).
    unscript(p) {
      p.script = null
      if (!iq.includes(p)) iq.unshift(p)
      p.state = 'iqueue'
    },
    // Cleared to board: off to their coach's door (seat reserved on arrival).
    board(p) {
      leaveIQ(p)
      p.script = null
      p.faceYaw = null
      p.focus = false
      if (p.door && p.seat) {
        // The step's place now (the coach may have crept since arrival).
        p.door = doorInfo(p.door.ci, p.door.e, p.st) ?? p.door
        toQueue(p)
      } else go(p, toBuilding(p), 'gone')
    },
    // Walk into the station building and away (refused: a huff; out of the game for now).
    leave(p) {
      leaveIQ(p)
      leaveQueue(p)
      releaseSeat(p)
      p.door = null
      p.script = null
      p.faceYaw = null
      p.focus = false
      go(p, toBuilding(p), 'gone')
    },
    remove(p) {
      kill(p)
    },
    // Walking helpers for scripts: set a path (station space x = v, z = u), step it.
    setPath(p, pts) {
      p.path.length = 0
      for (let i = 0; i < pts.length; i += 2) p.path.push(pts[i], pts[i + 1])
      p.pi = 0
      p.stuck = 0
      p.best = 1e9
    },
    step: (p, dt) => walkStep(p, dt),
    worldPos: (p, y, out) => worldPos(p, y, out),
    // A bone's world position (render space), offset (x, y, z) in the bone's frame.
    bonePos(p, bone, x, y, z, out) {
      out.set(x, y, z).applyMatrix4(p.bones[bone])
      if (p.space === 'car') out.applyMatrix4(train.cars[p.ci].body.matrixWorld)
      return out
    },
    releaseSeat,
    // --- Bandit attacks (Phase 7) ---
    // Duck and cower (on) or sit up again (off).
    setAlarm(on) {
      alarm.on = on
    },
    get alarm() {
      return alarm.on
    },
    // Redress a passenger (the parts change: a disguise thrown off, a gun drawn). The face
    // is repainted into their atlas cell. extra(look) returns parts to add.
    redress(p, look, extra = null) {
      crowd.free(p.idx, p.parts)
      p.look = look
      p.parts = partsFor(look)
      if (extra) for (const q of extra(look)) p.parts.push(q)
      p.idx = crowd.alloc(p.parts)
      crowd.faces.paint(p.idx, look)
      p.local = new Float32Array(p.parts.length * 16)
      p.posed = false
      return p.idx >= 0
    },
    // A coach passenger stands up into the aisle (scripted from then on).
    standAisle(p, fn) {
      releaseSeat(p)
      p.script = fn
      p.goal.cower = 0
      p.pose.cower = 0
      beginStand(p, Math.sign(p.x || 1) * 0.35, p.z - 0.5, Math.PI, 'script')
    },
    // Off the train at the station platform by the nearest end door, then fn(p) once on
    // the platform (station space).
    alight(p, then) {
      p.script = null
      p.alightThen = then
      exitCoach(p)
    },
    get count() {
      return pool.filter((p) => p.alive).length
    },
    get seated() {
      return pool.filter((p) => p.alive && p.state === 'seated').length
    },
    freeSeats,
    // Dev: seat n more passengers (stress test).
    fill(n) {
      for (let i = 0; i < n; i++) {
        const p = spawn(makeLook(rand))
        if (!p) return
        p.space = 'car'
        const k = i % 2
        p.ci = coaches[k]
        if (!takeSeat(p, k, (rand() - 0.5) * 12) && !takeSeat(p, 1 - k, 0)) return kill(p)
        p.ci = coaches[p.seat.k]
        p.y = FL
        beginSit(p, p.seat.side * SEAT_X, FL, rowZ(p.seat.row) + 0.06, Math.PI, true)
      }
    },
    // Phase 12: the scripted first run (onboarding/): fn(st) -> { waiting } for the stations it scripts.
    // Phase 17a: today's wanted poster ({ stop, kind, seed, name } from shared/daily.js dailyFor) or null.
    setDaily(d) {
      dailyNow = d
    },
    setScript(fn) {
      scripted = fn
    },
    // Crew run (Phase 13d): the NEXT station's crowd is rolled from this seed (outlaws, looks, papers).
    reseed(seed) {
      crowdSeed = seed >>> 0 || 1
    },
    // Phase 12: Old Gus, the fireman, in the engine cab (car space of car 0). Scripted forever:
    // tick(p, dt) poses him. Returns the passenger or null (no free slot).
    spawnGus(x, y, z, yaw, tick) {
      const p = spawn(makeGus(rand))
      if (!p) return null
      p.gus = true
      p.space = 'car'
      p.ci = 0
      p.x = x
      p.y = y
      p.z = z
      p.yaw = yaw
      p.script = tick
      p.state = 'script'
      return p
    },
    despawn(p) {
      kill(p)
    },
    // Phase 15: a coach the uncoupler took: everyone in it goes with it and no one boards it (openCoach: a new run).
    closeCoach(ci) {
      const k = coaches.indexOf(ci)
      if (k < 0) return 0
      let n = 0
      for (const p of pool) {
        if (p.alive && p.space === 'car' && p.ci === ci && !p.gus) {
          kill(p)
          n++
        }
      }
      seats[k].fill(32000)
      return n
    },
    openCoach(ci) {
      const k = coaches.indexOf(ci)
      if (k >= 0) seats[k].fill(-1)
    },
    // How many are sitting or standing in car ci right now.
    inCar(ci) {
      let n = 0
      for (const p of pool) if (p.alive && p.space === 'car' && p.ci === ci && !p.gus) n++
      return n
    },
    // Dev: seat a disguised outlaw in coach 1 (to test a reveal). Returns them.
    devSeatOutlaw(kind = 'beard') {
      const p = spawn(makeOutlaw(rand, kind))
      if (!p) return null
      p.space = 'car'
      p.ci = coaches[0]
      if (!takeSeat(p, 0, 0) && !takeSeat(p, 1, 0)) {
        kill(p)
        return null
      }
      p.ci = coaches[p.seat.k]
      p.y = FL
      p.dossier = makeDossier(rand, p.look, { stops: lineStops(stations.current), here: stations.current.name })
      beginSit(p, p.seat.side * SEAT_X, FL, rowZ(p.seat.row) + 0.06, Math.PI, true)
      return p
    },
    // Phase 8: an outlaw bursting in through a coach end door (a jumper who got inside): stands in
    // the aisle there, ready for reveal.intrude() to start the coach fight.
    spawnIntruder(ci, z, yaw) {
      const p = spawn(makeOutlaw(rand, 'plain'))
      if (!p) return null
      p.space = 'car'
      p.ci = ci
      p.x = 0
      p.z = z
      p.y = FL
      p.yaw = yaw
      p.state = 'idle'
      p.seat = null
      p.letThrough = true
      return p
    },
    // Dev: the outlaws alive, with what they wear and where they are.
    outlaws() {
      return pool
        .filter((p) => p.alive && p.look.outlaw)
        .map((p) => ({ name: p.look.outlaw.name, kind: p.look.outlaw.kind, traits: p.look.outlaw.traits, state: p.state, space: p.space, u: +p.z.toFixed(1), v: +p.x.toFixed(1), station: p.st?.name }))
    },
    // Dev: one outlaw of every disguise (and one plain) in a row on the current platform,
    // facing the track, u = -42 + 2.2 i at v = 3.2 (to check every tell up close).
    showcase(seed = 7) {
      const r = mulberry32(seed)
      const st = stations.current
      for (const p of pool) if (p.alive && p.space === 'st' && p.st === st) kill(p)
      spotUsed[st.id].fill(-1)
      const kinds = ['plain', ...DISGUISE.kinds]
      kinds.forEach((kind, i) => {
        const p = spawn(makeOutlaw(r, kind))
        if (!p) return
        p.space = 'st'
        p.st = st
        p.x = 3.2
        p.z = -42 + i * 2.2
        p.y = STP.top
        p.yaw = -Math.PI / 2
        p.state = 'idle'
      })
      return kinds.map((k, i) => `${k} u=${(-42 + i * 2.2).toFixed(1)}`)
    },
    shootHat,
    // The hat back on (dusted off and put on again).
    hatOn(p) {
      p.hatOff = null
      p.posed = false
    },
    // Dev: put an outlaw of this disguise kind ('plain', 'beard', ...; 'honest' for anyone)
    // on the inspection spot, at the front of the line.
    devQueue(kind = 'honest') {
      const st = stations.current
      const look = kind === 'honest' ? makeLook(rand) : makeOutlaw(rand, kind)
      look.dossier = makeDossier(rand, look, { stops: lineStops(st), here: st.name })
      const p = spawn(look)
      if (!p) return null
      p.space = 'st'
      p.st = st
      p.x = IN.spot.v
      p.z = IN.spot.u
      p.y = STP.top
      p.yaw = -Math.PI / 2
      iq.unshift(p)
      p.state = 'iqueue'
      return look.dossier
    },
    // Dev: walk a station passenger (pool index) du m along the platform and back to idle.
    walk(i, du) {
      const p = pool[i]
      if (p?.alive && p.space === 'st') go(p, [p.x, p.z + du], 'idle')
    },
    // Dev: paints the outlaws' coats red (or back), to check the posters against the crowd.
    markOutlaws(on) {
      for (const p of pool) {
        if (!p.alive || !p.look.outlaw) continue
        const torso = p.parts.find((q) => q.tag === 'torso')
        if (torso) crowd.setColor(torso, on ? '#ff2a1a' : torso.color)
      }
    },
    // Dev: a summary of who is doing what.
    states() {
      const out = {}
      for (const p of pool) if (p.alive) out[p.state] = (out[p.state] ?? 0) + 1
      return out
    },
  }
}
