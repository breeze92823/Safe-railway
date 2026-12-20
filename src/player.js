import { inputState } from './input.js'
import { getYaw, syncYawToPlayer } from './camera.js'
import { RAPIER, alpha, onTick, world } from './physics.js'
import { PHYSICS, PLAYER_DIMS, SPAWN, SPAWN_FACING } from './config.js'

// The local player singleton, mutated in place. A kinematic Rapier capsule
// driven by Rapier's KinematicCharacterController: it slides along walls,
// autosteps small ledges, climbs slopes up to PHYSICS.maxSlope, snaps down
// steps and shoves dynamic bodies (crates, balls) with PHYSICS.pushMass.
// Gravity, jumping (with coyote time and a jump buffer) and acceleration are
// ours; collision resolution is Rapier's. Stepped once per physics tick.
export const player = {
  position: { x: 0, y: 0, z: 0 }, // capsule base (feet), at the latest tick
  renderPosition: { x: 0, y: 0, z: 0 }, // feet, interpolated for this frame
  velocity: { x: 0, y: 0, z: 0 },
  grounded: true,
  mounted: false, // on a horse (combat/recover.js moves the player)
  friction: 0, // m/s^2 override for the ground slow-down (a rolling fall); 0 = the usual
  riding: false, // on the train: train/riding.js moves the player in the frame of the car underfoot
  facing: SPAWN_FACING, // yaw the body faces, radians (always the view's: first person)
  dims: { ...PLAYER_DIMS }, // height shrinks while ducking (riding.js)
  ducking: false, // set by riding.js from C / the DUCK button
  surface: 'sand', // what the feet stand on: sand | wood | metal | coal (footsteps)
  offSurface: 'sand', // the same off the train (a station platform is wood): set by the station each frame
  onRoof: false,
  climbing: false, // on a ladder
  landImpact: 0, // m/s downward at the last touchdown; consumed by riderAudio.js
  carry: { x: 0, z: 0 }, // world velocity of the floor underfoot (the train car), for effects
}

const HALF = PLAYER_DIMS.height / 2 // capsule centre above the feet
const prev = { x: 0, y: 0, z: 0 }
let body = null
let collider = null
let controller = null
let sinceGrounded = 0
let jumpQueued = 0 // s left on a buffered jump

export function createPlayerBody() {
  const r = PLAYER_DIMS.radius
  body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(SPAWN.x, SPAWN.y + HALF, SPAWN.z))
  collider = world.createCollider(RAPIER.ColliderDesc.capsule(HALF - r, r).setFriction(0), body)

  controller = world.createCharacterController(0.02)
  controller.setUp({ x: 0, y: 1, z: 0 })
  controller.enableAutostep(PHYSICS.stepHeight, 0.15, false)
  controller.enableSnapToGround(PHYSICS.snapToGround)
  controller.setMaxSlopeClimbAngle((PHYSICS.maxSlope * Math.PI) / 180)
  controller.setMinSlopeSlideAngle(((PHYSICS.maxSlope + 5) * Math.PI) / 180)
  controller.setApplyImpulsesToDynamicBodies(true)
  controller.setCharacterMass(PHYSICS.pushMass)

  resetPlayer()
  onTick(step)
}

export function resetPlayer(spawn = SPAWN, facing = SPAWN_FACING) {
  if (player.riding) leaveHook?.()
  player.riding = false
  player.mounted = false
  player.friction = 0
  player.position.x = prev.x = player.renderPosition.x = spawn.x
  player.position.y = prev.y = player.renderPosition.y = spawn.y
  player.position.z = prev.z = player.renderPosition.z = spawn.z
  player.velocity.x = player.velocity.y = player.velocity.z = 0
  player.grounded = true
  player.surface = 'sand'
  player.onRoof = player.climbing = false
  player.carry.x = player.carry.z = 0
  player.facing = facing
  body?.setTranslation({ x: spawn.x, y: spawn.y + HALF, z: spawn.z }, true)
  body?.setNextKinematicTranslation({ x: spawn.x, y: spawn.y + HALF, z: spawn.z })
}

// Called when a reset (respawn, teleport) pulls the player out of the cab.
let leaveHook = null
export function onForcedLeave(fn) {
  leaveHook = fn
}

// Places the riding player (cab.js): feet at the latest tick, and where the
// previous tick had them for interpolation, plus the body for queries.
export function setRidingPose(x, y, z, px, py, pz) {
  prev.x = px
  prev.y = py
  prev.z = pz
  player.position.x = x
  player.position.y = y
  player.position.z = z
  body.setNextKinematicTranslation({ x, y: y + HALF, z })
}

// Places a player that something else carries (a horse, a rope): feet at the latest tick and
// the previous one, plus the body for queries.
export function setCarriedPose(x, y, z) {
  prev.x = player.position.x
  prev.y = player.position.y
  prev.z = player.position.z
  player.position.x = x
  player.position.y = y
  player.position.z = z
  body.setNextKinematicTranslation({ x, y: y + HALF, z })
}

// Where respawn() puts the player: () => { x, y, z, facing } (default: SPAWN).
let spawnProvider = null
export function setSpawnProvider(fn) {
  spawnProvider = fn
}

