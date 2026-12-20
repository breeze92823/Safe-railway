import { BoxGeometry, BufferAttribute, Color, CylinderGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RIVAL } from '../config.js'
import { origin } from '../origin.js'
import { rivalPos } from '../shared/hazards.js'
import { heightAt, sampleAt } from '../track.js'

// The rival train, the client side (Phase 16d). The RULES live in shared/hazards.js (kind 'rival': the room runs them for a crew,
// events/events.js runs the same code solo); the race is on the engineer's pace only, so it is the same for solo, duo and trio.
// Here: one InstancedMesh of 4 boxes (a dark loco and three red cars) on a parallel track RIVAL.side m beside the line, placed each
// frame from the SAME function the rules use (rivalPos) clocked from the moment the event arrived: 4 samples of the track, one draw, no
// allocation. A chip tells where the finish line is and who leads; the books (win bonus / lost race) come from the rules.
const LEN = [9, 12, 12, 12]
const GAP = 1.2
const o = {}
const m4 = new Matrix4()
const q = new Quaternion()
const p3 = new Vector3()
const sc = new Vector3(1, 1, 1)
const UP = new Vector3(0, 1, 0)

// Phase 17c: a real silhouette instead of four boxes. The loco (boiler, stack, dome, cab, cowcatcher, headlight, two rows of wheels) and the
// cars (body, roof ridge, window strips, bogies) are each ONE merged vertex-coloured geometry in real metres: two instanced draws in all.
function part(geo, hex, x = 0, y = 0, z = 0) {
  geo.translate(x, y, z)
  const g = geo.index ? geo.toNonIndexed() : geo
  const c = new Color(hex)
  const n = g.attributes.position.count
  const a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    a[i * 3] = c.r
    a[i * 3 + 1] = c.g
    a[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new BufferAttribute(a, 3))
  g.deleteAttribute('uv')
  return g
}
const cylZ = (r, len, seg = 14) => new CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2)
const cylX = (r, len, seg = 14) => new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2)
function locoGeometry() {
  const L = []
  L.push(part(new BoxGeometry(1.5, 0.5, 8.6), '#2b2b32', 0, 0.95, 0)) // frame
  L.push(part(cylZ(0.95, 5.4, 16), '#2a2d36', 0, 2.2, -1.6)) // boiler
  L.push(part(cylZ(0.5, 0.2, 12), '#b88a3a', 0, 2.2, -4.35)) // smokebox ring
  L.push(part(cylX(0.34, 0.5, 8).rotateZ(Math.PI / 2).rotateX(0), '#17171a', 0, 3.85, -3.4)) // stack stem (vertical)
  L.push(part(new CylinderGeometry(0.62, 0.3, 0.55, 10), '#17171a', 0, 4.35, -3.4)) // stack flare
  L.push(part(new SphereGeometry(0.5, 10, 8), '#c79a3e', 0, 3.2, -1.5)) // steam dome
  L.push(part(new BoxGeometry(2.9, 2.7, 2.6), '#8a2e1e', 0, 2.45, 2.55)) // cab
  L.push(part(new BoxGeometry(3.2, 0.2, 3.0), '#2b2b32', 0, 3.9, 2.55)) // cab roof
  L.push(part(new BoxGeometry(0.05, 0.9, 1.6), '#9ec3d6', 1.46, 2.9, 2.55)) // cab windows
  L.push(part(new BoxGeometry(0.05, 0.9, 1.6), '#9ec3d6', -1.46, 2.9, 2.55))
  L.push(part(new BoxGeometry(2.2, 0.9, 1.2), '#23232a', 0, 0.75, -5.1)) // cowcatcher
  L.push(part(new SphereGeometry(0.3, 8, 6), '#fff0b0', 0, 2.6, -4.55)) // headlight
  for (const sx of [-1, 1]) for (const z of [-3.0, -1.0, 1.0]) L.push(part(cylX(0.9, 0.18, 14), '#17171a', sx * 0.95, 0.9, z)) // drivers
  L.push(part(new BoxGeometry(0.08, 0.14, 4.2), '#b88a3a', 1.05, 0.95, -1.0)) // side rods
  L.push(part(new BoxGeometry(0.08, 0.14, 4.2), '#b88a3a', -1.05, 0.95, -1.0))
  return mergeGeometries(L)
}
function carGeometry() {
  const L = []
  L.push(part(new BoxGeometry(2.8, 2.3, 11.6), '#8a3a24', 0, 2.55, 0)) // body
  L.push(part(new BoxGeometry(2.2, 0.35, 11.2), '#3b3532', 0, 3.85, 0)) // roof ridge
  L.push(part(new BoxGeometry(2.7, 0.15, 11.8), '#2b2b32', 0, 3.7, 0)) // eaves
  for (const sx of [-1, 1]) L.push(part(new BoxGeometry(0.05, 0.7, 10.2), '#1d2a33', sx * 1.41, 2.9, 0)) // window strips
  for (const z of [-4.2, 4.2]) L.push(part(new BoxGeometry(2.4, 0.5, 2.6), '#17171a', 0, 0.75, z)) // bogies
  for (const sx of [-1, 1]) for (const z of [-4.9, -3.5, 3.5, 4.9]) L.push(part(cylX(0.45, 0.14, 10), '#17171a', sx * 1.0, 0.5, z))
  return mergeGeometries(L)
}

