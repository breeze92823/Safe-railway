import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three'
import { CHARACTER, DISGUISE } from '../config.js'
import { mulberry32 } from '../textures.js'

// Faces from parts, painted once per character:
//   - paintFace: the in-game face into one cell of the face atlas (one canvas,
//     one texture for the whole crowd). Transparent where the skin shows, so the
//     head keeps its instance colour; the head shader maps the front of the
//     sphere onto the passenger's cell (crowd.js). The 3D parts (eyes, nose, ears,
//     hair, beard, hats, disguise parts) sit on top of it.
//   - sketchFace: the same face as a pencil drawing, for the Wanted posters.
// Both use one layout in face units: x, y in -0.5..0.5 across the front of the
// head sphere, +x = the character's LEFT (the viewer's right), +y up.

export const FACE = {
  eyeX: 0.23,
  eyeY: 0.065,
  browY: 0.255,
  noseY: -0.1,
  nostrilY: -0.2,
  mouthY: -0.31,
  chinY: -0.44,
  hairY: 0.36,
  shapes: [
    [1, 1],
    [1.08, 0.95],
    [0.92, 1.08],
    [1.05, 1],
  ], // head scale (x, y) per face shape: oval, round, long, square
  eyes: [
    [1, 1],
    [1, 0.7],
    [1, 0.85],
    [1.12, 1.05],
  ], // eye-white scale: round, narrow, heavy-lidded, wide
  noses: [
    [0.85, 0.8, 0.85, 0],
    [0.9, 1.25, 1, -0.02],
    [1.3, 0.95, 0.95, 0],
    [1, 1.15, 1.35, -0.03],
  ], // nose ball scale (x, y, z) and y shift: button, long, broad, hooked
  ears: [0.8, 1, 1.32],
  // Brows: [arch, outer drop, thickness, inner drop]
  brows: [
    [0.01, 0, 0.045, 0],
    [0.05, -0.02, 0.04, 0],
    [0.02, 0, 0.075, 0],
    [0.03, -0.01, 0.026, 0],
    [0.0, 0.02, 0.052, -0.045],
  ],
}

const K = CHARACTER.colors
const sideX = (s) => (s === 'L' ? 1 : -1) // character's left = +x

function hairlinePath(g, X, Y, c) {
  // Hair above a curved hairline, down the sides to the sideburns.
  const H = c.receding ? 0.43 : c.female ? 0.33 : FACE.hairY
  g.beginPath()
  g.moveTo(...[X(-0.52), Y(0.55)])
  g.lineTo(X(-0.52), Y(0.08))
  g.lineTo(X(-0.43), Y(0.08))
  g.quadraticCurveTo(X(-0.42), Y(H - 0.02), X(-0.22), Y(H + (c.receding ? 0.06 : 0)))
  if (c.receding) {
    g.quadraticCurveTo(X(-0.1), Y(H + 0.1), X(0), Y(H - 0.01)) // widow's peak
    g.quadraticCurveTo(X(0.1), Y(H + 0.1), X(0.22), Y(H + 0.06))
  } else if (c.female) {
    g.quadraticCurveTo(X(-0.06), Y(H + 0.02), X(0), Y(H + 0.07)) // centre parting
    g.quadraticCurveTo(X(0.06), Y(H + 0.02), X(0.22), Y(H))
  } else g.quadraticCurveTo(X(0), Y(H + 0.035), X(0.22), Y(H))
  g.quadraticCurveTo(X(0.42), Y(H - 0.02), X(0.43), Y(0.08))
  g.lineTo(X(0.52), Y(0.08))
  g.lineTo(X(0.52), Y(0.55))
  g.closePath()
  return H
}

function line(g, pts, X, Y) {
  g.beginPath()
  g.moveTo(X(pts[0]), Y(pts[1]))
  if (pts.length === 6) g.quadraticCurveTo(X(pts[2]), Y(pts[3]), X(pts[4]), Y(pts[5]))
  else for (let i = 2; i < pts.length; i += 2) g.lineTo(X(pts[i]), Y(pts[i + 1]))
  g.stroke()
}

