import { Matrix4, Vector3 } from 'three'
import { JUMPERS, RIDE, SHOVE } from '../config.js'
import { vibrate } from '../audio/engineAudio.js'
import { player } from '../player.js'
import { FAR, groundUnder } from '../train/deck.js'
import { timescale } from '../timescale.js'

// Jumpers (Phase 8): the bandit whose counter is shoving. Some riders of a pack close in on a
// coach, leap from the saddle onto its roof (the horse runs on loose) and head for a coach end
// door: down the ladder, along the platform, in. Shove or shoot them off before they get
// inside: a shove near a roof edge tips them over in slow motion into a ragdoll tumble that
// leaves them in the dust. One who gets in starts a small coach fight like a revealed
// outlaw (reveal.intrude). They also shove you: stand in the way on a roof and you may go over.
//
// A jumper is a rider (bandits/riders.js owns his body, rig and drawing); this module drives
// his states: 'flank' (closing in, alongside a coach) -> 'leap' -> 'roof' -> 'ladder' ->
// 'platform' -> 'door' -> in. While on the train he lives in the frame of the car (r.jci, jx,
// jy, jz, jyaw), drawn on its swaying body.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const rr = (a, b) => a + Math.random() * (b - a)
const COACHES = [2, 3]

export function createJumpers({ riders, train, camera, passengers, reveal, director, combat, riding, sfx, sfxStep, particles, hud, quality }) {
  const J = JUMPERS
  const pool = riders.pool
  const v = new Vector3()
  const w = new Vector3()
  const o = { y: 0, box: null }
  const view = new Vector3()
  const inv = new Matrix4()
  let packBefore = 0
  let decided = false

  // Which riders of a fresh pack are jumpers.
  function decide() {
    const list = pool.filter((r) => r.alive && r.mount && !r.jumper && !r.boss) // the gang boss never jumps (his own phases)
    if (!list.length) return
    let n = 0
    if (list.length >= 4) n = 1 + (Math.random() < J.chance ? 1 : 0)
    else if (list.length >= 2 && Math.random() < J.chance * 1.5) n = 1
    n = Math.min(n, J.max)
    for (let i = 0; i < n; i++) make(list[(list.length - 1 - i * 2 + list.length) % list.length])
  }
  function make(r) {
    if (!r?.alive || !r.mount || r.jumper || r.boss) return false
    r.jumper = true
    r.jhealth = J.health
    r.jt = rr(...J.wait)
    r.jclose = false
    r.jstage = ''
    return true
  }

  const roofY = (ci, x, z) => {
    groundUnder(train.cars[ci].def.deck, x, z, 0.15, 9, o)
    return o.y > FAR ? o.y : 3.7
  }

  // Closing in: pick a coach and ride to it, then leap when alongside.
  function flank(r, dt) {
    const h = r.horse
    if (!h) return
    if (r.state === 'flank' || r.state === 'approach') {
      if (r.state === 'flank') r.jt -= dt
      if (r.jt <= 0 && !r.jclose && Math.abs(train.speed) > 3) {
        // Choose the coach nearest his side-by-side slot.
        const open = COACHES.filter((ci) => !train.cars[ci].detached)
        let best = open[0]
        for (const ci of open) if (Math.abs(train.cars[ci].s - h.s) < Math.abs(train.cars[best].s - h.s)) best = ci
        r.jci = best
        r.jclose = true
        r.burst = 0
        r.side = Math.sign(h.d) || r.side
        r.lane = 3.4
        r.slot = train.cars[best].s - train.cars[0].s
        r.jwait = 0
        r.state = 'flank'
      }
      if (r.jclose) {
        r.slot = train.cars[r.jci].s - train.cars[0].s + 0.5
        r.jwait += dt
        const align = Math.abs(h.s - train.cars[r.jci].s - 0.5)
        if (align < 2.2 && Math.abs(Math.abs(h.d) - 3.4) < 0.9 && r.jwait > 1.2) leap(r)
        else if (r.jwait > 14) {
          // Could not line up: give it up, back to shooting.
          r.jclose = false
          r.jt = rr(...J.wait)
        }
      }
    }
  }

  function leap(r) {
    riders.leaveSaddle(r)
    r.jclose = false
    r.leapSide = undefined
    r.jstage = 'leap'
    r.jtime = 0
    r.state = 'leap'
    r.pose.flail = 0.5
    sfx.play('yell', v.set(r.x, r.y + 1.5, r.z), { rate: r.voice })
    director.request('jumper' + r.id, true)
  }

  // Where the leap ends (world): the roof of the chosen coach, on his side.
  function target(r, out) {
    const side = Math.sign(r.leapSide || 1)
    const z = r.leapZ
    const y = roofY(r.jci, side * 1.15, z)
    return out.set(side * 1.15, y, z).applyMatrix4(train.cars[r.jci].body.matrixWorld)
  }

  function leapTick(r, dt) {
    r.jtime += dt
    if (r.leapSide === undefined) {
      // From the saddle: which side of the car, and where along it.
      const c = train.cars[r.jci]
      inv.copy(c.body.matrixWorld).invert()
      v.set(r.x, r.y, r.z)
      // car-space of the start: x sign tells the side
      w.copy(v).applyMatrix4(inv)
      r.leapSide = Math.sign(w.x) || 1
      r.leapZ = clamp(w.z, -4.2, 4.2)
      r.sx = r.x
      r.sy = r.y
      r.sz = r.z
    }
    target(r, w)
    const e = clamp(r.jtime / J.leap.time, 0, 1)
    r.x = r.sx + (w.x - r.sx) * e
    r.z = r.sz + (w.z - r.sz) * e
    r.y = r.sy + (w.y - r.sy) * e + Math.sin(Math.PI * e) * J.leap.height
    // The start point is fixed in the world but the train moves on: ease toward the car's own motion.
    r.yaw = Math.atan2(w.x - r.x, w.z - r.z)
    r.spin = -0.25 * Math.sin(Math.PI * e)
    r.pose.flail = Math.max(0, 0.6 * (1 - e))
    if (e >= 1) land(r)
  }

  function land(r) {
    const side = r.leapSide
    const z = r.leapZ
    const y = roofY(r.jci, side * 1.15, z)
    riders.landOnTrain(r, r.jci, side * 1.15, y, z, side > 0 ? -Math.PI / 2 : Math.PI / 2)
    r.leapSide = undefined
    r.jstage = 'roof'
    r.jstagger = 0
    r.jshoveT = rr(1.2, 2)
    r.jkx = r.jkz = 0
    r.pose.flail = 0
    r.pose.walk = 0
    r.pose.ride = 0
    r.spin = 0
    riders.worldOf(r, v)
    sfx.play('ragThud', v, { gain: 0.7 })
    sfxStep.play('step_metal', v, { gain: 0.9 })
    particles.emit('dust', v.x, v.y + 0.1, v.z, 0, 0.8, 0, 0.5)
    vibrate(24)
    hud.banner('Bandit on the roof!', 'Shove him off before he gets inside', 'bad', 2.4)
    combat.alarm()
  }

  // Heading for a door: the roof end, down the ladder, across the platform, in.
  function exitOf(r) {
    const deck = train.cars[r.jci].def.deck
    // The ladder at the end nearer to him.
    let best = null
    for (const ld of deck.ladders) if (!best || Math.abs(ld.exitZ - r.jz) < Math.abs(best.exitZ - r.jz)) best = ld
    return best
  }

  function walk(r, tx, tz, speed, dt) {
    const dx = tx - r.jx
    const dz = tz - r.jz
    const d = Math.hypot(dx, dz)
    if (d < 0.05) return true
    const step = Math.min(d, speed * dt)
    r.jx += (dx / d) * step
    r.jz += (dz / d) * step
    let dy = Math.atan2(dx, dz) - r.jyaw
    dy = Math.atan2(Math.sin(dy), Math.cos(dy))
    r.jyaw += dy * Math.min(1, dt * 9)
    const p = r.pose
    p.walk += (1 - p.walk) * Math.min(1, dt * 8)
    p.phase += (speed * dt * Math.PI) / 0.9
    return d - step < 0.05
  }

  const stepAcc = { t: 0 }
  function footsteps(r, dt) {
    stepAcc.t += dt
    if (stepAcc.t > 0.34 && r.dist < 24) {
      stepAcc.t = 0
      riders.worldOf(r, v)
      sfxStep.play('step_metal', v, { gain: 0.5 })
    }
  }

  function onTrainTick(r, dt) {
    const car = train.cars[r.jci]
    r.jtime += dt
    const p = r.pose
    // Knocked about (a shove): slides on the loose footing, then recovers.
    if (r.jkx || r.jkz) {
      r.jx += r.jkx * dt
      r.jz += r.jkz * dt
      const k = Math.exp(-1.6 * dt)
      r.jkx *= k
      r.jkz *= k
      if (Math.hypot(r.jkx, r.jkz) < 0.2) r.jkx = r.jkz = 0
      p.walk += (0 - p.walk) * Math.min(1, dt * 6)
      p.protest = Math.min(1, p.protest + dt * 6)
    } else p.protest = Math.max(0, p.protest - dt * 4)
    if (r.jstage === 'roof') {
      // Off the side: over the edge.
      if (Math.abs(r.jx) > 1.62) return tipOver(r, Math.sign(r.jx), 0)
      r.jstagger = Math.max(0, r.jstagger - dt)
      const ld = exitOf(r)
      // Shoves you if you are within reach on his roof.
      r.jshoveT -= dt
      riders.worldOf(r, v)
      const near = player.riding && riding.carIndex === r.jci && player.onRoof
      const pd = near ? Math.hypot(riding.x - r.jx, riding.z - r.jz) : 99
      if (near && pd < J.shove.reach && r.jstagger <= 0 && r.jshoveT <= 0) {
        r.jshoveT = rr(...J.shove.every)
        r.jwind = 0.32
      }
      if (r.jwind > 0) {
        // Winding up: arms back, then the shove lands.
        r.jwind -= dt
        p.protest = 1
        let dy = Math.atan2(riding.x - r.jx, riding.z - r.jz) - r.jyaw
        dy = Math.atan2(Math.sin(dy), Math.cos(dy))
        r.jyaw += dy * Math.min(1, dt * 12)
        if (r.jwind <= 0) {
          r.jwind = 0
          const dx = riding.x - r.jx
          const dz = riding.z - r.jz
          const d = Math.hypot(dx, dz) || 1
          if (d < J.shove.reach + 0.5 && riding.knock((dx / d) * J.shove.knock, (dz / d) * J.shove.knock, 2.2, SHOVE.knock.time)) {
            sfx.play('shove', v, { gain: 1 })
            vibrate(...SHOVE.vibrate)
            particles.emit('dust', v.x, v.y + 1, v.z, (dx / d) * 2, 0.5, 0, 0.4)
            hud.banner('Shoved!', 'Mind the edge', 'bad', 1.2)
          }
        }
      } else if (r.jstagger <= 0 && !(r.jkx || r.jkz)) {
        const done = walk(r, ld.exitX, ld.exitZ, J.walk, dt)
        r.jy = roofY(r.jci, r.jx, r.jz)
        footsteps(r, dt)
        if (done) {
          r.jstage = 'ladder'
          r.jlad = ld
          r.jtime = 0
          r.jfx = r.jx
          r.jfz = r.jz
          r.jfy = r.jy
        }
      } else r.jy = roofY(r.jci, r.jx, r.jz)
    } else if (r.jstage === 'ladder') {
      // Down the ladder to the platform.
      const ld = r.jlad
      const k = smooth(r.jtime / J.ladder)
      const sz = ld.face + ld.e * (RIDE.radius + 0.04)
      r.jx = r.jfx + (ld.x - r.jfx) * Math.min(1, k * 3)
      r.jz = r.jfz + (sz - r.jfz) * Math.min(1, k * 3)
      r.jy = r.jfy + (ld.y0 - r.jfy) * k
      p.climb = k
      p.walk = 0
      let dy = (ld.e > 0 ? Math.PI : 0) - r.jyaw
      dy = Math.atan2(Math.sin(dy), Math.cos(dy))
      r.jyaw += dy * Math.min(1, dt * 8)
      if (r.jtime % 0.3 < dt) {
        riders.worldOf(r, v)
        sfxStep.play('rung', v, { gain: 0.6 })
      }
      if (k >= 1) {
        p.climb = -1
        r.jstage = 'platform'
        r.jtime = 0
      }
    } else if (r.jstage === 'platform') {
      const ld = r.jlad
      const deck = car.def.deck
      const door = deck.doors.find((d) => d.e === ld.e) ?? deck.doors[0]
      const done = walk(r, 0, door.z + door.e * 0.9, J.walk * 1.1, dt)
      r.jy = ld.y0
      footsteps(r, dt)
      if (done) {
        r.jstage = 'door'
        r.jtime = 0
      }
    } else if (r.jstage === 'door') {
      const ld = r.jlad
      const deck = car.def.deck
      const door = deck.doors.find((d) => d.e === ld.e) ?? deck.doors[0]
      walk(r, 0, door.z - door.e * 0.4, J.walk, dt)
      if (r.jtime > J.door) getIn(r, door)
    }
    r.dist = r.dist ?? 99
    void car
  }

  // Through the door: gone from the platform, an outlaw standing in the aisle.
  function getIn(r, door) {
    const ci = r.jci
    const z = door.z - door.e * 0.5
    director.request('jumper' + r.id, false)
    riders.freeRider(r)
    const p = passengers.spawnIntruder(ci, z, door.e > 0 ? 0 : Math.PI)
    if (p) {
      reveal.intrude(p)
      hud.banner('He got inside!', 'A bandit in the coach: fight him in the aisle', 'bad', 3)
    }
  }

  // Thrown clear of the roof (or platform): a ragdoll in the dust at the train's speed.
  function tipOver(r, side, up) {
    const c = train.cars[r.jci]
    const vs = train.speed
    const cx = -Math.sin(c.yaw) * vs * 0.95
    const cz = -Math.cos(c.yaw) * vs * 0.95
    const sx = Math.cos(c.yaw) * side * 5.5
    const sz = -Math.sin(c.yaw) * side * 5.5
    riders.tipOff(r, cx + sx, 3.2 + up, cz + sz, -rr(6, 9) * side)
    director.request('jumper' + r.id, false)
    r.jumper = false
    hud.banner('Off he goes!', '', 'good', 1.4)
  }

  // A shove from the player (bandits/shove.js): car-space direction (dx, dz) away from you.
  // Returns 'tip' (over the edge, slow motion), 'knock' or '' (not a jumper on the train).
  function shoved(r, dx, dz) {
    if (!r.alive || !r.onTrain || r.jstage === 'door' || r.jstage === 'ladder') return ''
    const d = Math.hypot(dx, dz) || 1
    const K = SHOVE.knock.rider
    r.jkx = (dx / d) * K
    r.jkz = (dz / d) * K
    r.jstagger = J.stagger
    r.jwind = 0
    // Where he will slide to: the roof's half width is ~1.6 m.
    const endX = r.jx + r.jkx / 1.6
    const tip = r.jstage === 'roof' && Math.abs(endX) > 1.6 && Math.abs(r.jx) > 1.6 - SHOVE.edge - 0.8
    riders.worldOf(r, v)
    sfx.play('shove', v, { gain: 1 })
    particles.emit('dust', v.x, v.y + 1, v.z, (dx / d) * 2, 0.6, 0, 0.4)
    r.flashT = 0.12
    if (tip || r.jstage === 'platform') {
      timescale.slow(SHOVE.slowmo.scale, SHOVE.slowmo.hold, SHOVE.slowmo.ease)
      return 'tip'
    }
    return 'knock'
  }

  riders.onJumperHit((r, head) => {
    if (!r.jumper) return
    r.jhealth -= head ? 2 : 1
    r.flashT = 0.14
    r.jstagger = Math.max(r.jstagger ?? 0, 0.3)
    if (r.jhealth <= 0) {
      riders.worldOf(r, v)
      tipOver(r, Math.sign(r.jx) || 1, 0.5)
    }
  })

  function update(dt) {
    // A fresh pack: decide who jumps.
    const n = riders.riding
    if (n > 0 && packBefore === 0) {
      decided = false
    }
    if (n > 0 && !decided) {
      decided = true
      decide()
    }
    packBefore = n
    for (const r of pool) {
      if (!r.alive || !r.jumper) continue
      if (r.mount) flank(r, dt)
      else if (r.state === 'leap') leapTick(r, dt)
      else if (r.onTrain) onTrainTick(r, dt)
    }
    void quality
    void camera
  }

  return {
    update,
    shoved,
    make,
    worldOf: (r, out) => riders.worldOf(r, out),
    // Jumpers on the train now.
    get aboard() {
      return pool.filter((r) => r.alive && r.onTrain)
    },
    get list() {
      return pool.filter((r) => r.alive && r.jumper).map((r) => ({ id: r.id, state: r.state, stage: r.jstage, car: r.jci, x: +(r.jx ?? 0).toFixed(2), z: +(r.jz ?? 0).toFixed(2), health: r.jhealth }))
    },
    // Dev: put a jumper on car ci's roof at car-space (x, z) right now (no horse).
    devLand(ci = 2, x = 0, z = 0) {
      const r = pool.find((q) => !q.alive) ?? null
      void r
      let rider = pool.find((q) => q.alive && q.mount && !q.jumper)
      if (!rider) {
        riders.spawn(1)
        rider = pool.find((q) => q.alive && q.mount && !q.jumper)
      }
      if (!rider) return null
      make(rider)
      riders.leaveSaddle(rider)
      rider.jci = ci
      riders.landOnTrain(rider, ci, x, roofY(ci, x, z), z, 0)
      rider.jstage = 'roof'
      rider.jstagger = 0
      rider.jshoveT = 2
      rider.jkx = rider.jkz = 0
      rider.jhealth = J.health
      director.request('jumper' + rider.id, true)
      return rider.id
    },
    view,
  }
}
