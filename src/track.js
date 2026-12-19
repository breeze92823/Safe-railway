import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial } from 'three'
import { TRACK } from './config.js'
import { origin, onRebase } from './origin.js'
import { RAPIER, addFixed } from './physics.js'
import { mulberry32 } from './textures.js'
import * as physics from './physics.js'

// The endless line.
//
// Path: samples every TRACK.sampleSpacing metres of arc length s, in absolute
// coordinates, kept in a ring buffer. The heading is a sum of sines of s, so the
// same seed always lays the same route. Positions between samples are lerped.
//
// Meshes: the line is cut into pieces of TRACK.pieceLength. A piece is two pooled
// meshes (ballast + sleepers + telegraph poles and wires in one vertex-coloured
// mesh, the rails in a metal one) whose buffers are rewritten in place when the
// piece is reused, so streaming allocates nothing once the pool is warm.
// Pieces near the player also get box colliders along the ballast.

const SP = TRACK.sampleSpacing
const N = TRACK.keep
const MASK = N - 1
const xs = new Float64Array(N)
const zs = new Float64Array(N)
let first = 0 // oldest sample index kept
let last = 0 // newest sample index generated
const phase = mulberry32(TRACK.seed)
const curves = TRACK.curves.map((c) => ({ ...c, phase: c.phase + phase() * Math.PI * 2 }))

// Heading (radians) at arc length s: 0 = toward -Z, + = turning toward +X.
export function headingAt(s) {
  let h = 0
  for (const c of curves) h += c.amp * Math.sin(s / c.length + c.phase)
  return h
}
// dHeading/ds (1/m): how sharply the line bends.
export function curvatureAt(s) {
  let k = 0
  for (const c of curves) k += (c.amp / c.length) * Math.cos(s / c.length + c.phase)
  return k
}

// Height of the rail bed (m) at arc length s, and its slope dh/ds (+ = climbing).
const GR = TRACK.grades
const TAU_G = Math.PI * 2
export function heightAt(s) {
  if (s <= 0) return 0
  let raw = 0
  for (const w of GR.waves) raw += w.amp * Math.sin(s / w.length + w.phase)
  const t = s >= GR.ramp ? 1 : s / GR.ramp
  const u = (raw * t * t * (3 - 2 * t)) / GR.step
  return GR.step * (u - Math.sin(TAU_G * u) / TAU_G)
}
export function gradeAt(s) {
  return (heightAt(s + 1) - heightAt(s - 1)) / 2
}

function append() {
  const k = last + 1
  const h = headingAt((k - 0.5) * SP)
  xs[k & MASK] = xs[last & MASK] + Math.sin(h) * SP
  zs[k & MASK] = zs[last & MASK] - Math.cos(h) * SP
  last = k
  if (last - first >= N) first++
}

// Lays the path from `behind` metres before s0 to TRACK.ahead after it. Sample 0
// (s = 0) is at absolute (0, 0).
export function initPath(s0, behind = 3000) {
  first = Math.floor((s0 - behind) / SP)
  last = first
  xs[first & MASK] = 0
  zs[first & MASK] = 0
  ensureAhead(s0)
  // Shift so s = 0 sits at absolute (0, 0).
  const k0 = 0
  const ox = xs[k0 & MASK]
  const oz = zs[k0 & MASK]
  for (let k = first; k <= last; k++) {
    xs[k & MASK] -= ox
    zs[k & MASK] -= oz
  }
}

export function ensureAhead(s) {
  const want = Math.ceil((s + TRACK.ahead) / SP)
  while (last < want) append()
}

export const pathRange = () => ({ first: first * SP, last: last * SP })

// Absolute position and heading at arc length s. out = { x, z, heading }.
export function sampleAt(s, out) {
  let f = s / SP
  if (f < first) f = first
  if (f > last - 1e-6) f = last - 1e-6
  const k = Math.floor(f)
  const t = f - k
  const a = k & MASK
  const b = (k + 1) & MASK
  out.x = xs[a] + (xs[b] - xs[a]) * t
  out.z = zs[a] + (zs[b] - zs[a]) * t
  out.heading = headingAt(s)
  return out
}

