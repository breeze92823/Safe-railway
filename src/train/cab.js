import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { AUDIO, BOILER, ENGINE, TRAIN } from '../config.js'
import { inputState, isHeld, isLocked, onKey, onKeyUp } from '../input.js'
import { mulberry32, paintSoftDot, toTexture } from '../textures.js'
import { buildCabInterior, COL, merge, MOUTH_FRONT, paintDoor, paintFire, tint } from './cabInterior.js'
import { request } from '../audio/music.js'
import { vibrate } from '../audio/engineAudio.js'

// The engine cab: moving controls on the backhead, riding inside the cab, and
// every control's feel (animation, effect, sound within 100 ms).
//
// Riding: the player walks on the train with train/riding.js (the engine's
// own frame); standing on the cab floor puts them at the controls (riding.inCab).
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
const smooth = (t) => t * t * (3 - 2 * t)

// Gauge faces: cream with a printed scale like the reference. 'steam' keeps the coloured gameplay zones; 'brake' reads 0 to 1.0.
function paintDial(kind) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = '#2a1c12'
  g.beginPath()
  g.arc(128, 128, 128, 0, TAU)
  g.fill()
  const face = g.createRadialGradient(110, 100, 10, 128, 128, 120)
  face.addColorStop(0, '#fbf3df')
  face.addColorStop(1, '#ddd2b6')
  g.fillStyle = face
  g.beginPath()
  g.arc(128, 128, 118, 0, TAU)
  g.fill()
  const a = (p) => -1.25 * Math.PI + p * 1.5 * Math.PI
  if (kind === 'steam') {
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
  } else {
    g.lineWidth = 12
    g.strokeStyle = '#b8402e'
    g.beginPath()
    g.arc(128, 128, 100, a(0.8), a(1))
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
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (kind === 'brake') {
    g.font = '600 17px Fredoka, "Arial Black", sans-serif'
    for (let i = 0; i <= 5; i++) {
      const ang = a(i / 5)
      g.fillText(i === 5 ? '1.0' : i === 0 ? '0' : `.${i * 2}`, 128 + Math.cos(ang) * 47, 128 + Math.sin(ang) * 47)
    }
  }
  g.font = '700 24px Fredoka, "Arial Black", sans-serif'
  g.fillText(kind === 'steam' ? 'STEAM' : 'BRAKE', 128, 192)
  return toTexture(c, { srgb: true, anisotropy: 4 })
}

