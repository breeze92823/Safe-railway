import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, Vector2 } from 'three'
import { CANYON, FEATURES, TERRAIN, THEMES } from './config.js'
import { origin, onRebase } from './origin.js'
import { RAPIER, addFixed } from './physics.js'
import * as physics from './physics.js'
import { forSamplesIn, heightAt as trackHeightAt, sampleAt } from './track.js'
import { mulberry32, paintDesertSand, toTexture } from './textures.js'
import { ITEM } from './world/packs.js'
import { carve, hasCanyon, hasThemed, noise1, themeMix, wall, weight, zoneAt, zoneVersion } from './world/zones.js'

// Streamed desert. The ground is square chunks (TERRAIN.chunkSize) keyed by
// absolute chunk index, kept loaded around the train and around the player and
// unloaded outside both. Heights come from value-noise dunes, flattened into a
// level bed along the track. Chunk meshes and their height arrays are pooled;
// normals come from the height function itself, so neighbouring chunks meet
// without seams. Only the chunks around the player carry Rapier heightfield
// colliders (plus colliders for big cacti and rocks).
//
// Scenery (the current route's pack: world/desertPack.js, world/canyonPack.js) is scattered per chunk from the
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
const CS = 6 // floats a candidate takes: x, z, bed height, s, cos h, sin h
const cand = new Float64Array(CS * 1400)
let candCount = 0
let reach = BLEND_END // m from the track searched (a canyon zone looks further)
const hd = { x: 0, z: 0, heading: 0 }
function gatherTrack(minX, minZ, maxX, maxZ) {
  candCount = 0
  reach = hasThemed() ? THEMES.reach : hasCanyon() ? CANYON.reach : BLEND_END
  forSamplesIn(minX - reach, minZ - reach, maxX + reach, maxZ + reach, 2, (x, z, s) => {
    if (candCount * CS >= cand.length) return
    const i = candCount * CS
    cand[i] = x
    cand[i + 1] = z
    cand[i + 2] = trackHeightAt(s)
    cand[i + 3] = s
    sampleAt(s, hd)
    cand[i + 4] = Math.cos(hd.heading)
    cand[i + 5] = Math.sin(hd.heading)
    candCount++
  })
}
// 0 on the bed, 1 out in the dunes. Also leaves the nearest bed height in bedY.
let bedY = 0
// The nearest track sample (set by dunesFactor): distance, arc length and lateral position.
let bedD = Infinity
let bedS = 0
let bedLat = 0
function dunesFactor(x, z) {
  let best = reach * reach
  bedY = 0
  bedD = Infinity
  let bi = -1
  for (let i = 0; i < candCount; i++) {
    const dx = cand[i * CS] - x
    const dz = cand[i * CS + 1] - z
    const d = dx * dx + dz * dz
    if (d < best) {
      best = d
      bi = i
      bedY = cand[i * CS + 2]
      if (d < TERRAIN.bedFlat * TERRAIN.bedFlat) break
    }
  }
  if (bi >= 0) {
    bedD = Math.sqrt(best)
    bedS = cand[bi * CS + 3]
    bedLat = (x - cand[bi * CS]) * cand[bi * CS + 4] + (z - cand[bi * CS + 1]) * cand[bi * CS + 5]
    if (best < TERRAIN.bedFlat * TERRAIN.bedFlat) return 0
  }
  const t = (Math.sqrt(best) - TERRAIN.bedFlat) / TERRAIN.bedBlend
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  return c * c * (3 - 2 * c)
}

// --- Chunk geometry (pooled) ---------------------------------------------------------------
const EG = G + 2 // grid with a one-cell border for seamless normals
const extH = new Float32Array(EG * EG)
const extF = new Float32Array(EG * EG)
const extC = new Float32Array(EG * EG) // canyon weight
const extW = new Float32Array(EG * EG) // wall height above the ledge
const extV = new Float32Array(EG * EG) // river channel depth (0..1 of the cut)
const extTW = new Float32Array(EG * EG) // themed ground colour weight (Routes 3-6)
const extTC = new Float32Array(EG * EG * 3) // themed ground colour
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

