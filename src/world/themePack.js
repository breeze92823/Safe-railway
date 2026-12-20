import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { SCENERY, THEMES, TERRAIN } from '../config.js'
import { origin } from '../origin.js'
import { RAPIER, addFixed } from '../physics.js'
import { mulberry32 } from '../textures.js'
import { heightAt as trackHeightAt, sampleAt } from '../track.js'
import { ITEM, createInstanceSet, disposeTree } from './packs.js'
import { enqueue } from './stream.js'

// The worlds of Routes 3-6 (Phase 16a): ONE code-split module, four themes (hills, trestle, pass, coast).
// Each theme is data (config.js THEMES): its scenery kinds, one InstancedMesh each for every chunk; a ring of far
// peaks (one merged mesh, one draw, unlit like Route 1's mesas); for the coast a flat sea that follows the train
// (one draw); for the trestle the 60 m timber bridge over the gorge (one merged mesh, one draw). Built in small
// tasks across frames (world/stream.js), so nothing here stalls one. Low: fewer instances (the terrain's density
// cut), the same single ring, no extra shadow casters (only pines and palms cast; rocks and scrub never).

const SIZE = TERRAIN.chunkSize
void SIZE
const MAX_CHUNKS = 200
const SMALL = new Set(['scrub', 'spoil', 'orchard'])

