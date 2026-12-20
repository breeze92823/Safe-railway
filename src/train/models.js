import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  IcosahedronGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TRAIN, TRACK } from '../config.js'
import { mulberry32, toTexture } from '../textures.js'
import { Deck } from './deck.js'

// Procedural models for the 4-4-0 engine, tender and coaches. Every car is
// built from primitives, then merged to one mesh per material, so a car costs
// a few draw calls. Wheels and rods are NOT part of the cars: they are shared
// InstancedMeshes (train.js) so they can spin and pump every frame cheaply.
//
// Car space: origin on the rail tops at the car's centre, -Z = front (the way
// the train runs), +X = right. Each car returns its axle list (z, radius) and
// the size of its collision box, plus its walkable deck (deck.js): floors,
// walls, roofs, ladders, boarding steps and doors in the same car space.

const C = TRAIN.colors
export function createMaterials() {
  const m = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...extra })
  return {
    iron: m(C.iron, { roughness: 0.45, metalness: 0.55 }),
    black: m(C.black, { roughness: 0.55, metalness: 0.4 }),
    red: m(C.red, { roughness: 0.5 }),
    brass: m(C.brass, { roughness: 0.28, metalness: 1 }),
    wood: m(C.wood, { roughness: 0.75 }),
    coach: m(C.coach, { roughness: 0.55 }),
    trim: m(C.trim, { roughness: 0.4, metalness: 0.6 }),
    roof: m(C.roof, { roughness: 0.85 }),
    coal: m(C.coal, { roughness: 0.9, flatShading: true }),
    // Windows and lamp glow at night (train.setNight drives emissiveIntensity).
    // Phase 17: real glass. It was an opaque dark box, so the outside looked black from the cab and every coach. Now clear and
    // faint (train.setNight raises the opacity and the amber glow at night), never writing depth so passengers and scenery show through.
    glass: m(C.glass, { roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.14, depthWrite: false, emissive: new Color('#ffb35c'), emissiveIntensity: 0 }),
    // Side mirrors: polished metal that picks up the scene's environment map (a free reflection, no render target).
    mirror: m('#dbe9f3', { roughness: 0.04, metalness: 1, envMapIntensity: 1.6 }),
    lamp: m(C.lamp, { emissive: new Color(C.lamp), emissiveIntensity: 1.2 }),
    // Phase 17: the cab's diamond-plate floor and the cream gauge faces (the reference cab: dark metal, brass fittings).
    plate: m('#8a8f96', { roughness: 0.55, metalness: 0.5, map: plateTexture() }),
    cream: m('#e9e2cf', { roughness: 0.5 }),
  }
}

// A small tiling diamond-plate pattern (64 px, drawn once).
function plateTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  g.fillStyle = '#3c4046'
  g.fillRect(0, 0, 64, 64)
  g.fillStyle = '#6d737b'
  for (const [x, y, a] of [[16, 16, 0.78], [48, 48, 0.78], [48, 16, -0.78], [16, 48, -0.78]]) {
    g.save()
    g.translate(x, y)
    g.rotate(a)
    g.fillRect(-11, -2.4, 22, 4.8)
    g.restore()
  }
  return toTexture(c, { repeat: 1, srgb: true, anisotropy: 4 })
}

// Collects transformed primitives per material, then merges them.
class Builder {
  constructor() {
    this.parts = {}
  }
  add(mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    if (rx || ry || rz) geo.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz)))
    geo.translate(x, y, z)
    const g = geo.index ? geo.toNonIndexed() : geo
    ;(this.parts[mat] ??= []).push(g)
    return this
  }
  box(mat, w, h, d, x, y, z, rx, ry, rz) {
    return this.add(mat, new BoxGeometry(w, h, d), x, y, z, rx, ry, rz)
  }
  // Cylinder along an axis ('x', 'y' or 'z').
  cyl(mat, r, len, x, y, z, axis = 'y', seg = 16, r2 = r) {
    const g = new CylinderGeometry(r, r2, len, seg)
    if (axis === 'x') g.rotateZ(Math.PI / 2)
    if (axis === 'z') g.rotateX(Math.PI / 2)
    return this.add(mat, g, x, y, z)
  }
  // Lathe from [radius, y] pairs, standing on y.
  lathe(mat, pts, x, y, z, seg = 16) {
    return this.add(mat, new LatheGeometry(pts.map(([r, h]) => new Vector2(r, h)), seg), x, y, z)
  }
  build(materials) {
    const group = new Group()
    for (const [name, list] of Object.entries(this.parts)) {
      const mesh = new Mesh(mergeGeometries(list), materials[name])
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.name = name
      group.add(mesh)
      for (const g of list) g.dispose()
    }
    return group
  }
}

const G2 = TRACK.gauge / 2
const DR = TRAIN.driverRadius
const TR = TRAIN.truckWheelRadius