function scarPath(at) {
  const s = at.endsWith('L') ? 1 : at.endsWith('R') ? -1 : 0
  if (at.startsWith('eye')) return [s * (FACE.eyeX - 0.03), 0.36, s * (FACE.eyeX + 0.05), -0.13]
  if (at.startsWith('cheek')) return [s * 0.17, -0.07, s * 0.37, -0.21]
  return [-0.07, -0.43, 0.07, -0.39]
}

// --- In-game face (one atlas cell) ----------------------------------------------------
export function paintFace(g, x0, y0, S, c) {
  const f = c.face
  const k = 0.9 * S
  const X = (x) => x0 + S / 2 + x * k
  const Y = (y) => y0 + S / 2 - y * k
  const px = S / 128
  const rand = mulberry32(c.seed ?? 1)
  g.save()
  g.beginPath()
  g.rect(x0, y0, S, S)
  g.clip()
  g.clearRect(x0, y0, S, S)
  g.lineCap = 'round'
  g.lineJoin = 'round'

  // Cheeks: a little warmth; freckles; age spots.
  g.fillStyle = 'rgba(200, 90, 70, 0.10)'
  for (const s of [-1, 1]) {
    g.beginPath()
    g.ellipse(X(s * 0.27), Y(-0.12), 0.09 * k, 0.06 * k, 0, 0, Math.PI * 2)
    g.fill()
  }
  if (f.freckles) {
    g.fillStyle = 'rgba(120, 60, 30, 0.45)'
    for (let i = 0; i < 22; i++) {
      const s = rand() < 0.5 ? -1 : 1
      g.fillRect(X(s * (0.08 + rand() * 0.24)), Y(-0.04 - rand() * 0.14), 1.4 * px, 1.4 * px)
    }
  }
  if (f.age > 0.7) {
    g.fillStyle = 'rgba(110, 70, 40, 0.28)'
    for (let i = 0; i < 6; i++) g.fillRect(X((rand() - 0.5) * 0.7), Y(0.2 + rand() * 0.25), 2.5 * px, 2 * px)
  }

  // Gaunt cheeks on long faces.
  if (f.shape === 2) {
    g.strokeStyle = 'rgba(80, 40, 25, 0.16)'
    g.lineWidth = 0.05 * k
    for (const s of [-1, 1]) line(g, [s * 0.33, -0.08, s * 0.3, -0.22, s * 0.27, -0.34], X, Y)
  }

  // Hair at the hairline (with grey roots when dyed).
  if (!c.bald) {
    g.fillStyle = c.hair
    const H = hairlinePath(g, X, Y, c)
    g.fill()
    if (c.roots) {
      // Clip to the hair and stroke the hairline edge in the true colour.
      g.save()
      g.clip()
      g.strokeStyle = c.roots
      g.lineWidth = DISGUISE.roots * 2 * px
      g.beginPath()
      g.moveTo(X(-0.43), Y(0.08))
      g.quadraticCurveTo(X(-0.42), Y(H - 0.02), X(-0.22), Y(H + (c.receding ? 0.06 : 0)))
      g.quadraticCurveTo(X(0), Y(H + 0.035), X(0.22), Y(H))
      g.quadraticCurveTo(X(0.42), Y(H - 0.02), X(0.43), Y(0.08))
      g.stroke()
      g.restore()
    }
  }

  // Wrinkles.
  const wr = Math.max(0, (f.age - 0.45) * 1.4)
  if (wr > 0) {
    g.strokeStyle = `rgba(70, 35, 20, ${0.35 * wr})`
    g.lineWidth = 1.1 * px
    if (c.bald || c.receding) for (const y of [0.33, 0.38, 0.43]) line(g, [-0.18, y, 0, y + 0.012, 0.18, y], X, Y)
    else line(g, [-0.14, 0.31, 0, 0.32, 0.14, 0.31], X, Y)
    for (const s of [-1, 1]) {
      line(g, [s * 0.36, 0.1, s * 0.41, 0.08], X, Y)
      line(g, [s * 0.36, 0.05, s * 0.41, 0.03], X, Y)
      line(g, [s * 0.09, -0.17, s * 0.15, -0.24, s * 0.15, -0.33], X, Y)
      line(g, [s * 0.15, -0.02, s * 0.23, -0.05, s * 0.31, -0.02], X, Y) // under-eye
    }
  }

  // Brows (the TRUE colour unless dyed with the hair).
  const bv = FACE.brows[f.brows]
  g.strokeStyle = c.browColor
  g.lineWidth = bv[2] * k
  for (const s of [-1, 1]) line(g, [s * 0.1, FACE.browY + bv[3], s * 0.22, FACE.browY + bv[0], s * 0.35, FACE.browY + bv[1]], X, Y)
  // A touch darker than the hair (as brows are), so even fair brows read against the skin.
  g.strokeStyle = 'rgba(40, 22, 12, 0.28)'
  g.lineWidth = bv[2] * k * 0.6
  for (const s of [-1, 1]) line(g, [s * 0.1, FACE.browY + bv[3], s * 0.22, FACE.browY + bv[0], s * 0.35, FACE.browY + bv[1]], X, Y)

  // Lids over the 3D eyes.
  g.strokeStyle = c.female ? 'rgba(20, 12, 10, 0.85)' : 'rgba(60, 32, 22, 0.6)'
  g.lineWidth = (f.eyes === 2 ? 0.045 : c.female ? 0.03 : 0.022) * k
  const ey = FACE.eyeY + (f.eyes === 1 ? 0.07 : f.eyes === 2 ? 0.075 : 0.105)
  for (const s of [-1, 1]) line(g, [s * (FACE.eyeX - 0.13), ey - 0.03, s * FACE.eyeX, ey + 0.035, s * (FACE.eyeX + 0.14), ey - 0.02], X, Y)

  // Nose shading and nostrils.
  g.fillStyle = 'rgba(70, 30, 20, 0.45)'
  for (const s of [-1, 1]) {
    g.beginPath()
    g.ellipse(X(s * (f.nose === 2 ? 0.065 : 0.05)), Y(FACE.nostrilY + FACE.noses[f.nose][3]), 0.022 * k, 0.014 * k, 0, 0, Math.PI * 2)
    g.fill()
  }

  // Stubble (and a shaved lady's shadow).
  if (c.facial === 'stubble' || f.facial === 'stubble') {
    g.fillStyle = f.hair
    g.globalAlpha = 0.35
    for (let i = 0; i < 260; i++) {
      const x = (rand() - 0.5) * 0.78
      const y = -0.14 - rand() * 0.36
      if (Math.abs(x) < 0.13 && y > -0.36 && y < -0.26) continue
      if (x * x / 0.17 + (y + 0.12) * (y + 0.12) / 0.16 > 1) continue
      g.fillRect(X(x), Y(y), 1.2 * px, 1.2 * px)
    }
    g.globalAlpha = 1
  }

  // Mouth.
  const my = FACE.mouthY
  g.strokeStyle = K.lips
  g.fillStyle = K.lips
  g.lineWidth = 0.03 * k
  switch (f.mouth) {
    case 0:
      line(g, [-0.1, my, 0, my - 0.005, 0.1, my], X, Y)
      break
    case 1:
      g.beginPath()
      g.ellipse(X(0), Y(my - 0.015), 0.11 * k, 0.035 * k, 0, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = 'rgba(60, 20, 15, 0.7)'
      g.lineWidth = 0.014 * k
      line(g, [-0.1, my, 0, my - 0.012, 0.1, my], X, Y)
      break
    case 2:
      line(g, [-0.11, my - 0.035, 0, my + 0.01, 0.11, my - 0.035], X, Y)
      break
    case 3:
      line(g, [-0.1, my - 0.01, 0.02, my - 0.01, 0.12, my + 0.035], X, Y)
      break
    default:
      line(g, [-0.15, my + 0.02, 0, my - 0.03, 0.15, my + 0.02], X, Y)
  }

  // Scar: pale line with dark stitches.
  if (f.scar) {
    const [ax, ay, bx, by] = scarPath(f.scar)
    g.strokeStyle = K.scar
    g.lineWidth = 0.028 * k
    line(g, [ax, ay, bx, by], X, Y)
    g.strokeStyle = K.scarDark
    g.lineWidth = 0.012 * k
    const len = Math.hypot(bx - ax, by - ay)
    const nx = -(by - ay) / len
    const ny = (bx - ax) / len
    for (let t = 0.12; t < 1; t += 0.2) {
      const x = ax + (bx - ax) * t
      const y = ay + (by - ay) * t
      line(g, [x - nx * 0.03, y - ny * 0.03, x + nx * 0.03, y + ny * 0.03], X, Y)
    }
  }
  g.restore()
}

// --- Pencil sketch for the posters ----------------------------------------------------
// Draws the TRUE face (no disguise, no hat) centred at (cx, cy), W px across the face.
export function sketchFace(g, c, cx, cy, W, pencil) {
  const f = c.face
  const rand = mulberry32((c.seed ?? 1) + 77)
  const [shx, shy] = FACE.shapes[f.shape]
  const AY = 1.15 // the head is taller than wide
  const X = (x) => cx + x * W * shx
  const Y = (y) => cy - y * W * AY * shy
  const j = () => (rand() - 0.5) * W * 0.012
  g.save()
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.strokeStyle = pencil
  g.fillStyle = pencil

  // A stroke drawn twice with a little wobble (reads as pencil).
  function stroke(pts, w, passes = 2, alpha = 1) {
    g.globalAlpha = alpha
    g.lineWidth = w
    for (let p = 0; p < passes; p++) {
      g.beginPath()
      g.moveTo(X(pts[0]) + j(), Y(pts[1]) + j())
      if (pts.length === 6) g.quadraticCurveTo(X(pts[2]) + j(), Y(pts[3]) + j(), X(pts[4]) + j(), Y(pts[5]) + j())
      else for (let i = 2; i < pts.length; i += 2) g.lineTo(X(pts[i]) + j(), Y(pts[i + 1]) + j())
      g.stroke()
    }
    g.globalAlpha = 1
  }
  // Diagonal hatching inside the current path.
  function hatch(spacing, alpha, angle = 1) {
    g.save()
    g.clip()
    g.globalAlpha = alpha
    g.lineWidth = W * 0.006
    const span = W * 1.6
    for (let d = -span; d < span; d += spacing) {
      g.beginPath()
      g.moveTo(cx - span + d + j(), cy - span * angle)
      g.lineTo(cx + span + d + j(), cy + span * angle)
      g.stroke()
    }
    g.restore()
    g.globalAlpha = 1
  }
  const P = (x, y) => [X(x), Y(y)]

  // Neck and shoulders.
  stroke([-0.2, -0.42, -0.21, -0.68], W * 0.01)
  stroke([0.2, -0.42, 0.21, -0.68], W * 0.01)
  stroke([-0.21, -0.66, -0.55, -0.74, -0.85, -0.85], W * 0.012)
  stroke([0.21, -0.66, 0.55, -0.74, 0.85, -0.85], W * 0.012)
  stroke([-0.17, -0.66, 0, -0.85, 0.17, -0.66], W * 0.009) // collar
  if (f.tattoo?.at === 'neck') {
    // A little coiled motif on the side of the neck.
    g.lineWidth = W * 0.008
    g.beginPath()
    g.arc(X(-0.12), Y(-0.56), W * 0.03, 0, Math.PI * 1.6)
    g.stroke()
    stroke([-0.1, -0.59, -0.06, -0.62, -0.08, -0.66], W * 0.008, 1)
  }

  // Head outline (square jaw for shape 3).
  g.lineWidth = W * 0.012
  for (let p = 0; p < 2; p++) {
    g.beginPath()
    if (f.shape === 3) {
      g.moveTo(...P(-0.5, 0.1))
      g.bezierCurveTo(...P(-0.52, 0.6), ...P(0.52, 0.6), ...P(0.5, 0.1))
      g.lineTo(...P(0.46, -0.3))
      g.quadraticCurveTo(...P(0.4, -0.48), ...P(0, -0.5))
      g.quadraticCurveTo(...P(-0.4, -0.48), ...P(-0.46, -0.3))
      g.closePath()
    } else g.ellipse(cx + j(), cy + j(), W * 0.5 * shx, W * 0.5 * AY * shy, 0, 0, Math.PI * 2)
    g.stroke()
  }
  // Shading down one side of the face.
  g.beginPath()
  g.ellipse(cx + W * 0.24 * shx, cy, W * 0.2 * shx, W * 0.5 * AY * shy, 0, -Math.PI / 2, Math.PI / 2)
  hatch(W * 0.035, 0.18)

  // Ears.
  const es = FACE.ears[f.ears]
  for (const s of [-1, 1]) {
    g.lineWidth = W * 0.01
    g.beginPath()
    g.ellipse(X(s * 0.53), Y(0.05), W * 0.06 * es, W * 0.12 * es, 0, 0, Math.PI * 2)
    g.stroke()
  }

  // Hair (or a bald dome with a shine).
  if (f.style !== 'bald') {
    const H = f.style === 'receding' ? 0.43 : f.style === 'bun' ? 0.33 : FACE.hairY
    g.beginPath()
    g.moveTo(...P(-0.5, 0.05))
    g.bezierCurveTo(...P(-0.62, 0.72), ...P(0.62, 0.72), ...P(0.5, 0.05))
    g.lineTo(...P(0.42, 0.06))
    g.quadraticCurveTo(...P(0.42, H), ...P(0.15, H + (f.style === 'receding' ? 0.07 : 0)))
    g.quadraticCurveTo(...P(0, H + 0.04), ...P(-0.15, H + (f.style === 'receding' ? 0.07 : 0)))
    g.quadraticCurveTo(...P(-0.42, H), ...P(-0.42, 0.06))
    g.closePath()
    const dark = ['black', 'dark', 'brown'].includes(f.hairName)
    const light = ['white', 'fair'].includes(f.hairName)
    g.lineWidth = W * 0.012
    g.stroke()
    hatch(W * (dark ? 0.016 : light ? 0.05 : 0.028), dark ? 0.75 : light ? 0.35 : 0.55)
    if (f.style === 'bun') {
      g.beginPath()
      g.ellipse(X(0), Y(0.6), W * 0.16, W * 0.1, 0, 0, Math.PI * 2)
      g.stroke()
      hatch(W * 0.03, 0.45)
    }
  } else {
    stroke([-0.2, 0.47, -0.1, 0.52, 0.02, 0.53], W * 0.008, 1, 0.6)
    stroke([0.12, 0.5, 0.2, 0.47], W * 0.008, 1, 0.6)
  }

  // Brows.
  const bv = FACE.brows[f.brows]
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) stroke([s * 0.1, FACE.browY + bv[3] + (k - 1) * bv[2] * 0.3, s * 0.22, FACE.browY + bv[0], s * 0.35, FACE.browY + bv[1]], W * bv[2] * 0.45, 1, 0.85)
  }
  // Eyes: almond, iris, lid.
  const [ex, ey] = FACE.eyes[f.eyes]
  for (const s of [-1, 1]) {
    const x = s * FACE.eyeX
    const h = 0.06 * ey
    const w = 0.12 * ex
    stroke([x - w, FACE.eyeY, x, FACE.eyeY + h * 1.6, x + w, FACE.eyeY], W * 0.011)
    stroke([x - w, FACE.eyeY, x, FACE.eyeY - h * 1.1, x + w, FACE.eyeY], W * 0.008)
    g.beginPath()
    g.arc(X(x), Y(FACE.eyeY + 0.005), W * 0.033 * Math.min(1, ey + 0.1), 0, Math.PI * 2)
    g.fill()
    if (f.eyes === 2) stroke([x - w, FACE.eyeY + 0.03, x, FACE.eyeY + h * 1.9, x + w, FACE.eyeY + 0.02], W * 0.014)
    if (f.age > 0.5) stroke([x - w * 0.8, FACE.eyeY - 0.07, x, FACE.eyeY - 0.1, x + w * 0.8, FACE.eyeY - 0.07], W * 0.006, 1, 0.6)
  }
  // Nose.
  const nv = FACE.noses[f.nose]
  const ny = FACE.nostrilY + nv[3]
  stroke([0.05, 0.12, 0.08 * nv[0], -0.02, 0.07 * nv[0] + (f.nose === 3 ? 0.04 : 0), ny + 0.02], W * 0.009)
  stroke([-0.08 * nv[0], ny + 0.02, -0.05, ny - 0.02, 0, ny - 0.01], W * 0.01)
  stroke([0.08 * nv[0], ny + 0.02, 0.05, ny - 0.02, 0, ny - 0.01], W * 0.01)
  if (f.nose === 3) stroke([0.02, 0.05, 0.1, -0.08, 0.06, ny], W * 0.01) // the hook

  // Mouth (a grin showing the gold tooth if there is one).
  const my = FACE.mouthY
  if (f.goldTooth) {
    stroke([-0.13, my + 0.01, 0, my - 0.06, 0.13, my + 0.01], W * 0.011)
    stroke([-0.13, my + 0.01, 0, my + 0.025, 0.13, my + 0.01], W * 0.009)
    g.lineWidth = W * 0.008
    g.strokeRect(X(0.025), Y(my + 0.02), W * 0.045, W * 0.05)
    g.beginPath()
    g.rect(X(0.025), Y(my + 0.02), W * 0.045, W * 0.05)
    hatch(W * 0.01, 0.6, -1)
  } else {
    const M = [
      [-0.1, my, 0, my - 0.005, 0.1, my],
      [-0.1, my, 0, my - 0.012, 0.1, my],
      [-0.11, my - 0.035, 0, my + 0.01, 0.11, my - 0.035],
      [-0.1, my - 0.01, 0.02, my - 0.01, 0.12, my + 0.035],
      [-0.15, my + 0.02, 0, my - 0.03, 0.15, my + 0.02],
    ][f.mouth]
    stroke(M, W * 0.012)
    if (f.mouth === 1) stroke([-0.08, my - 0.04, 0, my - 0.06, 0.08, my - 0.04], W * 0.008, 1, 0.7)
  }

  // Facial hair.
  if (f.facial === 'moustache' || f.facial === 'chops' || f.facial === 'beard') {
    g.beginPath()
    g.moveTo(...P(-0.15, my + 0.02))
    g.quadraticCurveTo(...P(0, my + 0.12), ...P(0.15, my + 0.02))
    g.quadraticCurveTo(...P(0, my + 0.06), ...P(-0.15, my + 0.02))
    g.stroke()
    hatch(W * 0.014, 0.7)
  }
  if (f.facial === 'chops') {
    for (const s of [-1, 1]) {
      g.beginPath()
      g.moveTo(...P(s * 0.42, 0.12))
      g.lineTo(...P(s * 0.46, -0.2))
      g.quadraticCurveTo(...P(s * 0.3, -0.3), ...P(s * 0.17, my + 0.02))
      g.lineTo(...P(s * 0.34, 0.1))
      g.closePath()
      g.stroke()
      hatch(W * 0.016, 0.6)
    }
  }
  if (f.facial === 'beard') {
    g.beginPath()
    g.moveTo(...P(-0.45, 0.0))
    g.quadraticCurveTo(...P(-0.45, -0.62), ...P(0, -0.66))
    g.quadraticCurveTo(...P(0.45, -0.62), ...P(0.45, 0.0))
    g.quadraticCurveTo(...P(0.3, -0.2), ...P(0.12, my - 0.06))
    g.quadraticCurveTo(...P(0, my - 0.09), ...P(-0.12, my - 0.06))
    g.quadraticCurveTo(...P(-0.3, -0.2), ...P(-0.45, 0.0))
    g.closePath()
    g.stroke()
    hatch(W * 0.016, 0.65)
  }
  if (f.facial === 'stubble') {
    g.globalAlpha = 0.5
    for (let i = 0; i < 160; i++) {
      const x = (rand() - 0.5) * 0.8
      const y = -0.12 - rand() * 0.36
      if (Math.abs(x) < 0.14 && y > -0.36 && y < -0.26) continue
      if (x * x / 0.17 + (y + 0.12) * (y + 0.12) / 0.16 > 1) continue
      g.fillRect(X(x), Y(y), W * 0.006, W * 0.006)
    }
    g.globalAlpha = 1
  }

  // Marks.
  if (f.scar) {
    const [ax, ay, bx, by] = scarPath(f.scar)
    stroke([ax, ay, bx, by], W * 0.012)
    const len = Math.hypot(bx - ax, by - ay)
    const nx = -(by - ay) / len
    const nyy = (bx - ax) / len
    for (let t = 0.12; t < 1; t += 0.2) {
      const x = ax + (bx - ax) * t
      const y = ay + (by - ay) * t
      stroke([x - nx * 0.035, y - nyy * 0.035, x + nx * 0.035, y + nyy * 0.035], W * 0.008, 1)
    }
  }
  if (f.freckles) for (let i = 0; i < 24; i++) g.fillRect(X((rand() < 0.5 ? -1 : 1) * (0.08 + rand() * 0.24)), Y(-0.04 - rand() * 0.14), W * 0.007, W * 0.007)
  if (f.age > 0.5) {
    for (const y of [0.33, 0.38]) if (f.style === 'bald' || f.style === 'receding') stroke([-0.16, y, 0, y + 0.012, 0.16, y], W * 0.006, 1, 0.6)
    for (const s of [-1, 1]) stroke([s * 0.1, -0.17, s * 0.16, -0.24, s * 0.16, -0.33], W * 0.007, 1, 0.6)
  }
  g.restore()
}

// --- The face atlas ----------------------------------------------------------------------
export function createFaceAtlas(max) {
  const { cols, cell } = CHARACTER.atlas
  const rows = Math.ceil(max / cols)
  const canvas = document.createElement('canvas')
  canvas.width = cols * cell
  canvas.height = rows * cell
  const g = canvas.getContext('2d')
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.premultiplyAlpha = true
  texture.generateMipmaps = true
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.anisotropy = 2
  // Cell origin (uv of its bottom-left corner) per passenger slot.
  const cells = new Float32Array(max * 2)
  for (let i = 0; i < max; i++) {
    cells[i * 2] = (i % cols) / cols
    cells[i * 2 + 1] = 1 - (Math.floor(i / cols) + 1) / rows
  }
  let dirty = false
  return {
    texture,
    canvas,
    cells,
    cellSize: [1 / cols, 1 / rows],
    paint(i, c) {
      paintFace(g, (i % cols) * cell, Math.floor(i / cols) * cell, cell, c)
      dirty = true
    },
    // One upload for every face painted since the last frame.
    flush() {
      if (!dirty) return
      dirty = false
      texture.needsUpdate = true
    },
  }
}
