import { inputState } from './input.js'
import { player } from './player.js'
import { CAMERA, PHYSICS, RIDE } from './config.js'

// First-person camera (the only view): the camera is the player's eyes at
// CAMERA.eyeHeight of their current (ducking) height, looking along yaw/pitch.
// Feel is layered on top, all from the `feel` object the movement code writes:
//   roll     - sway of the car underfoot (riding.js), eased
//   bobY/X   - footfalls and ladder rungs (riderAudio.js / riding.js)
//   offsetY  - step smoothing while riding (riding.js)
//   dip      - landing squash: a spring kicked by kickDip(landing speed)
const state = { yaw: 0, pitch: 0 }
const TELEPORT_DISTANCE = 15 // a same-frame jump bigger than this is a respawn: snap

export const feel = { roll: 0, bobX: 0, bobY: 0, offsetY: 0 }
const dip = { y: 0, v: 0 }
let roll = 0

// Driven by the Bloxity `camera_sensitivity` setting.
let sensitivity = 1
export function setCameraSensitivity(value) {
  sensitivity = value
}
export const getCameraSensitivity = () => sensitivity

const followed = { x: 0, y: 0, z: 0 } // feet position the eye follows
const lastPlayerPos = { x: 0, y: 0, z: 0 }
let initialised = false
let rush = 0 // eased 0..1 run factor

export const getYaw = () => state.yaw
export const getPitch = () => state.pitch

// Floating-origin shift (origin.js): keep the smoothing state in the new coordinates.
export function shiftCamera(dx, dz) {
  followed.x -= dx
  followed.z -= dz
  lastPlayerPos.x -= dx
  lastPlayerPos.z -= dz
}

// Turns the view with the car the player rides on (its yaw change this frame).
export function addYaw(d) {
  state.yaw += d
}

// Looks the way the player's body faces (respawn, teleport).
export function syncYawToPlayer() {
  state.yaw = player.facing + Math.PI
  state.pitch = 0
}

// Landing squash: speed is the downward speed at touchdown (m/s).
export function kickDip(speed) {
  const D = CAMERA.dip
  dip.v -= Math.min(D.maxKick, speed * D.perSpeed)
  shake.kick = Math.min(1, shake.kick + Math.max(0, speed - 4) * 0.04)
}

// Phase 17c: camera shake. A steady rumble scaled by the train's speed (`setShake`, 0..1, set each frame) plus decaying kicks (`kickShake`
// for a blast, a heavy landing, a boss phase). A sum of two sines per axis: no allocation. `setShakeScale` is the preset's share
// (Low halves it) and reduced-motion turns it off.
const shake = { base: 0, kick: 0, scale: 1, t: 0 }
const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
export const setShake = (level) => {
  shake.base = level
}
export const kickShake = (amount) => {
  shake.kick = Math.min(1, shake.kick + amount)
}
export const setShakeScale = (k) => {
  shake.scale = k
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

export function update(camera, dt) {
  state.yaw -= inputState.look.dx * CAMERA.lookSensitivity * sensitivity
  state.pitch += inputState.look.dy * CAMERA.lookSensitivity * sensitivity
  inputState.look.dx = 0
  inputState.look.dy = 0
  inputState.zoom = 0 // first person only: the wheel and pinch do nothing
  state.pitch = clamp(state.pitch, -CAMERA.pitchLimit, CAMERA.pitchLimit)

  const p = player.renderPosition
  const jump = Math.hypot(p.x - lastPlayerPos.x, p.y - lastPlayerPos.y, p.z - lastPlayerPos.z)
  const teleported = initialised && jump > TELEPORT_DISTANCE
  lastPlayerPos.x = p.x
  lastPlayerPos.y = p.y
  lastPlayerPos.z = p.z

  followed.x = p.x
  followed.z = p.z
  if (!initialised || teleported || player.riding || player.mounted) followed.y = p.y // riding: exact (riding.js smooths steps itself)
  else followed.y += (p.y - followed.y) * (1 - Math.exp(-CAMERA.stepEase * dt))
  initialised = true

  // Landing squash spring.
  const D = CAMERA.dip
  const steps = dt > 1 / 50 ? 2 : 1
  const h = dt / steps
  for (let i = 0; i < steps; i++) {
    dip.v += (-D.stiffness * dip.y - D.damping * dip.v) * h
    dip.y += dip.v * h
  }
  dip.y = clamp(dip.y, -D.max, D.max)

  // Run framing: FOV widens a little at a run (walking speeds differ on and off the train).
  const speed = Math.hypot(player.velocity.x, player.velocity.z)
  const lo = player.riding ? RIDE.walkSpeed : PHYSICS.walkSpeed
  const hi = player.riding ? RIDE.runSpeed : PHYSICS.sprintSpeed
  const targetRush = player.grounded ? clamp((speed - lo) / (hi - lo), 0, 1) : rush
  rush += (targetRush - rush) * (1 - Math.exp(-CAMERA.speedEase * dt))
  // Portrait screens: widen the vertical FOV so the horizontal view never drops
  // below what a square screen sees (the cab controls stay in view on a phone).
  const aspect = camera.aspect
  const base = aspect >= 1 ? CAMERA.fov : Math.min(CAMERA.maxPortraitFov, (2 * Math.atan(Math.tan((CAMERA.fov * Math.PI) / 360) / aspect) * 180) / Math.PI)
  const fov = base + CAMERA.speedFov * rush
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov = fov
    camera.updateProjectionMatrix()
  }

  roll += (feel.roll - roll) * (1 - Math.exp(-CAMERA.rollEase * dt))
  const eyeY = followed.y + player.dims.height * CAMERA.eyeHeight + dip.y + feel.bobY + feel.offsetY
  // Side bob along the view's right vector.
  const rx = Math.cos(state.yaw) * feel.bobX
  const rz = -Math.sin(state.yaw) * feel.bobX
  const cp = Math.cos(state.pitch)
  shake.t += dt
  shake.kick *= Math.exp(-9 * dt)
  const amp = calm ? 0 : (shake.base * 0.45 + shake.kick) * shake.scale
  const sx = amp > 0.001 ? (Math.sin(shake.t * 37.1) + Math.sin(shake.t * 53.7 + 1.3)) * 0.007 * amp : 0
  const sy = amp > 0.001 ? (Math.sin(shake.t * 41.3 + 2.1) + Math.sin(shake.t * 61.9)) * 0.007 * amp : 0
  camera.position.set(followed.x + rx + sx, eyeY + sy, followed.z + rz)
  camera.lookAt(followed.x + rx - Math.sin(state.yaw) * cp, eyeY - Math.sin(state.pitch), followed.z + rz - Math.cos(state.yaw) * cp)
  if (roll || amp > 0.001) camera.rotateZ(roll + (amp > 0.001 ? Math.sin(shake.t * 29.3) * 0.006 * amp : 0))
}
