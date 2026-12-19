import { BoxGeometry, BufferAttribute, Color, Mesh, MeshStandardMaterial } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { PLATFORM, TRAIN } from './config.js'
import { origin, onRebase } from './origin.js'
import { RAPIER, addFixed } from './physics.js'
import * as physics from './physics.js'
import { gradeAt, heightAt, sampleAt } from './track.js'

// Placeholder platform markers for testing a Smooth Stop (real stations are
// Phase 4): a plank platform beside the line with a striped post at each end.
// Stop the train with the cab between the posts. Markers sit on level track,
// one ahead at a time (two meshes pooled: the active one and the one behind),
// each a single vertex-coloured mesh with one box collider.
//
// Arc lengths: the train runs toward increasing s; the cab centre is at
// engine s - TRAIN.cab.z (car space +Z points backward).

const P = PLATFORM
const C = Object.fromEntries(Object.entries(P.colors).map(([k, v]) => [k, new Color(v)]))

function colored(geo, color) {
  const n = geo.attributes.position.count
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    col[i * 3] = color.r
    col[i * 3 + 1] = color.g
    col[i * 3 + 2] = color.b
  }
  geo.setAttribute('color', new BufferAttribute(col, 3))
  return geo.index ? geo.toNonIndexed() : geo
}
function box(parts, w, h, d, x, y, z, color) {
  const g = new BoxGeometry(w, h, d)
  g.translate(x, y, z)
  parts.push(colored(g, color))
}

// Local space: +Z along the track (toward higher s), +X away from the rails (left of the line). Origin at the near post's foot.
function buildGeometry() {
  const parts = []
  const L = P.length
  const W = P.width
  const H = P.height
  box(parts, W, H, L + 2, W / 2, H / 2, L / 2, C.board)
  box(parts, 0.25, 0.06, L + 2, 0.12, H + 0.03, L / 2, C.edge) // painted edge
  for (const z of [0, L]) {
    for (let k = 0; k < 6; k++) box(parts, 0.22, 0.5, 0.22, -0.35, H + 0.25 + k * 0.5, z, k % 2 ? C.postB : C.postA)
    box(parts, 0.9, 0.5, 0.08, -0.35, H + 3.3, z, C.sign) // sign board
    box(parts, 0.7, 0.3, 0.1, -0.35, H + 3.3, z, z === 0 ? C.postB : C.postA)
  }
  const g = mergeGeometries(parts)
  for (const p of parts) p.dispose()
  return g
}

export function createPlatforms(scene) {
  const geometry = buildGeometry()
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
  const tmp = { x: 0, z: 0, heading: 0 }

  const markers = [0, 1].map(() => {
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.visible = false
    scene.add(mesh)
    return { mesh, s: 0, active: false, collider: null, ax: 0, az: 0, y: 0 }
  })
  let current = 0 // index into markers of the one ahead
  let nextS = TRAIN.startS + P.first

  // First s >= from where the line is level from 30 m before to 30 m after the platform.
  function levelSpot(from) {
    for (let s = from; s < from + P.flatSearch; s += 10) {
      let ok = true
      for (let t = s - 30; t <= s + P.length + 30 && ok; t += 5) if (Math.abs(gradeAt(t)) > 0.0008) ok = false
      if (ok) return s
    }
    return from
  }

  function place(m, s) {
    m.s = levelSpot(s)
    m.active = true
    // Origin: the near post, `side` m left of the rails (the telegraph poles are on the right).
    sampleAt(m.s, tmp)
    m.ax = tmp.x - Math.cos(tmp.heading) * P.side
    m.az = tmp.z - Math.sin(tmp.heading) * P.side
    // Local +Z along the line, +X away from it (to the left): yaw from the heading at the middle.
    sampleAt(m.s + P.length / 2, tmp)
    const yaw = Math.PI - tmp.heading
    m.y = heightAt(m.s)
    m.mesh.position.set(m.ax - origin.x, m.y, m.az - origin.z)
    m.mesh.rotation.y = yaw
    m.mesh.visible = true
    m.mesh.updateMatrixWorld()
    if (m.collider) physics.world.removeCollider(m.collider, false)
    // Collider over the board (centre in local (W/2, H/2, L/2)).
    const cx = Math.cos(yaw)
    const sx = Math.sin(yaw)
    const lx = P.width / 2
    const lz = P.length / 2
    m.collider = addFixed(
      RAPIER.ColliderDesc.cuboid(P.width / 2, P.height / 2, P.length / 2 + 1),
      { x: m.mesh.position.x + lx * cx + lz * sx, y: m.y + P.height / 2, z: m.mesh.position.z - lx * sx + lz * cx },
      { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    )
  }

  onRebase((dx, dz) => {
    for (const m of markers) {
      if (!m.active) continue
      m.mesh.position.set(m.ax - origin.x, m.y, m.az - origin.z)
      if (m.collider) {
        const t = m.collider.translation()
        m.collider.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz })
      }
    }
  })

  place(markers[0], nextS)

  // Stop detection.
  let movedSince = false // the train got going since the last stop
  let stillFor = 0
  const listeners = []
  const result = { kind: '', distance: 0 }

  function advance(fromS) {
    const old = markers[current]
    current = 1 - current
    place(markers[current], Math.max(fromS + 200, old.s + P.spacing))
    // The passed one stays visible behind the train until it is reused.
  }

  return {
    // Cab centre arc length -> metres to the near post (negative once past it), or null.
    distanceTo(cabS) {
      const m = markers[current]
      return m.active ? m.s - cabS : null
    },
    onStop(fn) {
      listeners.push(fn)
    },
    // Dev: put the marker this far ahead of the cab.
    placeAhead(cabS) {
      place(markers[current], cabS + P.devAhead)
    },
    update(dt, trainS, speed) {
      const m = markers[current]
      const cabS = trainS - TRAIN.cab.z
      if (Math.abs(speed) > 2) movedSince = true
      // Ran well past without stopping: count it missed, move on.
      if (m.active && cabS > m.s + P.length + 600) advance(cabS)
      if (Math.abs(speed) < 0.05) stillFor += dt
      else stillFor = 0
      if (!movedSince || stillFor < 0.5 || !m.active) return
      movedSince = false
      const into = cabS - m.s
      if (into >= 0 && into <= P.length) {
        result.kind = 'smooth'
        result.distance = Math.min(into, P.length - into)
        for (const fn of listeners) fn(result)
        advance(cabS)
      } else if (into > P.length && into < P.length + 500) {
        result.kind = 'overshoot'
        result.distance = into - P.length
        for (const fn of listeners) fn(result)
      } else if (into < 0 && into > -400) {
        result.kind = 'short'
        result.distance = -into
        for (const fn of listeners) fn(result)
      }
    },
  }
}