// Builds the moving parts (plus the static interior from cabInterior.js) under one group in car space. The group is hidden when the
// camera is far from the cab (see update), so the whole interior costs nothing outside it. Moving metal parts share two vertex-coloured
// materials (metal and matte) so iron arms, brass grips and wooden shafts are one draw each.
function buildParts(body) {
  const root = new Group()
  root.name = 'cab'
  body.add(root)
  root.add(buildCabInterior())
  const metal = new MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.8 })
  const matte = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15 })
  const parts = { root }
  const G = K.gauge

  // Twin gauges on one bracket (they rattle together): the live steam gauge at +x and the brake gauge at -x. Faces are unlit so they
  // stay readable (dimmed at night like lantern-lit faces).
  const dial = new Group()
  dial.position.set(0, F + G.y, BH + 0.085)
  const dialMat = new MeshBasicMaterial({ map: paintDial('steam') })
  const brakeDialMat = new MeshBasicMaterial({ map: paintDial('brake') })
  const faceGeo = new CircleGeometry(G.radius, 28)
  const face = new Mesh(faceGeo, dialMat)
  face.position.x = G.x
  const face2 = new Mesh(faceGeo, brakeDialMat)
  face2.position.x = -G.x
  const needleGeo = new BoxGeometry(0.011, G.radius * 0.88, 0.006)
  needleGeo.translate(0, G.radius * 0.88 * 0.5 - 0.022, 0)
  const needleHub = new CylinderGeometry(0.016, 0.016, 0.01, 10)
  needleHub.rotateX(Math.PI / 2)
  const needleShape = mergeGeometries([needleGeo, needleHub])
  const needleMat = new MeshBasicMaterial({ color: '#a0140e' })
  const needle = new Mesh(needleShape, needleMat)
  needle.position.set(G.x, 0, 0.008)
  const needle2 = new Mesh(needleShape, new MeshBasicMaterial({ color: '#1d1a17' }))
  needle2.position.set(-G.x, 0, 0.008)
  dial.add(face, face2, needle, needle2)
  root.add(dial)
  parts.dial = dial
  parts.dialMat = dialMat
  parts.brakeDialMat = brakeDialMat
  parts.needle = needle
  parts.needle2 = needle2

  // Water glass level (boiler water).
  const glassGeo = new BoxGeometry(0.04, 0.42, 0.02)
  glassGeo.translate(0, 0.21, 0)
  const glass = new Mesh(glassGeo, new MeshStandardMaterial({ color: '#7fc0dc', roughness: 0.1, emissive: new Color('#1c4f66'), emissiveIntensity: 0.6 }))
  glass.position.set(-0.5, F + 1.11, BH + 0.065)
  root.add(glass)
  parts.glass = glass

  // Throttle (regulator) lever: iron arm, a latch rod and a brass grip; pivot on the backhead, swung about X.
  const T = K.throttle
  const throttle = new Mesh(
    merge([
      tint(new BoxGeometry(0.045, T.length, 0.045), COL.iron, 0, T.length / 2, 0),
      tint(new BoxGeometry(0.012, T.length * 0.75, 0.012), COL.steel, 0, T.length * 0.42, -0.035),
      tint(new CylinderGeometry(0.03, 0.026, 0.17, 8), COL.brass, 0, T.length + 0.075, 0),
      tint(new BoxGeometry(0.06, 0.03, 0.06), COL.iron, 0, T.length - 0.02, 0),
      tint(new CylinderGeometry(0.035, 0.035, 0.08, 8), COL.iron, 0, 0, 0, 0, 0, Math.PI / 2),
    ]),
    metal,
  )
  throttle.position.set(T.x, F + T.y, BH + 0.12)
  root.add(throttle)
  parts.throttle = throttle

  // Brake: the tall floor lever over the toothed quadrant, iron with a brass handle and a squeeze latch.
  const B = K.brake
  const brake = new Mesh(
    merge([
      tint(new BoxGeometry(0.06, B.length, 0.06), COL.iron, 0, B.length / 2, 0),
      tint(new BoxGeometry(0.015, B.length * 0.85, 0.015), COL.steel, 0, B.length * 0.45, -0.045),
      tint(new BoxGeometry(0.05, 0.05, 0.03), COL.steel, 0, 0.51, -0.045), // the pawl that drops into the teeth
      tint(new CylinderGeometry(0.035, 0.032, 0.22, 8), COL.brass, 0, B.length + 0.08, 0),
      tint(new BoxGeometry(0.03, 0.12, 0.05), COL.steel, 0, B.length - 0.03, -0.05, 0.25),
      tint(new CylinderGeometry(0.045, 0.045, 0.1, 8), COL.iron, 0, 0, 0, 0, 0, Math.PI / 2),
    ]),
    metal,
  )
  brake.position.set(B.x, F + 0.1, B.z)
  root.add(brake)
  parts.brake = brake

  // Fire behind the butterfly doors: a painted flame wall and a bed of glowing lumps, one draw (texture x vertex colour x the live
  // fire colour). The lumps sample the white-hot bottom of the texture.
  const D = K.door
  const fireTex = paintFire()
  const firePlane = tint(new PlaneGeometry(0.62, 0.5), '#ffffff')
  const fireParts = [firePlane]
  const fr = mulberry32(5)
  for (let i = 0; i < 11; i++) {
    const lump = tint(new IcosahedronGeometry(0.035 + fr() * 0.02, 0), fr() < 0.4 ? '#5a2a14' : '#ffffff', (fr() - 0.5) * 0.5, -0.2 + fr() * 0.05, 0.01 + fr() * 0.04, fr() * 3, fr() * 3, 0, true)
    const uv = lump.attributes.uv
    for (let j = 0; j < uv.count; j++) uv.setXY(j, 0.3 + fr() * 0.4, 0.05 + fr() * 0.1)
    fireParts.push(lump)
  }
  const fireMat = new MeshBasicMaterial({ map: fireTex, vertexColors: true, color: new Color(1, 0.45, 0.12), toneMapped: false })
  const fire = new Mesh(merge(fireParts), fireMat)
  fire.position.set(0, F + D.y, BH + 0.07)
  root.add(fire)

  // Butterfly firebox doors: two perforated halves hinged on the outer edges of the mouth. Their holes glow with the fire when shut.
  const doorTex = paintDoor()
  const doorMat = new MeshStandardMaterial({ map: doorTex.map, emissiveMap: doorTex.glow, emissive: new Color('#ff5a14'), emissiveIntensity: 0, vertexColors: true, roughness: 0.5, metalness: 0.6 })
  const half = (s) =>
    merge([
      tint(new BoxGeometry(0.31, 0.5, 0.035), '#ffffff', s * 0.155, 0, 0),
      tint(new BoxGeometry(0.035, 0.1, 0.035), '#8d9199', s * 0.27, 0, 0.03), // handle
      tint(new CylinderGeometry(0.018, 0.018, 0.44, 6), '#8d9199', 0, 0, 0), // hinge barrel
    ])
  const doorL = new Mesh(half(1), doorMat)
  doorL.position.set(-0.315, F + D.y, MOUTH_FRONT + 0.02)
  const doorR = new Mesh(half(-1), doorMat)
  doorR.position.set(0.315, F + D.y, MOUTH_FRONT + 0.02)
  root.add(doorL, doorR)
  parts.door = doorL
  parts.door2 = doorR
  parts.doorMat = doorMat
  parts.fireMat = fireMat

  // Fake firelight (no real light): additive glow quads in front of the door and on the floor.
  const dot = toTexture(paintSoftDot(64))
  const glowMat = new MeshBasicMaterial({ map: dot, color: new Color(1, 0.5, 0.15), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false })
  const halo = new Mesh(new PlaneGeometry(1.3, 1.1), glowMat)
  halo.position.set(0, F + D.y + 0.05, BH + 0.32)
  halo.renderOrder = 3
  root.add(halo)
  const floorMat = glowMat.clone()
  const floorGlow = new Mesh(new PlaneGeometry(1.9, 1.6), floorMat)
  floorGlow.rotation.x = -Math.PI / 2
  floorGlow.position.set(0, F + 0.075, BH + 0.75)
  floorGlow.renderOrder = 3
  root.add(floorGlow)
  parts.glowMat = glowMat
  parts.floorMat = floorMat

  // Whistle chain from the pulley under the roof with a brass D-handle (the reference's chain pull).
  const chain = []
  for (let i = 0; i < 9; i++) chain.push(tint(new TorusGeometry(0.017, 0.0045, 3, 6), '#4a4d52', 0, -0.02 - i * 0.031, 0, 0, i % 2 ? Math.PI / 2 : 0, Math.PI / 2))
  chain.push(tint(new TorusGeometry(0.055, 0.011, 5, 10, Math.PI), COL.brass, 0, -0.31, 0, 0, 0, Math.PI))
  chain.push(tint(new BoxGeometry(0.13, 0.016, 0.016), COL.brass, 0, -0.31, 0))
  chain.push(tint(new CylinderGeometry(0.014, 0.014, 0.09, 6), '#e0b45a', 0, -0.365, 0, 0, 0, Math.PI / 2)) // the grip
  const cord = new Mesh(merge(chain), metal)
  cord.position.set(K.whistle.x, F + 2.0, K.whistle.z)
  root.add(cord)
  parts.cord = cord

  // Water valve (injector) wheel: red, five spokes.
  const VV = K.valve
  const wheelParts = [tint(new TorusGeometry(VV.radius, 0.018, 6, 18), COL.red)]
  for (let i = 0; i < 5; i++) {
    const spoke = new BoxGeometry(VV.radius, 0.022, 0.016)
    spoke.translate(VV.radius / 2, 0, 0)
    wheelParts.push(tint(spoke, COL.red, 0, 0, 0, 0, 0, (i * TAU) / 5))
  }
  wheelParts.push(tint(new CylinderGeometry(0.03, 0.03, 0.05, 8), COL.brass, 0, 0, 0.01, Math.PI / 2))
  const valve = new Mesh(merge(wheelParts), matte)
  valve.position.set(VV.x, F + VV.y, BH + 0.1)
  root.add(valve)
  parts.valve = valve

  // Shovel: wooden shaft and D-grip, steel blade with raised sides; handle along +Y from the blade. Carries a few lumps when loaded.
  const shovel = new Mesh(
    merge([
      tint(new CylinderGeometry(0.019, 0.019, 0.9, 6), COL.wood, 0, 0.53, -0.02),
      tint(new BoxGeometry(0.06, 0.08, 0.03), COL.steel, 0, 0.06, -0.08), // socket
      tint(new BoxGeometry(0.25, 0.014, 0.28), COL.steel, 0, 0, 0.06),
      tint(new BoxGeometry(0.014, 0.05, 0.26), COL.steel, 0.12, 0.02, 0.06),
      tint(new BoxGeometry(0.014, 0.05, 0.26), COL.steel, -0.12, 0.02, 0.06),
      tint(new BoxGeometry(0.25, 0.06, 0.014), COL.steel, 0, 0.025, -0.075),
      tint(new TorusGeometry(0.055, 0.012, 4, 8, Math.PI), COL.wood, 0, 0.98, -0.02),
      tint(new CylinderGeometry(0.014, 0.014, 0.11, 6), COL.wood, 0, 1.035, -0.02, 0, 0, Math.PI / 2),
    ]),
    matte,
  )
  const load = new Mesh(
    merge([
      tint(new IcosahedronGeometry(0.06, 0), COL.coal, -0.05, 0.05, 0.05, 0.4, 1, 0, true),
      tint(new IcosahedronGeometry(0.055, 0), COL.coal, 0.06, 0.045, 0.08, 1.2, 0.3, 0, true),
      tint(new IcosahedronGeometry(0.05, 0), COL.coal, 0.01, 0.08, 0.0, 2, 2.5, 0, true),
    ]),
    matte,
  )
  load.visible = false
  shovel.add(load)
  root.add(shovel)
  parts.shovel = shovel
  parts.load = load

  root.traverse((m) => {
    m.castShadow = false
  })
  parts.meshes = []
  root.traverse((m) => m.isMesh && parts.meshes.push(m))
  parts.halo = halo
  parts.floorGlow = floorGlow
  return parts
}