// Truck (bogie) side frames for a pair of axles centred on z.
function truck(b, z, spacing = 1.5) {
  for (const s of [-1, 1]) {
    b.box('iron', 0.14, 0.32, spacing + 1.1, s * (G2 + 0.12), TR + 0.05, z)
    b.box('iron', 0.18, 0.14, 0.34, s * (G2 + 0.12), TR + 0.28, z)
  }
  b.box('iron', TRACK.gauge + 0.4, 0.2, 0.5, 0, TR + 0.45, z)
}

// Iron ladder on a wall whose outer face is at z = face (rungs stand off on the +e side),
// centred on x, from y0 to y1 (its rails run past the top as grab handles).
function ladderMesh(b, x, face, e, y0, y1) {
  const h = y1 - y0
  const zc = face + e * 0.07
  for (const s of [-1, 1]) {
    b.box('iron', 0.045, h, 0.045, x + s * 0.2, y0 + h / 2, zc)
    b.box('iron', 0.045, 0.045, 0.09, x + s * 0.2, y1 - 0.05, face + e * 0.03) // top bracket
  }
  const top = y1 - 0.5
  for (let y = y0 + 0.3; y <= top + 1e-3; y += 0.3) b.box('iron', 0.4, 0.035, 0.035, x, y, zc)
}

// Phase 17: the driver's cab dressed like the reference (dark charcoal metal, a rounded backhead with a brass pipe arc over its top, twin
// gauges on a bracket, brass hand-wheels and levers, window frames, a coal bin, diamond-plate floor). Everything is static and merged into the
// engine's existing meshes (iron / black / brass / coal) plus the cab-only plate and cream materials: about 70 boxes and a few small
// curves, no new draw calls beyond the two materials. The moving parts (needle, throttle, door, valves) stay in cab.js.
function wheel(b, x, y, z, r = 0.075) {
  b.add('brass', new TorusGeometry(r, 0.012, 5, 12), x, y, z)
  b.box('brass', r * 2, 0.014, 0.014, x, y, z)
  b.box('brass', 0.014, r * 2, 0.014, x, y, z)
  b.cyl('brass', 0.02, 0.05, x, y, z - 0.02, 'z', 6)
}
function cabDetail(b, { floor, cabZ, cabD, bh, boilerY }) {
  const zf = bh + 0.02
  // Rounded backhead: a dark disc with a raised panel and seams, and a copper pipe arcing over the top (the reference's centrepiece).
  b.add('iron', new CylinderGeometry(0.97, 0.97, 0.1, 28).rotateX(Math.PI / 2), 0, boilerY + 0.08, bh - 0.02)
  b.add('iron', new CylinderGeometry(0.86, 0.9, 0.06, 28).rotateX(Math.PI / 2), 0, boilerY + 0.08, bh + 0.03)
  b.box('iron', 0.03, 1.6, 0.03, 0, boilerY + 0.08, zf + 0.03) // the vertical seam
  b.add('brass', new TorusGeometry(0.93, 0.024, 6, 24, Math.PI), 0, boilerY + 0.08, zf + 0.04)
  // Twin gauges on a bracket above the door: the live one (cab.js) sits at TRAIN.cab.gauge; this is its twin.
  const gy = floor + 1.52
  b.box('iron', 0.74, 0.07, 0.08, 0.27, gy - 0.26, zf + 0.04) // bracket
  b.cyl('brass', 0.2, 0.05, 0.06, gy, zf + 0.04, 'z', 20) // twin rim (x = live x - 0.42)
  b.cyl('cream', 0.165, 0.02, 0.06, gy, zf + 0.075, 'z', 20)
  b.box('black', 0.012, 0.13, 0.01, 0.06, gy + 0.03, zf + 0.09, 0, 0, 0.9) // its needle
  for (const x of [0.06, 0.48]) b.add('brass', new TorusGeometry(0.06, 0.014, 5, 10, Math.PI), x, gy - 0.3, zf + 0.04, 0, 0, Math.PI) // U-pipes
  // Hand-wheels (steam valves) and levers either side of the door.
  wheel(b, -0.7, floor + 1.15, zf + 0.06)
  wheel(b, 0.72, floor + 0.62, zf + 0.06)
  wheel(b, -0.55, floor + 0.35, zf + 0.06, 0.06)
  for (const s of [-1, 1]) {
    b.box('brass', 0.055, 0.95, 0.045, s * 0.98, floor + 1.05, zf + 0.12, 0, 0, s * 0.06) // tall brass lever
    b.box('iron', 0.1, 0.1, 0.1, s * 0.98, floor + 0.55, zf + 0.1)
    b.box('black', 0.13, 0.28, 0.06, s * 0.98, floor + 0.34, zf + 0.1) // ratchet quadrant
  }
  // Windows framed in dark metal: the side frames and a central pillar behind the engineer, like the reference.
  for (const s of [-1, 1]) {
    const x = s * 1.33
    b.box('black', 0.06, 0.1, cabD - 0.4, x, floor + 1.77, cabZ) // top rail
    b.box('black', 0.06, 0.78, 0.12, x, floor + 1.3, cabZ - cabD / 2 + 0.42) // front frame post
    b.box('black', 0.06, 0.78, 0.12, x, floor + 1.3, cabZ + cabD / 2 - 0.46) // rear frame post
    b.box('iron', 0.04, 0.86, cabD - 0.2, x, floor + 0.43, cabZ) // wall lining under the window
    b.box('black', 0.2, 0.05, cabD - 0.3, s * 1.23, floor + 0.9, cabZ) // an elbow rest along the sill
  }
  b.box('iron', 0.1, 1.6, 0.14, 0, floor + 1.45, cabZ + cabD / 2 - 0.08) // central rear pillar
  // The coal bin on the left with a pile of lumps (fixed positions: no randomness at run time).
  const bx = -1.08
  const bz = cabZ + 0.55
  b.box('iron', 0.46, 0.34, 1.1, bx, floor + 0.23, bz)
  const lumps = [[0, 0, 0.14], [0.1, 0.05, 0.12], [-0.08, 0.3, 0.13], [0.05, 0.36, 0.11], [-0.04, -0.3, 0.12], [0.08, -0.38, 0.13], [-0.06, 0.62 - 0.2, 0.1], [0.1, -0.12, 0.1]]
  for (const [dx, dz, r] of lumps) b.add('coal', new IcosahedronGeometry(r, 0), bx + dx, floor + 0.44 + r * 0.2, bz + dz)
  // Roof chain: the whistle cord's brass D-handle hangs from a bracket (the cord itself is the moving part).
  b.box('iron', 0.5, 0.05, 0.06, 0.32, floor + 2.05, 2.95)
}

