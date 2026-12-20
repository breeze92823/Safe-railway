import { PASSENGERS } from '../config.js'

// A passenger's look (data only, so Phase 5's disguises can extend it) and the
// list of rigid parts it is drawn with. Parts hang off bones (rig.js) and are
// drawn by the crowd's five instanced meshes (crowd.js):
//   box  - unit box        head - smooth sphere (heads only)
//   ball - small sphere    cyl  - tapered cylinder    cone - flared skirt
// lod: 0 = always drawn, 1 = mid detail and closer (hands, ears, shirt, tails),
//      2 = full rigs only (the face: eyes, pupils, brows, nose, mouth, watch).
// Proportions are exaggerated (big head, readable face) for first person close up.

export const TYPES = ['box', 'head', 'ball', 'cyl', 'cone']
export const SLOTS = { box: 28, head: 1, ball: 12, cyl: 3, cone: 1 } // per passenger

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

const pick = (rand, list) => list[Math.floor(rand() * list.length)]

export function makeLook(rand) {
  const P = PASSENGERS.palette
  const female = rand() < 0.4
  const old = rand() < 0.2
  return {
    female,
    scale: PASSENGERS.height[0] + rand() * (PASSENGERS.height[1] - PASSENGERS.height[0]) - (female ? 0.04 : 0),
    build: 0.85 + rand() * 0.4,
    headScale: 0.95 + rand() * 0.14,
    skin: pick(rand, P.skin),
    hair: old ? pick(rand, ['#8a8580', '#d8d2c8', '#b0aaa2']) : pick(rand, P.hair),
    coat: pick(rand, P.coat),
    shirt: pick(rand, P.shirt),
    trousers: pick(rand, P.trousers),
    dress: pick(rand, P.dress),
    hatColor: pick(rand, P.hat),
    tie: pick(rand, P.tie),
    bagColor: pick(rand, P.bag),
    boot: pick(rand, P.boot),
    hat: female ? pick(rand, ['bonnet', 'bonnet', 'none', 'bowler']) : pick(rand, ['bowler', 'cowboy', 'cowboy', 'top', 'cap', 'none']),
    facial: female ? 'none' : pick(rand, ['none', 'none', 'moustache', 'moustache', 'beard', 'chops']),
    bald: !female && old && rand() < 0.5,
    tails: !female && rand() < 0.55, // long frock coat
    bag: pick(rand, ['none', 'case', 'case', 'carpet']),
    watch: !female && rand() < 0.5, // checks a pocket watch now and then
    pace: 0.9 + rand() * 0.25,
  }
}