export function createCab({ train, camera, particles, hud, sfx, platforms, riding }) {
  const engine = train.engine
  const body = engine.body
  const engineSim = train.engineSim
  const sim = engineSim.sim
  const parts = buildParts(body)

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
    lastCharge: 0, // charge of the last throw (S.window is the green)
    throws: 0,
  }
  // Needle: angle in pressure units, spring-damped.
  const needle = { a: sim.pressure, v: 0, kick: 0 }
  let brakeNeedle = 0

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
    { name: 'door', label: 'Firebox door <kbd>G</kbd>', p: v3(0, F + K.door.y, MOUTH_FRONT + 0.03), r: 0.32 },
    { name: 'whistle', label: 'Whistle <kbd>H</kbd> (hold)', p: v3(0, 0, 0), r: 0.14 },
    { name: 'valve', label: 'Water valve <kbd>J</kbd>', p: v3(K.valve.x, F + K.valve.y, BH + 0.1), r: 0.17 },
    { name: 'coal', label: 'Coal: hold to shovel <kbd>C</kbd>', p: v3(K.coalGate.x, F + K.coalGate.y, K.coalGate.z - 0.4), r: 0.55 },
    { name: 'gauge', label: 'Steam pressure', p: v3(K.gauge.x, F + K.gauge.y, BH + 0.08), r: 0.18 },
    { name: 'brakeGauge', label: 'Brake pressure', p: v3(-K.gauge.x, F + K.gauge.y, BH + 0.08), r: 0.18 },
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
  // Reverse gear (V / REVERSE button): the train must be (nearly) stopped. It lets go of the brake and
  // pushes the throttle into the reverse notch; press again to put the throttle back to neutral.
  function toggleReverse() {
    if (sim.throttleTarget < 0) {
      setThrottle(0)
      hud.banner('Forward again', 'Throttle in neutral', 'good', 1.4)
      return
    }
    if (train.speed > 0.5) {
      hud.banner('Stop first', 'Brake until the train stands still, then reverse', 'bad', 1.8)
      return
    }
    setBrake(0)
    setThrottle(-0.35)
    hud.banner('REVERSE', 'Backing up. Press V again for neutral, brake to stop', 'good', 2)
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
    if (!riding.inCab || ctl.shovel !== 'rest') return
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
    // The tutorial reads how the scoop was timed (too early / in the green / too late).
    ctl.lastCharge = ctl.charge
    ctl.throws++
    ctl.shovel = 'throw'
    ctl.shovelT = 0
  }

  function endControls() {
    if (ctl.dragging) inputState.lookHold = false
    ctl.dragging = null
    sim.whistle = false
    ctl.mouseShovel = ctl.mouseWhistle = false
    if (ctl.shovel === 'scoop' || ctl.shovel === 'hold') ctl.shovel = 'return'
  }

  // --- Keys ---
  onKey('KeyC', () => riding.inCab && shovelDown()) // elsewhere C ducks (riding.js)
  onKeyUp('KeyC', () => shovelUp())
  onKey('KeyG', () => riding.inCab && toggleDoor())
  onKey('KeyH', () => riding.inCab && setWhistle(true))
  onKeyUp('KeyH', () => setWhistle(false))
  onKey('KeyJ', () => riding.inCab && toggleValve())
  onKey('KeyV', () => riding.inCab && toggleReverse())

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
    if (!t || !riding.inCab) return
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
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target !== canvas || !riding.inCab) return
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
    request('tension', 'boiler', zone === 'red' || sim.burst)
  })
  let burstFx = 0
  engineSim.on('burst', () => {
    sfx.play('burst', worldOf(0, F + 1.4, BH + 0.4))
    vibrate(AUDIO.vibrate.burst)
    hud.banner('BOILER BURST!', riding.inCab ? 'Hammer every leak within 20 seconds' : 'Get to the cab and patch it!', 'bad', 3)
    burstFx = 1.6
    needle.v += 3
    request('tension', 'boiler', true)
    if (riding.inCab && isLocked()) document.exitPointerLock?.() // the mouse is needed to hit the seams
  })
  engineSim.on('patched', (ok) => {
    request('tension', 'boiler', sim.zone === 'red')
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
      hud.banner('Smooth Stop!', `${r.distance < 1.2 ? 'Spot on' : 'Inside the posts'} - green-run bonus ${bonus} m`, 'good', 3.2)
      sfx.play('chime', null)
      vibrate(AUDIO.vibrate.clean)
    } else if (r.kind === 'overshoot') hud.banner(`Overshot by ${Math.round(r.distance)} m`, 'Stopped: pull the throttle back into REV to back up', 'bad', 3)
    else hud.banner(`${Math.round(r.distance)} m short`, 'Creep forward between the posts', '', 2.6)
  })

  // Chuffs and joints kick the needle.
  train.onChuff((when, strength) => {
    needle.kick += (Math.random() - 0.5) * K.needle.chuff * strength
  })
  train.onClack((when, x, y, z, carIndex) => {
    if (carIndex <= 1) needle.kick += (Math.random() < 0.5 ? -1 : 1) * K.needle.clack
  })

  // --- Frame update ---
  let wasInCab = false
  const seamTmp = new Vector3()
  const ndc = new Vector3()
  const qTmp = new Quaternion()
  const upY = new Vector3(0, 1, 0)
  const dirTmp = new Vector3()
  const posA = new Vector3()
  const posB = new Vector3()
  const doorLocal = v3(0, F + K.door.y + 0.02, BH + 0.08)
  const lodV = new Vector3()
  const LOD = K.interiorLod
  let warmFrames = 3
  let fxTimer = { safety: 0, whistle: 0, injector: 0, sparks: 0, burst: 0, leaks: 0 }
  let time = 0
  let night = 0
  let textTimer = 0
  let gaugeLabel = ''
  let hintGlow = 0

  // Shovel blade path (car space): rest against the left wall -> coal -> fire door.
  const rest = v3(-1.22, F + 0.02, 4.25)
  const coal = v3(K.coalGate.x, F + K.coalGate.y, K.coalGate.z)
  const hands = new Vector3()
  function placeShovel(dt) {
    const sh = parts.shovel
    ctl.shovelT += dt
    const W = S.windUp
    hands.set(riding.x * 0.6, F + 1.05, Math.min(riding.z + 0.2, 4.3))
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
    parts.load.visible = ctl.shovel === 'hold' || ctl.shovel === 'throw' || (ctl.shovel === 'scoop' && ctl.shovelT > W * 0.7)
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
    setThrottle,
    setBrake,
    toggleDoor,
    toggleValve,
    toggleReverse,
    setWhistle,
    shovelDown,
    shovelUp,
    // Touch tap on the world (touch.js): act on the control under the finger.
    tap(clientX, clientY) {
      if (!riding.inCab) return
      act(pick((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1), false)
    },
    // The tutorial's control badges: where a cab control is on screen now (css px). out = { x, y, on }; on is false
    // when it is behind the camera, off screen or the player is not in the cab. Names: throttle, brake, door, coal,
    // gauge, valve, whistle.
    screenOf(name, out) {
      out.on = false
      if (!riding.inCab) return out
      const t = targets.find((x) => x.name === name)
      if (!t) return out
      ndc.copy(t.p).applyMatrix4(bodyWorld).project(camera)
      if (ndc.z > 1 || ndc.x < -1.1 || ndc.x > 1.1 || ndc.y < -1.1 || ndc.y > 1.1) return out
      out.x = (ndc.x * 0.5 + 0.5) * window.innerWidth
      out.y = (-ndc.y * 0.5 + 0.5) * window.innerHeight
      out.on = true
      return out
    },
    get lastThrow() {
      return { charge: ctl.lastCharge, n: ctl.throws, w0: S.window[0], w1: S.window[1] }
    },
    // Phase 12: the gauge glows (0..1) when the tutorial wants the player to look at it. Brightens the
    // unlit dial face warm (no extra mesh, no allocation).
    setHint(v) {
      hintGlow = v
      this.setNight(night)
    },
    setNight(t) {
      night = t
      const k = 1 - t * 0.35
      parts.dialMat.color.setRGB(k * (1 + hintGlow * 1.1), k * (1 + hintGlow * 0.7), k * (1 + hintGlow * 0.15))
      parts.brakeDialMat.color.setScalar(k)
    },
    update(dt) {
      time += dt
      // Drawn pose of the body (train.update has set it this frame).
      // riding.update has already refreshed every car's matrices this frame: only make sure the body's own is current.
      body.updateWorldMatrix(true, false)
      bodyWorld.copy(body.matrixWorld)
      const zoneShown = sim.burst ? 'burst' : sim.zone

      const inCab = riding.inCab
      if (wasInCab && !inCab) endControls() // walked out of the cab with a lever or the shovel in hand
      wasInCab = inCab
      // Interior LOD: the detailed cab (static and moving parts) is drawn only near the cab; hysteresis stops flicker at the edge.
      const camD2 = worldOf(0, F + 1.2, K.z, lodV).distanceToSquared(camera.position)
      const lodR = parts.root.visible ? LOD.hide : LOD.show
      parts.root.visible = inCab || camD2 < lodR * lodR
      // Warm-up: the first frames draw the whole interior (every part, culling off) wherever the camera is, so its shaders compile
      // and its textures upload during loading, not as a hitch the moment the player first walks up to the cab or opens the door.
      if (warmFrames > 0) {
        warmFrames--
        parts.root.visible = true
        for (const m of parts.meshes) m.frustumCulled = warmFrames === 0
      }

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
      parts.door.rotation.y = -1.75 * ctl.door
      parts.door2.rotation.y = 1.75 * ctl.door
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
      brakeNeedle += (Math.min(1, Math.max(0, sim.brakeForce ?? sim.brake)) - brakeNeedle) * (1 - Math.exp(-6 * dt))
      parts.needle2.rotation.z = 0.75 * Math.PI - brakeNeedle * 1.5 * Math.PI
      // Gauge glass rattles in its mount when hot.
      const jig = rattle * 0.08
      parts.dial.position.x = jig ? (Math.random() - 0.5) * jig : 0
      parts.dial.position.y = F + K.gauge.y + (jig ? (Math.random() - 0.5) * jig : 0)

      // --- Firebox glow (no real light) ---
      const flicker = 0.82 + 0.12 * Math.sin(time * 13.1) * Math.sin(time * 7.3 + 1) + Math.random() * 0.06
      const heat = sim.heat
      parts.fireMat.color.setRGB(1, 0.42 + heat * 0.2, 0.1 + heat * 0.08).multiplyScalar((0.35 + heat * 2.6) * flicker)
      const open = ctl.door
      parts.glowMat.opacity = Math.min(1, heat * (0.12 + open * 0.75) * flicker * (1 + night * 0.4))
      parts.floorMat.opacity = Math.min(1, heat * (0.06 + open * 0.6) * flicker * (1 + night * 0.5))
      parts.doorMat.emissiveIntensity = heat * flicker * (1 - open) * (0.55 + night * 0.6) // the perforations glow when shut
      // The glow quads sit right in front of the driver's eye (big overdraw on mobile): skip them while they add nothing.
      parts.halo.visible = warmFrames > 0 || parts.glowMat.opacity > 0.004
      parts.floorGlow.visible = warmFrames > 0 || parts.floorMat.opacity > 0.004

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
      hud.setRiding(inCab || riding.boardingCab)
      hud.setEcho(!inCab && zoneShown !== 'green' ? zoneShown : null, p)
      // Text readouts refresh at 5 Hz (strings are not rebuilt every frame).
      textTimer -= dt
      const refreshText = textTimer <= 0
      if (refreshText) textTimer = 0.2
      if (inCab) {
        if (refreshText) hud.readout(sim.coal, sim.tank, sim.water, platforms.distanceTo(train.s - K.z), sim.greenDistance)
        hud.controls(sim)
      }
      // Crosshair and hover (desktop, first person, cursor captured; or the free mouse).
      if (inCab && !touch) {
        const locked = isLocked()
        hovered = locked ? pick(0, 0) : mouse.in && !locked ? pick(mouse.x, mouse.y) : null
        if (ctl.dragging) hovered = targets[ctl.dragging === 'throttle' ? 0 : 1]
        let label = hovered?.label ?? null
        if (hovered?.name === 'gauge') {
          if (refreshText) gaugeLabel = `Steam pressure: <b>${zoneShown.toUpperCase()}</b> ${Math.round(p * 100)}%`
          label = gaugeLabel
        } else if (hovered?.name === 'brakeGauge') {
          if (refreshText) gaugeLabel = `Brake: <b>${Math.round(sim.brakeForce * 100)}%</b>`
          label = gaugeLabel
        }
        hud.setCrosshair(locked, !!hovered, label)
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