export function respawn() {
  const p = spawnProvider?.()
  if (p) resetPlayer(p, p.facing)
  else resetPlayer()
  syncYawToPlayer()
}

// Moves the feet to (x, z) at the current height and sets a velocity: a moving
// train car pushing or flinging the player clear.
export function shovePlayer(x, z, vx, vy, vz) {
  prev.x = player.position.x = x
  prev.z = player.position.z = z
  if (vx || vy || vz) {
    player.velocity.x = vx
    player.velocity.y = vy
    player.velocity.z = vz
    player.grounded = false
  }
  const t = body.translation()
  body.setTranslation({ x, y: t.y, z }, true)
  body.setNextKinematicTranslation({ x, y: t.y, z })
}

// Floating-origin shift (origin.js): same place in the world, new coordinates.
export function shiftPlayer(dx, dz) {
  player.position.x -= dx
  player.position.z -= dz
  prev.x -= dx
  prev.z -= dz
  player.renderPosition.x -= dx
  player.renderPosition.z -= dz
  const t = body.translation()
  body.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz }, true)
  body.setNextKinematicTranslation({ x: t.x - dx, y: t.y, z: t.z - dz })
}

// Moves the (x, z) velocity toward the target as one 2D vector so it curves
// straight instead of warping axis-by-axis.
function approach2D(v, targetX, targetZ, maxDelta) {
  const dx = targetX - v.x
  const dz = targetZ - v.z
  const dist = Math.hypot(dx, dz)
  if (dist <= maxDelta || dist === 0) {
    v.x = targetX
    v.z = targetZ
  } else {
    v.x += (dx / dist) * maxDelta
    v.z += (dz / dist) * maxDelta
  }
}

function step(dt) {
  if (player.riding || player.mounted) return // cab.js / riding.js / recover.js move the player
  prev.x = player.position.x
  prev.y = player.position.y
  prev.z = player.position.z

  // Camera-relative ground basis.
  const yaw = getYaw()
  const fwdX = -Math.sin(yaw)
  const fwdZ = -Math.cos(yaw)
  const rightX = Math.cos(yaw)
  const rightZ = -Math.sin(yaw)
  const mv = inputState.move
  const len = Math.hypot(mv.x, mv.z)
  const scale = len > 1 ? 1 / len : 1
  const wishX = (fwdX * mv.z + rightX * mv.x) * scale
  const wishZ = (fwdZ * mv.z + rightZ * mv.x) * scale
  const speed = player.ducking ? PHYSICS.duckSpeed : inputState.sprint ? PHYSICS.sprintSpeed : PHYSICS.walkSpeed

  const rate = !player.grounded ? PHYSICS.airAccel : len > 0.01 ? PHYSICS.accel : player.friction || PHYSICS.decel
  approach2D(player.velocity, wishX * speed, wishZ * speed, rate * dt)

  // Jump: buffered a little before landing, and allowed a little after leaving a ledge.
  if (inputState.jump) {
    jumpQueued = PHYSICS.jumpBuffer
    inputState.jump = false
  }
  sinceGrounded = player.grounded ? 0 : sinceGrounded + dt
  let jumped = false
  if (jumpQueued > 0 && sinceGrounded <= PHYSICS.coyoteTime) {
    player.velocity.y = PHYSICS.jumpSpeed
    jumpQueued = 0
    sinceGrounded = PHYSICS.coyoteTime + 1
    jumped = true
  }
  jumpQueued = Math.max(0, jumpQueued - dt)

  player.velocity.y += PHYSICS.gravity * dt
  const wasGrounded = player.grounded
  const fallSpeed = -player.velocity.y
  if (player.grounded && !jumped && player.velocity.y < -2) player.velocity.y = -2 // stay pressed to slopes

  const desired = { x: player.velocity.x * dt, y: player.velocity.y * dt, z: player.velocity.z * dt }
  controller.computeColliderMovement(collider, desired, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS)
  const moved = controller.computedMovement()
  player.grounded = !jumped && controller.computedGrounded()
  if (player.grounded && !wasGrounded) player.landImpact = Math.max(0, fallSpeed)

  // Blocked vertically: a ceiling stops the rise, the floor stops the fall.
  if (player.velocity.y > 0 && moved.y < desired.y * 0.5) player.velocity.y = 0
  if (player.grounded && player.velocity.y < 0) player.velocity.y = Math.max(player.velocity.y, -2)
  // Horizontal velocity is left alone: the controller already slides along walls,
  // and scaling it by moved/desired would also bleed speed on every ramp and step.

  const t = body.translation()
  const next = { x: t.x + moved.x, y: t.y + moved.y, z: t.z + moved.z }
  body.setNextKinematicTranslation(next)
  player.position.x = next.x
  player.position.y = next.y - HALF
  player.position.z = next.z

  if (player.position.y < PHYSICS.killY) {
    respawn()
    return
  }

  // First person: the body always faces the view.
  player.facing = yaw + Math.PI
}

// Called once per frame after the physics ticks: interpolated feet position.
export function interpolate() {
  const p = player.position
  const r = player.renderPosition
  r.x = prev.x + (p.x - prev.x) * alpha
  r.y = prev.y + (p.y - prev.y) * alpha
  r.z = prev.z + (p.z - prev.z) * alpha
}
