import { Bone, BoxGeometry, BufferAttribute, CanvasTexture, CircleGeometry, CylinderGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, RepeatWrapping, Skeleton, SkinnedMesh, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { STATION, WATER } from '../config.js'
import { isHeld } from '../input.js'
import { player } from '../player.js'
import { FAR, groundUnder } from '../train/deck.js'
import { vibrate } from '../audio/engineAudio.js'
import { createWaterGuide } from './waterGuide.js'

// The water tower's moving parts and the job of taking on water. The spout
// arm hangs from a bracket on the tank; a chain runs down from a pulley beside
// it. Standing near the chain (on the ground beside the tower, or on the
// tender's top) the player holds E or the PULL CHAIN button: the arm swings
// down over the line, aimed at the tender's hatch if it is within reach along
// the line (WATER.hitWindow), and water runs. Into the hatch it fills the
// tender tank; anywhere else it splashes off whatever it hits. Let go and the
// arm swings back up.
// Effects: a falling stream (scrolling translucent cylinder) on every preset;
// splash droplets from the particle pool scaled by the preset (WATER.spray);
// on Medium and High a dark wet patch on the tender top that dries.
// Sound: chain rattle on pull and release, the spout's clank at each end of its
// swing, a gush loop while it runs, splashes when it misses the hatch.

const T = STATION.tower
const H = STATION.hatch
const smooth = (t) => t * t * (3 - 2 * t)
const RAISED = 1.2 // arm pitch up (rad)

function streakTexture() {
  const c = document.createElement('canvas')
  c.width = 32
  c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = 'rgba(200,230,245,0.55)'
  g.fillRect(0, 0, 32, 128)
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * 32
    const y = Math.random() * 128
    const len = 20 + Math.random() * 60
    g.fillStyle = `rgba(255,255,255,${0.35 + Math.random() * 0.5})`
    g.fillRect(x, y, 1.5 + Math.random() * 2, len)
    g.fillRect(x, y - 128, 1.5 + Math.random() * 2, len) // wrap
  }
  const t = new CanvasTexture(c)
  t.wrapS = t.wrapT = RepeatWrapping
  return t
}

