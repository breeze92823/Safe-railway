// The crew room's binary wire format (Phase 13c). Pure DataView code shared by the browser and the
// server (bundled by scripts/sync-shared.mjs). Little-endian. Everything is quantised to what a
// phone can show, so a snapshot of a full 3-player train is ~100 bytes (10 per second).
//
// SNAPSHOT (server -> clients, message "s"):
//   u8 type=1 | u32 simTime ms | f64 train s | f32 v | f32 a
//   engine: u16 pressure/65535 | u8 fire | u8 heat | u8 water | u8 tank (x255) | u16 coal x10
//           i8 throttleTarget x100 | i8 throttle x100 | u8 brakeTarget x255 | u8 brake x255 | u8 brakeForce x255
//           u8 flags (door 1, valve 2, burst 4, whistle 8, patch 16) | u8 warning x10
//           [patch: u8 time | u8 seams n | n x u8 hits]
//   run:    u8 state (0 running 1 arrived 2 payout) | u8 leg | u8 legs | i32 cash | u8 aboard | u8 stall s | u8 flags (tow 1) | u8 serial
//   hazards (Phase 15): u8 weather (0 clear 1 night 2 rain) | u8 incident id (0 none) | u8 incident kind (1 uncoupler 2 dynamite 3 herd 4 sand)
//   station: f32 s0 | u8 index | u8 stopped
//   poses:  u8 mask (bit = seat 0..2) then per seat in order: POSE (below, with the seat's index implied)
//
// POSE (client -> server, message "pose", and inside a snapshot): the avatar of one seat.
//   u8 flags (duck 1, sprint 2, ladder 4, grounded 8, ground-mode 16) | u8 car (car mode) | i16 x, y, z (cm, car space)
//   | u8 yaw (turns/256, relative to the car) | u8 speed (m/s x 10)
//   ground mode (flag 16, off the train: platform, desert): i32 x cm | i32 z cm | i16 y cm | u8 yaw (world) | u8 speed
export const POSE_MAX = 16

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const q8 = (v) => clamp(Math.round(v * 255), 0, 255)
const TAU = Math.PI * 2

export const STATE_CODE = { running: 0, arrived: 1, payout: 2 }
export const STATE_NAME = ['running', 'arrived', 'payout']

// --- Pose ------------------------------------------------------------------------------
// `p`: { flags, car, x, y, z, yaw (rad), speed (m/s) } -> bytes written at o; returns the new offset.
export function writePose(dv, o, p) {
  const ground = (p.flags & 16) !== 0
  dv.setUint8(o, p.flags & 255)
  if (ground) {
    dv.setInt32(o + 1, clamp(Math.round(p.x * 100), -2e9, 2e9), true)
    dv.setInt32(o + 5, clamp(Math.round(p.z * 100), -2e9, 2e9), true)
    dv.setInt16(o + 9, clamp(Math.round(p.y * 100), -32768, 32767), true)
    o += 11
  } else {
    dv.setUint8(o + 1, clamp(p.car | 0, 0, 31))
    dv.setInt16(o + 2, clamp(Math.round(p.x * 100), -32768, 32767), true)
    dv.setInt16(o + 4, clamp(Math.round(p.y * 100), -32768, 32767), true)
    dv.setInt16(o + 6, clamp(Math.round(p.z * 100), -32768, 32767), true)
    o += 8
  }
  const turns = ((p.yaw / TAU) % 1 + 1) % 1
  dv.setUint8(o, Math.round(turns * 256) & 255)
  dv.setUint8(o + 1, clamp(Math.round(p.speed * 10), 0, 255))
  return o + 2
}
export const poseSize = (flags) => ((flags & 16) !== 0 ? 13 : 10)

// Reads a pose at o into `out` (reused); returns the new offset. Invalid/short input -> -1.
export function readPose(dv, o, out) {
  if (o + 10 > dv.byteLength) return -1
  const flags = dv.getUint8(o) & 255
  if (o + poseSize(flags) > dv.byteLength) return -1
  out.flags = flags
  if (flags & 16) {
    out.car = 255
    out.x = dv.getInt32(o + 1, true) / 100
    out.z = dv.getInt32(o + 5, true) / 100
    out.y = dv.getInt16(o + 9, true) / 100
    o += 11
  } else {
    out.car = dv.getUint8(o + 1)
    out.x = dv.getInt16(o + 2, true) / 100
    out.y = dv.getInt16(o + 4, true) / 100
    out.z = dv.getInt16(o + 6, true) / 100
    o += 8
  }
  out.yaw = (dv.getUint8(o) / 256) * TAU
  out.speed = dv.getUint8(o + 1) / 10
  return o + 2
}

