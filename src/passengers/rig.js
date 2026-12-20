import { Euler, Matrix4 } from 'three'
import { BONE, BONES } from './look.js'
import { CHARACTER } from '../config.js'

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
const BD = CHARACTER.body // bone lengths (short sturdy bodies, big heads)
const HIP_Y = BD.hipY
const SIT_DROP = Math.max(0, BD.hipY - BD.seat)
const HAT_TILT = 1.35 // a hat held in the hand: crown tipped toward the front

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
    // Inspection (Phase 6).
    present: 0, // 0..1 both hands held out in front (showing them)
    hatLift: 0, // 0..1 the right hand up at the hat brim
    hatHand: 0, // 1: the hat rides in the right hand (taken off)
    cuffed: 0, // 0..1 wrists behind the back
    struggle: 0, // 0..1 twisting and jerking against the hold
    drag: 0, // 0..1 leaning back, heels dug in
    protest: 0, // 0..1 arms flung up and out
    cross: 0, // 0..1 arms crossed (a huff)
    shake: 0, // 0..1 head shaking no
    nod: 0, // 0..1 nodding yes
    hold: 0, // 0..1 the right hand reaching out at waist height (the sheriff's grip)
    tick: 0, // s, drives the shakes and jerks
    // Bandits (Phase 7).
    ride: 0, // 0..1 astride a horse (the root sits on the saddle)
    aim: 0, // 0..1 the gun arm held out at (aimYaw, aimPitch), body relative
    aimYaw: 0,
    aimPitch: 0,
    aimHand: 1, // 1: the right hand holds the gun, -1: the left
    cower: 0, // 0..1 hunched forward, arms over the head (passengers in an attack)
    flail: 0, // 0..1 arms and legs flung about (a tumble from the saddle)
    splay: 0, // 0..1 legs straight out (sat or lying in the dust)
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
// Re-poses a joint already posed, blending its local rotation toward (rx, ry, rz) by k
// (the overrides above: cowering, flailing, aiming). The local rotation is recovered
// from parent^-1 x bone, then eased in Euler angles.
// An arm chain (shoulder, elbow, hand) is re-posed as a whole: the old locals are taken
// first (parent^-1 x bone), then each joint is rebuilt from its blended angles.
const Pinv = new Matrix4()
const LOC = [new Matrix4(), new Matrix4(), new Matrix4()]
const eb = new Euler()
const ANG = new Float32Array(9)
function blendArm(bones, sh, el, hd, sx, a, k) {
  if (k < 0.999) {
    Pinv.copy(bones[B.spine]).invert()
    LOC[0].multiplyMatrices(Pinv, bones[sh])
    Pinv.copy(bones[sh]).invert()
    LOC[1].multiplyMatrices(Pinv, bones[el])
    Pinv.copy(bones[el]).invert()
    LOC[2].multiplyMatrices(Pinv, bones[hd])
    for (let j = 0; j < 3; j++) {
      eb.setFromRotationMatrix(LOC[j], 'XYZ')
      ANG[j * 3] = eb.x + (a[j * 3] - eb.x) * k
      ANG[j * 3 + 1] = eb.y + (a[j * 3 + 1] - eb.y) * k
      ANG[j * 3 + 2] = eb.z + (a[j * 3 + 2] - eb.z) * k
    }
  } else ANG.set(a)
  joint(bones, sh, B.spine, sx, BD.shoulderY, 0, ANG[0], ANG[1], ANG[2])
  joint(bones, el, sh, 0, -BD.upper, 0, ANG[3], ANG[4], ANG[5])
  joint(bones, hd, el, 0, -BD.fore, 0, ANG[6], ANG[7], ANG[8])
}
const ARM = new Float32Array(9)
function arm(a0, a1, a2, b0, c0) {
  ARM[0] = a0
  ARM[1] = a1
  ARM[2] = a2
  ARM[3] = b0
  ARM[4] = ARM[5] = 0
  ARM[6] = c0
  ARM[7] = ARM[8] = 0
  return ARM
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
  const ride = smooth(pose.ride)
  const cow = smooth(pose.cower)
  const fl = pose.flail
  const aimK = smooth(pose.aim)
  const hy = (HIP_Y + bob - sit * SIT_DROP - (pose.climb >= 0 ? 0.04 : 0) - dip * 0.055) * (1 - ride) + ride * 0.04 - cow * sit * 0.1
  // Struggle: sharp twists and jerks (two incommensurate sines); dragged: lean back.
  const tk = pose.tick
  const st = pose.struggle
  const jerk = st * (Math.sin(tk * 9.3) * 0.7 + Math.sin(tk * 14.1 + 1) * 0.3)
  const drag = smooth(pose.drag)
  joint(bones, B.hips, 0, idle * shiftS * 0.025 + jerk * 0.04, hy, -sit * 0.04, 0, w * 0.1 * sn + jerk * 0.2, w * 0.04 * sn + idle * shiftS * 0.03 + w * 0.1 * (limpL * onL - limpR * onR))

  // Spine: lean, breathing, a counter twist to the hips.
  const breath = Math.sin(pose.breath) * 0.018
  const cross = smooth(pose.cross)
  // Aiming twists the spine part of the way round; the arm swings the rest.
  const twist = Math.max(-0.85, Math.min(0.85, pose.aimYaw * 0.55)) * aimK
  const flS = fl * Math.sin(tk * 8.3)
  joint(bones, B.spine, B.hips, 0, 0.05, 0, pose.lean + climbLean + breath - sit * 0.06 + w * 0.05 - drag * 0.32 + st * 0.12 * Math.sin(tk * 6.1) - cross * 0.05 + cow * 0.8 - flS * 0.3, -w * 0.16 * sn + pose.aside * 0.5 + jerk * 0.45 + twist, -w * 0.03 * sn + jerk * 0.12 + fl * 0.3 * Math.sin(tk * 5.1))
  joint(bones, B.neck, B.spine, 0, BD.neck, 0.0, -breath * 0.6 - climbLean * 0.6 + drag * 0.2 + cow * 0.35, 0, 0)
  const shake = pose.shake * 0.38 * Math.sin(tk * 11)
  const nod = pose.nod * 0.22 * Math.max(0, Math.sin(tk * 8))
  joint(bones, B.head, B.neck, 0, BD.headY, 0.01, pose.lookPitch + pose.watch * 0.45 - w * 0.04 + nod - jerk * 0.15, pose.lookYaw - pose.aside * 0.4 + shake - jerk * 0.3, cross * 0.08, 'YXZ')
  joint(bones, B.hat, B.head, 0, pose.hatBob, 0, 0, 0, 0)

  // Arms. Left: swing, watch. Right: swing, grab rail, wave.
  const sw = 0.4 * w
  const spread = 0.09 * build + idle * 0.03
  const reins = Math.max(sit, ride)
  const sitArm = reins * -0.22 - ride * 0.25
  const sitElbow = reins * -1.25
  const watch = smooth(pose.watch)
  const wave = smooth(pose.wave)
  const grab = smooth(pose.grab)
  const sx = BD.shoulderX * build
  // Inspection poses, each blended in over the everyday arm (present, cuffed, protest,
  // cross both arms; the hat and the sheriff's hold use the right one).
  const pr = smooth(pose.present)
  const cf = smooth(pose.cuffed)
  const pt = smooth(pose.protest) * (1 - cf)
  const hl = smooth(pose.hatLift)
  const hh = pose.hatHand * (1 - hl) * (1 - cf)
  const hd = smooth(pose.hold)
  const flail = Math.sin(tk * 7.2)
  const keep = (1 - pr) * (1 - cf) * (1 - cross) // how much of the everyday arm is left
  // Left arm (+X).
  const lx = (sn * sw + sitArm - watch * 0.55 + idle * 0.04) * keep - pr * 0.5 + cf * 0.5 - pt * 0.5 - cross * 0.6
  const lz = (spread + watch * 0.25) * keep - pr * 0.04 - cf * 0.3 + pt * (2.1 + 0.25 * flail) - cross * 0.1
  joint(bones, B.shoulderL, B.spine, sx, BD.shoulderY, 0, lx, -pr * 0.6, lz) // shown hands: the forearms turn in to meet
  joint(bones, B.elbowL, B.shoulderL, 0, -BD.upper, 0, (-0.18 - 0.22 * w * (1 + sn) * 0.5 + sitElbow - watch * 1.5) * keep - pr * 0.95 - cf * 0.3 - pt * 0.45 * (1 + flail) - cross * 0.3, 0, -cross * 1.45)
  joint(bones, B.handL, B.elbowL, 0, -BD.fore, 0, watch * 0.3 + pr * 0.8, 0, 0)
  // Right arm (-X): a raised wave (arm up and out), or the climb grab (up and forward).
  const waveT = Math.sin(pose.breath * 4.5)
  const rx = (-sn * sw * (1 - grab) + sitArm * (1 - wave) - grab * 2.3 - wave * 0.2) * keep * (1 - hl) * (1 - hd) - pr * 0.5 + cf * 0.5 - pt * 0.5 - cross * 0.6 - hl * 2.45 - hh * 0.35 - hd * 0.75
  const rz = (-spread - wave * 2.55) * keep * (1 - hl) + pr * 0.04 + cf * 0.3 - pt * (2.1 + 0.25 * Math.sin(tk * 7.2 + 2)) + cross * 0.1 - hl * 0.3 + hd * 0.15
  joint(bones, B.shoulderR, B.spine, -sx, BD.shoulderY, 0, rx, pr * 0.6, rz)
  const re = ((-0.18 - 0.22 * w * (1 - sn) * 0.5 + sitElbow) * (1 - wave) - grab * 0.35) * keep * (1 - hl) * (1 - hh) * (1 - hd) - pr * 0.95 - cf * 0.3 - pt * 0.45 * (1 + Math.sin(tk * 7.2 + 2)) - cross * 0.3 - hl * 1.25 - hh * 1.35 - hd * 0.35
  joint(bones, B.elbowR, B.shoulderR, 0, -BD.upper, 0, re, 0, wave * keep * (0.35 + 0.45 * waveT) + cross * 1.45)
  joint(bones, B.handR, B.elbowR, 0, -BD.fore, 0, pr * 0.8, 0, 0)
  // Cowering: both arms up over the head, hands clasped on the hat.
  if (cow > 0.001) {
    if (!(aimK > 0.5 && pose.aimHand < 0)) blendArm(bones, B.shoulderL, B.elbowL, B.handL, sx, arm(-2.5, 0, 0.55, -1.75, 0), cow)
    if (!(aimK > 0.5 && pose.aimHand > 0)) blendArm(bones, B.shoulderR, B.elbowR, B.handR, -sx, arm(-2.5, 0, -0.55, -1.75, 0), cow)
  }
  // Flailing (a tumble): arms flung about.
  if (fl > 0.001) {
    blendArm(bones, B.shoulderL, B.elbowL, B.handL, sx, arm(-1.4 + 0.9 * Math.sin(tk * 9.1), 0, 1.6 + 0.5 * Math.sin(tk * 7.3), -0.6 - 0.5 * Math.sin(tk * 11), 0), fl)
    blendArm(bones, B.shoulderR, B.elbowR, B.handR, -sx, arm(-1.4 + 0.9 * Math.sin(tk * 9.1 + 2.1), 0, -1.6 - 0.5 * Math.sin(tk * 7.3 + 2.1), -0.6 - 0.5 * Math.sin(tk * 11 + 2.1), 0), fl)
  }
  // Aiming: the gun arm held straight out at the target (rz swings it toward +X, the left).
  if (aimK > 0.001) {
    const left = pose.aimHand < 0
    const th = Math.max(left ? -0.5 : -1.75, Math.min(left ? 1.75 : 0.5, pose.aimYaw - twist))
    if (left) blendArm(bones, B.shoulderL, B.elbowL, B.handL, sx, arm(-1.5 - pose.aimPitch, 0, th, -0.08, 0.1), aimK)
    else blendArm(bones, B.shoulderR, B.elbowR, B.handR, -sx, arm(-1.5 - pose.aimPitch, 0, th, -0.08, 0.1), aimK)
  }
  // A hat taken off rides in the right hand, crown forward, brim up at the chest.
  // (The hat's parts sit ~0.27 m up the hat bone, so the bone is pulled back by that, rotated.)
  if (pose.hatHand > 0.5) joint(bones, B.hat, B.handR, 0, -0.07 - BD.hatUp * Math.cos(HAT_TILT), 0.04 - BD.hatUp * Math.sin(HAT_TILT), HAT_TILT, 0, 0)

  // Legs: walk swing with knee bend on the forward swing; sitting folds them; climbing lifts.
  const bentL = 0.08 + idle * (0.06 + 0.06 * shiftS)
  const bentR = 0.08 + idle * (0.06 - 0.06 * shiftS)
  // A bad leg swings less and stays stiff at the knee.
  const splay = smooth(pose.splay)
  const kickL = fl * 0.7 * Math.sin(tk * 10.3)
  const kickR = fl * 0.7 * Math.sin(tk * 9.1 + 1.7)
  const thighL = (-sn * 0.5 * w * (1 - 0.35 * limpL) - sit * 1.5 - liftL * 1.15 + liftR * 0.25) * (1 - ride) - ride * 1.0 + kickL
  const thighR = (sn * 0.5 * w * (1 - 0.35 * limpR) - sit * 1.5 - liftR * 1.15 + liftL * 0.25) * (1 - ride) - ride * 1.0 + kickR
  const kneeL = ((w * (0.12 + 0.75 * Math.max(0, cs)) * (1 - 0.65 * limpL) + sit * 1.5 + liftL * 1.45 + bentL * (1 - w)) * (1 - ride) + ride * 1.45) * (1 - splay) + splay * 0.1 + Math.abs(kickL) * 0.8
  const kneeR = ((w * (0.12 + 0.75 * Math.max(0, -cs)) * (1 - 0.65 * limpR) + sit * 1.5 + liftR * 1.45 + bentR * (1 - w)) * (1 - ride) + ride * 1.45) * (1 - splay) + splay * 0.1 + Math.abs(kickR) * 0.8
  const spreadL = 0.02 + sit * 0.04 + ride * 0.62 + splay * 0.2 + fl * 0.35
  joint(bones, B.hipL, B.hips, BD.hipX * build, -0.04, 0, thighL, 0, spreadL)
  joint(bones, B.kneeL, B.hipL, 0, -BD.thigh, 0, kneeL, 0, -ride * 0.45)
  joint(bones, B.footL, B.kneeL, 0, -BD.shin, 0, -(kneeL + thighL) * 0.85 * (1 - w * 0.6), 0, 0)
  joint(bones, B.hipR, B.hips, -BD.hipX * build, -0.04, 0, thighR, 0, -spreadL)
  joint(bones, B.kneeR, B.hipR, 0, -BD.thigh, 0, kneeR, 0, ride * 0.45)
  joint(bones, B.footR, B.kneeR, 0, -BD.shin, 0, -(kneeR + thighR) * 0.85 * (1 - w * 0.6), 0, 0)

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
