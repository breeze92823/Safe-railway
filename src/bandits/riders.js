import { Euler, Matrix4, Vector3 } from 'three'
import { AUDIO, BANDITS, HORSE } from '../config.js'
import { origin, onRebase } from '../origin.js'
import { sampleAt } from '../track.js'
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
  let target = null // combat/combat.js (the player's side): set with setTarget
  const listeners = { down: [] }

  // --- Pools ---
  const horses = []
  const riders = []
  for (let i = 0; i < R.max; i++) {
    horses.push({ id: i, alive: false, idx: -1, h: null, parts: null, pose: newHorsePose(), bones: newHorseBones(), s: 0, d: 0, vs: 0, vd: 0, x: 0, y: 0, z: 0, yaw: 0, rider: null, loose: false, t: 0, runT: 0, dist: 999, lod: 0, posed: false, frame: i % 2, prevLeg: new Float32Array(4), gait: { trot: 0, canter: 0, gallop: 0, hz: 0 }, burstT: H.burstTime, snortT: 3, imp: false, fade: 1 })
    riders.push({ id: i, alive: false, idx: -1, look: null, parts: null, pose: newPose(), bones: newBones(), horse: null, state: 'off', t: 0, health: 0, side: 1, slot: 0, lane: 6, swapT: 0, shuffleT: 0, fireT: 0, burst: 0, shotT: 0, aimT: 0, aimAt: 0, toPlayer: false, tp: { ci: 0, x: 0, y: 0, z: 0, kind: '' }, flashT: 0, hat: null, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, spin: 0, spinV: 0, roll: 0, rolls: 0, voice: 1, yellT: 0, tail: 0, tailV: 0, dist: 999, regroupT: 0, mount: true, sitK: 0, spinDown: 0 })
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
    const n = train.cars.length - 1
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
  function spawnRider(along, side, out) {
    const h = horses.find((q) => !q.alive)
    const r = riders.find((q) => !q.alive)
    if (!h || !r) return null
    h.h = makeHorse(rand)
    h.parts = horseParts(h.h)
    h.idx = crowd.alloc(h.parts)
    if (h.idx < 0) return null
    r.look = makeBandit(rand)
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
    r.horse = h
    r.mount = true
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
    if (h.rider) h.rider.horse = null
    h.rider = null
  }

  // Track-space rider stays clear of the train band (between its tail and just past the engine).
  function keepClear(h, side) {
    const inBand = h.s > tailS() - 10 && h.s < engineS() + 60
    if (!inBand) return
    const m = laneMin(side)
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
          r.slot = freeSlot(r, r.side)
        }
        if (r.swapT <= 0 && r.burst === 0) {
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

  function hit(r, head, dir) {
    if (!r.alive || !r.mount) return
    r.health -= head ? R.headShot : 1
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

  function fall(r, dir) {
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
    r.yaw = r.yaw ?? 0
    r.spin = 0
    r.spinV = -rr(7, 10) // head over heels backward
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

  // Tumbling and lying in the dust (world space).
  function tumble(r, dt) {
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
    const canShoot = r.state === 'flank' || (r.state === 'approach' && Math.abs(h.d) < 25)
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
      if (r) steer(r, h, dt)
      else loose(h, dt)
      if (!h.alive) continue
      const hd = place(h)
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
        sampleAt(h.s, S)
        const fx = Math.sin(S.heading)
        const fz = -Math.cos(S.heading)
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
    hit(res, dir) {
      if (res.kind === 'rider') hit(res.r, res.head, dir)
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
      for (const r of riders) if (r.alive && r.mount && r.state !== 'leave') n++
      return n
    },
    get riding() {
      let n = 0
      for (const r of riders) if (r.alive && r.mount) n++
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
    onDown(fn) {
      listeners.down.push(fn)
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
      const r = i >= 0 ? riders[i] : riders.find((q) => q.alive && q.mount)
      if (r?.alive && r.mount) fall(r, v3.set(0, 0, 1))
    },
    pool: riders,
    crowd,
  }
}
