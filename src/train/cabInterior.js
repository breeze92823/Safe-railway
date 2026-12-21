import {
  BufferAttribute,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Euler,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TRAIN } from '../config.js'
import { mulberry32, toTexture } from '../textures.js'

// The detailed driver's cab interior (static parts), modelled on the reference cab: a riveted, domed backhead with panel seams, a copper
// pipe arc with brass hand-wheels, twin gauges on a bracket with siphon loops, an octagonal fire-hole mouth with a latch bar and a shelf,
// water-glass fittings, lever quadrants with teeth, rounded window frames, a dark lined interior with roof ribs, and a coal bin.
//
// Mobile budget: every static part is merged into THREE meshes (dark metal, warm brass/copper, the painted backhead), colours carried
// per vertex so one material serves iron, soot, coal and cream alike. Fine detail (rivets, seams, scratches, soot) is painted once into
// small canvas textures, not modelled. Nothing here casts a shadow (the cab roof and walls already do), and cab.js hides the whole interior
// when the camera is far from the cab. About 9k triangles. The moving controls are built in cab.js with the same tint helpers.

const K = TRAIN.cab
const F = K.floor
const BH = K.backhead
const FLOOR = F + 0.06 // top of the diamond-plate floor
const TAU = Math.PI * 2

// Dome of the backhead (the boiler's back end), centred on the boiler axis.
export const DOME = { x: 0, y: 2.33, z: BH - 0.03, r: 0.97, rim: 1.0, bulge: 0.09 }
// Fire-hole mouth (octagonal, sticks out of the dome), centred on the firebox door.
export const MOUTH = { y: F + K.door.y, back: BH - 0.02, depth: 0.2 }
export const MOUTH_FRONT = MOUTH.back + MOUTH.depth

export const COL = {
  iron: '#4a4e55',
  black: '#26272a',
  soot: '#1a1a1b',
  steel: '#71767d',
  brass: '#d6a33c',
  copper: '#c0703f',
  coal: '#1f1e1d',
  cream: '#d9d1bc',
  wood: '#8a5a2b',
  red: '#b02a1e',
  lining: '#2f3134',
}

const _m = new Matrix4()
const _e = new Euler()
const _c = new Color()

// Non-indexed copy of geo, transformed, with a flat per-vertex colour (merges with anything else made here).
export function tint(geo, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, flat = false) {
  if (rx || ry || rz) geo.applyMatrix4(_m.makeRotationFromEuler(_e.set(rx, ry, rz)))
  if (x || y || z) geo.translate(x, y, z)
  const g = geo.index ? geo.toNonIndexed() : geo
  if (g !== geo) geo.dispose()
  if (flat) g.computeVertexNormals() // non-indexed: one normal per face (faceted coal)
  _c.set(hex)
  const n = g.attributes.position.count
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    col[i * 3] = _c.r
    col[i * 3 + 1] = _c.g
    col[i * 3 + 2] = _c.b
  }
  g.setAttribute('color', new BufferAttribute(col, 3))
  return g
}

// Merges tinted geometries (disposing the parts).
export function merge(list) {
  const g = mergeGeometries(list)
  for (const p of list) p.dispose()
  return g
}

