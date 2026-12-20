import { kickShake } from '../camera.js'
import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, InstancedMesh, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, Object3D, Sprite, SpriteMaterial, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CANYON, HAZARDS } from '../config.js'
import { origin } from '../origin.js'
import { heightAt, sampleAt } from '../track.js'
import { mulberry32 } from '../textures.js'
import { createHazards } from '../shared/hazards.js'
import { zoneAt } from '../world/zones.js'
import { spanAhead } from './features.js'
import { vibrate } from '../audio/engineAudio.js'
import './events.css'

// Special bandits and random events, the client side (Phase 15). The RULES live in shared/hazards.js (the crew room runs them for
// a crew; this module runs the same code for a solo run, offline). This file draws and plays what they say, and turns what the
// player does into counters:
//   uncoupler  a scripted rider (riders.spawnScripted) rides in to the gap in front of the last car and works the pin for 10 s.
//              Shoot him, rope him off (any way a rider falls) and the car stays; otherwise the pin pops and the car coasts to a stop
//              behind (train.shedLast, passengers.closeCoach), then sinks into the dust. The chip counts the seconds.
//   dynamite   a rider crosses the line far ahead, plants a bundle (one merged mesh, a blinking marker that stays cheap on Low) and
//              rides off. The chip shows the metres and the fuse. Shoot the bundle, brake clear of the blast, or toot the whistle
//              while he is still riding in.
//   herd       cattle (one instanced draw) standing on the line far ahead: whistle early and brake, or ram them (a stop and a fine).
//   sand       a sandstorm: fog, tint, wind (and dust on Medium and High). Weather: night and rain for the whole run.
// Every number comes from HAZARDS / the events the rules emit: the same seed draws the same cattle and the same side on every screen.

const TAU = Math.PI * 2
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const KIND = { uncoupler: 'uncoupler', dynamite: 'dynamite', herd: 'herd', sand: 'sand' }
const KINDS = ['uncoupler', 'dynamite', 'herd', 'sand', 'rival']
const RAIN_MAX = 480
const COWS_MAX = 8

