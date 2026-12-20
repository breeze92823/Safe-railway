import { INSPECTION, STATION, WANTED } from '../config.js'
import { mulberry32 } from '../textures.js'
import { Kit } from './kit.js'
import { PROPS, SPOTS, lookFor } from './looks.js'

// The station built in station space (see STATION in config.js): one
// vertex-coloured kit for everything static (platform, building, porch,
// benches, lamp posts, crates, the stop posts and the water tower), one for
// the lamp glass (glows at night) and one for the two name boards (textured).
// Colliders are listed beside the parts as boxes in station space
// { u, v, y, hu, hv, hy } (centre and half sizes, axis-aligned in station space).
// The spout arm and its chain move, so tower.js builds those.

const P = STATION.platform
const B = STATION.building
const T = STATION.tower

export function buildStation(towerU, look = lookFor('')) {
  const C = { ...STATION.colors, ...look.colors } // this station's palette (station/looks.js)
  const kit = new Kit()
  const glass = new Kit()
  const signs = new Kit()
  const solids = []
  const rand = mulberry32(77)
  const top = P.top
  const solid = (u0, u1, v0, v1, y0, y1) => solids.push({ u: (u0 + u1) / 2, v: (v0 + v1) / 2, y: (y0 + y1) / 2, hu: Math.abs(u1 - u0) / 2, hv: Math.abs(v1 - v0) / 2, hy: Math.abs(y1 - y0) / 2 })
  // kit.span(x = v, y, z = u)
  const span = (k, u0, u1, v0, v1, y0, y1, color) => k.span(v0, v1, y0, y1, u0, u1, color)
  const box = (k, u, v, y, du, dv, dy, color, rx = 0, ry = 0, rz = 0) => k.box(v, y, u, dv, dy, du, color, rx, ry, rz)

  // --- Platform: planks across the line, a dark skirt, a painted edge, steps at both ends ---
  span(kit, P.u0, P.u1, P.v0 + 0.05, P.v1, -0.4, top - 0.06, C.plankDark)
  for (let u = P.u0; u < P.u1 - 0.01; u += 0.26) {
    const shade = rand() < 0.5 ? C.plank : rand() < 0.5 ? C.plankDark : C.plank
    span(kit, u + 0.01, Math.min(P.u1, u + 0.25), P.v0, P.v1, top - 0.07, top - (rand() < 0.15 ? 0.012 : 0), shade)
  }
  span(kit, P.u0, P.u1, P.v0, P.v0 + 0.22, top, top + 0.008, C.edge)
  span(kit, P.u0, P.u1, P.v0 - 0.04, P.v0 + 0.04, -0.35, top - 0.04, C.wallDark) // fascia toward the rails
  for (let u = P.u0 + 1; u < P.u1; u += 3) span(kit, u - 0.1, u + 0.1, P.v0 - 0.06, P.v0, -0.35, top - 0.08, C.plankDark) // posts under it
  solid(P.u0, P.u1, P.v0, P.v1, -0.6, top)
  for (const [end, dir] of [[P.u0, -1], [P.u1, 1]]) {
    for (let k = 1; k <= 2; k++) {
      const y = top - k * 0.15
      span(kit, end + dir * (k - 1) * 0.45, end + dir * k * 0.45, P.v0 + 0.3, P.v1 - 0.3, -0.3, y, k === 1 ? C.plank : C.plankDark)
    }
  }

  // --- Building: board-and-batten walls, a door, windows, a gabled roof ---
  const wTop = top + B.wall
  span(kit, B.u0, B.u1, B.v0, B.v1, -0.5, wTop, C.wall)
  solid(B.u0, B.u1, B.v0, B.v1, -0.5, B.roof + top)
  for (let u = B.u0 + 0.3; u < B.u1; u += 0.55) span(kit, u - 0.035, u + 0.035, B.v0 - 0.04, B.v0, top, wTop, C.wallDark)
  for (const u of [B.u0, B.u1]) for (const v of [B.v0, B.v1]) span(kit, u - 0.08, u + 0.08, v - 0.08, v + 0.08, top - 0.1, wTop, C.trim) // corner boards
  for (const u of [B.u0, B.u1]) for (let v = B.v0 + 0.5; v < B.v1 - 0.2; v += 0.55) span(kit, u - 0.035, u + 0.035, v - 0.035, v + 0.035, top, wTop, C.wallDark) // battens on the ends
  span(kit, B.u0, B.u1, B.v0 - 0.06, B.v0, top, top + 0.25, C.wallDark) // skirting
  // Door (dark opening with a frame and a transom).
  const dU = B.door
  span(kit, dU - 0.62, dU + 0.62, B.v0 - 0.02, B.v0 + 0.25, top, top + 2.3, C.door)
  for (const s of [-1, 1]) span(kit, dU + s * 0.62 - 0.08, dU + s * 0.62 + 0.08, B.v0 - 0.08, B.v0, top, top + 2.45, C.trim)
  span(kit, dU - 0.72, dU + 0.72, B.v0 - 0.08, B.v0, top + 2.3, top + 2.48, C.trim)
  // Windows: ticket window beside the door, two more along the wall.
  for (const [u, w] of [[dU - 2.3, 1.1], [dU + 2.2, 0.9], [B.u0 + 1.5, 1.0], [B.u1 - 1.5, 1.0]]) {
    span(kit, u - w / 2, u + w / 2, B.v0 - 0.03, B.v0 + 0.05, top + 0.95, top + 2.15, C.window)
    span(kit, u - w / 2 - 0.08, u + w / 2 + 0.08, B.v0 - 0.08, B.v0, top + 0.87, top + 0.95, C.trim)
    span(kit, u - w / 2 - 0.08, u + w / 2 + 0.08, B.v0 - 0.08, B.v0, top + 2.15, top + 2.23, C.trim)
    span(kit, u - 0.03, u + 0.03, B.v0 - 0.06, B.v0, top + 0.95, top + 2.15, C.trim)
    span(kit, u - w / 2, u + w / 2, B.v0 - 0.06, B.v0, top + 1.53, top + 1.58, C.trim)
  }
  span(kit, dU - 2.9, dU - 1.7, B.v0 - 0.35, B.v0, top + 0.92, top + 0.98, C.bench) // ticket counter
  // Gabled roof along the line, ridge over the middle of the building.
  const ridgeV = (B.v0 + B.v1) / 2
  const halfW = (B.v1 - B.v0) / 2 + 0.45
  const rise = B.roof - B.wall
  const slope = Math.atan2(rise, halfW)
  const slab = Math.hypot(halfW, rise)
  for (const s of [-1, 1]) {
    box(kit, (B.u0 + B.u1) / 2, ridgeV + s * halfW / 2, wTop + rise / 2 + 0.06, B.u1 - B.u0 + 0.7, slab + 0.05, 0.14, C.roof, 0, 0, -s * slope)
  }
  box(kit, (B.u0 + B.u1) / 2, ridgeV, wTop + rise + 0.1, B.u1 - B.u0 + 0.75, 0.22, 0.12, C.roofDark)
  // Gable ends: triangles of wall up to the ridge, a trim board along their edges.
  for (const [u0, u1] of [[B.u0, B.u0 + 0.1], [B.u1 - 0.1, B.u1]]) kit.prism([[B.v0, wTop], [B.v1, wTop], [ridgeV, wTop + rise]], u0, u1, C.wall)
  // Chimney and stovepipe.
  span(kit, B.u1 - 2.2, B.u1 - 1.6, ridgeV + 0.6, ridgeV + 1.2, wTop + 0.6, wTop + rise + 1.0, C.wallDark)

  // --- Porch: posts at the platform edge side, a shallow roof, the hanging name board ---
  const pv = STATION.porch.v
  const pH = top + STATION.porch.height
  for (const u of [B.u0, B.u0 + (B.u1 - B.u0) / 3, B.u0 + (2 * (B.u1 - B.u0)) / 3, B.u1]) {
    span(kit, u - 0.08, u + 0.08, pv - 0.08, pv + 0.08, top, pH, C.trim)
    solid(u - 0.1, u + 0.1, pv - 0.1, pv + 0.1, top, pH)
  }
  const pSlope = Math.atan2(0.35, B.v0 - pv)
  box(kit, (B.u0 + B.u1) / 2, (pv + B.v0) / 2 - 0.1, pH + 0.2, B.u1 - B.u0 + 0.6, B.v0 - pv + 0.6, 0.1, C.roof, 0, 0, pSlope)
  span(kit, B.u0 - 0.3, B.u1 + 0.3, pv - 0.32, pv - 0.22, pH - 0.12, pH + 0.08, C.trim) // fascia
  // Name board hanging from the fascia (both faces textured; built in the sign kit).
  const sU = (B.u0 + B.u1) / 2
  for (const s of [-0.95, 0.95]) span(kit, sU + s - 0.015, sU + s + 0.015, pv - 0.28, pv - 0.26, pH - 0.6, pH - 0.12, C.iron)
  box(signs, sU, pv - 0.27, pH - 0.8, 2.5, 0.06, 0.5, '#ffffff')

  // --- Benches (seat, back, legs), backs toward the building ---
  const bv = STATION.benchV
  for (const u of STATION.benches) {
    const seat = top + 0.45
    span(kit, u - 0.9, u + 0.9, bv - 0.25, bv + 0.2, seat - 0.06, seat, C.bench)
    span(kit, u - 0.9, u + 0.9, bv + 0.2, bv + 0.26, seat + 0.05, seat + 0.55, C.bench)
    for (const du of [-0.8, 0.8]) {
      span(kit, u + du - 0.05, u + du + 0.05, bv - 0.22, bv + 0.24, top, seat - 0.06, C.iron)
      span(kit, u + du - 0.04, u + du + 0.04, bv + 0.2, bv + 0.26, seat, seat + 0.5, C.iron)
    }
    solid(u - 0.92, u + 0.92, bv - 0.27, bv + 0.28, top, seat)
  }

  // --- Lamp posts with a lantern on an arm (glass glows at night) ---
  const lampAt = (u, v, y, arm) => {
    const g = 0.17
    span(kit, u - g, u + g, v - arm - g, v - arm + g, y - 0.02, y + 0.02, C.iron)
    span(kit, u - g, u + g, v - arm - g, v - arm + g, y - 0.46, y - 0.42, C.iron)
    span(kit, u - 0.03, u + 0.03, v - arm - 0.03, v - arm + 0.03, y, y + 0.22, C.iron)
    span(glass, u - g + 0.02, u + g - 0.02, v - arm - g + 0.02, v - arm + g - 0.02, y - 0.42, y - 0.02, C.lampGlass)
  }
  for (const u of STATION.lamps) {
    const v = bv + 0.35
    span(kit, u - 0.07, u + 0.07, v - 0.07, v + 0.07, top, top + 3.3, C.iron)
    span(kit, u - 0.15, u + 0.15, v - 0.15, v + 0.15, top, top + 0.25, C.iron)
    span(kit, u - 0.035, u + 0.035, v - 0.55, v, top + 3.25, top + 3.32, C.iron)
    lampAt(u, v, top + 3.2, 0.5)
    solid(u - 0.12, u + 0.12, v - 0.12, v + 0.12, top, top + 3.3)
  }
  for (const u of [dU - 1.05, dU + 1.05]) {
    span(kit, u - 0.03, u + 0.03, B.v0 - 0.3, B.v0, top + 2.62, top + 2.67, C.iron)
    lampAt(u, B.v0, top + 2.6, 0.3)
  }

  // --- Clutter: crates, barrels, milk cans, a hitching rail behind the end of the platform ---
  const crate = (u, v, y, s) => {
    span(kit, u - s, u + s, v - s, v + s, y, y + s * 2, C.crate)
    span(kit, u - s - 0.01, u + s + 0.01, v - s - 0.01, v + s + 0.01, y + s * 0.9, y + s * 1.1, C.plankDark)
  }
  crate(B.u0 - 1.6, B.v0 - 0.6, top, 0.38)
  crate(B.u0 - 1.5, B.v0 - 0.62, top + 0.76, 0.3)
  crate(B.u0 - 2.5, B.v0 - 0.4, top, 0.32)
  solid(B.u0 - 2.9, B.u0 - 1.1, B.v0 - 1.0, B.v0, top, top + 1.3)
  for (const [u, v] of [[B.u1 + 1.6, B.v0 - 0.5], [B.u1 + 2.4, B.v0 - 0.7]]) {
    kit.cyl(v, top + 0.45, u, 0.34, 0.9, C.barrel, 10)
    for (const y of [0.15, 0.75]) kit.cyl(v, top + y, u, 0.36, 0.06, C.hoop, 10)
    solid(u - 0.36, u + 0.36, v - 0.36, v + 0.36, top, top + 0.9)
  }
  for (const [u, v] of [[P.u0 + 2.2, P.v1 - 0.4], [P.u0 + 2.7, P.v1 - 0.5], [P.u0 + 2.45, P.v1 - 0.9]]) {
    kit.cyl(v, top + 0.33, u, 0.17, 0.62, C.can, 8)
    kit.cyl(v, top + 0.7, u, 0.1, 0.14, C.can, 8)
  }
  solid(P.u0 + 1.9, P.u0 + 3.0, P.v1 - 1.15, P.v1 - 0.2, top, top + 0.75)
  // Hitching rail on the sand behind the platform.
  for (const u of [P.u0 + 5, P.u0 + 8]) span(kit, u - 0.06, u + 0.06, P.v1 + 1.4, P.v1 + 1.52, -0.2, 1.05, C.leg)
  span(kit, P.u0 + 4.8, P.u0 + 8.2, P.v1 + 1.4, P.v1 + 1.52, 0.95, 1.07, C.leg)

  // --- This station's own props (two, behind the platform; the same merged mesh) ---
  look.props.forEach((name, i) => PROPS[name]?.({ kit, span, box, solid, top, C }, SPOTS[i % SPOTS.length][0], SPOTS[i % SPOTS.length][1]))

  // --- Wanted board: two posts and a dark backing facing the track (the poster face
  // is a textured plane drawn by station/wanted.js just in front of the backing) ---
  {
    const W = WANTED
    const hw = W.width / 2 + 0.12
    const y0 = top + W.y - 0.1
    const y1 = top + W.y + W.height + 0.12
    for (const s of [-1, 1]) {
      span(kit, W.u + s * hw - 0.07, W.u + s * hw + 0.07, W.v - 0.07, W.v + 0.07, top - 0.1, y1 + 0.22, C.leg)
      solid(W.u + s * hw - 0.09, W.u + s * hw + 0.09, W.v - 0.09, W.v + 0.09, top, y1 + 0.2)
    }
    span(kit, W.u - hw, W.u + hw, W.v - 0.03, W.v + 0.04, y0, y1, C.roofDark) // backing
    span(kit, W.u - hw - 0.1, W.u + hw + 0.1, W.v - 0.2, W.v + 0.06, y1 + 0.02, y1 + 0.1, C.roof) // little roof
    span(kit, W.u - hw, W.u + hw, W.v - 0.09, W.v - 0.02, y0 - 0.06, y0, C.trim) // ledge
  }

  // --- Inspection post (Phase 6): the baggage table beside the spot, and the railway
  // notice (the line's stamp and next stops; its face is drawn by inspect/notice.js) ---
  {
    const t = INSPECTION.table
    const y = top + t.h
    span(kit, t.u - t.w / 2, t.u + t.w / 2, t.v - t.d / 2, t.v + t.d / 2, y - 0.05, y, C.bench)
    span(kit, t.u - t.w / 2 + 0.04, t.u + t.w / 2 - 0.04, t.v - t.d / 2 + 0.04, t.v + t.d / 2 - 0.04, y - 0.13, y - 0.05, C.plankDark) // apron
    for (const su of [-1, 1]) for (const sv of [-1, 1]) span(kit, t.u + su * (t.w / 2 - 0.07) - 0.035, t.u + su * (t.w / 2 - 0.07) + 0.035, t.v + sv * (t.d / 2 - 0.06) - 0.035, t.v + sv * (t.d / 2 - 0.06) + 0.035, top, y - 0.05, C.plankDark)
    solid(t.u - t.w / 2, t.u + t.w / 2, t.v - t.d / 2, t.v + t.d / 2, top, y)
    const N = INSPECTION.notice
    const hw = N.width / 2 + 0.1
    const y0 = top + N.y - 0.08
    const y1 = top + N.y + N.height + 0.1
    for (const s of [-1, 1]) {
      span(kit, N.u + s * hw - 0.06, N.u + s * hw + 0.06, N.v - 0.06, N.v + 0.06, top - 0.1, y1 + 0.2, C.leg)
      solid(N.u + s * hw - 0.08, N.u + s * hw + 0.08, N.v - 0.08, N.v + 0.08, top, y1 + 0.2)
    }
    span(kit, N.u - hw, N.u + hw, N.v - 0.03, N.v + 0.04, y0, y1, C.roofDark)
    span(kit, N.u - hw - 0.08, N.u + hw + 0.08, N.v - 0.18, N.v + 0.06, y1 + 0.02, y1 + 0.09, C.roof)
  }

  // --- The board at the head of the platform, facing the arriving train ---
  const hU = P.u1 + 3
  const hV = (P.v0 + P.v1) / 2 + 0.3
  for (const s of [-1.2, 1.2]) {
    span(kit, hU - 0.07, hU + 0.07, hV + s - 0.07, hV + s + 0.07, -0.3, 3.1, C.leg)
    solid(hU - 0.1, hU + 0.1, hV + s - 0.1, hV + s + 0.1, -0.3, 3.1)
  }
  box(signs, hU - 0.1, hV, 2.75, 0.06, 2.6, 0.55, '#ffffff', 0, Math.PI / 2, 0)

  // --- Smooth Stop posts, right of the line at the ends of the stop window ---
  for (const u of [-STATION.window, STATION.window]) {
    const v = STATION.posts.v
    for (let k = 0; k < 6; k++) span(kit, u - 0.1, u + 0.1, v - 0.1, v + 0.1, -0.2 + k * 0.5, 0.3 + k * 0.5, k % 2 ? C.postB : C.postA)
    span(kit, u - 0.04, u + 0.04, v - 0.45, v + 0.45, 2.8, 3.2, C.postA)
    solid(u - 0.12, u + 0.12, v - 0.12, v + 0.12, -0.2, 3)
  }

  // --- Water tower, right of the line beside the tender's hatch ---
  const tv = T.v
  const tu = towerU
  const L = T.legs
  for (const du of [-1.25, 1.25]) {
    for (const dv of [-1.25, 1.25]) {
      kit.beam(tv + dv * 1.12, -0.3, tu + du * 1.12, tv + dv, L, tu + du, 0.26, C.leg)
      solid(tu + du * 1.06 - 0.16, tu + du * 1.06 + 0.16, tv + dv * 1.06 - 0.16, tv + dv * 1.06 + 0.16, -0.3, L)
    }
  }
  // Cross braces on each face.
  for (const [a, b] of [[[-1.25, -1.25], [1.25, -1.25]], [[-1.25, 1.25], [1.25, 1.25]], [[-1.25, -1.25], [-1.25, 1.25]], [[1.25, -1.25], [1.25, 1.25]]]) {
    kit.beam(tv + a[1] * 1.1, 0.5, tu + a[0] * 1.1, tv + b[1] * 1.03, L - 0.4, tu + b[0] * 1.03, 0.1, C.leg)
    kit.beam(tv + b[1] * 1.1, 0.5, tu + b[0] * 1.1, tv + a[1] * 1.03, L - 0.4, tu + a[0] * 1.03, 0.1, C.leg)
  }
  span(kit, tu - 1.6, tu + 1.6, tv - 1.6, tv + 1.6, L, L + 0.2, C.plankDark) // deck
  kit.cyl(tv, L + 0.2 + T.tankH / 2, tu, T.tankR, T.tankH, C.tank, 16)
  for (const f of [0.12, 0.5, 0.88]) kit.cyl(tv, L + 0.2 + T.tankH * f, tu, T.tankR + 0.03, 0.08, C.tankBand, 16)
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2
    kit.box(tv + Math.cos(a) * (T.tankR + 0.005), L + 0.2 + T.tankH / 2, tu + Math.sin(a) * (T.tankR + 0.005), 0.04, T.tankH - 0.05, 0.05, C.tankBand, 0, -a, 0)
  }
  kit.cone(tv, L + 0.2 + T.tankH + 0.5, tu, T.tankR + 0.2, 1.0, C.roof, 16)
  kit.cyl(tv, L + 0.2 + T.tankH + 1.1, tu, 0.08, 0.3, C.iron, 6)
  // Outlet and the pivot bracket the spout hangs from, toward the line.
  const pv2 = T.pivot.v
  const py = T.pivot.y
  span(kit, tu - 0.22, tu + 0.22, tv + T.tankR - 0.2, pv2 + 0.05, py - 0.22, py + 0.22, C.iron)
  span(kit, tu - 0.3, tu - 0.22, pv2 - 0.15, pv2 + 0.2, py - 0.3, py + 0.3, C.iron)
  span(kit, tu + 0.22, tu + 0.3, pv2 - 0.15, pv2 + 0.2, py - 0.3, py + 0.3, C.iron)
  // Chain pulley under the bracket.
  span(kit, tu - 0.05, tu + 0.05, pv2 + 0.1, pv2 + 0.25, py - 0.62, py - 0.25, C.iron)
  // Ladder on the far side.
  const lv = tv - T.tankR - 0.15
  for (const du of [-0.22, 0.22]) span(kit, tu + du - 0.03, tu + du + 0.03, lv - 0.03, lv + 0.03, 0, L + 0.2 + T.tankH, C.iron)
  for (let y = 0.4; y < L + T.tankH; y += 0.35) span(kit, tu - 0.22, tu + 0.22, lv - 0.02, lv + 0.02, y, y + 0.04, C.iron)

  return { geometry: kit.merge(), glass: glass.merge(), signs: signs.merge(), solids }
}