// Parts for a look: { type, bone, x, y, z, sx, sy, sz, color, lod, tag }.
export function partsFor(look) {
  const parts = []
  const b = look.build
  const hs = look.headScale
  const add = (type, bone, x, y, z, sx, sy, sz, color, lod = 0, tag = '') => parts.push({ type, bone: BONE[bone], x, y, z, sx, sy, sz, color, lod, tag })
  const lower = look.female ? look.dress : look.trousers

  // Body.
  add('box', 'hips', 0, -0.01, 0, 0.34 * b, 0.22, 0.23, look.female ? look.dress : lower)
  add('box', 'spine', 0, 0.28, 0, 0.42 * b, 0.56, 0.26, look.female ? look.dress : look.coat)
  if (!look.female) {
    add('box', 'spine', 0, 0.37, 0.12, 0.15, 0.34, 0.04, look.shirt, 1)
    add('box', 'spine', 0, 0.42, 0.145, 0.055, 0.2, 0.02, look.tie, 1)
    add('box', 'spine', 0, 0.02, 0.005, 0.43 * b, 0.07, 0.27, '#2a2220', 1) // belt
  } else {
    add('box', 'spine', 0, 0.5, 0.115, 0.3, 0.1, 0.04, look.shirt, 1) // collar
    add('cone', 'hips', 0, -0.37, 0, 0.74 * b, 0.84, 0.62, look.dress)
  }
  if (look.tails) {
    add('box', 'tailL', 0, -0.21, 0, 0.17 * b, 0.44, 0.04, look.coat, 1)
    add('box', 'tailR', 0, -0.21, 0, 0.17 * b, 0.44, 0.04, look.coat, 1)
  }
  add('cyl', 'neck', 0, 0.02, 0, 0.12, 0.12, 0.12, look.skin)
  add('head', 'head', 0, 0.13, 0.01, 0.27 * hs, 0.31 * hs, 0.28 * hs, look.skin)
  // Arms (sleeves) and hands.
  for (const s of ['L', 'R']) {
    add('box', `shoulder${s}`, 0, -0.14, 0, 0.11, 0.3, 0.12, look.female ? look.dress : look.coat)
    add('box', `elbow${s}`, 0, -0.13, 0, 0.095, 0.27, 0.1, look.female ? look.dress : look.coat)
    add('ball', `hand${s}`, 0, -0.04, 0.01, 0.085, 0.11, 0.07, look.skin, 1)
    add('box', `hip${s}`, 0, -0.215, 0, 0.15, 0.44, 0.16, lower)
    add('box', `knee${s}`, 0, -0.2, 0, 0.12, 0.42, 0.13, look.female ? '#3a3030' : lower)
    add('box', `foot${s}`, 0, 0.03, 0.05, 0.12, 0.1, 0.26, look.boot)
  }
  // Hair.
  if (!look.bald) {
    add('box', 'head', 0, 0.262 * hs, -0.045, 0.29 * hs, 0.09, 0.24 * hs, look.hair)
    add('box', 'head', 0, 0.15 * hs, -0.115 * hs, 0.28 * hs, 0.2, 0.07, look.hair)
    for (const s of [-1, 1]) add('box', 'head', s * 0.138 * hs, 0.18 * hs, -0.04, 0.03, 0.12, 0.14, look.hair, 1) // sideburns
  }
  if (look.female) add('ball', 'head', 0, 0.2 * hs, -0.17 * hs, 0.15, 0.13, 0.12, look.hair) // bun
  // Face (full rigs only).
  const fz = 0.14 * hs
  for (const s of [-1, 1]) {
    add('ball', 'head', s * 0.062 * hs, 0.15 * hs, fz - 0.005, 0.075, 0.06, 0.035, '#f6f2ea', 2, 'eye')
    add('ball', 'head', s * 0.062 * hs, 0.15 * hs, fz + 0.012, 0.034, 0.04, 0.02, '#1e1612', 2, 'eye')
    add('box', 'head', s * 0.064 * hs, 0.205 * hs, fz + 0.003, 0.08, 0.022, 0.02, look.hair, 2, 'brow' + s)
    add('ball', 'head', s * 0.138 * hs, 0.12 * hs, 0, 0.04, 0.075, 0.06, look.skin, 1)
  }
  add('ball', 'head', 0, 0.1 * hs, fz + 0.01, 0.06, 0.095, 0.08, look.skin, 2)
  add('box', 'head', 0, 0.035 * hs, fz - 0.006, 0.08, 0.016, 0.02, '#6a2a24', 2, 'mouth')
  if (look.facial === 'moustache' || look.facial === 'chops') add('box', 'head', 0, 0.062 * hs, fz + 0.005, 0.13, 0.032, 0.035, look.hair, 1)
  if (look.facial === 'beard') add('box', 'head', 0, 0.0, 0.09 * hs, 0.22 * hs, 0.15, 0.13, look.hair, 0)
  if (look.facial === 'chops') for (const s of [-1, 1]) add('box', 'head', s * 0.125 * hs, 0.07 * hs, 0.05, 0.05, 0.13, 0.1, look.hair, 1)
  // Hats ride on the hat bone (a little spring over the head).
  const H = look.hatColor
  const top = 0.27 * hs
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
  } else if (look.hat === 'cap') {
    add('box', 'hat', 0, top + 0.02, 0, 0.3 * hs, 0.08, 0.3 * hs, H)
    add('box', 'hat', 0, top - 0.005, 0.17 * hs, 0.24 * hs, 0.02, 0.1, H)
  } else if (look.hat === 'bonnet') {
    add('ball', 'hat', 0, top - 0.06, -0.04, 0.36 * hs, 0.32 * hs, 0.34 * hs, H)
    add('box', 'hat', 0, top - 0.09, 0.115 * hs, 0.36 * hs, 0.24, 0.03, H)
  }
  // Pocket watch (left hand, only while checking it) and the bag (right hand).
  if (look.watch) add('ball', 'handL', 0, -0.06, 0.05, 0.06, 0.06, 0.02, '#d6a33c', 2, 'watch')
  if (look.bag === 'case') {
    add('box', 'handR', 0, -0.2, 0, 0.12, 0.3, 0.42, look.bagColor, 0, 'bag')
    add('box', 'handR', 0, -0.04, 0, 0.025, 0.03, 0.12, '#2a1c14', 1, 'bag')
  } else if (look.bag === 'carpet') {
    add('box', 'handR', 0, -0.18, 0, 0.18, 0.26, 0.36, look.bagColor, 0, 'bag')
    add('box', 'handR', 0, -0.04, 0, 0.03, 0.03, 0.16, '#6a5a3a', 1, 'bag')
  }

  // Never more than the slots: drop the least important (highest lod) first.
  for (const t of TYPES) {
    let n = parts.filter((p) => p.type === t).length
    while (n > SLOTS[t]) {
      const i = parts.findLastIndex((p) => p.type === t && p.lod > 0)
      parts.splice(i >= 0 ? i : parts.findLastIndex((p) => p.type === t), 1)
      n--
    }
  }
  return parts
}
