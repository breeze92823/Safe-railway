import { Euler, Matrix4 } from 'three'
import { BANDITS, CHARACTER } from '../config.js'
import { makeCharacter } from '../passengers/character.js'
import { BONE, SLOTS, TYPES, partsFor } from '../passengers/look.js'

// Bandits: the same chunky cartoon cast as the passengers (character.js faces and parts,
// rig.js poses), dressed for the trail: a bandana up over the nose, a long duster whose
// tails swing on springs, a big hat, bandoliers of brass shells across the chest, and
// a six-gun in each hand's reach (one is shown: rig pose.aimHand picks which).
// Faces are their own, from the shared part generator; nothing is copied from any
// reference picture.

const B = BANDITS
const pick = (rand, list) => list[Math.floor(rand() * list.length)]
const e = new Euler()
const M = new Matrix4()
function rot(rx, ry, rz) {
  M.makeRotationFromEuler(e.set(rx, ry, rz))
  const m = M.elements
  return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]])
}
const SASH = rot(0, 0, 0.62)
const SASH2 = rot(0, 0, -0.62)

export function makeBandit(rand) {
  const c = makeCharacter(rand, { female: false })
  const K = B.colors
  c.bandit = true
  c.items = { bandana: rand() < 0.8 ? 'up' : 'neck', gloves: rand() < 0.5 ? '#3a2a1c' : undefined, heavyBoots: rand() < 0.5 }
  c.bandanaColor = pick(rand, K.bandana)
  c.tails = true // the duster
  c.coat = pick(rand, K.duster)
  c.shirt = pick(rand, K.shirt)
  c.shirtPattern = rand() < 0.4 ? 1 : 0
  c.vest = false
  c.hat = rand() < 0.6 ? 'wide' : 'cowboy'
  c.hatColor = pick(rand, K.hat)
  c.bag = 'none'
  c.watch = false
  c.neckerchief = null
  c.buckle = true
  c.build = 0.95 + rand() * 0.35
  c.scale = Math.max(c.scale, 1)
  // Rough faces: stubble and scars more often than on honest folk.
  const f = c.face
  if (f.facial === 'none' && rand() < 0.5) f.facial = 'stubble'
  if (!f.scar && rand() < 0.3) f.scar = pick(rand, ['cheekL', 'cheekR', 'chin'])
  if (rand() < 0.15) f.goldTooth = true
  c.facial = f.facial
  c.bandolier = rand() < 0.75 ? (rand() < 0.3 ? 2 : 1) : 0
  return c
}

// Parts: the passenger parts plus the bandit's kit. Long duster tails (the coat tails
// reach the knees), bandoliers with shells, a gun in each hand (tags gunL / gunR).
export function banditParts(look) {
  const parts = partsFor(look)
  const K = B.colors
  const b = look.build
  const add = (type, bone, x, y, z, sx, sy, sz, color, lod = 0, tag = '', r = null) => {
    parts.push({ type, bone: BONE[bone], x, y, z, sx, sy, sz, color, lod, tag, r, pat: 0 })
  }
  // The duster's long tails (over the frock-coat tails, longer).
  add('box', 'tailL', 0, -0.3, -0.01, 0.2 * b, 0.36, 0.035, look.coat, 1)
  add('box', 'tailR', 0, -0.3, -0.01, 0.2 * b, 0.36, 0.035, look.coat, 1)
  // Bandoliers across the chest.
  if (look.bandolier) {
    add('box', 'spine', 0, 0.22, 0.17, 0.07, 0.58 * b, 0.03, K.bandolier, 0, '', SASH)
    for (let k = -2; k <= 2; k++) add('box', 'spine', k * 0.06 * 0.79, 0.22 + k * 0.06 * 0.58, 0.19, 0.018, 0.05, 0.02, K.shell, 2, '', SASH)
    if (look.bandolier > 1) add('box', 'spine', 0, 0.22, 0.165, 0.07, 0.58 * b, 0.03, K.bandolier, 1, '', SASH2)
  }
  // Holster on the hip.
  add('box', 'hips', -0.24 * b, -0.06, 0.02, 0.06, 0.18, 0.1, K.bandolier, 1)
  // A six-gun in each hand (only the aiming hand's shows).
  for (const s of ['L', 'R']) {
    // The hand's -Y runs out along the arm (forward when aiming); its -Z is down then.
    add('box', `hand${s}`, 0, -0.2, 0.035, 0.05, 0.26, 0.065, K.gun, 0, `gun${s}`) // barrel + cylinder
    add('box', `hand${s}`, 0, -0.1, -0.04, 0.05, 0.06, 0.13, K.grip, 1, `gun${s}`, rot(0.3, 0, 0)) // grip
  }
  // Never more than the slots.
  for (const t of TYPES) {
    let n = parts.filter((p) => p.type === t).length
    while (n > SLOTS[t]) {
      const i = parts.findLastIndex((p) => p.type === t && p.lod === 2 && !p.tag.startsWith('gun'))
      parts.splice(i >= 0 ? i : parts.findLastIndex((p) => p.type === t && p.lod === 1 && !p.tag.startsWith('gun')), 1)
      n--
    }
  }
  return parts
}

// Rider voice pitch.
export const banditVoice = (look) => 0.82 + ((look.seed % 100) / 100) * 0.22 - look.face.age * 0.06

export const HEAD_R = (look) => 0.31 * look.headScale * CHARACTER.headBig * 0.5 * look.scale
