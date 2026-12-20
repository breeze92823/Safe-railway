import { Euler, Matrix4 } from 'three'
import { CHARACTER, DISGUISE } from '../config.js'
const BD = CHARACTER.body
import { FACE } from './faces.js'

// The rigid parts a character (character.js) is drawn with: chunky cartoon cowboys
// (big round heads, heavy-lidded eyes, bold brows, big noses, mitten hands, plaid
// shirts under vests, big boots and hats). Parts hang off bones (rig.js) and are
// drawn by the crowd's five instanced meshes (crowd.js):
//   box  - unit box        head - smooth sphere (heads only; the face is painted
//                                  on it from the face atlas, faces.js)
//   ball - small sphere    cyl  - tapered cylinder    cone - flared skirt
// lod: 0 = always drawn, 1 = mid detail and closer (hands, ears, shirt, tails),
//      2 = full rigs only (eyes, mouth, fingers, the small tells).
// Face parts sit on the head sphere at the same face units the atlas is painted
// in (faces.js FACE), so the 3D eyes, nose and mouth line up with the painting.
// A part may carry a small rotation `r` (3x3, column-major), e.g. a crooked beard,
// and a cloth pattern `pat` (0 plain, 1 plaid, 2 gingham; boxes and balls, crowd.js).

export const TYPES = ['box', 'head', 'ball', 'cyl', 'cone']
export const SLOTS = { box: 54, head: 1, ball: 22, cyl: 6, cone: 1 } // per passenger (the rest drop minor detail, highest lod first)

// Bones, in order (parents first): [name, parent].
export const BONES = [
  ['root', -1],
  ['hips', 0],
  ['spine', 1],
  ['neck', 2],
  ['head', 3],
  ['shoulderL', 2],
  ['elbowL', 5],
  ['handL', 6],
  ['shoulderR', 2],
  ['elbowR', 8],
  ['handR', 9],
  ['hipL', 1],
  ['kneeL', 11],
  ['footL', 12],
  ['hipR', 1],
  ['kneeR', 14],
  ['footR', 15],
  ['tailL', 1],
  ['tailR', 1],
  ['hat', 4],
]
export const BONE = Object.fromEntries(BONES.map(([n], i) => [n, i]))

export { makeCharacter as makeLook } from './character.js'

const K = CHARACTER.colors
const e = new Euler()
const M = new Matrix4()
function rot(rx, ry, rz) {
  M.makeRotationFromEuler(e.set(rx, ry, rz))
  const m = M.elements
  return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]])
}

