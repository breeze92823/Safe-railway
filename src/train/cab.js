import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { AUDIO, BOILER, ENGINE, TRAIN } from '../config.js'
import { inputState, isHeld, isLocked, onKey, onKeyUp } from '../input.js'
import { onForcedLeave, player, resetPlayer, setRidingPose } from '../player.js'
import { addYaw, getYaw, setRigidFollow } from '../camera.js'
import { getMode, isFirstPerson, setMode } from '../modes.js'
import { alpha, onTick } from '../physics.js'
import { paintSoftDot, toTexture } from '../textures.js'
import { setLayer } from '../audio/music.js'
import { vibrate } from '../audio/engineAudio.js'

// The engine cab: moving controls on the backhead, riding inside the cab, and
// every control's feel (animation, effect, sound within 100 ms).
//
// Riding: while player.riding, player.js steps nothing; the player walks in
// the engine's own frame (car space, clamped to the cab floor) and is placed
// in the world through the engine's pose every tick, and through the drawn
// (interpolated, swaying) body every frame, so riding never jitters or slides.
// The camera's yaw turns with the engine.
//
// Controls (keys, mouse on the 3D control under the crosshair, touch panel):
// throttle and brake levers (held keys / drag / slider), shovel (hold, release
// inside the green part of the ring for a clean shovel), firebox door, whistle
// cord (hold) and water valve. The gauge needle is a spring-damper chasing the
// pressure, kicked by chuffs and rail joints and rattled when hot.

const K = TRAIN.cab
const F = K.floor
const BH = K.backhead
const TAU = Math.PI * 2
const v3 = (x, y, z) => new Vector3(x, y, z)
const SIDES = [-1, 1]

function paintDial() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = '#2a1c12'
  g.beginPath()
  g.arc(128, 128, 128, 0, TAU)
  g.fill()
  g.fillStyle = '#f3e8cf'
  g.beginPath()
  g.arc(128, 128, 118, 0, TAU)
  g.fill()
  const a = (p) => -1.25 * Math.PI + p * 1.5 * Math.PI
  const Z = BOILER.zones
  const bands = [
    [0, Z.cold, '#5d8fc4'],
    [Z.cold, Z.low, '#d6b74a'],
    [Z.low, Z.green, '#3fae4a'],
    [Z.green, Z.hot, '#e8822a'],
    [Z.hot, 1, '#d6302a'],
  ]
  g.lineWidth = 22
  for (const [p0, p1, col] of bands) {
    g.strokeStyle = col
    g.beginPath()
    g.arc(128, 128, 96, a(p0), a(p1))
    g.stroke()
  }
  g.strokeStyle = '#2a1c12'
  for (let i = 0; i <= 20; i++) {
    const ang = a(i / 20)
    const major = i % 5 === 0
    g.lineWidth = major ? 4 : 2
    g.beginPath()
    g.moveTo(128 + Math.cos(ang) * (major ? 64 : 72), 128 + Math.sin(ang) * (major ? 64 : 72))
    g.lineTo(128 + Math.cos(ang) * 84, 128 + Math.sin(ang) * 84)
    g.stroke()
  }
  g.fillStyle = '#2a1c12'
  g.font = '700 26px Fredoka, "Arial Black", sans-serif'
  g.textAlign = 'center'
  g.fillText('STEAM', 128, 196)
  return toTexture(c, { srgb: true, anisotropy: 4 })
}

