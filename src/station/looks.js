// Per-station looks (Phase 11). One shared layout and one shared mesh kit (station/model.js), so a
// look costs nothing at run time: it is a palette (wall, roof, trim, planks, sign) and two props
// built into the same merged vertex-coloured mesh (no extra draw calls, no extra textures). Each
// Route 1-2 station has its own; unknown names fall back to the plain look.
//
// A prop builder gets a context { span, box, kit, top, solid, C } where u runs along the line, v
// across it (+ toward the platform side), y up from the rail bed, and places itself behind the
// platform (v > 6) where nobody walks: in the gaps beside the building (u in [-46, -31] and
// [-18, -4]) or beyond the platform's ends.

export const LOOKS = {
  // Route 1: Dust Flats
  'Dry Creek': {
    colors: { wall: '#b98d5a', wallDark: '#9c7448', trim: '#f3e6c8', roof: '#3f6b52', roofDark: '#2f5240', plank: '#92693f', sign: '#2f5240', signText: '#f6e7bd' },
    props: ['hay', 'wheel'],
  },
  'Coyote Wells': {
    colors: { wall: '#9a8f86', wallDark: '#7d736b', trim: '#ece4d6', roof: '#4f5e7a', roofDark: '#3c4a63', plank: '#7a5a3c', sign: '#3c4a63', signText: '#f1e6c4' },
    props: ['well', 'hay'],
  },
  // Route 2: Red Rock Canyon
  'Red Mesa': {
    colors: { wall: '#a8553a', wallDark: '#8a432c', trim: '#f4e2cb', roof: '#4a2a22', roofDark: '#361d18', plank: '#8a5a3a', sign: '#5a2a1e', signText: '#ffe2b0' },
    props: ['sacks', 'cart'],
  },
  'Echo Bluff': {
    colors: { wall: '#7e7870', wallDark: '#655f58', trim: '#e9e0cf', roof: '#2f6f73', roofDark: '#235257', plank: '#7a5a42', sign: '#235257', signText: '#e8f3dc' },
    props: ['flag', 'cairn'],
  },
  'Canyon Rim': {
    colors: { wall: '#c4994f', wallDark: '#a37c3a', trim: '#f7ecd0', roof: '#7a2e22', roofDark: '#5e2219', plank: '#9a6a3c', sign: '#7a2e22', signText: '#ffe9b8' },
    props: ['signal', 'sacks'],
  },
  // Route 3: Silver Hills (a mining town: slate walls, timber, ore carts)
  'Lode Creek': {
    colors: { wall: '#8a8f92', wallDark: '#6e7478', trim: '#e6e2d6', roof: '#5a4636', roofDark: '#43342a', plank: '#7a5a3c', sign: '#43342a', signText: '#f1e6c4' },
    props: ['cart', 'sacks'],
  },
  'Tin Cup': {
    colors: { wall: '#9a8266', wallDark: '#7d684e', trim: '#efe4cc', roof: '#4c5a62', roofDark: '#3a464d', plank: '#80603e', sign: '#3a464d', signText: '#eef0e0' },
    props: ['well', 'cart'],
  },
  'Cliffside': {
    colors: { wall: '#7c7f86', wallDark: '#62656c', trim: '#e9e6e0', roof: '#7a3a2c', roofDark: '#5e2c20', plank: '#775a42', sign: '#5e2c20', signText: '#fbe8c0' },
    props: ['signal', 'cairn'],
  },
  'Silver Gap': {
    colors: { wall: '#b0b4b8', wallDark: '#8f9498', trim: '#f4f2ec', roof: '#33424e', roofDark: '#26323b', plank: '#6c5a4a', sign: '#26323b', signText: '#e6eef2' },
    props: ['flag', 'sacks'],
  },
  // Route 4: High Trestle Line (timber depots in the pines)
  'Pine Landing': {
    colors: { wall: '#8a6a46', wallDark: '#6e5336', trim: '#efe0c0', roof: '#2f5a3c', roofDark: '#234530', plank: '#6a4a2e', sign: '#234530', signText: '#f0e8c8' },
    props: ['hay', 'sacks'],
  },
  'Windy Fork': {
    colors: { wall: '#9aa08a', wallDark: '#7e846e', trim: '#eee8d2', roof: '#6a3f2c', roofDark: '#4f2e20', plank: '#7a5a3a', sign: '#4f2e20', signText: '#f5e6bd' },
    props: ['wheel', 'cairn'],
  },
  'Gorge Head': {
    colors: { wall: '#7a6a5a', wallDark: '#60523f', trim: '#ebe0c8', roof: '#2f4a5a', roofDark: '#223646', plank: '#6e5236', sign: '#223646', signText: '#e8f0e0' },
    props: ['signal', 'cart'],
  },
  'Trestle End': {
    colors: { wall: '#a08a68', wallDark: '#826e50', trim: '#f2e8cc', roof: '#8a3a2a', roofDark: '#6a2c20', plank: '#7e5c3a', sign: '#6a2c20', signText: '#fff0c8' },
    props: ['flag', 'hay'],
  },
  // Route 5: Thunder Pass (stone and snow)
  'Frost Hollow': {
    colors: { wall: '#a7acb4', wallDark: '#868b94', trim: '#f4f6f8', roof: '#4a5870', roofDark: '#37445a', plank: '#6c5a4e', sign: '#37445a', signText: '#eef3f8' },
    props: ['sacks', 'cairn'],
  },
  'Sleet Camp': {
    colors: { wall: '#8d8f94', wallDark: '#70727a', trim: '#e8eaee', roof: '#5e3a34', roofDark: '#472a26', plank: '#6e5444', sign: '#472a26', signText: '#f6e8d0' },
    props: ['cart', 'wheel'],
  },
  'Eagle Rest': {
    colors: { wall: '#9a9a96', wallDark: '#7c7c78', trim: '#f1f0ea', roof: '#2f5048', roofDark: '#233c36', plank: '#715a46', sign: '#233c36', signText: '#eaf2e4' },
    props: ['flag', 'cairn'],
  },
  'Cold Spring': {
    colors: { wall: '#b4bcc4', wallDark: '#949ca6', trim: '#f7f9fb', roof: '#3a4e68', roofDark: '#2a3a50', plank: '#665348', sign: '#2a3a50', signText: '#e8f0f8' },
    props: ['well', 'sacks'],
  },
  'Summit': {
    colors: { wall: '#8a8680', wallDark: '#6e6a64', trim: '#f4f0e6', roof: '#7a2e2a', roofDark: '#5c2220', plank: '#6a5040', sign: '#5c2220', signText: '#fff0d0' },
    props: ['flag', 'signal'],
  },
  // Route 6: Gold Coast Express (white stucco, terracotta, the sea)
  'Orchard Junction': {
    colors: { wall: '#e2d3a8', wallDark: '#c4b588', trim: '#fbf4dc', roof: '#a8512f', roofDark: '#873f23', plank: '#8a6a44', sign: '#873f23', signText: '#fff2cf' },
    props: ['hay', 'wheel'],
  },
  'Sunstone': {
    colors: { wall: '#e8c98a', wallDark: '#c9aa6c', trim: '#fff6dc', roof: '#2f6f78', roofDark: '#235459', plank: '#8c6c48', sign: '#235459', signText: '#f7efd2' },
    props: ['sacks', 'well'],
  },
  'Lantern Bay': {
    colors: { wall: '#d8dcd6', wallDark: '#b8bdb6', trim: '#fbfaf4', roof: '#3a6a9a', roofDark: '#2b5078', plank: '#8a7050', sign: '#2b5078', signText: '#f4f8ee' },
    props: ['signal', 'cart'],
  },
  'Palm Cross': {
    colors: { wall: '#dcc8a0', wallDark: '#bda982', trim: '#fbf0d6', roof: '#9a3a2c', roofDark: '#762b20', plank: '#86683f', sign: '#762b20', signText: '#ffeec6' },
    props: ['well', 'cairn'],
  },
  'Harbour Gate': {
    colors: { wall: '#c8d0d2', wallDark: '#a6aeb0', trim: '#f6f8f6', roof: '#2a4a6c', roofDark: '#1d364f', plank: '#7c6446', sign: '#1d364f', signText: '#e8f2f6' },
    props: ['flag', 'sacks'],
  },
  'Gold Coast': {
    colors: { wall: '#f0dc9c', wallDark: '#d2bf80', trim: '#fffae0', roof: '#b0412a', roofDark: '#8a321f', plank: '#9a7648', sign: '#8a321f', signText: '#fff6d2' },
    props: ['flag', 'signal'],
  },
}
export const PLAIN = { colors: {}, props: [] }
export const lookFor = (name) => LOOKS[name] ?? PLAIN