// Per-material lists of tinted parts.
class Kit {
  constructor() {
    this.parts = { dark: [], warm: [] }
  }
  add(mat, hex, geo, x, y, z, rx, ry, rz, flat) {
    this.parts[mat].push(tint(geo, hex, x, y, z, rx, ry, rz, flat))
    return this
  }
  box(mat, hex, w, h, d, x, y, z, rx, ry, rz) {
    return this.add(mat, hex, new BoxGeometry(w, h, d), x, y, z, rx, ry, rz)
  }
  cyl(mat, hex, r, len, x, y, z, axis = 'y', seg = 8) {
    const g = new CylinderGeometry(r, r, len, seg, 1)
    if (axis === 'x') g.rotateZ(Math.PI / 2)
    if (axis === 'z') g.rotateX(Math.PI / 2)
    return this.add(mat, hex, g, x, y, z)
  }
  // Pipe from a to b (any direction) with a little ball at each end.
  pipe(mat, hex, r, ax, ay, az, bx, by, bz, seg = 6) {
    const dx = bx - ax
    const dy = by - ay
    const dz = bz - az
    const len = Math.hypot(dx, dy, dz)
    const g = new CylinderGeometry(r, r, len, seg, 1)
    // Align +Y with the direction.
    const yaw = Math.atan2(dx, dz)
    const pitch = Math.acos(Math.max(-1, Math.min(1, dy / len)))
    g.applyMatrix4(_m.makeRotationFromEuler(_e.set(pitch, yaw, 0, 'YXZ')))
    this.add(mat, hex, g, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
    return this
  }
  ball(mat, hex, r, x, y, z) {
    return this.add(mat, hex, new SphereGeometry(r, 6, 4), x, y, z)
  }
  // Five-spoke hand-wheel facing +Z with a stem back into the backhead.
  wheel(x, y, z, r, hex = COL.brass, stem = 0.06) {
    this.add('warm', hex, new TorusGeometry(r, r * 0.15, 5, 14), x, y, z)
    for (let i = 0; i < 5; i++) {
      const s = new BoxGeometry(r, r * 0.17, r * 0.14)
      s.translate(r / 2, 0, 0)
      this.add('warm', hex, s, x, y, z, 0, 0, (i * TAU) / 5 + 0.3)
    }
    this.cyl('warm', hex, r * 0.26, 0.05, x, y, z, 'z', 8)
    this.cyl('dark', COL.iron, 0.016, stem, x, y, z - stem / 2, 'z', 6)
    return this
  }
}

// Rounded window corner: the square of side r minus a quarter disc, filling the corner whose opening points along local (+x, +y);
// k quarter-turns point it elsewhere (1: -x,+y, 2: -x,-y, 3: +x,-y). Extruded d along local +Z.
function fillet(r, d) {
  const s = new Shape()
  s.moveTo(0, 0)
  s.lineTo(r, 0)
  s.absarc(r, r, r, -Math.PI / 2, -Math.PI, true)
  s.lineTo(0, 0)
  return new ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 4 })
}

function octagon(a, h, c) {
  const s = new Shape()
  s.moveTo(-a + c, -h)
  s.lineTo(a - c, -h)
  s.lineTo(a, -h + c)
  s.lineTo(a, h - c)
  s.lineTo(a - c, h)
  s.lineTo(-a + c, h)
  s.lineTo(-a, h - c)
  s.lineTo(-a, -h + c)
  s.closePath()
  return s
}

// --- Painted textures (drawn once) ---------------------------------------------------------------

function canvas(size) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  return c
}