// Red rock: banded strata up the cliffs, a dark foot, a wet bank beside the river.
const STRATA = CANYON.colors.strata.map((c) => new Color(c))
const FLOOR = new Color(CANYON.colors.floor)
const FLOOR_HIGH = new Color(CANYON.colors.floorHigh)
const WET = new Color(CANYON.colors.wet)
const SHADE = new Color(CANYON.colors.shade)
const sCol = new Color()
function canyonColor(out, c, wallY, cutK, y, wx, wz) {
  const n = STRATA.length
  const v = wallY * 0.2 + vnoise(wx / 23, wz / 23, 41) * 1.4
  const i = Math.floor(v)
  const f = v - i
  sCol.copy(STRATA[((i % n) + n) % n]).lerp(STRATA[(((i + 1) % n) + n) % n], f > 0.7 ? (f - 0.7) / 0.3 : 0)
  const t = Math.min(1, wallY / 7)
  sCol.lerp(SHADE, (1 - Math.min(1, wallY / 26)) * 0.38 * t) // the foot of the wall sits in shadow
  cTmp.copy(FLOOR).lerp(FLOOR_HIGH, Math.min(1, Math.max(0, (y + 1) / 9)))
  cTmp.lerp(sCol, t)
  cTmp.lerp(WET, Math.min(0.85, cutK * 1.3))
  out.lerp(cTmp, c)
}

// --- Routes 3-6: themed ground (Phase 16a) -------------------------------------------------------------
// shapeTheme returns the new height of a vertex for theme `id` (the plain desert y when nothing applies);
// themeGround writes the vertex's ground colour. Pure functions of (d, lat, s, x, z): any chunk can be rebuilt
// the same way. THEMES.* in config.js holds every number.
const sm01 = (t) => {
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  return c * c * (3 - 2 * c)
}
const tm = { a: '', b: '', w: 0, z: null }
const GCOL = {}
for (const k of ['hills', 'trestle', 'pass', 'coast']) {
  const g = THEMES[k].ground
  GCOL[k] = { low: new Color(g.low), high: new Color(g.high), rock: new Color(g.rock), bed: new Color(g.bed), tint: new Color(g.tint) }
}
const SAND = new Color('#e2d19a')
const gTmp = new Color()
const gTmp2 = new Color()
function shapeTheme(id, d, lat, wx, wz, y, bedY0, s, zone) {
  const T = THEMES[id]
  const R = T.relief
  const k = sm01((d - R.clear) / R.rise)
  let dy
  if (id === 'pass') {
    const n = 1 - Math.abs(2 * vnoise(wx / R.scale, wz / R.scale, 311) - 1)
    dy = k * R.amp * (n * n * 1.5 + 0.35 * vnoise(wx / 55, wz / 55, 312))
  } else {
    const n = vnoise(wx / R.scale, wz / R.scale, 301) * 0.7 + vnoise(wx / (R.scale * 0.4), wz / (R.scale * 0.4), 302) * 0.3
    dy = k * R.amp * (n * 1.7 - 0.45)
  }
  y += dy
  if (id === 'trestle' && zone) {
    const G2 = T.gorge
    const ds = Math.abs(s - zone.gorgeS)
    if (ds < G2.half * 1.25) y -= G2.depth * (1 - sm01(ds / (G2.half * 1.25)))
  }
  // Phase 16b: a hill over each tunnel (a flat top just above the roof over the line, falling away to the sides).
  if (T.tunnels && zone && lat === lat) {
    const M = FEATURES.mound
    for (let i = 0; i < T.tunnels.length; i++) {
      const t = T.tunnels[i]
      const a = zone.s0 + t.at
      const b = a + t.len
      if (s < a - 4 || s > b + 4) continue
      const along = Math.min(s - a + 4, b + 4 - s) / 6
      const top = FEATURES.lintel + 1.0 // just over the roof (5.1 - 5.9)
      const side = d < 8 ? 1 : 1 - sm01((d - 8) / M.width)
      y = Math.max(y, bedY0 + (top + (M.height - top) * sm01((d - 8) / 14)) * side * sm01(along))
    }
  }
  if (id === 'coast') {
    const Sx = T.sea
    const t = sm01((lat - Sx.edge) / Sx.shelf)
    if (t > 0) y += (bedY0 - Sx.drop - y) * t
  }
  return y
}
function themeGround(out, id, y, wx, wz, f, lat) {
  const T = THEMES[id]
  const G2 = GCOL[id]
  const span = id === 'pass' ? 46 : 22
  gTmp.copy(G2.low).lerp(G2.high, Math.min(1, Math.max(0, (y + 2) / span)))
  gTmp.lerp(G2.tint, vnoise(wx / 70, wz / 70, 777) * 0.7) // broad patches of a second tone: the ground stops reading as one flat colour (Phase 17c)
  const rock = Math.max(0, vnoise(wx / 29, wz / 29, 991) - 0.6) * (id === 'pass' ? 2.6 : 2)
  gTmp.lerp(G2.rock, Math.min(0.75, rock))
  if (id === 'coast') gTmp.lerp(SAND, sm01((lat - T.sea.edge + 12) / 14) * 0.95)
  gTmp.lerp(G2.bed, (1 - f) * 0.8)
  out.copy(gTmp)
}

