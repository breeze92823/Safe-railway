import {
  BoxGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DodecahedronGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, RepeatWrapping,
  SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2,
} from 'three'
import { mulberry32, paintPlanks } from '../textures.js'

// Detailed procedural props for Junction Town: a 4-4-0 steam locomotive with tender and coach, the
// platform canopy, saloon, general store, telegraph office, depot with clock tower, water tower,
// windmill, covered wagon, gas lamps, entrance arch, cacti, rocks and mesas. Every builder returns a
// plain Group of many small meshes; hubWorld bakes them (one mesh per material), so the detail costs
// only a few draw calls.

const PI = Math.PI
const HALF = PI / 2

// --- materials (shared) ------------------------------------------------------
const std = (color, o = {}) => new MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, ...o })
const plankCanvas = paintPlanks(256, 6).color
const plankTex = (repeat = 1, rot = false) => {
  const t = new CanvasTexture(plankCanvas)
  t.colorSpace = SRGBColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(repeat, repeat)
  if (rot) {
    t.center.set(0.5, 0.5)
    t.rotation = HALF
  }
  return t
}
export const MAT = {
  iron: std('#26262a', { metalness: 0.55, roughness: 0.45 }),
  ironDS: std('#26262a', { metalness: 0.55, roughness: 0.45, side: DoubleSide }),
  steel: std('#6d6f75', { metalness: 0.8, roughness: 0.3 }),
  brass: std('#d1a03c', { metalness: 0.85, roughness: 0.28 }),
  red: std('#a3271f', { roughness: 0.5 }),
  wood: std('#8a5a36'),
  darkWood: std('#5a3a22'),
  log: std('#6b4a2f', { roughness: 0.95 }),
  siding: std('#c08a58', { map: plankTex(3, true) }),
  sidingGrey: std('#b0a493', { map: plankTex(3, true) }),
  sidingRed: std('#b4563c', { map: plankTex(3, true) }),
  deck: std('#e8c193', { map: plankTex(2) }),
  roofTin: std('#8a8e95', { metalness: 0.6, roughness: 0.45 }),
  roofTinDS: std('#8a8e95', { metalness: 0.6, roughness: 0.45, side: DoubleSide }),
  roofRust: std('#8a4a2c', { roughness: 0.8 }),
  shingle: std('#5b3b2b', { roughness: 0.9, flatShading: true }),
  cream: std('#ecdcb0'),
  white: std('#efe8da'),
  glassWarm: std('#ffcf6e', { emissive: '#ffae3c', emissiveIntensity: 0.9, roughness: 0.2 }),
  glassDark: std('#1c2630', { roughness: 0.15, metalness: 0.4 }),
  lampGlow: std('#fff0b0', { emissive: '#ffd27a', emissiveIntensity: 2.2 }),
  coal: std('#141416', { roughness: 0.95, flatShading: true }),
  canvas: std('#eee3c8', { roughness: 0.95, side: DoubleSide }),
  cactus: std('#4f8a45', { roughness: 0.85 }),
  cactusDark: std('#3d6e36', { roughness: 0.85 }),
  rock: std('#a3664a', { roughness: 0.95, flatShading: true }),
  rockLight: std('#c48a63', { roughness: 0.95, flatShading: true }),
  bush: std('#8c7a4a', { roughness: 1, flatShading: true }),
  hay: std('#d9b45a', { roughness: 1 }),
  rope: std('#c2a072'),
}
const bodyMats = new Map()
function body(color) {
  if (!bodyMats.has(color)) {
    const c = new Color(color)
    bodyMats.set(color, { main: std(color, { roughness: 0.42, metalness: 0.15 }), dark: std(c.clone().multiplyScalar(0.5), { roughness: 0.45, metalness: 0.25 }) })
  }
  return bodyMats.get(color)
}

// --- geometry helpers --------------------------------------------------------
const B = (w, h, d) => new BoxGeometry(w, h, d)
const C = (rt, rb, h, s = 16, open = false) => new CylinderGeometry(rt, rb, h, s, 1, open)
const lathe = (pts, seg = 18) => new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), seg)
function add(g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new Mesh(geo, mat)
  m.position.set(x, y, z)
  m.rotation.set(rx, ry, rz)
  g.add(m)
  return m
}
const cylX = (g, r, len, mat, x, y, z, s = 16) => add(g, C(r, r, len, s), mat, x, y, z, 0, 0, HALF)
const cylZ = (g, r, len, mat, x, y, z, s = 16) => add(g, C(r, r, len, s), mat, x, y, z, HALF, 0, 0)
// A curved roof panel along X: an open cylinder arc of radius r centred on top, half-angle a, top at y.
function arcRoofX(g, r, a, len, mat, x, top, z = 0) {
  return add(g, new CylinderGeometry(r, r, len, 20, 1, true, HALF - a, 2 * a), mat, x, top - r, z, 0, 0, HALF)
}