// --- Engine (4-4-0) ---------------------------------------------------------------------
export function buildEngine(materials) {
  const b = new Builder()
  const boilerY = 2.25
  const boilerR = 0.82
  // Frame and running boards.
  b.box('black', 1.3, 0.35, 9.6, 0, 1.05, -0.4)
  for (const s of [-1, 1]) {
    b.box('iron', 0.42, 0.06, 7.0, s * 1.33, 1.58, -1.2)
    b.box('iron', 0.04, 0.12, 7.0, s * 1.54, 1.66, -1.2) // board edge
  }
  // Boiler, smokebox and bands.
  b.cyl('iron', boilerR, 6.7, 0, boilerY, -1.05, 'z', 24) // ends just behind the backhead
  b.cyl('black', 0.88, 1.15, 0, boilerY, -4.95, 'z', 24)
  b.cyl('iron', 0.72, 0.08, 0, boilerY, -5.55, 'z', 24) // smokebox door
  b.cyl('brass', 0.1, 0.12, 0, boilerY, -5.62, 'z', 10) // door handle hub
  for (const z of [-3.9, -2.0, -0.2, 1.6]) b.cyl('brass', boilerR + 0.025, 0.1, 0, boilerY, z, 'z', 24)
  // Diamond (balloon) stack.
  b.lathe('black', [[0.001, 0], [0.32, 0], [0.32, 0.5], [0.36, 0.85], [0.8, 1.7], [0.84, 1.95], [0.66, 2.05], [0.001, 2.05]], 0, boilerY + 0.65, -4.95, 18)
  b.cyl('brass', 0.37, 0.08, 0, boilerY + 1.48, -4.95, 'y', 18)
  // Domes and bell.
  b.lathe('brass', [[0.001, 0], [0.52, 0], [0.5, 0.42], [0.42, 0.66], [0.22, 0.8], [0.001, 0.83]], 0, boilerY + 0.62, -1.3, 18)
  b.lathe('brass', [[0.001, 0], [0.42, 0], [0.4, 0.3], [0.3, 0.5], [0.001, 0.58]], 0, boilerY + 0.66, -3.1, 16)
  b.box('black', 0.08, 0.5, 0.5, 0, boilerY + 1.0, -2.2)
  b.lathe('brass', [[0.001, 0.5], [0.12, 0.48], [0.2, 0.3], [0.3, 0.02], [0.33, 0], [0.001, 0]].map(([r, y]) => [r, y]), 0, boilerY + 0.85, -2.2, 14)
  // Whistle on the cab front.
  b.cyl('brass', 0.07, 0.45, 0.3, boilerY + 1.05, 1.7, 'y', 8)
  // Headlamp: wooden box, brass rim, glowing lens.
  b.box('red', 0.78, 0.7, 0.85, 0, boilerY + 1.2, -5.0)
  b.box('black', 0.9, 0.08, 0.95, 0, boilerY + 1.58, -5.0)
  b.cyl('brass', 0.3, 0.1, 0, boilerY + 1.2, -5.45, 'z', 16)
  b.cyl('lamp', 0.25, 0.05, 0, boilerY + 1.2, -5.5, 'z', 16)
  // Pilot beam and cowcatcher (V of slats).
  b.box('red', 2.6, 0.38, 0.3, 0, 1.0, -5.55)
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.27
    const reach = 1.05 - Math.abs(i) * 0.1
    b.box('red', 0.08, 0.08, reach * 1.25, x, 0.55, -5.7 - reach * 0.5, 0.62, 0, 0)
  }
  b.box('black', 0.2, 0.2, 0.4, 0, 1.0, -5.8) // coupler
  // Steam cylinders and valve chests.
  for (const s of [-1, 1]) {
    b.cyl('iron', 0.42, 1.4, s * 1.22, 1.05, -3.5, 'z', 16)
    b.cyl('brass', 0.44, 0.06, s * 1.22, 1.05, -4.2, 'z', 16)
    b.cyl('brass', 0.44, 0.06, s * 1.22, 1.05, -2.8, 'z', 16)
    b.box('iron', 0.5, 0.45, 1.2, s * 1.22, 1.65, -3.5)
    // Crosshead guides.
    b.box('iron', 0.08, 0.06, 2.0, s * 1.22, 1.22, -1.8)
    b.box('iron', 0.08, 0.06, 2.0, s * 1.22, 0.88, -1.8)
    // Splashers over the drivers.
    for (const z of [0.2, 2.1]) b.cyl('red', DR + 0.08, 0.2, s * 1.0, DR, z, 'x', 20)
    // Sand pipe and handrail.
    b.cyl('brass', 0.03, 6.0, s * 0.92, boilerY + 0.45, -1.3, 'z', 6)
  }
  // Firebox (between the drivers) and cab. The boiler's back end (backhead)
  // closes the cab front; the controls on it are separate moving parts (buildCab).
  const K = TRAIN.cab
  const cabZ = K.z
  const cabD = K.depth
  const floor = K.floor
  b.box('black', 1.5, 1.1, 1.2, 0, 1.4, 1.8)
  b.box('plate', 2.8, 0.12, cabD, 0, floor, cabZ) // floor (diamond plate, Phase 17)
  // Backhead: boiler end plate filling the front of the cab, door frame and fire-hole ring.
  const bh = K.backhead
  b.box('iron', 1.9, 1.95, 0.12, 0, floor + 0.98, bh - 0.06)
  b.cyl('black', boilerR + 0.05, 0.14, 0, boilerY, bh - 0.08, 'z', 24)
  b.box('iron', 0.72, 0.08, 0.06, 0, floor + 0.84, bh + 0.02) // door frame, top
  b.box('iron', 0.72, 0.08, 0.06, 0, floor + 0.3, bh + 0.02) // bottom
  b.box('iron', 0.06, 0.6, 0.06, -0.33, floor + 0.57, bh + 0.02)
  b.box('iron', 0.06, 0.6, 0.06, 0.33, floor + 0.57, bh + 0.02)
  // Gauge mount, water glass, valve stems and pipes (brass).
  b.cyl('brass', 0.2, 0.06, K.gauge.x, floor + K.gauge.y, bh + 0.03, 'z', 24)
  b.cyl('black', 0.175, 0.02, K.gauge.x, floor + K.gauge.y, bh + 0.065, 'z', 24) // dial face backing
  b.box('brass', 0.08, 0.5, 0.05, -0.5, floor + 1.32, bh + 0.03) // water glass frame
  b.cyl('brass', 0.025, 0.9, -0.85, floor + 0.9, bh + 0.05, 'y', 6) // injector pipe
  b.cyl('brass', 0.025, 0.7, 0.85, floor + 1.45, bh + 0.05, 'x', 6) // throttle rod
  b.box('iron', 0.1, 0.16, 0.12, K.throttle.x, floor + K.throttle.y, bh + 0.06) // throttle pivot
  b.box('iron', 0.18, 0.14, 0.3, K.brake.x, floor + 0.08, K.brake.z) // brake stand
  b.box('iron', 0.1, 0.1, 0.1, K.whistle.x, floor + 2.02, K.whistle.z) // whistle cord pulley
  // Front wall around the boiler with two windows (lower panel, posts, header).
  const fw = cabZ - cabD / 2
  for (const s of [-1, 1]) b.box('red', 0.45, 0.9, 0.12, s * 1.17, floor + 0.45, fw)
  // Phase 17: the front opens up so the track ahead can be seen past the boiler: the posts are gone, the header sits above eye height
  // and each front window is wide and tall (it was 0.4 x 0.55 behind a post and a header that sat right at eye level).
  b.box('red', 2.8, 0.3, 0.12, 0, floor + 2.0, fw)
  for (const sx of [-1, 1]) b.box('glass', 0.62, 0.95, 0.04, sx * 1.07, floor + 1.375, fw)
  // Side walls with a window each.
  for (const s of [-1, 1]) {
    const x = s * 1.4
    b.box('red', 0.12, 0.85, cabD, x, floor + 0.425, cabZ) // lower panel (lowered in Phase 17: a bigger window to look out of)
    b.box('red', 0.12, 0.35, cabD, x, floor + 1.9, cabZ)
    b.box('red', 0.12, 0.88, 0.35, x, floor + 1.29, cabZ - cabD / 2 + 0.18)
    b.box('red', 0.12, 0.88, 0.45, x, floor + 1.29, cabZ + cabD / 2 - 0.22)
    if (s < 0) b.box('glass', 0.03, 0.86, cabD - 0.82, x, floor + 1.29, cabZ - 0.07) // the driver's (right-hand) window is left OPEN
    // Side mirror on an arm at the front edge of the window: frame, arm and a polished face turned a little toward the driver.
    b.box('black', 0.34, 0.03, 0.03, s * 1.57, floor + 1.55, cabZ - cabD / 2 + 0.22)
    b.box('black', 0.05, 0.3, 0.2, s * 1.76, floor + 1.55, cabZ - cabD / 2 + 0.22, 0, -s * 0.5, 0)
    b.box('mirror', 0.02, 0.25, 0.15, s * 1.735, floor + 1.55, cabZ - cabD / 2 + 0.235, 0, -s * 0.5, 0)
    b.box('trim', 0.14, 0.06, cabD, x, floor + 0.87, cabZ)
    b.box('trim', 0.14, 0.06, cabD, x, floor + 1.73, cabZ)
    // Cab steps and grab rail.
    b.box('black', 0.4, 0.05, 0.4, s * 1.45, 0.75, K.step.z)
    b.box('black', 0.4, 0.05, 0.4, s * 1.45, 1.2, K.step.z)
    b.cyl('brass', 0.03, 1.2, s * 1.48, floor + 0.7, cabZ + cabD / 2 + 0.05, 'y', 6)
  }
  cabDetail(b, { floor, cabZ, cabD, bh, boilerY })
  // Roof with overhang and a vent.
  b.box('roof', 3.1, 0.12, cabD + 0.5, 0, floor + 2.12, cabZ)
  b.box('roof', 2.6, 0.1, cabD + 0.3, 0, floor + 2.22, cabZ)
  b.box('black', 0.8, 0.12, 0.8, 0, floor + 2.32, cabZ)
  // Rear drawbar and the fall plate bridging the gap to the tender.
  b.box('black', 0.25, 0.25, 0.4, 0, 1.0, 4.7)
  b.box('iron', 1.2, 0.04, 0.65, 0, floor + 0.04, 5.125)
  // Pilot truck frame.
  for (const s of [-1, 1]) b.box('iron', 0.12, 0.25, 1.9, s * (G2 + 0.12), TR + 0.05, -3.5)

  // Deck: cab floor (+ fall plate), backhead, side walls, cab roof, running boards beside the boiler.
  const F = floor // feet height on the cab floor (TRAIN.cab.floor)
  const z0 = cabZ - cabD / 2
  const z1 = cabZ + cabD / 2
  const deck = new Deck()
    .floor(-1.4, 1.4, z0, z1, F, 'wood')
    .floor(-0.6, 0.6, z1 - 0.05, 5.45, F, 'metal')
    .wall(-1.46, 1.46, F - 0.2, F + 2.06, bh - 0.3, bh)
    .both((s, d) => d.wall(s * 1.34, s * 1.46, F - 0.2, F + 2.06, z0, z1))
    .floor(-1.55, 1.55, cabZ - (cabD + 0.5) / 2, cabZ + (cabD + 0.5) / 2, F + 2.18, 'metal', true)
    .floor(-1.3, 1.3, cabZ - (cabD + 0.3) / 2, cabZ + (cabD + 0.3) / 2, F + 2.27, 'metal', true, 0.1)
    .floor(-0.4, 0.4, cabZ - 0.4, cabZ + 0.4, F + 2.38, 'metal', true)
    .both((s, d) => d.floor(s * 1.12, s * 1.56, -4.7, z0, 1.61, 'metal'))
    .wall(-0.88, 0.88, 1.2, 3.15, -5.7, z0)
    .both((s, d) => d.step(s * 1.45, 0.75, K.step.z, s, { x: s * 0.62, y: F, z: z1 - 0.5 }, { x: s * 2.45, z: K.step.z }, true))

  return {
    group: b.build(materials),
    length: 10.85, // buffer to drawbar
    front: -5.95,
    back: 4.9,
    pivots: 2.6, // half distance between the points that follow the rails
    axles: [
      { z: -4.1, r: TR },
      { z: -2.9, r: TR },
      { z: 0.2, r: DR, driver: true },
      { z: 2.1, r: DR, driver: true },
    ],
    box: { hw: 1.45, h: 4.6, hl: 5.35, z: -0.5 },
    deck,
    sway: 0.35, // share of the coach sway this car feels (stiff and heavy)
    stack: new Vector3(0, boilerY + 2.7, -4.95),
    safetyValve: new Vector3(0, boilerY + 1.5, -1.3),
    whistle: new Vector3(0.3, boilerY + 1.35, 1.7),
    cylinders: [new Vector3(-1.22, 0.9, -4.3), new Vector3(1.22, 0.9, -4.3)],
    cylinderY: 1.05,
    driverZ: [0.2, 2.1],
    crossheadZ: -1.8,
  }
}