// --- Snapshot --------------------------------------------------------------------------
// `snap` is the sim's snapshot() (see crewSim.js); `poses` an array of 3 raw pose byte arrays or null.
// `buf` is a reusable Uint8Array (>= 160 bytes); returns the length written.
export function encodeSnap(buf, snap, poses) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let o = 0
  dv.setUint8(o++, 1)
  dv.setUint32(o, Math.round(snap.t * 1000) >>> 0, true), (o += 4)
  dv.setFloat64(o, snap.s, true), (o += 8)
  dv.setFloat32(o, snap.v, true), (o += 4)
  dv.setFloat32(o, snap.a, true), (o += 4)
  const e = snap.e
  dv.setUint16(o, Math.round(clamp(e.p, 0, 1) * 65535), true), (o += 2)
  for (const v of [e.f, e.h, e.w, e.k]) dv.setUint8(o++, q8(v))
  dv.setUint16(o, clamp(Math.round(e.c * 10), 0, 65535), true), (o += 2)
  dv.setInt8(o++, clamp(Math.round(e.tt * 100), -127, 127))
  dv.setInt8(o++, clamp(Math.round(e.th * 100), -127, 127))
  dv.setUint8(o++, q8(e.bt))
  dv.setUint8(o++, q8(e.br))
  dv.setUint8(o++, q8(e.bf))
  dv.setUint8(o++, (e.d ? 1 : 0) | (e.vl ? 2 : 0) | (e.bu ? 4 : 0) | (e.wh ? 8 : 0) | (e.pt ? 16 : 0))
  dv.setUint8(o++, clamp(Math.round(e.wn * 10), 0, 255))
  if (e.pt) {
    dv.setUint8(o++, clamp(Math.round(e.pt.time), 0, 255))
    dv.setUint8(o++, e.pt.seams.length)
    for (const h of e.pt.seams) dv.setUint8(o++, clamp(h, 0, 255))
  }
  const r = snap.run
  dv.setUint8(o++, STATE_CODE[r.state] ?? 0)
  dv.setUint8(o++, r.leg)
  dv.setUint8(o++, r.legs)
  dv.setInt32(o, r.cash | 0, true), (o += 4)
  dv.setUint8(o++, clamp(r.aboard, 0, 255))
  dv.setUint8(o++, clamp(Math.round(r.stall), 0, 255))
  dv.setUint8(o++, r.tow ? 1 : 0)
  dv.setUint8(o++, r.serial & 255)
  const hz = snap.hz
  dv.setUint8(o++, hz ? hz.w & 255 : 0)
  dv.setUint8(o++, hz ? hz.id & 255 : 0)
  dv.setUint8(o++, hz ? hz.k & 255 : 0)
  dv.setFloat32(o, snap.st.s0, true), (o += 4)
  dv.setUint8(o++, snap.st.i & 255)
  dv.setUint8(o++, snap.st.stopped ? 1 : 0)
  let mask = 0
  for (let i = 0; i < 3; i++) if (poses?.[i]) mask |= 1 << i
  dv.setUint8(o++, mask)
  for (let i = 0; i < 3; i++) {
    const p = poses?.[i]
    if (!p) continue
    buf.set(p, o)
    o += p.length
  }
  return o
}

