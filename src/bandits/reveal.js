import { Vector3 } from 'three'
import { BANDITS, REVEAL } from '../config.js'
import { voiceRate } from '../audio/inspectAudio.js'
import { BONE } from '../passengers/look.js'
import { unmask } from '../passengers/character.js'

// Outlaws let through at a station (Phase 7). Boarded past the inspection, they sit
// quietly until 1-3 minutes after departure, then reveal themselves: they stand up into
// the aisle, throw the disguise off (the true face, the one on the poster, shows), draw
// and start shooting at you inside the coach. That is also the signal: the gang they
// tipped off rides in a little later. Shot down (REVEAL.health hits) they sit on the
// floor with their hands up until the train next stops, where they are walked off and
// cuffed by that station's sheriff like a Phase 6 arrest. One still fighting when the
// train stops jumps off and gets away.
//
// Also the passengers' side of the player's aim: a ray against the coach passengers'
// heads and chests, so the gun stays down on honest folk and finds the outlaw.

const COACHES = [2, 3]
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const rr = (a, b) => a + Math.random() * (b - a)

export function createReveal({ passengers, stations, train, camera, combat, sfx, hud, particles, arrest, director, run }) {
  const queue = [] // { p, t } waiting to reveal
  const active = [] // revealed: { p, health, phase, t, burst, fireT, shotT, flashT }
  const v3 = new Vector3()
  const w3 = new Vector3()
  const muzzle = new Vector3()
  const out = new Vector3()
  let effects = null

  // After a departure: who of those let through is aboard.
  stations.onDepart(() => {
    let k = 0
    for (const p of passengers.pool) {
      if (!p.alive || !p.letThrough || p.revealDone || queue.some((q) => q.p === p)) continue
      // An accomplice waits for the next bandit attack (director.onWarn below); everyone else reveals on the usual timer.
      queue.push({ p, t: p.look.outlaw?.helper ? 1e9 : rr(...REVEAL.after) + k * 20, helper: !!p.look.outlaw?.helper })
      k++
    }
  })
  // At the next stop: the beaten are walked off to the sheriff, the rest jump off and run.
  stations.onArrive(() => {
    for (const a of active.slice()) {
      const p = a.p
      if (!p.alive || p.space !== 'car') {
        drop(a)
        continue
      }
      a.phase = 'off'
      a.t = 0
      p.goal.protest = 0
      p.pose.aim = 0
      const beaten = a.health <= 0
      let k = 0
      passengers.script(p, (q, dt) => {
        // Up off the floor first.
        k += dt
        q.pose.sit = Math.max(0, q.pose.sit - dt * 2)
        q.pose.splay = Math.max(0, q.pose.splay - dt * 2)
        if (k > 0.6) {
          q.pose.sit = 0
          q.pose.splay = 0
          passengers.alight(q, (r) => {
            if (beaten) {
              arrest.arrest(r, false, voiceRate(r.look), {
                onCuffed: () => {
                  const n = run?.bounty(r.look, passengers.bonePos(r, BONE.head, 0, 0.1, 0, w3)) ?? 0
                  hud.banner('Outlaw caught!', `${r.look.outlaw?.name ?? 'The outlaw'} is in irons${n ? `: $${n} bounty` : ''}`, 'good', 3)
                },
              })
            } else {
              const lost = run?.robbed(passengers.bonePos(r, BONE.head, 0, 0.1, 0, w3)) ?? 0
              hud.banner('Got away!', `${r.look.outlaw?.name ?? 'The outlaw'} jumped off and ran${lost ? `, robbing $${lost} from the cash box` : ''}`, 'bad', 2.6)
              passengers.leave(r)
            }
          })
        }
      })
      drop(a)
    }
  })
  // The bandits are coming: any accomplice aboard turns on the coach within a few seconds.
  director?.onWarn?.(() => {
    for (const q of queue) if (q.helper && q.t > 100) q.t = rr(2, 5)
  })
  function drop(a) {
    const i = active.indexOf(a)
    if (i >= 0) active.splice(i, 1)
    director.request('reveal' + a.p.id, false)
  }

  // --- The reveal ---
  function gunParts() {
    const K = BANDITS.colors
    return [
      { type: 'box', bone: BONE.handR, x: 0, y: -0.2, z: 0.035, sx: 0.05, sy: 0.26, sz: 0.065, color: K.gun, lod: 0, tag: 'gun', r: null, pat: 0 },
      { type: 'box', bone: BONE.handR, x: 0, y: -0.1, z: -0.04, sx: 0.05, sy: 0.06, sz: 0.13, color: K.grip, lod: 1, tag: 'gun', r: null, pat: 0 },
    ]
  }
  function begin(p) {
    p.revealDone = true
    const a = { p, health: REVEAL.health, phase: 'stand', t: 0, burst: 0, fireT: 1.2, shotT: 0, flashT: 0, aimT: 0 }
    active.push(a)
    p.focus = true // a full rig from now on
    passengers.standAisle(p, (q, dt) => tick(a, dt))
    director.request('reveal' + p.id, true)
    director.signal() // the gang rides in a little later
    combat.alarm() // your gun comes out
  }
  function throwOff(a) {
    const p = a.p
    passengers.bonePos(p, BONE.head, 0, 0.2, 0, v3)
    const kind = p.look.disguise?.kind
    // Bits of the disguise fly off (dust, cloth), then the true face.
    for (let i = 0; i < 6; i++) particles.emit('chip', v3.x, v3.y, v3.z, (Math.random() - 0.5) * REVEAL.throwSpeed, 1 + Math.random() * 2, (Math.random() - 0.5) * REVEAL.throwSpeed, 1.6)
    particles.emit('dust', v3.x, v3.y, v3.z, 0, 0.5, 0, 0.5)
    sfx.play(kind === 'beard' ? 'rip' : 'whoosh', v3)
    passengers.redress(p, unmask(p.look), gunParts)
    sfx.play('grunt_effort', v3, { rate: voiceRate(p.look) })
    const alias = p.dossier?.name
    const real = p.look.outlaw?.name ?? 'a wanted man'
    hud.banner('An outlaw aboard!', alias && alias !== real ? `"${alias}" is ${real}!` : `${real} draws on the coach!`, 'bad', 2.8)
  }

  // Scripted each frame while revealed (state 'script').
  function tick(a, dt) {
    const p = a.p
    a.t += dt
    const pose = p.pose
    // Face you (in the same coach), else the window.
    camera.getWorldPosition(w3)
    passengers.worldPos(p, 1.2, v3)
    const car = train.cars[p.ci]
    const worldYaw = Math.atan2(w3.x - v3.x, w3.z - v3.z)
    const inCoach = combat.dev.state && isPlayerIn(p.ci)
    const bodyGoal = inCoach ? worldYaw - car.yaw : Math.PI
    p.yaw += wrap(bodyGoal - p.yaw) * Math.min(1, dt * 4)
    switch (a.phase) {
      case 'stand':
        if (a.t > 0.6) {
          a.phase = 'throw'
          a.t = 0
          p.goal.protest = 1 // arms fling up: off it comes
        }
        break
      case 'throw':
        if (a.t > 0.35 && !a.thrown) {
          a.thrown = true
          throwOff(a)
        }
        if (a.t > 0.8) {
          p.goal.protest = 0
          a.phase = 'fight'
          a.t = 0
        }
        break
      case 'fight': {
        pose.aimHand = 1
        pose.aim = Math.min(1, pose.aim + dt * 4)
        pose.aimYaw = wrap(worldYaw - (car.yaw + p.yaw))
        pose.aimPitch = Math.max(-0.4, Math.min(0.4, Math.atan2(w3.y - 0.3 - v3.y, Math.hypot(w3.x - v3.x, w3.z - v3.z))))
        p.ctlYaw = Math.max(-1, Math.min(1, pose.aimYaw * 0.8))
        if (a.burst === 0) {
          a.fireT -= dt
          if (a.fireT <= 0) {
            a.burst = Math.floor(rr(REVEAL.fire.burst[0], REVEAL.fire.burst[1] + 1))
            a.shotT = 0.25
          }
        } else {
          a.shotT -= dt
          if (a.shotT <= 0) {
            shoot(a, inCoach)
            a.burst--
            a.shotT = REVEAL.fire.gap
            if (!a.burst) a.fireT = rr(...REVEAL.fire.every)
          }
        }
        break
      }
      case 'beaten':
        // On the floor, hands up, dazed.
        pose.aim = Math.max(0, pose.aim - dt * 4)
        pose.sit = Math.min(1, pose.sit + dt * 3)
        pose.splay = Math.min(1, pose.splay + dt * 3)
        p.goal.protest = 0.7
        p.goal.shake = a.t < 2 ? 1 : 0
        break
    }
    if (a.flashT > 0) {
      a.flashT -= dt
      if (a.flashT <= 0) for (const part of p.parts) passengers.crowd.setColor(part, part.color)
    }
  }
  function isPlayerIn(ci) {
    return combat.playerCar === ci
  }
  function shoot(a, inCoach) {
    const p = a.p
    passengers.bonePos(p, BONE.handR, 0, -0.36, 0.035, muzzle)
    sfx.play('bshot', muzzle)
    effects?.flash(muzzle.x, muzzle.y, muzzle.z, 0.6)
    if (inCoach) {
      combat.takeShot(muzzle, 4, out, REVEAL.accuracy * (combat.ducking ? 0.5 : 1))
    } else {
      // Out of the window at nobody in particular.
      out.set(Math.random() < 0.5 ? -1.47 : 1.47, 2.4 + Math.random() * 0.6, p.z + (Math.random() - 0.5) * 3)
      v3.copy(out).applyMatrix4(train.cars[p.ci].body.matrixWorld)
      w3.set(Math.sign(out.x), 0, 0).transformDirection(train.cars[p.ci].body.matrixWorld)
      effects?.impact('glass', v3.x, v3.y, v3.z, w3.x, w3.y, w3.z, p.ci, out)
    }
  }

  // --- Your aim against the coach passengers ---
  const oc = new Vector3()
  const res = { t: 0, p: null, honest: true, head: false }
  function sphere(o, d, c, rad, max) {
    oc.subVectors(o, c)
    const b = oc.dot(d)
    const cc = oc.lengthSq() - rad * rad
    const disc = b * b - cc
    if (disc < 0) return -1
    const t = -b - Math.sqrt(disc)
    return t > 0 && t < max ? t : -1
  }
  function raycast(o, d, max) {
    res.p = null
    res.t = max
    for (const p of passengers.pool) {
      if (!p.alive || p.space !== 'car' || p.dist > 16 || p.hidden) continue
      const s = p.look.scale
      passengers.bonePos(p, BONE.head, 0, 0.2 * s, 0, v3)
      let t = sphere(o, d, v3, 0.3 * s, res.t)
      let head = t > 0
      passengers.bonePos(p, BONE.spine, 0, 0.2 * s, 0, w3)
      const t2 = sphere(o, d, w3, 0.32 * s * p.look.build, t > 0 ? t : res.t)
      if (t2 > 0) {
        t = t2
        head = false
      }
      if (t > 0) {
        res.t = t
        res.p = p
        res.head = head
      }
    }
    if (!res.p) return null
    const a = active.find((q) => q.p === res.p)
    res.honest = !(a && a.phase === 'fight')
    return res
  }
  function hit(f, dir, damage = 1) {
    const a = active.find((q) => q.p === f.p)
    if (!a || a.phase !== 'fight') return
    const p = a.p
    a.health -= (f.head ? 2 : 1) * damage
    a.flashT = 0.14
    for (const part of p.parts) passengers.crowd.setColor(part, '#fff8ec')
    passengers.bonePos(p, BONE.head, 0, 0.2, 0, v3)
    sfx.play('grunt_ow', v3, { rate: voiceRate(p.look) })
    void dir
    if (a.health <= 0) {
      a.phase = 'beaten'
      a.t = 0
      a.burst = 0
      p.ctlYaw = null
      sfx.play('thud', v3.setY(v3.y - 1))
      hud.banner('Outlaw down!', 'Hands up till the next stop', 'good', 2.4)
      director.request('reveal' + p.id, false)
    }
  }

  return {
    raycast,
    hit,
    // A jumper got in (bandits/jumpers.js): a coach fight, as with a revealed outlaw.
    intrude(p) {
      p.letThrough = true
      begin(p)
    },
    setEffects(e) {
      effects = e
    },
    update(dt) {
      if (stations.stopped) return
      for (const q of queue.slice()) {
        q.t -= dt
        if (q.t > 0) continue
        const p = q.p
        queue.splice(queue.indexOf(q), 1)
        if (p.alive && p.space === 'car' && p.state === 'seated' && COACHES.includes(p.ci)) begin(p)
      }
    },
    // Dev: reveal the first outlaw aboard now (or seat one first and reveal it).
    now() {
      let p = passengers.pool.find((q) => q.alive && q.space === 'car' && q.state === 'seated' && q.look.outlaw && !q.revealDone)
      if (!p) p = passengers.devSeatOutlaw?.()
      if (!p) return 'nobody to reveal'
      p.letThrough = true
      begin(p)
      return p.look.outlaw?.name ?? 'outlaw'
    },
    get queued() {
      return queue.map((q) => ({ name: q.p.look.outlaw?.name, in: +q.t.toFixed(1) }))
    },
    get active() {
      return active.map((a) => ({ name: a.p.look.outlaw?.name, phase: a.phase, health: a.health }))
    },
  }
}