// The backhead face: panels, seams, rivet rows, scratches and soot, planar-mapped onto the dome (1 m of dome = 256 px at 512).
function paintBackhead(S = 512) {
  const c = canvas(S)
  const g = c.getContext('2d')
  const k = S / 2 / DOME.rim
  const px = (x) => S / 2 + x * k
  const py = (y) => S / 2 - y * k
  const rand = mulberry32(4242)
  // Base: charcoal, lighter where the light from the windows falls (top).
  const base = g.createRadialGradient(px(0), py(0.35), 10, px(0), py(0.1), S * 0.55)
  base.addColorStop(0, '#62666d')
  base.addColorStop(0.6, '#45484e')
  base.addColorStop(1, '#2a2c30')
  g.fillStyle = base
  g.fillRect(0, 0, S, S)
  // Mottled wear.
  for (let i = 0; i < 260; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.035)'
    const r = 4 + rand() * 22
    g.beginPath()
    g.arc(rand() * S, rand() * S, r, 0, TAU)
    g.fill()
  }
  // Seams: a dark groove with a bright lower lip.
  const seam = (draw) => {
    g.lineCap = 'round'
    g.strokeStyle = '#17181a'
    g.lineWidth = 4
    g.beginPath()
    draw(0)
    g.stroke()
    g.strokeStyle = 'rgba(160,166,176,0.45)'
    g.lineWidth = 1.5
    g.beginPath()
    draw(2.5)
    g.stroke()
  }
  const hy = 0.36 // horizontal seam height above the centre
  const hx = Math.sqrt(DOME.r * DOME.r - hy * hy)
  seam((o) => {
    g.moveTo(px(-hx), py(hy) + o)
    g.lineTo(px(hx), py(hy) + o)
  })
  for (const sx of [-0.33, 0.33]) {
    const top = Math.sqrt(DOME.r * DOME.r - sx * sx)
    seam((o) => {
      g.moveTo(px(sx) + o, py(hy))
      g.lineTo(px(sx) + o, py(top))
    })
  }
  seam((o) => g.arc(px(0), py(0), 0.86 * k + o, 0, TAU))
  // Rivets: dark dot with a highlight.
  const rivet = (x, y) => {
    g.fillStyle = '#1c1d20'
    g.beginPath()
    g.arc(x, y, 3.4, 0, TAU)
    g.fill()
    g.fillStyle = 'rgba(190,196,205,0.8)'
    g.beginPath()
    g.arc(x - 0.9, y - 0.9, 1.5, 0, TAU)
    g.fill()
  }
  for (let a = 0; a < TAU; a += TAU / 72) rivet(px(Math.cos(a) * 0.925), py(Math.sin(a) * 0.925))
  for (let a = 0; a < TAU; a += TAU / 56) rivet(px(Math.cos(a) * 0.8), py(Math.sin(a) * 0.8))
  for (let x = -hx + 0.08; x < hx - 0.05; x += 0.07) {
    rivet(px(x), py(hy + 0.035))
    rivet(px(x), py(hy - 0.035))
  }
  for (const sx of [-0.33, 0.33]) {
    const top = Math.sqrt(DOME.r * DOME.r - sx * sx) - 0.08
    for (let y = hy + 0.08; y < top; y += 0.07) {
      rivet(px(sx - 0.035), py(y))
      rivet(px(sx + 0.035), py(y))
    }
  }
  // Scratches.
  for (let i = 0; i < 110; i++) {
    const x = rand() * S
    const y = rand() * S
    const a = rand() * TAU
    const l = 4 + rand() * 24
    g.strokeStyle = `rgba(175,182,192,${0.1 + rand() * 0.3})`
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l)
    g.stroke()
  }
  // Soot around the fire hole and grime toward the rim and the bottom.
  const fy = py(MOUTH.y - DOME.y)
  const soot = g.createRadialGradient(px(0), fy, 0.25 * k, px(0), fy, 0.62 * k)
  soot.addColorStop(0, 'rgba(10,8,6,0.75)')
  soot.addColorStop(1, 'rgba(10,8,6,0)')
  g.fillStyle = soot
  g.fillRect(0, 0, S, S)
  const rim = g.createRadialGradient(S / 2, S / 2, 0.6 * k, S / 2, S / 2, DOME.rim * k)
  rim.addColorStop(0, 'rgba(0,0,0,0)')
  rim.addColorStop(1, 'rgba(0,0,0,0.5)')
  g.fillStyle = rim
  g.fillRect(0, 0, S, S)
  const low = g.createLinearGradient(0, py(-0.2), 0, S)
  low.addColorStop(0, 'rgba(0,0,0,0)')
  low.addColorStop(1, 'rgba(0,0,0,0.35)')
  g.fillStyle = low
  g.fillRect(0, 0, S, S)
  return toTexture(c, { srgb: true, anisotropy: 4 })
}

// A light tile that multiplies every dark part: speckle, scuffs and a few oily stains (128 px).
function paintGrime(S = 128) {
  const c = canvas(S)
  const g = c.getContext('2d')
  const rand = mulberry32(77)
  g.fillStyle = '#dedede'
  g.fillRect(0, 0, S, S)
  for (let i = 0; i < 500; i++) {
    const v = 150 + Math.floor(rand() * 90)
    g.fillStyle = `rgba(${v},${v},${v},0.35)`
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2)
  }
  for (let i = 0; i < 6; i++) {
    const x = rand() * S
    const y = rand() * S
    const r = 8 + rand() * 18
    const s = g.createRadialGradient(x, y, 0, x, y, r)
    s.addColorStop(0, 'rgba(90,85,80,0.35)')
    s.addColorStop(1, 'rgba(90,85,80,0)')
    g.fillStyle = s
    g.fillRect(0, 0, S, S)
  }
  for (let i = 0; i < 40; i++) {
    const x = rand() * S
    const y = rand() * S
    const a = rand() * TAU
    const l = 3 + rand() * 14
    g.strokeStyle = 'rgba(255,255,255,0.55)'
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l)
    g.stroke()
  }
  return toTexture(c, { srgb: true, anisotropy: 2 })
}