// Arc length of the track point nearest to absolute (x, z): coarse scan, then refine.
export function nearestS(x, z) {
  let best = first
  let bestD = Infinity
  for (let k = first; k <= last; k += 8) {
    const dx = xs[k & MASK] - x
    const dz = zs[k & MASK] - z
    const d = dx * dx + dz * dz
    if (d < bestD) {
      bestD = d
      best = k
    }
  }
  const lo = Math.max(first, best - 8)
  const hi = Math.min(last, best + 8)
  for (let k = lo; k <= hi; k++) {
    const dx = xs[k & MASK] - x
    const dz = zs[k & MASK] - z
    const d = dx * dx + dz * dz
    if (d <= bestD) {
      bestD = d
      best = k
    }
  }
  return { s: best * SP, distance: Math.sqrt(bestD) }
}

// Calls fn(x, z, s) for every `step`-th sample inside an absolute box (terrain bed flattening).
export function forSamplesIn(minX, minZ, maxX, maxZ, step, fn) {
  for (let k = first; k <= last; k += step) {
    const x = xs[k & MASK]
    const z = zs[k & MASK]
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) fn(x, z, k * SP)
  }
}

// --- Piece meshes -------------------------------------------------------------------------

const L = TRACK.pieceLength
const RINGS = Math.round(L / SP) + 1
const MAX_SLEEPERS = Math.ceil(L / TRACK.sleeperSpacing) + 1
const MAX_POLES = Math.ceil(L / TRACK.pole.spacing) + 1
const WIRE_SEGS = 8
const BOX_V = 20 // 5 faces, no bottom
const BOX_I = 30
const BED_V = RINGS * 6
const BED_I = (RINGS - 1) * 18
const BED_VERTS = BED_V + MAX_SLEEPERS * BOX_V + MAX_POLES * 2 * BOX_V + MAX_POLES * 2 * (WIRE_SEGS + 1) * 2
const BED_INDS = BED_I + MAX_SLEEPERS * BOX_I + MAX_POLES * 2 * BOX_I + MAX_POLES * 2 * WIRE_SEGS * 6
const RAIL_VERTS = RINGS * 6 * 2
const RAIL_INDS = (RINGS - 1) * 18 * 2

const C = Object.fromEntries(Object.entries(TRACK.colors).map(([k, v]) => [k, new Color(v)]))

// Writes positions/normals/colours/indices into preallocated arrays.
class Writer {
  constructor(verts, inds, colors) {
    this.pos = new Float32Array(verts * 3)
    this.nor = new Float32Array(verts * 3)
    this.col = colors ? new Float32Array(verts * 3) : null
    this.idx = new Uint16Array(inds)
    this.v = 0
    this.i = 0
  }
  reset() {
    this.v = 0
    this.i = 0
  }
  vert(x, y, z, nx, ny, nz, c) {
    const o = this.v * 3
    this.pos[o] = x
    this.pos[o + 1] = y
    this.pos[o + 2] = z
    this.nor[o] = nx
    this.nor[o + 1] = ny
    this.nor[o + 2] = nz
    if (this.col) {
      this.col[o] = c.r
      this.col[o + 1] = c.g
      this.col[o + 2] = c.b
    }
    return this.v++
  }
  // Quad a-b-c-d, wound so its face points along (nx, ny, nz).
  quad(a, b, c, d, nx, ny, nz) {
    const p = this.pos
    const ux = p[b * 3] - p[a * 3]
    const uy = p[b * 3 + 1] - p[a * 3 + 1]
    const uz = p[b * 3 + 2] - p[a * 3 + 2]
    const vx = p[c * 3] - p[a * 3]
    const vy = p[c * 3 + 1] - p[a * 3 + 1]
    const vz = p[c * 3 + 2] - p[a * 3 + 2]
    const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz
    const I = this.idx
    let i = this.i
    if (dot >= 0) {
      I[i++] = a; I[i++] = b; I[i++] = c
      I[i++] = a; I[i++] = c; I[i++] = d
    } else {
      I[i++] = a; I[i++] = c; I[i++] = b
      I[i++] = a; I[i++] = d; I[i++] = c
    }
    this.i = i
  }
  // Box with no bottom: centre (cx, cy, cz), horizontal axis (ax, az) of half
  // length ha, half height hy, half depth hb along the perpendicular.
  box(cx, cy, cz, ax, az, ha, hy, hb, color) {
    const bx = -az
    const bz = ax
    const face = (nx, ny, nz, ux, uy, uz, hu, vx, vy, vz, hv, hn) => {
      const ox = cx + nx * hn
      const oy = cy + ny * hn
      const oz = cz + nz * hn
      const a = this.vert(ox - ux * hu - vx * hv, oy - uy * hu - vy * hv, oz - uz * hu - vz * hv, nx, ny, nz, color)
      const b = this.vert(ox + ux * hu - vx * hv, oy + uy * hu - vy * hv, oz + uz * hu - vz * hv, nx, ny, nz, color)
      const c = this.vert(ox + ux * hu + vx * hv, oy + uy * hu + vy * hv, oz + uz * hu + vz * hv, nx, ny, nz, color)
      const d = this.vert(ox - ux * hu + vx * hv, oy - uy * hu + vy * hv, oz - uz * hu + vz * hv, nx, ny, nz, color)
      this.quad(a, b, c, d, nx, ny, nz)
    }
    face(ax, 0, az, 0, 1, 0, hy, bx, 0, bz, hb, ha)
    face(-ax, 0, -az, 0, 1, 0, hy, bx, 0, bz, hb, ha)
    face(bx, 0, bz, 0, 1, 0, hy, ax, 0, az, ha, hb)
    face(-bx, 0, -bz, 0, 1, 0, hy, ax, 0, az, ha, hb)
    face(0, 1, 0, ax, 0, az, ha, bx, 0, bz, hb, hy)
  }
  // Collapses unused reserved vertices to a point (invisible) and pads indices.
  finish(maxV, maxI) {
    for (let v = this.v; v < maxV; v++) {
      const o = v * 3
      this.pos[o] = this.pos[o + 1] = this.pos[o + 2] = 0
    }
    for (let i = this.i; i < maxI; i++) this.idx[i] = 0
  }
}