export function createRivalWorld({ scene, train, hud, sfx, particles = null }) {
  const mat = new MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.8, flatShading: true })
  const loco = new InstancedMesh(locoGeometry(), mat, 1)
  const cars = new InstancedMesh(carGeometry(), mat, 3)
  const mesh = { set visible(v) { loco.visible = cars.visible = v } }
  for (const m of [loco, cars]) {
    m.frustumCulled = false
    m.castShadow = false
    m.visible = false
    scene.add(m)
  }
  let puff = 0
  const r = { on: false, id: 0, s0: 0, v0: 0, vr: 0, line: 0, side: 1, t: 0, won: -1, sR: 0 }

  function handle(ev) {
    if (ev.k === 'haz' && ev.kind === 'rival') {
      Object.assign(r, { on: true, id: ev.id, s0: ev.s0, v0: ev.v0, vr: ev.vr, line: ev.line, side: ev.side, t: 0, won: -1 })
      mesh.visible = true
      hud.banner('Rival train!', 'Race it to the line before the station', 'bad', 2.8)
      sfx?.play?.('whistle', null, { rate: 1.3 })
    } else if (ev.k === 'raceEnd') {
      r.won = ev.won
      if (ev.won) hud.banner('You won the race!', ev.amount ? `+$${ev.amount}` : '', 'good', 2.8)
      else hud.banner('The rival got there first', ev.amount ? `-$${ev.amount}` : '', 'bad', 2.8)
    } else if (ev.k === 'rivalEnd') {
      r.on = false
      mesh.visible = false
    }
  }

  return {
    handle,
    get state() {
      return r
    },
    // The events chip: where the line is and who is ahead.
    text() {
      if (!r.on) return ''
      if (r.won >= 0) return r.won ? 'RIVAL beaten' : 'RIVAL won'
      const mine = Math.max(0, Math.round(r.line - train.s))
      const theirs = Math.max(0, Math.round(r.line - r.sR))
      return `RIVAL TRAIN · line in ${mine} m · ${theirs < mine ? 'they lead' : 'you lead'}`
    },
    update(dt) {
      if (!r.on) return
      r.t += dt
      r.sR = rivalPos(r, r.t)
      for (let i = 0; i < 4; i++) {
        const s = r.sR - i * (LEN[i] + GAP)
        sampleAt(s, o)
        const cs = Math.cos(o.heading)
        const sn = Math.sin(o.heading)
        const lat = r.side * RIVAL.side
        q.setFromAxisAngle(UP, i === 0 ? -o.heading : Math.PI - o.heading) // the loco's nose points the way it runs (the cars are symmetric)
        p3.set(o.x + cs * lat - origin.x, heightAt(s), o.z + sn * lat - origin.z)
        m4.compose(p3, q, sc)
        if (i === 0) loco.setMatrixAt(0, m4)
        else cars.setMatrixAt(i - 1, m4)
        if (i === 0 && particles) {
          // Smoke from the stack: a puff every so often while the loco is within sight (pooled sprites, none created here).
          puff -= dt
          if (puff <= 0 && Math.hypot(p3.x, p3.z) < 220) {
            puff = 0.16
            particles.emit('smoke', p3.x, p3.y + 4.8, p3.z, (Math.random() - 0.5) * 0.6, 2.2, (Math.random() - 0.5) * 0.6, 1.4)
          }
        }
      }
      loco.instanceMatrix.needsUpdate = true
      cars.instanceMatrix.needsUpdate = true
    },
  }
}
