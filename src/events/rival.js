import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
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

export function createRivalWorld({ scene, train, hud, sfx }) {
  const geo = new BoxGeometry(2.9, 3.4, 1)
  geo.translate(0, 1.9, 0)
  const mat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, flatShading: true })
  const mesh = new InstancedMesh(geo, mat, 4)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.castShadow = false
  const cols = ['#23232a', '#8a2e1e', '#7a3b22', '#6a3322']
  for (let i = 0; i < 4; i++) mesh.setColorAt(i, new Color(cols[i]))
  scene.add(mesh)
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
        const s = r.sR - i * (LEN[i] + GAP) - (i ? 0 : 0)
        sampleAt(s, o)
        const cs = Math.cos(o.heading)
        const sn = Math.sin(o.heading)
        const lat = r.side * RIVAL.side
        q.setFromAxisAngle(UP, Math.PI - o.heading)
        p3.set(o.x + cs * lat - origin.x, heightAt(s), o.z + sn * lat - origin.z)
        sc.set(1, 1, LEN[i])
        m4.compose(p3, q, sc)
        mesh.setMatrixAt(i, m4)
      }
      sc.set(1, 1, 1)
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}