// A text plate (canvas texture on a plane), facing +Z.
export function textPlate(lines, { w = 4, h = 1, bg = '#2a1b12', fg = '#f1e2b8', border = '#d9a441', px = 512 } = {}) {
  const c = document.createElement('canvas')
  c.width = px
  c.height = Math.max(16, Math.round((px * h) / w))
  const x = c.getContext('2d')
  x.fillStyle = bg
  x.fillRect(0, 0, c.width, c.height)
  if (border) {
    x.lineWidth = c.height * 0.08
    x.strokeStyle = border
    x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, c.width - x.lineWidth, c.height - x.lineWidth)
  }
  x.fillStyle = fg
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  const list = Array.isArray(lines) ? lines : [lines]
  const draw = () => {
    list.forEach((t, i) => {
      const size = (c.height / (list.length + 0.6)) * (i === 0 ? 0.95 : 0.62)
      x.font = `700 ${size}px Fredoka, "Arial Black", sans-serif`
      const y = (c.height * (i + 0.8)) / (list.length + 0.6)
      x.fillText(t, c.width / 2, y, c.width * 0.9)
    })
  }
  draw()
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  // repaint once the font is in (the first paint may use the fallback)
  document.fonts?.load?.('700 40px Fredoka').then(() => {
    x.fillStyle = bg
    x.fillRect(c.height * 0.08, c.height * 0.08, c.width - c.height * 0.16, c.height - c.height * 0.16)
    x.fillStyle = fg
    draw()
    tex.needsUpdate = true
  }).catch(() => {})
  return new Mesh(new PlaneGeometry(w, h), std('#ffffff', { map: tex, roughness: 0.9 }))
}
function stripeTex(a, b, n = 8) {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 8
  const x = c.getContext('2d')
  for (let i = 0; i < n; i++) {
    x.fillStyle = i % 2 ? b : a
    x.fillRect((i * 128) / n, 0, 128 / n + 1, 8)
  }
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

// A spoked wheel facing Z (axle along Z), centre at (x, y, z).
function wheel(g, x, y, z, r, spokes = 10, counter = true) {
  add(g, C(r, r, 0.16, 22, true), MAT.ironDS, x, y, z, HALF, 0, 0) // tyre band
  add(g, new TorusGeometry(r * 0.9, r * 0.07, 6, 22), MAT.iron, x, y, z) // rim
  cylZ(g, r * 0.17, 0.26, MAT.steel, x, y, z, 10) // hub
  for (let i = 0; i < spokes / 2; i++) add(g, B(r * 1.75, r * 0.08, 0.06), MAT.iron, x, y, z, 0, 0, (i * PI) / (spokes / 2))
  if (counter) add(g, B(r * 0.55, r * 0.3, 0.1), MAT.red, x, y - r * 0.5, z)
}
export function barrel(g, x, y, z, s = 1) {
  add(g, lathe([[0.001, 0], [0.42, 0], [0.5, 0.55], [0.42, 1.1], [0.001, 1.1]].map(([a, b]) => [a * s, b * s]), 14), MAT.wood, x, y, z)
  for (const h of [0.15, 0.95]) add(g, new TorusGeometry(0.46 * s, 0.03, 4, 16), MAT.iron, x, y + h * s, z, HALF, 0, 0)
}

// --- the locomotive (4-4-0 "American"), front toward +X, rail top at y = 0.5 --------
// Spans x from about -4.1 (cab back) to +5.5 (cowcatcher tip).
export function makeLoco(color, number = '7') {
  const g = new Group()
  const bm = body(color)
  const R = 0.5
  // frame and running boards
  add(g, B(8.4, 0.35, 1.7), MAT.iron, 0.2, R + 0.75, 0)
  for (const s of [-1, 1]) {
    add(g, B(5.6, 0.06, 0.42), MAT.iron, 0.9, R + 1.42, s * 1.08)
    add(g, B(5.6, 0.14, 0.04), MAT.brass, 0.9, R + 1.38, s * 1.3)
  }
  // boiler with brass bands, smokebox, door
  cylX(g, 0.82, 4.4, bm.dark, 0.6, R + 2.1, 0, 22)
  for (const bx of [-1.3, -0.2, 0.9, 2.0]) cylX(g, 0.85, 0.09, MAT.brass, bx, R + 2.1, 0, 22)
  cylX(g, 0.88, 1.2, MAT.iron, 3.4, R + 2.1, 0, 22)
  cylX(g, 0.92, 0.08, MAT.steel, 2.82, R + 2.1, 0, 22)
  cylX(g, 0.72, 0.12, MAT.iron, 4.04, R + 2.1, 0, 22)
  cylX(g, 0.12, 0.16, MAT.brass, 4.12, R + 2.1, 0, 10)
  add(g, B(0.05, 0.08, 1.2), MAT.steel, 4.12, R + 2.35, 0)
  // balloon stack
  add(g, lathe([[0.001, 0], [0.26, 0], [0.24, 0.6], [0.32, 0.9], [0.62, 1.35], [0.66, 1.55], [0.5, 1.62], [0.001, 1.62]], 18), MAT.iron, 3.2, R + 2.85, 0)
  add(g, new TorusGeometry(0.64, 0.05, 6, 18), MAT.brass, 3.2, R + 4.38, 0, HALF)
  // headlamp on its bracket
  add(g, B(0.7, 0.75, 0.75), MAT.iron, 3.95, R + 3.35, 0)
  add(g, B(0.05, 0.6, 0.6), MAT.lampGlow, 4.31, R + 3.35, 0)
  add(g, new ConeGeometry(0.5, 0.3, 4), MAT.iron, 3.95, R + 3.87, 0, 0, PI / 4, 0)
  add(g, B(0.4, 0.45, 0.2), MAT.brass, 3.95, R + 2.98, 0)
  // domes and bell
  add(g, lathe([[0.001, 0], [0.46, 0], [0.44, 0.35], [0.34, 0.6], [0.16, 0.74], [0.001, 0.76]], 18), MAT.brass, 1.6, R + 2.8, 0)
  add(g, lathe([[0.001, 0], [0.4, 0], [0.38, 0.3], [0.26, 0.52], [0.001, 0.6]], 18), MAT.brass, -0.4, R + 2.8, 0)
  add(g, lathe([[0.001, 0.4], [0.08, 0.38], [0.14, 0.2], [0.22, 0], [0.2, -0.02], [0.001, 0.05]], 14), MAT.brass, 0.6, R + 3.05, 0)
  add(g, B(0.06, 0.45, 0.5), MAT.iron, 0.6, R + 3.2, 0)
  // sand pipes + handrails
  for (const s of [-1, 1]) {
    cylX(g, 0.035, 4.6, MAT.brass, 1.0, R + 2.6, s * 0.78, 6)
    add(g, C(0.03, 0.03, 1.8, 6), MAT.steel, 2.4, R + 2.0, s * 0.92, 0, 0, 0.3)
  }
  // cylinders, rods, pilot truck and drivers
  for (const s of [-1, 1]) {
    cylX(g, 0.33, 1.1, MAT.iron, 2.65, R + 0.95, s * 1.15, 16)
    for (const ex of [2.12, 3.18]) cylX(g, 0.36, 0.08, MAT.brass, ex, R + 0.95, s * 1.15, 16)
    add(g, B(1.0, 0.4, 0.38), bm.dark, 2.65, R + 1.4, s * 1.05)
    wheel(g, -1.15, R + 0.72, s * 0.98, 0.72, 12)
    wheel(g, 0.55, R + 0.72, s * 0.98, 0.72, 12)
    wheel(g, 2.85, R + 0.4, s * 0.92, 0.4, 8, false)
    wheel(g, 3.75, R + 0.4, s * 0.92, 0.4, 8, false)
    add(g, B(2.0, 0.12, 0.08), MAT.steel, -0.3, R + 0.5, s * 1.12) // coupling rod
    add(g, B(2.6, 0.1, 0.08), MAT.steel, 1.25, R + 0.75, s * 1.2, 0, 0, 0.1) // main rod
    add(g, B(0.9, 0.06, 0.08), MAT.steel, 1.85, R + 1.05, s * 1.18) // guide bar
  }
  // cowcatcher: slats from the buffer beam down to the rail
  add(g, B(0.25, 0.4, 2.2), MAT.red, 4.4, R + 0.85, 0)
  for (let i = -3; i <= 3; i++) add(g, B(1.35, 0.07, 0.07), MAT.iron, 4.95, R + 0.42, i * 0.3, 0, i * 0.1, -0.6)
  add(g, B(0.08, 0.08, 2.0), MAT.iron, 5.45, R + 0.1, 0)
  add(g, B(0.4, 0.15, 0.25), MAT.iron, 4.72, R + 0.8, 0) // coupler
  // cab: walls with window frames, curved roof, whistle, number plates
  const cab = new Group()
  for (const s of [-1, 1]) {
    add(cab, B(2.3, 1.3, 0.08), bm.main, 0, 0.65, s * 1.16)
    add(cab, B(2.3, 0.18, 0.1), bm.main, 0, 2.2, s * 1.16)
    for (const fx of [-1.06, 0, 1.06]) add(cab, B(0.18, 0.75, 0.1), bm.main, fx, 1.68, s * 1.16)
    add(cab, B(0.86, 0.7, 0.03), MAT.glassDark, -0.53, 1.68, s * 1.13)
    add(cab, B(0.86, 0.7, 0.03), MAT.glassDark, 0.53, 1.68, s * 1.13)
    add(cab, B(2.32, 0.06, 0.12), MAT.brass, 0, 1.28, s * 1.2)
    const plate = textPlate(`No ${number}`, { w: 0.9, h: 0.45, bg: '#1a120c', fg: '#e9c46a', px: 128 })
    plate.position.set(0, 0.7, s * 1.215)
    plate.rotation.y = s < 0 ? PI : 0
    cab.add(plate)
  }
  add(cab, B(0.08, 2.3, 2.4), bm.main, 1.15, 1.15, 0) // front wall
  for (const s of [-1, 1]) add(cab, C(0.3, 0.3, 0.04, 16), MAT.glassDark, 1.2, 1.85, s * 0.6, 0, 0, HALF)
  arcRoofX(cab, 3.2, 0.42, 2.9, MAT.ironDS, -0.05, 2.45)
  add(cab, lathe([[0.001, 0], [0.09, 0], [0.09, 0.5], [0.12, 0.55], [0.001, 0.6]], 10), MAT.brass, 1.3, 2.35, 0.3)
  cab.position.set(-2.75, R + 1.25, 0)
  g.add(cab)
  for (const s of [-1, 1]) wheel(g, -3.2, R + 0.48, s * 0.95, 0.48, 10, false)
  add(g, B(2.6, 0.2, 2.5), MAT.darkWood, -2.75, R + 1.2, 0)
  return g
}

// Tender with a coal heap; front at +X (couples to the cab). Spans x -2.3..2.3.
export function makeTender(color) {
  const g = new Group()
  const bm = body(color)
  const R = 0.5
  add(g, B(4.6, 0.3, 1.8), MAT.iron, 0, R + 0.95, 0)
  add(g, B(4.4, 1.5, 2.4), bm.main, 0, R + 1.85, 0)
  add(g, B(4.5, 0.12, 2.5), MAT.brass, 0, R + 2.62, 0)
  add(g, B(4.5, 0.1, 2.5), MAT.brass, 0, R + 1.15, 0)
  for (const s of [-1, 1]) {
    const p = textPlate('IRON FRONTIER', { w: 3.4, h: 0.55, bg: color, fg: '#f0cf72', border: null })
    p.position.set(0, R + 1.9, s * 1.215)
    p.rotation.y = s < 0 ? PI : 0
    g.add(p)
  }
  const heap = add(g, new SphereGeometry(1, 14, 8, 0, PI * 2, 0, HALF), MAT.coal, 0.6, R + 2.6, 0)
  heap.scale.set(1.9, 0.55, 1.05)
  const rand = mulberry32(42)
  for (let i = 0; i < 12; i++) add(g, new DodecahedronGeometry(0.16 + rand() * 0.12), MAT.coal, -0.6 + rand() * 2.6, R + 2.75 + rand() * 0.2, (rand() - 0.5) * 1.6, rand() * 3, rand() * 3)
  add(g, C(0.35, 0.35, 0.12, 12), MAT.steel, -1.6, R + 2.72, 0)
  for (const bx of [-1.4, 1.4]) {
    add(g, B(1.6, 0.25, 2.0), MAT.iron, bx, R + 0.6, 0)
    for (const s of [-1, 1]) {
      for (const wx of [-0.55, 0.55]) wheel(g, bx + wx, R + 0.42, s * 0.92, 0.42, 8, false)
      add(g, B(1.4, 0.3, 0.12), MAT.iron, bx, R + 0.55, s * 1.06)
    }
  }
  return g
}

// Passenger coach (clerestory roof, end platforms with railings); spans x -L/2..L/2.
export function makeCoach(color, L = 5.6) {
  const g = new Group()
  const bm = body(color)
  const R = 0.5
  add(g, B(L, 0.3, 2.0), MAT.iron, 0, R + 0.95, 0)
  add(g, B(L - 1.2, 0.9, 2.5), bm.dark, 0, R + 1.55, 0)
  add(g, B(L - 1.2, 1.2, 2.5), bm.main, 0, R + 2.6, 0)
  add(g, B(L - 1.1, 0.08, 2.56), MAT.brass, 0, R + 2.02, 0)
  add(g, B(L - 1.1, 0.08, 2.56), MAT.brass, 0, R + 3.18, 0)
  const nWin = Math.max(3, Math.floor((L - 1.6) / 0.95))
  for (const s of [-1, 1]) {
    for (let i = 0; i < nWin; i++) {
      const x = -(L - 1.8) / 2 + ((L - 1.8) * (i + 0.5)) / nWin
      add(g, B(0.62, 0.72, 0.04), MAT.glassWarm, x, R + 2.62, s * 1.26)
      add(g, B(0.74, 0.08, 0.06), MAT.cream, x, R + 3.0, s * 1.27)
      add(g, B(0.74, 0.06, 0.06), MAT.cream, x, R + 2.24, s * 1.27)
    }
    const p = textPlate('JUNCTION LINE', { w: 2.6, h: 0.42, bg: '#1a120c', fg: '#e9c46a', border: null })
    p.position.set(0, R + 1.6, s * 1.262)
    p.rotation.y = s < 0 ? PI : 0
    g.add(p)
  }
  arcRoofX(g, 2.0, 0.72, L - 0.6, MAT.roofTinDS, 0, R + 3.6)
  add(g, B(L - 1.6, 0.42, 1.0), bm.dark, 0, R + 3.82, 0)
  for (let i = 0; i <= nWin; i++) for (const s of [-1, 1]) add(g, B(0.3, 0.18, 0.03), MAT.glassWarm, -(L - 2) / 2 + ((L - 2) * i) / nWin, R + 3.82, s * 0.51)
  add(g, B(L - 1.4, 0.06, 1.2), MAT.roofTin, 0, R + 4.06, 0)
  for (const e of [-1, 1]) {
    const ex = e * (L / 2 - 0.3)
    add(g, B(0.6, 0.12, 2.2), MAT.darkWood, ex, R + 1.15, 0)
    for (const s of [-1, 1]) {
      add(g, B(0.05, 0.9, 0.05), MAT.iron, ex + e * 0.25, R + 1.6, s * 1.0)
      add(g, B(0.6, 0.05, 0.05), MAT.iron, ex, R + 2.05, s * 1.0)
      for (let k = 0; k < 2; k++) add(g, B(0.4, 0.06, 0.5), MAT.iron, ex, R + 0.85 - k * 0.3, s * 1.05)
    }
    add(g, B(0.05, 0.05, 2.0), MAT.iron, ex + e * 0.25, R + 2.05, 0)
    add(g, B(0.08, 2.0, 0.9), bm.dark, e * (L / 2 - 0.6), R + 2.1, 0)
  }
  for (const bx of [-(L / 2 - 1.4), L / 2 - 1.4]) {
    add(g, B(1.5, 0.25, 2.0), MAT.iron, bx, R + 0.6, 0)
    for (const s of [-1, 1]) for (const wx of [-0.5, 0.5]) wheel(g, bx + wx, R + 0.4, s * 0.92, 0.4, 8, false)
  }
  return g
}

// --- station canopy over the back of a platform: width w, depth d, eaves height h ----
export function makeCanopy(w, d, h = 3.8) {
  const g = new Group()
  const xs = [-w / 2 + 0.4, -w / 6, w / 6, w / 2 - 0.4]
  const zb = -d / 2 + 0.3
  const zf = d / 2 - 0.5
  for (const x of xs) {
    for (const zz of [zb, zf]) {
      add(g, B(0.22, h, 0.22), MAT.darkWood, x, h / 2, zz)
      add(g, B(0.42, 0.25, 0.42), MAT.darkWood, x, 0.12, zz)
    }
    add(g, B(0.08, 1.0, 0.08), MAT.darkWood, x, h - 0.45, zf + 0.35, -0.75, 0, 0) // knee brace
    add(g, B(0.08, 1.0, 0.08), MAT.darkWood, x, h - 0.45, zf - 0.35, 0.75, 0, 0)
  }
  add(g, B(w, 0.22, 0.22), MAT.darkWood, 0, h, zb)
  add(g, B(w, 0.22, 0.22), MAT.darkWood, 0, h, zf)
  add(g, B(w + 0.8, 0.14, d + 0.6), MAT.roofRust, 0, h + 0.25, 0, -0.06, 0, 0)
  for (let i = 0; i <= 14; i++) add(g, B(0.05, 0.05, d + 0.62), MAT.roofTin, -w / 2 - 0.3 + ((w + 0.6) * i) / 14, h + 0.34, 0, -0.06, 0, 0)
  // scalloped valance along the front
  const n = Math.round(w * 2.2)
  for (let i = 0; i < n; i++) {
    const x = -w / 2 - 0.3 + ((w + 0.6) * (i + 0.5)) / n
    add(g, B((w + 0.6) / n - 0.05, 0.4, 0.06), MAT.cream, x, h + 0.02, d / 2 + 0.28)
    add(g, new ConeGeometry(0.11, 0.2, 4), MAT.cream, x, h - 0.28, d / 2 + 0.28, PI, PI / 4, 0)
  }
  // hanging lanterns
  for (const x of [-w / 4, w / 4]) {
    add(g, B(0.03, 0.5, 0.03), MAT.iron, x, h - 0.3, zf)
    add(g, B(0.3, 0.4, 0.3), MAT.lampGlow, x, h - 0.75, zf)
    add(g, new ConeGeometry(0.26, 0.2, 4), MAT.iron, x, h - 0.48, zf, 0, PI / 4, 0)
    add(g, B(0.34, 0.06, 0.34), MAT.iron, x, h - 0.97, zf)
  }
  return g
}

// --- buildings (front faces +Z) ----------------------------------------------
function windowFrame(g, x, y, z, w = 1.1, h = 1.4, mat = MAT.glassWarm) {
  add(g, B(w, h, 0.06), mat, x, y, z)
  add(g, B(w + 0.2, 0.12, 0.14), MAT.cream, x, y + h / 2 + 0.06, z + 0.03)
  add(g, B(w + 0.3, 0.1, 0.24), MAT.cream, x, y - h / 2 - 0.05, z + 0.08)
  add(g, B(0.06, h, 0.08), MAT.cream, x, y, z + 0.02)
  add(g, B(w, 0.06, 0.08), MAT.cream, x, y, z + 0.02)
  for (const s of [-1, 1]) add(g, B(0.42, h + 0.05, 0.05), MAT.darkWood, x + s * (w / 2 + 0.26), y, z + 0.02)
}
function porch(g, w, depth, y, z, posts = 4) {
  add(g, B(w, 0.2, depth), MAT.deck, 0, 0.1, z + depth / 2)
  for (let i = 0; i < posts; i++) {
    const x = -w / 2 + 0.3 + ((w - 0.6) * i) / (posts - 1)
    add(g, B(0.22, y, 0.22), MAT.darkWood, x, y / 2, z + depth - 0.25)
    add(g, B(0.6, 0.1, 0.1), MAT.darkWood, x + 0.25, y - 0.3, z + depth - 0.25, 0, 0, 0.6)
  }
  add(g, B(w + 0.3, 0.14, depth + 0.4), MAT.roofTin, 0, y + 0.1, z + depth / 2, -0.12, 0, 0)
  add(g, B(3, 0.1, 0.1), MAT.log, -w / 4, 1.0, z + depth + 1.2) // hitching rail
  for (const s of [-1, 1]) add(g, B(0.14, 1.05, 0.14), MAT.log, -w / 4 + s * 1.4, 0.52, z + depth + 1.2)
}
function plate(g, lines, opts, x, y, z, ry = 0) {
  const p = textPlate(lines, opts)
  p.position.set(x, y, z)
  p.rotation.y = ry
  g.add(p)
  return p
}

export function makeSaloon() {
  const g = new Group()
  const W = 13
  const D = 9
  add(g, B(W, 7, D), MAT.siding, 0, 3.5, 0)
  add(g, B(W + 0.4, 3.2, 0.35), MAT.siding, 0, 8.6, D / 2 + 0.1)
  add(g, B(W - 4, 1.2, 0.35), MAT.siding, 0, 10.8, D / 2 + 0.1)
  add(g, B(W + 0.6, 0.2, 0.5), MAT.cream, 0, 7.05, D / 2 + 0.2)
  add(g, B(W + 0.6, 0.2, 0.5), MAT.cream, 0, 10.2, D / 2 + 0.2)
  add(g, B(W - 3.6, 0.2, 0.5), MAT.cream, 0, 11.45, D / 2 + 0.2)
  plate(g, ['SALOON', 'COLD DRINKS · CARDS'], { w: 8, h: 2.2, bg: '#3a1e12', fg: '#f3d27a' }, 0, 8.7, D / 2 + 0.3)
  add(g, B(W, 0.1, D + 0.4), MAT.shingle, 0, 7.08, 0)
  add(g, B(2.4, 3.2, 0.1), MAT.glassDark, 0, 1.6, D / 2 + 0.01)
  for (const s of [-1, 1]) add(g, B(1.05, 1.3, 0.08), MAT.wood, s * 0.55, 1.7, D / 2 + 0.12)
  for (const x of [-4.2, 4.2]) windowFrame(g, x, 2.1, D / 2 + 0.02, 2.2, 1.8)
  for (const x of [-4.2, 0, 4.2]) windowFrame(g, x, 5.4, D / 2 + 0.02, 1.2, 1.5)
  add(g, B(W, 0.18, 2.2), MAT.deck, 0, 3.98, D / 2 + 1.1)
  add(g, B(W, 0.1, 0.1), MAT.darkWood, 0, 4.95, D / 2 + 2.15)
  for (let i = 0; i <= 26; i++) add(g, B(0.07, 0.9, 0.07), MAT.darkWood, -W / 2 + (W * i) / 26, 4.5, D / 2 + 2.15)
  porch(g, W, 3.4, 3.85, D / 2, 5)
  for (const [x, z] of [[-5.6, D / 2 + 1], [-4.8, D / 2 + 1.4], [5.4, D / 2 + 1]]) barrel(g, x, 0.2, z)
  add(g, B(2, 0.1, 0.5), MAT.wood, 3, 0.75, D / 2 + 0.6)
  return g
}
export function makeStore() {
  const g = new Group()
  const W = 10
  const D = 8
  add(g, B(W, 5.2, D), MAT.sidingGrey, 0, 2.6, 0)
  add(g, B(W + 0.3, 2.4, 0.35), MAT.sidingGrey, 0, 6.3, D / 2 + 0.1)
  add(g, B(W + 0.5, 0.18, 0.5), MAT.cream, 0, 7.5, D / 2 + 0.2)
  plate(g, ['GENERAL STORE', 'DRY GOODS · TOOLS · FEED'], { w: 8, h: 1.9, bg: '#f0e2bf', fg: '#5a2a1a', border: '#5a2a1a' }, 0, 6.3, D / 2 + 0.3)
  add(g, B(W, 0.1, D + 0.4), MAT.roofTin, 0, 5.25, 0)
  add(g, B(2, 3, 0.1), MAT.glassDark, 0, 1.6, D / 2 + 0.01)
  for (const x of [-3.2, 3.2]) windowFrame(g, x, 2.0, D / 2 + 0.02, 2.4, 1.9)
  const aw = new Mesh(new PlaneGeometry(W - 0.4, 2.2), std('#ffffff', { map: stripeTex('#b8322a', '#f1e8d8', 14), side: DoubleSide }))
  aw.position.set(0, 3.85, D / 2 + 0.95)
  aw.rotation.x = -1.05
  g.add(aw)
  for (let i = 0; i < 14; i++) add(g, new ConeGeometry(0.24, 0.3, 3), MAT.red, -W / 2 + 0.55 + ((W - 1.1) * i) / 13, 3.32, D / 2 + 1.9, PI, 0, 0)
  add(g, B(W, 0.2, 2.6), MAT.deck, 0, 0.1, D / 2 + 1.3)
  const rand = mulberry32(5)
  for (let i = 0; i < 5; i++) add(g, B(0.8, 0.8, 0.8), MAT.wood, -4 + i * 0.9 + rand() * 0.2, 0.6 + (i === 2 ? 0.8 : 0), D / 2 + 1.6 + rand() * 0.4, 0, rand(), 0)
  for (let i = 0; i < 4; i++) add(g, new SphereGeometry(0.4, 8, 6), MAT.hay, 2.6 + i * 0.6, 0.45, D / 2 + 1.8).scale.set(1, 1.2, 0.9)
  return g
}
export function makeTelegraph() {
  const g = new Group()
  add(g, B(8, 4.8, 6.5), MAT.sidingRed, 0, 2.4, 0)
  const roof = add(g, new CylinderGeometry(0.01, 5.6, 2.2, 4, 1), MAT.shingle, 0, 5.9, 0, 0, PI / 4, 0)
  roof.scale.set(1, 1, 0.82)
  add(g, B(0.7, 2, 0.7), MAT.rock, 2.2, 6.6, -1.2)
  add(g, B(1.6, 2.8, 0.1), MAT.glassDark, -2, 1.4, 3.26)
  windowFrame(g, 1.8, 2.3, 3.26, 2, 1.6)
  plate(g, ['TELEGRAPH', 'WESTERN WIRE CO.'], { w: 5.6, h: 1.3, bg: '#1e2c3a', fg: '#f1e2b8' }, 0, 4.15, 3.3)
  add(g, B(8, 0.2, 2.2), MAT.deck, 0, 0.1, 4.35)
  add(g, B(0.3, 9, 0.3), MAT.log, 5.2, 4.5, 2)
  for (const y of [8.4, 7.6]) {
    add(g, B(2.6, 0.18, 0.18), MAT.log, 5.2, y, 2)
    for (const x of [-1.1, -0.4, 0.4, 1.1]) add(g, C(0.06, 0.08, 0.25, 6), MAT.glassDark, 5.2 + x, y + 0.2, 2)
  }
  return g
}
// Depot behind the tracks: long hall, hip roof, clock tower, a covered platform in front.
export function makeDepot() {
  const g = new Group()
  const W = 30
  const D = 9
  add(g, B(W, 6, D), MAT.sidingRed, 0, 3, 0)
  add(g, B(W + 0.4, 0.4, D + 0.4), MAT.cream, 0, 6.1, 0)
  const roof = add(g, new CylinderGeometry(0.01, 1, 3, 4, 1), MAT.shingle, 0, 7.8, 0, 0, PI / 4, 0)
  roof.scale.set((W + 2) / 1.41, 1, (D + 2) / 1.41)
  for (let i = 0; i < 8; i++) if (i !== 3 && i !== 4) windowFrame(g, -W / 2 + 2.2 + i * 3.65, 3, D / 2 + 0.02, 1.5, 2.4)
  add(g, B(3, 3.6, 0.1), MAT.glassDark, 0, 1.8, D / 2 + 0.01)
  add(g, B(4, 6, 4), MAT.sidingRed, 0, 9, 0)
  add(g, B(4.4, 0.3, 4.4), MAT.cream, 0, 12.1, 0)
  add(g, new CylinderGeometry(0.01, 3.2, 4, 4, 1), MAT.roofTin, 0, 14.2, 0, 0, PI / 4, 0)
  add(g, C(0.05, 0.05, 2, 6), MAT.iron, 0, 17, 0)
  const clock = document.createElement('canvas')
  clock.width = clock.height = 256
  const x = clock.getContext('2d')
  x.fillStyle = '#f4ead2'
  x.beginPath()
  x.arc(128, 128, 120, 0, PI * 2)
  x.fill()
  x.lineWidth = 12
  x.strokeStyle = '#2a1b12'
  x.stroke()
  x.fillStyle = '#2a1b12'
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2
    x.fillRect(128 + Math.sin(a) * 96 - 5, 128 - Math.cos(a) * 96 - 5, 10, 10)
  }
  x.lineCap = 'round'
  x.lineWidth = 10
  x.beginPath()
  x.moveTo(128, 128)
  x.lineTo(178, 98)
  x.moveTo(128, 128)
  x.lineTo(118, 43)
  x.stroke()
  const ct = new CanvasTexture(clock)
  ct.colorSpace = SRGBColorSpace
  for (const s of [-1, 1]) {
    const face = new Mesh(new PlaneGeometry(2.6, 2.6), std('#ffffff', { map: ct, transparent: true, emissive: '#fff2c8', emissiveIntensity: 0.25, emissiveMap: ct }))
    face.position.set(0, 9.6, s * 2.03)
    face.rotation.y = s < 0 ? PI : 0
    g.add(face)
  }
  plate(g, ['JUNCTION TOWN', 'IRON FRONTIER RAILWAY'], { w: 12, h: 1.8, bg: '#2a1b12', fg: '#f3d27a' }, 0, 5.0, D / 2 + 0.05)
  add(g, B(W + 4, 0.4, 3), MAT.deck, 0, 0.2, D / 2 + 1.5)
  for (let i = 0; i < 7; i++) add(g, B(0.25, 3.6, 0.25), MAT.darkWood, -W / 2 + 1 + i * ((W - 2) / 6), 2, D / 2 + 2.8)
  add(g, B(W + 2, 0.15, 3.8), MAT.roofTin, 0, 3.9, D / 2 + 1.9, -0.12, 0, 0)
  for (let i = 0; i < 4; i++) barrel(g, -W / 2 - 1 + i * 0.95, 0.4, D / 2 + 1.2)
  return g
}
export function makeWaterTower() {
  const g = new Group()
  for (const [x, z] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) add(g, B(0.4, 8.5, 0.4), MAT.log, x, 4.25, z)
  for (const y of [2.5, 5.5]) {
    for (const s of [-1, 1]) {
      add(g, B(4.6, 0.12, 0.12), MAT.darkWood, 0, y, s * 1.7, 0, 0, 0.55)
      add(g, B(0.12, 0.12, 4.6), MAT.darkWood, s * 1.7, y, 0, 0.55, 0, 0)
    }
  }
  add(g, B(4.4, 0.3, 4.4), MAT.darkWood, 0, 8.6, 0)
  add(g, C(2.7, 2.7, 4.4, 24), MAT.wood, 0, 10.95, 0)
  for (const y of [9.3, 10.4, 11.5, 12.6]) add(g, new TorusGeometry(2.72, 0.06, 6, 28), MAT.iron, 0, y, 0, HALF, 0, 0)
  add(g, new ConeGeometry(3.1, 1.8, 24), MAT.roofRust, 0, 14.05, 0)
  add(g, C(0.12, 0.12, 0.8, 8), MAT.iron, 0, 15.2, 0)
  add(g, C(0.22, 0.22, 3.2, 10), MAT.iron, 0, 9.6, 3.6, 1.15, 0, 0) // spout toward +Z
  for (const s of [-0.3, 0.3]) add(g, B(0.06, 8.4, 0.06), MAT.iron, s, 4.3, -2.75)
  for (let i = 0; i < 16; i++) add(g, B(0.6, 0.04, 0.04), MAT.iron, 0, 0.5 + i * 0.52, -2.75)
  return g
}
// Windmill: lattice tower (to bake) + a fan to spin (returned separately). The fan faces +X.
export function makeWindmill() {
  const g = new Group()
  const H = 11
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(g, B(0.14, H, 0.14), MAT.darkWood, x * 0.75, H / 2, z * 0.75, z * 0.06, 0, -x * 0.06)
  for (let k = 1; k < 5; k++) {
    const y = (k * H) / 5
    const w = 1.08 - (0.8 * y) / H
    for (const s of [-1, 1]) {
      add(g, B(w * 2, 0.08, 0.08), MAT.darkWood, 0, y, s * w)
      add(g, B(0.08, 0.08, w * 2), MAT.darkWood, s * w, y, 0)
    }
  }
  add(g, B(0.9, 0.5, 0.6), MAT.iron, 0, H + 0.2, 0)
  add(g, B(2.4, 0.06, 0.06), MAT.iron, -1.4, H + 0.2, 0)
  add(g, B(0.06, 1.2, 1.4), MAT.roofTin, -2.6, H + 0.3, 0)
  add(g, C(1.6, 1.6, 0.6, 16), MAT.wood, 2.2, 0.3, 1.5)
  const fan = new Group()
  for (let i = 0; i < 14; i++) {
    const arm = new Group()
    arm.rotation.x = (i / 14) * PI * 2
    const blade = add(arm, B(0.05, 1.7, 0.36), MAT.roofTin, 0, 1.15, 0, 0, 0.35, 0)
    void blade
    fan.add(arm)
  }
  add(fan, new TorusGeometry(1.95, 0.04, 4, 28), MAT.iron, 0, 0, 0, 0, HALF, 0)
  add(fan, C(0.18, 0.18, 0.3, 10), MAT.iron, 0, 0, 0, 0, 0, HALF)
  fan.position.set(0.6, H + 0.2, 0)
  return { tower: g, fan }
}
export function makeWagon() {
  const g = new Group()
  add(g, B(4, 0.6, 1.8), MAT.wood, 0, 1.2, 0)
  add(g, B(4.1, 0.1, 1.9), MAT.darkWood, 0, 1.5, 0)
  arcRoofX(g, 1.0, HALF, 3.6, MAT.canvas, 0, 2.5)
  for (let i = 0; i < 5; i++) add(g, new TorusGeometry(1.0, 0.035, 4, 16, PI), MAT.darkWood, -1.6 + i * 0.8, 1.5, 0, 0, HALF, 0)
  for (const s of [-1, 1]) {
    wheel(g, -1.3, 0.75, s * 1.05, 0.75, 12, false)
    wheel(g, 1.4, 0.6, s * 1.05, 0.6, 10, false)
  }
  add(g, B(2.2, 0.08, 0.08), MAT.darkWood, 3.0, 0.9, 0, 0, 0, -0.15)
  barrel(g, 1.6, 1.55, 0.4, 0.7)
  return g
}
export function makeLamp() {
  const g = new Group()
  add(g, C(0.1, 0.14, 3.4, 8), MAT.iron, 0, 1.7, 0)
  add(g, C(0.25, 0.3, 0.3, 8), MAT.iron, 0, 0.15, 0)
  add(g, B(0.42, 0.55, 0.42), MAT.lampGlow, 0, 3.7, 0)
  add(g, new ConeGeometry(0.4, 0.35, 4), MAT.iron, 0, 4.15, 0, 0, PI / 4, 0)
  add(g, C(0.22, 0.22, 0.06, 8), MAT.iron, 0, 3.42, 0)
  return g
}
// Entrance arch over the spawn: two log posts and a hanging plank sign (readable from both sides).
export function makeArch() {
  const g = new Group()
  for (const s of [-1, 1]) {
    add(g, C(0.32, 0.38, 7.5, 10), MAT.log, s * 5, 3.75, 0)
    add(g, C(0.5, 0.55, 0.6, 10), MAT.rock, s * 5, 0.3, 0)
  }
  add(g, C(0.28, 0.28, 11.4, 10), MAT.log, 0, 7.2, 0, 0, 0, HALF)
  for (const s of [-1, 1]) add(g, C(0.02, 0.02, 0.9, 4), MAT.rope, s * 3, 6.65, 0)
  add(g, B(7.8, 2, 0.08), MAT.darkWood, 0, 5.6, 0)
  plate(g, ['JUNCTION TOWN', 'pick a platform · ride the frontier'], { w: 7.6, h: 1.8, bg: '#5a3a22', fg: '#f3d27a', border: '#2a1b12' }, 0, 5.6, 0.05)
  plate(g, ['JUNCTION TOWN', 'safe travels, partner'], { w: 7.6, h: 1.8, bg: '#5a3a22', fg: '#f3d27a', border: '#2a1b12' }, 0, 5.6, -0.05, PI)
  return g
}
export function makeCactus(rand) {
  const g = new Group()
  const h = 3 + rand() * 3.5
  const mat = rand() > 0.5 ? MAT.cactus : MAT.cactusDark
  add(g, C(0.34, 0.4, h, 10), mat, 0, h / 2, 0)
  add(g, new SphereGeometry(0.34, 10, 6, 0, PI * 2, 0, HALF), mat, 0, h, 0)
  const arms = 1 + Math.floor(rand() * 2.5)
  for (let i = 0; i < arms; i++) {
    const s = i % 2 ? -1 : 1
    const y = h * (0.35 + rand() * 0.3)
    const up = 0.8 + rand() * 1.4
    add(g, C(0.22, 0.22, 0.9, 8), mat, s * 0.6, y, 0, 0, 0, HALF)
    add(g, C(0.22, 0.22, up, 8), mat, s * 1.0, y + up / 2, 0)
    add(g, new SphereGeometry(0.22, 8, 5, 0, PI * 2, 0, HALF), mat, s * 1.0, y + up, 0)
  }
  g.rotation.y = rand() * PI * 2
  return g
}
// A mesa / butte: a jittered tapered cylinder with flat shading.
export function makeMesa(rand, r, h) {
  const geo = new CylinderGeometry(r * (0.55 + rand() * 0.2), r, h, 11, 5)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    if (Math.abs(y - h / 2) < 0.01) continue
    const k = 1 + (rand() - 0.5) * 0.25
    p.setX(i, p.getX(i) * k)
    p.setZ(i, p.getZ(i) * k)
    p.setY(i, y + (rand() - 0.5) * h * 0.05)
  }
  geo.computeVertexNormals()
  const m = new Mesh(geo, rand() > 0.5 ? MAT.rock : MAT.rockLight)
  m.position.y = h / 2 - 0.5
  return m
}
// A lumpy rock: every corner is pushed by a hash of where it is, so the faces that share it stay joined.
export function rockGeo(seed = 1, s = 1) {
  const geo = new DodecahedronGeometry(s, 1)
  const p = geo.attributes.position
  const h = (x, y, z) => {
    const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 4.13) * 43758.5453
    return v - Math.floor(v)
  }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    const z = p.getZ(i)
    const k = 0.75 + h(x, y, z) * 0.5
    p.setXYZ(i, x * k, y * k * 0.6, z * k)
  }
  geo.computeVertexNormals()
  return geo
}
