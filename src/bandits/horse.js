import { Euler, Matrix4 } from 'three'
import { HORSE } from '../config.js'

// Horses: chunky cartoon ponies built from the crowd's five shapes (crowd.js), posed
// procedurally like the passengers (rig.js). Character space: +Z forward, +Y up.
// Gaits blend by speed (trot -> canter -> gallop): each leg runs the cycle at its own
// phase offset (the footfall pattern of the gait), a stance sweep back and a swing
// forward with the lower leg folding; the body bobs and rocks with the gait, the head
// and neck nod against it, and the mane and tail hang on springs that stream out at
// speed. Standing still, the horse breathes, shifts and swishes its tail.

// Bones, parents first: [name, parent].
export const HBONES = [
  ['root', -1],
  ['body', 0],
  ['neck', 1],
  ['head', 2],
  ['legFL', 1],
  ['shinFL', 4],
  ['legFR', 1],
  ['shinFR', 6],
  ['legHL', 1],
  ['shinHL', 8],
  ['legHR', 1],
  ['shinHR', 10],
  ['tail', 1],
  ['tail2', 12],
  ['mane', 2],
  ['saddle', 1],
]
export const HB = Object.fromEntries(HBONES.map(([n], i) => [n, i]))
const D = { bodyY: 1.0, upper: 0.36, lower: 0.36, neck: 0.62, saddleY: 0.34 }
export const SADDLE_TOP = D.bodyY + D.saddleY // m above the ground standing still
// Legs: [upper bone, x, y, z, front?]
const LEGS = [
  [HB.legFL, 0.19, -0.2, 0.56, true],
  [HB.legFR, -0.19, -0.2, 0.56, true],
  [HB.legHL, 0.19, -0.18, -0.58, false],
  [HB.legHR, -0.19, -0.18, -0.58, false],
]
// Footfall offsets per gait (cycle fraction) for FL, FR, HL, HR, and the stance share.
const GAIT = {
  trot: { off: [0, 0.5, 0.5, 0], duty: 0.5, swing: 0.32, bob: 0.025, rock: 0.02, bobs: 2 },
  canter: { off: [0.38, 0.62, 0, 0.38], duty: 0.42, swing: 0.5, bob: 0.06, rock: 0.07, bobs: 1 },
  gallop: { off: [0.5, 0.62, 0, 0.12], duty: 0.34, swing: 0.72, bob: 0.08, rock: 0.11, bobs: 1 },
}

const e = new Euler()
const L = new Matrix4()
function joint(bones, i, parent, tx, ty, tz, rx, ry, rz) {
  L.makeRotationFromEuler(e.set(rx, ry, rz, 'XYZ'))
  L.elements[12] = tx
  L.elements[13] = ty
  L.elements[14] = tz
  bones[i].multiplyMatrices(bones[parent], L)
}

export function newHorsePose() {
  return {
    phase: 0, // gait cycle, cycles
    trot: 0, // gait weights (sum <= 1; the rest is standing)
    canter: 0,
    gallop: 0,
    turn: 0, // rad/s (lean into turns)
    t: 0, // s (idle motion)
    tail: 0, // tail spring (rad, lifted back)
    tailV: 0,
    mane: 0, // mane spring (rad)
    maneV: 0,
    rear: 0, // 0..1 head thrown up (spooked, rider shot off)
    legPh: new Float32Array(4), // each leg's cycle position 0..1 (for footfalls)
  }
}

export function newHorseBones() {
  return HBONES.map(() => new Matrix4())
}

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const fract = (x) => x - Math.floor(x)