function buildChunkMesh(chunk) {
  const ax = chunk.cx * SIZE
  const az = chunk.cz * SIZE
  gatherTrack(ax, az, ax + SIZE, az + SIZE)
  const themed = hasThemed()
  for (let z = 0; z < EG; z++) {
    for (let x = 0; x < EG; x++) {
      const wx = ax + (x - 1) * STEP
      const wz = az + (z - 1) * STEP
      const f = dunesFactor(wx, wz)
      const e = z * EG + x
      extF[e] = f
      const dune = duneHeight(wx, wz) * f
      let y = dune + (bedY - 0.02) * (1 - f)
      const c = bedD < Infinity ? weight(bedS) : 0
      extC[e] = c
      if (c > 0.001) {
        // Canyon: cliffs beside the line, a river channel cut below the ledge, a quieter floor.
        const nz = vnoise(wx / 55, wz / 55, 17)
        const zone = zoneAt(bedS)
        const w = wall(bedD, bedS, wx, wz, nz)
        const rough = w > 0 ? (vnoise(wx / 9, wz / 9, 23) - 0.5) * Math.min(3, w * 0.25) : 0
        const cut = carve(bedLat, bedS, zone)
        y += c * (w + rough - cut - dune * (1 - CANYON.floorDune))
        extW[e] = w * c
        extV[e] = (cut / CANYON.river.depth) * c
      } else {
        extW[e] = 0
        extV[e] = 0
      }
      extTW[e] = 0
      if (themed) {
        const d = bedD < Infinity ? bedD : 1e4
        themeMix(bedS, tm)
        if (tm.a || tm.b) {
          const y0 = y
          const yA = tm.a ? shapeTheme(tm.a, d, bedLat, wx, wz, y0, bedY, bedS, tm.z) : y0
          const yB = tm.b ? shapeTheme(tm.b, d, bedLat, wx, wz, y0, bedY, bedS, tm.z) : y0
          y = yB + (yA - yB) * tm.w
          // Ground colour: the theme (or the one before it, fading out) at its weight.
          const useA = tm.a && (tm.w >= 0.5 || !tm.b)
          const id = useA ? tm.a : tm.b
          const wt = useA ? (tm.b ? 1 : tm.w) : 1 - tm.w
          themeGround(gTmp2, id, y, wx, wz, f, bedLat)
          extTW[e] = Math.min(1, wt) * 0.92
          extTC[e * 3] = gTmp2.r
          extTC[e * 3 + 1] = gTmp2.g
          extTC[e * 3 + 2] = gTmp2.b
        }
      }
      extH[e] = y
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
      if (extC[e] > 0.001) canyonColor(cTmp, extC[e], extW[e], extV[e], y, wx, wz)
      if (extTW[e] > 0.001) {
        gTmp.setRGB(extTC[e * 3], extTC[e * 3 + 1], extTC[e * 3 + 2])
        cTmp.lerp(gTmp, extTW[e])
      }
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
  chunk.ver = zoneVersion()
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
let packNow = null // the pack new chunks are scattered for (set by createTerrain)

function scatter(chunk) {
  const pack = packNow
  chunk.theme = pack.theme
  const rand = mulberry32((chunk.cx * 73856093) ^ (chunk.cz * 19349663) ^ 0x5eed)
  const ax = chunk.cx * SIZE
  const az = chunk.cz * SIZE
  for (const kind of pack.kinds) {
    const list = (chunk.items[kind] ??= [])
    list.length = 0
    const n = pack.count(kind)
    for (let i = 0; i < n; i++) {
      const lx = rand() * SIZE
      const lz = rand() * SIZE
      const yaw = rand() * Math.PI * 2
      const scale = 0.7 + rand() * 0.6
      const rank = rand()
      // Nearest track sample: how far from the line, and where along it.
      let best = 1e12
      let bi = -1
      for (let k = 0; k < candCount; k++) {
        const dx = cand[k * CS] - (ax + lx)
        const dz = cand[k * CS + 1] - (az + lz)
        const d = dx * dx + dz * dz
        if (d < best) {
          best = d
          bi = k
        }
      }
      const d = Math.sqrt(best)
      const sNear = bi >= 0 ? cand[bi * CS + 3] : 0
      const lat = bi >= 0 ? (ax + lx - cand[bi * CS]) * cand[bi * CS + 4] + (az + lz - cand[bi * CS + 1]) * cand[bi * CS + 5] : 0
      if (!pack.allow(kind, d, sNear, lat, weight(sNear))) continue
      list.push(lx, heightIn(chunk, lx, lz), lz, yaw, scale, rank)
    }
  }
}

// --- Streaming ----------------------------------------------------------------------------
const key = (cx, cz) => (cx + 1048576) * 2097152 + (cz + 1048576)

export function createTerrain(scene, firstPack) {
  const root = new Group()
  root.name = 'terrain'
  scene.add(root)

  const sand = paintDesertSand()
  const map = toTexture(sand.color, { srgb: true, anisotropy: 4 })
  const normalMap = toTexture(sand.normal, { anisotropy: 4 })
  const material = new MeshStandardMaterial({ map, normalMap, normalScale: new Vector2(0.55, 0.55), vertexColors: true, roughness: 1, metalness: 0 })

  // The route's scenery pack (world/packs.js). A new route swaps it in; the old one stays until no
  // loaded chunk is dressed for it any more, then it is disposed.
  let pack = firstPack
  packNow = pack
  const retiring = []
  let restyleBudget = 1 // chunks re-dressed per frame after a route change (more while the screen is faded)
  let night = 0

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
    return { cx: 0, cz: 0, mesh, geometry: g, heights: new Float32Array(G * G), items: {}, colliders: null, near: false, theme: '', ver: -1 }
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
    packOf(chunk.theme)?.addColliders(chunk, bx, bz, density)
  }
  function packOf(theme) {
    if (pack.theme === theme) return pack
    return retiring.find((p) => p.theme === theme) ?? null
  }
  // A chunk built before the route (zone) changed, or dressed for another pack, is re-dressed in place.
  const stale = (c) => c.ver !== zoneVersion() || c.theme !== pack.theme
  function restyle(chunk) {
    const had = !!chunk.colliders
    if (had) dropColliders(chunk)
    buildChunkMesh(chunk)
    if (had) addColliders(chunk)
    sceneryDirty = true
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
    // A new route: its pack replaces the current one (disposed once no chunk uses it).
    setPack(next) {
      if (next === pack) return
      pack.ring && (pack.ring.visible = false)
      retiring.push(pack)
      pack = next
      packNow = next
      pack.setNight(night)
      sceneryDirty = true
    },
    get pack() {
      return pack
    },
    setRestyleBudget(n) {
      restyleBudget = n
    },
    // Chunks still dressed for an earlier route.
    stale() {
      let n = 0
      for (const c of live.values()) if (stale(c)) n++
      return n
    },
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
      // After a route change: re-dress the chunks nearest the train first, a few a frame.
      for (let n = 0; n < restyleBudget; n++) {
        let bestC = null
        let bestD = Infinity
        for (const c of live.values()) {
          if (!stale(c)) continue
          const d = Math.min(Math.hypot((c.cx + 0.5) * SIZE - tx, (c.cz + 0.5) * SIZE - tz), Math.hypot((c.cx + 0.5) * SIZE - px, (c.cz + 0.5) * SIZE - pz))
          if (d < bestD) {
            bestD = d
            bestC = c
          }
        }
        if (!bestC) break
        restyle(bestC)
      }
      if (sceneryDirty) {
        sceneryDirty = false
        const nearR = view * pack.nearFraction
        for (const chunk of live.values()) chunk.near = within(chunk.cx, chunk.cz, tx, tz, nearR) || within(chunk.cx, chunk.cz, px, pz, nearR)
        pack.rebuild(live, density)
        for (let i = retiring.length - 1; i >= 0; i--) {
          const old = retiring[i]
          let used = false
          for (const c of live.values()) if (c.theme === old.theme) used = true
          if (used) old.rebuild(live, density)
          else {
            old.dispose()
            retiring.splice(i, 1)
          }
        }
      }
      pack.update(camera, train)
    },
    // 0 = day, 1 = night: the impostor ring dims with the sky.
    setNight(t) {
      night = t
      pack.setNight(t)
    },
    chunks: () => live.size,
  }
}
