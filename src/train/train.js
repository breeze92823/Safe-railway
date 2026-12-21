import { AdditiveBlending, BoxGeometry, Color, ConeGeometry, DoubleSide, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, PointLight, Quaternion, ShaderMaterial, Vector3 } from 'three'
import { ECONOMY, LIGHT, PARTICLES, TIME_OF_DAY, TRACK, TRAIN, PLAYER_DIMS } from '../config.js'
import { origin, onRebase } from '../origin.js'
import { RAPIER, onTick } from '../physics.js'
import * as physics from '../physics.js'
import { curvatureAt, ensureAhead, gradeAt, heightAt, sampleAt } from '../track.js'
import { player, shovePlayer } from '../player.js'
import { buildCoach, buildEngine, buildTender, createMaterials, wheelGeometry } from './models.js'
import { createEngineSim } from './engine.js'

// The train: engine, tender and two coaches running along the track by arc
// length. Each car follows the rails through two pivot points (its trucks), so
// it turns correctly on curves; couplers stretch and bunch a little with
// acceleration. Simulated at the physics rate (positions, colliders, events),
// drawn interpolated. Visual life: wheels spin at the right rate, the side and
// main rods pump, coach bodies lean out on curves, wobble and kick at rail joints.
// Cars follow the grade too: height and pitch from their two pivots.
// Speed comes from the steam engine (engine.js): throttle, pressure, brake, grade.
// Events for sound and smoke: onChuff (4 per driver turn while steam is used)
// and onClack (an axle crossing a rail joint), stamped with exact simulation time.
// Stack smoke is tinted by the boiler zone (PARTICLES.smokeByZone).

const TAU = Math.PI * 2
const G2 = TRACK.gauge / 2
const SIDES = [-1, 1]