// Fills the bones from the root (position x yaw x scale) and the pose.
export function poseHorse(pose, root, bones) {
  bones[0].copy(root)
  const wT = pose.trot
  const wC = pose.canter
  const wG = pose.gallop
  const moving = Math.min(1, wT + wC + wG)
  const ws = moving > 0.001 ? 1 / (wT + wC + wG) : 0
  const g = (k) => (GAIT.trot[k] * wT + GAIT.canter[k] * wC + GAIT.gallop[k] * wG) * ws
  const duty = moving ? g('duty') : 0.5
  const swing = moving ? g('swing') : 0
  const TAU = Math.PI * 2
  const ph = pose.phase
  // Body: bob (twice a cycle at the trot) and rock (pitch) with the gait; idle breathing.
  const bobs = wT > Math.max(wC, wG) ? 2 : 1
  const bob = moving * g('bob') * Math.sin(TAU * ph * bobs) || 0
  const rock = moving * g('rock') * Math.sin(TAU * ph + 1.2) || 0
  const breath = Math.sin(pose.t * 1.7) * 0.008 * (1 - moving)
  joint(bones, HB.body, 0, 0, D.bodyY + bob + breath - moving * 0.04, 0, rock, 0, -pose.turn * 0.08)
  // Neck and head nod against the rock; up and back when rearing.
  const nod = moving * Math.sin(TAU * ph + 2.6) * (0.05 + wG * 0.08)
  const graze = (1 - moving) * (0.08 + 0.05 * Math.sin(pose.t * 0.4))
  const rear = smooth(pose.rear)
  joint(bones, HB.neck, HB.body, 0, 0.16, 0.6, 0.72 + moving * 0.22 + nod + graze - rear * 0.55, 0, 0)
  joint(bones, HB.head, HB.neck, 0, D.neck, 0, -0.35 - nod * 0.5 + rear * 0.3, Math.sin(pose.t * 0.6) * 0.1 * (1 - moving), 0)
  // Legs.
  for (let i = 0; i < 4; i++) {
    const [bone, x, y, z, front] = LEGS[i]
    const p = moving ? fract(ph - g2(wT, wC, wG, ws, i)) : 0
    pose.legPh[i] = p
    let thigh = 0
    let knee = 0
    if (moving) {
      if (p < duty) {
        // Stance: the hoof planted, the leg sweeps from forward to back.
        const k = p / duty
        thigh = -swing + 2 * swing * k
      } else {
        // Swing: back to forward, the lower leg folding up on the way.
        const k = (p - duty) / (1 - duty)
        thigh = swing - 2 * swing * smooth(k)
        knee = Math.sin(Math.PI * k) * (front ? 1.25 : -1.0) * (0.5 + swing)
      }
    } else {
      // Standing: a hind leg cocked now and then.
      if (i === 3) knee = -0.25 * Math.max(0, Math.sin(pose.t * 0.23))
    }
    joint(bones, bone, HB.body, x, y, z, thigh + (front ? -rock : -rock * 0.5), 0, 0)
    joint(bones, bone + 1, bone, 0, -D.upper, 0, knee, 0, 0)
  }
  // Tail and mane on springs (driven in riders.js), lifted back at speed.
  joint(bones, HB.tail, HB.body, 0, 0.2, -0.78, 0.55 + pose.tail + wG * 0.5, Math.sin(pose.t * 2.3) * 0.25 * (1 - moving), 0)
  joint(bones, HB.tail2, HB.tail, 0, -0.3, 0, 0.2 + pose.tail * 0.6 + Math.sin(pose.t * 9 + ph * TAU) * 0.1 * moving, 0, 0)
  joint(bones, HB.mane, HB.neck, 0, 0, 0, pose.mane * 0.5, 0, pose.mane * 0.4)
  joint(bones, HB.saddle, HB.body, 0, D.saddleY, 0.02, -rock * 0.4, 0, 0)
}
function g2(wT, wC, wG, ws, i) {
  return (GAIT.trot.off[i] * wT + GAIT.canter.off[i] * wC + GAIT.gallop.off[i] * wG) * ws
}

// Gait weights for a ground speed (m/s), and the cycle rate (Hz).
export function gaitFor(speed, out) {
  const G = HORSE.gaits
  const s = Math.abs(speed)
  const st = smooth(s / G.trot)
  const toC = smooth((s - G.trot) / (G.canter - G.trot))
  const toG = smooth((s - G.canter) / (G.gallop - G.canter))
  out.trot = st * (1 - toC)
  out.canter = st * toC * (1 - toG)
  out.gallop = st * toC * toG
  const S = HORSE.stride
  const w = out.trot + out.canter + out.gallop
  const stride = w > 0.001 ? (S.trot * out.trot + S.canter * out.canter + S.gallop * out.gallop) / w : S.trot
  out.hz = Math.min(HORSE.maxHz, s / stride)
  return out
}