// --- Tender --------------------------------------------------------------------------
export function buildTender(materials) {
  const b = new Builder()
  const len = 6.6
  b.box('black', 1.4, 0.3, len, 0, 1.05, 0)
  b.box('wood', 2.7, 0.12, len + 0.1, 0, 1.25, 0) // deck
  // Tank: U-shaped walls around the coal space, flared top rim.
  b.box('red', 2.7, 1.55, 3.4, 0, 2.05, 1.55)
  for (const s of [-1, 1]) {
    b.box('red', 0.14, 1.55, 3.2, s * 1.28, 2.05, -1.65)
    b.box('trim', 0.16, 0.08, len - 0.1, s * 1.36, 1.6, 0)
    b.box('black', 0.12, 0.08, len - 0.1, s * 1.36, 2.85, 0)
  }
  b.box('red', 2.7, 0.9, 0.14, 0, 1.75, -3.2)
  b.box('black', 2.9, 0.1, 3.6, 0, 2.86, 1.55)
  b.cyl('black', 0.35, 0.18, 0.6, 2.95, 2.3, 'y', 14) // water hatch
  b.cyl('brass', 0.37, 0.04, 0.6, 3.05, 2.3, 'y', 14)
  // Coal heap: jittered low spheres.
  const rand = mulberry32(31)
  for (let i = 0; i < 9; i++) {
    const g = new SphereGeometry(0.55 + rand() * 0.35, 6, 4)
    g.scale(1.2, 0.6, 1.2)
    b.add('coal', g, (rand() - 0.5) * 1.7, 2.65 + rand() * 0.25, -1.9 + rand() * 2.2)
  }
  b.box('coal', 2.4, 0.9, 3.0, 0, 2.2, -1.65)
  truck(b, -2.0)
  truck(b, 2.0)
  b.box('black', 0.25, 0.25, 0.4, 0, 1.0, -3.45)
  b.box('black', 0.25, 0.25, 0.4, 0, 1.0, 3.45)
  // Aprons over the couplings and a ladder up the back of the tank.
  for (const e of [-1, 1]) b.box('iron', 1.2, 0.04, 0.7, 0, 1.29, e * 3.7)
  ladderMesh(b, 0, 3.33, 1, 1.31, 3.35)

  // Deck: floor plates, the tank (its lid is a roof), coal heap (lower at the front), front wall, hatch.
  const D = 1.31
  const deck = new Deck()
    .floor(-1.35, 1.35, -3.35, 3.35, D, 'wood')
    .floor(-0.6, 0.6, -4.05, -3.3, D, 'metal')
    .floor(-0.6, 0.6, 3.3, 4.05, D, 'metal')
    .box(-1.45, 1.45, 1.2, 2.91, -0.25, 3.35, { walk: true, mat: 'metal', roof: true })
    .both((s, d) => d.box(s * 1.21, s * 1.35, 1.2, 2.83, -3.27, -0.2, { walk: true, mat: 'metal', roof: true }))
    .box(-1.35, 1.35, 1.2, 2.2, -3.27, -3.13, { walk: true, mat: 'metal' })
    .box(-1.21, 1.21, 1.2, 2.45, -3.13, -2.5, { walk: true, mat: 'coal', roof: true })
    .box(-1.21, 1.21, 1.2, 2.85, -2.5, -0.25, { walk: true, mat: 'coal', roof: true })
    .box(0.25, 0.95, 2.9, 3.1, 1.95, 2.65, { walk: true, mat: 'metal', roof: true })
    .ladder(0, 3.35, 1, D, 2.91, 0, 3.0)
  return {
    group: b.build(materials),
    length: 7.1,
    front: -3.55,
    back: 3.55,
    pivots: 2.0,
    axles: [
      { z: -2.75, r: TR },
      { z: -1.25, r: TR },
      { z: 1.25, r: TR },
      { z: 2.75, r: TR },
    ],
    box: { hw: 1.4, h: 3.0, hl: 3.5, z: 0 },
    deck,
    sway: 0.6,
  }
}

