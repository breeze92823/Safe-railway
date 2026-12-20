import { Group, Mesh, MeshStandardMaterial, TorusGeometry, BoxGeometry, Vector3 } from 'three'
import { ARREST, INSPECTION, STATION } from '../config.js'
import { vibrate } from '../audio/engineAudio.js'
import { BONE } from '../passengers/look.js'

// The arrest. The sheriff steps in beside the passenger and takes their arm; the
// wrists go behind their back and the cuffs click shut (ratchet, glint, a buzz on
// phones); a short struggle (outlaws twist and grunt, boots scuffling up dust;
// honest passengers protest, shaking their heads); then the sheriff drags them off
// the platform along the track edge into the station building, heels sliding, and
// walks back to his post. One arrest at a time: a second one waits for the sheriff.
//
// Both are scripted passengers (passengers.script); positions are station space.

const A = ARREST
const IN = INSPECTION
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const P = STATION.platform
// Height (station y) along the platform's head end: the top, then down two steps to the sand.
const stepY = (u) => P.top * (1 - Math.max(0, Math.min(1, (u - P.u1) / 0.9)))

export function createArrest({ scene, passengers, particles, sfx, quality }) {
  // Two pooled cuff sets (an arrest under way and one waiting).
  const mat = new MeshStandardMaterial({ color: A.cuffColor, roughness: 0.3, metalness: 0.9 })
  const ringGeo = new TorusGeometry(0.048, 0.011, 6, 14)
  const chainGeo = new BoxGeometry(0.012, 0.012, 1)
  const cuffSets = [0, 1].map(() => {
    const g = new Group()
    const a = new Mesh(ringGeo, mat)
    const b = new Mesh(ringGeo, mat)
    const chain = new Mesh(chainGeo, mat)
    g.add(a, b, chain)
    g.visible = false
    scene.add(g)
    return { g, a, b, chain, busy: false }
  })
  const va = new Vector3()
  const vb = new Vector3()
  const vc = new Vector3()

  function placeCuffs(set, p, k) {
    passengers.bonePos(p, BONE.handL, 0, 0.0, 0, va)
    passengers.bonePos(p, BONE.handR, 0, 0.0, 0, vb)
    // Before they close, the cuffs hang from the sheriff's hand.
    set.a.position.copy(va)
    set.b.position.copy(vb)
    set.a.lookAt(vb)
    set.b.lookAt(va)
    vc.addVectors(va, vb).multiplyScalar(0.5)
    set.chain.position.copy(vc)
    set.chain.lookAt(vb)
    set.chain.scale.set(1, 1, Math.max(0.01, va.distanceTo(vb) - 0.08))
    set.g.visible = k > 0
  }

  const jobs = [] // { p, honest, t, phase, set, done }
  const T = { x: 0, y: 0, z: 0, yaw: 0 }

  function dust(p, y = 0.05, n = 2) {
    if (quality() < 0.1 && Math.random() < 0.5) return
    passengers.worldPos(p, y, va)
    for (let i = 0; i < n; i++) particles.emit('dust', va.x + (Math.random() - 0.5) * 0.4, va.y, va.z + (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8, 0.6)
  }

  // Sheriff's scripted walk; returns true when the path is done.
  function walk(s, dt) {
    return passengers.step(s, dt)
  }

  function start(job) {
    const { p } = job
    p.script = () => {}
    const s = p.st?.sheriff
    job.s = s?.alive ? s : null
    job.t = 0
    job.phase = 'approach'
    job.set = cuffSets.find((c) => !c.busy) ?? cuffSets[0]
    job.set.busy = true
    p.focus = true
    if (job.s) {
      job.s.focus = true
      passengers.script(job.s, () => {})
      passengers.setPath(job.s, [p.x + 0.05, p.z + 0.62])
      job.s.maxSpeed = 1.8
    }
    // First reaction.
    if (job.honest) {
      p.goal.protest = 1
      p.goal.shake = 1
      p.talkFor = 1.6
      sfx.play('grunt_protest', passengers.worldPos(p, 1.6, va), { rate: job.rate })
    } else {
      p.goal.struggle = 0.35
      p.ctlYaw = 0.9
      sfx.play('grunt_effort', passengers.worldPos(p, 1.6, va), { rate: job.rate })
    }
  }

  function tick(job, dt) {
    const { p, s } = job
    job.t += dt
    if (!p.alive) return finish(job)
    switch (job.phase) {
      case 'approach': {
        const there = s ? walk(s, dt) : job.t > A.approach
        if (s) s.yaw += wrap(Math.atan2(p.x - s.x, p.z - s.z) - s.yaw) * Math.min(1, dt * 6)
        if (there || job.t > 3) {
          job.phase = 'cuff'
          job.t = 0
          if (s) {
            s.speed = 0
            s.goal.hold = 1
          }
          p.goal.protest = 0
          p.goal.cuffed = 1
          p.ctlYaw = s ? 0.7 : null
        }
        break
      }
      case 'cuff': {
        if (s) s.yaw += wrap(Math.atan2(p.x - s.x, p.z - s.z) - s.yaw) * Math.min(1, dt * 6)
        const k = job.t / A.cuff
        placeCuffs(job.set, p, k > 0.45 ? 1 : 0)
        if (k > 0.45 && !job.clicked) {
          job.clicked = true
          passengers.bonePos(p, BONE.handL, 0, 0, 0, va)
          sfx.play('cuffs', va)
          vibrate(30)
          for (let i = 0; i < 6; i++) particles.emit('spark', va.x, va.y, va.z, (Math.random() - 0.5) * 1.5, Math.random() * 1.2, (Math.random() - 0.5) * 1.5, 0.35)
          job.onCuffed?.()
        }
        if (k >= 1) {
          job.phase = 'struggle'
          job.t = 0
          p.goal.struggle = job.honest ? 0.35 : 1
          p.goal.shake = job.honest ? 1 : 0.3
        }
        break
      }
      case 'struggle': {
        placeCuffs(job.set, p, 1)
        job.beat = (job.beat ?? 0) - dt
        if (job.beat <= 0) {
          job.beat = 0.38 + Math.random() * 0.2
          sfx.play('scuffle', passengers.worldPos(p, 0.1, va))
          dust(p, 0.05, 3)
          if (Math.random() < 0.55) {
            sfx.play(job.honest ? 'grunt_protest' : 'grunt_effort', passengers.worldPos(p, 1.6, va), { rate: job.rate })
            p.talkFor = 0.5
          }
        }
        if (s) s.goal.struggle = job.honest ? 0.1 : 0.4 // braced against it
        if (job.t >= A.struggle) {
          job.phase = 'drag'
          job.t = 0
          p.goal.struggle = job.honest ? 0 : 0.35
          p.goal.drag = job.honest ? 0.35 : 1
          if (s) {
            s.goal.struggle = 0
            s.maxSpeed = A.dragSpeed
            s.free = true
            // Along the open end of the platform (away from the line and the inspector), down
            // the end steps and off toward the town.
            passengers.setPath(s, A.route)
          }
          passengers.dropFromLine(p) // the next one may step up
          job.onDragged?.()
        }
        break
      }
      case 'drag': {
        placeCuffs(job.set, p, 1)
        let done = job.t > 14
        if (s) {
          done = walk(s, dt) || done
          // The prisoner is pulled along behind the sheriff's right hand.
          const dir = s.yaw
          const bx = s.x - Math.sin(dir) * 0.62 + Math.cos(dir) * 0.22
          const bz = s.z - Math.cos(dir) * 0.62 - Math.sin(dir) * 0.22
          const d = Math.hypot(bx - p.x, bz - p.z)
          p.speed = s.speed
          p.x += (bx - p.x) * Math.min(1, dt * 6)
          p.z += (bz - p.z) * Math.min(1, dt * 6)
          if (d > 0.02) p.yaw += wrap(Math.atan2(s.x - p.x, s.z - p.z) - p.yaw) * Math.min(1, dt * 5)
        } else {
          p.speed = 0
          done = job.t > 2
        }
        // Down the end steps (station y follows the steps off the platform's end).
        if (s) s.y = stepY(s.z)
        p.y = stepY(p.z)
        job.heel = (job.heel ?? 0) - dt
        if (job.heel <= 0 && !job.honest) {
          job.heel = 0.3
          dust(p, 0.02, 1)
          if (Math.random() < 0.3) sfx.play('scuffle', passengers.worldPos(p, 0.1, va), { gain: 0.6 })
        }
        if (job.honest) {
          job.beat = (job.beat ?? 0) - dt
          if (job.beat <= 0) {
            job.beat = 1.1 + Math.random() * 0.6
            sfx.play('grunt_protest', passengers.worldPos(p, 1.6, va), { rate: job.rate })
            p.talkFor = 0.8
          }
        }
        if (done) {
          job.set.g.visible = false
          job.set.busy = false
          passengers.remove(p) // into the lock-up
          job.phase = 'return'
          job.t = 0
          if (s) {
            s.goal.hold = 0
            s.maxSpeed = 1.4
            const back = []
            for (let i = A.route.length - 4; i >= 0; i -= 2) back.push(A.route[i], A.route[i + 1])
            back.push(IN.sheriff.v, IN.sheriff.u)
            passengers.setPath(s, back)
          }
        }
        break
      }
      case 'return': {
        if (s) s.y = stepY(s.z)
        if (!s || walk(s, dt) || job.t > 16) {
          if (s?.alive) {
            s.free = false
            s.y = STATION.platform.top
            s.script = null
            s.state = 'guard'
            s.focus = false
            s.speed = 0
            if (job.t > 16) {
              s.x = IN.sheriff.v
              s.z = IN.sheriff.u
            }
          }
          finish(job)
        }
        break
      }
    }
  }

  function finish(job) {
    job.set.g.visible = false
    job.set.busy = false
    const i = jobs.indexOf(job)
    if (i >= 0) jobs.splice(i, 1)
    job.done?.()
    if (jobs.length) start(jobs[0])
  }

  return {
    // Arrest p. cb: { onCuffed, onDragged, done }. rate: voice pitch.
    arrest(p, honest, rate, cb = {}) {
      const job = { p, honest, rate, ...cb, phase: 'wait', t: 0 }
      passengers.script(p, () => {}, true) // holds the spot until dragged away
      p.faceYaw = null
      jobs.push(job)
      if (jobs.length === 1) start(job)
      else {
        // The sheriff is busy: they wait aside by his post (freeing the spot for the next
        // passenger), hands up and protesting, or shifting and eyeing the exits.
        passengers.dropFromLine(p)
        job.onDragged?.()
        job.onDragged = null
        const k = jobs.length - 2
        passengers.setPath(p, [IN.queue.v + 0.4, IN.sheriff.u + 0.9 + k * 0.7])
        p.maxSpeed = 1.1
        p.script = (q, dt) => {
          if (passengers.step(q, dt)) {
            q.speed = 0
            q.yaw += wrap(-Math.PI / 2 - q.yaw) * Math.min(1, dt * 3)
          }
        }
        p.goal.protest = honest ? 1 : 0
        p.goal.struggle = honest ? 0 : 0.3
      }
      return job
    },
    get busy() {
      return jobs.length > 0
    },
    get phase() {
      return jobs[0]?.phase ?? null
    },
    update(dt) {
      if (jobs.length && jobs[0].phase !== 'wait') tick(jobs[0], dt)
    },
    // The train left: whoever is still on the platform is taken in at once.
    flush() {
      for (const job of jobs.slice()) {
        if (job.p.alive) passengers.remove(job.p)
        job.onDragged?.()
        if (job.s?.alive) {
          job.s.free = false
          job.s.y = STATION.platform.top
          job.s.script = null
          job.s.state = 'guard'
          job.s.focus = false
          job.s.goal.hold = 0
          job.s.x = IN.sheriff.v
          job.s.z = IN.sheriff.u
        }
        job.set && ((job.set.g.visible = false), (job.set.busy = false))
        job.done?.()
      }
      jobs.length = 0
    },
  }
}
