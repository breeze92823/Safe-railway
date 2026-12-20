import { Matrix4, Vector3 } from 'three'
import { RAGDOLL } from '../config.js'

// Ragdolls (Phase 8): a verlet body of 7 points (head, two shoulders, two hips, two feet) held
// together by 11 distance constraints (the shoulder and hip pairs are cross-braced so the
// torso keeps its shape). It tumbles, bounces on the terrain and slides to a stop; the rig it
// drives (a bandit's bones, drawn by riders.js) is posed from the body's up and side
// axes. Capped (RAGDOLL.max, one on Low) and only started near the camera: the pool
// is allocated once, a step costs a few hundred multiplications, nothing is allocated per frame.
//
// Rest pose in rig units (y up, +z the way he faces), scaled by the bandit's size.
const REST = [
  [0, 1.5, 0.02], // head
  [-0.27, 1.2, 0], // left shoulder
  [0.27, 1.2, 0], // right shoulder
  [-0.16, 0.58, 0], // left hip
  [0.16, 0.58, 0], // right hip
  [-0.16, 0.04, 0], // left foot
  [0.16, 0.04, 0], // right foot
]
const HIP_Y = 0.58 // rig-local height of the hips' middle: the origin the root matrix pivots about
// Constraint pairs.
const LINKS = [
  [1, 2], [3, 4], [1, 3], [2, 4], [1, 4], [2, 3], // torso box with cross braces
  [0, 1], [0, 2], // head to the shoulders
  [3, 5], [4, 6], // legs
  [5, 6], // feet apart (soft by nature of the pose)
]
const N = REST.length
const RAD = 0.13 // m (x scale) a point is above the ground when resting

function makeBody(id) {
  return { id, alive: false, scale: 1, pos: new Float32Array(N * 3), prev: new Float32Array(N * 3), len: new Float32Array(LINKS.length), still: 0, t: 0, settled: false, hits: 0, impact: 0 }
}

