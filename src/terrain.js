import {
  BufferAttribute,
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
  Vector2,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { SCENERY, TERRAIN } from './config.js'
import { origin, onRebase } from './origin.js'
import { RAPIER, addFixed } from './physics.js'
import * as physics from './physics.js'
import { forSamplesIn, heightAt as trackHeightAt } from './track.js'
import { mulberry32, paintDesertSand, paintMesas, toTexture } from './textures.js'

// Streamed desert. The ground is square chunks (TERRAIN.chunkSize) keyed by
// absolute chunk index, kept loaded around the train and around the player and
// unloaded outside both. Heights come from value-noise dunes, flattened into a
// level bed along the track. Chunk meshes and their height arrays are pooled;
// normals come from the height function itself, so neighbouring chunks meet
// without seams. Only the chunks around the player carry Rapier heightfield
// colliders (plus colliders for big cacti and rocks).
//
// Scenery (saguaros, barrel cacti, rocks, scrub) is scattered per chunk from the
// chunk's own seed and drawn as one InstancedMesh per kind for all chunks, so it
// costs a handful of draw calls however far you can see. Distant mesas are
// impostor cards on a ring that follows the camera.

const SIZE = TERRAIN.chunkSize
const S = TERRAIN.segments
const G = S + 1
const STEP = SIZE / S
const BLEND_END = TERRAIN.bedFlat + TERRAIN.bedBlend
const MAX_CHUNKS = 200

// --- Height ----------------------------------------------------------------------------
function hash2(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}
function vnoise(x, z, seed) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  let tx = x - ix
  let tz = z - iz
  tx = tx * tx * (3 - 2 * tx)
  tz = tz * tz * (3 - 2 * tz)
  const a = hash2(ix, iz, seed)
  const b = hash2(ix + 1, iz, seed)
  const c = hash2(ix, iz + 1, seed)
  const d = hash2(ix + 1, iz + 1, seed)
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz
}
// Dune height at absolute (x, z) before the track bed is cut in.
function duneHeight(x, z) {
  let h = 0
  const D = TERRAIN.dunes
  for (let i = 0; i < D.length; i++) h += D[i].amp * (vnoise(x / D[i].scale, z / D[i].scale, TERRAIN.seed + i * 31) - 0.35)
  return h
}

// Track samples near the chunk being built (reused buffer): x, z, bed height.
const cand = new Float64Array(6144)
let candCount = 0
function gatherTrack(minX, minZ, maxX, maxZ) {
  candCount = 0
  forSamplesIn(minX - BLEND_END, minZ - BLEND_END, maxX + BLEND_END, maxZ + BLEND_END, 2, (x, z, s) => {
    if (candCount * 3 >= cand.length) return
    cand[candCount * 3] = x
    cand[candCount * 3 + 1] = z
    cand[candCount * 3 + 2] = trackHeightAt(s)
    candCount++
  })
}
// 0 on the bed, 1 out in the dunes. Also leaves the nearest bed height in bedY.
let bedY = 0
function dunesFactor(x, z) {
  let best = BLEND_END * BLEND_END
  bedY = 0
  for (let i = 0; i < candCount; i++) {
    const dx = cand[i * 3] - x
    const dz = cand[i * 3 + 1] - z
    const d = dx * dx + dz * dz
    if (d < best) {
      best = d
      bedY = cand[i * 3 + 2]
      if (d < TERRAIN.bedFlat * TERRAIN.bedFlat) return 0
    }
  }
  const t = (Math.sqrt(best) - TERRAIN.bedFlat) / TERRAIN.bedBlend
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  return c * c * (3 - 2 * c)
}

// --- Chunk geometry (pooled) ---------------------------------------------------------------
const EG = G + 2 // grid with a one-cell border for seamless normals
const extH = new Float32Array(EG * EG)
const extF = new Float32Array(EG * EG)
// Index buffers shared by every chunk: full detail, and every 2nd / 4th vertex for far
// chunks (LOD: same vertices, fewer triangles; switched by distance in update()).
function gridIndex(step) {
  const n = S / step
  const idx = new Uint16Array(n * n * 6)
  let i = 0
  for (let z = 0; z < S; z += step) {
    for (let x = 0; x < S; x += step) {
      const a = z * G + x
      const b = a + step
      const c = a + G * step
      const d = c + step
      // Alternate the diagonal so dunes don't streak one way.
      if (((x + z) / step) & 1) {
        idx[i++] = a; idx[i++] = c; idx[i++] = b
        idx[i++] = b; idx[i++] = c; idx[i++] = d
      } else {
        idx[i++] = a; idx[i++] = c; idx[i++] = d
        idx[i++] = a; idx[i++] = d; idx[i++] = b
      }
    }
  }
  return new BufferAttribute(idx, 1)
}
const LOD_INDEX = [gridIndex(1), gridIndex(2), gridIndex(4)]
const sharedIndex = LOD_INDEX[0]