// Parts: { type, bone, x, y, z, sx, sy, sz, color, lod, tag, r }. lod: 0 always, 1 mid and
// closer, 2 full rigs only (eyes, nostrils, ear tips, stirrups).
export function horseParts(h) {
  const parts = []
  const add = (type, bone, x, y, z, sx, sy, sz, color, lod = 0, tag = '') => {
    const p = { type, bone: HB[bone], x, y, z, sx, sy, sz, color, lod, tag, r: null, pat: 0 }
    parts.push(p)
    return p
  }
  const C = h.coat
  const M = h.mane
  // Barrel, chest and rump.
  add('box', 'body', 0, 0, 0, 0.58, 0.56, 1.3, C)
  add('ball', 'body', 0, -0.03, 0.02, 0.66, 0.66, 1.45, C, 1) // round belly
  add('ball', 'body', 0, 0.02, 0.56, 0.6, 0.66, 0.55, C) // chest
  add('ball', 'body', 0, 0.04, -0.58, 0.64, 0.66, 0.62, C) // rump
  // Neck (the bone runs up it) and head.
  add('box', 'neck', 0, D.neck * 0.45, 0, 0.3, D.neck + 0.15, 0.42, C)
  add('box', 'head', 0, 0.06, 0.2, 0.3, 0.3, 0.58, C)
  add('ball', 'head', 0, -0.02, 0.45, 0.32, 0.3, 0.3, h.muzzle, 1) // muzzle
  add('ball', 'head', 0, 0.12, 0.02, 0.36, 0.34, 0.34, C, 1) // jowl
  if (h.blaze) add('box', 'head', 0, 0.21, 0.26, 0.08, 0.02, 0.42, '#f2ece2', 1)
  for (const s of [-1, 1]) {
    add('box', 'head', s * 0.1, 0.27, -0.04, 0.07, 0.17, 0.08, C, 1) // ears
    add('ball', 'head', s * 0.155, 0.13, 0.12, 0.06, 0.07, 0.07, '#1a1412', 2) // eyes
    add('ball', 'head', s * 0.07, -0.04, 0.6, 0.05, 0.05, 0.03, '#2a1a14', 2) // nostrils
  }
  // Mane along the neck, forelock.
  add('box', 'mane', 0, D.neck * 0.5, -0.2, 0.08, D.neck + 0.1, 0.12, M)
  add('box', 'mane', 0, D.neck * 0.2, -0.26, 0.06, 0.26, 0.1, M, 1)
  add('box', 'head', 0, 0.26, 0.08, 0.07, 0.08, 0.12, M, 1)
  // Tail.
  add('cyl', 'tail', 0, -0.16, 0, 0.11, 0.34, 0.11, M)
  add('cyl', 'tail2', 0, -0.2, 0, 0.13, 0.42, 0.11, M, 1)
  // Legs, socks, hooves.
  for (const leg of ['FL', 'FR', 'HL', 'HR']) {
    const hind = leg[0] === 'H'
    add('box', `leg${leg}`, 0, -D.upper / 2 + 0.02, hind ? -0.02 : 0, hind ? 0.2 : 0.17, D.upper + 0.12, hind ? 0.3 : 0.22, C)
    add('box', `shin${leg}`, 0, -D.lower / 2 + 0.02, 0, 0.12, D.lower, 0.13, h.socks?.includes(leg) ? '#efe8dc' : C)
    add('box', `shin${leg}`, 0, -D.lower + 0.03, 0.02, 0.15, 0.1, 0.17, HORSE.hoof)
  }
  // Tack: blanket, saddle (seat, horn, cantle), bedroll, stirrups, reins.
  add('box', 'saddle', 0, -0.06, 0, 0.66, 0.05, 0.62, h.blanket)
  add('box', 'saddle', 0, 0.0, 0.02, 0.48, 0.08, 0.5, HORSE.saddle)
  add('box', 'saddle', 0, 0.06, -0.22, 0.4, 0.12, 0.08, HORSE.saddle, 1) // cantle
  add('cyl', 'saddle', 0, 0.12, 0.25, 0.05, 0.16, 0.05, HORSE.saddle, 1) // horn
  add('cyl', 'saddle', 0, 0.06, -0.38, 0.44, 0.14, 0.14, h.roll, 1, 'roll').r = ROLL
  for (const s of [-1, 1]) {
    add('box', 'saddle', s * 0.3, -0.3, 0.04, 0.03, 0.5, 0.04, HORSE.saddle, 1) // stirrup leathers
    add('box', 'saddle', s * 0.3, -0.56, 0.04, 0.06, 0.04, 0.12, '#3a3632', 2) // stirrups
    add('box', 'head', s * 0.15, -0.02, 0.38, 0.02, 0.06, 0.04, HORSE.saddle, 2) // bit rings
  }
  add('box', 'neck', 0, D.neck * 0.75, 0.24, 0.32, 0.03, 0.03, HORSE.saddle, 2) // reins over the neck
  add('box', 'body', 0, -0.22, 0.2, 0.62, 0.06, 0.1, HORSE.saddle, 1) // cinch
  return parts
}
const ROLL = (() => {
  const m = new Matrix4().makeRotationFromEuler(new Euler(0, 0, Math.PI / 2)).elements
  return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]])
})()

// A random horse.
export function makeHorse(rand) {
  const pick = (list) => list[Math.floor(rand() * list.length)]
  const coat = pick(HORSE.coats)
  const light = coat === '#d8d0c4' || coat === '#b08050'
  const socks = []
  for (const l of ['FL', 'FR', 'HL', 'HR']) if (rand() < 0.25) socks.push(l)
  return {
    coat,
    mane: light ? pick(['#3a2a1c', '#e8e0d0']) : pick(HORSE.manes),
    muzzle: light ? '#8a7a6a' : '#2a1e18',
    blaze: rand() < 0.45,
    socks,
    blanket: pick(HORSE.blanket),
    roll: pick(['#7a6a4a', '#5a4a3a', '#4a5a3a']),
    voice: 0.9 + rand() * 0.2,
  }
}
