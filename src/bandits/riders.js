import { Euler, Matrix4, Vector3 } from 'three'
import { AUDIO, BANDITS, FALL, HORSE, LASSO, RAGDOLL } from '../config.js'
import { origin, onRebase } from '../origin.js'
import { nearestS, sampleAt } from '../track.js'
import { createRagdolls } from './ragdoll.js'
import { mulberry32 } from '../textures.js'
import { createCrowd } from '../passengers/crowd.js'
import { BONE } from '../passengers/look.js'
import { newBones, newPose, partMatrix, poseBones } from '../passengers/rig.js'
import { banditParts, banditVoice, HEAD_R, makeBandit } from './look.js'
import { HB, gaitFor, horseParts, makeHorse, newHorseBones, newHorsePose, poseHorse } from './horse.js'

// Riders: bandits on horseback (Phase 7).
//
// Track space: each horse lives at (s along the line, d across it; + = right of the
// line), so they follow the curves alongside the train and never need path finding.
// Chase AI per rider: approach out of the desert -> flank (a slot along the train on
// one side, kept spread from the others) -> shoot in bursts at the windows and roofs, or
// at you when you show yourself -> now and then swap sides (always behind the last car,
// never in front of the engine) -> peel off when hurt, regroup, ride back in -> leave
// when the attack ends. They keep pace by speed: a horse tops out at HORSE.top (a short
// burst more), so a fast train leaves them behind and they catch up on grades and when
// it slows. Nobody rides between the rails inside the train's band: lanes clear the cars
// (left) and the telegraph poles (right).
//
// Shot down, a rider tumbles out of the saddle (a comic arc, spins, 2-3 rolls in the
// dust, then lies seeing stars) and is left behind; the riderless horse gallops on a
// while, then veers away (kept as a `loose` horse for Phase 8's lasso and riding).
//
// Drawing: riders and horses share one small crowd (crowd.js: five instanced draws).
// LODs by distance: full rigs close (every part, posed every frame), simpler mid rigs
// (detail parts faded, posed every other frame), and beyond HORSE.lod.impostor a flat
// gallop-cycle impostor (effects.js) in place of the parts. Shooting a horse does
// nothing but a puff of dust: the rider is the target.

const R = BANDITS
const H = HORSE
const TAU = Math.PI * 2
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const COACHES = [2, 3]