const COL = Object.fromEntries(Object.entries(TERRAIN.colors).map(([k, v]) => [k, new Color(v)]))
const cTmp = new Color()

function buildChunkMesh(chunk) {
  const ax = chunk.cx * SIZE
  const az = chunk.cz * SIZE
  gatherTrack(ax, az, ax + SIZE, az + SIZE)
  for (let z = 0; z < EG; z++) {
    for (let x = 0; x < EG; x++) {
      const wx = ax + (x - 1) * STEP
      const wz = az + (z - 1) * STEP
      const f = dunesFactor(wx, wz)
      extF[z * EG + x] = f
      extH[z * EG + x] = duneHeight(wx, wz) * f + (bedY - 0.02) * (1 - f)
    }
  }
  const pos = chunk.geometry.attributes.position.array
  const nor = chunk.geometry.attributes.normal.array
  const col = chunk.geometry.attributes.color.array
  const uv = chunk.geometry.attributes.uv.array
  // UVs in tiles, offset by the chunk's absolute position modulo one tile.
  const tile = TERRAIN.tile
  const u0 = (ax - Math.floor(ax / tile) * tile) / tile
  const v0 = (az - Math.floor(az / tile) * tile) / tile
  const h = chunk.heights
  for (let z = 0; z < G; z++) {
    for (let x = 0; x < G; x++) {
      const e = (z + 1) * EG + (x + 1)
      const y = extH[e]
      const i = z * G + x
      h[i] = y
      pos[i * 3] = x * STEP
      pos[i * 3 + 1] = y
      pos[i * 3 + 2] = z * STEP
      // Central differences across the border ring.
      const nx = extH[e - 1] - extH[e + 1]
      const nz = extH[e - EG] - extH[e + EG]
      const ny = 2 * STEP
      const len = Math.hypot(nx, ny, nz)
      nor[i * 3] = nx / len
      nor[i * 3 + 1] = ny / len
      nor[i * 3 + 2] = nz / len
      uv[i * 2] = u0 + (x * STEP) / tile
      uv[i * 2 + 1] = v0 + (z * STEP) / tile
      // Colour: darker in hollows, paler on crests, reddish rock streaks on
      // steep or noisy patches, a compacted bed along the track.
      const wx = ax + x * STEP
      const wz = az + z * STEP
      const t = Math.min(1, Math.max(0, (y + 2.5) / 11))
      cTmp.copy(COL.low).lerp(COL.high, t)
      const rock = Math.max(0, vnoise(wx / 37, wz / 37, 991) - 0.62) * 2.4 + (1 - ny / len) * 2.2
      cTmp.lerp(COL.rock, Math.min(0.7, rock))
      cTmp.lerp(COL.bed, (1 - extF[e]) * 0.8)
      col[i * 3] = cTmp.r
      col[i * 3 + 1] = cTmp.g
      col[i * 3 + 2] = cTmp.b
    }
  }
  const g = chunk.geometry
  g.attributes.position.needsUpdate = true
  g.attributes.normal.needsUpdate = true
  g.attributes.color.needsUpdate = true
  g.attributes.uv.needsUpdate = true
  g.computeBoundingSphere()
  scatter(chunk)
}

// Bilinear height inside a built chunk at local (lx, lz).
function heightIn(chunk, lx, lz) {
  const fx = Math.min(S - 1e-4, Math.max(0, lx / STEP))
  const fz = Math.min(S - 1e-4, Math.max(0, lz / STEP))
  const x = Math.floor(fx)
  const z = Math.floor(fz)
  const tx = fx - x
  const tz = fz - z
  const h = chunk.heights
  const a = h[z * G + x]
  const b = h[z * G + x + 1]
  const c = h[(z + 1) * G + x]
  const d = h[(z + 1) * G + x + 1]
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz
}