// --- Geometry (all merged, a few dozen triangles each) ---------------------------------------------------
function makePine() {
  const parts = []
  for (const [y, r, h] of [[0.9, 1.5, 2.6], [2.5, 1.15, 2.3], [4.0, 0.8, 2.0]]) {
    const c = new ConeGeometry(r, h, 6, 1, true)
    c.translate(0, y + h / 2 - 0.2, 0)
    parts.push(c)
  }
  const t = new CylinderGeometry(0.16, 0.2, 1.1, 5, 1, true)
  t.translate(0, 0.5, 0)
  parts.push(t)
  return mergeGeometries(parts)
}
function makePalm() {
  const parts = []
  const trunk = new CylinderGeometry(0.16, 0.26, 5.2, 5, 1, true)
  trunk.translate(0, 2.6, 0)
  parts.push(trunk)
  for (let i = 0; i < 6; i++) {
    const f = new ConeGeometry(0.34, 3, 3, 1, true)
    f.rotateZ(Math.PI / 2 - 0.35)
    f.translate(1.35, 5.2, 0)
    f.rotateY((i / 6) * Math.PI * 2)
    parts.push(f)
  }
  return mergeGeometries(parts)
}
function makeOrchard() {
  const trunk = new CylinderGeometry(0.13, 0.17, 1.1, 5, 1, true)
  trunk.translate(0, 0.55, 0)
  const crown = new SphereGeometry(1.05, 6, 4)
  crown.translate(0, 1.9, 0)
  return mergeGeometries([trunk, crown])
}
function makeRock() {
  const g = new DodecahedronGeometry(1, 0)
  const p = g.attributes.position
  const rand = mulberry32(91)
  const seen = new Map()
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`
    if (!seen.has(key)) seen.set(key, 0.75 + rand() * 0.5)
    const k = seen.get(key)
    p.setXYZ(i, p.getX(i) * k * 1.25, p.getY(i) * k * 0.85, p.getZ(i) * k)
  }
  g.computeVertexNormals()
  g.translate(0, 0.35, 0)
  return g
}
function makeScrub() {
  const g = new IcosahedronGeometry(0.7, 0)
  g.scale(1, 0.6, 1)
  g.translate(0, 0.25, 0)
  return g
}
function makeSpoil() {
  const g = new ConeGeometry(2.6, 2.2, 7, 1, true)
  g.translate(0, 1.0, 0)
  return g
}
function makeHeadframe() {
  // An old mine's headframe: an A-frame of timbers with a wheel house on top.
  const parts = []
  const beam = (x, rot) => {
    const b = new BoxGeometry(0.28, 7.4, 0.28)
    b.rotateZ(rot)
    b.translate(x, 3.5, 0)
    return b
  }
  parts.push(beam(-1.3, -0.3), beam(1.3, 0.3))
  const top = new BoxGeometry(1.6, 1.0, 1.0)
  top.translate(0, 7.1, 0)
  parts.push(top)
  const brace = new BoxGeometry(3.4, 0.2, 0.2)
  brace.translate(0, 2.4, 0)
  parts.push(brace)
  const house = new BoxGeometry(3, 2.2, 2.4)
  house.translate(2.6, 1.1, 0)
  parts.push(house)
  return mergeGeometries(parts.map((p) => p.toNonIndexed()))
}
const MAKERS = { pine: makePine, palm: makePalm, orchard: makeOrchard, rock: makeRock, scrub: makeScrub, spoil: makeSpoil, headframe: makeHeadframe }
const ROUGH = { pine: 0.9, palm: 0.9, orchard: 0.9, rock: 0.95, scrub: 1, spoil: 1, headframe: 0.95 }
const SHADOW = new Set(['pine', 'palm', 'headframe'])

// --- The ring of far peaks ---------------------------------------------------------------------------------
function makeRing(T) {
  const R = T.ring
  const rand = mulberry32(777 + R.count)
  const parts = []
  for (let i = 0; i < R.count; i++) {
    const ang = (i / R.count) * Math.PI * 2 + rand() * 0.2
    const w = R.width[0] + rand() * (R.width[1] - R.width[0])
    const h = R.height[0] + rand() * (R.height[1] - R.height[0])
    const g = new ConeGeometry(w / 2, h, 5, 1, true)
    g.translate(0, h / 2 - 8, 0)
    g.rotateY(rand() * 6)
    const r = R.radius * (0.9 + rand() * 0.2)
    g.translate(Math.cos(ang) * r, 0, Math.sin(ang) * r)
    parts.push(g)
  }
  const mesh = new Mesh(mergeGeometries(parts), new MeshBasicMaterial({ color: R.color, fog: false, side: DoubleSide }))
  for (const g of parts) g.dispose()
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  return mesh
}

// --- The trestle ---------------------------------------------------------------------------------------------
const mM = new Matrix4()
const mQ = new Quaternion()
const mP = new Vector3()
const mS = new Vector3(1, 1, 1)
const UP = new Vector3(0, 1, 0)
const mD = new Vector3()
function beam(ax, ay, az, bx, by, bz, t) {
  mD.set(bx - ax, by - ay, bz - az)
  const len = mD.length()
  const g = new BoxGeometry(t, len, t)
  mQ.setFromUnitVectors(UP, mD.multiplyScalar(1 / len))
  mM.compose(mP.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), mQ, mS)
  g.applyMatrix4(mM)
  return g.toNonIndexed()
}
function slab(w, h, l, x, y, z, yaw) {
  const g = new BoxGeometry(w, h, l)
  mQ.setFromAxisAngle(UP, yaw)
  mM.compose(mP.set(x, y, z), mQ, mS)
  g.applyMatrix4(mM)
  return g.toNonIndexed()
}
function buildTrestle(zone) {
  const G = THEMES.trestle.gorge
  const B = G.trestle
  const parts = []
  const o = {}
  const c0 = zone.gorgeS
  sampleAt(c0, o)
  const baseX = o.x
  const baseZ = o.z
  const step = 4
  for (let s = c0 - B.half; s < c0 + B.half; s += step) {
    const sm = s + step / 2
    sampleAt(sm, o)
    const yaw = Math.PI - o.heading
    const cs = Math.cos(o.heading)
    const sn = Math.sin(o.heading)
    const y = trackHeightAt(sm)
    const px = o.x - baseX
    const pz = o.z - baseZ
    parts.push(slab(B.deck + 0.6, 0.8, step + 0.15, px, y - 0.5, pz, yaw))
    for (const side of [-1, 1]) {
      const lx = px + cs * side * (B.deck / 2 + 0.1)
      const lz = pz + sn * side * (B.deck / 2 + 0.1)
      parts.push(slab(0.2, 1.1, step + 0.1, lx, y + 0.45, lz, yaw)) // a plank rail
      parts.push(slab(0.22, 1.2, 0.22, lx, y + 0.5, lz, yaw)) // a post
    }
  }
  // Bents: two legs each side splayed outward, with ledgers and X braces, down into the gorge.
  const floor = (s) => trackHeightAt(s) - G.depth - 3
  for (let i = 0; i < B.bents; i++) {
    const s = c0 - B.half + ((i + 0.5) * (B.half * 2)) / B.bents
    sampleAt(s, o)
    const cs = Math.cos(o.heading)
    const sn = Math.sin(o.heading)
    const y = trackHeightAt(s) - 0.9
    const bottom = floor(s)
    const px = o.x - baseX
    const pz = o.z - baseZ
    const wTop = B.deck / 2
    const wBot = B.deck / 2 + 5.5
    const leg = (sd) => [px + cs * sd * wTop, y, pz + sn * sd * wTop, px + cs * sd * wBot, bottom, pz + sn * sd * wBot]
    const L = leg(-1)
    const R = leg(1)
    parts.push(beam(...L, 0.7))
    parts.push(beam(...R, 0.7))
    const rows = 4
    for (let k = 1; k <= rows; k++) {
      const t = k / (rows + 0.5)
      const yy = y + (bottom - y) * t
      const wA = wTop + (wBot - wTop) * t
      const lx = px - cs * wA
      const lz = pz - sn * wA
      const rx = px + cs * wA
      const rz = pz + sn * wA
      parts.push(beam(lx, yy, lz, rx, yy, rz, 0.4))
      if (k < rows) {
        const t2 = (k + 1) / (rows + 0.5)
        const y2 = y + (bottom - y) * t2
        const w2 = wTop + (wBot - wTop) * t2
        parts.push(beam(lx, yy, lz, px + cs * w2, y2, pz + sn * w2, 0.28))
        parts.push(beam(rx, yy, rz, px - cs * w2, y2, pz - sn * w2, 0.28))
      }
    }
  }
  const geo = mergeGeometries(parts)
  for (const g of parts) g.dispose()
  const mesh = new Mesh(geo, new MeshStandardMaterial({ color: '#6d4c34', roughness: 0.95, flatShading: true }))
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.userData.base = { x: baseX, z: baseZ }
  return mesh
}

// --- The pack ----------------------------------------------------------------------------------------------------
export function createThemePack(scene, theme) {
  const T = THEMES[theme]
  const KINDS = Object.keys(T.kinds)
  const root = new Group()
  root.name = `${theme}-scenery`
  const state = { set: null, ring: null, sea: null, trestle: null, zone: null, night: 0, seaY: 0, disposed: false }
  const nightTint = new Color(T.ring.nightTint)
  const seaDay = new Color(T.sea?.color ?? '#000')
  const seaNight = new Color(T.sea?.colorNight ?? '#000')
  const defs = {}
  let resolveReady
  const ready = new Promise((r) => (resolveReady = r))
  const tasks = []
  let batch = 0
  // Two kinds per task keeps each task around 1-3 ms.
  for (let i = 0; i < KINDS.length; i += 2) {
    const group = KINDS.slice(i, i + 2)
    tasks.push(() => {
      for (const k of group) {
        defs[k] = {
          geo: MAKERS[k](),
          mat: new MeshStandardMaterial({ color: '#ffffff', roughness: ROUGH[k], flatShading: true }),
          colors: T.colors[k],
          shadow: SHADOW.has(k),
          count: T.kinds[k],
          stretch: k === 'pine' || k === 'palm' ? [0.85, 0.4] : [0.8, 0.5],
          sink: k === 'rock' ? 0.25 : 0.1,
        }
      }
      batch++
    })
  }
  tasks.push(() => {
    state.set = createInstanceSet({ root, kinds: KINDS, small: SMALL, defs, maxChunks: MAX_CHUNKS })
  })
  tasks.push(() => {
    state.ring = makeRing(T)
  })
  if (T.sea) {
    tasks.push(() => {
      const g = new PlaneGeometry(9000, 9000)
      g.rotateX(-Math.PI / 2)
      state.sea = new Mesh(g, new MeshBasicMaterial({ color: T.sea.color }))
      state.sea.frustumCulled = false
      state.sea.visible = false
      root.add(state.sea)
    })
  }
  tasks.push(() => resolveReady())
  for (const t of tasks) enqueue(t, theme)
  void batch

  const pack = {
    theme,
    kinds: KINDS,
    ready,
    root,
    nearFraction: SCENERY.nearFraction,
    get ring() {
      return state.ring
    },
    count: (k) => T.kinds[k],
    // Where may this kind stand? d = m from the track, s = arc length, lat = m beside the line.
    allow(kind, d, s, lat) {
      if (d < SCENERY.clearTrack) return false
      if (kind === 'headframe' && d < 60) return false
      if (T.sea && lat > T.sea.edge - 6) return false // the shore and the sea
      if (theme === 'trestle' && state.zone && Math.abs(s - state.zone.gorgeS) < T.gorge.half * 1.4) return false
      return true
    },
    addColliders(chunk, bx, bz, density) {
      const list = chunk.items.rock
      if (!list) return
      for (let i = 0; i < list.length; i += ITEM) {
        if (list[i + 5] >= density) continue
        const k = list[i + 4]
        chunk.colliders.push(addFixed(RAPIER.ColliderDesc.ball(0.9 * k), { x: bx + list[i], y: list[i + 1] + 0.1, z: bz + list[i + 2] }))
      }
    },
    rebuild: (chunks, density) => state.set?.rebuild(chunks, density, theme),
    setNight(t) {
      state.night = t
      state.ring?.material.color.set(T.ring.tint).lerp(nightTint, t)
      if (state.sea) state.sea.material.color.copy(seaDay).lerp(seaNight, t)
    },
    // The zone this pack dresses (the gorge sits at zone.gorgeS).
    begin(zone) {
      state.zone = zone
      if (theme === 'trestle') {
        if (state.trestle) {
          root.remove(state.trestle)
          disposeTree(state.trestle)
        }
        state.trestle = buildTrestle(zone)
        root.add(state.trestle)
      }
    },
    // The far peaks follow the camera; the sea follows too and sits `level` below the line's bed.
    update(camera) {
      const r = state.ring
      if (r) {
        if (!r.parent) scene.add(r)
        r.position.set(camera.position.x, 0, camera.position.z)
      }
      const sea = state.sea
      if (sea) sea.position.set(camera.position.x, state.seaY, camera.position.z)
    },
    follow(s) {
      const tr = state.trestle
      if (tr) tr.position.set(tr.userData.base.x - origin.x, 0, tr.userData.base.z - origin.z)
      if (state.sea) {
        const want = trackHeightAt(s) - T.sea.level
        state.seaY += (want - state.seaY) * 0.02 || 0
        if (!state.sea.visible) {
          state.seaY = want
          state.sea.visible = true
        }
      }
    },
    dispose() {
      if (state.disposed) return
      state.disposed = true
      scene.remove(root)
      if (state.ring) {
        scene.remove(state.ring)
        disposeTree(state.ring)
      }
      disposeTree(root)
      state.set?.dispose()
      for (const d of Object.values(defs)) {
        d.geo.dispose()
        d.mat.dispose()
      }
    },
  }
  scene.add(root)
  return pack
}
