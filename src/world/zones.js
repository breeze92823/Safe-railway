import { CANYON, THEMES } from '../config.js'

// Route zones and the canyon's shape (Phase 11). Pure functions of arc length s and the
// track-relative position of a point: no drawing, no state outside the zone list, so the terrain
// can rebuild any chunk (or an old one) the same way and scripts can test the shape.
//
// A zone starts at s0 and lasts until the next zone: { s0, theme: 'desert' | 'canyon', bridgeS }.
// weight(s) is how canyon the ground is at s: 0 desert, 1 full canyon, easing over CANYON.ramp
// from each zone start (so a new route fades in ahead of the train, never pops).

const zones = []
let version = 0

const sm = (t) => {
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  return c * c * (3 - 2 * c)
}
const target = (z) => (z.theme === 'canyon' ? 1 : 0)

export function beginZone(theme, s0) {
  // The river's side flips each canyon run after another, so it carries on from where it ended.
  const prev = [...zones].reverse().find((z) => z.theme === 'canyon')
  zones.push({ s0, theme, bridgeS: s0 + CANYON.river.bridgeAt, gorgeS: s0 + (THEMES.trestle.gorge?.at ?? 0), sign: prev && zones[zones.length - 1].theme === 'canyon' ? -prev.sign : 1 })
  if (zones.length > 4) zones.shift()
  version++
  return zones[zones.length - 1]
}
export const zoneVersion = () => version
// Routes 3-6 (Phase 16a): which themed ground (hills, trestle, pass, coast) is under arc length s. `a` is the
// zone's theme and `b` the one before it (both '' when plain desert or canyon); w eases 0 -> 1 over THEMES.ramp
// from the zone start, so the new ground rises ahead of the train. Fills `out`, never allocates.
export const isThemed = (t) => t === 'hills' || t === 'trestle' || t === 'pass' || t === 'coast'
export const hasThemed = () => zones.some((z) => isThemed(z.theme))
export function themeMix(s, out) {
  out.a = ''
  out.b = ''
  out.w = 0
  out.z = null
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i]
    if (s < z.s0) continue
    out.z = z
    out.a = isThemed(z.theme) ? z.theme : ''
    const pz = i > 0 ? zones[i - 1] : null
    out.b = pz && isThemed(pz.theme) ? pz.theme : ''
    out.w = sm((s - z.s0) / THEMES.ramp)
    return out
  }
  return out
}
export const lastZone = () => zones[zones.length - 1] ?? null
export const hasCanyon = () => zones.some((z) => z.theme === 'canyon')
export function resetZones() {
  zones.length = 0
  version++
}

// The zone s belongs to (the last that has started), or the first one before any.
export function zoneAt(s) {
  for (let i = zones.length - 1; i >= 0; i--) if (s >= zones[i].s0) return zones[i]
  return zones[0] ?? null
}
// Canyon weight 0..1 at arc length s.
export function weight(s) {
  const n = zones.length
  for (let i = n - 1; i >= 0; i--) {
    const z = zones[i]
    if (s < z.s0) continue
    const prev = i > 0 ? target(zones[i - 1]) : 0
    const t = target(z)
    return prev + (t - prev) * sm((s - z.s0) / CANYON.ramp)
  }
  return 0
}

// Hash-ish smooth noise on one axis, cheap and seam-free.
const h1 = (i) => {
  let h = Math.imul(i, 374761393) ^ 0x2545f491
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
export function noise1(x, seed = 0) {
  const i = Math.floor(x)
  const t = sm(x - i)
  return h1(i + seed * 977) * (1 - t) + h1(i + 1 + seed * 977) * t
}

// Half-width of the corridor (m from the track to the wall's foot) at s.
export const corridor = (s) => CANYON.halfWidth * (1 + CANYON.wobble * (noise1(s / 140, 3) - 0.5) * 2)
// Wall height above the ledge at s (before the local noise).
export const wallHeight = (s) => CANYON.height[0] + (CANYON.height[1] - CANYON.height[0]) * noise1(s / 260, 5)

// Lateral position of the river's centre (m, + = the track's (cos h, sin h) side) at s.
export function riverAt(s, z = zoneAt(s)) {
  const R = CANYON.river
  const bs = z ? z.bridgeS : 0
  const side = -1 + 2 * sm((s - bs + R.swing / 2) / R.swing)
  return (z?.sign ?? 1) * side * R.offset + R.meander * Math.sin(s / R.meanderLen)
}
// How deep (m, >= 0) the channel is cut at lateral q and arc length s, before the canyon weight.
export function carve(q, s, z = zoneAt(s)) {
  const R = CANYON.river
  const d = Math.abs(q - riverAt(s, z)) - R.floor
  return R.depth * (1 - sm(d / R.bank))
}
// Extra height (m) of the cliffs at distance d from the track, arc length s, world position (x, z).
export function wall(d, s, x, z, nz) {
  const W = corridor(s)
  const t = (d - W) / CANYON.wallRise
  if (t <= 0) return 0
  let h = sm(t) * wallHeight(s) * (0.78 + 0.44 * nz) + Math.max(0, d - W - CANYON.wallRise) * 0.35
  // Strata: terraces on the face.
  const u = h / CANYON.terrace
  h = CANYON.terrace * (u - Math.sin(6.2831853 * u) / 6.2831853)
  return h
}