// --- Scenery -----------------------------------------------------------------------------
const KINDS = ['saguaro', 'barrel', 'rock', 'scrub']
const SMALL = new Set(['barrel', 'scrub'])
const ITEM = 6 // floats per item: lx, y, lz, yaw, scale, rank

function scatter(chunk) {
  const rand = mulberry32((chunk.cx * 73856093) ^ (chunk.cz * 19349663) ^ 0x5eed)
  const ax = chunk.cx * SIZE
  const az = chunk.cz * SIZE
  const clear = SCENERY.clearTrack * SCENERY.clearTrack
  for (const kind of KINDS) {
    const list = chunk.items[kind]
    list.length = 0
    const n = SCENERY[kind].count
    for (let i = 0; i < n; i++) {
      const lx = rand() * SIZE
      const lz = rand() * SIZE
      const yaw = rand() * Math.PI * 2
      const scale = 0.7 + rand() * 0.6
      const rank = rand()
      // Keep the line clear.
      let near = false
      for (let k = 0; k < candCount && !near; k++) {
        const dx = cand[k * 3] - (ax + lx)
        const dz = cand[k * 3 + 1] - (az + lz)
        if (dx * dx + dz * dz < clear) near = true
      }
      if (near) continue
      list.push(lx, heightIn(chunk, lx, lz), lz, yaw, scale, rank)
    }
  }
}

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

function createScenery(root) {
  const C = SCENERY.colors
  const defs = {
    saguaro: { geo: makeSaguaro(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }), colors: [C.cactus, C.cactusDark], shadow: true },
    barrel: { geo: makeBarrel(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }), colors: [C.cactus, C.cactusDark], shadow: true },
    rock: { geo: makeRock(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }), colors: [C.rock, C.rockLight], shadow: true },
    scrub: { geo: makeScrub(), mat: new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true }), colors: [C.scrub, '#6e6238', '#a08f58'], shadow: false },
  }
  const meshes = {}
  for (const kind of KINDS) {
    const d = defs[kind]
    const mesh = new InstancedMesh(d.geo, d.mat, SCENERY[kind].count * MAX_CHUNKS)
    mesh.count = 0
    mesh.castShadow = d.shadow
    mesh.receiveShadow = true
    mesh.frustumCulled = false // instances span the whole view; one bounding sphere would be wrong
    mesh.userData.colors = d.colors.map((c) => new Color(c))
    // Pre-fill colours once; instance i keeps its colour by slot.
    const rand = mulberry32(kind.length * 101)
    const c = new Color()
    for (let i = 0; i < mesh.instanceMatrix.count; i++) {
      const palette = mesh.userData.colors
      c.copy(palette[Math.floor(rand() * palette.length)]).multiplyScalar(0.85 + rand() * 0.3)
      mesh.setColorAt(i, c)
    }
    meshes[kind] = mesh
    root.add(mesh)
  }

  const m = new Matrix4()
  const q = new Quaternion()
  const p = new Vector3()
  const s = new Vector3()
  const up = new Vector3(0, 1, 0)
  return {
    // Rewrites every instance from the loaded chunks (on load/unload/rebase only).
    rebuild(chunks, density) {
      for (const kind of KINDS) {
        const mesh = meshes[kind]
        let n = 0
        const max = mesh.instanceMatrix.count
        const small = SMALL.has(kind)
        for (const chunk of chunks.values()) {
          if (small && !chunk.near) continue // small things only close by
          const list = chunk.items[kind]
          const bx = chunk.cx * SIZE - origin.x
          const bz = chunk.cz * SIZE - origin.z
          for (let i = 0; i < list.length && n < max; i += ITEM) {
            if (list[i + 5] >= density) continue
            const k = list[i + 4]
            p.set(bx + list[i], list[i + 1] - 0.1, bz + list[i + 2])
            q.setFromAxisAngle(up, list[i + 3])
            s.set(k, k * (0.8 + list[i + 5] * 0.5), k)
            mesh.setMatrixAt(n++, m.compose(p, q, s))
          }
        }
        mesh.count = n
        mesh.instanceMatrix.needsUpdate = true
      }
    },
  }
}

// --- Mesas (impostor ring) ---------------------------------------------------------------
function createMesas(root) {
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
  root.add(mesh)
  return mesh
}

// --- Streaming ----------------------------------------------------------------------------
const key = (cx, cz) => (cx + 1048576) * 2097152 + (cz + 1048576)

