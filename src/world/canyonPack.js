import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Euler,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CANYON, SCENERY_CANYON as SC, TERRAIN } from '../config.js'
import { origin } from '../origin.js'
import { RAPIER, addFixed } from '../physics.js'
import * as physics from '../physics.js'
import { mulberry32 } from '../textures.js'
import { heightAt as trackHeightAt, sampleAt } from '../track.js'
import { ITEM, createInstanceSet, disposeTree } from './packs.js'
import { enqueue } from './stream.js'
import { corridor, riverAt } from './zones.js'

// Route 2's world pack (Phase 11): red rock hoodoos, boulders, junipers and scrub (instanced, one
// draw each), a ring of far cliff silhouettes (one draw, an impostor like Route 1's mesas), the
// river (one ribbon that follows the train, one draw) and the bridge (one merged mesh, one draw).
// It is code-split (imported when the route is first wanted) and built in small tasks across
// frames (world/stream.js), so nothing here ever stalls one. `ready` resolves when it is complete.
// Low: fewer spires and junipers (density from the terrain), no extra shadow casters (spires cast,
// nothing else; the river and bridge never do), the same single ring.

const SIZE = TERRAIN.chunkSize
const MAX_CHUNKS = 200
const KINDS = ['spire', 'boulder', 'juniper', 'scrub']
const SMALL = new Set(['juniper', 'scrub'])

