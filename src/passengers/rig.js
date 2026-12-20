import { Euler, Matrix4 } from 'three'
import { BONE, BONES } from './look.js'

// Procedural posing. A pose is a handful of numbers a passenger's behaviour
// sets each update (walk amount and phase, sit, climb progress, wave, watch,
// head look, blink, spring states); poseBones() turns it into bone matrices
// from a root matrix, with no allocation. Poses blend by easing those numbers,
// so walk -> idle -> sit never snaps.
// Character space: +Z forward, +Y up, +X the character's left; feet at the origin.
// A positive X rotation swings a limb backward.

const e = new Euler()
const L = new Matrix4()
const TAU = Math.PI * 2
const HIP_Y = 0.92

export function newPose() {
  return {
    walk: 0, // 0..1 blend of the walk cycle
    phase: 0, // walk cycle (rad): left leg forward at pi/2
    sit: 0, // 0..1
    climb: -1, // 0..1 progress of a climb up (or down) the coach step, -1 = not climbing
    lead: 1, // +1: left leg leads the climb
    grab: 0, // 0..1 the right hand reaches for the grab rail
    wave: 0, // 0..1 left behind on the platform: waves the train off
    watch: 0, // 0..1 checking a pocket watch
    lookYaw: 0,
    lookPitch: 0,
    blink: 0,
    tail: 0, // coat-tail swing (spring), rad
    hatBob: 0, // m
    shift: 0, // idle weight shift phase (rad)
    breath: 0, // rad
    lean: 0, // forward lean (rad)
    aside: 0, // 0..1 squeezing aside for the player (shoulders turned)
    limp: 0, // -1..1: +1 favours the left leg, -1 the right (a faked limp swaps sides now and then)
    talk: 0, // 0..1 mouth open (talking)
  }
}

export function newBones() {
  return BONES.map(() => new Matrix4())
}

function joint(bones, i, parent, tx, ty, tz, rx, ry, rz, order = 'XYZ') {
  L.makeRotationFromEuler(e.set(rx, ry, rz, order))
  L.elements[12] = tx
  L.elements[13] = ty
  L.elements[14] = tz
  bones[i].multiplyMatrices(bones[parent], L)
}

const B = BONE
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