// Ring frames for one piece, in piece-local coordinates (relative to its first sample).
const ringX = new Float64Array(RINGS)
const ringZ = new Float64Array(RINGS)
const ringRX = new Float64Array(RINGS) // right vector
const ringRZ = new Float64Array(RINGS)
const ringY = new Float64Array(RINGS) // bed height
const tmp = { x: 0, z: 0, heading: 0 }

function sweep(w, ring0, lat0, y0, lat1, y1, nLat, nY, color, jitter) {
  // A strip between two profile points, swept along the piece's rings.
  let prevA = -1
  let prevB = -1
  for (let r = 0; r < RINGS; r++) {
    const rx = ringRX[r]
    const rz = ringRZ[r]
    const c = jitter ? jitter(r) : color
    const h = ringY[r]
    const a = w.vert(ringX[r] + rx * lat0, y0 + h, ringZ[r] + rz * lat0, rx * nLat, nY, rz * nLat, c)
    const b = w.vert(ringX[r] + rx * lat1, y1 + h, ringZ[r] + rz * lat1, rx * nLat, nY, rz * nLat, c)
    if (r > 0) w.quad(prevA, prevB, b, a, rx * nLat, nY, rz * nLat)
    prevA = a
    prevB = b
  }
}

const shade = new Color()
function buildPiece(piece, bed, rails) {
  const s0 = piece.index * L
  sampleAt(s0, tmp)
  const ox = tmp.x
  const oz = tmp.z
  piece.ax = ox
  piece.az = oz
  for (let r = 0; r < RINGS; r++) {
    sampleAt(s0 + r * SP, tmp)
    ringX[r] = tmp.x - ox
    ringZ[r] = tmp.z - oz
    ringRX[r] = Math.cos(tmp.heading)
    ringRZ[r] = Math.sin(tmp.heading)
    ringY[r] = heightAt(s0 + r * SP)
  }
  const rand = mulberry32(piece.index * 7919 + 13)

  // Ballast: two sloped sides and a flat top.
  bed.reset()
  const bw = TRACK.ballastBaseWidth / 2
  const tw = TRACK.ballastTopWidth / 2
  const top = TRACK.ballastTop
  const sx = bw - tw
  const sl = Math.hypot(sx, top + 0.1)
  const jitter = () => shade.copy(C.ballast).lerp(C.ballastDark, rand() * 0.7)
  sweep(bed, 0, -bw, -0.1, -tw, top, -(top + 0.1) / sl, sx / sl, null, jitter)
  sweep(bed, 0, -tw, top, tw, top, 0, 1, null, jitter)
  sweep(bed, 0, tw, top, bw, -0.1, (top + 0.1) / sl, sx / sl, null, jitter)

  // Sleepers at absolute multiples of the spacing (so pieces line up).
  const ss = TRACK.sleeperSpacing
  const sh = TRACK.sleeper.height / 2
  for (let s = Math.ceil(s0 / ss) * ss; s < s0 + L - 1e-6; s += ss) {
    sampleAt(s, tmp)
    shade.copy(C.sleeper).multiplyScalar(0.75 + rand() * 0.4)
    const rx = Math.cos(tmp.heading)
    const rz = Math.sin(tmp.heading)
    bed.box(tmp.x - ox, top + sh + heightAt(s), tmp.z - oz, rx, rz, TRACK.sleeper.length / 2, sh, TRACK.sleeper.width / 2, shade)
  }

  // Telegraph poles on the right of the line, wires sagging to the next pole.
  const P = TRACK.pole
  for (let s = Math.ceil(s0 / P.spacing) * P.spacing; s < s0 + L - 1e-6; s += P.spacing) {
    sampleAt(s, tmp)
    const rx = Math.cos(tmp.heading)
    const rz = Math.sin(tmp.heading)
    const px = tmp.x - ox + rx * P.offset
    const pz = tmp.z - oz + rz * P.offset
    const py = heightAt(s)
    const qy = heightAt(s + P.spacing)
    bed.box(px, py + P.height / 2 - 0.5, pz, rx, rz, 0.13, P.height / 2 + 0.5, 0.13, C.pole)
    bed.box(px, py + P.height - 0.45, pz, rx, rz, 0.85, 0.07, 0.08, C.pole)
    sampleAt(s + P.spacing, tmp)
    const qx = tmp.x - ox + Math.cos(tmp.heading) * P.offset
    const qz = tmp.z - oz + Math.sin(tmp.heading) * P.offset
    for (const side of [-0.7, 0.7]) {
      let pa = -1
      let pb = -1
      for (let k = 0; k <= WIRE_SEGS; k++) {
        const t = k / WIRE_SEGS
        const x = px + (qx - px) * t + rx * side
        const z = pz + (qz - pz) * t + rz * side
        const y = py + (qy - py) * t + P.height - 0.4 - Math.sin(t * Math.PI) * 0.6
        const a = bed.vert(x, y - 0.03, z, 0, 1, 0, C.wire)
        const b = bed.vert(x, y + 0.03, z, 0, 1, 0, C.wire)
        if (k > 0) bed.quad(pa, pb, b, a, rx, 0, rz)
        pa = a
        pb = b
      }
    }
  }
  bed.finish(BED_VERTS, BED_INDS)

  // Rails: a head with two sides, at +-gauge/2.
  rails.reset()
  const hw = TRACK.rail.head / 2
  const rt = TRACK.railTop
  const rb = rt - TRACK.rail.height - 0.05
  for (const side of [-TRACK.gauge / 2, TRACK.gauge / 2]) {
    sweep(rails, 0, side - hw, rb, side - hw, rt, -1, 0, C.rail)
    sweep(rails, 0, side - hw, rt, side + hw, rt, 0, 1, C.rail)
    sweep(rails, 0, side + hw, rt, side + hw, rb, 1, 0, C.rail)
  }
  rails.finish(RAIL_VERTS, RAIL_INDS)
}