// Parts for a character: { type, bone, x, y, z, sx, sy, sz, color, lod, tag, r, pat }.
export function partsFor(look) {
  const parts = []
  const f = look.face
  const it = look.items
  const b = look.build
  const H = look.headScale * CHARACTER.headBig
  const [shx, shy] = FACE.shapes[f.shape]
  const add = (type, bone, x, y, z, sx, sy, sz, color, lod = 0, tag = '', r = null, pat = 0) => {
    const p = { type, bone: BONE[bone], x, y, z, sx, sy, sz, color, lod, tag, r, pat }
    parts.push(p)
    return p
  }
  const lower = look.female ? look.dress : look.trousers
  const jacket = look.tails || it.costume // a frock coat over the shirt; else shirt (and vest)
  const top = jacket ? look.coat : look.shirt
  const topPat = jacket ? 0 : look.shirtPattern ?? 0
  // Head-bone point on the head sphere at face units (fx, fy), pushed out by `out` m.
  const HR = { x: 0.27 * H * shx, y: 0.31 * H * shy, z: 0.28 * H }
  const cy = HR.y * 0.42 // head centre above the head bone
  const sx = (fx) => fx * HR.x
  const sy = (fy) => cy + fy * HR.y
  const sz = (fx, fy, out = 0) => 0.01 + Math.sqrt(Math.max(0, 0.25 - fx * fx - fy * fy)) * HR.z + out
  const E = H * 0.78 // face features grow with the head (a little less than it)

  // Body: a round, sturdy torso; a belly; belt and buckle; vest panels.
  add('box', 'hips', 0, -0.02, 0, 0.44 * b, 0.2, 0.3, look.female ? look.dress : lower, 0, '', null, look.female ? look.dressPattern ?? 0 : 0)
  add('box', 'spine', 0, 0.2, 0, 0.5 * b, 0.42, 0.32, look.female ? look.dress : top, 0, 'torso', null, look.female ? look.dressPattern ?? 0 : topPat)
  add('ball', 'spine', 0, 0.14, 0.02, 0.5 * b, 0.36, 0.36, look.female ? look.dress : top, 1, '', null, look.female ? look.dressPattern ?? 0 : topPat) // belly
  if (!look.female) {
    add('box', 'spine', 0, -0.01, 0.0, 0.52 * b, 0.07, 0.35, K.belt, 0) // belt
    if (look.buckle) add('box', 'spine', 0, -0.01, 0.18 * Math.min(1.1, b), 0.09, 0.06, 0.02, K.gold, 1)
    if (it.costume === 'preacher') add('box', 'spine', 0, 0.395, 0.162, 0.07, 0.035, 0.02, K.collar, 1)
    else if (jacket) {
      add('box', 'spine', 0, 0.3, 0.155, 0.16, 0.2, 0.03, look.shirt, 1, '', null, look.shirtPattern ?? 0) // shirt front
      add('box', 'spine', 0, 0.3, 0.172, 0.05, 0.16, 0.02, look.tie, 1)
    }
    if (look.vest && !jacket) {
      for (const s of [-1, 1]) add('box', 'spine', s * 0.15 * b, 0.21, 0.165, 0.18 * b, 0.4, 0.03, look.vestColor, 0) // open at the front
      add('box', 'spine', 0, 0.21, -0.165, 0.48 * b, 0.4, 0.03, look.vestColor, 1)
    }
  } else add('cone', 'hips', 0, -0.24, 0, 0.82 * b, 0.6, 0.66, look.dress, 0, '', null) // skirt
  if (look.tails) {
    add('box', 'tailL', 0, -0.16, 0, 0.19 * b, 0.34, 0.04, look.coat, 1)
    add('box', 'tailR', 0, -0.16, 0, 0.19 * b, 0.34, 0.04, look.coat, 1)
  }
  if (look.badge) {
    add('ball', 'spine', 0.13 * b, 0.3, 0.175, 0.08, 0.08, 0.025, K.gold, 0, 'badge') // the sheriff's star
    add('box', 'spine', 0.13 * b, 0.3, 0.18, 0.03, 0.1, 0.02, K.gold, 1, 'badge', rot(0, 0, 0.6))
    add('box', 'spine', 0.13 * b, 0.3, 0.18, 0.03, 0.1, 0.02, K.gold, 1, 'badge', rot(0, 0, -0.6))
  }
  add('cyl', 'neck', 0, 0.01, 0, 0.15, 0.12, 0.15, look.skin)
  add('head', 'head', 0, cy, 0.01, HR.x, HR.y, HR.z, look.skin)

  // Arms (shirt sleeves, or the coat's), mitten hands (or gloves) with four thick fingers.
  const sleeve = look.female ? look.dress : top
  const sleevePat = look.female ? look.dressPattern ?? 0 : topPat
  const hand = it.gloves ?? look.skin
  const heavy = it.heavyBoots
  const bs = heavy ? DISGUISE.bootScale : 1
  for (const s of ['L', 'R']) {
    add('box', `shoulder${s}`, 0, -BD.upper / 2 + 0.02, 0, 0.14, BD.upper + 0.06, 0.15, sleeve, 0, '', null, sleevePat)
    add('box', `elbow${s}`, 0, -BD.fore / 2 + 0.01, 0, 0.13, BD.fore + 0.02, 0.14, sleeve, 0, '', null, sleevePat)
    add('ball', `hand${s}`, 0, -0.07, 0.01, 0.18, 0.17, 0.13, hand, 1) // palm
    const inner = s === 'L' ? -1 : 1
    add('ball', `hand${s}`, inner * 0.085, -0.06, 0.04, 0.06, 0.1, 0.06, hand, 1, '', rot(0, 0, inner * 0.5)) // thumb
    const missing = f.missingFinger === s
    for (let k = 0; k < 4; k++) {
      const x = inner * (0.054 - k * 0.036)
      if (missing && k === 0) {
        // Bare: a stump and a gap. Gloved: the empty glove finger flops forward.
        if (it.gloves) add('box', `hand${s}`, x, -0.17, 0.05, 0.034, 0.09, 0.034, hand, 2, '', rot(-1.15, 0, 0))
        else add('box', `hand${s}`, x, -0.15, 0.012, 0.032, 0.034, 0.036, hand, 2)
        continue
      }
      add('box', `hand${s}`, x, -0.18, 0.012, 0.034, 0.095 - Math.abs(k - 1.2) * 0.009, 0.04, hand, 1)
    }
    // Wrist tattoo: a strip of bare wrist between the cuff and the hand (or the glove), inked on the front.
    if (f.tattoo?.at === `wrist${s}`) {
      add('box', `hand${s}`, 0, 0.012, 0.006, 0.12, 0.05, 0.12, look.skin, 2, 'tattoo')
      add('box', `hand${s}`, 0, 0.012, 0.066, 0.07, 0.038, 0.006, K.ink, 2, 'tattoo')
    }
    // Legs and big boots (a boot shaft over the shin, a rounded toe, a thick sole).
    add('box', `hip${s}`, 0, -BD.thigh / 2, 0, 0.18, BD.thigh + 0.02, 0.19, lower)
    add('box', `knee${s}`, 0, -BD.shin / 2 + 0.03, 0, 0.16, BD.shin - 0.04, 0.17, look.female ? '#3a3030' : lower)
    const boot = heavy ? K.heavyBoot : look.boot
    add('box', `knee${s}`, 0, -BD.shin + 0.08, 0, 0.19 * bs, 0.17, 0.2 * bs, boot, 0) // shaft
    add('box', `foot${s}`, 0, 0.035, 0.05, 0.19 * bs, 0.12 * bs, 0.3 * Math.sqrt(bs), boot)
    add('ball', `foot${s}`, 0, 0.04, 0.19 * Math.sqrt(bs), 0.19 * bs, 0.12 * bs, 0.14, boot, 1) // round toe
    add('box', `foot${s}`, 0, -0.025, 0.07, 0.2 * bs, 0.035, 0.34 * Math.sqrt(bs), K.sole, 1)
  }
  if (f.tattoo?.at === 'neck') add('box', 'neck', 0.065, 0.02, 0.04, 0.025, 0.07, 0.05, K.ink, 2, 'tattoo') // side of the neck, under the jaw
  if (!look.female && it.bandana !== 'up' && look.neckerchief) add('box', 'neck', 0, -0.02, 0.03, 0.2, 0.08, 0.17, look.neckerchief, 1) // a knotted neckerchief

  // Hair (the visible colour; a bald head under a hat shows none at all).
  if (!look.bald) {
    if (look.receding) add('box', 'head', 0, cy + HR.y * 0.3, -0.17 * H, HR.x * 1.0, 0.12, 0.15 * H, look.hair)
    else add('box', 'head', 0, cy + HR.y * 0.4, -0.04 * H, HR.x * 0.98, 0.13, HR.z * 0.92, look.hair)
    add('box', 'head', 0, cy + 0.02, -HR.z * 0.42, HR.x * 0.96, HR.y * 0.72, 0.1, look.hair) // the back
    for (const k of [-1, 1]) add('box', 'head', k * HR.x * 0.49, cy + 0.03, -0.03, 0.04, 0.16, 0.13, look.hair, 1) // sideburns
  }
  if (look.female) add('ball', 'head', 0, cy + HR.y * 0.32, -HR.z * 0.5, 0.22, 0.2, 0.18, look.hair) // bun
  const mask = it.bandana === 'up'

  // Face: big eyes half under heavy lids, bold brows, a big round nose, ears, the mouth gap, the gold tooth.
  const [ex, ey] = FACE.eyes[f.eyes]
  const patch = it.patch ? (it.patch === 'L' ? 1 : -1) : 0
  const bv = FACE.brows[f.brows]
  for (const k of [-1, 1]) {
    const x = k * FACE.eyeX
    if (k !== patch) {
      add('ball', 'head', sx(x), sy(FACE.eyeY), sz(x, FACE.eyeY, -0.006), 0.085 * ex * E, 0.075 * ey * E, 0.04 * E, '#f6f2ea', 2, 'eye')
      add('ball', 'head', sx(x * 0.96), sy(FACE.eyeY - 0.02), sz(x, FACE.eyeY, 0.01), 0.032 * E, 0.04 * E, 0.02, '#1e1612', 2, 'eye')
      // The sleepy lid: skin over the top half of the eye.
      add('ball', 'head', sx(x), sy(FACE.eyeY + 0.045), sz(x, FACE.eyeY + 0.04, 0.0), 0.095 * ex * E, 0.06 * E, 0.045 * E, look.skin, 2, 'lid')
    }
    // Brow: a thick block in the brow colour, tilted by its shape.
    add('box', 'head', sx(k * 0.22), sy(FACE.browY + bv[0] + 0.02), sz(k * 0.22, FACE.browY, 0.008), 0.15 * E, (0.03 + bv[2] * 0.45) * E, 0.03, look.browColor, 1, '', rot(0, 0, k * (bv[1] - bv[3]) * 3 - k * 0.08))
    const es = FACE.ears[f.ears]
    add('ball', 'head', k * HR.x * 0.5, cy + 0.0, 0, 0.06 * es * E, 0.1 * es * E, 0.07 * es * E, look.skin, 1)
  }
  const nv = FACE.noses[f.nose]
  add('ball', 'head', 0, sy(FACE.noseY + nv[3] - 0.02), sz(0, FACE.noseY, -0.01) + (f.nose === 3 ? 0.01 : 0), 0.1 * nv[0] * E, 0.12 * nv[1] * E, 0.11 * nv[2] * E, look.skin, 1)
  if (!mask) {
    add('box', 'head', 0, sy(FACE.mouthY), sz(0, FACE.mouthY, -0.004), 0.08 * E, 0.035 * E, 0.02, K.mouth, 2, 'mouth')
    if (f.goldTooth) add('box', 'head', sx(0.04), sy(FACE.mouthY + 0.01), sz(0.04, FACE.mouthY, 0.004), 0.02 * E, 0.02 * E, 0.012, K.gold, 2, 'tooth')
  }

  // Facial hair: big sculpted shapes (a fake beard is crooked and the wrong colour for the brows).
  if (!mask) {
    const fc = look.facialColor
    const tache = (lod) => {
      for (const k of [-1, 1]) add('ball', 'head', k * 0.07 * H, sy(-0.2), sz(0, -0.2, 0.01), 0.15 * E, 0.065 * E, 0.07 * E, fc, lod, '', rot(0, 0, k * 0.28))
    }
    if (look.facial === 'moustache' || look.facial === 'chops') tache(1)
    if (look.facial === 'beard') {
      add('ball', 'head', look.facialShift, sy(-0.4), sz(0, -0.32, -0.02), 0.42 * H * shx, 0.3 * H, 0.26 * H, fc, 0, 'beard', look.facialTilt ? rot(0, 0, look.facialTilt) : null)
      if (look.disguise?.kind !== 'beard') tache(1)
    }
    if (look.facial === 'chops') for (const k of [-1, 1]) add('box', 'head', k * HR.x * 0.44, cy - 0.06, 0.06, 0.07, 0.18, 0.12, fc, 1)
  }

  // Disguise and honest items on the face.
  if (patch) {
    const x = patch * FACE.eyeX
    add('ball', 'head', sx(x), sy(FACE.eyeY + 0.01), sz(x, FACE.eyeY, 0.012), 0.12 * E, 0.1 * E, 0.04, K.patch, 1)
    const ax = sx(x)
    const ay = sy(FACE.eyeY + 0.12)
    const bx = sx(-patch * 0.47)
    const by = sy(0.36)
    add('box', 'head', (ax + bx) / 2, (ay + by) / 2, sz(-patch * 0.12, 0.27, 0.006), Math.hypot(bx - ax, by - ay), 0.016, 0.012, K.patch, 1, '', rot(0, 0, Math.atan2(by - ay, bx - ax)))
  }
  if (it.specs) {
    for (const k of [-1, 1]) {
      const x = k * FACE.eyeX
      add('box', 'head', sx(x), sy(FACE.eyeY + 0.14), sz(x, FACE.eyeY + 0.1, 0.03), 0.1 * E, 0.012, 0.01, K.frame, 1)
      add('box', 'head', sx(x), sy(FACE.eyeY - 0.12), sz(x, FACE.eyeY - 0.1, 0.028), 0.095 * E, 0.012, 0.01, K.frame, 1)
    }
    add('box', 'head', 0, sy(FACE.eyeY + 0.07), sz(0, FACE.eyeY + 0.07, 0.028), 0.06, 0.01, 0.01, K.frame, 1)
  }
  if (mask) {
    const bc = look.bandanaColor ?? K.bandana[look.seed % K.bandana.length]
    add('box', 'head', 0, sy(-0.2), -0.13 * H, 0.07, 0.07, 0.06, bc, 1)
    add('box', 'head', 0, sy(-0.3), sz(0, -0.3, -0.06), HR.x * 1.12, 0.12 * H * shy, 0.18 * H, bc) // nose to just under the chin (the neck stays bare)
    add('box', 'head', 0, sy(-0.48), sz(0, -0.42, -0.05), 0.09, 0.09, 0.03, bc, 1, '', rot(0, 0, Math.PI / 4))
  } else if (it.bandana === 'neck') add('box', 'neck', 0, -0.01, 0.02, 0.21, 0.08, 0.19, K.bandana[look.seed % K.bandana.length], 1)

  // Hats ride on the hat bone (a little spring over the head): big brims, banded crowns.
  const C = look.hatColor
  const t = cy + HR.y * 0.4 // where a hat sits (just under the top of the head: the sphere's radius is HR / 2)
  look.hatY = t + 0.06 // the hat's middle above the hat bone (a shot-off hat spins about it)
  const band = K.hatBand
  if (look.hat === 'bowler') {
    add('ball', 'hat', 0, t + 0.06, -0.01, HR.x * 1.12, 0.26, HR.z * 1.12, C)
    add('cyl', 'hat', 0, t - 0.01, -0.01, HR.x * 1.6, 0.025, HR.z * 1.6, C)
  } else if (look.hat === 'cowboy') {
    add('cyl', 'hat', 0, t + 0.09, -0.01, HR.x * 1.08, 0.2, HR.z * 1.15, C)
    add('cyl', 'hat', 0, t - 0.005, -0.01, HR.x * 2.5, 0.03, HR.z * 2.4, C)
    add('box', 'hat', 0, t + 0.02, -0.01, HR.x * 1.1, 0.045, HR.z * 1.16, band)
  } else if (look.hat === 'wide') {
    add('cyl', 'hat', 0, t + 0.13, -0.01, HR.x * 0.95, 0.28, HR.z * 1.0, C)
    add('cyl', 'hat', 0, t - 0.005, -0.01, HR.x * 3.2, 0.03, HR.z * 3.1, C)
    add('box', 'hat', 0, t + 0.03, -0.01, HR.x * 0.98, 0.05, HR.z * 1.02, band)
  } else if (look.hat === 'top') {
    add('cyl', 'hat', 0, t + 0.19, -0.01, HR.x * 1.0, 0.38, HR.z * 1.0, C)
    add('cyl', 'hat', 0, t - 0.005, -0.01, HR.x * 1.6, 0.025, HR.z * 1.6, C)
  } else if (look.hat === 'preacher') {
    add('cyl', 'hat', 0, t + 0.05, -0.01, HR.x * 1.05, 0.12, HR.z * 1.08, C)
    add('cyl', 'hat', 0, t - 0.005, -0.01, HR.x * 2.6, 0.025, HR.z * 2.6, C)
  } else if (look.hat === 'cap') {
    add('box', 'hat', 0, t + 0.03, 0, HR.x * 1.12, 0.1, HR.z * 1.12, C)
    add('box', 'hat', 0, t - 0.005, HR.z * 0.62, HR.x * 0.9, 0.025, 0.14, C)
  } else if (look.hat === 'bonnet') {
    add('ball', 'hat', 0, t - 0.08, -0.05, HR.x * 1.4, HR.y * 1.25, HR.z * 1.3, C)
    add('box', 'hat', 0, t - 0.12, HR.z * 0.42, HR.x * 1.4, 0.3, 0.035, C)
  }
  // Pocket watch (left hand, only while checking it), the ticket (held out at the inspection
  // spot), the bag and the cane.
  if (look.watch) add('ball', 'handL', 0, -0.08, 0.07, 0.07, 0.07, 0.025, '#d6a33c', 2, 'watch')
  add('box', 'handL', 0.0, -0.13, 0.075, 0.13, 0.09, 0.006, CHARACTER.colors.paper, 2, 'ticket')
  if (look.bag === 'case') {
    add('box', 'handR', 0, -0.2, 0, 0.13, 0.28, 0.4, look.bagColor, 0, 'bag')
    add('box', 'handR', 0, -0.05, 0, 0.03, 0.03, 0.12, '#2a1c14', 1, 'bag')
  } else if (look.bag === 'carpet') {
    add('box', 'handR', 0, -0.18, 0, 0.2, 0.24, 0.36, look.bagColor, 0, 'bag', null, 1)
    add('box', 'handR', 0, -0.05, 0, 0.03, 0.03, 0.16, '#6a5a3a', 1, 'bag')
  } else if (look.bag === 'doctor') {
    add('box', 'handR', 0, -0.17, 0, 0.22, 0.2, 0.34, look.bagColor, 0, 'bag')
    add('box', 'handR', 0, -0.07, 0, 0.23, 0.025, 0.08, '#c9a040', 1, 'bag')
  } else if (look.bag === 'book') {
    add('box', 'handR', 0, -0.12, 0.05, 0.05, 0.2, 0.15, look.bagColor, 0, 'bag')
  }
  if (it.cane) {
    const cl = BD.hipY + 0.05 + BD.shoulderY - BD.upper - BD.fore - 0.06 // hand height = cane length
    add('cyl', `hand${it.cane}`, 0, -cl / 2 - 0.05, 0.04, 0.035, cl, 0.035, K.cane, 0, 'cane')
    add('ball', `hand${it.cane}`, 0, -0.04, 0.04, 0.06, 0.05, 0.1, K.cane, 1, 'cane')
  }

  // Never more than the slots: drop the least important (highest lod) first.
  for (const t of TYPES) {
    let n = parts.filter((p) => p.type === t).length
    while (n > SLOTS[t]) {
      let i = -1
      for (let l = 2; l > 0 && i < 0; l--) i = parts.findLastIndex((p) => p.type === t && p.lod === l && p.tag !== 'tattoo' && p.tag !== 'tooth' && p.tag !== 'eye' && p.tag !== 'lid')
      parts.splice(i >= 0 ? i : parts.findLastIndex((p) => p.type === t), 1)
      n--
    }
  }
  return parts
}