// Fills bones from the root matrix (space x position x yaw x scale) and the pose.
export function poseBones(pose, root, bones, build) {
  bones[0].copy(root)
  const w = pose.walk
  const ph = pose.phase
  const sn = Math.sin(ph)
  const cs = Math.cos(ph)
  const sit = smooth(pose.sit)
  const idle = (1 - w) * (1 - sit)

  // Climb: two steps, the lead leg first. c in 0..1.
  let lift = [0, 0]
  let climbLean = 0
  if (pose.climb >= 0) {
    const c = pose.climb
    for (let k = 0; k < 2; k++) {
      const s = Math.max(0, Math.min(1, (c - k * 0.45) / 0.55))
      lift[k] = Math.sin(Math.PI * Math.min(1, s * 1.15))
    }
    climbLean = 0.22 * Math.sin(Math.PI * c)
  }
  const leadL = pose.lead > 0
  const liftL = leadL ? lift[0] : lift[1]
  const liftR = leadL ? lift[1] : lift[0]

  // Hips: walk bob and sway, idle weight shift, sitting drops them onto the seat.
  const shiftS = Math.sin(pose.shift)
  const bob = w * 0.035 * Math.cos(2 * ph)
  // Limp: the body dips and rolls toward the bad leg while it carries the weight.
  const limpL = Math.max(0, pose.limp)
  const limpR = Math.max(0, -pose.limp)
  const onL = Math.max(0, -cs)
  const onR = Math.max(0, cs)
  const dip = w * (limpL * onL + limpR * onR)
  const hy = HIP_Y + bob - sit * 0.37 - (pose.climb >= 0 ? 0.04 : 0) - dip * 0.055
  joint(bones, B.hips, 0, idle * shiftS * 0.025, hy, -sit * 0.04, 0, w * 0.1 * sn, w * 0.04 * sn + idle * shiftS * 0.03 + w * 0.1 * (limpL * onL - limpR * onR))

  // Spine: lean, breathing, a counter twist to the hips.
  const breath = Math.sin(pose.breath) * 0.018
  joint(bones, B.spine, B.hips, 0, 0.05, 0, pose.lean + climbLean + breath - sit * 0.06 + w * 0.05, -w * 0.16 * sn + pose.aside * 0.5, -w * 0.03 * sn)
  joint(bones, B.neck, B.spine, 0, 0.56, 0.0, -breath * 0.6 - climbLean * 0.6, 0, 0)
  joint(bones, B.head, B.neck, 0, 0.08, 0.01, pose.lookPitch + pose.watch * 0.45 - w * 0.04, pose.lookYaw - pose.aside * 0.4, 0, 'YXZ')
  joint(bones, B.hat, B.head, 0, pose.hatBob, 0, 0, 0, 0)

  // Arms. Left: swing, watch. Right: swing, grab rail, wave.
  const sw = 0.4 * w
  const spread = 0.09 * build + idle * 0.03
  const sitArm = sit * -0.22
  const sitElbow = sit * -1.25
  const watch = smooth(pose.watch)
  const wave = smooth(pose.wave)
  const grab = smooth(pose.grab)
  const sx = 0.235 * build
  // Left arm (+X).
  joint(bones, B.shoulderL, B.spine, sx, 0.5, 0, sn * sw + sitArm - watch * 0.55 + idle * 0.04, 0, spread + watch * 0.25)
  joint(bones, B.elbowL, B.shoulderL, 0, -0.285, 0, -0.18 - 0.22 * w * (1 + sn) * 0.5 + sitElbow - watch * 1.5, 0, 0)
  joint(bones, B.handL, B.elbowL, 0, -0.27, 0, watch * 0.3, 0, 0)
  // Right arm (-X): a raised wave (arm up and out), or the climb grab (up and forward).
  const waveT = Math.sin(pose.breath * 4.5)
  joint(bones, B.shoulderR, B.spine, -sx, 0.5, 0, -sn * sw * (1 - grab) + sitArm * (1 - wave) - grab * 2.3 - wave * 0.2, 0, -spread - wave * 2.55)
  joint(bones, B.elbowR, B.shoulderR, 0, -0.285, 0, (-0.18 - 0.22 * w * (1 - sn) * 0.5 + sitElbow) * (1 - wave) - grab * 0.35, 0, wave * (0.35 + 0.45 * waveT))
  joint(bones, B.handR, B.elbowR, 0, -0.27, 0, 0, 0, 0)

  // Legs: walk swing with knee bend on the forward swing; sitting folds them; climbing lifts.
  const bentL = 0.08 + idle * (0.06 + 0.06 * shiftS)
  const bentR = 0.08 + idle * (0.06 - 0.06 * shiftS)
  // A bad leg swings less and stays stiff at the knee.
  const thighL = -sn * 0.5 * w * (1 - 0.35 * limpL) - sit * 1.5 - liftL * 1.15 + liftR * 0.25
  const thighR = sn * 0.5 * w * (1 - 0.35 * limpR) - sit * 1.5 - liftR * 1.15 + liftL * 0.25
  const kneeL = w * (0.12 + 0.75 * Math.max(0, cs)) * (1 - 0.65 * limpL) + sit * 1.5 + liftL * 1.45 + bentL * (1 - w)
  const kneeR = w * (0.12 + 0.75 * Math.max(0, -cs)) * (1 - 0.65 * limpR) + sit * 1.5 + liftR * 1.45 + bentR * (1 - w)
  joint(bones, B.hipL, B.hips, 0.1, -0.04, 0, thighL, 0, 0.02 + sit * 0.04)
  joint(bones, B.kneeL, B.hipL, 0, -0.43, 0, kneeL, 0, 0)
  joint(bones, B.footL, B.kneeL, 0, -0.43, 0, -(kneeL + thighL) * 0.85 * (1 - w * 0.6), 0, 0)
  joint(bones, B.hipR, B.hips, -0.1, -0.04, 0, thighR, 0, -0.02 - sit * 0.04)
  joint(bones, B.kneeR, B.hipR, 0, -0.43, 0, kneeR, 0, 0)
  joint(bones, B.footR, B.kneeR, 0, -0.43, 0, -(kneeR + thighR) * 0.85 * (1 - w * 0.6), 0, 0)

  // Coat tails hang from the back of the hips, swinging with the spring and the legs.
  const tail = 0.1 + pose.tail + sit * 0.5
  joint(bones, B.tailL, B.hips, 0.09 * build, 0.02, -0.12, tail + Math.max(0, -thighL) * 0.4, 0, 0.04)
  joint(bones, B.tailR, B.hips, -0.09 * build, 0.02, -0.12, tail + Math.max(0, -thighR) * 0.4, 0, -0.04)
}