function makeGeometry(w) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(w.pos, 3))
  g.setAttribute('normal', new BufferAttribute(w.nor, 3))
  if (w.col) g.setAttribute('color', new BufferAttribute(w.col, 3))
  g.setIndex(new BufferAttribute(w.idx, 1))
  return g
}

export function createTrack(scene) {
  const group = new Group()
  group.name = 'track'
  scene.add(group)
  const bedMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })
  const railMaterial = new MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.32, metalness: 0.85 })

  const live = new Map() // piece index -> piece
  const pool = []
  let viewAhead = TRACK.viewAhead
  let wantMin = 0
  let wantMax = -1
  let nearMin = 0
  let nearMax = -1

  const wanted = (i) => (i >= wantMin && i <= wantMax) || (i >= nearMin && i <= nearMax)

  function obtain() {
    if (pool.length) return pool.pop()
    const bedW = new Writer(BED_VERTS, BED_INDS, true)
    const railW = new Writer(RAIL_VERTS, RAIL_INDS, true)
    const bed = new Mesh(makeGeometry(bedW), bedMaterial)
    const rail = new Mesh(makeGeometry(railW), railMaterial)
    bed.receiveShadow = true
    rail.castShadow = false
    rail.receiveShadow = true
    return { index: 0, ax: 0, az: 0, bed, rail, bedW, railW, colliders: null }
  }

  function upload(mesh) {
    const g = mesh.geometry
    for (const key of ['position', 'normal', 'color']) if (g.attributes[key]) g.attributes[key].needsUpdate = true
    g.index.needsUpdate = true
    g.computeBoundingSphere()
  }

  function place(piece) {
    const x = piece.ax - origin.x
    const z = piece.az - origin.z
    piece.bed.position.set(x, 0, z)
    piece.rail.position.set(x, 0, z)
  }

  function load(index) {
    const piece = obtain()
    piece.index = index
    buildPiece(piece, piece.bedW, piece.railW)
    upload(piece.bed)
    upload(piece.rail)
    place(piece)
    group.add(piece.bed, piece.rail)
    live.set(index, piece)
  }

  function unload(piece) {
    group.remove(piece.bed, piece.rail)
    dropColliders(piece)
    live.delete(piece.index)
    pool.push(piece)
  }

  // Ballast boxes every 8 m so the player stands on top of the track bed.
  function addColliders(piece) {
    if (piece.colliders) return
    piece.colliders = []
    const half = TRACK.ballastTop / 2
    for (let s = piece.index * L + 4; s < (piece.index + 1) * L; s += 8) {
      sampleAt(s, tmp)
      // Yaw about Y, then pitch about the box's own X so it lies along the grade.
      const yaw = -tmp.heading
      const pitch = Math.atan(gradeAt(s))
      const cy = Math.cos(yaw / 2)
      const sy = Math.sin(yaw / 2)
      const cp = Math.cos(pitch / 2)
      const sp = Math.sin(pitch / 2)
      const c = addFixed(
        RAPIER.ColliderDesc.cuboid(TRACK.ballastTopWidth / 2 + 0.4, half, 4.1),
        { x: tmp.x - origin.x, y: half + heightAt(s), z: tmp.z - origin.z },
        { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp },
      )
      piece.colliders.push(c)
    }
  }
  function dropColliders(piece) {
    if (!piece.colliders) return
    for (const c of piece.colliders) physics.world.removeCollider(c, false)
    piece.colliders = null
  }

  onRebase((dx, dz) => {
    for (const piece of live.values()) {
      place(piece)
      if (piece.colliders) {
        for (const c of piece.colliders) {
          const t = c.translation()
          c.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz })
        }
      }
    }
  })

  return {
    group,
    setView(m) {
      viewAhead = m + 120
    },
    // trainS: engine arc length. player: { s, distance } from nearestS, or null.
    update(trainS, player) {
      ensureAhead(trainS + viewAhead)
      wantMin = Math.floor((trainS - 260) / L)
      wantMax = Math.floor((trainS + viewAhead) / L)
      if (player && player.distance < viewAhead) {
        nearMin = Math.floor((player.s - viewAhead * 0.6) / L)
        nearMax = Math.floor((player.s + viewAhead * 0.6) / L)
      } else {
        nearMin = 0
        nearMax = -1
      }
      for (const piece of live.values()) if (!wanted(piece.index)) unload(piece)
      // At most two new pieces a frame (each is a few thousand vertices).
      let budget = 2
      for (let i = wantMin; i <= wantMax && budget > 0; i++) if (!live.has(i)) (load(i), budget--)
      for (let i = nearMin; i <= nearMax && budget > 0; i++) if (!live.has(i)) (load(i), budget--)
      // Colliders only on pieces close to the player.
      for (const piece of live.values()) {
        const close = player && player.distance < TRACK.colliderRange && Math.abs(piece.index * L + L / 2 - player.s) < L / 2 + TRACK.colliderRange
        if (close) addColliders(piece)
        else dropColliders(piece)
      }
    },
    pieces: () => live.size,
  }
}