// --- Props -------------------------------------------------------------------------------------------
const hay = ({ span, kit, solid, C }, u, v) => {
  for (const [du, dv, s] of [[0, 0, 0.55], [1.25, 0.1, 0.55], [0.6, 0.05, 0.5]]) {
    const y0 = du === 0.6 ? 1.1 : 0
    span(kit, u + du - s, u + du + s, v + dv - 0.45, v + dv + 0.45, y0, y0 + 1.1, '#d6b35e')
    span(kit, u + du - s - 0.01, u + du + s + 0.01, v + dv - 0.46, v + dv + 0.46, y0 + 0.3, y0 + 0.36, C.hoop)
    span(kit, u + du - s - 0.01, u + du + s + 0.01, v + dv - 0.46, v + dv + 0.46, y0 + 0.75, y0 + 0.81, C.hoop)
  }
  solid(u - 0.6, u + 1.8, v - 0.5, v + 0.6, 0, 1.2)
}
const wheel = ({ kit, C }, u, v) => {
  // A wagon wheel leaning on a post: a hub, a rim of short segments, spokes.
  kit.cyl(v, 0.62, u, 0.06, 0.16, C.leg, 6)
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2
    kit.box(v + Math.cos(a) * 0.62, 0.62 + Math.sin(a) * 0.62, u, 0.1, 0.16, 0.1, '#6b4c33', 0, 0, a + Math.PI / 2)
  }
  for (let k = 0; k < 4; k++) kit.box(v, 0.62, u, 1.2, 0.06, 0.06, '#6b4c33', 0, 0, (k / 4) * Math.PI)
}
const well = ({ kit, span, solid, C }, u, v) => {
  kit.cyl(v, 0.45, u, 0.85, 0.9, '#9a8f86', 12)
  kit.cyl(v, 0.92, u, 0.88, 0.1, '#7d736b', 12)
  for (const s of [-1, 1]) span(kit, u + s * 0.8 - 0.07, u + s * 0.8 + 0.07, v - 0.07, v + 0.07, 0.9, 2.5, C.leg)
  span(kit, u - 0.95, u + 0.95, v - 0.08, v + 0.08, 2.4, 2.52, C.roofDark)
  kit.cone(v, 2.95, u, 1.25, 0.8, C.roof, 4)
  kit.cyl(v, 1.7, u, 0.04, 1.4, '#3a3430', 5)
  solid(u - 0.95, u + 0.95, v - 0.95, v + 0.95, 0, 1)
}
const sacks = ({ span, kit, solid }, u, v) => {
  for (const [du, dv, y, w] of [[0, 0, 0, 0.5], [0.95, 0.05, 0, 0.5], [0.45, 0.02, 0.5, 0.48], [-0.9, 0.1, 0, 0.45]]) {
    span(kit, u + du - w, u + du + w, v + dv - 0.32, v + dv + 0.32, y, y + 0.55, '#c9b18a')
    span(kit, u + du - w * 0.7, u + du + w * 0.7, v + dv - 0.2, v + dv + 0.2, y + 0.55, y + 0.62, '#b39b74')
  }
  solid(u - 1.4, u + 1.5, v - 0.4, v + 0.5, 0, 1.1)
}
const cart = ({ span, kit, box, solid }, u, v) => {
  // An ore cart on a short stub of rail.
  span(kit, u - 1.4, u + 1.4, v - 0.62, v - 0.52, 0, 0.1, '#7a6a5a')
  span(kit, u - 1.4, u + 1.4, v + 0.52, v + 0.62, 0, 0.1, '#7a6a5a')
  span(kit, u - 0.95, u + 0.95, v - 0.7, v + 0.7, 0.3, 1.1, '#5b4636')
  span(kit, u - 0.85, u + 0.85, v - 0.6, v + 0.6, 1.05, 1.2, '#2a2420')
  for (const du of [-0.55, 0.55]) for (const s of [-1, 1]) kit.cyl(v + s * 0.72, 0.3, u + du, 0.26, 0.1, '#2a2420', 8)
  void box
  solid(u - 1.0, u + 1.0, v - 0.75, v + 0.75, 0, 1.2)
}
const flag = ({ span, kit, box, solid, C }, u, v) => {
  kit.cyl(v, 3.2, u, 0.07, 6.4, C.iron, 6)
  kit.cyl(v, 6.45, u, 0.13, 0.16, '#d6a33c', 8)
  box(kit, u + 0.0, v, 5.7, 1.2, 0.04, 0.8, '#b8321f')
  box(kit, u + 0.0, v + 0.001, 5.7, 1.2, 0.045, 0.26, '#f2ece0')
  span(kit, u - 0.35, u + 0.35, v - 0.35, v + 0.35, 0, 0.3, '#8a8078')
  solid(u - 0.35, u + 0.35, v - 0.35, v + 0.35, 0, 6)
}
const cairn = ({ kit, solid }, u, v) => {
  for (const [dy, r, h] of [[0.2, 0.7, 0.4], [0.55, 0.52, 0.35], [0.85, 0.34, 0.3], [1.08, 0.2, 0.22]]) kit.cyl(v, dy, u, r, h, '#9a8f86', 7)
  solid(u - 0.7, u + 0.7, v - 0.7, v + 0.7, 0, 1.2)
}
const signal = ({ span, kit, box, solid, C }, u, v) => {
  // A semaphore signal: a mast with a red and white arm.
  kit.cyl(v, 2.4, u, 0.1, 4.8, C.iron, 6)
  box(kit, u, v + 0.0, 4.5, 0.1, 1.5, 0.22, '#b8321f', 0, 0, 0.5)
  box(kit, u, v + 0.0, 4.5, 0.11, 0.5, 0.23, '#f2ece0', 0, 0, 0.5)
  span(kit, u - 0.25, u + 0.25, v - 0.25, v + 0.25, 0, 0.3, '#8a8078')
  solid(u - 0.25, u + 0.25, v - 0.25, v + 0.25, 0, 4.6)
}
export const PROPS = { hay, wheel, well, sacks, cart, flag, cairn, signal }

// Where the two props stand (behind the platform, in the gaps beside the building).
export const SPOTS = [[-40, 7.4], [-9, 7.4]]
