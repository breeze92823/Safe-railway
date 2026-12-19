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
  Quaternion,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TRAIN, TRACK } from '../config.js'
import { mulberry32 } from '../textures.js'

// Procedural models for the 4-4-0 engine, tender and coaches. Every car is
// built from primitives, then merged to one mesh per material, so a car costs
// a few draw calls. Wheels and rods are NOT part of the cars: they are shared
// InstancedMeshes (train.js) so they can spin and pump every frame cheaply.
//
// Car space: origin on the rail tops at the car's centre, -Z = front (the way
// the train runs), +X = right. Each car returns its axle list (z, radius) and
// the size of its collision box.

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
    glass: m(C.glass, { roughness: 0.15, metalness: 0.3, emissive: new Color('#ffb35c'), emissiveIntensity: 0 }),
    lamp: m(C.lamp, { emissive: new Color(C.lamp), emissiveIntensity: 1.2 }),
  }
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
  b.box('wood', 2.8, 0.12, cabD, 0, floor, cabZ) // floor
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
  b.box('red', 2.8, 0.4, 0.12, 0, floor + 1.85, fw)
  for (const x of [-1.3, 1.3]) b.box('red', 0.3, 0.6, 0.12, x, floor + 1.25, fw)
  for (const x of [-0.95, 0.95]) b.box('glass', 0.4, 0.55, 0.04, x, floor + 1.25, fw)
  // Side walls with a window each.
  for (const s of [-1, 1]) {
    const x = s * 1.4
    b.box('red', 0.12, 1.0, cabD, x, floor + 0.5, cabZ)
    b.box('red', 0.12, 0.35, cabD, x, floor + 1.9, cabZ)
    b.box('red', 0.12, 0.65, 0.35, x, floor + 1.35, cabZ - cabD / 2 + 0.18)
    b.box('red', 0.12, 0.65, 0.45, x, floor + 1.35, cabZ + cabD / 2 - 0.22)
    b.box('glass', 0.03, 0.62, cabD - 0.82, x, floor + 1.35, cabZ - 0.07)
    b.box('trim', 0.14, 0.06, cabD, x, floor + 1.02, cabZ)
    b.box('trim', 0.14, 0.06, cabD, x, floor + 1.7, cabZ)
    // Cab steps and grab rail.
    b.box('black', 0.4, 0.05, 0.4, s * 1.45, 0.75, K.step.z)
    b.box('black', 0.4, 0.05, 0.4, s * 1.45, 1.2, K.step.z)
    b.cyl('brass', 0.03, 1.2, s * 1.48, floor + 0.7, cabZ + cabD / 2 + 0.05, 'y', 6)
  }
  // Roof with overhang and a vent.
  b.box('roof', 3.1, 0.12, cabD + 0.5, 0, floor + 2.12, cabZ)
  b.box('roof', 2.6, 0.1, cabD + 0.3, 0, floor + 2.22, cabZ)
  b.box('black', 0.8, 0.12, 0.8, 0, floor + 2.32, cabZ)
  // Rear drawbar.
  b.box('black', 0.25, 0.25, 0.4, 0, 1.0, 4.7)
  // Pilot truck frame.
  for (const s of [-1, 1]) b.box('iron', 0.12, 0.25, 1.9, s * (G2 + 0.12), TR + 0.05, -3.5)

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
  // End walls with doors.
  for (const e of [-1, 1]) {
    const z = e * half
    b.box('coach', 2.9, wallTop - floor, 0.1, 0, (floor + wallTop) / 2, z)
    b.box('wood', 0.8, 1.9, 0.06, 0, floor + 0.95, z + e * 0.05)
    b.box('glass', 0.45, 0.5, 0.04, 0, floor + 1.45, z + e * 0.09)
    // Open platform with railings and steps.
    b.box('wood', 2.6, 0.1, 0.85, 0, floor, z + e * 0.45)
    for (const s of [-1, 1]) {
      b.box('iron', 0.05, 0.05, 0.8, s * 1.25, floor + 1.0, z + e * 0.45)
      b.box('iron', 0.05, 1.0, 0.05, s * 1.25, floor + 0.5, z + e * 0.85)
      b.box('black', 0.6, 0.05, 0.3, s * 1.3, 0.75, z + e * 0.6)
    }
    b.box('iron', 1.6, 0.05, 0.05, 0, floor + 1.0, z + e * 0.85)
    b.box('black', 0.25, 0.25, 0.4, 0, 1.0, z + e * 1.05)
  }
  // Clerestory roof.
  b.box('roof', 3.15, 0.14, len + 1.7, 0, wallTop + 0.08, 0)
  b.box('roof', 1.6, 0.38, len - 0.6, 0, wallTop + 0.34, 0)
  for (const s of [-1, 1]) b.box('glass', 0.03, 0.22, len - 1.2, s * 0.81, wallTop + 0.34, 0)
  b.box('roof', 1.95, 0.09, len, 0, wallTop + 0.56, 0)
  // Lamps' chimneys on the roof.
  for (const z of [-3.5, 0, 3.5]) b.cyl('black', 0.1, 0.35, 0, wallTop + 0.75, z, 'y', 8)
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