// Firebox door halves: perforated iron (map) and the same holes lit (emissive map: the fire shows through when the door is shut).
export function paintDoor(S = 64) {
  const c = canvas(S)
  const e = canvas(S)
  const g = c.getContext('2d')
  const h = e.getContext('2d')
  const grad = g.createLinearGradient(0, 0, S, S)
  grad.addColorStop(0, '#45474c')
  grad.addColorStop(1, '#232427')
  g.fillStyle = grad
  g.fillRect(0, 0, S, S)
  g.strokeStyle = 'rgba(190,195,205,0.35)'
  g.lineWidth = 2
  g.strokeRect(3, 3, S - 6, S - 6)
  h.fillStyle = '#000'
  h.fillRect(0, 0, S, S)
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const x = S * (0.32 + col * 0.36)
      const y = S * (0.24 + row * 0.26)
      g.fillStyle = '#060606'
      g.beginPath()
      g.arc(x, y, 3.6, 0, TAU)
      g.fill()
      g.strokeStyle = 'rgba(200,205,215,0.4)'
      g.lineWidth = 1
      g.beginPath()
      g.arc(x, y, 4.6, 0.2 * Math.PI, 1.1 * Math.PI)
      g.stroke()
      h.fillStyle = '#fff'
      h.beginPath()
      h.arc(x, y, 3, 0, TAU)
      h.fill()
    }
  }
  return { map: toTexture(c, { srgb: true, anisotropy: 2 }), glow: toTexture(e, { srgb: true, anisotropy: 2 }) }
}

// Fire behind the door: white-hot bed fading up to deep red, with flame tongues (128 px).
export function paintFire(S = 128) {
  const c = canvas(S)
  const g = c.getContext('2d')
  const rand = mulberry32(9)
  const grad = g.createLinearGradient(0, S, 0, 0)
  grad.addColorStop(0, '#fff1c4')
  grad.addColorStop(0.25, '#ffb347')
  grad.addColorStop(0.6, '#e0521a')
  grad.addColorStop(1, '#5a1406')
  g.fillStyle = grad
  g.fillRect(0, 0, S, S)
  for (let i = 0; i < 14; i++) {
    const x = rand() * S
    const w = 6 + rand() * 14
    const top = S * (0.15 + rand() * 0.45)
    const tongue = g.createLinearGradient(0, S, 0, top)
    tongue.addColorStop(0, 'rgba(255,235,170,0.9)')
    tongue.addColorStop(1, 'rgba(255,140,40,0)')
    g.fillStyle = tongue
    g.beginPath()
    g.moveTo(x - w, S)
    g.quadraticCurveTo(x - w * 0.3, top + (S - top) * 0.4, x, top)
    g.quadraticCurveTo(x + w * 0.3, top + (S - top) * 0.4, x + w, S)
    g.fill()
  }
  return toTexture(c, { srgb: true, anisotropy: 2 })
}

// --- The static interior ---------------------------------------------------------------------------