export function createRagdolls({ terrain, quality }) {
  const bodies = Array.from({ length: RAGDOLL.max }, (_, i) => makeBody(i))
  const up = new Vector3()
  const side = new Vector3()
  const fwd = new Vector3()
  const tmp = new Vector3()

  const cap = () => (quality() < 0.2 ? RAGDOLL.lowMax : RAGDOLL.max)
  const active = () => bodies.filter((b) => b.alive).length

  // A body at feet (x, y, z) facing yaw (rig +z), moving v, spinning about its own side axis at `spin` rad/s.
  function launch(x, y, z, yaw, scale, vx, vy, vz, spin, tilt = 0) {
    if (active() >= cap()) return null
    const b = bodies.find((q) => !q.alive)
    if (!b) return null
    b.alive = true
    b.scale = scale
    b.still = 0
    b.t = 0
    b.settled = false
    b.hits = 0
    b.impact = 0
    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    const ct = Math.cos(tilt)
    const st = Math.sin(tilt)
    // The side axis (rig +x) in the world for the spin.
    const ax = cy
    const az = -sy
    for (let i = 0; i < N; i++) {
      let [rx, ry, rz] = REST[i]
      // Tilt back (about the side axis) as launched from the saddle, then yaw.
      const hy = ry - HIP_Y
      const ty = hy * ct - rz * st
      const tz = hy * st + rz * ct
      const lx = rx * scale
      const ly = (ty + HIP_Y) * scale
      const lz = tz * scale
      const wx = x + lx * cy + lz * sy
      const wz = z - lx * sy + lz * cy
      const o = i * 3
      b.pos[o] = wx
      b.pos[o + 1] = y + ly
      b.pos[o + 2] = wz
      // Velocity of this point: the body's plus the spin about the hips' side axis: w x r.
      const rY = ly - HIP_Y * scale
      const rZ = lz
      // spin about +x axis: w x r = (0, -w*rZ, w*rY) in the yawed frame (rZ forward, rY up).
      const dvy = -spin * rZ
      const dvf = spin * rY
      const pvx = vx + dvf * sy
      const pvy = vy + dvy
      const pvz = vz + dvf * cy
      b.prev[o] = b.pos[o] - pvx * (1 / 60)
      b.prev[o + 1] = b.pos[o + 1] - pvy * (1 / 60)
      b.prev[o + 2] = b.pos[o + 2] - pvz * (1 / 60)
    }
    void ax
    void az
    for (let k = 0; k < LINKS.length; k++) {
      const [i, j] = LINKS[k]
      const dx = REST[i][0] - REST[j][0]
      const dy = REST[i][1] - REST[j][1]
      const dz = REST[i][2] - REST[j][2]
      b.len[k] = Math.hypot(dx, dy, dz) * scale
    }
    return b
  }

  // Advances one frame in sub-steps of at most 1/60 s. Returns true while it still moves.
  function step(b, dt) {
    if (!b.alive || b.settled) return false
    b.t += dt
    let n = Math.max(1, Math.ceil(dt * 60))
    const h = dt / n
    const g = RAGDOLL.gravity * h * h
    const R = RAD * b.scale
    let speed = 0
    while (n--) {
      for (let i = 0; i < N; i++) {
        const o = i * 3
        const x = b.pos[o]
        const y = b.pos[o + 1]
        const z = b.pos[o + 2]
        const vx = (x - b.prev[o]) * RAGDOLL.damping
        const vy = (y - b.prev[o + 1]) * RAGDOLL.damping
        const vz = (z - b.prev[o + 2]) * RAGDOLL.damping
        b.prev[o] = x
        b.prev[o + 1] = y
        b.prev[o + 2] = z
        b.pos[o] = x + vx
        b.pos[o + 1] = y + vy + g
        b.pos[o + 2] = z + vz
      }
      for (let it = 0; it < RAGDOLL.iterations; it++) {
        for (let k = 0; k < LINKS.length; k++) {
          const a = LINKS[k][0] * 3
          const c = LINKS[k][1] * 3
          const dx = b.pos[c] - b.pos[a]
          const dy = b.pos[c + 1] - b.pos[a + 1]
          const dz = b.pos[c + 2] - b.pos[a + 2]
          const d = Math.hypot(dx, dy, dz) || 1e-6
          const f = (d - b.len[k]) / d / 2
          b.pos[a] += dx * f
          b.pos[a + 1] += dy * f
          b.pos[a + 2] += dz * f
          b.pos[c] -= dx * f
          b.pos[c + 1] -= dy * f
          b.pos[c + 2] -= dz * f
        }
        collide(b, R)
      }
    }
    for (let i = 0; i < N; i++) {
      const o = i * 3
      speed += Math.hypot(b.pos[o] - b.prev[o], b.pos[o + 1] - b.prev[o + 1], b.pos[o + 2] - b.prev[o + 2]) / h
    }
    speed /= N
    b.speed = speed
    if (speed < RAGDOLL.still) b.still += dt
    else b.still = 0
    if (b.still > RAGDOLL.rest || b.t > RAGDOLL.max_time) b.settled = true
    return !b.settled
  }

  function collide(b, R) {
    for (let i = 0; i < N; i++) {
      const o = i * 3
      const gy = terrain.heightAt(b.pos[o], b.pos[o + 2]) + R
      if (b.pos[o + 1] >= gy) continue
      const vy = b.pos[o + 1] - b.prev[o + 1]
      b.pos[o + 1] = gy
      // Bounce and slide: keep a share of the ground speed.
      b.prev[o + 1] = gy + vy * RAGDOLL.bounce
      const k = 1 - RAGDOLL.friction
      b.prev[o] += (b.pos[o] - b.prev[o]) * k * 0.5
      b.prev[o + 2] += (b.pos[o + 2] - b.prev[o + 2]) * k * 0.5
      if (-vy * 60 > b.impact) b.impact = -vy * 60
    }
  }

  // Root matrix for the rig: pivot at the hips' middle, up from hips to shoulders, side from
  // left to right shoulder, forward completes a right-handed basis.
  function matrix(b, out) {
    const p = b.pos
    // Shoulder and hip middles.
    const smx = (p[3] + p[6]) / 2
    const smy = (p[4] + p[7]) / 2
    const smz = (p[5] + p[8]) / 2
    const hmx = (p[9] + p[12]) / 2
    const hmy = (p[10] + p[13]) / 2
    const hmz = (p[11] + p[14]) / 2
    up.set(smx - hmx, smy - hmy, smz - hmz).normalize()
    side.set(p[6] + p[12] - p[3] - p[9], p[7] + p[13] - p[4] - p[10], p[8] + p[14] - p[5] - p[11]).normalize()
    // Make the side axis perpendicular to up, then forward = side x up (rig +z when x is to his right? see riders.js).
    side.addScaledVector(up, -side.dot(up)).normalize()
    fwd.crossVectors(side, up)
    const s = b.scale
    const e = out.elements
    // Columns: x = side * s, y = up * s, z = fwd * s; translation = hips - basis * (0, HIP_Y, 0) * s.
    e[0] = side.x * s
    e[1] = side.y * s
    e[2] = side.z * s
    e[3] = 0
    e[4] = up.x * s
    e[5] = up.y * s
    e[6] = up.z * s
    e[7] = 0
    e[8] = fwd.x * s
    e[9] = fwd.y * s
    e[10] = fwd.z * s
    e[11] = 0
    e[12] = hmx - up.x * HIP_Y * s
    e[13] = hmy - up.y * HIP_Y * s
    e[14] = hmz - up.z * HIP_Y * s
    e[15] = 1
    return out
  }

  // Rest position of the hips' middle (render space): where a settled body lies.
  function hips(b, out) {
    const p = b.pos
    return out.set((p[9] + p[12]) / 2, (p[10] + p[13]) / 2, (p[11] + p[14]) / 2)
  }
  // How hard the body last hit the ground (m/s), then cleared.
  function takeImpact(b) {
    const v = b.impact
    b.impact = 0
    return v
  }
  // Shifts everything (floating origin).
  function shift(dx, dz) {
    for (const b of bodies) {
      if (!b.alive) continue
      for (let i = 0; i < N; i++) {
        b.pos[i * 3] -= dx
        b.pos[i * 3 + 2] -= dz
        b.prev[i * 3] -= dx
        b.prev[i * 3 + 2] -= dz
      }
    }
  }
  // Speed of the points: where a body in the air is heading (for the first frames).
  function velocity(b, out) {
    const p = b.pos
    const q = b.prev
    return out.set(((p[9] + p[12] - q[9] - q[12]) / 2) * 60, ((p[10] + p[13] - q[10] - q[13]) / 2) * 60, ((p[11] + p[14] - q[11] - q[14]) / 2) * 60)
  }
  function release(b) {
    b.alive = false
  }
  void Matrix4
  void tmp
  return { launch, step, matrix, hips, takeImpact, shift, velocity, release, bodies, get active() { return active() } }
}
