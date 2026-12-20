import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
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
import { SCENERY, TERRAIN } from '../config.js'
import { RAPIER, addFixed } from '../physics.js'
import { mulberry32, paintMesas, toTexture } from '../textures.js'

// Route 1's scenery (Phase 11: moved out of terrain.js, unchanged): saguaros, barrel cacti, rocks,
// scrub (one InstancedMesh per kind for every chunk) and the impostor ring of distant mesas. A
// pack is what a route streams in and out: see world/packs.js for the interface and dispose().

import { ITEM, createInstanceSet, disposeTree } from './packs.js'
import { enqueue } from './stream.js'

const SIZE = TERRAIN.chunkSize
const MAX_CHUNKS = 200
const KINDS = ['saguaro', 'barrel', 'rock', 'scrub']
const SMALL = new Set(['barrel', 'scrub'])

function makeSaguaro() {
  const parts = []
  const trunk = new CylinderGeometry(0.36, 0.42, 5, 7, 1, true)
  trunk.translate(0, 2.5, 0)
  const cap = new SphereGeometry(0.36, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2)
  cap.translate(0, 5, 0)
  parts.push(trunk, cap)
  for (const [side, y, h] of [[1, 1.9, 1.7], [-1, 2.6, 1.3]]) {
    const out = new CylinderGeometry(0.24, 0.24, 0.9, 6, 1, true)
    out.rotateZ(Math.PI / 2)
    out.translate(side * 0.75, y, 0)
    const up = new CylinderGeometry(0.24, 0.26, h, 6, 1, true)
    up.translate(side * 1.2, y + h / 2 - 0.1, 0)
    const tip = new SphereGeometry(0.24, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2)
    tip.translate(side * 1.2, y + h - 0.1, 0)
    parts.push(out, up, tip)
  }
  return mergeGeometries(parts)
}
function makeBarrel() {
  const g = new SphereGeometry(0.5, 7, 5)
  g.scale(1, 0.9, 1)
  g.translate(0, 0.35, 0)
  return g
}
function makeRock() {
  const g = new DodecahedronGeometry(1, 0)
  const p = g.attributes.position
  const rand = mulberry32(55)
  const seen = new Map()
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`
    if (!seen.has(key)) seen.set(key, 0.75 + rand() * 0.5)
    const k = seen.get(key)
    p.setXYZ(i, p.getX(i) * k * 1.3, p.getY(i) * k * 0.75, p.getZ(i) * k)
  }
  g.computeVertexNormals()
  g.translate(0, 0.25, 0)
  return g
}
function makeScrub() {
  const g = new IcosahedronGeometry(0.7, 0)
  g.scale(1, 0.55, 1)
  g.translate(0, 0.25, 0)
  return g
}

// --- Mesas (impostor ring) ---------------------------------------------------------------
function createMesas() {
  const M = SCENERY.mesas
  const art = paintMesas(3)
  const tex = toTexture(art.canvas, { srgb: true, anisotropy: 4 })
  tex.wrapS = tex.wrapT = 1001 // ClampToEdge
  tex.repeat.set(1, 1)
  const rand = mulberry32(4242)
  const parts = []
  for (let i = 0; i < M.count; i++) {
    const ang = (i / M.count) * Math.PI * 2 + rand() * 0.25
    const w = M.width[0] + rand() * (M.width[1] - M.width[0])
    const h = M.height[0] + rand() * (M.height[1] - M.height[0])
    const r = M.radius * (0.85 + rand() * 0.3)
    const g = new PlaneGeometry(w, h)
    // Pick one of the silhouettes in the atlas.
    const pick = Math.floor(rand() * art.count)
    const uv = g.attributes.uv
    for (let k = 0; k < uv.count; k++) uv.setX(k, (pick + uv.getX(k)) / art.count)
    g.translate(0, h / 2 - 6, 0)
    g.rotateY(-ang - Math.PI / 2) // face the centre
    g.translate(Math.cos(ang) * r, 0, Math.sin(ang) * r)
    parts.push(g)
  }
  // Unlit (they are far away and would otherwise go dark when backlit); hazed toward the sky.
  const mesh = new Mesh(mergeGeometries(parts), new MeshBasicMaterial({ map: tex, alphaTest: 0.5, fog: false, side: DoubleSide, color: M.tint }))
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  return mesh
}


export function createDesertPack(scene) {
  const C = SCENERY.colors
  const root = new Group()
  root.name = 'desert-scenery'
  const state = { set: null, ring: null, disposed: false, defs: null }
  const nightTint = new Color(SCENERY.mesas.nightTint)
  let resolveReady
  const ready = new Promise((r) => (resolveReady = r))
  // Built in three small tasks (world/stream.js): geometry, then the instance sets, then the ring.
  const tasks = [
    () => {
      state.defs = {
        saguaro: { geo: makeSaguaro(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }), colors: [C.cactus, C.cactusDark], shadow: true, count: SCENERY.saguaro.count },
        barrel: { geo: makeBarrel(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }), colors: [C.cactus, C.cactusDark], shadow: true, count: SCENERY.barrel.count },
        rock: { geo: makeRock(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }), colors: [C.rock, C.rockLight], shadow: true, count: SCENERY.rock.count },
        scrub: { geo: makeScrub(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true }), colors: [C.scrub, '#6e6238', '#a08f58'], shadow: false, count: SCENERY.scrub.count },
      }
    },
    () => {
      state.set = createInstanceSet({ root, maxChunks: MAX_CHUNKS, kinds: KINDS, small: SMALL, defs: state.defs })
    },
    () => {
      state.ring = createMesas()
      scene.add(state.ring)
      resolveReady()
    },
  ]
  for (const t of tasks) enqueue(t, 'desert')
  scene.add(root)
  return {
    theme: 'desert',
    kinds: KINDS,
    ready,
    count: (k) => SCENERY[k].count,
    nearFraction: SCENERY.nearFraction,
    get ring() {
      return state.ring
    },
    root,
    // Where may this kind stand? d = metres from the track.
    allow: (kind, d) => d >= SCENERY.clearTrack,
    addColliders(chunk, bx, bz, density) {
      const sag = chunk.items.saguaro
      if (!sag) return
      for (let i = 0; i < sag.length; i += ITEM) {
        if (sag[i + 5] >= density) continue
        const k = sag[i + 4]
        chunk.colliders.push(addFixed(RAPIER.ColliderDesc.cylinder(2.5 * k, SCENERY.saguaro.collider * k), { x: bx + sag[i], y: sag[i + 1] + 2.5 * k, z: bz + sag[i + 2] }))
      }
      const rock = chunk.items.rock
      for (let i = 0; i < rock.length; i += ITEM) {
        if (rock[i + 5] >= density) continue
        const k = rock[i + 4]
        chunk.colliders.push(addFixed(RAPIER.ColliderDesc.ball(0.8 * k), { x: bx + rock[i], y: rock[i + 1], z: bz + rock[i + 2] }))
      }
    },
    rebuild: (chunks, density) => state.set?.rebuild(chunks, density, 'desert'),
    setNight: (t) => state.ring?.material.color.set(SCENERY.mesas.tint).lerp(nightTint, t),
    begin() {},
    update: (camera) => state.ring?.position.set(camera.position.x, 0, camera.position.z),
    follow() {},
    dispose() {
      if (state.disposed) return
      state.disposed = true
      scene.remove(root)
      disposeTree(root)
      if (state.ring) {
        scene.remove(state.ring)
        state.ring.material.map?.dispose()
        disposeTree(state.ring)
      }
      state.set?.dispose()
      if (state.defs) for (const d of Object.values(state.defs)) (d.geo.dispose(), d.mat.dispose())
    },
  }
}