export function createTower({ scene, stations, train, riding, hud, particles, sfx, quality, net }) {
  const C = STATION.colors

  // --- The rig: one skinned mesh per station (arm, sleeve, chain, handle on 5 bones),
  // so the whole moving part is one draw call (plus its shadow). ---
  const pieces = []
  const add = (geo, color, bone, x, y, z, rz = 0) => {
    geo.rotateZ(rz)
    geo.translate(x, y, z)
    const g = geo.index ? geo.toNonIndexed() : geo
    const n = g.attributes.position.count
    const col = new Float32Array(n * 3)
    const v = color.match(/\w\w/g).map((h) => parseInt(h, 16) / 255)
    for (let i = 0; i < n; i++) col.set(v, i * 3)
    g.setAttribute('color', new BufferAttribute(col, 3))
    const si = new Uint16Array(n * 4)
    const sw = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      si[i * 4] = bone
      sw[i * 4] = 1
    }
    g.setAttribute('skinIndex', new BufferAttribute(si, 4))
    g.setAttribute('skinWeight', new BufferAttribute(sw, 4))
    if (g.attributes.uv) g.deleteAttribute('uv')
    pieces.push(g)
  }
  // Bind pose (mesh space): bone 1 swing at the hinge, 2 sleeve at the arm tip, 3 chain top, 4 handle.
  const CHAIN_X = 0.18
  const CHAIN_TOP = -0.5
  // Arm along +X from the hinge; counterweight behind.
  add(new CylinderGeometry(0.15, 0.17, T.arm, 10), C.iron, 1, T.arm / 2, 0, 0, -Math.PI / 2)
  add(new CylinderGeometry(0.21, 0.21, 0.1, 10), C.tankBand, 1, T.arm - 0.05, 0, 0, -Math.PI / 2)
  add(new CylinderGeometry(0.12, 0.12, 0.5, 8), C.iron, 1, 0, 0, 0)
  add(new BoxGeometry(0.42, 0.42, 0.36), C.iron, 1, -0.55, 0, 0)
  add(new BoxGeometry(0.5, 0.06, 0.06), C.iron, 1, -0.25, 0.1, 0)
  // Canvas sleeve hanging from the tip (kept vertical).
  add(new CylinderGeometry(0.2, 0.16, 0.85, 10, 1, true), '#c9b07a', 2, T.arm, -0.42, 0)
  add(new CylinderGeometry(0.21, 0.21, 0.08, 10), C.tankBand, 2, T.arm, -0.04, 0)
  // Chain (unit length below its bone, stretched by the bone's scale) and the handle.
  for (let k = 0; k < 20; k++) add(new BoxGeometry(k % 2 ? 0.05 : 0.018, 0.06, k % 2 ? 0.018 : 0.05), '#3a3632', 3, CHAIN_X, CHAIN_TOP - (k + 0.5) / 20, 0)
  add(new BoxGeometry(0.3, 0.05, 0.05), '#5a3a22', 4, CHAIN_X, CHAIN_TOP - 1 - 0.03, 0)
  add(new BoxGeometry(0.03, 0.1, 0.03), '#3a3632', 4, CHAIN_X, CHAIN_TOP - 1 + 0.03, 0)
  const rigGeo = mergeGeometries(pieces)
  for (const g of pieces) g.dispose()
  const rigMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.15 })

  // One rig per pooled station.
  const rigs = stations.pool.map(() => {
    const mesh = new SkinnedMesh(rigGeo, rigMaterial)
    const base = new Bone()
    const swing = new Bone()
    swing.rotation.order = 'YZX'
    const sleeve = new Bone()
    sleeve.position.x = T.arm
    const chain = new Bone()
    chain.position.set(CHAIN_X, CHAIN_TOP, 0)
    const handle = new Bone()
    handle.position.set(CHAIN_X, CHAIN_TOP - 1, 0)
    base.add(swing, chain, handle)
    swing.add(sleeve)
    mesh.add(base)
    mesh.updateMatrixWorld(true)
    mesh.bind(new Skeleton([base, swing, sleeve, chain, handle]))
    mesh.castShadow = true
    mesh.frustumCulled = false
    mesh.visible = false
    scene.add(mesh)
    return { root: mesh, swing, sleeve, chain, handle, pull: 0, sway: Math.random() * 6 }
  })

  // Falling water and the wet patch.
  const streamTex = streakTexture()
  const streamGeo = new CylinderGeometry(WATER.stream.radius, WATER.stream.radius * 1.35, 1, 10, 1, true)
  streamGeo.translate(0, -0.5, 0)
  const stream = new Mesh(streamGeo, new MeshStandardMaterial({ color: '#cfe8f4', map: streamTex, transparent: true, opacity: 0.78, roughness: 0.15, depthWrite: false }))
  stream.visible = false
  stream.renderOrder = 1
  scene.add(stream)
  const wetGeo = new CircleGeometry(1, 16)
  wetGeo.rotateX(-Math.PI / 2)
  const wet = new Mesh(wetGeo, new MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0, depthWrite: false }))
  wet.position.set(H.x, 2.918, H.z - 0.3)
  wet.scale.set(0.95, 1, 1.35)
  wet.visible = false
  train.cars[1].body.add(wet)

  // --- State ---
  const tip = new Vector3()
  const hit = new Vector3()
  const hatchW = new Vector3()
  const chainW = { x: 0, y: 0, z: 0, yaw: 0 }
  const tmpR = { x: 0, y: 0, z: 0, yaw: 0 }
  const loc = { u: 0, v: 0 }
  const inv = new Matrix4()
  const lp = new Vector3()
  const out = { y: 0, box: null }
  let near = false
  let buttonHeld = false
  let forced = false // dev: pull from anywhere
  let wasPulling = false
  let flowing = 0 // 0..1
  let intoHatch = false
  let wetness = 0
  let splashTimer = 0
  let sprayAcc = 0
  let full = false
  let told = false
  let sendT = 0
  // Water by hand: bucket 0..1 is how full the carried bucket is; pouring empties it into the tender tank.
  let bucket = 0
  let pouring = false
  let handSplash = 0
  const B = WATER.bucket
  const guide = createWaterGuide()

  // What the falling water lands on below a world point: car deck top or the ground.
  function landY(p) {
    for (let i = 0; i < train.cars.length; i++) {
      const c = train.cars[i]
      inv.copy(c.body.matrixWorld).invert()
      lp.copy(p).applyMatrix4(inv)
      if (Math.abs(lp.x) > c.def.box.hw + 0.1 || Math.abs(lp.z - c.def.box.z) > c.def.box.hl + 0.1) continue
      groundUnder(c.def.deck, lp.x, lp.z, 0.05, 99, out)
      if (out.y > FAR) {
        lp.y = out.y
        lp.applyMatrix4(c.body.matrixWorld)
        return lp.y
      }
    }
    return stations.current.y + 0.02
  }

  function update(dt, night) {
    const cur = stations.current
    // Place every rig at its station's pivot (cheap: only on placement or rebase changes).
    for (let i = 0; i < rigs.length; i++) {
      const st = stations.pool[i]
      const rig = rigs[i]
      rig.root.visible = st.visible
      if (!st.active) continue
      stations.toRender(st, stations.towerU, T.pivot.v, T.pivot.y, tmpR)
      rig.root.position.set(tmpR.x, tmpR.y, tmpR.z)
      rig.root.rotation.y = tmpR.yaw
    }

    // --- Reach: the chain hangs from the pulley at (towerU, pivot.v + 0.18) ---
    const rig = rigs[cur.id]
    stations.toRender(cur, stations.towerU, T.pivot.v + 0.18, 0, chainW)
    const handleY = chainW.y + 1.95 - rig.pull * 0.45
    const topY = chainW.y + T.pivot.y - 0.5
    const p = player.position
    const dx = p.x - chainW.x
    const dz = p.z - chainW.z
    const reachLo = p.y + 0.5
    const reachHi = p.y + 2.35
    near = !riding.inCab && dx * dx + dz * dz < WATER.reach * WATER.reach && reachHi > handleY && reachLo < topY
    const holding = (isHeld('KeyE') || buttonHeld) && !riding.inCab

    // --- Aim: along the line toward the hatch, within reach ---
    const tender = train.cars[1]
    hatchW.set(H.x, H.y, H.z).applyMatrix4(tender.body.matrixWorld)
    stations.toLocal(cur, hatchW.x, hatchW.z, loc)
    const du = loc.u - stations.towerU
    const onLine = Math.abs(loc.v + H.x) < 1.5
    const reachable = onLine && Math.abs(du) <= WATER.hitWindow
    // With the hatch under the spout the chain does the job; otherwise E at the chain fills a bucket to carry by hand.
    const handMode = near && !reachable && !forced
    const pulling = (near && holding && !handMode) || forced
    if (pulling !== wasPulling) {
      wasPulling = pulling
      sfx.play('chain', { x: chainW.x, y: handleY + 0.6, z: chainW.z }, { rate: pulling ? 1 : 0.85 })
      if (pulling) vibrate(15)
    }
    const sim0 = train.engineSim.sim
    const hdx = p.x - hatchW.x
    const hdz = p.z - hatchW.z
    const nearHatch = !riding.inCab && hdx * hdx + hdz * hdz < B.hatchReach * B.hatchReach && p.y < hatchW.y + 1.5 && p.y > hatchW.y - 4.5
    const fillingBucket = handMode && holding && bucket < 1
    const pouringNow = nearHatch && holding && bucket > 0 && sim0.tank < 1 && !pulling
    if (fillingBucket) {
      bucket = Math.min(1, bucket + dt / B.fillTime)
      if (bucket >= 1) {
        hud.banner('Bucket full', 'Carry it to the tender and pour it into the hatch', 'good', 2.2)
        sfx.play('chime', null)
      }
    }
    if (pouringNow) {
      const amount = Math.min(bucket, dt / B.pourTime)
      bucket -= amount
      if (train.engineSim.remote) {
        sendT -= dt
        if (sendT <= 0) {
          sendT = 0.2
          net?.cmd?.({ c: 'water' })
        }
      } else sim0.tank = Math.min(1, sim0.tank + amount * B.tank)
      if (bucket <= 0.0001) {
        bucket = 0
        hud.banner('Bucket empty', sim0.tank < 0.3 ? 'Go back to the chain for another bucket' : 'Water tank has water again', 'good', 2)
      }
    }
    if (fillingBucket || pouringNow) {
      handSplash -= dt
      if (handSplash <= 0) {
        handSplash = 0.28
        const sp = fillingBucket ? chainW : hatchW
        sfx.play('splash', { x: sp.x, y: sp.y + (fillingBucket ? 1 : 0), z: sp.z }, { gain: 0.6 })
        for (let i = 0; i < 4; i++) {
          const a = Math.random() * Math.PI * 2
          particles.emit('water', sp.x + Math.cos(a) * 0.15, sp.y + (fillingBucket ? 1 : 0.2), sp.z + Math.sin(a) * 0.15, Math.cos(a) * 0.8, 1.8 + Math.random() * 1.5, Math.sin(a) * 0.8, 0.6)
        }
      }
    }
    pouring = pouringNow
    if (near && !handMode) hud.setPull('Hold <kbd>E</kbd> to pull the spout chain', 'PULL CHAIN')
    else if (near && bucket < 1) {
      const m = Math.max(1, Math.round(Math.abs(du) - WATER.hitWindow + 1))
      const alt = onLine && Math.abs(du) < 40 ? ` (or ${du > 0 ? 'back the train up' : 'pull forward'} ${m} m so the hatch is under the spout)` : ''
      hud.setPull(`Hold <kbd>E</kbd> to fill your bucket by hand${alt}`, 'FILL BUCKET')
    } else if (nearHatch && bucket > 0 && sim0.tank < 1) hud.setPull('Hold <kbd>E</kbd> to pour the bucket into the tender tank', 'POUR')
    else hud.setPull(null, 'PULL CHAIN')
    guide.update(dt, {
      tank: sim0.tank,
      stopped: stations.stopped,
      near,
      handMode,
      bucket,
      nearHatch,
      pouring,
      filling: fillingBucket,
    })
    const aimU = reachable ? Math.max(-WATER.armReach, Math.min(WATER.armReach, du)) : 0
    const dv = -H.x - T.pivot.v
    const hd = Math.min(T.arm * 0.999, Math.hypot(dv, aimU))
    const lowPitch = -Math.acos(hd / T.arm)
    const lowYaw = Math.atan2(-aimU, dv)

    // --- Swing ---
    const before = rig.pull
    rig.pull = Math.max(0, Math.min(1, rig.pull + ((pulling ? 1 : -1) * dt) / WATER.pullTime))
    const k = smooth(rig.pull)
    rig.swing.rotation.y = lowYaw * k
    rig.swing.rotation.z = RAISED + (lowPitch - RAISED) * k
    rig.sleeve.rotation.z = -rig.swing.rotation.z
    if (before < 1 && rig.pull >= 1) sfx.play('spout', tip.set(rig.root.position.x, rig.root.position.y - 1.5, rig.root.position.z), { rate: 0.7 })
    if (before > 0 && rig.pull <= 0) sfx.play('spout', tip.set(rig.root.position.x, rig.root.position.y + 1, rig.root.position.z), { rate: 0.95, gain: 0.7 })
    for (let i = 0; i < rigs.length; i++) if (rigs[i] !== rig && rigs[i].pull > 0) rigs[i].pull = Math.max(0, rigs[i].pull - dt / WATER.pullTime)

    // Chain: from the pulley to the handle, swaying a little when nobody holds it.
    rig.sway += dt
    const swayA = pulling ? 0 : Math.sin(rig.sway * 1.3) * 0.035 + Math.sin(rig.sway * 2.9) * 0.015
    const len = -0.5 - (handleY - (chainW.y + T.pivot.y)) // pulley (0.5 under the pivot) to the handle
    for (const r of rigs) {
      const l = r === rig ? len : 3.65
      const a = r === rig ? swayA : 0
      r.chain.scale.set(1, l, 1)
      r.chain.rotation.x = a
      r.handle.position.set(CHAIN_X, CHAIN_TOP - l * Math.cos(a), -l * Math.sin(a))
    }

    // --- Water ---
    const run = rig.pull > 0.85 ? 1 : 0
    flowing += (run - flowing) * Math.min(1, dt * (run ? 6 : 10))
    rig.sleeve.updateMatrixWorld(true)
    tip.set(0, -0.84, 0).applyMatrix4(rig.sleeve.matrixWorld)
    const sim = train.engineSim.sim
    intoHatch = reachable // the arm swings as far as it can toward the hatch; no exact stop needed
    if (flowing > 0.02) {
      const yHit = intoHatch ? hatchW.y : landY(tip)
      hit.set(tip.x, yHit, tip.z)
      const L = Math.max(0.05, tip.y - yHit)
      stream.visible = true
      stream.position.copy(tip)
      stream.scale.set(flowing, L, flowing)
      streamTex.offset.y -= dt * WATER.stream.scroll
      streamTex.repeat.set(1, L / 1.2)
      sfx.gush(flowing, hit, intoHatch ? 0.85 : 1.05)

      if (intoHatch) {
        if (sim.tank < 1) {
          // A crew run: the room owns the tank (its snapshot would overwrite a local fill), so ask it to fill.
          if (train.engineSim.remote) {
            sendT -= dt
            if (sendT <= 0) {
              sendT = 0.2
              net?.cmd?.({ c: 'water' })
            }
          } else sim.tank = Math.min(1, sim.tank + WATER.fillRate * dt * flowing)
          full = false
          if (!told) {
            told = true
            hud.banner('Taking on water', 'Hold until the tank is full', 'good', 1.8)
          }
        } else if (!full) {
          full = true
          hud.banner('Tank full!', 'Let go of the chain', 'good', 2)
          sfx.play('chime', null)
        }
      }
      // Missed the tender: say how far to move the train (once per pull).
      if (!intoHatch && !told && Math.abs(du) < 40 && onLine) {
        told = true
        const m = Math.max(1, Math.round(Math.abs(du) - WATER.hitWindow + 1))
        hud.banner('Missed the hatch!', du > 0 ? `Back the train up about ${m} m` : `Pull the train forward about ${m} m`, 'bad', 2.4)
      }
      // Splashes: off the hatch rim (few) or the deck and ground (many); overflow when full.
      const miss = !intoHatch || full
      splashTimer -= dt
      if (miss && splashTimer <= 0) {
        splashTimer = 0.32 + Math.random() * 0.2
        sfx.play('splash', hit, { gain: flowing })
      }
      const q = quality()
      const rate = (WATER.spray.low + (WATER.spray.high - WATER.spray.low) * q) * (miss ? 1 : 0.35) * flowing
      sprayAcc += rate * dt
      while (sprayAcc >= 1) {
        sprayAcc -= 1
        const a = Math.random() * Math.PI * 2
        const s = 0.8 + Math.random() * 1.8
        particles.emit('water', hit.x + Math.cos(a) * 0.12, hit.y + 0.05, hit.z + Math.sin(a) * 0.12, Math.cos(a) * s, 2 + Math.random() * 2.5, Math.sin(a) * s, 0.7 + Math.random() * 0.6)
      }
      if (q > 0.5 && Math.random() < dt * 6 * flowing) particles.emit('steam', hit.x, hit.y + 0.2, hit.z, (Math.random() - 0.5) * 0.6, 0.6, (Math.random() - 0.5) * 0.6, 0.45)
      // Water on the tender top darkens it (not on Low).
      if (miss && Math.abs(hit.y - hatchW.y) < 0.4) wetness = Math.min(1, wetness + dt * 0.8)
      else if (intoHatch) wetness = Math.min(1, wetness + dt * 0.15)
    } else {
      stream.visible = false
      sfx.gush(0, null)
      told = false
    }
    wetness = Math.max(0, wetness - dt / WATER.wet.dry)
    const showWet = wetness > 0.01 && quality() > 0.5
    wet.visible = showWet
    if (showWet) wet.material.opacity = wetness * 0.32
    stream.material.color.setScalar(1 - night * 0.6)
  }

  return {
    update,
    pullDown() {
      buttonHeld = true
    },
    pullUp() {
      buttonHeld = false
    },
    // Dev: hold the chain from anywhere (for looking at the water).
    force(on) {
      forced = on
    },
    get near() {
      return near
    },
    get bucket() {
      return bucket
    },
    get guide() {
      return guide
    },
    get flowing() {
      return flowing
    },
    get intoHatch() {
      return intoHatch
    },
    // Dev: rig of the current station.
    get rig() {
      return rigs[stations.current.id]
    },
  }
}
