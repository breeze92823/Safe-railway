import { Euler, Matrix4 } from 'three'
import { CHARACTER, DISGUISE } from '../config.js'
import { FACE } from './faces.js'

// The rigid parts a character (character.js) is drawn with. Parts hang off bones
// (rig.js) and are drawn by the crowd's five instanced meshes (crowd.js):
//   box  - unit box        head - smooth sphere (heads only; the face is painted
//                                  on it from the face atlas, faces.js)
//   ball - small sphere    cyl  - tapered cylinder    cone - flared skirt
// lod: 0 = always drawn, 1 = mid detail and closer (hands, ears, shirt, tails),
//      2 = full rigs only (eyes, mouth, fingers, the small tells).
// Face parts sit on the head sphere at the same face units the atlas is painted
// in (faces.js FACE), so the 3D eyes, nose and mouth line up with the painting.
// A part may carry a small rotation `r` (3x3, column-major), e.g. a crooked beard.

export const TYPES = ['box', 'head', 'ball', 'cyl', 'cone']
export const SLOTS = { box: 36, head: 1, ball: 12, cyl: 4, cone: 1 } // per passenger (measured: 12 balls at most; 36 boxes cover 99.9%, the rest drop minor detail)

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

// Parts for a character: { type, bone, x, y, z, sx, sy, sz, color, lod, tag, r }.
export function partsFor(look) {
  const parts = []
  const f = look.face
  const it = look.items
  const b = look.build
  const hs = look.headScale
  const [shx, shy] = FACE.shapes[f.shape]
  const add = (type, bone, x, y, z, sx, sy, sz, color, lod = 0, tag = '', r = null) => {
    const p = { type, bone: BONE[bone], x, y, z, sx, sy, sz, color, lod, tag, r }
    parts.push(p)
    return p
  }
  const lower = look.female ? look.dress : look.trousers
  // Head-bone point on the head sphere at face units (fx, fy), pushed out by `out` m.
  const HR = { x: 0.27 * hs * shx, y: 0.31 * hs * shy, z: 0.28 * hs }
  const sx = (fx) => fx * HR.x
  const sy = (fy) => 0.13 + fy * HR.y
  const sz = (fx, fy, out = 0) => 0.01 + Math.sqrt(Math.max(0, 0.25 - fx * fx - fy * fy)) * HR.z + out

  // Body.
  add('box', 'hips', 0, -0.01, 0, 0.34 * b, 0.22, 0.23, look.female ? look.dress : lower)
  add('box', 'spine', 0, 0.28, 0, 0.42 * b, 0.56, 0.26, look.female ? look.dress : look.coat, 0, 'torso')
  if (!look.female) {
    add('box', 'spine', 0, 0.37, 0.12, 0.15, 0.34, 0.04, look.shirt, 1)
    if (it.costume === 'preacher') add('box', 'spine', 0, 0.535, 0.142, 0.055, 0.035, 0.02, K.collar, 1)
    else add('box', 'spine', 0, 0.42, 0.145, 0.055, 0.2, 0.02, look.tie, 1)
    add('box', 'spine', 0, 0.02, 0.005, 0.43 * b, 0.07, 0.27, '#2a2220', 1) // belt
  } else {
    add('box', 'spine', 0, 0.5, 0.115, 0.3, 0.1, 0.04, look.shirt, 1) // collar
    add('cone', 'hips', 0, -0.37, 0, 0.74 * b, 0.84, 0.62, look.dress)
  }
  if (look.badge) {
    add('ball', 'spine', 0.11 * b, 0.42, 0.135, 0.075, 0.075, 0.025, K.gold, 0, 'badge') // the sheriff's star
    add('box', 'spine', 0.11 * b, 0.42, 0.14, 0.03, 0.09, 0.02, K.gold, 1, 'badge', rot(0, 0, 0.6))
    add('box', 'spine', 0.11 * b, 0.42, 0.14, 0.03, 0.09, 0.02, K.gold, 1, 'badge', rot(0, 0, -0.6))
  }
  if (look.tails) {
    add('box', 'tailL', 0, -0.21, 0, 0.17 * b, 0.44, 0.04, look.coat, 1)
    add('box', 'tailR', 0, -0.21, 0, 0.17 * b, 0.44, 0.04, look.coat, 1)
  }
  add('cyl', 'neck', 0, 0.02, 0, 0.12, 0.12, 0.12, look.skin)
  add('head', 'head', 0, 0.13, 0.01, 0.27 * hs * shx, 0.31 * hs * shy, 0.28 * hs, look.skin)
  // Arms (sleeves), hands (or gloves), legs, boots.
  const hand = it.gloves ?? look.skin
  const heavy = it.heavyBoots
  const bs = heavy ? DISGUISE.bootScale : 1
  for (const s of ['L', 'R']) {
    add('box', `shoulder${s}`, 0, -0.14, 0, 0.11, 0.3, 0.12, look.female ? look.dress : look.coat)
    add('box', `elbow${s}`, 0, -0.13, 0, 0.095, 0.27, 0.1, look.female ? look.dress : look.coat)
    add('ball', `hand${s}`, 0, -0.04, 0.01, 0.085, 0.11, 0.07, hand, 1)
    add('box', `hip${s}`, 0, -0.215, 0, 0.15, 0.44, 0.16, lower)
    add('box', `knee${s}`, 0, -0.2, 0, 0.12, 0.42, 0.13, look.female ? '#3a3030' : lower)
    add('box', `foot${s}`, 0, 0.03 + (bs - 1) * 0.04, 0.05 + (bs - 1) * 0.06, 0.12 * bs, 0.1 * bs, 0.26 * Math.sqrt(bs), heavy ? K.heavyBoot : look.boot)
    if (heavy) add('box', `foot${s}`, 0, -0.005, 0.07, 0.13 * bs, 0.04, 0.27 * Math.sqrt(bs) + 0.02, K.sole, 1) // thick sole
    // Fingers: only where they tell something (a glove, or a missing finger). They hang
    // in a row across the hand (seen from in front); the index finger is the inner one.
    const missing = f.missingFinger === s
    if (it.gloves || missing) {
      const inner = s === 'L' ? -1 : 1
      for (let k = 0; k < 4; k++) {
        const x = inner * (0.033 - k * 0.022)
        if (missing && k === 0) {
          // Bare: a stump and a gap. Gloved: the empty glove finger flops forward.
          if (it.gloves) add('box', `hand${s}`, x, -0.1, 0.03, 0.02, 0.06, 0.02, hand, 2, '', rot(-1.15, 0, 0))
          else add('box', `hand${s}`, x, -0.092, 0.012, 0.019, 0.022, 0.02, hand, 2)
          continue
        }
        add('box', `hand${s}`, x, -0.122, 0.012, 0.019, 0.065 - Math.abs(k - 1.2) * 0.006, 0.021, hand, 2)
      }
    }
    // Wrist tattoo: a strip of bare wrist between the cuff and the hand (or the glove), inked on the front.
    if (f.tattoo?.at === `wrist${s}`) {
      add('box', `hand${s}`, 0, 0.004, 0.006, 0.088, 0.045, 0.094, look.skin, 2, 'tattoo')
      add('box', `hand${s}`, 0, 0.004, 0.054, 0.056, 0.034, 0.006, K.ink, 2, 'tattoo')
    }
  }
  if (f.tattoo?.at === 'neck') add('box', 'neck', 0.05, 0.01, 0.03, 0.022, 0.06, 0.05, K.ink, 2, 'tattoo') // side of the neck, under the jaw

  // Hair (the visible colour; a bald head under a hat shows none at all).
  if (!look.bald) {
    if (look.receding) add('box', 'head', 0, 0.255 * hs * shy, -0.08, 0.27 * hs * shx, 0.08, 0.18 * hs, look.hair)
    else add('box', 'head', 0, 0.262 * hs * shy, -0.045, 0.29 * hs * shx, 0.09, 0.24 * hs, look.hair)
    add('box', 'head', 0, 0.15 * hs, -0.115 * hs, 0.28 * hs * shx, 0.2, 0.07, look.hair)
    for (const s of [-1, 1]) add('box', 'head', s * 0.138 * hs * shx, 0.18 * hs, -0.04, 0.03, 0.12, 0.14, look.hair, 1) // sideburns
  }
  if (look.female) add('ball', 'head', 0, 0.2 * hs, -0.17 * hs, 0.15, 0.13, 0.12, look.hair) // bun
  const mask = it.bandana === 'up'

  // Face: eyes (whites and pupils), ears, nose, the mouth gap and the gold tooth.
  const [ex, ey] = FACE.eyes[f.eyes]
  const patch = it.patch ? (it.patch === 'L' ? 1 : -1) : 0
  for (const s of [-1, 1]) {
    const x = s * FACE.eyeX
    if (s !== patch) {
      add('ball', 'head', sx(x), sy(FACE.eyeY), sz(x, FACE.eyeY, -0.004), 0.075 * ex, 0.06 * ey, 0.035, '#f6f2ea', 2, 'eye')
      add('ball', 'head', sx(x), sy(FACE.eyeY), sz(x, FACE.eyeY, 0.012), 0.034, 0.04 * Math.min(1, ey + 0.15), 0.02, '#1e1612', 2, 'eye')
    }
    const es = FACE.ears[f.ears]
    add('ball', 'head', s * 0.138 * hs * shx, 0.12 * hs, 0, 0.04 * es, 0.075 * es, 0.06 * es, look.skin, 1)
  }
  const nv = FACE.noses[f.nose]
  add('ball', 'head', 0, sy(FACE.noseY + nv[3]), sz(0, FACE.noseY, -0.012) + (f.nose === 3 ? 0.006 : 0), 0.06 * nv[0], 0.095 * nv[1], 0.08 * nv[2], look.skin, 2)
  if (!mask) {
    add('box', 'head', 0, sy(FACE.mouthY), sz(0, FACE.mouthY, -0.004), 0.07, 0.034, 0.02, K.mouth, 2, 'mouth')
    if (f.goldTooth) add('box', 'head', sx(0.035), sy(FACE.mouthY + 0.012), sz(0.035, FACE.mouthY, 0.004), 0.017, 0.017, 0.012, K.gold, 2, 'tooth')
  }

  // Facial hair: the visible kind (a fake beard is crooked and the wrong colour for the brows).
  if (!mask) {
    const fc = look.facialColor
    if (look.facial === 'moustache' || look.facial === 'chops') add('box', 'head', 0, sy(-0.22), sz(0, -0.22, 0.004), 0.13, 0.032, 0.035, fc, 1)
    if (look.facial === 'beard') add('box', 'head', look.facialShift, 0.0, 0.09 * hs, 0.22 * hs * shx, 0.15, 0.13, fc, 0, 'beard', look.facialTilt ? rot(0, 0, look.facialTilt) : null)
    if (look.facial === 'beard' && look.disguise?.kind !== 'beard') add('box', 'head', 0, sy(-0.22), sz(0, -0.22, 0.004), 0.13, 0.032, 0.035, fc, 1)
    if (look.facial === 'chops') for (const s of [-1, 1]) add('box', 'head', s * 0.125 * hs * shx, 0.07 * hs, 0.05, 0.05, 0.13, 0.1, fc, 1)
  }

  // Disguise and honest items on the face.
  if (patch) {
    const x = patch * FACE.eyeX
    add('ball', 'head', sx(x), sy(FACE.eyeY + 0.01), sz(x, FACE.eyeY, 0.008), 0.105, 0.088, 0.035, K.patch, 1)
    // Strap from the patch up across the forehead to the other temple.
    const ax = sx(x)
    const ay = sy(FACE.eyeY + 0.12)
    const bx = sx(-patch * 0.47)
    const by = sy(0.36)
    add('box', 'head', (ax + bx) / 2, (ay + by) / 2, sz(-patch * 0.12, 0.27, 0.004), Math.hypot(bx - ax, by - ay), 0.014, 0.012, K.patch, 1, '', rot(0, 0, Math.atan2(by - ay, bx - ax)))
  }
  if (it.specs) {
    for (const s of [-1, 1]) {
      const x = s * FACE.eyeX
      add('box', 'head', sx(x), sy(FACE.eyeY + 0.13), sz(x, FACE.eyeY + 0.1, 0.024), 0.078, 0.009, 0.008, K.frame, 1)
      add('box', 'head', sx(x), sy(FACE.eyeY - 0.115), sz(x, FACE.eyeY - 0.1, 0.022), 0.074, 0.009, 0.008, K.frame, 1)
    }
    add('box', 'head', 0, sy(FACE.eyeY + 0.07), sz(0, FACE.eyeY + 0.07, 0.022), 0.05, 0.008, 0.008, K.frame, 1)
  }
  if (mask) {
    const bc = look.bandanaColor ?? K.bandana[look.seed % K.bandana.length]
    // (the knot and tails sit behind the head)
    add('box', 'head', 0, sy(-0.2), -0.12 * hs, 0.06, 0.06, 0.05, bc, 1)
    add('box', 'head', 0, sy(-0.3), sz(0, -0.3, -0.06), 0.3 * hs * shx, 0.115 * shy, 0.15, bc) // nose to just under the chin (the neck stays bare)
    add('box', 'head', 0, sy(-0.46), sz(0, -0.42, -0.04), 0.075, 0.075, 0.03, bc, 1, '', rot(0, 0, Math.PI / 4))
  } else if (it.bandana === 'neck') add('box', 'neck', 0, 0.0, 0.01, 0.17, 0.07, 0.16, K.bandana[look.seed % K.bandana.length], 1)

  // Hats ride on the hat bone (a little spring over the head).
  const H = look.hatColor
  const top = 0.27 * hs * shy
  if (look.hat === 'bowler') {
    add('ball', 'hat', 0, top + 0.05, -0.01, 0.29 * hs, 0.2, 0.3 * hs, H)
    add('cyl', 'hat', 0, top - 0.01, -0.01, 0.42 * hs, 0.022, 0.44 * hs, H)
  } else if (look.hat === 'cowboy') {
    add('cyl', 'hat', 0, top + 0.06, -0.01, 0.27 * hs, 0.16, 0.3 * hs, H)
    add('cyl', 'hat', 0, top - 0.005, -0.01, 0.62 * hs, 0.025, 0.62 * hs, H)
    add('box', 'hat', 0, top + 0.012, -0.01, 0.28 * hs, 0.035, 0.31 * hs, '#2a1c14')
  } else if (look.hat === 'top') {
    add('cyl', 'hat', 0, top + 0.15, -0.01, 0.25 * hs, 0.3, 0.26 * hs, H)
    add('cyl', 'hat', 0, top - 0.005, -0.01, 0.4 * hs, 0.022, 0.42 * hs, H)
  } else if (look.hat === 'preacher') {
    add('cyl', 'hat', 0, top + 0.04, -0.01, 0.27 * hs, 0.09, 0.29 * hs, H)
    add('cyl', 'hat', 0, top - 0.005, -0.01, 0.66 * hs, 0.02, 0.66 * hs, H)
  } else if (look.hat === 'cap') {
    add('box', 'hat', 0, top + 0.02, 0, 0.3 * hs, 0.08, 0.3 * hs, H)
    add('box', 'hat', 0, top - 0.005, 0.17 * hs, 0.24 * hs, 0.02, 0.1, H)
  } else if (look.hat === 'bonnet') {
    add('ball', 'hat', 0, top - 0.06, -0.04, 0.36 * hs, 0.32 * hs, 0.34 * hs, H)
    add('box', 'hat', 0, top - 0.09, 0.115 * hs, 0.36 * hs, 0.24, 0.03, H)
  }
  // Pocket watch (left hand, only while checking it), the bag and the cane.
  if (look.watch) add('ball', 'handL', 0, -0.06, 0.05, 0.06, 0.06, 0.02, '#d6a33c', 2, 'watch')
  if (look.bag === 'case') {
    add('box', 'handR', 0, -0.2, 0, 0.12, 0.3, 0.42, look.bagColor, 0, 'bag')
    add('box', 'handR', 0, -0.04, 0, 0.025, 0.03, 0.12, '#2a1c14', 1, 'bag')
  } else if (look.bag === 'carpet') {
    add('box', 'handR', 0, -0.18, 0, 0.18, 0.26, 0.36, look.bagColor, 0, 'bag')
    add('box', 'handR', 0, -0.04, 0, 0.03, 0.03, 0.16, '#6a5a3a', 1, 'bag')
  } else if (look.bag === 'doctor') {
    add('box', 'handR', 0, -0.17, 0, 0.2, 0.2, 0.34, look.bagColor, 0, 'bag')
    add('box', 'handR', 0, -0.065, 0, 0.21, 0.025, 0.08, '#c9a040', 1, 'bag')
  } else if (look.bag === 'book') {
    add('box', 'handR', 0, -0.1, 0.04, 0.05, 0.2, 0.15, look.bagColor, 0, 'bag')
  }
  if (it.cane) {
    add('cyl', `hand${it.cane}`, 0, -0.47, 0.03, 0.03, 0.86, 0.03, K.cane, 0, 'cane')
    add('ball', `hand${it.cane}`, 0, -0.03, 0.03, 0.05, 0.045, 0.09, K.cane, 1, 'cane')
  }

  // Never more than the slots: drop the least important (highest lod) first.
  for (const t of TYPES) {
    let n = parts.filter((p) => p.type === t).length
    while (n > SLOTS[t]) {
      let i = -1
      for (let l = 2; l > 0 && i < 0; l--) i = parts.findLastIndex((p) => p.type === t && p.lod === l && p.tag !== 'tattoo' && p.tag !== 'tooth')
      parts.splice(i >= 0 ? i : parts.findLastIndex((p) => p.type === t), 1)
      n--
    }
  }
  return parts
}