export function createTerrain(scene) {
  const root = new Group()
  root.name = 'terrain'
  scene.add(root)

  const sand = paintDesertSand()
  const map = toTexture(sand.color, { srgb: true, anisotropy: 4 })
  const normalMap = toTexture(sand.normal, { anisotropy: 4 })
  const material = new MeshStandardMaterial({ map, normalMap, normalScale: new Vector2(0.55, 0.55), vertexColors: true, roughness: 1, metalness: 0 })

  const scenery = createScenery(root)
  const mesas = createMesas(scene)
  const mesaColor = mesas.material.color
  const nightTint = new Color(SCENERY.mesas.nightTint)

  const live = new Map()
  const pool = []
  const missing = []
  let view = 450
  let density = 1
  let sceneryDirty = false

  function obtain() {
    if (pool.length) return pool.pop()
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(G * G * 3), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(G * G * 3), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(G * G * 3), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(G * G * 2), 2))
    g.setIndex(sharedIndex)
    const mesh = new Mesh(g, material)
    mesh.receiveShadow = true
    return { cx: 0, cz: 0, mesh, geometry: g, heights: new Float32Array(G * G), items: { saguaro: [], barrel: [], rock: [], scrub: [] }, colliders: null, near: false }
  }

  function place(chunk) {
    chunk.mesh.position.set(chunk.cx * SIZE - origin.x, 0, chunk.cz * SIZE - origin.z)
  }

  function load(cx, cz) {
    const chunk = obtain()
    chunk.cx = cx
    chunk.cz = cz
    buildChunkMesh(chunk)
    place(chunk)
    root.add(chunk.mesh)
    live.set(key(cx, cz), chunk)
    sceneryDirty = true
    return chunk
  }

  function unload(k, chunk) {
    dropColliders(chunk)
    root.remove(chunk.mesh)
    live.delete(k)
    pool.push(chunk)
    sceneryDirty = true
  }

  function addColliders(chunk) {
    if (chunk.colliders) return
    // Rapier heightfield: rows run along z, columns along x, column-major storage.
    const hf = new Float32Array(G * G)
    for (let z = 0; z < G; z++) for (let x = 0; x < G; x++) hf[z + x * G] = chunk.heights[z * G + x]
    const cxr = chunk.cx * SIZE - origin.x + SIZE / 2
    const czr = chunk.cz * SIZE - origin.z + SIZE / 2
    const ground = addFixed(RAPIER.ColliderDesc.heightfield(S, S, hf, { x: SIZE, y: 1, z: SIZE }), { x: cxr, y: 0, z: czr }, null, { friction: 0.9 })
    chunk.colliders = [ground]
    const bx = chunk.cx * SIZE - origin.x
    const bz = chunk.cz * SIZE - origin.z
    const sag = chunk.items.saguaro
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
  }
  function dropColliders(chunk) {
    if (!chunk.colliders) return
    for (const c of chunk.colliders) physics.world.removeCollider(c, false)
    chunk.colliders = null
  }

  onRebase((dx, dz) => {
    for (const chunk of live.values()) {
      place(chunk)
      if (chunk.colliders) {
        for (const c of chunk.colliders) {
          const t = c.translation()
          c.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz })
        }
      }
    }
    sceneryDirty = true
  })

  // Is chunk (cx, cz) within `r` of absolute point (x, z)?
  const within = (cx, cz, x, z, r) => {
    const nx = Math.max(cx * SIZE, Math.min(x, (cx + 1) * SIZE))
    const nz = Math.max(cz * SIZE, Math.min(z, (cz + 1) * SIZE))
    return (nx - x) * (nx - x) + (nz - z) * (nz - z) < r * r
  }

  function gather(x, z, r) {
    const c0x = Math.floor((x - r) / SIZE)
    const c1x = Math.floor((x + r) / SIZE)
    const c0z = Math.floor((z - r) / SIZE)
    const c1z = Math.floor((z + r) / SIZE)
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        if (!within(cx, cz, x, z, r) || live.has(key(cx, cz))) continue
        const d = Math.hypot((cx + 0.5) * SIZE - x, (cz + 0.5) * SIZE - z)
        missing.push(d, cx, cz)
      }
    }
  }

  const order = []
  return {
    root,
    setView(v, sceneryDensity) {
      view = v
      if (density !== sceneryDensity) {
        density = sceneryDensity
        sceneryDirty = true
        for (const chunk of live.values()) {
          if (chunk.colliders) {
            dropColliders(chunk)
            addColliders(chunk)
          }
        }
      }
    },
    // Terrain height at render-space (x, z) if its chunk is loaded, else the dune function.
    heightAt(x, z) {
      const ax = x + origin.x
      const az = z + origin.z
      const cx = Math.floor(ax / SIZE)
      const cz = Math.floor(az / SIZE)
      const chunk = live.get(key(cx, cz))
      if (chunk) return heightIn(chunk, ax - cx * SIZE, az - cz * SIZE)
      return duneHeight(ax, az)
    },
    // Builds the chunks (and colliders) around render-space (x, z) right now.
    ensureAround(x, z) {
      const ax = x + origin.x
      const az = z + origin.z
      const pcx = Math.floor(ax / SIZE)
      const pcz = Math.floor(az / SIZE)
      const R = TERRAIN.colliderChunks
      for (let cz = pcz - R; cz <= pcz + R; cz++) {
        for (let cx = pcx - R; cx <= pcx + R; cx++) {
          const chunk = live.get(key(cx, cz)) ?? load(cx, cz)
          addColliders(chunk)
        }
      }
    },
    // train, player: render-space positions. camera: follows the mesa ring.
    update(train, player, camera) {
      const tx = train.x + origin.x
      const tz = train.z + origin.z
      const px = player.x + origin.x
      const pz = player.z + origin.z
      // Unload chunks outside both circles (with a little hysteresis).
      for (const chunk of live.values()) {
        if (!within(chunk.cx, chunk.cz, tx, tz, view + 60) && !within(chunk.cx, chunk.cz, px, pz, view + 60)) unload(key(chunk.cx, chunk.cz), chunk)
      }
      // The player's own chunk ring is built at once and carries colliders.
      const pcx = Math.floor(px / SIZE)
      const pcz = Math.floor(pz / SIZE)
      const R = TERRAIN.colliderChunks
      for (const chunk of live.values()) {
        const close = Math.abs(chunk.cx - pcx) <= R && Math.abs(chunk.cz - pcz) <= R
        if (close) addColliders(chunk)
        else dropColliders(chunk)
        // Detail by distance from the player (the camera) to the chunk's nearest edge.
        const dx = Math.max(0, Math.abs(px - (chunk.cx + 0.5) * SIZE) - SIZE / 2)
        const dz = Math.max(0, Math.abs(pz - (chunk.cz + 0.5) * SIZE) - SIZE / 2)
        const d = Math.hypot(dx, dz)
        const lod = d < TERRAIN.lod[0] ? 0 : d < TERRAIN.lod[1] ? 1 : 2
        if (chunk.geometry.index !== LOD_INDEX[lod]) chunk.geometry.setIndex(LOD_INDEX[lod])
      }
      for (let cz = pcz - R; cz <= pcz + R; cz++) {
        for (let cx = pcx - R; cx <= pcx + R; cx++) {
          if (!live.has(key(cx, cz))) addColliders(load(cx, cz))
        }
      }
      // Everything else streams in nearest-first, two chunks a frame.
      missing.length = 0
      gather(tx, tz, view)
      gather(px, pz, view)
      if (missing.length) {
        order.length = 0
        for (let i = 0; i < missing.length; i += 3) order.push(i)
        order.sort((a, b) => missing[a] - missing[b])
        let budget = 2
        for (const i of order) {
          if (budget <= 0) break
          const cx = missing[i + 1]
          const cz = missing[i + 2]
          if (live.has(key(cx, cz))) continue
          load(cx, cz)
          budget--
        }
      }
      if (sceneryDirty) {
        sceneryDirty = false
        const nearR = view * SCENERY.nearFraction
        for (const chunk of live.values()) chunk.near = within(chunk.cx, chunk.cz, tx, tz, nearR) || within(chunk.cx, chunk.cz, px, pz, nearR)
        scenery.rebuild(live, density)
      }
      mesas.position.set(camera.position.x, 0, camera.position.z)
    },
    // 0 = day, 1 = night: the impostor mesas dim with the sky.
    setNight(t) {
      mesaColor.set(SCENERY.mesas.tint).lerp(nightTint, t)
    },
    chunks: () => live.size,
  }
}