// --- Coach ----------------------------------------------------------------------------
export function buildCoach(materials, seed = 0) {
  const b = new Builder()
  const len = 12.6 // body
  const half = len / 2
  const floor = 1.35
  const wallTop = 3.55
  const winLo = 2.3
  const winHi = 3.1
  const W = 1.45
  // Underframe, floor, truss rods.
  b.box('black', 2.2, 0.3, len + 1.6, 0, 1.12, 0)
  b.box('wood', 2.95, 0.12, len + 1.6, 0, floor, 0)
  for (const s of [-1, 1]) b.box('iron', 0.05, 0.05, len - 3, s * 0.8, 0.75, 0)
  // Side walls: lower panel, header, pillars between windows, glass, trim lines.
  const windows = 8
  const span = (len - 1.2) / windows
  for (const s of [-1, 1]) {
    const x = s * W
    b.box('coach', 0.1, winLo - floor, len, x, (floor + winLo) / 2, 0)
    b.box('coach', 0.1, wallTop - winHi, len, x, (winHi + wallTop) / 2, 0)
    for (let i = 0; i <= windows; i++) {
      const z = -half + 0.6 + i * span
      b.box('coach', 0.1, winHi - winLo, i === 0 || i === windows ? 0.7 : 0.32, x, (winLo + winHi) / 2, z)
    }
    b.box('glass', 0.04, winHi - winLo, len - 1.2, x - s * 0.03, (winLo + winHi) / 2, 0)
    b.box('trim', 0.12, 0.06, len, x, winLo - 0.02, 0)
    b.box('trim', 0.12, 0.06, len, x, winHi + 0.02, 0)
    b.box('trim', 0.12, 0.1, len, x, floor + 0.12, 0)
    // Lettering band (a trim strip under the windows' header).
    b.box('trim', 0.11, 0.18, len * 0.5, x, wallTop - 0.2, 0)
  }
  // End walls with a door opening (the doors themselves are instanced and swing: doors.js),
  // open platforms with corner posts and end rails, steps each side, a bridge plate over
  // the coupling and a ladder up to the roof beside the door.
  const DW = 0.9 // door opening
  const DH = 1.9
  for (const e of [-1, 1]) {
    const z = e * half
    for (const s of [-1, 1]) b.box('coach', (2.9 - DW) / 2, wallTop - floor, 0.1, s * (DW / 2 + (2.9 - DW) / 4), (floor + wallTop) / 2, z)
    b.box('coach', DW, wallTop - floor - DH, 0.1, 0, floor + DH + (wallTop - floor - DH) / 2, z)
    for (const s of [-1, 1]) b.box('trim', 0.06, DH, 0.12, s * (DW / 2 + 0.03), floor + DH / 2, z)
    b.box('wood', 2.6, 0.1, 0.85, 0, floor, z + e * 0.45)
    for (const s of [-1, 1]) {
      b.box('iron', 0.05, 1.0, 0.05, s * 1.25, floor + 0.5, z + e * 0.85)
      b.box('iron', 0.7, 0.05, 0.05, s * 0.9, floor + 1.0, z + e * 0.85)
      b.box('black', 0.6, 0.05, 0.3, s * 1.3, 0.75, z + e * 0.6)
    }
    b.box('black', 0.25, 0.25, 0.4, 0, 1.0, z + e * 1.05)
    b.box('iron', 1.1, 0.04, 0.75, 0, floor + 0.04, z + e * 1.175)
    ladderMesh(b, 1.0, z + e * 0.07, e, floor + 0.06, wallTop + 0.7)
  }
  // Benches either side of the aisle, all facing forward: cushion, front panel, backrest.
  const rows = 10
  for (let i = 0; i < rows; i++) {
    const zr = -5.45 + i * 1.21
    for (const s of [-1, 1]) {
      const x = s * 0.93
      b.box('red', 0.9, 0.12, 0.46, x, floor + 0.39, zr - 0.02)
      b.box('wood', 0.9, 0.36, 0.05, x, floor + 0.17, zr - 0.22)
      b.box('red', 0.9, 0.55, 0.08, x, floor + 0.75, zr + 0.24)
      b.box('wood', 0.06, 0.62, 0.5, s * 0.5, floor + 0.55, zr)
    }
  }
  // Clerestory roof, kept short of the platforms so the ladders reach it.
  b.box('roof', 3.15, 0.14, len + 0.2, 0, wallTop + 0.08, 0)
  b.box('roof', 1.6, 0.38, len - 0.6, 0, wallTop + 0.34, 0)
  for (const s of [-1, 1]) b.box('glass', 0.03, 0.22, len - 1.2, s * 0.81, wallTop + 0.34, 0)
  b.box('roof', 1.95, 0.09, len, 0, wallTop + 0.56, 0)
  // Lamps' chimneys on the roof.
  const chimneys = [-3.5, 0, 3.5]
  for (const z of chimneys) b.cyl('black', 0.1, 0.35, 0, wallTop + 0.75, z, 'y', 8)

  // Deck (car space). Floor tops: floor + 0.06; roof tops from the boxes above.
  const FL = floor + 0.06
  const roofY = wallTop + 0.15
  const capY = wallTop + 0.605
  const deck = new Deck().floor(-1.475, 1.475, -half - 0.8, half + 0.8, FL, 'wood')
  for (const e of [-1, 1]) {
    const z = e * half
    deck
      .floor(-0.55, 0.55, z + e * 0.75, z + e * 1.55, FL, 'metal')
      .both((s, d) => d.wall(s * (DW / 2), s * 1.5, FL - 0.2, wallTop + 0.07, z - 0.05, z + 0.05))
      .wall(-DW / 2, DW / 2, floor + DH, wallTop + 0.07, z - 0.05, z + 0.05)
      .both((s, d) => d.wall(s * 0.55, s * 1.3, FL - 0.2, FL + 1.05, z + e * 0.8, z + e * 0.9)) // end rails and corner posts
      .both((s, d) => d.step(s * 1.3, 0.75, z + e * 0.6, s, { x: s * 0.75, y: FL, z: z + e * 0.5 }, { x: s * 2.45, z: z + e * 0.6 }))
      .ladder(1.0, z + e * 0.07, e, FL, roofY, 1.22, z - e * 0.3)
      .door(z, e)
  }
  deck.both((s, d) => d.wall(s * 1.4, s * 1.5, FL - 0.2, wallTop + 0.07, -half, half))
  for (let i = 0; i < rows; i++) {
    const zr = -5.45 + i * 1.21
    deck.both((s, d) => {
      d.wall(s * 0.48, s * 1.4, FL - 0.1, floor + 0.45, zr - 0.25, zr + 0.2) // no headroom to stand on them
      d.wall(s * 0.48, s * 1.4, FL - 0.1, floor + 1.03, zr + 0.2, zr + 0.28)
    })
  }
  deck
    .floor(-1.575, 1.575, -half - 0.1, half + 0.1, roofY, 'metal', true, 0.14)
    .box(-0.8, 0.8, roofY - 0.1, capY - 0.09, -half + 0.3, half - 0.3, { walk: true, mat: 'metal', roof: true })
    .floor(-0.975, 0.975, -half, half, capY, 'metal', true, 0.09)
  for (const z of chimneys) deck.wall(-0.11, 0.11, capY - 0.05, capY + 0.33, z - 0.11, z + 0.11)
  truck(b, -4.8)
  truck(b, 4.8)
  return {
    group: b.build(materials),
    length: len + 2.1,
    front: -half - 1.05,
    back: half + 1.05,
    pivots: 4.8,
    axles: [
      { z: -5.55, r: TR },
      { z: -4.05, r: TR },
      { z: 4.05, r: TR },
      { z: 5.55, r: TR },
    ],
    box: { hw: 1.5, h: 4.0, hl: half + 1.0, z: 0 },
    deck,
    sway: 1,
    seed,
  }
}