// Builds the moving parts as children of the engine body (car space).
function buildParts(body) {
  const iron = new MeshStandardMaterial({ color: '#3a4048', roughness: 0.4, metalness: 0.7 })
  const brass = new MeshStandardMaterial({ color: TRAIN.colors.brass, roughness: 0.28, metalness: 1 })
  const red = new MeshStandardMaterial({ color: '#b02a1e', roughness: 0.45 })
  const wood = new MeshStandardMaterial({ color: '#6b3f22', roughness: 0.7 })
  const parts = {}
  const G = K.gauge

  // Gauge: dial (unlit, so it stays readable; dimmed at night like a lantern-lit face) and needle.
  const dialMat = new MeshBasicMaterial({ map: paintDial() })
  const dial = new Group()
  dial.position.set(G.x, F + G.y, BH + 0.085) // in front of the brass mount and its black backing
  const face = new Mesh(new CircleGeometry(G.radius, 32), dialMat)
  dial.add(face)
  const needleGeo = new BoxGeometry(0.012, G.radius * 0.88, 0.006)
  needleGeo.translate(0, G.radius * 0.88 * 0.5 - 0.025, 0)
  const needleHub = new CylinderGeometry(0.018, 0.018, 0.01, 10)
  needleHub.rotateX(Math.PI / 2)
  const needle = new Mesh(mergeGeometries([needleGeo, needleHub]), new MeshBasicMaterial({ color: '#a0140e' }))
  needle.position.z = 0.008
  dial.add(needle)
  body.add(dial)
  parts.dial = dial
  parts.dialMat = dialMat
  parts.needle = needle

  // Water glass level (boiler water).
  const glassGeo = new BoxGeometry(0.04, 0.42, 0.02)
  glassGeo.translate(0, 0.21, 0)
  const glass = new Mesh(glassGeo, new MeshStandardMaterial({ color: '#7fc0dc', roughness: 0.1, emissive: new Color('#1c4f66'), emissiveIntensity: 0.6 }))
  glass.position.set(-0.5, F + 1.11, BH + 0.065)
  body.add(glass)
  parts.glass = glass

  // Throttle (regulator) lever: pivot on the backhead, arm along +Y, swung about X.
  const T = K.throttle
  const thrArm = new BoxGeometry(0.05, T.length, 0.05)
  thrArm.translate(0, T.length / 2, 0)
  const thrKnob = new SphereGeometry(0.055, 10, 6)
  thrKnob.translate(0, T.length, 0)
  const throttle = new Mesh(mergeGeometries([thrArm, thrKnob]), iron)
  throttle.position.set(T.x, F + T.y, BH + 0.12)
  body.add(throttle)
  parts.throttle = throttle

  // Brake: a long floor lever with a wooden grip.
  const B = K.brake
  const brkArm = new BoxGeometry(0.06, B.length, 0.06)
  brkArm.translate(0, B.length / 2, 0)
  const brkGrip = new CylinderGeometry(0.035, 0.035, 0.22, 8)
  brkGrip.translate(0, B.length + 0.08, 0)
  const brake = new Group()
  brake.position.set(B.x, F + 0.1, B.z)
  brake.add(new Mesh(brkArm, red), new Mesh(brkGrip, wood))
  body.add(brake)
  parts.brake = brake

  // Firebox door, hinged on its left edge. The fire behind it is a bright plane.
  const D = K.door
  const fireMat = new MeshBasicMaterial({ color: new Color(1, 0.45, 0.12), toneMapped: false })
  const fire = new Mesh(new PlaneGeometry(D.width - 0.02, D.height - 0.02), fireMat)
  fire.position.set(0, F + D.y, BH + 0.012)
  body.add(fire)
  const doorGeo = new BoxGeometry(D.width - 0.06, D.height - 0.06, 0.04)
  doorGeo.translate((D.width - 0.06) / 2, 0, 0)
  const handle = new BoxGeometry(0.03, 0.12, 0.05)
  handle.translate(D.width - 0.14, 0, 0.04)
  const door = new Mesh(mergeGeometries([doorGeo, handle]), new MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.5, metalness: 0.6 }))
  door.position.set(-(D.width - 0.06) / 2, F + D.y, BH + 0.045)
  body.add(door)
  parts.door = door
  parts.fireMat = fireMat

  // Fake firelight (no real light): additive glow quads in front of the door and on the floor.
  const dot = toTexture(paintSoftDot(64))
  const glowMat = new MeshBasicMaterial({ map: dot, color: new Color(1, 0.5, 0.15), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false })
  const halo = new Mesh(new PlaneGeometry(1.3, 1.1), glowMat)
  halo.position.set(0, F + D.y + 0.05, BH + 0.3)
  halo.renderOrder = 3
  body.add(halo)
  const floorMat = glowMat.clone()
  const floorGlow = new Mesh(new PlaneGeometry(1.9, 1.6), floorMat)
  floorGlow.rotation.x = -Math.PI / 2
  floorGlow.position.set(0, F + 0.07, BH + 0.75)
  floorGlow.renderOrder = 3
  body.add(floorGlow)
  parts.glowMat = glowMat
  parts.floorMat = floorMat

  // Whistle cord from a pulley under the roof, with a brass handle.
  const cordGeo = new BoxGeometry(0.012, 0.36, 0.012)
  cordGeo.translate(0, -0.18, 0)
  const cordHandle = new BoxGeometry(0.14, 0.035, 0.035)
  cordHandle.translate(0, -0.37, 0)
  const cord = new Mesh(mergeGeometries([cordGeo, cordHandle]), brass)
  cord.position.set(K.whistle.x, F + 2.0, K.whistle.z)
  body.add(cord)
  parts.cord = cord

  // Water valve (injector) wheel.
  const V = K.valve
  const wheelParts = [new TorusGeometry(V.radius, 0.017, 6, 18)]
  for (let i = 0; i < 3; i++) {
    const spoke = new BoxGeometry(V.radius * 2, 0.02, 0.015)
    spoke.rotateZ((i * Math.PI) / 3)
    wheelParts.push(spoke)
  }
  const valve = new Mesh(mergeGeometries(wheelParts), red)
  valve.position.set(V.x, F + V.y, BH + 0.1)
  body.add(valve)
  parts.valve = valve

  // Shovel: handle along +Y from the blade.
  const shaft = new CylinderGeometry(0.018, 0.018, 0.95, 6)
  shaft.translate(0, 0.55, 0)
  const blade = new BoxGeometry(0.24, 0.02, 0.28)
  blade.translate(0, 0, 0.04)
  const grip = new BoxGeometry(0.12, 0.03, 0.03)
  grip.translate(0, 1.02, 0)
  const shovel = new Mesh(mergeGeometries([shaft, blade, grip]), iron)
  body.add(shovel)
  parts.shovel = shovel

  for (const m of [throttle, door, cord, valve, shovel, glass]) m.castShadow = false
  return parts
}