// Decodes into `out` (reused: out.e, out.run, out.st, out.poses[3] each with .on). Returns false on junk.
export function decodeSnap(bytes, out) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (dv.byteLength < 57 || dv.getUint8(0) !== 1) return false
  let o = 1
  out.t = dv.getUint32(o, true) / 1000, (o += 4)
  out.s = dv.getFloat64(o, true), (o += 8)
  out.v = dv.getFloat32(o, true), (o += 4)
  out.a = dv.getFloat32(o, true), (o += 4)
  const e = out.e
  e.p = dv.getUint16(o, true) / 65535, (o += 2)
  e.f = dv.getUint8(o++) / 255
  e.h = dv.getUint8(o++) / 255
  e.w = dv.getUint8(o++) / 255
  e.k = dv.getUint8(o++) / 255
  e.c = dv.getUint16(o, true) / 10, (o += 2)
  e.tt = dv.getInt8(o++) / 100
  e.th = dv.getInt8(o++) / 100
  e.bt = dv.getUint8(o++) / 255
  e.br = dv.getUint8(o++) / 255
  e.bf = dv.getUint8(o++) / 255
  const fl = dv.getUint8(o++)
  e.d = (fl & 1) !== 0
  e.vl = (fl & 2) !== 0
  e.bu = (fl & 4) !== 0
  e.wh = (fl & 8) !== 0
  e.wn = dv.getUint8(o++) / 10
  e.pt = null
  if (fl & 16) {
    const time = dv.getUint8(o++)
    const n = dv.getUint8(o++)
    if (n > 8) return false
    const seams = e.ptSeams
    seams.length = n
    for (let i = 0; i < n; i++) seams[i] = dv.getUint8(o++)
    e.ptTime = time
    e.pt = seams
  }
  const r = out.run
  r.state = STATE_NAME[dv.getUint8(o++)] ?? 'running'
  r.leg = dv.getUint8(o++)
  r.legs = dv.getUint8(o++)
  r.cash = dv.getInt32(o, true), (o += 4)
  r.aboard = dv.getUint8(o++)
  r.stall = dv.getUint8(o++)
  r.tow = dv.getUint8(o++) & 1
  r.serial = dv.getUint8(o++)
  out.hz.w = dv.getUint8(o++)
  out.hz.id = dv.getUint8(o++)
  out.hz.k = dv.getUint8(o++)
  out.st.s0 = dv.getFloat32(o, true), (o += 4)
  out.st.i = dv.getUint8(o++)
  out.st.stopped = dv.getUint8(o++)
  const mask = dv.getUint8(o++)
  for (let i = 0; i < 3; i++) {
    const p = out.poses[i]
    p.on = (mask & (1 << i)) !== 0
    if (!p.on) continue
    o = readPose(dv, o, p)
    if (o < 0) return false
  }
  return true
}

export function newSnap() {
  const pose = () => ({ on: false, flags: 0, car: 0, x: 0, y: 0, z: 0, yaw: 0, speed: 0 })
  return {
    t: 0, s: 0, v: 0, a: 0,
    e: { p: 0, f: 0, h: 0, w: 0, k: 0, c: 0, tt: 0, th: 0, bt: 0, br: 0, bf: 0, d: false, vl: false, bu: false, wh: false, wn: 0, pt: null, ptSeams: [], ptTime: 0 },
    run: { state: 'running', leg: 0, legs: 0, cash: 0, aboard: 0, stall: 0, tow: 0, serial: 0 },
    st: { s0: 0, i: 0, stopped: 0 },
    hz: { w: 0, id: 0, k: 0 },
    poses: [pose(), pose(), pose()],
  }
}

// Server side: a pose from a client, validated and re-encoded (so only well-formed bytes are ever
// relayed). Returns a fresh Uint8Array, or null when it is junk.
const tmpPose = { flags: 0, car: 0, x: 0, y: 0, z: 0, yaw: 0, speed: 0 }
export function decodePoseBytes(bytes, maxCar = 3) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = readPose(dv, 0, tmpPose)
  if (end < 0 || end !== bytes.length) return null
  tmpPose.flags &= 31 // the action bits (5..7) are the AI crew's: a client can never set them
  if (!(tmpPose.flags & 16)) {
    if (tmpPose.car > maxCar) return null
    // Car space is a few metres: anything far outside the train is not a person standing on it.
    if (Math.abs(tmpPose.x) > 20 || Math.abs(tmpPose.z) > 40 || tmpPose.y < -5 || tmpPose.y > 12) return null
  }
  const out = new Uint8Array(POSE_MAX)
  const n = writePose(new DataView(out.buffer), 0, tmpPose)
  return out.slice(0, n)
}