// Writes one part's matrix (bone x translate x [rotate] x scale x fade) into out at o.
export function partMatrix(bone, part, fade, sy, out, o) {
  const m = bone.elements
  const fx = part.sx * fade
  const fy = part.sy * fade * sy
  const fz = part.sz * fade
  const r = part.r
  if (r) {
    // Columns of bone3x3 x R, each scaled.
    out[o] = (m[0] * r[0] + m[4] * r[1] + m[8] * r[2]) * fx
    out[o + 1] = (m[1] * r[0] + m[5] * r[1] + m[9] * r[2]) * fx
    out[o + 2] = (m[2] * r[0] + m[6] * r[1] + m[10] * r[2]) * fx
    out[o + 4] = (m[0] * r[3] + m[4] * r[4] + m[8] * r[5]) * fy
    out[o + 5] = (m[1] * r[3] + m[5] * r[4] + m[9] * r[5]) * fy
    out[o + 6] = (m[2] * r[3] + m[6] * r[4] + m[10] * r[5]) * fy
    out[o + 8] = (m[0] * r[6] + m[4] * r[7] + m[8] * r[8]) * fz
    out[o + 9] = (m[1] * r[6] + m[5] * r[7] + m[9] * r[8]) * fz
    out[o + 10] = (m[2] * r[6] + m[6] * r[7] + m[10] * r[8]) * fz
  } else {
    out[o] = m[0] * fx
    out[o + 1] = m[1] * fx
    out[o + 2] = m[2] * fx
    out[o + 4] = m[4] * fy
    out[o + 5] = m[5] * fy
    out[o + 6] = m[6] * fy
    out[o + 8] = m[8] * fz
    out[o + 9] = m[9] * fz
    out[o + 10] = m[10] * fz
  }
  out[o + 3] = 0
  out[o + 7] = 0
  out[o + 11] = 0
  const x = part.x
  const y = part.y
  const z = part.z
  out[o + 12] = m[0] * x + m[4] * y + m[8] * z + m[12]
  out[o + 13] = m[1] * x + m[5] * y + m[9] * z + m[13]
  out[o + 14] = m[2] * x + m[6] * y + m[10] * z + m[14]
  out[o + 15] = 1
}

// out(o) = a (Matrix4) x b(bo), both affine.
export function mulAffine(a, b, bo, out, o) {
  const m = a.elements
  for (let c = 0; c < 4; c++) {
    const b0 = b[bo + c * 4]
    const b1 = b[bo + c * 4 + 1]
    const b2 = b[bo + c * 4 + 2]
    const w = c === 3 ? 1 : 0
    out[o + c * 4] = m[0] * b0 + m[4] * b1 + m[8] * b2 + m[12] * w
    out[o + c * 4 + 1] = m[1] * b0 + m[5] * b1 + m[9] * b2 + m[13] * w
    out[o + c * 4 + 2] = m[2] * b0 + m[6] * b1 + m[10] * b2 + m[14] * w
    out[o + c * 4 + 3] = w
  }
}

export { TAU }