// --- Geometry --------------------------------------------------------------------------------
function makeSpire() {
  // A hoodoo: stacked, nipped-in drums with a wide cap rock.
  const parts = []
  let y = 0
  const drums = [[1.5, 1.2, 2.2], [1.15, 1.5, 1.6], [1.45, 1.1, 2.0], [1.0, 1.35, 1.5]]
  for (const [r0, r1, h] of drums) {
    const g = new CylinderGeometry(r1, r0, h, 7, 1)
    g.translate(0, y + h / 2, 0)
    parts.push(g)
    y += h
  }
  const cap = new SphereGeometry(1.9, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2)
  cap.scale(1, 0.55, 1)
  cap.translate(0, y, 0)
  parts.push(cap)
  const bottom = parts[0]
  bottom.scale(1.35, 1, 1.35)
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))
}
function makeBoulder() {
  const g = new DodecahedronGeometry(1, 0)
  const p = g.attributes.position
  const rand = mulberry32(61)
  const seen = new Map()
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`
    if (!seen.has(key)) seen.set(key, 0.75 + rand() * 0.5)
    const k = seen.get(key)
    p.setXYZ(i, p.getX(i) * k * 1.4, p.getY(i) * k * 0.85, p.getZ(i) * k * 1.1)
  }
  g.computeVertexNormals()
  g.translate(0, 0.3, 0)
  return g
}
function makeJuniper() {
  const parts = []
  const trunk = new CylinderGeometry(0.1, 0.16, 1.3, 5)
  trunk.translate(0, 0.65, 0)
  parts.push(trunk)
  for (const [x, y, z, r] of [[0, 1.5, 0, 0.9], [0.5, 1.1, 0.2, 0.6], [-0.45, 1.05, -0.15, 0.6]]) {
    const b = new IcosahedronGeometry(r, 0)
    b.scale(1, 0.8, 1)
    b.translate(x, y, z)
    parts.push(b)
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))
}
function makeScrub() {
  const g = new IcosahedronGeometry(0.6, 0)
  g.scale(1, 0.5, 1)
  g.translate(0, 0.2, 0)
  return g
}

// --- The far cliffs (impostor ring) -------------------------------------------------------------
const RING_W = 512
const RING_H = 224
const RING_TILES = 4
function paintCliffTile(ctx, m) {
  const rand = mulberry32(2100 + m * 37)
  const x0 = m * RING_W
  const w = RING_W
  const h = RING_H
  // A jagged rim of stepped ledges over a sheer face.
  const path = new Path2D()
  path.moveTo(x0, h)
  let y = h * (0.25 + rand() * 0.2)
  path.lineTo(x0, y)
  for (let x = 0; x <= w; x += 20) {
    if (rand() < 0.45) y = h * (0.1 + rand() * 0.38)
    path.lineTo(x0 + x, y + (rand() - 0.5) * 7)
    path.lineTo(x0 + Math.min(w, x + 20), y + (rand() - 0.5) * 7)
  }
  path.lineTo(x0 + w, h)
  path.closePath()
  ctx.save()
  ctx.clip(path)
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#e6a577')
  g.addColorStop(0.55, '#bf633d')
  g.addColorStop(1, '#8c3f27')
  ctx.fillStyle = g
  ctx.fillRect(x0, 0, w, h)
  for (let b = 0; b < 12; b++) {
    const by = (h * b) / 12 + rand() * 8
    ctx.fillStyle = `rgba(${70 + rand() * 70},${25 + rand() * 25},${18},${0.16 + rand() * 0.2})`
    ctx.fillRect(x0, by, w, 3 + rand() * 9)
  }
  for (let k = 0; k < 46; k++) {
    ctx.fillStyle = `rgba(50,22,18,${0.05 + rand() * 0.1})`
    ctx.fillRect(x0 + rand() * w, 0, 2 + rand() * 5, h)
  }
  const lg = ctx.createLinearGradient(x0, 0, x0 + w, 0)
  lg.addColorStop(0, 'rgba(255,214,170,0.2)')
  lg.addColorStop(1, 'rgba(40,16,28,0.3)')
  ctx.fillStyle = lg
  ctx.fillRect(x0, 0, w, h)
  ctx.restore()
}

function buildRing(canvas, done) {
  const R = SC.ring
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 2
  tex.wrapS = tex.wrapT = 1001 // ClampToEdge
  const rand = mulberry32(5150)
  const parts = []
  for (let i = 0; i < R.count; i++) {
    const ang = (i / R.count) * Math.PI * 2 + rand() * 0.2
    const w = R.width[0] + rand() * (R.width[1] - R.width[0])
    const h = R.height[0] + rand() * (R.height[1] - R.height[0])
    const r = R.radius * (0.85 + rand() * 0.3)
    const g = new PlaneGeometry(w, h)
    const pick = Math.floor(rand() * RING_TILES)
    const uv = g.attributes.uv
    for (let k = 0; k < uv.count; k++) uv.setX(k, (pick + uv.getX(k)) / RING_TILES)
    g.translate(0, h / 2 - 10, 0)
    g.rotateY(-ang - Math.PI / 2)
    g.translate(Math.cos(ang) * r, 0, Math.sin(ang) * r)
    parts.push(g)
  }
  const mesh = new Mesh(mergeGeometries(parts), new MeshBasicMaterial({ map: tex, alphaTest: 0.5, fog: false, side: DoubleSide, color: R.tint }))
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  for (const g of parts) g.dispose()
  done(mesh)
}

// --- The river ------------------------------------------------------------------------------------
function paintWater(size = 128) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#3d7d93'
  ctx.fillRect(0, 0, size, size)
  const rand = mulberry32(88)
  for (let i = 0; i < 70; i++) {
    const x = rand() * size
    const y = rand() * size
    const w = 8 + rand() * 26
    ctx.strokeStyle = `rgba(${200 + rand() * 55},${230 + rand() * 25},255,${0.1 + rand() * 0.2})`
    ctx.lineWidth = 1 + rand() * 1.5
    for (const dx of [-size, 0, size]) {
      ctx.beginPath()
      ctx.moveTo(x + dx, y)
      ctx.quadraticCurveTo(x + dx + w / 2, y + (rand() - 0.5) * 3, x + dx + w, y)
      ctx.stroke()
    }
  }
  return c
}

const N_SEC = Math.round((CANYON.river.window * 2) / CANYON.river.step) + 1
function createRiver() {
  const R = CANYON.river
  const tex = new CanvasTexture(paintWater())
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 2
  const geo = new BufferGeometry()
  const pos = new Float32Array(N_SEC * 2 * 3)
  const uv = new Float32Array(N_SEC * 2 * 2)
  const nor = new Float32Array(N_SEC * 2 * 3)
  for (let i = 0; i < N_SEC * 2; i++) nor[i * 3 + 1] = 1
  const idx = new Uint16Array((N_SEC - 1) * 6)
  for (let i = 0; i < N_SEC - 1; i++) {
    const a = i * 2
    idx.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], i * 6)
  }
  geo.setAttribute('position', new BufferAttribute(pos, 3))
  geo.setAttribute('normal', new BufferAttribute(nor, 3))
  geo.setAttribute('uv', new BufferAttribute(uv, 2))
  geo.setIndex(new BufferAttribute(idx, 1))
  const mat = new MeshStandardMaterial({ map: tex, color: '#9fd0e0', roughness: 0.22, metalness: 0, envMapIntensity: 1.2, side: DoubleSide })
  const mesh = new Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.receiveShadow = false
  mesh.renderOrder = 0
  const out = { x: 0, z: 0, heading: 0 }
  const base = { x: 0, z: 0 }
  let builtS = -1e9
  // Lay the ribbon around arc length s (absolute vertex positions relative to `base`).
  function build(s, zone) {
    const c = Math.round(s / R.step) * R.step
    builtS = c
    sampleAt(c, out)
    base.x = out.x
    base.z = out.z
    for (let k = 0; k < N_SEC; k++) {
      const sk = c + (k - (N_SEC - 1) / 2) * R.step
      sampleAt(sk, out)
      const cs = Math.cos(out.heading)
      const sn = Math.sin(out.heading)
      const rc = riverAt(sk)
      const y = trackHeightAt(sk) - R.waterDrop
      for (let side = 0; side < 2; side++) {
        const off = rc + (side ? R.halfWidth : -R.halfWidth)
        const i = (k * 2 + side) * 3
        pos[i] = out.x + cs * off - base.x
        pos[i + 1] = y
        pos[i + 2] = out.z + sn * off - base.z
        uv[(k * 2 + side) * 2] = side
        uv[(k * 2 + side) * 2 + 1] = sk / 9
      }
    }
    geo.attributes.position.needsUpdate = true
    geo.attributes.uv.needsUpdate = true
    geo.computeBoundingSphere()
  }
  return {
    mesh,
    tex,
    follow(s, zone, time) {
      if (Math.abs(s - builtS) > R.window * 0.3) build(s, zone)
      mesh.position.set(base.x - origin.x, 0, base.z - origin.z)
      tex.offset.y = -time * 0.35 // the current
    },
    rebuild() {
      builtS = -1e9
    },
  }
}

// --- The bridge ----------------------------------------------------------------------------------------
const mM = new Matrix4()
const mQ = new Quaternion()
const mE = new Euler()
const mP = new Vector3()
const mS = new Vector3(1, 1, 1)
function box(w, h, l, x, y, z, yaw, roll = 0) {
  const g = new BoxGeometry(w, h, l)
  mE.set(0, yaw, roll, 'YXZ')
  mQ.setFromEuler(mE)
  mM.compose(mP.set(x, y, z), mQ, mS)
  g.applyMatrix4(mM)
  return g.toNonIndexed()
}
function buildBridge(zone) {
  const B = CANYON.bridge
  const R = CANYON.river
  const parts = []
  const o = {}
  sampleAt(zone.bridgeS, o)
  const baseX = o.x
  const baseZ = o.z
  const step = 4
  const floorY = (s) => trackHeightAt(s) - R.depth - 0.5
  for (let s = zone.bridgeS - B.half; s < zone.bridgeS + B.half; s += step) {
    const sm = s + step / 2
    sampleAt(sm, o)
    const yaw = Math.PI - o.heading
    const cs = Math.cos(o.heading)
    const sn = Math.sin(o.heading)
    const y = trackHeightAt(sm)
    const px = o.x - baseX
    const pz = o.z - baseZ
    // Deck: heavy timbers under the ballast.
    parts.push(box(B.deck + 0.6, 0.9, step + 0.15, px, y - 0.5, pz, yaw))
    // Two girders with diagonal braces.
    for (const side of [-1, 1]) {
      const lx = px + cs * side * (B.deck / 2 + 0.1)
      const lz = pz + sn * side * (B.deck / 2 + 0.1)
      parts.push(box(0.3, B.girder, step + 0.1, lx, y - 0.1 + B.girder / 2 - 0.2, lz, yaw))
      parts.push(box(0.2, 0.2, step + 0.1, lx, y + B.girder - 0.2, lz, yaw))
      parts.push(box(0.2, B.girder, 0.2, lx, y - 0.1 + B.girder / 2 - 0.2, lz, yaw))
    }
  }
  // Piers down to the river bed.
  for (let i = 0; i < B.piers; i++) {
    const s = zone.bridgeS - B.half + ((i + 0.5) * (B.half * 2)) / B.piers
    sampleAt(s, o)
    const yaw = Math.PI - o.heading
    const y = trackHeightAt(s)
    const bottom = floorY(s)
    parts.push(box(1.1, y - 1 - bottom, 1.1, o.x - baseX, (y - 1 + bottom) / 2, o.z - baseZ, yaw))
    parts.push(box(B.deck + 1.2, 0.5, 1.5, o.x - baseX, y - 1.05, o.z - baseZ, yaw))
  }
  const geo = mergeGeometries(parts)
  for (const g of parts) g.dispose()
  const mesh = new Mesh(geo, new MeshStandardMaterial({ color: '#6a4a32', roughness: 0.95, flatShading: true }))
  mesh.castShadow = false
  mesh.receiveShadow = true
  mesh.matrixAutoUpdate = true
  mesh.userData.base = { x: baseX, z: baseZ }
  return mesh
}

// --- The pack ------------------------------------------------------------------------------------------
export function createCanyonPack(scene) {
  const root = new Group()
  root.name = 'canyon-scenery'
  const state = { set: null, ring: null, river: null, bridge: null, zone: null, night: 0, built: false, disposed: false }
  const nightTint = new Color(SC.ring.nightTint)
  const defs = {}
  let atlas = null
  let atlasCtx = null
  const tasks = []
  let resolveReady
  const ready = new Promise((r) => (resolveReady = r))
  const add = (fn) => tasks.push(fn)

  add(() => {
    defs.spire = { geo: makeSpire(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }), colors: SC.colors.spire, shadow: true, count: SC.spire.count, stretch: [0.8, 0.6], sink: 0.4 }
    defs.boulder = { geo: makeBoulder(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }), colors: SC.colors.boulder, shadow: false, count: SC.boulder.count }
  })
  add(() => {
    defs.juniper = { geo: makeJuniper(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true }), colors: SC.colors.juniper, shadow: false, count: SC.juniper.count, stretch: [0.8, 0.5] }
    defs.scrub = { geo: makeScrub(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true }), colors: SC.colors.scrub, shadow: false, count: SC.scrub.count }
  })
  add(() => {
    state.set = createInstanceSet({ root, kinds: KINDS, small: SMALL, defs, maxChunks: MAX_CHUNKS })
  })
  add(() => {
    atlas = document.createElement('canvas')
    atlas.width = RING_W * RING_TILES
    atlas.height = RING_H
    atlasCtx = atlas.getContext('2d')
  })
  for (let m = 0; m < RING_TILES; m++) add(() => paintCliffTile(atlasCtx, m))
  add(() => buildRing(atlas, (mesh) => (state.ring = mesh)))
  add(() => {
    state.river = createRiver()
    root.add(state.river.mesh)
    state.river.mesh.visible = false
  })
  add(() => {
    state.built = true
    resolveReady()
  })
  for (const t of tasks) enqueue(t, 'canyon')

  const pack = {
    theme: 'canyon',
    kinds: KINDS,
    ready,
    root,
    nearFraction: SC.nearFraction,
    get ring() {
      return state.ring
    },
    count: (k) => SC[k].count,
    // Where may this kind stand? d = m from the track, s = arc length, lat = m beside the line.
    allow(kind, d, s, lat, w) {
      const W = corridor(s)
      const inRiver = Math.abs(lat - riverAt(s)) < CANYON.river.floor + CANYON.river.bank * 0.9 && w > 0.3
      if (kind === 'spire') return w > 0.6 && d > W - 2 && d < W + 28
      if (d < SC.clearTrack) return false
      if (inRiver) return false
      if (kind === 'boulder') return w < 0.3 || d < W + 12
      return w < 0.3 || d < W - 2
    },
    addColliders(chunk, bx, bz, density) {
      const list = chunk.items.boulder
      if (!list) return
      for (let i = 0; i < list.length; i += ITEM) {
        if (list[i + 5] >= density) continue
        const k = list[i + 4]
        chunk.colliders.push(addFixed(RAPIER.ColliderDesc.ball(0.9 * k), { x: bx + list[i], y: list[i + 1] + 0.1, z: bz + list[i + 2] }))
      }
    },
    rebuild: (chunks, density) => state.set?.rebuild(chunks, density, 'canyon'),
    setNight(t) {
      state.night = t
      state.ring?.material.color.set(SC.ring.tint).lerp(nightTint, t)
    },
    // The canyon zone this pack dresses (the bridge sits at zone.bridgeS). Builds the bridge now.
    begin(zone) {
      state.zone = zone
      if (state.bridge) {
        root.remove(state.bridge)
        disposeTree(state.bridge)
      }
      state.bridge = buildBridge(zone)
      root.add(state.bridge)
      state.river?.rebuild()
    },
    // Each frame: the far ring follows the camera, the river and bridge follow the train.
    update(camera) {
      const r = state.ring
      if (r) {
        if (!r.parent) scene.add(r)
        r.position.set(camera.position.x, 0, camera.position.z)
      }
    },
    follow(s, time) {
      const zone = state.zone
      if (!zone || !state.river) return
      state.river.mesh.visible = true
      state.river.follow(s, zone, time)
      const b = state.bridge
      if (b) b.position.set(b.userData.base.x - origin.x, 0, b.userData.base.z - origin.z)
    },
    dispose() {
      if (state.disposed) return
      state.disposed = true
      scene.remove(root)
      if (state.ring) {
        scene.remove(state.ring)
        state.ring.material.map?.dispose()
        disposeTree(state.ring)
      }
      state.river?.tex.dispose()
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
void physics