export function createEvents({ scene, camera, train, terrain, particles, sfx, bandit, hud, music, lighting, riders, combat, passengers, run, stations, director, riding, recover, lasso, player, quality, net = null, getRoute, getSeat = () => 0 }) {
  const H = HAZARDS
  const ctx = { running: false, tow: false, stopped: false, speed: 0, rolled: 0, toStation: 1e9, toBridge: 1e9, atkBusy: false, atkQuiet: 1e9, trainS: 0, aboard: 0 }
  let enabled = true
  let hz = null // solo: the shared rules, here
  let now = 0
  let serial = -1
  let weather = 0 // 0 clear 1 night 2 rain (this run)
  let lastWhistle = false
  let rolled = 0

  // --- The chip ---
  const chip = document.createElement('div')
  chip.className = 'hz-chip'
  document.body.appendChild(chip)
  let chipText = ''
  let chipBad = false
  function setChip(text, bad = false) {
    if (text === chipText && bad === chipBad) return
    chipText = text
    chipBad = bad
    chip.textContent = text
    chip.classList.toggle('on', !!text)
    chip.classList.toggle('bad', bad && !!text)
  }

  // --- The incident being drawn (one at a time, like the rules) ---
  const inc = { on: false, id: 0, kind: '', t0: 0, seed: 0, at: 0, side: 1, ride: 0, pull: 0, fuse: 0, plantT: 0, planted: false, rider: null, cows: 0, pinned: false, countered: false, shedT: -1, from: 0, len: 0 }
  const herd = { live: false, spooked: false, scatter: false, scatterT: 0, leaving: false, leaveT: 0 }
  const S = { x: 0, z: 0, heading: 0 }
  const v3 = new Vector3()
  const w3 = new Vector3()
  const obj = new Object3D()

  // ==== The bundle: three sticks and a band (one merged mesh), a fuse spark and a blinking marker ====
  const bundleGeo = (() => {
    const parts = []
    for (let i = -1; i <= 1; i++) {
      const g = new CylinderGeometry(0.07, 0.07, 0.6, 6)
      g.rotateZ(Math.PI / 2)
      g.translate(0, 0.08 + (i === 0 ? 0.09 : 0), i * 0.15)
      parts.push(g)
    }
    const band = new BoxGeometry(0.1, 0.4, 0.5)
    band.translate(0, 0.14, 0)
    parts.push(band)
    return mergeGeometries(parts.map((g) => g.toNonIndexed()))
  })()
  const bundle = new Mesh(bundleGeo, new MeshStandardMaterial({ color: '#b3261e', roughness: 0.6, emissive: '#3a0804', emissiveIntensity: 0.6 }))
  bundle.visible = false
  bundle.castShadow = false
  scene.add(bundle)
  const glowTex = (() => {
    const c = document.createElement('canvas')
    c.width = c.height = 32
    const g = c.getContext('2d')
    const grad = g.createRadialGradient(16, 16, 1, 16, 16, 15)
    grad.addColorStop(0, 'rgba(255,245,200,1)')
    grad.addColorStop(0.3, 'rgba(255,120,40,0.85)')
    grad.addColorStop(1, 'rgba(255,40,0,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 32, 32)
    return new CanvasTexture(c)
  })()
  // The marker keeps one size on screen whatever the distance: the warning that must read on a phone at 300 m, on every preset.
  const marker = new Sprite(new SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, depthTest: false, sizeAttenuation: false, fog: false, opacity: 0 }))
  marker.scale.setScalar(0.05)
  marker.renderOrder = 10
  marker.visible = false
  scene.add(marker)
  let bundleAbs = { x: 0, y: 0, z: 0 }
  function placeBundle(s) {
    sampleAt(s, S)
    bundleAbs = { x: S.x, y: heightAt(s), z: S.z }
  }

  // ==== The herd: one instanced draw ====
  // Phase 16d: cattle that look like cattle: a barrel body with a hump, a head with a snout, ears and horns, an udder, a tail and
  // legs with dark hooves. One merged geometry with vertex colours (patches, pink snout, pale horns) times the herd's coat colour.
  const cowGeo = (() => {
    const p = []
    const add = (g, x, y, z, col, rx = 0, rz = 0) => {
      if (rx) g.rotateX(rx)
      if (rz) g.rotateZ(rz)
      g.translate(x, y, z)
      const n = g.attributes.position.count
      const c = new Float32Array(n * 3)
      const k = new Color(col)
      for (let i = 0; i < n; i++) c.set([k.r, k.g, k.b], i * 3)
      g.setAttribute('color', new BufferAttribute(c, 3))
      p.push(g.index ? g.toNonIndexed() : g)
    }
    const box = (w, h, d, x, y, z, col = '#ffffff', rx = 0, rz = 0) => add(new BoxGeometry(w, h, d), x, y, z, col, rx, rz)
    box(0.85, 0.8, 1.7, 0, 1.0, 0) // body
    box(0.7, 0.35, 0.7, 0, 1.55, 0.35, '#e8e8e8') // the shoulder hump
    box(0.62, 0.46, 0.7, 0, 1.28, 1.2) // head
    box(0.4, 0.28, 0.3, 0, 1.12, 1.62, '#e9a8a0') // snout
    box(0.3, 0.1, 0.18, -0.38, 1.46, 1.12, '#cfcfcf', 0, 0.4) // ears
    box(0.3, 0.1, 0.18, 0.38, 1.46, 1.12, '#cfcfcf', 0, -0.4)
    add(new CylinderGeometry(0.03, 0.07, 0.34, 5), -0.26, 1.62, 1.18, '#f3ecd8', 0, 0.7) // horns
    add(new CylinderGeometry(0.03, 0.07, 0.34, 5), 0.26, 1.62, 1.18, '#f3ecd8', 0, -0.7)
    box(0.3, 0.2, 0.3, 0, 0.62, -0.5, '#e9b4ac') // udder
    box(0.08, 0.7, 0.08, 0, 1.1, -0.95, '#d0d0d0', 0.25, 0) // tail
    box(0.2, 0.2, 0.12, 0, 0.72, -1.02, '#3a3a3a') // tail tuft
    box(0.45, 0.4, 0.5, 0.28, 1.15, -0.3, '#7a7a7a') // a patch on the flank
    for (const [x, z] of [[-0.28, 0.65], [0.28, 0.65], [-0.28, -0.65], [0.28, -0.65]]) {
      box(0.17, 0.6, 0.17, x, 0.4, z)
      box(0.19, 0.12, 0.19, x, 0.06, z, '#2a2a2a') // hooves
    }
    return mergeGeometries(p)
  })()
  const cows = new InstancedMesh(cowGeo, new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, vertexColors: true }), COWS_MAX)
  cows.frustumCulled = false
  cows.count = 0
  cows.visible = false
  scene.add(cows)
  const cow = Array.from({ length: COWS_MAX }, () => ({ s: 0, d: 0, yaw: 0, vd: 0, vs: 0, phase: 0, x: 0, z: 0, y: 0 }))
  const coat = ['#f2eee6', '#5a3a26', '#2a2523', '#b4764a', '#d9d2c4']
  const cc = new Color()
  let lowT = 0

  // ==== Rain streaks (one LineSegments, drawn in the camera's box) and sandstorm dust ====
  const rainGeo = new BufferGeometry()
  const rainPos = new Float32Array(RAIN_MAX * 6)
  const rainSpd = new Float32Array(RAIN_MAX)
  rainGeo.setAttribute('position', new BufferAttribute(rainPos, 3))
  const rainMat = new LineBasicMaterial({ color: '#b9c8d8', transparent: true, opacity: 0.42, depthWrite: false, fog: false })
  const rain = new LineSegments(rainGeo, rainMat)
  rain.frustumCulled = false
  rain.visible = false
  rain.renderOrder = 8
  scene.add(rain)
  {
    const r = mulberry32(1515)
    for (let i = 0; i < RAIN_MAX; i++) {
      const x = (r() - 0.5) * 36
      const y = r() * 20 - 6
      const z = (r() - 0.5) * 36
      rainPos.set([x, y, z, x - 0.1, y - 0.9, z - 0.2], i * 6)
      rainSpd[i] = 18 + r() * 8
    }
  }
  let rainN = 0
  let rainK = 0 // 0..1, eased
  let sandK = 0
  let thunderT = 20
  let dustAcc = 0

  // ==== Scripted riders ====
  function ridePos(h, s, d) {
    h.s = s
    h.d = d
  }
  const gait = (h, ps, pd, dt) => {
    h.vs = dt > 1e-4 ? (ps - h.s) / dt : h.vs
    h.vd = dt > 1e-4 ? (pd - h.d) / dt : h.vd
  }
  function trainTail() {
    return train.cars[train.tailIndex]
  }
  // The gap in front of the last car (arc length).
  function gapS() {
    const c = train.cars[3]
    return c.s + c.def.length / 2 + train.coupling / 2
  }

  // --- the uncoupler ---
  function uncouplerScript(r, h, dt) {
    const T = now - inc.t0
    const side = inc.side
    if (inc.shedT < 0) {
      const slot = gapS()
      const e = smooth(T / inc.ride)
      const ps = inc.from + (slot - inc.from) * e
      const pd = side * (14 + (3.5 - 14) * e)
      gait(h, ps, pd, dt)
      h.s = ps
      h.d = pd
      if (T >= inc.ride) {
        // working the pin: a jerk of the arm every beat
        r.pose.flail = 0.18 + 0.12 * Math.abs(Math.sin(T * 7))
        if (!inc.pinned && T >= inc.ride + inc.pull - 1.5) {
          inc.pinned = true
          sfx.play('pin', v3.set(h.x, h.y + 1, h.z))
        }
      }
    } else {
      // The pin has gone: he peels off into the desert.
      const e = clamp((now - inc.shedT) / 6, 0, 1)
      const ps = h.s + (train.speed * 0.7 + 4 * e) * dt
      const pd = side * (3.5 + 120 * e * e)
      gait(h, ps, pd, dt)
      h.s = ps
      h.d = pd
      if (e >= 1) release()
    }
  }

  // --- the dynamiter ---
  function dynamiterScript(r, h, dt) {
    const T = now - inc.t0
    const side = inc.side
    if (!inc.planted) {
      const e = smooth(T / inc.ride)
      h.s = inc.at + 70 - 70 * Math.min(1, e)
      h.d = side * (55 - 55 * Math.min(1, e))
      h.vs = 12
      h.vd = -side * 8
    } else {
      // He plants (or bolts) and rides off across the line into the desert.
      const e = clamp((now - inc.plantT) / 8, 0, 1)
      h.s = inc.at - 6 * e - 14 * e * e
      h.d = -side * (1 + 90 * e * e)
      h.vs = 8
      h.vd = -side * 12 * e
      if (e >= 1) release()
    }
  }

  function release() {
    const r = inc.rider
    inc.rider = null
    if (r && r.alive) riders.releaseScripted(r)
  }

  // Someone brought him down (shot, roped, felled): the rules count it once.
  riders.onDown((r) => {
    if (!r.special || !inc.on || r !== inc.rider) return
    inc.rider = null
    counter(r.special === 'uncoupler' ? 'shot' : 'down')
  })

  // ---- counters: a human's hit goes to whoever decides (the room, or the shared rules here) ----
  // Phase 16d: a shove at the uncoupler on his horse beside the gap (he sits ~3.5 m from the rail, so the reach is a little longer).
  function shoveAt(eye, fwd, reach) {
    const r = inc.rider
    if (!inc.on || inc.kind !== 'uncoupler' || inc.countered || inc.shedT >= 0 || !r?.alive || !r.mount) return false
    const dx = r.x - eye.x
    const dz = r.z - eye.z
    const d = Math.hypot(dx, dz)
    if (d > reach + 1.6 || Math.abs(r.y - (eye.y - 1.4)) > 3) return false
    if ((dx * fwd.x + dz * fwd.z) / (d * Math.hypot(fwd.x, fwd.z) || 1) < 0.45) return false
    counter('shoved')
    return true
  }
  function counter(how) {
    if (!inc.on || inc.countered) return
    if (net) net.cmd({ c: 'counter', id: inc.id, how })
    else if (hz) hz.counter(getSeat(), { id: inc.id, how }, ctx)
  }

  // ==== Events from the rules (solo: host.emit; crew: the room's `ev`). A hazAct event carries its own kind in `k`. ====
  let extra = null
  let rivalText = null
  function handle(ev) {
    switch (ev.k) {
      case 'haz':
        begin(ev)
        break
      case 'plant':
        if (ev.id === inc.id) plant(ev)
        break
      case 'spook':
        if (ev.id === inc.id) herd.spooked = true
        break
      case 'shed':
        if (ev.id === inc.id) shedNow(ev)
        break
      case 'blast':
        if (ev.id === inc.id) blastNow(ev)
        break
      case 'hazEnd':
        if (ev.id === inc.id) end(ev)
        break
      case 'raceEnd':
      case 'rivalEnd':
      case 'limitEnter':
      case 'limit':
      case 'boss':
      case 'bossHp':
      case 'bossPhase':
      case 'bossEnd':
        extra?.(ev) // Phase 16b: the bridge speed limit (events/features.js)
        break
      default:
        break
    }
  }

  function begin(ev) {
    clearIncident()
    inc.on = true
    inc.id = ev.id
    inc.kind = ev.kind
    inc.seed = ev.seed
    inc.t0 = now
    inc.countered = false
    inc.planted = false
    inc.pinned = false
    inc.shedT = -1
    inc.fuse = 0
    const rnd = mulberry32(ev.seed)
    inc.side = rnd() < 0.5 ? -1 : 1
    if (ev.kind === KIND.uncoupler) {
      inc.ride = ev.ride
      inc.pull = ev.pull
      inc.from = train.cars[3].s - 70
      inc.rider = riders.spawnScripted(inc.from, inc.side * 14, 'uncoupler', uncouplerScript)
      hud.banner('Uncoupler!', 'A bandit is after the last car: stop him', 'bad', 2.6)
      bandit.play('shout', null, { rate: 0.9 })
      music.request('tension', 'hz', true)
    } else if (ev.kind === KIND.dynamite) {
      inc.ride = ev.ride
      inc.at = ev.at
      placeBundle(inc.at)
      inc.rider = riders.spawnScripted(inc.at + 70, inc.side * 55, 'dynamite', dynamiterScript)
      sfx.play('signal', null)
      hud.banner('Dynamiter!', 'He is planting dynamite on the track ahead', 'bad', 2.6)
      music.request('tension', 'hz', true)
    } else if (ev.kind === KIND.herd) {
      inc.at = ev.at
      inc.cows = Math.min(ev.cows, COWS_MAX)
      layHerd(rnd)
      sfx.play('lowing', herdPoint(), { rate: 0.95 })
      hud.banner('Cattle on the line!', 'Whistle early and brake', 'bad', 2.4)
    } else if (ev.kind === 'rival') {
      extra?.(ev) // events/rival.js draws the other train; the rules (shared/hazards.js) run the race
      music.request('tension', 'hz', true)
    } else {
      inc.len = ev.len
      sandOn = true
      applyWeather()
      hud.banner('Sandstorm!', 'You can barely see: trust the dials', 'bad', 2.6)
    }
  }

  function clearIncident() {
    if (inc.kind === 'rival') extra?.({ k: 'rivalEnd' })
    release()
    inc.on = false
    inc.kind = ''
    bundle.visible = false
    marker.visible = false
    sfx.fuse(0, 0, 0, 0)
    herd.live = false
    cows.visible = false
    cows.count = 0
    setChip('')
    music.request('tension', 'hz', false)
  }

  // ---- dynamite ----
  function plant(ev) {
    inc.planted = true
    inc.plantT = now
    inc.fuse = ev.fuse
    bundle.visible = true
    marker.visible = true
    sfx.play('pin', null, { gain: 0.5, rate: 1.4 })
    hud.banner('Dynamite planted!', 'Shoot the bundle, or brake before the blast', 'bad', 2.2)
  }

  function blastNow(ev) {
    bundle.visible = false
    marker.visible = false
    const x = bundleAbs.x - origin.x
    const z = bundleAbs.z - origin.z
    const y = terrain.heightAt(x, z)
    const q = quality()
    const n = q < 0.2 ? 14 : q < 0.75 ? 28 : 48
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU
      const sp = 4 + Math.random() * 14
      const kind = i % 3 === 0 ? 'spark' : i % 3 === 1 ? 'chip' : 'dust'
      particles.emit(kind, x, y + 0.4, z, Math.cos(a) * sp, 4 + Math.random() * 12, Math.sin(a) * sp, 1 + Math.random() * 1.5)
    }
    sfx.play('blast', v3.set(x, y + 1, z))
    sfx.fuse(0, 0, 0, 0)
    camera.getWorldPosition(w3)
    const bd = Math.hypot(w3.x - x, w3.z - z)
    if (bd < 140) vibrate(ev.hit ? [60, 40, 90] : 40)
    if (bd < 90) kickShake(ev.hit ? 0.9 : 0.5 * (1 - bd / 90) + 0.2) // Phase 17c
    if (ev.hit) hud.banner(`Blast! -$${ev.amount}`, 'The line is torn up ahead and the boiler is rattled', 'bad', 3)
    else hud.banner('Clear of the blast', 'The bundle went off harmlessly', 'good', 2)
  }

  // ---- the car ----
  function shedNow(ev) {
    if (inc.shedT >= 0) return
    const car = train.shedLast()
    if (!car) return
    inc.shedT = now
    // Everyone in that coach goes with it (the books: ev.lost, decided by the rules); the platform crowd will not use it again.
    const lost = passengers.closeCoach(3)
    lasso?.buildGrabs?.()
    sfx.play('shed', v3.set(car.x, car.y + 2, car.z))
    const n = quality() < 0.2 ? 6 : quality() < 0.75 ? 12 : 22
    for (let i = 0; i < n; i++) particles.emit(i % 2 ? 'dust' : 'spark', car.x + (Math.random() - 0.5) * 2, car.y + 0.5, car.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 6, 1 + Math.random() * 3, (Math.random() - 0.5) * 6, 1.4)
    vibrate([40, 30, 40])
    hud.banner(`Last car lost! -$${ev.amount}`, `${ev.lost || lost} passenger${(ev.lost || lost) === 1 ? '' : 's'} gone with it`, 'bad', 3.2)
    slowSinceShed = 0
  }
  let slowSinceShed = 0

  function end(ev) {
    inc.countered = true
    inc.on = false
    setChip('')
    music.request('tension', 'hz', false)
    const how = ev.how
    const mine = ev.by === getSeat()
    if (inc.kind === 'rival') extra?.({ k: 'rivalEnd' })
    switch (inc.kind) {
      case 'uncoupler':
        if (how === 'saved') {
          if (inc.rider?.alive && inc.rider.mount) riders.down(inc.rider.id) // a crew mate (or the AI crew) got him
          hud.banner('Car saved!', ev.amount ? `+$${ev.amount}${mine ? '' : ' (a crew mate)'}` : '', 'good', 2.4)
        }
        break
      case 'dynamite':
        if (how === 'saved' || how === 'spooked') {
          if (how === 'spooked') {
            inc.planted = true // he bolts across the line without planting
            inc.plantT = now
          } else if (bundle.visible) {
            fizzle()
            if (inc.rider?.alive && inc.rider.mount && ev.amount > 5 + 0) riders.down(inc.rider.id)
          }
          bundle.visible = false
          marker.visible = false
          sfx.fuse(0, 0, 0, 0)
          hud.banner(how === 'spooked' ? 'He bolted!' : 'Bundle defused!', ev.amount ? `+$${ev.amount}${mine ? '' : ' (a crew mate)'}` : '', 'good', 2.4)
        }
        break
      case 'herd':
        herd.leaving = true
        herd.leaveT = now
        if (how === 'scattered') hud.banner('The herd scattered', 'The whistle did it', 'good', 1.8)
        else if (how === 'hit') {
          hud.banner(`Cattle hit! -$${ev.amount ?? 0}`, 'A hard stop and a rattled boiler', 'bad', 2.8)
          scatterNow()
        } else if (how === 'waited') hud.banner('The cattle wandered off', 'Lost time', '', 1.6)
        break
      case 'sand':
        sandOn = false
        applyWeather()
        break
      default:
        break
    }
  }
  // A shot bundle: sparks and a puff, no blast.
  function fizzle() {
    const x = bundleAbs.x - origin.x
    const z = bundleAbs.z - origin.z
    const y = terrain.heightAt(x, z)
    const n = quality() < 0.2 ? 6 : 14
    for (let i = 0; i < n; i++) particles.emit(i % 2 ? 'spark' : 'dust', x, y + 0.5, z, (Math.random() - 0.5) * 6, 2 + Math.random() * 5, (Math.random() - 0.5) * 6, 1)
  }
  let sandOn = false

  // ---- the herd ----
  function layHerd(rnd) {
    for (let i = 0; i < inc.cows; i++) {
      const c = cow[i]
      c.s = inc.at + (rnd() - 0.5) * 22
      c.d = (rnd() - 0.5) * 9
      c.yaw = rnd() * TAU
      c.vd = c.vs = 0
      c.phase = rnd() * TAU
      cc.set(coat[Math.floor(rnd() * coat.length)])
      cows.setColorAt(i, cc)
    }
    cows.instanceColor.needsUpdate = true
    const q = quality()
    cows.count = q < 0.2 ? Math.min(inc.cows, 4) : q < 0.75 ? Math.min(inc.cows, 6) : inc.cows
    cows.visible = true
    herd.live = true
    herd.spooked = false
    herd.scatter = false
    herd.leaving = false
  }
  const hp = new Vector3()
  function herdPoint() {
    sampleAt(inc.at, S)
    return hp.set(S.x - origin.x, heightAt(inc.at), S.z - origin.z)
  }
  function scatterNow() {
    herd.scatter = true
    herd.scatterT = now
    for (let i = 0; i < inc.cows; i++) cow[i].vd = (cow[i].d >= 0 ? 1 : -1) * (5 + (i % 3))
  }
  function updateHerd(dt) {
    if (!herd.live) return
    const sp = herd.spooked || herd.scatter
    for (let i = 0; i < cows.count; i++) {
      const c = cow[i]
      c.phase += dt * (sp ? 11 : 1.2)
      const dir = c.d >= 0 ? 1 : -1
      if (herd.scatter) c.vd = dir * (5 + (i % 3))
      else if (herd.spooked) c.vd = dir * (3 + (i % 3))
      else if (herd.leaving) c.vd = dir * 1.4
      c.d += c.vd * dt
      sampleAt(c.s, S)
      const hd = S.heading
      c.x = S.x - origin.x + Math.cos(hd) * c.d
      c.z = S.z - origin.z + Math.sin(hd) * c.d
      c.y = terrain.heightAt(c.x, c.z)
      const bob = sp ? Math.abs(Math.sin(c.phase)) * 0.25 : 0
      obj.position.set(c.x, c.y + bob, c.z)
      obj.rotation.set(0, Math.PI - hd + (sp || herd.leaving ? (c.vd > 0 ? 1.45 : -1.45) : c.yaw * 0.3), 0)
      obj.updateMatrix()
      cows.setMatrixAt(i, obj.matrix)
    }
    cows.instanceMatrix.needsUpdate = true
    lowT -= dt
    if (lowT <= 0 && !sp && !herd.leaving) {
      lowT = 3.2 + Math.random() * 2
      const p = herdPoint()
      if (Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < 220) sfx.play('lowing', p, { rate: 0.9 + Math.random() * 0.2 })
    }
    if ((herd.scatter && now - herd.scatterT > 4) || (herd.leaving && now - herd.leaveT > 6)) {
      herd.live = false
      cows.visible = false
      cows.count = 0
    }
  }

  // ==== Weather: the run's night / rain and a sandstorm ====
  function applyWeather() {
    const r = weather === 2 ? 1 : weather === 3 ? 0.55 : 0 // snow: the same grey-white thickening as rain, lighter
    const s = sandOn ? 1 : 0
    lighting.setWeather(r, s)
    riding.setIce(weather === 3 ? 1 : 0)
    train.sim.brakeScale = weather === 2 ? H.rain.brake : weather === 3 ? H.snow.brake : 1 // also in a crew run (the room's weather byte)
    sfx.weather(r, s)
    rain.visible = weather === 2 || weather === 3 || rainK > 0.01
  }
  function setWeather(w) {
    if (!enabled) w = 0
    if (w === weather && w !== 0) return
    if (w === weather) {
      applyWeather()
      return
    }
    const was = weather
    weather = w
    music.setWeather?.(w)
    if (was === 1) lighting.setNight(false)
    if (w === 1) {
      lighting.setNight(true)
      hud.banner('Night run', 'Lantern light only', '', 2.4)
    } else if (w === 2) hud.banner('Rain', 'The brake bites less: start braking early', '', 2.6)
    else if (w === 3) hud.banner('Snow', 'Icy roofs and a weaker brake: take care up top', '', 2.8)
    applyWeather()
  }

  function updateRain(dt) {
    const want = (weather === 2 || weather === 3) && enabled ? 1 : 0
    rainK += (want - rainK) * Math.min(1, dt / 2.5)
    if (rainK < 0.01 && !want) {
      rain.visible = false
      return
    }
    rain.visible = true
    const q = quality()
    rainN = q < 0.2 ? 140 : q < 0.75 ? 260 : RAIN_MAX
    rainGeo.setDrawRange(0, rainN * 2)
    const snowy = weather === 3
    rainMat.opacity = (snowy ? 0.8 : 0.42) * rainK
    rainMat.color.set(snowy ? '#f4f8ff' : '#b9c8d8')
    rain.position.copy(camera.position)
    const fall = dt * (1 + Math.min(1, Math.abs(train.speed) / 30) * 0.2) * (snowy ? 0.2 : 1)
    for (let i = 0; i < rainN; i++) {
      const o = i * 6
      const dy = rainSpd[i] * fall
      rainPos[o + 1] -= dy
      rainPos[o + 4] -= dy
      rainPos[o] -= train.speed * 0.02 * dt
      rainPos[o + 3] -= train.speed * 0.02 * dt
      if (rainPos[o + 1] < -6) {
        const ny = 14 + (i % 7)
        rainPos[o + 1] = ny
        rainPos[o + 4] = ny - 0.9
      }
    }
    rainGeo.attributes.position.needsUpdate = true
    // Thunder now and then (an ambience sound: a rare rumble, never ducking).
    thunderT -= snowy ? 0 : dt
    if (thunderT <= 0) {
      thunderT = 22 + Math.random() * 25
      sfx.play('thunder', null, { rate: 0.9 + Math.random() * 0.2 })
    }
  }

  function updateSand(dt) {
    // Dust drifting across the view on Medium and High; Low is the fog and the tint alone.
    if (!sandOn) return
    const q = quality()
    if (q < 0.2) return
    dustAcc += dt * (q < 0.75 ? 26 : 55)
    while (dustAcc >= 1) {
      dustAcc -= 1
      const a = Math.random() * TAU
      const rr = 6 + Math.random() * 24
      particles.emit('dust', camera.position.x + Math.cos(a) * rr, camera.position.y + (Math.random() - 0.3) * 6, camera.position.z + Math.sin(a) * rr, -9 - Math.random() * 6, 0.2, 2 + Math.random() * 3, 1.2)
    }
  }

  // ==== The chip and the frame ====
  function updateChip() {
    if (!inc.on) return setChip('')
    const T = now - inc.t0
    if (inc.kind === 'uncoupler' && inc.shedT < 0 && !inc.countered) {
      if (T < inc.ride) return setChip(`UNCOUPLER coming ${Math.ceil(inc.ride - T)}`, false)
      const left = Math.max(0, Math.ceil(inc.ride + inc.pull - T))
      return setChip(`COUPLER! ${left} s: stop him`, true)
    }
    if (inc.kind === 'dynamite') {
      if (!inc.planted) return setChip(`DYNAMITER ahead · ${Math.max(0, Math.ceil(inc.ride - T))}`, false)
      const dist = Math.max(0, Math.round(inc.at - train.s))
      const fuse = Math.max(0, Math.ceil(inc.fuse - (now - inc.plantT)))
      return setChip(`DYNAMITE ${dist} m · fuse ${fuse} s`, dist < 160)
    }
    if (inc.kind === 'herd') {
      const dist = Math.max(0, Math.round(inc.at - train.s))
      return setChip(`CATTLE ${dist} m · whistle + brake`, dist < 120)
    }
    if (inc.kind === 'sand') return setChip('SANDSTORM · trust the dials', false)
    if (inc.kind === 'rival') return setChip(rivalText ? rivalText() : '', false)
    setChip('')
  }

  // Dynamite: the marker and the fuse spark follow the bundle.
  let sparkT = 0
  function updateBundle(dt) {
    if (!bundle.visible) return
    const x = bundleAbs.x - origin.x
    const z = bundleAbs.z - origin.z
    const y = terrain.heightAt(x, z)
    bundle.position.set(x, bundleAbs.y + 0.3 > y ? bundleAbs.y + 0.3 : y + 0.3, z)
    marker.position.set(x, bundle.position.y + 0.9, z)
    const blink = 0.55 + 0.45 * Math.abs(Math.sin(now * 9))
    marker.material.opacity = blink
    marker.scale.setScalar(0.04 + 0.025 * blink)
    sparkT -= dt
    if (sparkT <= 0) {
      sparkT = quality() < 0.2 ? 0.25 : 0.1
      particles.emit('spark', x, bundle.position.y + 0.45, z, (Math.random() - 0.5) * 1.5, 2 + Math.random() * 2, (Math.random() - 0.5) * 1.5, 0.7)
    }
    // The fuse hisses at the bundle (a positional loop: level by distance)
    camera.getWorldPosition(w3)
    const d = Math.hypot(w3.x - x, w3.z - z)
    sfx.fuse(clamp(1 - d / AUDIO_FUSE_RANGE, 0, 1), x, bundle.position.y, z)
  }
  const AUDIO_FUSE_RANGE = 140

  // The ray against the bundle for the revolver and the rifle (combat.setExtra).
  combat.setExtra({
    raycast(o, d, max) {
      if (!bundle.visible || !inc.planted) return -1
      oc.set(o.x - bundle.position.x, o.y - (bundle.position.y + 0.2), o.z - bundle.position.z)
      const b = oc.dot(d)
      const c = oc.lengthSq() - 0.9 * 0.9 // a generous 0.9 m ball: it is a small thing far away
      const disc = b * b - c
      if (disc < 0) return -1
      const t = -b - Math.sqrt(disc)
      return t > 0 && t < max ? t : -1
    },
    hit() {
      counter('bundle')
    },
  })
  const oc = new Vector3()

  // ---- a new run ----
  function newRun() {
    serial = run.serial
    clearIncident()
    sandOn = false
    train.restoreShed()
    passengers.openCoach(3)
    lasso?.buildGrabs?.()
    rolled = 0
    if (!net) {
      hz = createHazards({ route: getRoute(), rand: Math.random, enabled: true, host })
      train.sim.brakeScale = hz.rainBrake
      // The weather comes on as the train leaves the depot (by then the lesson, if there is one, has said so: no flash of night in it).
      pendingWeather = hz.weather
      if (!run.atDepot && enabled) applyPending()
      else if (weather !== 0) setWeather(0)
    }
  }

  let pendingWeather = -1
  function applyPending() {
    if (pendingWeather < 0 || !enabled) return
    const w = pendingWeather
    pendingWeather = -1
    setWeather(w)
  }

  // The host the shared rules run against in a solo game.
  const host = {
    emit: (k, d) => handle(d ? { k, ...d } : { k }),
    get economy() {
      return run.economy
    },
    setAboard: () => {},
    hitEngine: (f) => {
      train.sim.pressure = Math.max(0.05, train.sim.pressure * (1 - f))
    },
    forceStop: (sec) => train.forceStop(sec),
    seatOk: () => true,
    payee: (seat) => seat,
  }

  return {
    handle,
    setEnabled(on) {
      if (on === enabled) return
      enabled = on
      if (!on) {
        clearIncident()
        sandOn = false
        setWeather(0)
        hz?.setEnabled(false)
      } else {
        hz?.setEnabled(true)
        if (hz) pendingWeather = hz.weather
      }
    },
    // A crew run: the weather comes with each snapshot.
    setWeather,
    // Solo: the shared rules run here. Crew: the room.
    get blocksAttack() {
      return inc.on || (hz ? hz.quiet > 0 : false)
    },
    setExtra(fn) {
      extra = fn
    },
    shoveAt,
    setRivalText(fn) {
      rivalText = fn
    },
    update(dt) {
      now += dt
      if (serial !== run.serial) newRun()
      if (pendingWeather >= 0 && enabled && !run.atDepot) applyPending()
      // A solo run ticks the rules with what the local game knows.
      if (hz && enabled) {
        ctx.running = run.active
        ctx.tow = run.towing
        ctx.stopped = stations.stopped
        ctx.speed = Math.abs(train.speed)
        if (stations.stopped) rolled = 0
        else rolled += ctx.speed * dt
        ctx.rolled = rolled
        ctx.toStation = -stations.offset
        const z = zoneAt(train.s)
        const bs = z?.theme === 'canyon' ? z.bridgeS - train.s : 1e9
        ctx.toBridge = bs < -(CANYON.bridge.half + H.bridgeClear) ? 1e9 : bs
        ctx.toFeature = spanAhead(getRoute(), train.s)
        ctx.atkBusy = director.busy
        ctx.atkQuiet = director.sinceEnd
        ctx.trainS = train.s
        ctx.aboard = passengers.aboard
        hz.update(dt, ctx)
        const w = !!train.sim.whistle
        if (w && !lastWhistle) hz.whistle(ctx, getSeat())
        lastWhistle = w
      }
      updateChip()
      updateBundle(dt)
      updateHerd(dt)
      updateRain(dt)
      updateSand(dt)
      // The shed car: once it has stopped it stays a while, then sinks into the dust (never while someone stands in it).
      const car = train.shed
      if (car) {
        slowSinceShed += dt
        const inside = player.riding && riding.carIndex === 3
        if (car.v < 0.05) {
          if (inside) {
            if (slowSinceShed > 14) recover.dev.lose() // the car stays where it stopped: left behind, back at the next station
          } else if (slowSinceShed > 9) train.sinkShed(dt)
        }
      }
    },
    // The AI crew's way in (solo): the same counter rules as the room, and what a human can see of the incident.
    counterFor(seat, m) {
      return hz ? hz.counter(seat, { id: m.id, how: m.how }, ctx) : false
    },
    fillView(v) {
      const k = hz?.kind
      v.hzKind = k ? KINDS.indexOf(k) + 1 : 0
      v.hzId = hz ? hz.id : 0
      v.hzT = k ? hz.inc.t : 0
      v.hzPlanted = k === 'dynamite' && hz.inc.phase === 1
      v.hzDist = k === 'dynamite' ? hz.bundle - train.s : k === 'herd' ? hz.herdAt - train.s : -1
      v.wx = k === 'sand' ? 3 : weather
    },
    get state() {
      return { on: inc.on, kind: inc.kind, id: inc.id, weather, planted: inc.planted, shed: !!train.shed }
    },
    dev: {
      start(kind) {
        if (!hz) return false
        return hz.devStart(kind, ctx)
      },
      get hz() {
        return hz
      },
    },
  }
}