export function createCab({ train, camera, particles, terrain, hud, sfx, platforms }) {
  const engine = train.engine
  const body = engine.body
  const engineSim = train.engineSim
  const sim = engineSim.sim
  const parts = buildParts(body)

  // --- Riding state (car space) ---
  const ride = {
    phase: 'off', // off | climb | walk | leave
    t: 0,
    side: 1,
    x: 0,
    y: F,
    z: 4,
    px: 0,
    py: F,
    pz: 4, // previous tick
    vx: 0,
    vz: 0,
    from: v3(0, 0, 0),
    to: v3(0, 0, 0),
    facing: 0, // local yaw
    prevMode: 'character',
  }
  const tickMatrix = new Matrix4()
  const invTick = new Matrix4()
  const wp = new Vector3()
  const wpPrev = new Vector3()
  const lp = new Vector3()

  // --- Controls state ---
  const ctl = {
    shovel: 'rest', // rest | scoop | hold | throw | return
    shovelT: 0,
    charge: 0,
    releaseQueued: false,
    clean: false,
    whistleLevel: 0,
    door: 0, // eased open amount 0..1
    valve: 0,
    dragging: null,
    mouseShovel: false,
    mouseWhistle: false,
    tapWhistle: 0,
    notchT: 0,
    notchB: 0,
  }
  // Needle: angle in pressure units, spring-damped.
  const needle = { a: sim.pressure, v: 0, kick: 0 }

  // --- Helpers ---
  const bodyWorld = new Matrix4()
  const tmpV = new Vector3()
  function worldOf(x, y, z, out = tmpV) {
    return out.set(x, y, z).applyMatrix4(bodyWorld)
  }

  // Seams that leak when the boiler bursts (car space, on the backhead and boiler end).
  const seams = [v3(-0.55, F + 1.72, BH + 0.08), v3(0.22, F + 1.98, BH + 0.08), v3(0.72, F + 0.85, BH + 0.08), v3(-0.32, F + 1.2, BH + 0.08), v3(0.05, F + 1.5, BH + 0.08)]
  const seamScreen = new Float32Array(seams.length * 3)

  // Targets for the crosshair / mouse / tap (car-space spheres; levers move theirs).
  const targets = [
    { name: 'throttle', label: 'Throttle <kbd>E</kbd><kbd>Q</kbd> or drag', p: v3(0, 0, 0), r: 0.16 },
    { name: 'brake', label: 'Brake <kbd>X</kbd><kbd>Z</kbd> or drag', p: v3(0, 0, 0), r: 0.2 },
    { name: 'door', label: 'Firebox door <kbd>G</kbd>', p: v3(0, F + K.door.y, BH + 0.1), r: 0.3 },
    { name: 'whistle', label: 'Whistle <kbd>H</kbd> (hold)', p: v3(0, 0, 0), r: 0.14 },
    { name: 'valve', label: 'Water valve <kbd>J</kbd>', p: v3(K.valve.x, F + K.valve.y, BH + 0.1), r: 0.17 },
    { name: 'coal', label: 'Coal: hold to shovel <kbd>C</kbd>', p: v3(K.coalGate.x, F + K.coalGate.y, K.coalGate.z - 0.4), r: 0.55 },
    { name: 'gauge', label: 'Steam pressure', p: v3(K.gauge.x, F + K.gauge.y, BH + 0.08), r: 0.19 },
  ]
  let hovered = null

  const rayO = new Vector3()
  const rayD = new Vector3()
  const inv = new Matrix4()
  // Nearest target hit by the ray through NDC (x, y), or null.
  function pick(nx, ny) {
    rayO.setFromMatrixPosition(camera.matrixWorld)
    rayD.set(nx, ny, 0.5).unproject(camera).sub(rayO).normalize()
    inv.copy(bodyWorld).invert()
    rayO.applyMatrix4(inv)
    rayD.transformDirection(inv)
    let best = null
    let bestT = 3.2
    for (const t of targets) {
      const ox = t.p.x - rayO.x
      const oy = t.p.y - rayO.y
      const oz = t.p.z - rayO.z
      const along = ox * rayD.x + oy * rayD.y + oz * rayD.z
      if (along < 0 || along > bestT) continue
      const d2 = ox * ox + oy * oy + oz * oz - along * along
      if (d2 <= t.r * t.r) {
        best = t
        bestT = along
      }
    }
    return best
  }

  // --- Control actions (all inputs end here) ---
  const S = BOILER.shovel
  function setThrottle(v) {
    let t = Math.max(-0.35, Math.min(1, v))
    if (t < 0 && train.speed > 0.5) t = 0 // reverse only once (nearly) stopped
    if (t > 0 && train.speed < -0.5) t = Math.min(t, 0) // and forward only once stopped backing up
    sim.throttleTarget = t
    const n = Math.round(t * 10)
    if (n !== ctl.notchT) {
      ctl.notchT = n
      sfx.play('lever', worldOf(K.throttle.x, F + K.throttle.y, BH + 0.2))
    }
  }
  function setBrake(v) {
    sim.brakeTarget = Math.max(0, Math.min(1, v))
    const n = Math.round(sim.brakeTarget * 8)
    if (n !== ctl.notchB) {
      ctl.notchB = n
      sfx.play('lever', worldOf(K.brake.x, F + 0.8, K.brake.z), { rate: 0.8 })
    }
  }
  function toggleDoor() {
    sim.doorOpen = !sim.doorOpen
    sfx.play('door', worldOf(0, F + K.door.y, BH + 0.2), { rate: sim.doorOpen ? 1 : 0.9 })
  }
  function toggleValve() {
    sim.valveOpen = !sim.valveOpen
    sfx.play('valve', worldOf(K.valve.x, F + K.valve.y, BH + 0.2), { rate: sim.valveOpen ? 1 : 0.85 })
  }
  function setWhistle(on) {
    sim.whistle = on
  }
  function shovelDown() {
    if (ride.phase !== 'walk' || ctl.shovel !== 'rest') return
    if (sim.coal <= 0) {
      hud.banner('Tender empty', 'No coal left to shovel', 'bad', 1.8)
      sfx.play('click', null)
      return
    }
    ctl.shovel = 'scoop'
    ctl.shovelT = 0
    ctl.charge = 0
    ctl.releaseQueued = false
    sfx.play('shovel', worldOf(K.coalGate.x, F + K.coalGate.y, K.coalGate.z - 0.5))
  }
  function shovelUp() {
    if (ctl.shovel === 'scoop') ctl.releaseQueued = true
    else if (ctl.shovel === 'hold') throwShovel()
  }
  function throwShovel() {
    ctl.clean = ctl.charge >= S.window[0] && ctl.charge <= S.window[1]
    ctl.shovel = 'throw'
    ctl.shovelT = 0
  }

  // --- Boarding and leaving ---
  function stepWorld(side, out) {
    return out.set(side * 1.45, 0.75, K.step.z).applyMatrix4(engine.root.matrixWorld)
  }
  const stepTmp = new Vector3()
  function nearestStep() {
    let best = Infinity
    let side = 1
    for (const s of SIDES) {
      const p = stepWorld(s, stepTmp)
      const d = Math.hypot(p.x - player.position.x, p.z - player.position.z)
      if (d < best && Math.abs(p.y - player.position.y) < 2.6) {
        best = d
        side = s
      }
    }
    return best <= K.boardRange ? side : 0
  }

  function board() {
    if (player.riding) return
    const side = nearestStep()
    if (!side) return
    train.carMatrixOf(engine, tickMatrix)
    invTick.copy(tickMatrix).invert()
    ride.from.set(player.position.x, player.position.y, player.position.z).applyMatrix4(invTick)
    ride.to.set(side * 0.62, F, K.walk.zMax - 0.2)
    ride.x = ride.px = ride.from.x
    ride.y = ride.py = ride.from.y
    ride.z = ride.pz = ride.from.z
    ride.side = side
    ride.phase = 'climb'
    ride.t = 0
    ride.vx = ride.vz = 0
    ride.facing = Math.PI // face the backhead (-Z)
    player.riding = true
    player.velocity.x = player.velocity.y = player.velocity.z = 0
    player.grounded = true
    ride.prevMode = getMode()
    setMode('player')
    setRigidFollow(true)
    lastYaw = null
    // Look at the backhead.
    addYaw(engine.yaw - getYaw())
    sfx.play('lever', worldOf(side * 1.45, 1.2, K.step.z), { rate: 0.6 })
  }

  function leave() {
    if (ride.phase !== 'walk') return
    const side = ride.x >= 0 ? 1 : -1
    ride.side = side
    ride.from.set(ride.x, ride.y, ride.z)
    ride.to.set(side * 2.45, 0, K.step.z)
    ride.phase = 'leave'
    ride.t = 0
    endControls()
  }

  function endControls() {
    if (ctl.dragging) inputState.lookHold = false
    ctl.dragging = null
    sim.whistle = false
    ctl.mouseShovel = ctl.mouseWhistle = false
    if (ctl.shovel === 'scoop' || ctl.shovel === 'hold') ctl.shovel = 'return'
  }

  function release() {
    // Out of the cab at the step position; at speed, a jump with the train's speed.
    train.carMatrixOf(engine, tickMatrix)
    wp.set(ride.to.x, 0, ride.to.z).applyMatrix4(tickMatrix)
    const ground = terrain.heightAt(wp.x, wp.z)
    const facing = engine.yaw + (ride.side > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.PI
    ride.phase = 'off'
    player.riding = false
    resetPlayer({ x: wp.x, y: Math.max(ground, wp.y - 0.4) + 0.1, z: wp.z }, facing)
    const v = train.speed
    if (Math.abs(v) > K.leaveSafeSpeed) {
      const ox = Math.cos(engine.yaw) * ride.side
      const oz = -Math.sin(engine.yaw) * ride.side
      player.velocity.x = train.dirX() * v * 0.85 + ox * 3
      player.velocity.y = 4
      player.velocity.z = train.dirZ() * v * 0.85 + oz * 3
      player.grounded = false
    }
    setRigidFollow(false)
    if (ride.prevMode !== 'player') setMode(ride.prevMode)
  }

  onForcedLeave(() => {
    endControls()
    ride.phase = 'off'
    setRigidFollow(false)
  })

  // --- Physics tick (after the train's): move in car space, place in the world ---
  const smooth = (t) => t * t * (3 - 2 * t)
  function tick(dt) {
    if (!player.riding) return
    ride.px = ride.x
    ride.py = ride.y
    ride.pz = ride.z
    if (ride.phase === 'walk') {
      const ly = getYaw() - engine.yaw
      const fx = -Math.sin(ly)
      const fz = -Math.cos(ly)
      const rx = Math.cos(ly)
      const rz = -Math.sin(ly)
      const mv = inputState.move
      const len = Math.hypot(mv.x, mv.z)
      const k = len > 1 ? 1 / len : 1
      const sp = inputState.sprint ? K.walkSpeed * 1.45 : K.walkSpeed
      const wx = (fx * mv.z + rx * mv.x) * k * sp
      const wz = (fz * mv.z + rz * mv.x) * k * sp
      const ease = 1 - Math.exp(-14 * dt)
      ride.vx += (wx - ride.vx) * ease
      ride.vz += (wz - ride.vz) * ease
      const W = K.walk
      ride.x = Math.max(-W.x, Math.min(W.x, ride.x + ride.vx * dt))
      ride.z = Math.max(W.zMin, Math.min(W.zMax, ride.z + ride.vz * dt))
      if (ride.x === W.x || ride.x === -W.x) ride.vx = 0
      if (ride.z === W.zMin || ride.z === W.zMax) ride.vz = 0
      if (Math.hypot(ride.vx, ride.vz) > 0.2) ride.facing = Math.atan2(ride.vx, ride.vz)
    } else if (ride.phase === 'climb' || ride.phase === 'leave') {
      ride.t = Math.min(1, ride.t + dt / (ride.phase === 'climb' ? K.climbTime : K.climbTime * 0.8))
      const e = smooth(ride.t)
      const lift = Math.sin(ride.t * Math.PI) * 0.45
      ride.x = ride.from.x + (ride.to.x - ride.from.x) * e
      ride.z = ride.from.z + (ride.to.z - ride.from.z) * e
      if (ride.phase === 'climb') ride.y = ride.from.y + (ride.to.y - ride.from.y) * e + lift
      else ride.y = ride.from.y + (0.3 - ride.from.y) * e * e + lift * 0.5
      if (ride.t >= 1) {
        if (ride.phase === 'climb') {
          ride.phase = 'walk'
          ride.y = F
        } else {
          release()
          return
        }
      }
    }
    // World placement at this tick; the frame update overrides the drawn position.
    train.carMatrixOf(engine, tickMatrix)
    wp.set(ride.x, ride.y, ride.z).applyMatrix4(tickMatrix)
    wpPrev.set(player.position.x, player.position.y, player.position.z)
    setRidingPose(wp.x, wp.y, wp.z, wpPrev.x, wpPrev.y, wpPrev.z)
    // World velocity of the walk (for the avatar's animation).
    const c = Math.cos(engine.yaw)
    const s = Math.sin(engine.yaw)
    player.velocity.x = ride.vx * c + ride.vz * s
    player.velocity.z = -ride.vx * s + ride.vz * c
    player.velocity.y = 0
    player.grounded = ride.phase === 'walk'
    player.facing = isFirstPerson() ? getYaw() + Math.PI : engine.yaw + ride.facing
  }
  onTick(tick)

  // --- Keys ---
  onKey('KeyF', () => (player.riding ? leave() : board()))
  onKey('KeyC', () => player.riding && shovelDown())
  onKeyUp('KeyC', () => shovelUp())
  onKey('KeyG', () => ride.phase === 'walk' && toggleDoor())
  onKey('KeyH', () => ride.phase === 'walk' && setWhistle(true))
  onKeyUp('KeyH', () => setWhistle(false))
  onKey('KeyJ', () => ride.phase === 'walk' && toggleValve())

  // --- Mouse on the 3D controls ---
  const canvas = document.querySelector('canvas')
  const mouse = { x: 0, y: 0, in: false }
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1
    mouse.in = true
  })
  function act(t, mouseHeld) {
    if (!t || ride.phase !== 'walk') return
    if (t.name === 'throttle' || t.name === 'brake') {
      if (mouseHeld) {
        ctl.dragging = t.name
        inputState.lookHold = true
        inputState.drag.dx = inputState.drag.dy = 0
      }
    } else if (t.name === 'door') toggleDoor()
    else if (t.name === 'valve') toggleValve()
    else if (t.name === 'whistle') {
      setWhistle(true)
      if (mouseHeld) ctl.mouseWhistle = true
      else ctl.tapWhistle = 0.6
    } else if (t.name === 'coal') {
      shovelDown()
      if (mouseHeld) ctl.mouseShovel = true
      else shovelUp()
    }
  }
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target !== canvas || !player.riding) return
    act(hovered, true)
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') return
    if (ctl.dragging) {
      ctl.dragging = null
      inputState.lookHold = false
    }
    if (ctl.mouseWhistle) {
      ctl.mouseWhistle = false
      setWhistle(false)
    }
    if (ctl.mouseShovel) {
      ctl.mouseShovel = false
      shovelUp()
    }
  })

  // --- Engine events: sound, effects, banners, vibration, music ---
  const lastLocal = new Vector3()
  engineSim.on('warning', () => {
    hud.banner('Boiler warning!', 'Pressure in the red: open the firebox door or the water valve', 'bad', 2.8)
    vibrate(AUDIO.vibrate.warning)
  })
  engineSim.on('zone', (zone) => {
    setLayer('tension', zone === 'red' || sim.burst)
  })
  let burstFx = 0
  engineSim.on('burst', () => {
    sfx.play('burst', worldOf(0, F + 1.4, BH + 0.4))
    vibrate(AUDIO.vibrate.burst)
    hud.banner('BOILER BURST!', player.riding ? 'Hammer every leak within 20 seconds' : 'Get to the cab and patch it!', 'bad', 3)
    burstFx = 1.6
    needle.v += 3
    setLayer('tension', true)
    if (player.riding && isLocked()) document.exitPointerLock?.() // the mouse is needed to hit the seams
  })
  engineSim.on('patched', (ok) => {
    setLayer('tension', sim.zone === 'red')
    if (ok) hud.banner('Boiler patched', 'Build the fire back up', 'good', 2.4)
    else hud.banner('Patch failed', 'The fire was drawn: cold start', 'bad', 2.8)
  })
  engineSim.on('shovel', (result) => {
    const d = worldOf(0, F + K.door.y, BH + 0.16, lastLocal)
    if (result === 'wasted') {
      sfx.play('door', d, { rate: 1.2, gain: 0.8 })
      particles.tint(COAL_DUST, 1, 0.8)
      for (let i = 0; i < 4; i++) particles.emit('dust', d.x, d.y, d.z, train.dirX() * train.speed + (Math.random() - 0.5), 0.5, train.dirZ() * train.speed + (Math.random() - 0.5), 0.25)
      particles.clearTint()
      hud.banner('Door shut!', 'The coal bounced off: open the firebox door first (G)', 'bad', 1.8)
    } else {
      sfx.play('coalHit', d, { gain: result === 'clean' ? 1 : 0.8 })
      const n = result === 'clean' ? 10 : 4
      for (let i = 0; i < n; i++) {
        particles.emit('spark', d.x, d.y, d.z, train.dirX() * train.speed + (Math.random() - 0.5) * 2, 1 + Math.random() * 2.5, train.dirZ() * train.speed + (Math.random() - 0.5) * 2, 0.8)
      }
      if (result === 'clean') {
        vibrate(AUDIO.vibrate.clean)
        hud.banner('Clean shovel!', '', 'good', 0.9)
      }
    }
  })
  const COAL_DUST = new Color('#1d1b19')

  platforms.onStop((r) => {
    if (r.kind === 'smooth') {
      const bonus = Math.round(sim.greenDistance * BOILER.greenBonus)
      hud.banner('Smooth Stop!', `${r.distance < 3 ? 'Spot on' : 'Inside the posts'} - green-run bonus ${bonus} m`, 'good', 3.2)
      sfx.play('chime', null)
      vibrate(AUDIO.vibrate.clean)
    } else if (r.kind === 'overshoot') hud.banner(`Overshot by ${Math.round(r.distance)} m`, 'Stopped: pull the throttle back into REV to back up', 'bad', 3)
    else hud.banner(`${Math.round(r.distance)} m short`, 'Creep forward to the posts', '', 2.6)
  })

  // Chuffs and joints kick the needle.
  train.onChuff((when, strength) => {
    needle.kick += (Math.random() - 0.5) * K.needle.chuff * strength
  })
  train.onClack((when, x, y, z, carIndex) => {
    if (carIndex <= 1) needle.kick += (Math.random() < 0.5 ? -1 : 1) * K.needle.clack
  })

  // --- Frame update ---
  let lastYaw = null
  const seamTmp = new Vector3()
  const ndc = new Vector3()
  const qTmp = new Quaternion()
  const upY = new Vector3(0, 1, 0)
  const dirTmp = new Vector3()
  const posA = new Vector3()
  const posB = new Vector3()
  const doorLocal = v3(0, F + K.door.y + 0.02, BH + 0.08)
  let fxTimer = { safety: 0, whistle: 0, injector: 0, sparks: 0, burst: 0, leaks: 0 }
  let time = 0
  let night = 0
  let textTimer = 0
  let gaugeLabel = ''

  // Shovel blade path (car space): rest against the left wall -> coal -> fire door.
  const rest = v3(-1.22, F + 0.02, 4.25)
  const coal = v3(K.coalGate.x, F + K.coalGate.y, K.coalGate.z)
  const hands = new Vector3()
  function placeShovel(dt) {
    const sh = parts.shovel
    ctl.shovelT += dt
    const W = S.windUp
    hands.set(ride.x * 0.6, F + 1.05, Math.min(ride.z + 0.2, 4.3))
    let blend
    switch (ctl.shovel) {
      case 'rest':
        posA.copy(rest)
        hands.set(-1.3, F + 1.0, 4.35)
        break
      case 'scoop':
        blend = Math.min(1, ctl.shovelT / W)
        posA.copy(rest).lerp(coal, smooth(blend))
        if (blend >= 1) {
          ctl.shovel = 'hold'
          ctl.shovelT = 0
          if (ctl.releaseQueued) throwShovel()
        }
        break
      case 'hold':
        ctl.charge = Math.min(1, ctl.shovelT / S.maxHold)
        // Wind back as the swing builds.
        posA.copy(coal)
        posA.y += ctl.charge * 0.35
        posA.z += ctl.charge * 0.1
        if (ctl.shovelT >= S.maxHold) throwShovel()
        break
      case 'throw': {
        blend = Math.min(1, ctl.shovelT / 0.26)
        const e = blend * blend
        posA.copy(coal).lerp(doorLocal, e)
        posA.y += Math.sin(blend * Math.PI) * 0.4
        if (blend >= 1) {
          engineSim.shovel(ctl.clean)
          ctl.shovel = 'return'
          ctl.shovelT = 0
        }
        break
      }
      case 'return':
        blend = Math.min(1, ctl.shovelT / 0.4)
        posA.copy(doorLocal).lerp(rest, smooth(blend))
        if (blend >= 1) ctl.shovel = 'rest'
        break
    }
    sh.position.copy(posA)
    dirTmp.copy(hands).sub(posA).normalize()
    qTmp.setFromUnitVectors(upY, dirTmp)
    sh.quaternion.copy(qTmp)
  }

  function emitSteam(lx, ly, lz, vx, vy, vz, size) {
    const p = worldOf(lx, ly, lz)
    const v = train.speed
    particles.emit('steam', p.x, p.y, p.z, train.dirX() * v + vx, vy, train.dirZ() * v + vz, size)
  }

  return {
    get riding() {
      return player.riding
    },
    board,
    leave,
    setThrottle,
    setBrake,
    toggleDoor,
    toggleValve,
    setWhistle,
    shovelDown,
    shovelUp,
    // Touch tap on the world (touch.js): act on the control under the finger.
    tap(clientX, clientY) {
      if (ride.phase !== 'walk') return
      act(pick((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1), false)
    },
    setNight(t) {
      night = t
      parts.dialMat.color.setScalar(1 - t * 0.35)
    },
    update(dt) {
      time += dt
      // Drawn pose of the body (train.update has set it this frame).
      engine.root.updateMatrixWorld(true)
      bodyWorld.copy(body.matrixWorld)
      const zoneShown = sim.burst ? 'burst' : sim.zone

      // --- Riding: drawn position from the swaying body, camera turns with the engine ---
      if (player.riding) {
        const a = alpha
        lp.set(ride.px + (ride.x - ride.px) * a, ride.py + (ride.y - ride.py) * a, ride.pz + (ride.z - ride.pz) * a).applyMatrix4(bodyWorld)
        player.renderPosition.x = lp.x
        player.renderPosition.y = lp.y
        player.renderPosition.z = lp.z
        if (lastYaw !== null) {
          let d = engine.yaw - lastYaw
          if (d > Math.PI) d -= TAU
          if (d < -Math.PI) d += TAU
          addYaw(d)
        }
        lastYaw = engine.yaw
      } else lastYaw = null
      const inCab = ride.phase === 'walk'

      // --- Held keys and mouse drags on the levers ---
      if (inCab) {
        const R = ENGINE.leverRate
        const tk = (isHeld('KeyE') ? 1 : 0) - (isHeld('KeyQ') ? 1 : 0)
        if (tk) setThrottle(sim.throttleTarget + tk * R.throttle * dt)
        const bk = (isHeld('KeyX') ? 1 : 0) - (isHeld('KeyZ') ? 1 : 0)
        if (bk) setBrake(sim.brakeTarget + bk * R.brake * dt)
        if (ctl.dragging) {
          const dy = inputState.drag.dy
          inputState.drag.dx = inputState.drag.dy = 0
          if (ctl.dragging === 'throttle') setThrottle(sim.throttleTarget + dy * 0.004)
          else setBrake(sim.brakeTarget + dy * 0.004)
        }
        if (ctl.tapWhistle > 0) {
          ctl.tapWhistle -= dt
          if (ctl.tapWhistle <= 0) setWhistle(false)
        }
      }

      // --- Control animation ---
      const T = K.throttle
      const thr = sim.throttle
      parts.throttle.rotation.x = thr >= 0 ? T.closed + (T.open - T.closed) * thr : T.closed + (T.reverse - T.closed) * (thr / -0.35)
      const B = K.brake
      parts.brake.rotation.x = B.released + (B.applied - B.released) * sim.brake
      ctl.door += ((sim.doorOpen ? 1 : 0) - ctl.door) * (1 - Math.exp(-9 * dt))
      parts.door.rotation.y = -1.95 * ctl.door
      ctl.valve += ((sim.valveOpen ? 1 : 0) - ctl.valve) * (1 - Math.exp(-6 * dt))
      parts.valve.rotation.z = -ctl.valve * 4.7
      ctl.whistleLevel += ((sim.whistle ? 1 : 0) - ctl.whistleLevel) * (1 - Math.exp(-(sim.whistle ? 25 : 12) * dt))
      parts.cord.position.y = F + 2.0 - ctl.whistleLevel * 0.13
      parts.glass.scale.y = Math.max(0.02, sim.water)
      placeShovel(dt)
      // Lever target positions for picking.
      targets[0].p.set(T.x, F + T.y + Math.cos(parts.throttle.rotation.x) * T.length, BH + 0.12 + Math.sin(parts.throttle.rotation.x) * T.length)
      targets[1].p.set(B.x, F + 0.1 + Math.cos(parts.brake.rotation.x) * B.length, B.z + Math.sin(parts.brake.rotation.x) * B.length)
      targets[3].p.set(K.whistle.x, parts.cord.position.y - 0.37, K.whistle.z)

      // --- Needle: spring-damper with kicks and a hot rattle ---
      const N = K.needle
      const target = sim.burst ? (burstFx > 1.2 ? 1.02 : 0) : sim.pressure
      const rattle = sim.zone === 'red' ? N.rattleRed : sim.zone === 'hot' ? N.rattleHot : 0
      needle.v += needle.kick + (Math.random() - 0.5) * rattle * Math.min(2, dt * 60)
      needle.kick = 0
      const steps = dt > 1 / 50 ? 2 : 1
      const h = dt / steps
      for (let i = 0; i < steps; i++) {
        needle.v += (N.stiffness * (target - needle.a) - N.damping * needle.v) * h
        needle.a += needle.v * h
      }
      if (needle.a < -0.02) {
        needle.a = -0.02
        needle.v *= -0.4
      } else if (needle.a > 1.04) {
        needle.a = 1.04
        needle.v *= -0.4
      }
      parts.needle.rotation.z = 0.75 * Math.PI - needle.a * 1.5 * Math.PI
      // Gauge glass rattles in its mount when hot.
      const jig = rattle * 0.08
      parts.dial.position.x = K.gauge.x + (jig ? (Math.random() - 0.5) * jig : 0)
      parts.dial.position.y = F + K.gauge.y + (jig ? (Math.random() - 0.5) * jig : 0)

      // --- Firebox glow (no real light) ---
      const flicker = 0.82 + 0.12 * Math.sin(time * 13.1) * Math.sin(time * 7.3 + 1) + Math.random() * 0.06
      const heat = sim.heat
      parts.fireMat.color.setRGB(1, 0.42 + heat * 0.2, 0.1 + heat * 0.08).multiplyScalar((0.35 + heat * 2.6) * flicker)
      const open = ctl.door
      parts.glowMat.opacity = Math.min(1, heat * (0.12 + open * 0.75) * flicker * (1 + night * 0.4))
      parts.floorMat.opacity = Math.min(1, heat * (0.06 + open * 0.6) * flicker * (1 + night * 0.5))

      // --- Effects (pooled particles) ---
      const p = sim.pressure
      const safety = sim.burst ? 0 : p >= 0.86 ? Math.min(1, (p - 0.86) / 0.06) : 0
      const sv = engine.def.safetyValve
      if (safety > 0) {
        fxTimer.safety -= dt * (0.4 + safety)
        if (fxTimer.safety <= 0) {
          fxTimer.safety = 0.07
          emitSteam(sv.x, sv.y, sv.z, (Math.random() - 0.5) * 1.5, 6 + safety * 6, (Math.random() - 0.5) * 1.5, 0.9 + safety * 0.9)
        }
      }
      const wh = engine.def.whistle
      if (ctl.whistleLevel > 0.3) {
        fxTimer.whistle -= dt
        if (fxTimer.whistle <= 0) {
          fxTimer.whistle = 0.05
          emitSteam(wh.x, wh.y, wh.z, (Math.random() - 0.5) * 0.6, 4, (Math.random() - 0.5) * 0.6, 0.55)
        }
      }
      if (ctl.valve > 0.5) {
        fxTimer.injector -= dt
        if (fxTimer.injector <= 0) {
          fxTimer.injector = 0.16
          emitSteam(-1.5, 0.55, 3.7, -1.2, -0.4, 0, 0.45)
        }
      }
      if (open > 0.6 && heat > 0.5) {
        fxTimer.sparks -= dt * heat
        if (fxTimer.sparks <= 0) {
          fxTimer.sparks = 0.35
          const d = worldOf(doorLocal.x, doorLocal.y, doorLocal.z + 0.1)
          particles.emit('spark', d.x, d.y, d.z, train.dirX() * train.speed + (Math.random() - 0.5), 1 + Math.random(), train.dirZ() * train.speed + (Math.random() - 0.5), 0.6)
        }
      }
      if (burstFx > 0) {
        burstFx -= dt
        fxTimer.burst -= dt
        if (fxTimer.burst <= 0) {
          fxTimer.burst = 0.03
          emitSteam((Math.random() - 0.5) * 2.2, F + 0.4 + Math.random() * 1.6, BH + 0.2 + Math.random() * 2, (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3, 1.4)
          emitSteam(sv.x, sv.y, sv.z, (Math.random() - 0.5) * 3, 9, (Math.random() - 0.5) * 3, 2)
        }
      }
      if (sim.patch) {
        fxTimer.leaks -= dt
        if (fxTimer.leaks <= 0) {
          fxTimer.leaks = particles.scale > 0.8 ? 0.1 : 0.2
          for (let i = 0; i < seams.length; i++) {
            if (sim.patch.seams[i] <= 0) continue
            const s = seams[i]
            emitSteam(s.x, s.y, s.z + 0.05, (Math.random() - 0.5) * 0.8, 0.6, 1.2 + Math.random(), 0.5)
          }
        }
      }

      // --- Loops ---
      const v = train.speed
      if (sfx.ready) {
        sfx.loop('whistle', ctl.whistleLevel, worldOf(wh.x, wh.y, wh.z))
        sfx.loop('safety', sim.burst && burstFx > 0 ? 1 : safety, worldOf(sv.x, sv.y, sv.z), 0.95 + safety * 0.12)
        const mid = train.cars[1].root.position
        posB.copy(mid)
        sfx.loop('squeal', sim.brakeForce > 0.15 ? sim.brakeForce * Math.min(1, Math.abs(v) / 10) : 0, posB, 0.9 + Math.min(0.2, Math.abs(v) / 100))
        sfx.loop('hiss', Math.min(1, ctl.valve * 0.6 + (sim.patch ? 0.9 : 0)), worldOf(0, F + 1.2, BH + 0.5))
        sfx.loop('roar', heat * (0.15 + open * 0.85), worldOf(0, F + K.door.y, BH + 0.2))
        if (sim.zone === 'red' && !sim.burst) sfx.play('alarm', null)
      }

      // --- HUD ---
      const touch = document.body.classList.contains('touch-ui')
      hud.setRiding(inCab || ride.phase === 'climb')
      hud.setPrompt(!player.riding && nearestStep() ? 'Press <kbd>F</kbd> to climb into the cab' : null)
      hud.setEcho(!player.riding && zoneShown !== 'green' ? zoneShown : null, p)
      // Text readouts refresh at 5 Hz (strings are not rebuilt every frame).
      textTimer -= dt
      const refreshText = textTimer <= 0
      if (refreshText) textTimer = 0.2
      if (player.riding) {
        if (refreshText) hud.readout(sim.coal, sim.tank, sim.water, platforms.distanceTo(train.s - K.z), sim.greenDistance)
        hud.controls(sim)
      }
      // Crosshair and hover (desktop, first person, cursor captured; or the free mouse).
      if (inCab && !touch) {
        const locked = isLocked()
        hovered = locked && isFirstPerson() ? pick(0, 0) : mouse.in && !locked ? pick(mouse.x, mouse.y) : null
        if (ctl.dragging) hovered = targets[ctl.dragging === 'throttle' ? 0 : 1]
        let label = hovered?.label ?? null
        if (hovered?.name === 'gauge') {
          if (refreshText) gaugeLabel = `Steam pressure: <b>${zoneShown.toUpperCase()}</b> ${Math.round(p * 100)}%`
          label = gaugeLabel
        }
        hud.setCrosshair(locked && isFirstPerson(), !!hovered, label)
      } else {
        hovered = null
        hud.setCrosshair(false, false, null)
      }
      const holding = ctl.shovel === 'hold' || ctl.shovel === 'scoop'
      const ch = ctl.shovel === 'hold' ? ctl.charge : ctl.shovel === 'scoop' ? 0 : null
      hud.shovel(holding ? ch : null, S.window[0], S.window[1], ctl.shovel === 'hold' && ctl.charge >= S.window[0] && ctl.charge <= S.window[1])
      // Patch seams on screen.
      if (sim.patch) {
        for (let i = 0; i < seams.length; i++) {
          seamTmp.copy(seams[i]).applyMatrix4(bodyWorld)
          ndc.copy(seamTmp).project(camera)
          const behind = ndc.z > 1 || seamTmp.sub(camera.position).length() > 6
          seamScreen[i * 3] = (ndc.x * 0.5 + 0.5) * window.innerWidth
          seamScreen[i * 3 + 1] = (-ndc.y * 0.5 + 0.5) * window.innerHeight
          seamScreen[i * 3 + 2] = behind ? 0 : 1
        }
      }
      hud.patch(sim.patch, BOILER.patch.time, seamScreen, inCab, hammerSeam)
    },
  }

  function hammerSeam(i) {
    const left = engineSim.hammer(i)
    if (left < 0) return
    const s = seams[i]
    const w = worldOf(s.x, s.y, s.z + 0.05)
    sfx.play('hammer', w, { rate: left === 0 ? 0.85 : 1 })
    vibrate(AUDIO.vibrate.hammer)
    for (let k = 0; k < 5; k++) particles.emit('spark', w.x, w.y, w.z, train.dirX() * train.speed + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, train.dirZ() * train.speed + (Math.random() - 0.5) * 3, 0.7)
  }
}