// opts.engineSim: crew mode swaps in the remote engine (net/remoteEngine.js): the server drives the train.
export function createTrain(scene, particles, opts = {}) {
  const materials = createMaterials()
  const defs = [buildEngine(materials), buildTender(materials), buildCoach(materials, 1), buildCoach(materials, 2)]
  const root = new Group()
  root.name = 'train'
  scene.add(root)

  // Car centre offsets (arc length behind the engine centre).
  const offsets = [0]
  for (let i = 1; i < defs.length; i++) offsets.push(offsets[i - 1] - (defs[i - 1].back + TRAIN.coupling - defs[i].front))

  const cars = defs.map((def, i) => {
    const carRoot = new Group()
    carRoot.rotation.order = 'YXZ' // yaw, then pitch along the grade
    const body = def.group
    carRoot.add(body)
    root.add(carRoot)
    const b = def.box
    const rb = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hw, b.h / 2, b.hl).setTranslation(0, b.h / 2 + 0.2, b.z), rb)
    return {
      def,
      root: carRoot,
      body,
      rb,
      s: 0,
      sPrev: 0,
      slack: 0,
      roll: 0,
      kick: 0,
      bump: 0,
      joints: def.axles.map(() => 0),
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      phase: i * 1.7,
      detached: false, // Phase 15: shed by an uncoupler
      v: 0,
      sink: 0,
    }
  })

  // Phase 15: an uncoupler can shed the last car. It stays in `cars` (passengers, riding and the deck code index it), flagged
  // `detached`: it then coasts to a stop on its own arc position and `tailIndex` is the last car still on the train.
  const SHED = { decel: 1.5 }
  const shedCar = cars[cars.length - 1]

  // --- Interior lights (night): one in the cab, two per coach. Kept on the train group (not under a car) so a shed car hiding
  // never changes the scene's light count; placed every frame from their car's pose. ---
  const LT = LIGHT.train
  const interior = [] // { car, light, local, level }
  function addInterior(car, cfg, at) {
    const light = new PointLight(LT.color, 0, cfg.distance, 0)
    light.castShadow = false
    root.add(light)
    interior.push({ car, light, local: new Vector3(...at), level: cfg.intensity })
  }
  // Daylight only (TIME_OF_DAY.allowNight false): no interior lights at all. Even at zero brightness each one cost every lit pixel
  // on screen a light loop (five of them: a real cost on phones). Turning night back on brings them back.
  if (TIME_OF_DAY.allowNight) {
    addInterior(cars[0], LT.cab, LT.cab.at)
    for (const c of cars.slice(2)) for (const at of LT.coach.at) addInterior(c, LT.coach, at) // cars: engine, tender, coaches
  }
  // Headlight (night): NO real light, so it costs nothing per pixel on weak phones. A soft additive beam cone from the lens and
  // a light pool on the track ahead, both parented to the engine body (meshes: hiding them by day is free, no recompiles).
  const HD = LT.head
  const headLens = new Vector3(...HD.lens)
  const headAim = new Vector3(...HD.aim)
  const glowMat = (frag) =>
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      uniforms: { color: { value: new Color(HD.color) }, opacity: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 color; uniform float opacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        vec3 safeNorm(vec3 v) { return v * inversesqrt(max(dot(v, v), 1e-8)); }
        void main() { ${frag} a = clamp(a, 0.0, 1.0); gl_FragColor = vec4(color * a, a); }`,
    })
  // Beam: brightest at the lens, gone at the far end, soft at its silhouette so it reads as light, not a solid.
  const beamGeo = new ConeGeometry(HD.beamRadius, HD.beamLength, 20, 1, true)
  beamGeo.rotateX(Math.PI / 2) // apex to +z
  beamGeo.translate(0, 0, -HD.beamLength / 2) // apex at the lens, opening forward (-z)
  const beamMat = glowMat('float t = clamp(vUv.y, 0.0, 1.0); float e = abs(dot(safeNorm(vN), safeNorm(vV))); float a = opacity * t * t * e * e;')
  const beam = new Mesh(beamGeo, beamMat)
  beam.position.copy(headLens)
  beam.rotation.x = Math.atan2(headAim.y - headLens.y, headLens.z - headAim.z) // tilt down toward the aim point
  // Pool: a soft oval of light on the track ahead (radial falloff, stronger toward the engine).
  const P = HD.pool
  const poolGeo = new PlaneGeometry(P.width, P.length)
  poolGeo.rotateX(-Math.PI / 2)
  const poolMat = glowMat('vec2 d = (vUv - 0.5) * 2.0; float r = dot(d, d); float a = opacity * max(0.0, 1.0 - r) * (0.55 + 0.45 * vUv.y);')
  const pool = new Mesh(poolGeo, poolMat)
  pool.position.set(0, P.y, P.z)
  for (const m of [beam, pool]) {
    m.renderOrder = 2
    m.frustumCulled = false
    m.visible = false
    cars[0].body.add(m)
  }

  // Low preset: the interior point lights are switched off (setRealLights) and the train's own materials get a faint warm
  // self-glow at night instead; main.js also lifts the ambient fill while the player is inside a car.
  let realLights = true
  const glowMats = ['iron', 'black', 'red', 'wood', 'coach', 'trim', 'roof', 'plate'].map((k) => materials[k])
  const warmGlow = new Color(LT.lowGlowColor)

  let interiorLevel = 0
  function placeInterior() {
    beamMat.uniforms.opacity.value = HD.beamOpacity * interiorLevel
    poolMat.uniforms.opacity.value = P.opacity * interiorLevel
    beam.visible = pool.visible = interiorLevel > 0
    if (!realLights) return
    for (const it of interior) {
      const car = it.car
      it.light.intensity = car.detached ? 0 : it.level * interiorLevel
      if (it.light.intensity === 0) continue
      car.root.updateMatrix()
      car.body.updateMatrix()
      it.light.position.copy(it.local).applyMatrix4(car.body.matrix).applyMatrix4(car.root.matrix)
    }
  }

  // --- Instanced wheels and rods ---
  const wheelMat = new MeshStandardMaterial({ color: TRAIN.colors.red, roughness: 0.5, metalness: 0.2 })
  const steel = new MeshStandardMaterial({ color: '#b9bec4', roughness: 0.3, metalness: 0.9 })
  let driverCount = 0
  let smallCount = 0
  for (const c of cars) for (const a of c.def.axles) a.driver ? (driverCount += 2) : (smallCount += 2)
  const drivers = new InstancedMesh(wheelGeometry(TRAIN.driverRadius, 14), wheelMat, driverCount)
  // Its own copy of the black: one material shared by an InstancedMesh and plain meshes makes three.js switch its shader program
  // twice every frame (and rebuild the program key each time). It glows with the rest at night (glowMats).
  const smallsMat = materials.black.clone()
  glowMats.push(smallsMat)
  const smalls = new InstancedMesh(wheelGeometry(TRAIN.truckWheelRadius, 0), smallsMat, smallCount)
  const rods = new InstancedMesh(new BoxGeometry(1, 1, 1), steel, 6)
  for (const m of [drivers, smalls, rods]) {
    m.castShadow = true
    m.frustumCulled = false
    root.add(m)
  }

  // --- State ---
  const engineSim = opts.engineSim ?? createEngineSim()
  const sim = engineSim.sim
  const state = {
    s: TRAIN.startS,
    speed: 0,
    accel: 0,
    simTime: 0,
    chuffIndex: 0,
    night: 0,
  }
  const listeners = { chuff: [], clack: [] }
  const tmp = { x: 0, z: 0, heading: 0 }
  const tmp2 = { x: 0, z: 0, heading: 0 }

  // Car pose from its centre arc length: midpoint of the two pivots, yaw and pitch along them.
  function pose(car, s) {
    const p = car.def.pivots
    sampleAt(s + p, tmp)
    sampleAt(s - p, tmp2)
    const dx = tmp.x - tmp2.x
    const dz = tmp.z - tmp2.z
    car.x = (tmp.x + tmp2.x) / 2 - origin.x
    car.z = (tmp.z + tmp2.z) / 2 - origin.z
    car.yaw = Math.atan2(-dx, -dz)
    const hf = heightAt(s + p)
    const hb = heightAt(s - p)
    car.y = (hf + hb) / 2
    car.pitch = Math.atan2(hf - hb, 2 * p)
  }

  function placeCar(car, s) {
    pose(car, s)
    for (let i = 0; i < car.joints.length; i++) car.joints[i] = Math.floor((s - car.def.axles[i].z) / TRACK.jointSpacing)
  }

  for (let i = 0; i < cars.length; i++) {
    cars[i].s = cars[i].sPrev = state.s + offsets[i]
    placeCar(cars[i], cars[i].s)
  }
  state.chuffIndex = Math.floor((state.s * TRAIN.chuffsPerTurn) / (TAU * TRAIN.driverRadius))

  // --- Rescue tow (Phase 9): a scripted pull to a stop mark: ease up to ECONOMY.tow.speed, brake to rest on it ---
  const tow = { on: false, target: 0 }
  const shock = { left: 0 }
  let speedCap = 0 // m/s, 0 = none: the tutorial's governor (onboarding/tutorial.js) eases the train back above it
  function towAccel(dt) {
    const T = ECONOMY.tow
    const dist = tow.target - state.s
    if (dist < 0.4 && state.speed < 0.2) {
      tow.on = false
      return -state.speed / dt
    }
    const want = dist <= 0.05 ? 0 : Math.min(T.speed, Math.sqrt(2 * T.brake * 0.85 * Math.max(0, dist)) + 0.3)
    const dv = Math.max(-T.brake * 1.6 * dt, Math.min(T.accel * dt, want - state.speed))
    return dv / dt
  }

  // --- Simulation tick ---
  const q = new Quaternion()
  const euler = new Euler(0, 0, 0, 'YXZ')
  const yAxis = new Vector3(0, 1, 0)
  const carQuat = (car) => q.setFromEuler(euler.set(car.pitch, car.yaw, 0, 'YXZ'))
  function tick(dt) {
    state.simTime += dt
    // Steam engine: throttle, pressure, brake, grade -> acceleration.
    let a = engineSim.tick(dt, state.speed, gradeAt(state.s), state)
    if (tow.on) a = towAccel(dt) // the company engine pulls the train to the stop mark (Phase 9)
    if (shock.left > 0) {
      // Phase 15: a blast or a herd stops the train over a few seconds (solo; a crew run's train follows the room)
      a = -state.speed / Math.max(shock.left, dt)
      shock.left -= dt
    }
    if (speedCap > 0 && state.speed > speedCap - 1.5 && a > 0) {
      // The governor: pulling fades out over the last 1.5 m/s and the train eases back if it is above the cap.
      a *= Math.max(0, (speedCap - state.speed) / 1.5)
      if (state.speed > speedCap) a = Math.min(a, -0.35)
    }
    state.speed = Math.max(-TRAIN.maxSpeed, Math.min(TRAIN.maxSpeed, state.speed + a * dt))
    if (Math.abs(state.speed) < 1e-4) state.speed = 0
    state.accel += (a - state.accel) * Math.min(1, dt * 2)

    const sPrev = state.s
    state.s += state.speed * dt
    ensureAhead(state.s)

    // Chuffs: crossing a multiple of a quarter driver turn.
    const perChuff = (TAU * TRAIN.driverRadius) / TRAIN.chuffsPerTurn
    const idx = Math.floor(state.s / perChuff)
    if (idx !== state.chuffIndex) {
      // Exhaust beats only while the cylinders take steam (coasting is quiet).
      if (Math.abs(state.speed) > 0.05 && sim.steamUse > 0.04) {
        const edge = idx > state.chuffIndex ? idx * perChuff : (idx + 1) * perChuff
        const frac = (edge - sPrev) / (state.s - sPrev || 1e-6)
        const when = state.simTime - dt + Math.max(0, Math.min(1, frac)) * dt
        emitChuff(when)
      }
      state.chuffIndex = idx
    }

    // Cars: slack, pose, joints, colliders.
    const slackTarget = Math.max(-1, Math.min(1, -state.accel / 1.2)) * TRAIN.slack
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i]
      car.sPrev = car.s
      if (car.detached) {
        // Shed: it coasts down on its own (never rolls back), then sits on the line.
        car.v = Math.max(0, car.v - SHED.decel * dt)
        car.s += car.v * dt
        car.slack += (0 - car.slack) * Math.min(1, dt * 4)
      } else {
        car.slack += (slackTarget * i - car.slack) * Math.min(1, dt * TRAIN.slackEase)
        car.s = state.s + offsets[i] + car.slack
      }
      pose(car, car.s)
      const axles = car.def.axles
      for (let k = 0; k < axles.length; k++) {
        const sa = car.s - axles[k].z
        const j = Math.floor(sa / TRACK.jointSpacing)
        if (j !== car.joints[k]) {
          {
            const sPrevAxle = car.sPrev - axles[k].z
            const edge = (j > car.joints[k] ? j : j + 1) * TRACK.jointSpacing
            const frac = (edge - sPrevAxle) / (sa - sPrevAxle || 1e-6)
            const when = state.simTime - dt + Math.max(0, Math.min(1, frac)) * dt
            onJoint(car, i, k, when)
          }
          car.joints[k] = j
        }
      }
      carQuat(car)
      car.rb.setNextKinematicTranslation({ x: car.x, y: car.y, z: car.z })
      car.rb.setNextKinematicRotation(q)
    }
    shoveCheck()
  }
  onTick(tick)

  // --- Events ---
  const stackWorld = new Vector3()
  const carMatrix = new Matrix4()
  const engine = cars[0]
  function carMatrixOf(car, out) {
    carQuat(car)
    return out.compose(stackWorld.set(car.x, car.y, car.z), q, ONE)
  }
  const ONE = new Vector3(1, 1, 1)
  const dirX = () => -Math.sin(engine.yaw)
  const dirZ = () => -Math.cos(engine.yaw)

  // Smoke look per boiler zone (colour, density, size), parsed once.
  const smokeLook = {}
  for (const [k, v] of Object.entries(PARTICLES.smokeByZone)) smokeLook[k] = { ...v, color: new Color(v.tint) }
  function smokeTint() {
    const L = smokeLook[sim.burst ? 'burst' : sim.zone]
    particles.tint(L.color, L.mix, L.alpha)
    return L.size
  }

  function emitChuff(when) {
    const strength = Math.min(1, 0.3 + Math.abs(state.speed) / 18 + Math.max(0, state.accel) * 0.4) * Math.min(1, 0.4 + sim.steamUse)
    carMatrixOf(engine, carMatrix)
    const p = stackWorld.copy(engine.def.stack).applyMatrix4(carMatrix)
    for (const fn of listeners.chuff) fn(when, strength, p.x, p.y, p.z)
    // Smoke: starts at the train's speed and drags back into a trail.
    const v = state.speed
    const puffs = particles.scale > 0.8 ? 2 : 1
    const size = smokeTint()
    for (let n = 0; n < puffs; n++) {
      particles.emit('smoke', p.x, p.y, p.z, dirX() * v * 0.9 + (Math.random() - 0.5) * 1.2, 5 + Math.random() * 3 + strength * 3, dirZ() * v * 0.9 + (Math.random() - 0.5) * 1.2, (0.8 + strength * 0.5) * size)
    }
    particles.clearTint()
    // Cylinder cocks blow steam while the engine works hard at low speed.
    if (Math.abs(v) < 7) {
      for (const c of engine.def.cylinders) {
        const cp = stackWorld.copy(c).applyMatrix4(carMatrix)
        const side = Math.sign(c.x)
        const ox = Math.cos(engine.yaw) * side
        const oz = -Math.sin(engine.yaw) * side
        particles.emit('steam', cp.x, cp.y, cp.z, ox * 4 + dirX() * v, 0.8, oz * 4 + dirZ() * v, 1 - Math.abs(v) / 10)
      }
    }
  }

  function onJoint(car, carIndex, axleIndex, when) {
    car.kick += (axleIndex & 1 ? 1 : -1) * TRAIN.sway.joint
    car.bump = TRAIN.bounce
    if (!listeners.clack.length) return
    const z = car.def.axles[axleIndex].z
    const x = car.x + Math.sin(car.yaw) * z
    const zz = car.z + Math.cos(car.yaw) * z
    for (const fn of listeners.clack) fn(when, x, car.y + 0.5, zz, carIndex)
  }

  // A car running into the player flings them clear; a parked car just pushes.
  function shoveCheck() {
    if (player.riding) return
    const r = PLAYER_DIMS.radius
    const px = player.position.x
    const pz = player.position.z
    for (const car of cars) {
      const b = car.def.box
      const dx = px - car.x
      const dz = pz - car.z
      if (dx * dx + dz * dz > (b.hl + 4) * (b.hl + 4)) continue
      const cy = Math.cos(car.yaw)
      const sy = Math.sin(car.yaw)
      const lx = dx * cy - dz * sy
      const lz = dx * sy + dz * cy - b.z
      if (Math.abs(lx) >= b.hw + r || Math.abs(lz) >= b.hl + r) continue
      if (player.position.y > car.y + b.h + 0.2 - 0.3) continue // standing on the roof
      const side = lx >= 0 ? 1 : -1
      const nx = side * (b.hw + r + 0.08)
      const wx = car.x + nx * cy + (lz + b.z) * sy
      const wz = car.z - nx * sy + (lz + b.z) * cy
      const ox = cy * side
      const oz = -sy * side
      const k = TRAIN.shove
      const fast = Math.abs(state.speed) > 2
      shovePlayer(wx, wz, fast ? ox * k.speed + dirX() * state.speed * 0.5 : 0, fast ? k.lift : 0, fast ? oz * k.speed + dirZ() * state.speed * 0.5 : 0)
      return
    }
  }

  onRebase(() => {
    for (const car of cars) {
      pose(car, car.s)
      car.rb.setTranslation({ x: car.x, y: car.y, z: car.z }, true)
    }
  })

  // --- Drawing ---
  const local = new Matrix4()
  const inst = new Matrix4()
  const lp = new Vector3()
  const lq = new Quaternion()
  const flip = new Quaternion().setFromAxisAngle(yAxis, Math.PI)
  const xAxis = new Vector3(1, 0, 0)
  const spinQ = new Quaternion()
  const S = new Vector3()

  function setInstance(mesh, i, px, py, pz, quat, sx = 1, sy = 1, sz = 1) {
    lp.set(px, py, pz)
    S.set(sx, sy, sz)
    local.compose(lp, quat, S)
    inst.multiplyMatrices(carMatrix, local)
    mesh.setMatrixAt(i, inst)
  }

  function drawRods(sDriver) {
    const R = TRAIN.driverRadius
    const rc = 0.34
    const def = engine.def
    const [z1, z2] = def.driverZ
    const L = z1 - def.crossheadZ
    let n = 0
    for (const side of SIDES) {
      const phi = -sDriver / R + (side > 0 ? Math.PI / 2 : 0)
      const py = R + rc * Math.cos(phi)
      const pz = rc * Math.sin(phi)
      const x = side * (G2 + 0.3)
      // Side rod joining the two drivers' crank pins.
      lq.identity()
      setInstance(rods, n++, x, py, (z1 + z2) / 2 + pz, lq, 0.07, 0.14, z2 - z1 + 0.3)
      // Main rod from the crosshead to the front crank pin.
      const pinZ = z1 + pz
      const dy = py - def.cylinderY
      const chZ = pinZ - Math.sqrt(Math.max(0.01, L * L - dy * dy))
      lq.setFromAxisAngle(xAxis, -Math.atan2(dy, pinZ - chZ))
      setInstance(rods, n++, x + side * 0.1, (py + def.cylinderY) / 2, (pinZ + chZ) / 2, lq, 0.08, 0.16, L + 0.2)
      // Piston rod into the cylinder.
      lq.identity()
      const cylBack = -2.75
      setInstance(rods, n++, side * 1.22, def.cylinderY, (chZ + cylBack) / 2, lq, 0.06, 0.06, Math.max(0.05, chZ - cylBack))
    }
    rods.instanceMatrix.needsUpdate = true
  }

  // Called once per frame after physics, with the physics interpolation factor.
  function update(dt, alpha) {
    let di = 0
    let si = 0
    const v = state.speed
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i]
      const s = car.sPrev + (car.s - car.sPrev) * alpha
      pose(car, s)
      car.root.position.set(car.x, car.y - car.sink, car.z)
      car.root.rotation.set(car.pitch, car.yaw, 0)
      // Body: lean out on curves, wobble with speed, kick and dip at joints.
      const W = TRAIN.sway
      const stiff = car.def.sway // the engine barely sways, the coaches most
      const lean = Math.max(-0.07, Math.min(0.07, curvatureAt(s) * v * Math.abs(v) * W.curve))
      car.roll += (lean - car.roll) * Math.min(1, dt * W.ease)
      car.kick *= Math.exp(-dt * 6)
      car.bump *= Math.exp(-dt * 10)
      const sv = Math.min(1, Math.abs(v) / 15)
      const wobble = Math.sin(state.simTime * 2.6 + car.phase) * W.wobble * sv
      car.body.rotation.z = (car.roll + car.kick + wobble) * stiff
      car.body.rotation.x = Math.sin(state.simTime * 1.9 + car.phase) * W.wobble * 0.3 * sv * stiff
      car.body.position.y = -car.bump * stiff

      // Wheels.
      carMatrixOf(car, carMatrix)
      for (const axle of car.def.axles) {
        const sa = s - axle.z
        const ang = -sa / axle.r
        for (const side of SIDES) {
          spinQ.setFromAxisAngle(xAxis, side > 0 ? -ang : ang)
          if (side > 0) lq.multiplyQuaternions(flip, spinQ)
          else lq.copy(spinQ)
          const hide = car.sink > 3 ? 0 : 1 // a shed car that has sunk out of sight takes its wheels with it
          if (axle.driver) setInstance(drivers, di++, side * G2, axle.r, axle.z, lq, hide, hide, hide)
          else setInstance(smalls, si++, side * G2, axle.r, axle.z, lq, hide, hide, hide)
        }
      }
      if (i === 0) drawRods(s - car.def.driverZ[0])
    }
    drivers.instanceMatrix.needsUpdate = true
    smalls.instanceMatrix.needsUpdate = true

    // Idle smoke (tinted by the boiler) while standing or coasting; dust kicked up at speed on High.
    idleTimer -= dt
    if ((Math.abs(v) < 0.6 || sim.steamUse <= 0.04) && idleTimer <= 0) {
      idleTimer = 0.45
      carMatrixOf(engine, carMatrix)
      const p = stackWorld.copy(engine.def.stack).applyMatrix4(carMatrix)
      const size = smokeTint()
      particles.emit('smoke', p.x, p.y, p.z, dirX() * v * 0.9, 2.2, dirZ() * v * 0.9, 0.6 * size)
      particles.clearTint()
    }
    // Brake shoes spark under hard braking at speed (High: full shower, lower presets a few).
    if (sim.brakeForce > 0.45 && Math.abs(v) > 5) {
      sparkTimer -= dt * sim.brakeForce * Math.min(1, Math.abs(v) / 15) * (particles.scale > 0.8 ? 1 : 0.35)
      if (sparkTimer <= 0) {
        sparkTimer = 0.05
        const car = cars[(Math.random() * cars.length) | 0]
        const axle = car.def.axles[(Math.random() * car.def.axles.length) | 0]
        const side = Math.random() < 0.5 ? -1 : 1
        carMatrixOf(car, carMatrix)
        const sp = stackWorld.set(side * G2, 0.15, axle.z + axle.r * 0.6).applyMatrix4(carMatrix)
        particles.emit('spark', sp.x, sp.y, sp.z, dirX() * v * 0.85 + side * Math.cos(car.yaw) * 1.5, 1.5 + Math.random() * 2, dirZ() * v * 0.85 - side * Math.sin(car.yaw) * 1.5, 0.8 + Math.random() * 0.6)
      }
    }
    if (Math.abs(v) > 8 && particles.scale > 0.9) {
      dustTimer -= dt
      if (dustTimer <= 0) {
        dustTimer = 0.12
        const last = cars[cars.length - 1]
        const off = last.def.back
        const side = Math.random() < 0.5 ? -1 : 1
        const x = last.x + Math.sin(last.yaw) * off + Math.cos(last.yaw) * side * 1.6
        const z = last.z + Math.cos(last.yaw) * off - Math.sin(last.yaw) * side * 1.6
        particles.emit('dust', x, last.y + 0.3, z, dirX() * v * 0.3, 0.6, dirZ() * v * 0.3, 1)
      }
    }
  }
  let idleTimer = 0
  let dustTimer = 0
  let sparkTimer = 0

  return {
    root,
    state,
    // Phase 10: the engine paint (a cosmetic): the company colour on the cab, beam and wheels.
    setPaint(color) {
      if (color) materials.red.color.set(color)
    },
    cars,
    engine,
    // A gentle top speed (m/s; 0 = none), for the tutorial's first drive.
    setSpeedCap(v) {
      speedCap = v || 0
    },
    forceStop(sec) {
      shock.left = Math.max(shock.left, sec)
    },
    // Phase 15: the last car on the train (the shed one is not).
    get tailIndex() {
      return shedCar.detached ? cars.length - 2 : cars.length - 1
    },
    get shed() {
      return shedCar.detached ? shedCar : null
    },
    // The pin is pulled: the last car is on its own. Returns it (or null when there is none / already shed).
    shedLast() {
      if (shedCar.detached) return null
      shedCar.detached = true
      shedCar.v = Math.max(0, state.speed)
      shedCar.sink = 0
      return shedCar
    },
    // The shed car has been out of sight long enough: it goes under, then is hidden (its wheels go with it, see update).
    sinkShed(dt) {
      if (!shedCar.detached || shedCar.sink > 3) return
      shedCar.sink += dt * 1.6
      shedCar.root.visible = shedCar.sink < 3
      if (shedCar.sink > 3) shedCar.rb.setNextKinematicTranslation({ x: shedCar.x, y: -400, z: shedCar.z })
    },
    // A new run: the car is back on the train.
    restoreShed() {
      if (!shedCar.detached) return
      shedCar.detached = false
      shedCar.sink = 0
      shedCar.v = 0
      shedCar.root.visible = true
      shedCar.slack = 0
      shedCar.s = shedCar.sPrev = state.s + offsets[cars.length - 1]
      placeCar(shedCar, shedCar.s)
    },
    // Coupler gap between car ends (riders hand over halfway across it).
    coupling: TRAIN.coupling,
    engineSim,
    sim,
    update,
    carMatrixOf,
    dirX,
    dirZ,
    get position() {
      return engine.root.position
    },
    get speed() {
      return state.speed
    },
    get s() {
      return state.s
    },
    // Render-space point beside the line ahead of the engine, facing back at it.
    spawnPoint() {
      const sp = TRAIN.spawn
      sampleAt(state.s + sp.ahead, tmp)
      const rx = Math.cos(tmp.heading)
      const rz = Math.sin(tmp.heading)
      const x = tmp.x + rx * sp.side - origin.x
      const z = tmp.z + rz * sp.side - origin.z
      sampleAt(state.s, tmp2)
      const facing = Math.atan2(tmp2.x - origin.x - x, tmp2.z - origin.z - z)
      return { x, z, facing }
    },
    // Phase 9: tow the train until the cab-centre reference s reaches `targetS` (it stops there).
    startTow(targetS) {
      tow.on = true
      tow.target = targetS
    },
    get towing() {
      return tow.on
    },
    onChuff: (fn) => listeners.chuff.push(fn),
    onClack: (fn) => listeners.clack.push(fn),
    setNight(t) {
      materials.glass.emissiveIntensity = t * LT.glassGlow
      materials.glass.opacity = 0.14 + t * LT.glassOpacity // a faint warm tint at night: the outside stays visible
      materials.lamp.emissiveIntensity = 1.2 + t * 4
      const level = t < 0.02 ? 0 : t
      if (!realLights && level !== interiorLevel) {
        for (const m of glowMats) {
          m.emissive.copy(warmGlow)
          m.emissiveIntensity = level * LT.lowGlow
        }
      }
      interiorLevel = level
      placeInterior()
    },
    // Graphics preset: real interior lights (Medium and up) or the cheap self-glow (Low). Toggling light visibility recompiles
    // shaders once, which only happens on a preset change.
    setRealLights(on) {
      if (on === realLights) return
      realLights = on
      for (const it of interior) it.light.visible = on
      for (const m of glowMats) m.emissiveIntensity = on ? 0 : interiorLevel * LT.lowGlow
      if (!on) for (const m of glowMats) m.emissive.copy(warmGlow)
      placeInterior()
    },
  }
}