// --- Wheels and rods (instanced in train.js) -----------------------------------------------
// Wheel geometry: axis along X, centred on the axle. Spokes for the drivers.
export function wheelGeometry(radius, spokes) {
  const parts = []
  const rim = new CylinderGeometry(radius, radius, 0.16, 16, 1, true)
  rim.rotateZ(Math.PI / 2)
  parts.push(rim)
  const flange = new CylinderGeometry(radius + 0.05, radius + 0.05, 0.04, 16)
  flange.rotateZ(Math.PI / 2)
  flange.translate(0.07, 0, 0)
  parts.push(flange)
  const hub = new CylinderGeometry(radius * 0.2, radius * 0.2, 0.24, 8)
  hub.rotateZ(Math.PI / 2)
  parts.push(hub)
  if (spokes) {
    for (let i = 0; i < spokes; i++) {
      const s = new BoxGeometry(0.06, radius * 1.8, 0.08)
      s.rotateX((i / spokes) * Math.PI)
      s.translate(-0.03, 0, 0)
      parts.push(s)
    }
    // Counterweight: a block between two spokes.
    const cw = new BoxGeometry(0.1, radius * 0.4, radius * 0.55)
    cw.translate(-0.03, -radius * 0.55, 0)
    parts.push(cw)
  } else {
    const disc = new CylinderGeometry(radius * 0.85, radius * 0.85, 0.06, 12)
    disc.rotateZ(Math.PI / 2)
    parts.push(disc)
  }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))
}