export function buildCabInterior() {
  const k = new Kit()
  const cabZ = K.z
  const cabD = K.depth
  const z0 = cabZ - cabD / 2
  const z1 = cabZ + cabD / 2
  const D = DOME
  const surf = (x, y) => D.z + D.bulge * Math.max(0, 1 - (x * x + (y - D.y) * (y - D.y)) / (D.r * D.r)) // dome face z at (x, y)

  // --- Backhead dome (its own textured mesh) ---
  const prof = [new Vector2(D.rim, -0.05), new Vector2(D.rim, 0)]
  for (let i = 0; i <= 7; i++) {
    const r = Math.max(0.001, D.r * (1 - i / 7))
    prof.push(new Vector2(r, D.bulge * (1 - (r / D.r) ** 2)))
  }
  const domeGeo = new LatheGeometry(prof, 32)
  domeGeo.rotateX(Math.PI / 2)
  const pos = domeGeo.attributes.position
  const uv = domeGeo.attributes.uv
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (2 * D.rim) + 0.5, pos.getY(i) / (2 * D.rim) + 0.5)
  domeGeo.translate(D.x, D.y, D.z)
  const dome = new Mesh(domeGeo, new MeshStandardMaterial({ map: paintBackhead(), roughness: 0.55, metalness: 0.45 }))
  // Rim bead and the outer flange ring.
  k.add('dark', COL.iron, new TorusGeometry(D.rim, 0.028, 5, 40), D.x, D.y, D.z + 0.005)
  k.add('dark', COL.black, new TorusGeometry(D.rim + 0.06, 0.02, 4, 40), D.x, D.y, D.z - 0.02)

  // --- Fire-hole mouth, latch bar and shelf ---
  const outer = octagon(0.42, 0.34, 0.11)
  outer.holes.push(octagon(0.3, 0.24, 0.07))
  k.add('dark', COL.black, new ExtrudeGeometry(outer, { depth: MOUTH.depth, bevelEnabled: false }), 0, MOUTH.y, MOUTH.back)
  k.add('dark', COL.iron, new TorusGeometry(0.33, 0.014, 4, 8), 0, MOUTH.y, MOUTH_FRONT, 0, 0, Math.PI / 8) // raised lip round the hole
  for (const s of [-1, 1]) {
    for (const dy of [-0.14, 0.14]) k.cyl('dark', COL.iron, 0.02, 0.09, s * 0.315, MOUTH.y + dy, MOUTH_FRONT + 0.02, 'y', 6) // hinge knuckles
  }
  const latchY = MOUTH.y + 0.4
  k.box('dark', COL.iron, 0.95, 0.05, 0.05, 0.02, latchY, MOUTH_FRONT - 0.02) // latch bar
  k.cyl('dark', COL.iron, 0.045, 0.07, 0.02, latchY, MOUTH_FRONT, 'z', 10) // its pivot boss
  k.box('dark', COL.iron, 0.04, 0.26, 0.04, 0.02, latchY + 0.1, MOUTH_FRONT + 0.03, 0, 0, -0.55) // the handle
  k.box('dark', COL.iron, 0.05, 0.16, 0.05, -0.42, latchY - 0.06, MOUTH_FRONT - 0.03) // linkage down to the door
  k.box('dark', COL.black, 1.0, 0.06, 0.26, 0, MOUTH.y - 0.4, MOUTH_FRONT - 0.08) // fire shelf
  k.box('warm', COL.brass, 1.0, 0.015, 0.02, 0, MOUTH.y - 0.37, MOUTH_FRONT + 0.05) // its brass edge

  // --- Copper pipe arc over the dome, its down-pipes and the brass valve wheels on it ---
  const arcR = 1.04
  const arcZ = BH + 0.025
  const a0 = (12 * Math.PI) / 180
  k.add('warm', COL.copper, new TorusGeometry(arcR, 0.026, 6, 30, Math.PI - 2 * a0), D.x, D.y, arcZ, 0, 0, a0)
  for (const s of [-1, 1]) {
    const ex = s * arcR * Math.cos(a0)
    const ey = D.y + arcR * Math.sin(a0)
    k.ball('warm', COL.copper, 0.032, ex, ey, arcZ)
    k.pipe('warm', COL.copper, 0.026, ex, ey, arcZ, ex, FLOOR, arcZ)
    for (const fy of [ey - 0.3, FLOOR + 0.3]) k.cyl('warm', COL.brass, 0.036, 0.03, ex, fy, arcZ, 'y', 8) // flanges
    const wa = (28 * Math.PI) / 180 // low on the shoulder, under the window line
    k.wheel(s * arcR * Math.cos(wa), D.y + arcR * Math.sin(wa), arcZ + 0.06, 0.085)
  }
  // Steam manifold along the top with two T-handle valves.
  k.pipe('warm', COL.brass, 0.022, -0.62, 3.38, BH + 0.03, 0.62, 3.38, BH + 0.03)
  for (const x of [-0.5, 0.5]) {
    k.cyl('warm', COL.brass, 0.03, 0.07, x, 3.38, BH + 0.06, 'z', 8)
    k.box('warm', COL.brass, 0.1, 0.018, 0.018, x, 3.38, BH + 0.1)
  }

  // --- Twin gauges on a bracket (faces and needles are live in cab.js) ---
  const G = K.gauge
  const gy = F + G.y
  k.box('dark', COL.black, 0.86, 0.34, 0.03, 0, gy - 0.02, BH + 0.0) // backing plate
  for (const s of [-1, 1]) {
    const gx = s * G.x
    k.cyl('warm', COL.brass, G.radius + 0.035, 0.07, gx, gy, BH + 0.04, 'z', 20) // bezel body (front at BH + 0.075, behind the face)
    k.add('warm', COL.brass, new TorusGeometry(G.radius + 0.02, 0.016, 5, 20), gx, gy, BH + 0.087) // front lip
    k.cyl('warm', COL.brass, 0.02, 0.05, gx, gy + G.radius + 0.05, BH + 0.05, 'y', 6) // top nipple
    // Siphon: stem down, a U bend and back up into the manifold behind.
    const by = gy - G.radius - 0.1
    k.pipe('warm', COL.brass, 0.011, gx, gy - G.radius - 0.03, BH + 0.05, gx, by, BH + 0.05)
    k.add('warm', COL.brass, new TorusGeometry(0.04, 0.011, 4, 8, Math.PI), gx + s * 0.04, by, BH + 0.05, 0, 0, Math.PI)
    k.pipe('warm', COL.brass, 0.011, gx + s * 0.08, by, BH + 0.05, gx + s * 0.08, by + 0.07, BH + 0.05)
    k.box('dark', COL.iron, 0.04, 0.2, 0.04, gx * 0.6, gy - 0.22, BH + 0.0) // strut
  }

  // --- Water gauge glass fittings (the water column is live) ---
  const wx = -0.5
  const wy0 = F + 1.09
  const wy1 = F + 1.57
  k.box('dark', COL.cream, 0.075, wy1 - wy0, 0.01, wx, (wy0 + wy1) / 2, BH + 0.045) // backing strip, for reading the level
  k.box('dark', COL.soot, 0.012, (wy1 - wy0) * 0.95, 0.012, wx, (wy0 + wy1) / 2, BH + 0.05, 0, 0, 0.12) // the stripe that bends in water
  for (const sx of [-0.045, 0.045]) k.cyl('warm', COL.brass, 0.008, wy1 - wy0, wx + sx, (wy0 + wy1) / 2, BH + 0.075, 'y', 4) // guard rods
  for (const y of [wy0, wy1]) {
    k.box('warm', COL.brass, 0.12, 0.045, 0.06, wx, y, BH + 0.06)
    k.cyl('warm', COL.brass, 0.018, 0.12, wx - 0.08, y, BH + 0.07, 'x', 6) // cock handle
  }

  // --- Water valve: bonnet and the feed pipe down to the floor ---
  const V = K.valve
  const vy = F + V.y
  k.cyl('warm', COL.brass, 0.032, 0.1, V.x, vy, BH + 0.05, 'z', 8)
  k.pipe('warm', COL.copper, 0.022, V.x, vy - 0.05, BH + 0.03, -0.86, vy - 0.05, BH + 0.03)
  k.ball('warm', COL.copper, 0.03, -0.86, vy - 0.05, BH + 0.03)
  k.pipe('warm', COL.copper, 0.022, -0.86, vy - 0.05, BH + 0.03, -0.86, FLOOR, BH + 0.03)

  // --- Smaller hand-wheels round the door ---
  k.wheel(0.78, F + 0.62, surf(0.78, F + 0.62) + 0.05, 0.085)
  for (const s of [-1, 1]) k.wheel(s * 0.58, F + 0.28, surf(0.58, F + 0.28) + 0.04, 0.065)

  // --- Throttle: pivot bracket and the brass notch quadrant ---
  const T = K.throttle
  const ty = F + T.y
  k.box('dark', COL.iron, 0.12, 0.16, 0.12, T.x, ty, BH + 0.06)
  const tArc = T.open - T.reverse
  k.add('warm', COL.brass, new TorusGeometry(T.length * 0.62, 0.012, 4, 14, tArc), T.x + 0.045, ty, BH + 0.12, 0, Math.PI / 2, T.reverse + Math.PI / 2)
  for (let i = 0; i <= 6; i++) {
    const a = T.reverse + (tArc * i) / 6
    k.box('warm', COL.brass, 0.012, 0.04, 0.012, T.x + 0.045, ty + Math.cos(a) * T.length * 0.62, BH + 0.12 + Math.sin(a) * T.length * 0.62, a)
  }

  // --- Brake: floor stand and a toothed quadrant (the reference's notched rack) ---
  const B = K.brake
  const py0 = F + 0.1
  k.box('dark', COL.iron, 0.2, 0.16, 0.34, B.x, FLOOR + 0.06, B.z)
  const bA0 = B.released - 0.12
  const bArc = B.applied - B.released + 0.24
  for (const r of [0.46, 0.56]) k.add('dark', COL.iron, new TorusGeometry(r, 0.014, 4, 14, bArc), B.x + 0.06, py0, B.z, 0, Math.PI / 2, bA0 + Math.PI / 2)
  for (let i = 0; i <= 11; i++) {
    const a = bA0 + (bArc * i) / 11
    k.box('dark', COL.steel, 0.03, 0.1, 0.022, B.x + 0.06, py0 + Math.cos(a) * 0.51, B.z + Math.sin(a) * 0.51, a)
  }
  k.box('dark', COL.iron, 0.04, 0.5, 0.05, B.x + 0.06, py0 + 0.22, B.z, 0, 0, 0) // quadrant post

  // --- Tall lever on the left of the backhead (blower), with a ratchet ---
  k.box('dark', COL.iron, 0.05, 0.95, 0.05, -1.04, F + 0.6, BH + 0.2, 0.05, 0, -0.04)
  k.cyl('warm', COL.brass, 0.03, 0.3, -1.06, F + 1.22, BH + 0.23, 'y', 8)
  k.box('dark', COL.black, 0.12, 0.28, 0.06, -1.04, F + 0.32, BH + 0.16)
  for (let i = 0; i < 5; i++) k.box('dark', COL.steel, 0.13, 0.018, 0.02, -1.04, F + 0.22 + i * 0.05, BH + 0.2)

  // --- Whistle pulley bracket under the roof (the chain is live) ---
  k.box('dark', COL.iron, 0.5, 0.05, 0.06, K.whistle.x, F + 2.04, K.whistle.z)
  k.add('dark', COL.iron, new TorusGeometry(0.03, 0.01, 4, 8), K.whistle.x, F + 2.0, K.whistle.z, 0, Math.PI / 2, 0)

  // --- Lining: the interior is dark charcoal like the reference (the outside stays red) ---
  for (const s of [-1, 1]) {
    const x = s * 1.335
    k.box('dark', COL.lining, 0.015, 0.86, cabD, x, F + 0.43, cabZ) // under the window
    k.box('dark', COL.lining, 0.015, 0.34, cabD, x, F + 1.9, cabZ) // above it
    k.box('dark', COL.lining, 0.015, 0.88, 0.35, x, F + 1.29, z0 + 0.175)
    k.box('dark', COL.lining, 0.015, 0.88, 0.45, x, F + 1.29, z1 - 0.225)
    // Window frame: top rail, posts, sill, and rounded corners.
    k.box('dark', COL.black, 0.06, 0.1, cabD - 0.4, s * 1.31, F + 1.77, cabZ)
    k.box('dark', COL.black, 0.06, 0.86, 0.12, s * 1.31, F + 1.3, z0 + 0.42)
    k.box('dark', COL.black, 0.06, 0.86, 0.12, s * 1.31, F + 1.3, z1 - 0.46)
    k.box('dark', COL.black, 0.2, 0.05, cabD - 0.3, s * 1.23, F + 0.9, cabZ) // elbow rest
    const zA = z0 + 0.48
    const zB = z1 - 0.52
    const yA = F + 0.925
    const yB = F + 1.72
    const ry = -s * (Math.PI / 2)
    // Corner quarter-turns (see fillet): the right wall's local +x is +z, the left wall's is -z.
    const q = s > 0 ? { fb: 0, ft: 3, bb: 1, bt: 2 } : { fb: 1, ft: 2, bb: 0, bt: 3 }
    for (const [z, y, kq] of [[zA, yA, q.fb], [zA, yB, q.ft], [zB, yA, q.bb], [zB, yB, q.bt]]) {
      k.add('dark', COL.black, fillet(0.12, 0.04), s * 1.3, y, z, 0, ry, (kq * Math.PI) / 2)
    }
    // Floor kick angle along the wall.
    k.box('dark', COL.iron, 0.04, 0.1, cabD, s * 1.31, FLOOR + 0.05, cabZ)
    // Front (spectacle) windows either side of the boiler: x 0.42..1.36, y F + 0.72..1.95. Sill, header, inner post, rounded corners.
    k.box('dark', COL.lining, 0.41, 0.72, 0.015, s * 1.155, F + 0.36, z0 + 0.07)
    k.box('dark', COL.black, 0.94, 0.05, 0.06, s * 0.89, F + 0.72, z0 + 0.09)
    k.box('dark', COL.black, 0.94, 0.05, 0.06, s * 0.89, F + 1.95, z0 + 0.09)
    k.box('dark', COL.black, 0.05, 0.35, 0.06, s * 0.42, F + 1.78, z0 + 0.09)
    const fq = s > 0 ? { bottom: 1, top: 2, inner: 3 } : { bottom: 0, top: 3, inner: 2 }
    k.add('dark', COL.black, fillet(0.1, 0.03), s * 1.34, F + 0.745, z0 + 0.07, 0, 0, (fq.bottom * Math.PI) / 2)
    k.add('dark', COL.black, fillet(0.1, 0.03), s * 1.34, F + 1.925, z0 + 0.07, 0, 0, (fq.top * Math.PI) / 2)
    k.add('dark', COL.black, fillet(0.1, 0.03), s * 0.445, F + 1.925, z0 + 0.07, 0, 0, (fq.inner * Math.PI) / 2)
  }
  k.box('dark', COL.lining, 2.68, 0.15, 0.015, 0, F + 2.03, z0 + 0.07) // front header
  k.box('dark', COL.lining, 0.79, 0.33, 0.015, 0, F + 1.785, z0 + 0.07) // panel over the boiler, between the windows
  k.box('dark', COL.iron, 0.1, 1.6, 0.14, 0, F + 1.45, z1 - 0.08) // central rear pillar
  // Roof: lining and three ribs.
  k.box('dark', COL.lining, 2.66, 0.015, cabD, 0, F + 2.05, cabZ)
  for (const z of [z0 + 0.45, cabZ, z1 - 0.3]) k.box('dark', COL.iron, 2.66, 0.06, 0.06, 0, F + 2.01, z)
  // Grab handle on the right wall under the open window.
  k.cyl('dark', COL.steel, 0.016, 0.52, 1.26, F + 0.62, 3.75, 'z', 6)
  for (const z of [3.52, 3.98]) k.box('dark', COL.iron, 0.08, 0.03, 0.03, 1.3, F + 0.62, z)

  // --- Coal bin on the left with a heaped pile (fixed seed: same every run) ---
  const binX = -1.06
  const binZ0 = 2.92
  const binZ1 = 4.06
  const binZ = (binZ0 + binZ1) / 2
  const binL = binZ1 - binZ0
  k.box('dark', COL.iron, 0.04, 0.38, binL, -0.81, FLOOR + 0.19, binZ) // front lip
  k.box('warm', COL.brass, 0.05, 0.02, binL, -0.81, FLOOR + 0.385, binZ) // worn brass edge
  for (const z of [binZ0, binZ1]) k.box('dark', COL.iron, 0.5, 0.38, 0.04, binX, FLOOR + 0.19, z)
  k.box('dark', COL.coal, 0.46, 0.26, binL - 0.06, binX, FLOOR + 0.13, binZ)
  const rand = mulberry32(31)
  for (let i = 0; i < 26; i++) {
    const x = binX + (rand() - 0.5) * 0.4
    const dz = (rand() - 0.5) * (binL - 0.12)
    const r = 0.06 + rand() * 0.06
    const mound = 0.12 * Math.max(0, 1 - (dz / (binL * 0.55)) ** 2) * (1 - Math.abs(x - binX) * 1.5)
    k.add('dark', rand() < 0.3 ? COL.soot : COL.coal, new IcosahedronGeometry(r, 0), x, FLOOR + 0.24 + mound + r * 0.25, binZ + dz, rand() * 3, rand() * 3, 0, true)
  }
  // A few stray lumps on the floor in front of the door, and an oil can by the brake.
  for (const [x, z, r] of [[-0.2, BH + 0.5, 0.05], [0.15, BH + 0.62, 0.04], [-0.45, BH + 0.75, 0.045]]) {
    k.add('dark', COL.coal, new IcosahedronGeometry(r, 0), x, FLOOR + r * 0.6, z, x * 9, z * 5, 0, true)
  }
  k.add('warm', COL.brass, new LatheGeometry([[0.001, 0], [0.075, 0], [0.075, 0.12], [0.045, 0.17], [0.014, 0.2], [0.012, 0.28], [0.001, 0.28]].map(([r, y]) => new Vector2(r, y)), 10), 1.12, FLOOR, 4.5)
  k.pipe('warm', COL.brass, 0.007, 1.12, FLOOR + 0.12, 4.5, 1.12, FLOOR + 0.24, 4.36)

  // --- Merge: three meshes ---
  const group = new Group()
  group.name = 'cabStatic'
  const dark = new Mesh(merge(k.parts.dark), new MeshStandardMaterial({ vertexColors: true, map: paintGrime(), roughness: 0.62, metalness: 0.35 }))
  const warm = new Mesh(merge(k.parts.warm), new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 1 }))
  for (const m of [dome, dark, warm]) {
    m.castShadow = false
    m.receiveShadow = true
    m.matrixAutoUpdate = false
    m.updateMatrix()
    group.add(m)
  }
  return group
}