export function createRiders({ scene, camera, train, terrain, particles, effects, sfx, quality }) {
  const rand = mulberry32(7007)
  const rr = (a, b) => a + rand() * (b - a)
  const crowd = createCrowd(scene, R.max * 2 + 2)
  const rag = createRagdolls({ terrain, quality })
  const ragM = new Matrix4()
  let target = null // combat/combat.js (the player's side): set with setTarget
  const listeners = { down: [], jumperHit: [], boss: [] }

  // --- Pools ---
  const horses = []
  const riders = []
  for (let i = 0; i < R.max; i++) {
    horses.push({ id: i, alive: false, idx: -1, h: null, parts: null, pose: newHorsePose(), bones: newHorseBones(), s: 0, d: 0, vs: 0, vd: 0, x: 0, y: 0, z: 0, yaw: 0, rider: null, loose: false, t: 0, runT: 0, dist: 999, lod: 0, posed: false, frame: i % 2, prevLeg: new Float32Array(4), gait: { trot: 0, canter: 0, gallop: 0, hz: 0 }, burstT: H.burstTime, snortT: 3, imp: false, fade: 1, wm: false, mode: '', hd: 0, sp: 0, held: '', holdT: 0, ridden: false, stray: false, input: { x: 0, z: 0, burst: false }, goal: { x: 0, z: 0 } })
    riders.push({ id: i, alive: false, idx: -1, look: null, parts: null, pose: newPose(), bones: newBones(), horse: null, state: 'off', t: 0, health: 0, side: 1, slot: 0, lane: 6, swapT: 0, shuffleT: 0, fireT: 0, burst: 0, shotT: 0, aimT: 0, aimAt: 0, toPlayer: false, tp: { ci: 0, x: 0, y: 0, z: 0, kind: '' }, flashT: 0, hat: null, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, spin: 0, spinV: 0, roll: 0, rolls: 0, voice: 1, yellT: 0, tail: 0, tailV: 0, dist: 999, regroupT: 0, mount: true, sitK: 0, spinDown: 0, rag: null, jumper: false, onTrain: false, jci: 0, jx: 0, jy: 0, jz: 0, jyaw: 0, tipped: false, ragT: 0 })
  }

  // --- Helpers ---
  const S = { x: 0, z: 0, heading: 0 }
  const v3 = new Vector3()
  const w3 = new Vector3()
  const cam = new Vector3()
  const root = new Matrix4()
  const tmpM = new Matrix4()
  const sc = new Matrix4()
  const eu = new Euler()
  const carLen = (i) => train.cars[i].def.length
  const engineS = () => train.cars[0].s
  const tailS = () => {
    const n = train.tailIndex
    return train.cars[n].s - carLen(n) / 2
  }
  const laneMin = (side) => (side > 0 ? R.lane.right[0] : -R.lane.left[0])
  const laneMax = (side) => (side > 0 ? R.lane.right[1] : -R.lane.left[1])
  // Slots along one side of the train, as offsets from the engine's centre.
  function freeSlot(r, side) {
    const span = engineS() - tailS()
    let best = 0
    let bestScore = -1
    for (let k = 0; k < 12; k++) {
      const off = -3 - rand() * (span - 2)
      let near = 99
      for (const o of riders) if (o !== r && o.alive && o.mount && o.side === side) near = Math.min(near, Math.abs(o.slot - off))
      if (near > bestScore) {
        bestScore = near
        best = off
      }
      if (near > R.spread) break
    }
    return best
  }

  function place(h) {
    sampleAt(h.s, S)
    const hd = S.heading
    h.x = S.x - origin.x + Math.cos(hd) * h.d
    h.z = S.z - origin.z + Math.sin(hd) * h.d
    h.y = terrain.heightAt(h.x, h.z)
    return hd
  }

  // --- Spawning and recycling ---
  function spawnRider(along, side, out, boss = false) {
    const h = horses.find((q) => !q.alive)
    const r = riders.find((q) => !q.alive)
    if (!h || !r) return null
    h.h = makeHorse(rand)
    // The gang boss's horse is armoured: black, with a red blanket (Phase 16c).
    if (boss) Object.assign(h.h, { coat: '#26262c', mane: '#0e0e10', muzzle: '#101012', blaze: false, socks: [], blanket: '#8a1414' })
    h.parts = horseParts(h.h)
    h.idx = crowd.alloc(h.parts)
    if (h.idx < 0) return null
    r.look = makeBandit(rand)
    if (boss) Object.assign(r.look, { coat: '#1c1416', hat: 'wide', hatColor: '#0c0c0e', bandanaColor: '#b01818', scale: Math.max(r.look.scale, 1) * 1.12, bandolier: 2 })
    r.parts = banditParts(r.look)
    r.idx = crowd.alloc(r.parts)
    if (r.idx < 0) {
      crowd.free(h.idx, h.parts)
      return null
    }
    crowd.faces.paint(r.idx, r.look)
    h.alive = true
    h.rider = r
    h.loose = false
    h.wm = false
    h.held = ''
    h.ridden = false
    h.stray = false
    h.mode = ''
    h.s = engineS() + along
    h.d = side * out
    h.vs = Math.max(0, train.speed * 0.9)
    h.vd = 0
    h.t = 0
    h.pose = newHorsePose()
    h.pose.phase = rand()
    h.posed = false
    h.burstT = H.burstTime
    h.snortT = rr(2, 6)
    h.imp = false
    h.fade = 1
    h.yaw = Math.PI - place(h)
    r.alive = true
    r.paid = boss // the $15 for dropping him is paid once (Phase 9); the boss pays through shared/boss.js
    r.boss = boss
    r.horse = h
    r.mount = true
    r.jumper = false
    r.jclose = false
    r.onTrain = false
    r.rag = null
    r.state = 'approach'
    r.t = 0
    r.health = R.health
    r.side = side
    r.lane = rr(Math.abs(laneMin(side)), Math.abs(laneMax(side)))
    r.slot = freeSlot(r, side)
    r.swapT = rr(...R.swapEvery)
    r.shuffleT = rr(6, 10)
    r.fireT = rr(1, 3)
    r.burst = 0
    r.aimT = 0
    r.flashT = 0
    r.hat = null
    r.pose = newPose()
    r.pose.ride = 1
    r.pose.aimHand = side > 0 ? -1 : 1
    r.voice = banditVoice(r.look)
    r.yellT = rr(1, 4)
    r.tail = 0
    r.tailV = 0
    return r
  }
  function freeRider(r) {
    if (!r.alive) return
    if (r.rag) {
      rag.release(r.rag)
      r.rag = null
    }
    crowd.free(r.idx, r.parts)
    r.alive = false
    r.state = 'off'
    if (r.horse && r.horse.rider === r) r.horse.rider = null
    r.horse = null
  }
  function freeHorse(h) {
    if (!h.alive) return
    crowd.free(h.idx, h.parts)
    effects.impostor(h.id, false)
    h.alive = false
    h.wm = false
    h.ridden = false
    h.held = ''
    if (h.rider) h.rider.horse = null
    h.rider = null
  }

  // A horse with no rider, in world mode (a stray: standing by the track, ridden, held by a rope).
  function spawnStray(x, z, hd) {
    const h = horses.find((q) => !q.alive)
    if (!h) return null
    h.h = makeHorse(rand)
    h.parts = horseParts(h.h)
    h.idx = crowd.alloc(h.parts)
    if (h.idx < 0) return null
    h.alive = true
    h.rider = null
    h.loose = true
    h.wm = true
    h.mode = 'wander'
    h.stray = true
    h.ridden = false
    h.held = ''
    h.hd = hd
    h.sp = 0
    h.vs = h.vd = 0
    h.x = x
    h.z = z
    h.y = terrain.heightAt(x, z)
    h.t = 0
    h.runT = 0
    h.pose = newHorsePose()
    h.pose.phase = rand()
    h.posed = false
    h.imp = false
    h.fade = 1
    h.snortT = rr(2, 6)
    h.yaw = Math.PI - hd
    h.goal.x = x
    h.goal.z = z
    return h
  }
  // World -> track space (a horse leaving world mode keeps galloping along the line).
  function toTrack(h) {
    const n = nearestS(h.x + origin.x, h.z + origin.z)
    sampleAt(n.s, S)
    h.s = n.s
    h.d = (h.x + origin.x - S.x) * Math.cos(S.heading) + (h.z + origin.z - S.z) * Math.sin(S.heading)
    const fx = Math.sin(S.heading)
    const fz = -Math.cos(S.heading)
    const along = h.sp * (Math.sin(h.hd) * fx + -Math.cos(h.hd) * fz)
    h.vs = Math.max(0, along)
    h.vd = h.sp * (Math.sin(h.hd) * Math.cos(S.heading) + -Math.cos(h.hd) * Math.sin(S.heading))
    h.wm = false
    h.mode = ''
  }
  // World mode: ridden (the player's input), held (walks to the rope's end), wander (goes to a point and stands).
  const hdTmp = { x: 0, z: 0 }
  function worldStep(h, dt) {
    const F = FALL.ride
    let top = F.top
    let want = 0 // wanted speed
    let steer = 0
    if (h.mode === 'ridden') {
      const mx = h.input.x
      const mz = h.input.z
      const len = Math.min(1, Math.hypot(mx, mz))
      top = h.input.burst ? F.burst : F.top
      want = len * top
      if (len > 0.12) {
        // Stick relative to the view: heading toward where it points.
        const dh = wrap(Math.atan2(h.goal.x, -h.goal.z) - h.hd)
        steer = clamp(dh * 2.2, -1, 1)
        if (Math.abs(dh) > 2.2) want = Math.min(want, 3) // a turn right round: slow to a walk first
      }
    } else if (h.mode === 'held') {
      const dx = h.goal.x - h.x
      const dz = h.goal.z - h.z
      const d = Math.hypot(dx, dz)
      h.holdT += dt
      want = d < 2.4 ? 0 : Math.min(h.sp, d * 1.4)
      steer = clamp(wrap(Math.atan2(dx, -dz) - h.hd) * 2.4, -1, 1)
      if (h.holdT > 1.2) h.pose.rear = Math.max(h.pose.rear, 0.0)
    } else {
      // wander: head for the goal and stand there
      const dx = h.goal.x - h.x
      const dz = h.goal.z - h.z
      const d = Math.hypot(dx, dz)
      want = d < 3 ? 0 : Math.min(H.gaits.canter, 2 + d * 0.5)
      steer = clamp(wrap(Math.atan2(dx, -dz) - h.hd) * 2.4, -1, 1)
    }
    const a = want > h.sp ? F.accel : h.mode === 'ridden' && want === 0 ? 3.2 : F.brake
    h.sp += clamp(want - h.sp, -a * dt, a * dt)
    if (h.sp < 0.03 && want === 0) h.sp = 0
    h.hd += steer * F.turn * dt * (0.35 + 0.65 * Math.min(1, h.sp / 5))
    hdTmp.x = Math.sin(h.hd)
    hdTmp.z = -Math.cos(h.hd)
    h.x += hdTmp.x * h.sp * dt
    h.z += hdTmp.z * h.sp * dt
    h.y = terrain.heightAt(h.x, h.z)
    h.vs = h.sp
    h.vd = steer * h.sp * 0.3
    return h.hd
  }

  // Track-space rider stays clear of the train band (between its tail and just past the engine).
  function keepClear(h, side) {
    const inBand = h.s > tailS() - 10 && h.s < engineS() + 60
    if (!inBand) return
    const m = h.rider?.jclose ? side * 3.3 : laneMin(side) // a jumper closing in for the leap rides right alongside
    if (side > 0 && h.d < m) {
      h.d = m
      h.vd = Math.max(0, h.vd)
    } else if (side < 0 && h.d > m) {
      h.d = m
      h.vd = Math.min(0, h.vd)
    }
  }

  // --- The chase (mounted riders) ---
  function steer(r, h, dt) {
    const vT = Math.max(0, train.speed)
    const eS = engineS()
    const tS = tailS()
    let sT = eS + r.slot
    let dT = r.side * r.lane
    r.t += dt
    switch (r.state) {
      case 'approach':
        if (Math.abs(h.s - sT) < 10 && Math.abs(h.d - dT) < 3) {
          r.state = 'flank'
          r.t = 0
          if (rand() < 0.6) yell(r)
        }
        break
      case 'flank':
        r.swapT -= dt
        r.shuffleT -= dt
        if (r.shuffleT <= 0) {
          r.shuffleT = rr(6, 11)
          if (!r.jclose) r.slot = freeSlot(r, r.side)
        }
        if (r.swapT <= 0 && r.burst === 0 && !r.jclose) {
          r.state = 'swap'
          r.t = 0
        }
        break
      case 'swap':
        // Drop behind the last car, cross over, ride up the other side.
        sT = tS - 16
        if (h.s < tS - 12 && Math.sign(h.d) === r.side) {
          r.side = -r.side
          r.lane = rr(Math.abs(laneMin(r.side)), Math.abs(laneMax(r.side)))
          r.pose.aimHand = r.side > 0 ? -1 : 1
        }
        dT = r.side * r.lane
        if (Math.sign(h.d) === r.side && Math.abs(h.d - dT) < 2.5) {
          r.slot = freeSlot(r, r.side)
          r.state = 'flank'
          r.swapT = rr(...R.swapEvery)
        } else sT = Math.sign(h.d) === r.side ? tS - 8 : sT
        break
      case 'peel':
        sT = h.s + (vT - 1) * 0.5 - 6
        dT = r.side * R.peel
        r.regroupT -= dt
        if (r.regroupT <= 0) {
          r.state = 'approach'
          r.health = Math.max(r.health, R.hurt)
          r.slot = freeSlot(r, r.side)
        }
        break
      case 'leave':
        sT = h.s - 30
        dT = r.side * 200
        break
    }
    // Desired velocities: match the train plus a pull toward the target.
    let ws = vT + clamp((sT - h.s) * 0.55, -9, 12)
    let wd = clamp((dT - h.d) * 0.7, -12, 12)
    const behind = sT - h.s
    if (behind > 15 && h.burstT > 0) h.burstT -= dt
    else h.burstT = Math.min(H.burstTime, h.burstT + dt * 0.25)
    const cap = behind > 15 && h.burstT > 0 ? H.burst : H.top
    const sideCap = Math.min(Math.abs(wd), cap * 0.75)
    wd = Math.sign(wd) * sideCap
    const along = Math.sqrt(Math.max(0, cap * cap - wd * wd))
    ws = clamp(ws, 0, along)
    const a = H.accel * dt
    h.vs += clamp(ws - h.vs, -a * 1.6, a)
    h.vd += clamp(wd - h.vd, -a * 1.2, a * 1.2)
    h.s += h.vs * dt
    h.d += h.vd * dt
    keepClear(h, Math.sign(h.d) || r.side)
    // Gone when far out or left far behind once leaving.
    if (r.state === 'leave' && (Math.abs(h.d) > 180 || h.s < tS - 220)) {
      freeRider(r)
      freeHorse(h)
    }
  }

  // A riderless horse: gallops on a while, then turns away from the line and slows.
  function loose(h, dt) {
    h.runT -= dt
    const side = Math.sign(h.d) || 1
    let ws = h.vs
    let wd = 0
    if (h.held === 'train') {
      // Roped from the train: paces alongside at the train's speed, in a lane clear of the cars.
      h.holdT -= dt
      ws = Math.max(0, train.speed)
      const cs = train.cars[2].s
      ws += clamp((cs - h.s) * 0.7, -6, 6)
      wd = clamp((side * LASSO.hold.lane - h.d) * 0.9, -6, 6)
      const a = H.accel * dt * 1.6
      h.vs += clamp(ws - h.vs, -a, a)
      h.vd += clamp(wd - h.vd, -a, a)
      h.s += h.vs * dt
      h.d += h.vd * dt
      keepClear(h, side)
      if (h.holdT <= 0) {
        h.held = ''
        h.runT = rr(2, 4)
      }
      return
    }
    if (h.runT > 0) ws = Math.min(H.top * 0.9, Math.max(train.speed * 0.8, h.vs))
    else {
      ws = Math.max(H.gaits.trot, h.vs - dt * 2)
      wd = side * Math.min(10, (-h.runT) * H.loose.veer * 12)
    }
    const a = H.accel * dt
    h.vs += clamp(ws - h.vs, -a, a)
    h.vd += clamp(wd - h.vd, -a, a)
    h.s += h.vs * dt
    h.d += h.vd * dt
    keepClear(h, side)
    if (Math.abs(h.d) > H.loose.fade || (h.dist > 260 && h.s < tailS() - 150)) freeHorse(h)
  }
  // Track space -> world mode, keeping the velocity (so the gallop goes on unbroken).
  function toWorldMode(h) {
    if (h.wm) return
    sampleAt(h.s, S)
    const sh = Math.sin(S.heading)
    const ch = Math.cos(S.heading)
    const vx = sh * h.vs + ch * h.vd
    const vz = -ch * h.vs + sh * h.vd
    h.sp = Math.hypot(vx, vz)
    h.hd = h.sp > 0.5 ? Math.atan2(vx, -vz) : Math.PI - h.yaw
    h.wm = true
  }
  // A fallen player is on the ground: the loose horses calm down and come to stand near.
  function callBack(x, z) {
    let n = 0
    for (const h of horses) {
      if (!h.alive || h.rider || h.ridden) continue
      toWorldMode(h)
      h.mode = 'wander'
      h.stray = true
      h.goal.x = x + (rand() - 0.5) * 14
      h.goal.z = z + (rand() - 0.5) * 14
      n++
    }
    return n
  }

  // --- Hits, falls ---
  function yell(r) {
    if (r.dist < 70) sfx.play('yell', headPos(r, w3), { rate: r.voice })
  }
  function headPos(r, out) {
    return out.setFromMatrixPosition(r.bones[BONE.head]).setY(out.y + HEAD_R(r.look) * 0.5)
  }

  function knockHat(r, dx, dz) {
    if (r.hat || r.look.hat === 'none') return
    const hb = r.bones[BONE.hat].elements
    const hv = r.horse ? r.horse.vs : 0
    sampleAt(r.horse ? r.horse.s : 0, S)
    r.hat = { x: hb[12], y: hb[13] + 0.2, z: hb[14], vx: dx * 2.5 + Math.sin(S.heading) * hv * 0.6, vy: 3.5 + rand() * 1.5, vz: dz * 2.5 - Math.cos(S.heading) * hv * 0.6, rx: 0, rz: 0, wx: (rand() < 0.5 ? -1 : 1) * rr(8, 13), wz: rr(-5, 5), ry: r.yaw, landed: false, t: 0 }
    sfx.play('thwack', w3.set(hb[12], hb[13], hb[14]), { gain: 0.7 })
  }

  function hit(r, head, dir, damage = 1) {
    if (!r.alive) return
    if (!r.mount) {
      if (r.onTrain) for (const fn of listeners.jumperHit) fn(r, head, dir)
      return
    }
    if (r.boss) {
      // The gang boss's health is the shared rules' business (shared/boss.js): this only shows the hit.
      r.flashT = R.hitFlash
      r.pose.flail = 0.4
      sfx.play('bgrunt', headPos(r, w3), { rate: r.voice * 0.8 })
      for (const fn of listeners.boss) fn('hit', r, head, dir, damage)
      return
    }
    r.health -= (head ? R.headShot : 1) * damage // Phase 10: the rifle hits twice as hard
    r.flashT = R.hitFlash
    r.pose.flail = 0.6 // a jolt
    knockHat(r, dir.x, dir.z)
    sfx.play('bgrunt', headPos(r, w3), { rate: r.voice })
    if (r.health <= 0) fall(r, dir)
    else if (r.health <= R.hurt && r.state !== 'peel' && r.state !== 'leave') {
      r.state = 'peel'
      r.regroupT = rr(...R.regroup)
      r.burst = 0
    }
  }

  function fall(r, dir, kick = null) {
    const h = r.horse
    r.mount = false
    r.state = 'tumble'
    r.t = 0
    r.burst = 0
    r.pose.aim = 0
    r.pose.ride = 0
    r.pose.flail = 1
    // Start from the saddle, carried on by the horse, knocked back along the shot.
    v3.setFromMatrixPosition(h.bones[HB.saddle])
    sampleAt(h.s, S)
    const fx = Math.sin(S.heading)
    const fz = -Math.cos(S.heading)
    r.x = v3.x
    r.y = v3.y
    r.z = v3.z
    r.vx = fx * h.vs * 0.55 + dir.x * 3 + Math.cos(S.heading) * h.vd * 0.5
    r.vz = fz * h.vs * 0.55 + dir.z * 3 + Math.sin(S.heading) * h.vd * 0.5
    r.vy = 4.2
    if (kick) {
      r.vx = fx * h.vs * 0.7 + kick.x
      r.vz = fz * h.vs * 0.7 + kick.z
      r.vy = kick.y
    }
    r.yaw = r.yaw ?? 0
    r.spin = 0
    r.spinV = -rr(7, 10) // head over heels backward
    // A real ragdoll when near the camera and the cap allows; else the scripted tumble above.
    r.rag = h.dist < RAGDOLL.range ? rag.launch(r.x, r.y - 0.9, r.z, r.yaw, r.look.scale, r.vx, r.vy, r.vz, r.spinV * 0.55, 0.35) : null
    r.ragT = 0
    r.rolls = Math.floor(rr(R.tumble.rolls[0], R.tumble.rolls[1] + 1))
    r.roll = 0
    h.rider = null
    r.horse = null
    h.loose = true
    h.runT = rr(...H.loose.run)
    h.pose.rear = 1
    if (h.dist < 80) sfx.play('whinny', v3, { rate: h.h.voice })
    for (const fn of listeners.down) fn(r)
  }

  // A ragdoll rider: the verlet body moves him; it settles into the scripted 'down' state.
  function ragTick(r, dt) {
    const b = r.rag
    r.ragT += dt
    rag.step(b, dt)
    rag.hips(b, v3)
    r.x = v3.x
    r.y = v3.y
    r.z = v3.z
    const hit = rag.takeImpact(b)
    if (hit > 3) {
      dust(v3.x, terrain.heightAt(v3.x, v3.z), v3.z, Math.min(6, 2 + Math.floor(hit / 4)))
      sfx.play('ragThud', v3, { gain: Math.min(1, 0.25 + hit * 0.06) })
    } else if (b.speed > 4 && Math.random() < dt * 8) dust(v3.x, terrain.heightAt(v3.x, v3.z), v3.z, 1)
    r.pose.tick += dt
    if (b.settled && r.state === 'tumble') {
      r.state = 'down'
      r.t = 0
      r.pose.flail = 0
      r.pose.splay = 1
      r.pose.protest = 0.35
      r.sitK = 0
      r.ragFrozen = true
    }
    if (r.state === 'down') {
      r.t += dt
      // Lying where the ragdoll came to rest; when he comes round he sits up from a clean pose.
      if (r.t > R.tumble.dazed - 0.1 && r.ragFrozen) toDown(r)
      if (r.dist > R.tumble.despawn && !inView(r.x, r.y, r.z)) freeRider(r)
    }
  }
  // Converts the settled ragdoll into the scripted lying pose (the sit-up animation owns him).
  function toDown(r) {
    const b = r.rag
    rag.matrix(b, ragM)
    const e = ragM.elements
    const s = r.look.scale
    const upx = e[4] / s
    const upz = e[6] / s
    const faceUp = e[9] > 0 // rig +z (his face) points up: on his back
    let hx = upx
    let hz = upz
    if (Math.hypot(hx, hz) < 0.15) {
      hx = -Math.sin(r.yaw)
      hz = -Math.cos(r.yaw)
    }
    r.spinDown = faceUp ? -Math.PI / 2 : Math.PI / 2
    r.yaw = faceUp ? Math.atan2(-hx, -hz) : Math.atan2(hx, hz)
    // Feet mid-point.
    r.x = (b.pos[15] + b.pos[18]) / 2
    r.z = (b.pos[17] + b.pos[20]) / 2
    r.spin = r.spinDown
    rag.release(b)
    r.rag = null
    r.ragFrozen = false
  }

  // Tumbling and lying in the dust (world space).
  function tumble(r, dt) {
    if (r.rag) return ragTick(r, dt)
    r.t += dt
    const T = R.tumble
    const gy = terrain.heightAt(r.x, r.z)
    if (r.state === 'tumble') {
      r.vy -= 18 * dt
      r.x += r.vx * dt
      r.y += r.vy * dt
      r.z += r.vz * dt
      r.spin += r.spinV * dt
      if (r.y <= gy) {
        r.y = gy
        dust(r.x, gy, r.z, 4)
        sfx.play('thud', v3.set(r.x, gy + 0.3, r.z), { gain: Math.min(1, 0.4 + Math.abs(r.vy) * 0.1) })
        if (r.rolls > 0) {
          // Bounce into the next roll.
          r.rolls--
          r.vy = Math.max(1.6, -r.vy * 0.35)
          r.vx *= 0.65
          r.vz *= 0.65
          r.spinV = -Math.hypot(r.vx, r.vz) / 0.45 - 4
        } else {
          r.state = 'down'
          r.t = 0
          r.vx = r.vz = r.vy = 0
          r.pose.flail = 0
          r.pose.splay = 1
          r.pose.protest = 0.35 // arms flopped out
          // Settle on the back (or the front): whichever is nearer.
          r.spinDown = Math.abs(wrap(r.spin + Math.PI / 2)) < Math.PI / 2 ? -Math.PI / 2 : Math.PI / 2
          r.spin = r.spinDown
          r.sitK = 0
        }
      }
    } else {
      // Down: dazed on his back; after a while, sits up in the dust shaking his head.
      const k = r.t > T.dazed ? smooth((r.t - T.dazed) / 0.8) : 0
      r.sitK = k
      r.spin = r.spinDown * (1 - k)
      r.pose.sit = k
      r.pose.protest = 0.35 * (1 - k)
      r.pose.shake = k
      r.y = gy
      if (r.dist > T.despawn && !inView(r.x, r.y, r.z)) freeRider(r)
    }
    r.pose.tick += dt
  }

  function dust(x, y, z, n) {
    const q = quality()
    const k = q < 0.2 ? Math.ceil(n / 2) : n
    for (let i = 0; i < k; i++) particles.emit('dust', x + (rand() - 0.5) * 0.8, y + 0.15, z + (rand() - 0.5) * 0.8, (rand() - 0.5) * 1.5, 0.5 + rand(), (rand() - 0.5) * 1.5, 0.7)
  }
  const fwd = new Vector3()
  function inView(x, y, z) {
    camera.getWorldDirection(fwd)
    v3.set(x - cam.x, y - cam.y, z - cam.z)
    return v3.dot(fwd) > 0 && v3.length() < 200
  }

  // --- Shooting ---
  // Picks a point on the train facing the rider: a window (glass), the panels (wood),
  // the roof edge or the engine and tender (metal). Car space; tp.kind is the material.
  function pickTrainPoint(r) {
    const h = r.horse
    let best = 0
    let bd = 1e9
    for (let i = 0; i < train.cars.length; i++) {
      const d = Math.abs(train.cars[i].s - h.s)
      if (d < bd) {
        bd = d
        best = i
      }
    }
    const tp = r.tp
    tp.ci = best
    const side = Math.sign(h.d) || 1
    const coach = COACHES.includes(best)
    const half = carLen(best) / 2 - 1.2
    tp.z = rr(-half, half)
    if (coach) {
      const k = rand()
      if (k < 0.55) {
        tp.kind = 'glass'
        tp.x = side * 1.47
        tp.y = rr(2.38, 3.02)
      } else if (k < 0.88) {
        tp.kind = 'wood'
        tp.x = side * 1.5
        tp.y = rr(1.55, 2.2)
      } else {
        tp.kind = 'metal'
        tp.x = side * 1.2
        tp.y = 3.85
      }
    } else {
      tp.kind = 'metal'
      tp.x = side * 1.3
      tp.y = rr(1.6, 3)
    }
  }
  const muzzle = new Vector3()
  const aimP = new Vector3()
  const nrm = new Vector3()
  function muzzleOf(r, out) {
    const hand = r.bones[r.pose.aimHand > 0 ? BONE.handR : BONE.handL]
    return out.set(0, -0.36, 0.035).applyMatrix4(hand)
  }
  function shoot(r) {
    const h = r.horse
    muzzleOf(r, muzzle)
    effects.flash(muzzle.x, muzzle.y, muzzle.z, 0.75)
    sfx.play('bshot', muzzle, { gain: r.dist < 80 ? 1 : 0.7 })
    if (r.toPlayer && target) {
      // The player decides (cover, distance) and lands the miss somewhere near them.
      target.takeShot(muzzle, r.dist, aimP)
      effects.tracer(muzzle.x, muzzle.y, muzzle.z, aimP.x, aimP.y, aimP.z)
      return
    }
    const tp = r.tp
    const body = train.cars[tp.ci].body.matrixWorld
    const lz = tp.z + (rand() - 0.5) * 0.8
    const ly = tp.y + (rand() - 0.5) * 0.2
    aimP.set(tp.x, ly, lz).applyMatrix4(body)
    nrm.set(Math.sign(tp.x), 0, 0).transformDirection(body)
    w3.set(tp.x, ly, lz)
    effects.impact(tp.kind, aimP.x, aimP.y, aimP.z, nrm.x, nrm.y, nrm.z, tp.ci, w3)
    effects.tracer(muzzle.x, muzzle.y, muzzle.z, aimP.x, aimP.y, aimP.z)
    void h
  }

  function fight(r, dt) {
    const p = r.pose
    const h = r.horse
    const canShoot = !r.jclose && (r.state === 'flank' || (r.state === 'approach' && Math.abs(h.d) < 25))
    if (canShoot && r.burst === 0) {
      r.fireT -= dt
      if (r.fireT <= 0) {
        r.burst = Math.floor(rr(R.fire.burst[0], R.fire.burst[1] + 1))
        r.aimT = R.fire.aimTime
        r.shotT = 0
        // At you if you are showing yourself within range, else at the train.
        r.toPlayer = !!target && target.visibleFrom(h.x, h.y + 2, h.z, R.fire.range)
        if (!r.toPlayer) pickTrainPoint(r)
      }
    }
    if (!canShoot && r.burst > 0) r.burst = 0
    if (r.burst > 0) {
      p.aim = Math.min(1, p.aim + dt * 5)
      // Aim: at you, or at the chosen point on the train.
      if (r.toPlayer && target) target.chest(aimP)
      else aimP.set(r.tp.x, r.tp.y, r.tp.z).applyMatrix4(train.cars[r.tp.ci].body.matrixWorld)
      v3.setFromMatrixPosition(r.bones[BONE.spine])
      const dx = aimP.x - v3.x
      const dz = aimP.z - v3.z
      p.aimYaw = wrap(Math.atan2(dx, dz) - r.yaw)
      p.aimPitch = clamp(Math.atan2(aimP.y - v3.y - 0.3, Math.hypot(dx, dz)), -0.4, 0.6)
      p.lookYaw = clamp(p.aimYaw * 0.8, -1.2, 1.2)
      r.aimT -= dt
      if (r.aimT <= 0) {
        r.shotT -= dt
        if (r.shotT <= 0) {
          shoot(r)
          r.burst--
          r.shotT = R.fire.gap * rr(0.8, 1.3)
          if (r.burst === 0) r.fireT = rr(...R.fire.every)
        }
      }
    } else {
      p.aim = Math.max(0, p.aim - dt * 2.5)
      p.lookYaw += (0 - p.lookYaw) * Math.min(1, dt * 3)
    }
  }

  // --- Drawing ---
  function horseRoot(h, hd) {
    // Lean into the lateral motion; yaw from the track heading and the lateral speed.
    const delta = Math.atan2(h.vd, Math.max(1.5, h.vs))
    const want = Math.PI - (hd + delta)
    const turn = wrap(want - h.yaw)
    h.yaw += turn * Math.min(1, 0.2 + h.vs * 0.02)
    h.pose.turn = clamp(turn * 6, -1, 1)
    root.makeRotationY(h.yaw)
    root.elements[12] = h.x
    root.elements[13] = h.y
    root.elements[14] = h.z
    return root
  }

  function drawParts(parts, bones, fadeMid, fadeFull, flash, gunHand) {
    const arrays = crowd.arrays
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      let fade = part.lod === 2 ? fadeFull : part.lod === 1 ? fadeMid : 1
      if (part.tag === 'gunL') fade *= gunHand < 0 ? 1 : 0
      else if (part.tag === 'gunR') fade *= gunHand > 0 ? 1 : 0
      else if (part.tag === 'mouth') fade = 0
      partMatrix(bones[part.bone], part, fade < 0.02 ? 0 : fade * (1 + flash * 0.08), 1, arrays[part.type], part.slot * 16)
    }
  }
  // A hit flash: the rider's parts go white for a moment (instance colours).
  function flashColors(r, on) {
    for (const part of r.parts) crowd.setColor(part, on ? '#fff8ec' : part.color)
  }

  // Hat flying off (world space) or lying where it landed.
  const hatR = new Matrix4()
  const hatE = new Euler()
  function hatTick(r, dt) {
    const k = r.hat
    if (!k.landed) {
      k.t += dt
      k.vy -= 14 * dt
      k.x += k.vx * dt
      k.y += k.vy * dt
      k.z += k.vz * dt
      k.rx += k.wx * dt
      k.rz += k.wz * dt
      const gy = terrain.heightAt(k.x, k.z) + 0.05
      if (k.y < gy) {
        k.y = gy
        k.landed = true
        k.rx = Math.abs(wrap(k.rx)) > Math.PI / 2 ? Math.PI : 0
        k.rz = 0
        dust(k.x, gy, k.z, 1)
      }
    }
    const s = r.look.scale
    hatR.makeRotationFromEuler(hatE.set(k.rx, k.ry, k.rz, 'YXZ'))
    hatR.scale(v3.set(s, s, s))
    const m = hatR.elements
    const hy = r.look.hatY ?? 0.5
    m[12] = k.x - m[4] * hy
    m[13] = k.y - m[5] * hy
    m[14] = k.z - m[6] * hy
    r.bones[BONE.hat].copy(hatR)
  }

  function riderRoot(r) {
    const s = r.look.scale
    if (r.mount) {
      // On the saddle.
      root.copy(r.horse.bones[HB.saddle])
      tmpM.makeTranslation(0, 0.03, -0.04)
      root.multiply(tmpM)
      sc.makeScale(s, s, s)
      root.multiply(sc)
      r.yaw = r.horse.yaw
      return root
    }
    if (r.rag) return rag.matrix(r.rag, root)
    if (r.onTrain) {
      // Jumper on the train (car space): rides the swaying body.
      root.copy(train.cars[r.jci].body.matrixWorld)
      tmpM.makeRotationY(r.jyaw)
      tmpM.elements[12] = r.jx
      tmpM.elements[13] = r.jy
      tmpM.elements[14] = r.jz
      root.multiply(tmpM)
      sc.makeScale(s, s, s)
      root.multiply(sc)
      return root
    }
    if (r.state === 'leap' || r.state === 'drop') {
      // Airborne between the saddle and the roof: upright, world space.
      root.makeRotationFromEuler(eu.set(r.spin, r.yaw, 0, 'YXZ'))
      sc.makeScale(s, s, s)
      root.multiply(sc)
      root.elements[12] = r.x
      root.elements[13] = r.y
      root.elements[14] = r.z
      return root
    }
    // Tumbling / down: about the middle of the body (spin = pitch, head over heels).
    root.makeRotationFromEuler(eu.set(r.spin, r.yaw, 0, 'YXZ'))
    sc.makeScale(s, s, s)
    root.multiply(sc)
    tmpM.makeTranslation(0, -0.55, 0)
    if (r.state === 'tumble') root.multiply(tmpM)
    const lift = r.state === 'tumble' ? 0.55 * s : (0.12 - 0.5 * r.sitK) * s
    root.elements[12] = r.x
    root.elements[13] = r.y + lift
    root.elements[14] = r.z
    return root
  }

  // Footfalls: hoof sounds (nearest few horses) and dust.
  const hoofRank = []
  function footfalls(h, rank) {
    const P = h.pose
    for (let i = 0; i < 4; i++) {
      const p = P.legPh[i]
      const prev = h.prevLeg[i]
      h.prevLeg[i] = p
      if (!(p < prev - 0.5)) continue // wrapped: a new stance (hoof down)
      if (P.trot + P.canter + P.gallop < 0.2) continue
      const near = rank < AUDIO.hoofVoices && h.dist < AUDIO.hoofRange
      if (near && (rank === 0 || i % 2 === 0)) {
        sfx.play('hoof', v3.set(h.x, h.y, h.z), { gain: 0.6 + P.gallop * 0.4, rate: 0.9 + P.gallop * 0.1 })
      }
      // Dust: hind feet only, near horses; on Low only the nearest two, every other footfall.
      const low = quality() < 0.2
      if (i >= 2 && h.dist < 70 && (!low || (rank < 2 && i === 2))) {
        particles.emit('dust', h.x + (rand() - 0.5) * 0.5, h.y + 0.1, h.z + (rand() - 0.5) * 0.5, (rand() - 0.5) * 1.2, 0.6 + rand() * 0.6, (rand() - 0.5) * 1.2, 0.5 + P.gallop * 0.4)
      }
    }
  }

  onRebase((dx, dz) => {
    rag.shift(dx, dz)
    for (const h of horses) {
      if (h.alive && h.wm) {
        h.x -= dx
        h.z -= dz
        h.goal.x -= dx
        h.goal.z -= dz
      }
    }
    for (const r of riders) {
      if (!r.alive) continue
      r.x -= dx
      r.z -= dz
      if (r.hat) {
        r.hat.x -= dx
        r.hat.z -= dz
      }
    }
  })

  let frame = 0
  function update(dt) {
    frame++
    // Coarser shapes below High: riders are seldom closer than a few metres (keeps Medium under ~300k triangles).
    crowd.setQuality(quality() < 0.75 ? 'low' : 'high')
    const shadows = quality() >= 0.75 // their shadows only on High (Medium stays under ~300k triangles)
    if (crowd.meshes.box.castShadow !== shadows) {
      crowd.meshes.box.castShadow = shadows
      crowd.meshes.head.castShadow = shadows
    }
    cam.setFromMatrixPosition(camera.matrixWorld)
    const lod = H.lod

    // Horses: movement, gait, pose.
    hoofRank.length = 0
    for (const h of horses) if (h.alive) hoofRank.push(h)
    for (const h of hoofRank) h.dist = Math.hypot(h.x - cam.x, h.y - cam.y, h.z - cam.z)
    hoofRank.sort((a, b) => a.dist - b.dist)
    let rumble = 0
    let nr = 0
    let rx = 0
    let ry = 0
    let rz = 0
    for (let k = 0; k < hoofRank.length; k++) {
      const h = hoofRank[k]
      h.t += dt
      const r = h.rider
      let hd
      if (h.wm) hd = worldStep(h, dt)
      else {
        if (r) (r.script ? r.script(r, h, dt) : steer(r, h, dt)) // Phase 15: the uncoupler and the dynamiter ride a script (events/)
        else loose(h, dt)
        if (!h.alive) continue
        hd = place(h)
      }
      if (h.wm && !h.ridden && h.dist > 420) {
        freeHorse(h)
        continue
      }
      // Gait from ground speed.
      const speed = Math.hypot(h.vs, h.vd)
      gaitFor(speed, h.gait)
      const P = h.pose
      P.trot += (h.gait.trot - P.trot) * Math.min(1, dt * 3)
      P.canter += (h.gait.canter - P.canter) * Math.min(1, dt * 3)
      P.gallop += (h.gait.gallop - P.gallop) * Math.min(1, dt * 3)
      P.phase += h.gait.hz * dt
      P.t += dt
      P.rear = Math.max(0, P.rear - dt * 0.8)
      // Tail and mane springs: streaming back with speed, kicked by the gait.
      const tailGoal = Math.min(1, speed / H.top) * 0.6 + Math.sin(P.phase * TAU) * 0.08 * P.gallop
      P.tailV += ((tailGoal - P.tail) * 40 - P.tailV * 6) * dt
      P.tail += P.tailV * dt
      const maneGoal = Math.min(1, speed / H.top) * 0.4 + Math.sin(P.phase * TAU + 1) * 0.15 * P.gallop
      P.maneV += ((maneGoal - P.mane) * 60 - P.maneV * 7) * dt
      P.mane += P.maneV * dt
      // Snorts now and then.
      h.snortT -= dt
      if (h.snortT <= 0) {
        h.snortT = rr(4, 9)
        if (h.dist < 30) sfx.play('snort', v3.set(h.x, h.y + 1.5, h.z), { rate: h.h.voice })
      }
      // LOD.
      h.lod = h.dist < lod.full ? 0 : h.dist < lod.mid ? 1 : 2
      const imp = h.dist > lod.impostor
      if (imp) {
        let color = null
        if (!h.imp) {
          crowd.hide(h.parts)
          if (r) crowd.hide(r.parts)
          h.imp = true
          color = h.h.coat
        }
        // Flip so the head leads: compare the travel direction with the camera's right.
        const fx = Math.sin(hd)
        const fz = -Math.cos(hd)
        w3.set(h.x - cam.x, 0, h.z - cam.z)
        const flip = fx * -w3.z + fz * w3.x > 0 ? 1 : -1
        effects.impostor(h.id, true, h.x, h.y, h.z, Math.floor(fract(P.phase) * 6), flip, 1, !r, color)
        footfalls(h, k)
        if (r) r.dist = h.dist
      } else {
        if (h.imp) {
          h.imp = false
          h.posed = false
          effects.impostor(h.id, false)
        }
        const due = h.lod === 0 || !h.posed || (frame + h.frame) % 2 === 0
        if (due) {
          poseHorse(P, horseRoot(h, hd), h.bones)
          const fadeMid = 1 - smooth((h.dist - (lod.mid - 12)) / 12)
          const fadeFull = 1 - smooth((h.dist - (lod.full - 8)) / 8)
          drawParts(h.parts, h.bones, fadeMid, fadeFull, 0, 0)
          h.posed = true
        }
        footfalls(h, k)
      }
      if (h.dist < AUDIO.gallop.range) {
        nr++
        rumble += k >= AUDIO.hoofVoices ? 1 : 0.35
        rx += h.x
        ry += h.y
        rz += h.z
      }
    }
    if (nr) sfx.gallop(Math.min(1, rumble / 3), rx / nr, ry / nr + 1, rz / nr, 0.9 + Math.min(0.3, train.speed / 60))
    else sfx.gallop(0)

    // Riders: fighting, tumbling, drawing.
    for (const r of riders) {
      if (!r.alive) continue
      const p = r.pose
      p.tick += dt
      p.breath += dt * 2
      p.blink = Math.max(0, p.blink - dt * 8)
      if (r.mount) {
        const h = r.horse
        r.dist = h.dist
        fight(r, dt)
        p.flail = Math.max(0, p.flail - dt * 3)
        p.lean = 0.08 + h.pose.gallop * 0.18
        // Duster tails flap with the gallop.
        const goal = 0.3 + h.pose.gallop * 0.7 + Math.sin(h.pose.phase * TAU * 2) * 0.12
        r.tailV += ((goal - r.tail) * 50 - r.tailV * 7) * dt
        r.tail += r.tailV * dt
        p.tail = r.tail
        p.hatBob = Math.abs(Math.sin(h.pose.phase * TAU)) * 0.015 * h.pose.gallop
        r.yellT -= dt
        if (r.yellT <= 0) {
          r.yellT = rr(5, 12)
          if (r.state !== 'peel' && rand() < 0.5) yell(r)
        }
        if (h.imp) continue
      } else if (r.onTrain || r.state === 'leap') {
        // A jumper (bandits/jumpers.js moves him): posed here, drawn in the train's frame or in the air.
        if (r.onTrain) worldOf(r, w3)
        else w3.set(r.x, r.y, r.z)
        r.dist = Math.hypot(w3.x - cam.x, w3.y - cam.y, w3.z - cam.z)
        p.tick += dt
        p.breath += dt * 2
        if (r.dist > lod.impostor) {
          crowd.hide(r.parts)
          continue
        }
      } else {
        tumble(r, dt)
        if (!r.alive) continue
        r.dist = Math.hypot(r.x - cam.x, r.y - cam.y, r.z - cam.z)
        if (r.dist > lod.impostor) {
          crowd.hide(r.parts)
          continue
        }
      }
      // Hit flash.
      if (r.flashT > 0) {
        if (r.flashT === R.hitFlash) flashColors(r, true)
        r.flashT -= dt
        if (r.flashT <= 0) flashColors(r, false)
      }
      if (r.hat) hatTick(r, dt)
      const dueR = r.dist < lod.full || (frame + r.id) % 2 === 0
      if (!dueR) continue
      poseBones(p, riderRoot(r), r.bones, r.look.build)
      if (r.hat) hatTick(r, 0)
      const fadeMid = 1 - smooth((r.dist - (lod.mid - 12)) / 12)
      const fadeFull = 1 - smooth((r.dist - (lod.full - 8)) / 8)
      drawParts(r.parts, r.bones, fadeMid, fadeFull, r.flashT > 0 ? 1 : 0, p.aim > 0.2 ? p.aimHand : 0)
    }
    crowd.touch()
    crowd.faces.flush()
  }
  const fract = (x) => x - Math.floor(x)

  // --- Jumpers (bandits/jumpers.js) ---
  function worldOf(r, out) {
    return out.set(r.jx, r.jy, r.jz).applyMatrix4(train.cars[r.jci].body.matrixWorld)
  }
  // The rider leaves the saddle (the horse runs on loose) and is in the air from there.
  function leaveSaddle(r) {
    const h = r.horse
    v3.setFromMatrixPosition(h.bones[HB.saddle])
    r.x = v3.x
    r.y = v3.y - 0.9 * r.look.scale
    r.z = v3.z
    r.yaw = h.yaw
    r.mount = false
    r.state = 'leap'
    r.burst = 0
    r.pose.aim = 0
    r.pose.ride = 0
    r.spin = 0
    r.t = 0
    h.rider = null
    r.horse = null
    h.loose = true
    h.runT = rr(...H.loose.run)
    h.pose.rear = 0.7
    if (h.dist < 80) sfx.play('whinny', v3, { rate: h.h.voice })
  }
  function landOnTrain(r, ci, x, y, z, yaw) {
    r.onTrain = true
    r.jci = ci
    r.jx = x
    r.jy = y
    r.jz = z
    r.jyaw = yaw
    r.state = 'roof'
    r.t = 0
  }
  // Thrown off the train: a ragdoll in the dust at the train's speed plus the shove.
  function tipOff(r, wvx, wvy, wvz, spin) {
    worldOf(r, v3)
    r.x = v3.x
    r.y = v3.y
    r.z = v3.z
    r.yaw = train.cars[r.jci].yaw + r.jyaw
    r.onTrain = false
    r.mount = false
    r.state = 'tumble'
    r.t = 0
    r.vx = wvx
    r.vy = wvy
    r.vz = wvz
    r.spin = 0
    r.spinV = spin
    r.rolls = 2
    r.roll = 0
    r.pose.walk = 0
    r.pose.flail = 1
    r.pose.aim = 0
    r.dist = Math.hypot(r.x - cam.x, r.y - cam.y, r.z - cam.z)
    r.rag = r.dist < RAGDOLL.range ? rag.launch(r.x, r.y, r.z, r.yaw, r.look.scale, wvx, wvy, wvz, spin * 0.5, 0) : null
    r.ragT = 0
    r.flashT = R.hitFlash
    sfx.play('bgrunt', v3, { rate: r.voice })
    for (const fn of listeners.down) fn(r)
  }

  // --- Ropes, horses to ride ---
  const rp = new Vector3()
  // Best rope target along a view ray: a mounted rider or a loose horse within `range`, nearest the ray (cos of its angle > cosMin).
  const cand = { kind: '', r: null, h: null, t: 0, cos: 0, x: 0, y: 0, z: 0 }
  function ropeCandidate(o, d, range, cosMin, horsesToo = true) {
    let best = cosMin
    cand.kind = ''
    for (const r of riders) {
      if (!r.alive || !r.mount || r.dist > range + 8) continue
      v3.setFromMatrixPosition(r.bones[BONE.spine])
      const dx = v3.x - o.x
      const dy = v3.y - o.y
      const dz = v3.z - o.z
      const dist = Math.hypot(dx, dy, dz)
      if (dist > range || dist < 1) continue
      const c = (dx * d.x + dy * d.y + dz * d.z) / dist
      if (c > best) {
        best = c
        cand.kind = 'rider'
        cand.r = r
        cand.h = r.horse
        cand.t = dist
        cand.cos = c
        cand.x = v3.x
        cand.y = v3.y
        cand.z = v3.z
      }
    }
    if (horsesToo) {
      for (const h of horses) {
        if (!h.alive || h.rider || h.ridden || h.dist > range + 8) continue
        v3.setFromMatrixPosition(h.bones[HB.body])
        const dx = v3.x - o.x
        const dy = v3.y - o.y
        const dz = v3.z - o.z
        const dist = Math.hypot(dx, dy, dz)
        if (dist > range || dist < 1) continue
        const c = (dx * d.x + dy * d.y + dz * d.z) / dist
        if (c > best) {
          best = c
          cand.kind = 'horse'
          cand.r = null
          cand.h = h
          cand.t = dist
          cand.cos = c
          cand.x = v3.x
          cand.y = v3.y
          cand.z = v3.z
        }
      }
    }
    return cand.kind ? cand : null
  }
  // Where the roped thing is now (follows it while the loop flies).
  function ropePoint(kind, r, h, out) {
    if (kind === 'rider' && r?.alive) return out.setFromMatrixPosition(r.bones[BONE.spine])
    if (h?.alive) return out.setFromMatrixPosition(h.bones[HB.body])
    return null
  }
  // A tug pulls the rider out of the saddle toward (fromX, fromZ).
  function yank(r, fromX, fromZ) {
    if (!r?.alive || !r.mount) return false
    if (r.boss) {
      // The loop slips off the armour unless the rules let it land (the last point, a human's rope).
      let landed = false
      for (const fn of listeners.boss) landed = fn('rope', r) || landed
      if (!landed) return false
    }
    const h = r.horse
    const dx = fromX - h.x
    const dz = fromZ - h.z
    const d = Math.hypot(dx, dz) || 1
    const T = LASSO.tug.rider
    w3.set((dx / d) * T.pull, T.up, (dz / d) * T.pull)
    r.flashT = R.hitFlash
    r.health = 0
    fall(r, v3.set(dx / d, 0, dz / d), w3)
    return true
  }
  // Roped loose horse: held beside the train (player aboard) or walked in to the player (on the ground).
  function holdHorse(h, mode, gx = 0, gz = 0) {
    if (!h?.alive || h.rider) return false
    if (mode === 'train') {
      if (h.wm) toTrack(h)
      h.held = 'train'
      h.holdT = LASSO.hold.horse
    } else {
      toWorldMode(h)
      h.mode = 'held'
      h.held = 'ground'
      h.holdT = 0
      h.goal.x = gx
      h.goal.z = gz
    }
    return true
  }
  function spawnStrayNear(x, z) {
    const a = rand() * TAU
    const d = rr(22, 34)
    const h = spawnStray(x + Math.cos(a) * d, z + Math.sin(a) * d, rand() * TAU)
    if (h) {
      h.goal.x = x + Math.cos(a) * 9
      h.goal.z = z + Math.sin(a) * 9
    }
    return h
  }
  function mount(h) {
    if (!h?.alive || h.rider || h.ridden) return false
    toWorldMode(h)
    h.ridden = true
    h.stray = false
    h.held = ''
    h.mode = 'ridden'
    h.input.x = h.input.z = 0
    h.pose.rear = 0
    return true
  }
  function dismount(h) {
    if (!h?.alive) return
    h.ridden = false
    h.mode = 'wander'
    h.goal.x = h.x + Math.sin(h.hd) * 4
    h.goal.z = h.z - Math.cos(h.hd) * 4
  }
  function nearestHorse(x, z, maxD) {
    let best = null
    let bd = maxD
    for (const h of horses) {
      if (!h.alive || h.rider || h.ridden) continue
      const d = Math.hypot(h.x - x, h.z - z)
      if (d < bd) {
        bd = d
        best = h
      }
    }
    return best
  }
  function saddlePos(h, out) {
    return out.setFromMatrixPosition(h.bones[HB.saddle])
  }

  // --- Ray test (the player's shots): nearest rider part or horse along the ray ---
  const oc = new Vector3()
  const ctr = new Vector3()
  function sphere(o, d, cx, cy, cz, rad, max) {
    oc.set(o.x - cx, o.y - cy, o.z - cz)
    const b = oc.dot(d)
    const c = oc.lengthSq() - rad * rad
    const disc = b * b - c
    if (disc < 0) return -1
    const t = -b - Math.sqrt(disc)
    return t > 0 && t < max ? t : -1
  }
  const result = { kind: '', r: null, h: null, t: 0, head: false, x: 0, y: 0, z: 0 }
  function raycast(o, d, max) {
    result.kind = ''
    result.t = max
    for (const r of riders) {
      if (!r.alive || r.state === 'down' || r.dist > max + 5) continue
      // Head, chest, hips.
      const s = r.look.scale
      ctr.setFromMatrixPosition(r.bones[BONE.head])
      const hr = HEAD_R(r.look)
      let t = sphere(o, d, ctr.x, ctr.y + hr * 0.55, ctr.z, hr * 1.05, result.t)
      if (t > 0) {
        result.kind = 'rider'
        result.r = r
        result.t = t
        result.head = true
      }
      ctr.setFromMatrixPosition(r.bones[BONE.spine])
      t = sphere(o, d, ctr.x, ctr.y + 0.2 * s, ctr.z, 0.34 * s * r.look.build, result.t)
      if (t > 0) {
        result.kind = 'rider'
        result.r = r
        result.t = t
        result.head = false
      }
      ctr.setFromMatrixPosition(r.bones[BONE.hips])
      t = sphere(o, d, ctr.x, ctr.y, ctr.z, 0.3 * s * r.look.build, result.t)
      if (t > 0) {
        result.kind = 'rider'
        result.r = r
        result.t = t
        result.head = false
      }
    }
    for (const h of horses) {
      if (!h.alive || h.dist > max + 5) continue
      ctr.setFromMatrixPosition(h.bones[HB.body])
      let t = sphere(o, d, ctr.x, ctr.y, ctr.z, 0.62, result.t)
      if (t < 0) {
        ctr.setFromMatrixPosition(h.bones[HB.head])
        t = sphere(o, d, ctr.x, ctr.y, ctr.z, 0.38, result.t)
      }
      if (t > 0) {
        result.kind = 'horse'
        result.h = h
        result.t = t
      }
    }
    if (!result.kind) return null
    result.x = o.x + d.x * result.t
    result.y = o.y + d.y * result.t
    result.z = o.z + d.z * result.t
    return result
  }

  return {
    update,
    raycast,
    // Apply a hit found by raycast. dir: the shot's direction.
    hit(res, dir, damage = 1) {
      if (res.kind === 'rider') hit(res.r, res.head, dir, damage)
      else if (res.kind === 'horse') {
        // Nothing happens to the horse: a puff of dust off the saddle blanket and a thud.
        particles.emit('dust', res.x, res.y, res.z, -dir.x, 0.5, -dir.z, 0.4)
        sfx.play('thud', v3.set(res.x, res.y, res.z), { gain: 0.35, rate: 1.4 })
        if (res.h.rider) res.h.pose.rear = Math.max(res.h.pose.rear, 0.4)
      }
    },
    setTarget(t) {
      target = t
    },
    // Phase 8: ropes, riding, jumpers.
    ropeCandidate,
    ropePoint,
    yank,
    holdHorse,
    callBack,
    spawnStray: spawnStrayNear,
    mount,
    dismount,
    nearestHorse,
    saddlePos,
    leaveSaddle,
    landOnTrain,
    tipOff,
    worldOf,
    freeRider,
    shoveWorld: (r, out) => (r.onTrain ? worldOf(r, out) : out.set(r.x, r.y, r.z)),
    get horseList() {
      return horses
    },
    get ragdolls() {
      return rag
    },
    // Phase 15: one scripted rider (events/): track space (arc length `s`, `d` across, + = right), driven by script(r, h, dt) which
    // sets h.s / h.d / h.vs / h.vd. He never shoots (state 'script'), is never paid by the pack rule (r.paid), and is shot, roped and
    // felled like any rider; onDown listeners see him with r.special set.
    spawnScripted(s, d, special, script) {
      const r = spawnRider(0, d >= 0 ? 1 : -1, Math.abs(d))
      if (!r) return null
      const h = r.horse
      h.s = s
      h.d = d
      h.vs = Math.max(0, train.speed)
      h.vd = 0
      r.state = 'script'
      r.script = script
      r.special = special
      r.paid = true
      r.burst = 0
      place(h)
      return r
    },
    releaseScripted(r) {
      const h = r.horse
      r.script = null
      freeRider(r)
      if (h) freeHorse(h)
    },
    // n riders out of the desert, some on each side.
    spawn(n) {
      let made = 0
      const first = rand() < 0.5 ? 1 : -1
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? first : -first
        if (spawnRider(rr(...R.spawn.ahead), side, rr(...R.spawn.out))) made++
      }
      return made
    },
    // Everyone still in the saddle rides off.
    retreat() {
      for (const r of riders) {
        if (r.alive && r.mount) {
          r.state = 'leave'
          r.burst = 0
        }
      }
    },
    // Riders still in the saddle and fighting.
    get active() {
      let n = 0
      for (const r of riders) if (r.alive && !r.special && (r.mount || r.onTrain || r.state === 'leap') && r.state !== 'leave') n++
      return n
    },
    get riding() {
      let n = 0
      for (const r of riders) if (r.alive && r.mount && !r.special) n++
      return n
    },
    // The pack's middle (render space) and how far out it is, or null.
    centre(out) {
      let n = 0
      out.set(0, 0, 0)
      for (const h of horses) {
        if (!h.alive || !h.rider) continue
        out.x += h.x
        out.y += h.y
        out.z += h.z
        n++
      }
      if (!n) return null
      return out.multiplyScalar(1 / n)
    },
    // Phase 16c: the gang boss. spawnBoss() puts him in the pack; onBoss(fn(kind, r, head, dir, damage)) hears 'hit' and 'rope'
    // (fn returns true when a rope may land); felled(r) drops him; leave(r) rides him off.
    spawnBoss() {
      const side = rand() < 0.5 ? 1 : -1
      return spawnRider(rr(...R.spawn.ahead), side, rr(...R.spawn.out) + 4, true)
    },
    onBoss(fn) {
      listeners.boss.push(fn)
    },
    felled(r) {
      if (!r?.alive || !r.mount) return
      const h = r.horse
      r.health = 0
      fall(r, v3.set(Math.sign(r.x - (h?.x ?? 0)) || 1, 0, 0))
    },
    leave(r) {
      if (r?.alive && r.mount) {
        r.state = 'leave'
        r.burst = 0
      }
    },
    get boss() {
      for (const r of riders) if (r.alive && r.boss) return r
      return null
    },
    onDown(fn) {
      listeners.down.push(fn)
    },
    onJumperHit(fn) {
      listeners.jumperHit.push(fn)
    },
    // Dev.
    get list() {
      return riders.filter((r) => r.alive).map((r) => ({ id: r.id, state: r.state, mount: r.mount, health: r.health, side: r.side, s: r.horse ? +(r.horse.s - engineS()).toFixed(1) : null, d: r.horse ? +r.horse.d.toFixed(1) : null, dist: +r.dist.toFixed(1) }))
    },
    get horses() {
      return horses.filter((h) => h.alive).map((h) => ({ id: h.id, loose: !h.rider, speed: +h.vs.toFixed(1), d: +h.d.toFixed(1), dist: +h.dist.toFixed(1), lod: h.imp ? 'impostor' : h.lod }))
    },
    // Dev: knock rider i down (as if shot).
    down(i = -1) {
      const r = i >= 0 ? riders[i] : riders.find((q) => q.alive && q.mount && !q.boss)
      if (r?.alive && r.mount && !r.boss) fall(r, v3.set(0, 0, 1)) // the boss falls only by the rules (felled)
    },
    pool: riders,
    crowd,
  }
}
