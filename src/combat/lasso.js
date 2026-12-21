import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3 } from 'three'
import { LASSO } from '../config.js'
import { vibrate } from '../audio/engineAudio.js'
import { inputState } from '../input.js'
import { player } from '../player.js'
import { onRebase } from '../origin.js'
import { timescale } from '../timescale.js'

// The lasso (Phase 8): the signature move.
//
// Hold to swing (the loop grows overhead and whirls faster, a whum each lap), release to
// throw along an arc shown by dots while you swing. The rope is a verlet chain (a capped
// point count, one rope at a time) pinned at your hand: in flight the loop is carried to the
// target along an arc (it follows a moving rider), a miss falls slack in the dust and is
// reeled back, a catch pulls the chain bar-taut. What is caught decides what happens next:
//   rider - a tug yanks him out of the saddle (hit-stop, buzz, view kick): riders.js ragdoll
//   loose horse - held beside the train a while (aboard), or walked in to you (on the ground)
//   rail / handle - recover.js takes over: you are dragged, then climb aboard
// Everything draws as one instanced mesh of thin boxes (rope links, the loop's ring, aim dots,
// the fist): one draw call, nothing allocated per frame.

const UP = new Vector3(0, 1, 0)
const TAU = Math.PI * 2
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const MAXP = LASSO.rope.points
const MAXR = LASSO.ring.segments
const MAXD = LASSO.arcDots
const SLOT = { rope: 0, ring: MAXP - 1, dots: MAXP - 1 + MAXR, fist: MAXP - 1 + MAXR + MAXD }
const TOTAL = SLOT.fist + 1

export function createLasso({ scene, camera, combat, riding, train, terrain, riders, particles, sfx, quality, hud, ui, inspection }) {
  const R = LASSO.rope
  // --- Drawing ---
  const mat = new MeshBasicMaterial({ color: '#ffffff', fog: true })
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), mat, TOTAL)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.castShadow = false
  scene.add(mesh)
  const colA = new Color(R.colors[0])
  const colB = new Color(R.colors[1])
  const colDot = new Color(R.dot)
  const colFist = new Color('#6a4426')
  for (let i = 0; i < MAXP - 1; i++) mesh.setColorAt(SLOT.rope + i, i & 1 ? colB : colA)
  for (let i = 0; i < MAXR; i++) mesh.setColorAt(SLOT.ring + i, i & 1 ? colB : colA)
  for (let i = 0; i < MAXD; i++) mesh.setColorAt(SLOT.dots + i, colDot)
  mesh.setColorAt(SLOT.fist, colFist)
  mesh.instanceColor.needsUpdate = true
  const ZERO = new Float32Array(16)
  const arr = mesh.instanceMatrix.array
  for (let i = 0; i < TOTAL; i++) arr.set(ZERO, i * 16)
  const q = new Quaternion()
  const m = new Matrix4()
  const sc = new Vector3()
  const mid = new Vector3()
  const dir = new Vector3()
  const a3 = new Vector3()
  const b3 = new Vector3()
  const c3 = new Vector3()

  // A thin box from a to b (width w) into instance `slot`.
  function link(slot, ax, ay, az, bx, by, bz, w) {
    dir.set(bx - ax, by - ay, bz - az)
    const len = dir.length()
    if (len < 1e-4) {
      arr.set(ZERO, slot * 16)
      return
    }
    dir.multiplyScalar(1 / len)
    q.setFromUnitVectors(UP, dir)
    mid.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
    sc.set(w, len, w)
    m.compose(mid, q, sc)
    arr.set(m.elements, slot * 16)
  }
  function blob(slot, x, y, z, size) {
    mid.set(x, y, z)
    sc.set(size, size, size)
    q.identity()
    m.compose(mid, q, sc)
    arr.set(m.elements, slot * 16)
  }
  const hide = (from, n) => {
    for (let i = 0; i < n; i++) arr.set(ZERO, (from + i) * 16)
  }

  // --- Rope chain (verlet) ---
  const px = new Float32Array(MAXP)
  const py = new Float32Array(MAXP)
  const pz = new Float32Array(MAXP)
  const qx = new Float32Array(MAXP)
  const qy = new Float32Array(MAXP)
  const qz = new Float32Array(MAXP)
  let n = MAXP // points in use this rope (quality)
  let restLen = 0.5 // m per link (the rope's paid-out length / links)

  const st = {
    selected: false,
    state: 'idle', // idle | swing | throw | hold | slack | reel
    t: 0, // s in the state
    swingT: 0,
    rps: 0, // laps per second
    lap: 0, // rad
    radius: 0,
    // Flight
    from: new Vector3(),
    to: new Vector3(), // fixed aim point (a miss) or the target's point at release
    flight: 0,
    kind: '', // target kind: rider | horse | rail
    r: null,
    h: null,
    grab: null,
    arcH: 0,
    head: new Vector3(), // loop position
    headV: new Vector3(),
    hold: 0,
    holdMax: 0,
    taut: 0, // 0..1 how tight the rope is (for the creak)
    creakT: 0,
    reelL: 0,
    slapped: false,
    wobble: 0,
    slapAt: 0,
    keep: null, // () => point: anchor getter while held by recover.js
    lastDist: 0,
  }
  const hand = new Vector3()
  const handPrev = new Vector3()
  const eye = new Vector3()
  const fwd = new Vector3()
  const right = new Vector3()
  const hf = new Vector3() // horizontal forward
  const hr = new Vector3()
  let handInit = false
  const handlers = { rail: null, horseCaught: null, riderCaught: null, mate: null }
  // Crew run (Phase 13d): (eye, fwd, range, bestCos) -> a fallen crew mate in the aim cone, or null (net/remotes.js).
  let mateProvider = null

  // --- Targets: aim assist ---
  const aim = { kind: '', label: '', t: 0, x: 0, y: 0, z: 0, r: null, h: null, grab: null }
  const grabs = []
  function buildGrabs() {
    grabs.length = 0
    const cars = train.cars
    for (let ci = 0; ci < cars.length; ci++) {
      if (cars[ci].detached) continue // a shed car is not the train any more (Phase 15)
      const deck = cars[ci].def.deck
      let home = 0
      for (const s of deck.steps) {
        if (s.cab) continue
        grabs.push({ ci, x: s.x * 0.92, y: s.to.y + 0.78, z: s.z, label: 'Coach handle', rail: false })
        home = Math.max(home, s.to.y)
      }
      if (ci === train.tailIndex && home > 0) {
        const z = cars[ci].def.back - 0.2
        for (const sx of [-1, 1]) grabs.push({ ci, x: sx * 0.92, y: home + 1.0, z, label: 'Rear rail', rail: true })
      }
    }
  }
  const gw = new Vector3()
  function grabWorld(g, out) {
    return out.set(g.x, g.y, g.z).applyMatrix4(train.cars[g.ci].body.matrixWorld)
  }

  function scan() {
    camera.getWorldDirection(fwd)
    eye.setFromMatrixPosition(camera.matrixWorld)
    aim.kind = ''
    aim.label = ''
    const onTrain = player.riding
    let best = Math.cos((LASSO.assist.deg * Math.PI) / 180)
    const c = riders.ropeCandidate(eye, fwd, LASSO.range, best)
    if (c) {
      best = c.cos
      aim.kind = c.kind
      aim.label = c.kind === 'rider' ? 'Rider' : 'Loose horse'
      aim.t = c.t
      aim.x = c.x
      aim.y = c.y
      aim.z = c.z
      aim.r = c.r
      aim.h = c.h
      aim.grab = null
    }
    if (mateProvider) {
      const m = mateProvider(eye, fwd, LASSO.range, best)
      if (m) {
        best = m.cos
        aim.kind = 'mate'
        aim.label = m.label
        aim.t = m.t
        aim.x = m.x
        aim.y = m.y
        aim.z = m.z
        aim.seat = m.seat
        aim.r = aim.h = aim.grab = null
      }
    }
    if (!onTrain) {
      let bg = Math.cos((LASSO.assist.railDeg * Math.PI) / 180)
      for (const g of grabs) {
        grabWorld(g, gw)
        const dx = gw.x - eye.x
        const dy = gw.y - eye.y
        const dz = gw.z - eye.z
        const dist = Math.hypot(dx, dy, dz)
        if (dist > LASSO.railRange || dist < 2) continue
        const cs = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / dist
        // Prefer the rear rail; any grab in the wider cone counts when nothing nearer the line is there.
        const w = cs + (g.rail ? 0.012 : 0)
        if (w > bg && (!aim.kind || aim.kind === 'rail' || w > best + 0.04)) {
          bg = w
          aim.kind = 'rail'
          aim.label = g.label
          aim.t = dist
          aim.x = gw.x
          aim.y = gw.y
          aim.z = gw.z
          aim.grab = g
          aim.r = aim.h = null
        }
      }
    }
    return aim.kind
  }

  // --- Allowed? ---
  let locked = false // Phase 12: the tutorial hands the lasso over at the first attack
  function allowed() {
    if (locked) return false
    if (inspection.engaged || combat.down || riding.inCab || riding.boardingCab) return false
    if (player.mounted || recoverBlocks()) return false
    const mode = riding.mode
    return mode !== 'ladder' && mode !== 'climb'
  }
  let recoverBlocks = () => false

  // --- Selecting ---
  function setSelected(on) {
    if (on && !allowed()) return
    if (st.selected === on) return
    st.selected = on
    combat.setSuppressed(on)
    ui.setSelected(on)
    if (!on) {
      if (st.state === 'swing') cancelSwing()
    }
  }
  function toggle() {
    setSelected(!st.selected)
  }
  function onKeyDown(e) {
    if (e.repeat || e.target instanceof HTMLInputElement) return
    if (LASSO.swap.keys.includes(e.code)) {
      if (e.code === 'Tab') e.preventDefault()
      toggle()
    } else if (e.code === LASSO.swap.gunKey && st.selected) setSelected(false)
  }
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !st.selected || document.pointerLockElement !== document.querySelector('canvas')) return
    swingStart()
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse' && e.button === 0) swingEnd()
  })
  combat.onDraw(() => {
    if (st.selected) setSelected(false)
  })

  // What happened to a throw, for the tutorial: 'short' (let go before the loop was ready), 'throw' (kind
  // aimed at: 'rider' | 'horse' | 'rail' | 'mate' | null = nothing in reach), 'miss'. fn(what, kind, swingT).
  const listeners = []
  function tell(what, kind, swingT) {
    for (const fn of listeners) fn(what, kind, swingT)
  }

  // --- Swing and throw ---
  function swingStart() {
    if (!st.selected || st.state !== 'idle' || !allowed()) return
    st.state = 'swing'
    st.t = 0
    st.swingT = 0
    st.rps = LASSO.swing.rpsMin
    st.radius = LASSO.swing.radiusMin
    st.lap = 0
    handInit = false
    n = quality() < 0.2 ? R.lowPoints : MAXP
    ui.setSwinging(true)
  }
  function cancelSwing() {
    st.state = 'idle'
    ui.setSwinging(false)
    ui.aim('', 0, 0)
    clearDraw()
  }
  function swingEnd() {
    if (st.state !== 'swing') return
    ui.setSwinging(false)
    if (st.swingT < LASSO.swing.ready) {
      cancelSwing()
      tell('short', null, st.swingT)
      return
    }
    throwLoop()
  }

  // The arc point at e (0..1) from `from` to `to`, lifted by the arc.
  const arcP = new Vector3()
  function arcAt(e, out) {
    out.lerpVectors(st.from, st.to, e)
    out.y += Math.sin(Math.PI * e) * st.arcH
    return out
  }

  function throwLoop() {
    updateHand()
    const hadTarget = scan()
    st.from.copy(ringPoint(a3))
    st.kind = hadTarget
    if (hadTarget) {
      st.r = aim.r
      st.h = aim.h
      st.grab = aim.grab
      st.seat = aim.seat
      st.to.set(aim.x, aim.y, aim.z)
      st.lastDist = aim.t
    } else {
      st.r = st.h = st.grab = null
      st.to.copy(eye).addScaledVector(fwd, LASSO.range * 0.9)
      st.lastDist = LASSO.range * 0.9
    }
    const dist = st.from.distanceTo(st.to)
    st.flight = Math.max(0.16, dist / LASSO.speed)
    st.arcH = dist * LASSO.arc
    st.t = 0
    st.state = 'throw'
    st.slapped = false
    // Chain: start bunched at the hand, the head leads.
    const len = Math.max(dist * R.slack, 2)
    restLen = len / (n - 1)
    for (let i = 0; i < n; i++) {
      px[i] = qx[i] = hand.x
      py[i] = qy[i] = hand.y
      pz[i] = qz[i] = hand.z
    }
    st.head.copy(st.from)
    tell('throw', hadTarget || null, st.swingT)
    sfx.play('throw', hand, { rate: 0.9 + st.rps * 0.06 })
    vibrate(14)
    ui.aim('', 0, 0)
  }

  // Where the loop is while swinging: a point on the ring.
  function ringPoint(out) {
    const ang = st.lap
    const cx = eye.x + hf.x * 0.42
    const cy = eye.y + LASSO.swing.height
    const cz = eye.z + hf.z * 0.42
    return out.set(cx + (hf.x * Math.cos(ang) + hr.x * Math.sin(ang)) * st.radius, cy + Math.sin(ang * 2) * 0.03, cz + (hf.z * Math.cos(ang) + hr.z * Math.sin(ang)) * st.radius)
  }

  function updateHand() {
    camera.getWorldDirection(fwd)
    eye.setFromMatrixPosition(camera.matrixWorld)
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    hf.set(fwd.x, 0, fwd.z)
    if (hf.lengthSq() < 1e-4) hf.set(0, 0, -1)
    hf.normalize()
    hr.set(-hf.z, 0, hf.x)
    handPrev.copy(hand)
    hand.copy(eye).addScaledVector(right, 0.3).addScaledVector(fwd, 0.5)
    hand.y -= 0.34
    if (!handInit) {
      handPrev.copy(hand)
      handInit = true
    }
  }

  // --- Catch ---
  function catchTarget() {
    st.t = 0
    st.taut = 1
    vibrate(...LASSO.tug.vibrate)
    sfx.play('ropeSnap', st.head, {})
    if (st.kind === 'rider') {
      if (st.r?.alive && st.r.mount) {
        riders.yank(st.r, eye.x, eye.z)
        timescale.hitStop(LASSO.tug.hitStop)
        inputState.look.dy -= LASSO.tug.kick
        st.holdMax = 0.55
        st.state = 'hold'
        st.hold = 0
        st.keep = null
        st.wobble = 1
        ui.toast('Roped!', 1)
        return
      }
      return missed()
    }
    if (st.kind === 'horse') {
      if (st.h?.alive && !st.h.rider) {
        if (player.riding) riders.holdHorse(st.h, 'train')
        else riders.holdHorse(st.h, 'ground', eye.x, eye.z)
        timescale.hitStop(LASSO.tug.hitStop * 0.7)
        st.holdMax = player.riding ? LASSO.hold.horse : 7
        st.state = 'hold'
        st.hold = 0
        st.keep = null
        st.wobble = 0.7
        inputState.look.dy -= LASSO.tug.kick * 0.5
        ui.toast(player.riding ? 'Got the horse!' : 'Horse on the rope', 1.2)
        return
      }
      return missed()
    }
    // A fallen crew mate: the room checks he really is down and pays the rescue; his own game hauls him in.
    if (st.kind === 'mate' && handlers.mate) {
      handlers.mate(st.seat)
      timescale.hitStop(LASSO.tug.hitStop * 0.7)
      st.holdMax = 1.6
      st.state = 'hold'
      st.hold = 0
      st.keep = null
      st.wobble = 0.8
      inputState.look.dy -= LASSO.tug.kick * 0.5
      ui.toast('Roped your crew mate!', 1.4)
      return
    }
    if (st.kind === 'rail' && handlers.rail) {
      grabWorld(st.grab, gw)
      timescale.hitStop(LASSO.tug.hitStop)
      inputState.look.dy -= LASSO.tug.kick
      const g = st.grab
      st.keep = (out) => grabWorld(g, out)
      st.state = 'hold'
      st.hold = 0
      st.holdMax = 1e9
      st.wobble = 1
      handlers.rail(g)
      return
    }
    missed()
  }
  function missed() {
    tell('miss', st.kind || null, st.swingT)
    st.state = 'slack'
    st.t = 0
    st.slapped = false
    st.headV.copy(st.to).sub(st.from).multiplyScalar(0.4 / Math.max(0.1, st.flight))
    st.headV.y = Math.max(st.headV.y, 0) - 1
    qx[n - 1] = px[n - 1] - st.headV.x / 60
    qy[n - 1] = py[n - 1] - st.headV.y / 60
    qz[n - 1] = pz[n - 1] - st.headV.z / 60
  }
  function reel() {
    st.state = 'reel'
    st.t = 0
    st.reelL = restLen * (n - 1)
    st.keep = null
  }
  function release(reeled = true) {
    if (st.state === 'idle') return
    if (reeled && st.state !== 'reel') reel()
    else if (!reeled) {
      st.state = 'idle'
      clearDraw()
    }
  }
  function clearDraw() {
    mesh.visible = false
    mesh.instanceMatrix.needsUpdate = false
  }

  // --- Verlet step: pinned at the hand; the head pinned (hold / throw) or free ---
  function simulate(dt, pinHead) {
    const h = Math.min(dt, 1 / 30)
    const g = R.gravity * h * h
    const dx = (hand.x - handPrev.x) * R.follow
    const dy = (hand.y - handPrev.y) * R.follow
    const dz = (hand.z - handPrev.z) * R.follow
    for (let i = 1; i < n; i++) {
      const x = px[i]
      const y = py[i]
      const z = pz[i]
      px[i] = x + (x - qx[i]) * 0.985 + dx
      py[i] = y + (y - qy[i]) * 0.985 + g + dy
      pz[i] = z + (z - qz[i]) * 0.985 + dz
      qx[i] = x + dx
      qy[i] = y + dy
      qz[i] = z + dz
    }
    px[0] = hand.x
    py[0] = hand.y
    pz[0] = hand.z
    for (let it = 0; it < R.iterations; it++) {
      for (let i = 0; i < n - 1; i++) {
        const ddx = px[i + 1] - px[i]
        const ddy = py[i + 1] - py[i]
        const ddz = pz[i + 1] - pz[i]
        const d = Math.hypot(ddx, ddy, ddz) || 1e-6
        const f = (d - restLen) / d
        const w0 = i === 0 ? 0 : 0.5
        const w1 = i === n - 2 && pinHead ? 0 : i === 0 ? 1 : 0.5
        px[i] += ddx * f * w0
        py[i] += ddy * f * w0
        pz[i] += ddz * f * w0
        px[i + 1] -= ddx * f * w1
        py[i + 1] -= ddy * f * w1
        pz[i + 1] -= ddz * f * w1
      }
      if (pinHead) {
        px[n - 1] = st.head.x
        py[n - 1] = st.head.y
        pz[n - 1] = st.head.z
      }
      px[0] = hand.x
      py[0] = hand.y
      pz[0] = hand.z
    }
  }

  // --- Drawing the rope, the ring, the dots, the fist ---
  function drawRope() {
    const w = R.width
    for (let i = 0; i < MAXP - 1; i++) {
      if (i < n - 1) link(SLOT.rope + i, px[i], py[i], pz[i], px[i + 1], py[i + 1], pz[i + 1], w)
      else arr.set(ZERO, (SLOT.rope + i) * 16)
    }
  }
  // The loop's ring at (cx, cy, cz), facing `axis`, radius rad, `segs` links.
  const ax1 = new Vector3()
  const ax2 = new Vector3()
  function drawRing(cx, cy, cz, axis, rad, spin) {
    const segs = quality() < 0.2 ? LASSO.ring.lowSegments : MAXR
    ax1.crossVectors(axis, UP)
    if (ax1.lengthSq() < 1e-3) ax1.set(1, 0, 0)
    ax1.normalize()
    ax2.crossVectors(axis, ax1).normalize()
    let lx = 0
    let ly = 0
    let lz = 0
    for (let i = 0; i <= segs; i++) {
      const a = spin + (i / segs) * TAU
      const x = cx + (ax1.x * Math.cos(a) + ax2.x * Math.sin(a)) * rad
      const y = cy + (ax1.y * Math.cos(a) + ax2.y * Math.sin(a)) * rad
      const z = cz + (ax1.z * Math.cos(a) + ax2.z * Math.sin(a)) * rad
      if (i > 0) link(SLOT.ring + i - 1, lx, ly, lz, x, y, z, R.width * 1.6)
      lx = x
      ly = y
      lz = z
    }
    for (let i = segs; i < MAXR; i++) arr.set(ZERO, (SLOT.ring + i) * 16)
  }
  function drawDots() {
    if (st.state !== 'swing' || st.swingT < LASSO.swing.ready * 0.6) {
      hide(SLOT.dots, MAXD)
      return
    }
    // The arc the loop will take toward what the aim is on (or straight out when on nothing).
    const target = aim.kind
    const dist = target ? aim.t : LASSO.range * 0.9
    b3.copy(eye).addScaledVector(fwd, dist)
    if (target) b3.set(aim.x, aim.y, aim.z)
    a3.copy(hand)
    st.from.copy(a3)
    st.to.copy(b3)
    st.arcH = a3.distanceTo(b3) * LASSO.arc
    const dots = quality() < 0.2 ? MAXD >> 1 : MAXD
    const sz = 0.06 + (target ? 0.02 : 0)
    for (let i = 0; i < MAXD; i++) {
      if (i >= dots) {
        arr.set(ZERO, (SLOT.dots + i) * 16)
        continue
      }
      const e = (i + 1) / (dots + 1)
      arcAt(e, c3)
      blob(SLOT.dots + i, c3.x, c3.y, c3.z, sz)
    }
  }

  // --- Frame update (after the camera) ---
  const camV = new Vector3()
  function update(dt) {
    ui.update(dt)
    // The selection ends where the lasso may not be used.
    if (st.selected && !allowed()) {
      setSelected(false)
    }
    const show = st.selected
    ui.show(show || st.state !== 'idle', allowed())
    if (st.state === 'idle') {
      if (show) {
        scan()
        ui.aim(aim.label, aim.kind ? 1 : 0, 0)
      }
      return
    }
    updateHand()
    st.t += dt
    mesh.visible = true
    const fist = LASSO.swing

    switch (st.state) {
      case 'swing': {
        st.swingT += dt
        st.rps = Math.min(fist.rpsMax, st.rps + fist.accel * dt)
        st.radius = fist.radiusMin + (fist.radiusMax - fist.radiusMin) * smooth(st.swingT / fist.grow)
        const before = Math.floor(st.lap / TAU)
        st.lap += st.rps * TAU * dt
        if (Math.floor(st.lap / TAU) !== before) sfx.play('whirl', eye, { rate: 0.8 + (st.rps / fist.rpsMax) * 0.6, gain: 0.5 + 0.5 * (st.rps / fist.rpsMax) })
        scan()
        ui.aim(aim.label, aim.kind ? 1 : 0, clamp(st.swingT / fist.ready, 0, 1))
        // The rope: hand up to the loop's moving point, drooping a little.
        ringPoint(a3)
        const cx = eye.x + hf.x * 0.42
        const cy = eye.y + fist.height
        const cz = eye.z + hf.z * 0.42
        // Ring tilts with the swing.
        c3.set(0, 1, 0)
        c3.addScaledVector(hf, 0.18)
        c3.normalize()
        drawRing(cx, cy, cz, c3, st.radius, st.lap)
        // Hand -> the point of the ring: two links with a sag.
        const sag = 0.08
        link(SLOT.rope, hand.x, hand.y, hand.z, (hand.x + a3.x) / 2, (hand.y + a3.y) / 2 - sag, (hand.z + a3.z) / 2, R.width * 1.3)
        link(SLOT.rope + 1, (hand.x + a3.x) / 2, (hand.y + a3.y) / 2 - sag, (hand.z + a3.z) / 2, a3.x, a3.y, a3.z, R.width * 1.3)
        hide(SLOT.rope + 2, MAXP - 3)
        drawDots()
        break
      }
      case 'throw': {
        const e = Math.min(1, st.t / st.flight)
        // The target's point now (a moving rider or horse), the aim point otherwise.
        if (st.kind === 'rider' || st.kind === 'horse') {
          if (riders.ropePoint(st.kind, st.r, st.h, c3)) st.to.copy(c3)
        } else if (st.kind === 'rail' && st.grab) grabWorld(st.grab, st.to)
        arcAt(e, st.head)
        simulate(dt, true)
        drawRope()
        const toward = b3.copy(st.head).sub(a3.set(px[Math.max(0, n - 3)], py[Math.max(0, n - 3)], pz[Math.max(0, n - 3)])).normalize()
        drawRing(st.head.x, st.head.y, st.head.z, toward, 0.36 * (1 - 0.3 * e), st.t * 14)
        hide(SLOT.dots, MAXD)
        if (e >= 1) {
          if (st.kind) {
            catchTarget()
            if (st.state === 'throw') missed()
          } else missed()
        }
        break
      }
      case 'hold': {
        st.hold += dt
        st.creakT -= dt
        st.taut = Math.max(0, st.taut - dt * 1.5)
        if (st.keep) st.keep(st.head)
        else if (st.kind === 'rider' || st.kind === 'horse') {
          if (riders.ropePoint(st.kind, st.r, st.h, c3)) st.head.copy(c3)
        }
        simulate(dt, true)
        // A tug sets the rope humming for a moment.
        st.wobble = Math.max(0, st.wobble - dt * 2.2)
        if (st.wobble > 0.02) {
          const ph = st.t * 38
          for (let i = 1; i < n - 1; i++) {
            const k = Math.sin((i / (n - 1)) * Math.PI) * st.wobble * 0.35
            py[i] += Math.sin(ph + i) * k * 0.15
            px[i] += Math.cos(ph * 1.3 + i) * k * 0.08
          }
        }
        drawRope()
        c3.copy(st.head)
        const j = Math.max(0, n - 3)
        toward3.set(c3.x - px[j], c3.y - py[j], c3.z - pz[j]).normalize()
        drawRing(c3.x, c3.y, c3.z, toward3, 0.14, 0)
        hide(SLOT.dots, MAXD)
        if (st.creakT <= 0 && st.state === 'hold' && st.kind !== 'rider') {
          st.creakT = 0.55 + Math.random() * 0.5
          mid3.set(px[n >> 1], py[n >> 1], pz[n >> 1])
          sfx.play('ropeCreak', mid3, { gain: 0.6 })
        }
        // A caught horse is let go after its time; a yanked rider's rope slackens at once.
        if (st.kind === 'rider' && st.hold > st.holdMax) reel()
        else if (st.kind === 'horse') {
          if (st.hold > st.holdMax || !st.h?.alive || st.h.rider || st.h.ridden) reel()
          else if (st.h.held === 'ground') {
            // The rope rests once the horse stands by you.
            const d = Math.hypot(st.h.x - eye.x, st.h.z - eye.z)
            if (d < 3.2 && st.hold > 1) reel()
            else st.h.goal.x = eye.x
            if (st.h.held === 'ground') st.h.goal.z = eye.z
          } else if (!player.riding) reel()
        }
        break
      }
      case 'slack': {
        // A miss: the loop drops and lies in the dust, then is reeled in.
        const hgt = terrain.heightAt(px[n - 1], pz[n - 1]) + 0.06
        simulate(dt, false)
        if (py[n - 1] < hgt) {
          py[n - 1] = hgt
          qy[n - 1] = hgt
          if (!st.slapped) {
            st.slapped = true
            c3.set(px[n - 1], hgt, pz[n - 1])
            sfx.play('ropeSlap', c3, {})
            particles.emit('dust', c3.x, c3.y + 0.1, c3.z, 0, 0.6, 0, 0.4)
          }
        }
        drawRope()
        j2.set(px[n - 1] - px[n - 2], py[n - 1] - py[n - 2], pz[n - 1] - pz[n - 2]).normalize()
        drawRing(px[n - 1], py[n - 1], pz[n - 1], j2, 0.36, 0)
        if (st.t > LASSO.miss.fall) reel()
        break
      }
      case 'reel': {
        const k = st.t / LASSO.miss.reel
        restLen = Math.max(0.05, (st.reelL * (1 - smooth(k))) / (n - 1))
        simulate(dt, false)
        // The free end is pulled in hard.
        for (let i = 1; i < n; i++) {
          const f = Math.min(1, dt * 18)
          px[i] += (hand.x - px[i]) * f * (i / n) * 0.5
          py[i] += (hand.y - py[i]) * f * (i / n) * 0.5
          pz[i] += (hand.z - pz[i]) * f * (i / n) * 0.5
        }
        drawRope()
        j2.set(px[n - 1] - px[n - 2], py[n - 1] - py[n - 2], pz[n - 1] - pz[n - 2]).normalize()
        drawRing(px[n - 1], py[n - 1], pz[n - 1], j2, 0.3 * (1 - k), 0)
        hide(SLOT.dots, MAXD)
        if (k >= 1) {
          st.state = 'idle'
          clearDraw()
          return
        }
        break
      }
    }
    // The fist at the hand.
    blob(SLOT.fist, hand.x, hand.y, hand.z, 0.14)
    mesh.instanceMatrix.needsUpdate = true
  }
  const toward3 = new Vector3()
  const mid3 = new Vector3()
  const j2 = new Vector3()

  onRebase((dx, dz) => {
    for (let i = 0; i < MAXP; i++) {
      px[i] -= dx
      qx[i] -= dx
      pz[i] -= dz
      qz[i] -= dz
    }
    st.from.x -= dx
    st.from.z -= dz
    st.to.x -= dx
    st.to.z -= dz
    st.head.x -= dx
    st.head.z -= dz
    hand.x -= dx
    hand.z -= dz
    handPrev.x -= dx
    handPrev.z -= dz
  })

  buildGrabs()

  function setLight(k) {
    mat.color.setScalar(0.35 + 0.65 * k)
  }

  return {
    update,
    setSelected,
    toggle,
    swingStart,
    swingEnd,
    release,
    setLight,
    buildGrabs,
    setHandlers(h) {
      Object.assign(handlers, h)
    },
    onThrow(fn) {
      listeners.push(fn)
    },
    get swingT() {
      return st.state === 'swing' ? st.swingT : 0
    },
    setMateProvider(fn) {
      mateProvider = fn
    },
    // The rear rail's grab (the haul-in point for a rescued crew mate).
    rearGrab: () => grabs.find((g) => g.rail) ?? null,
    setBlocker(fn) {
      recoverBlocks = fn
    },
    setLocked(v) {
      locked = !!v
      if (locked && st.selected) setSelected(false)
    },
    get locked() {
      return locked
    },
    get selected() {
      return st.selected
    },
    get state() {
      return st.state
    },
    get aim() {
      return aim
    },
    get holding() {
      return st.state === 'hold'
    },
    get allowed() {
      return allowed()
    },
    // Dev: throw at the first rider / horse / rail in sight now.
    dev: {
      state: st,
      scan,
      camV,
      hand,
      eye,
      pts: () => Array.from({ length: n }, (_, i) => [+px[i].toFixed(1), +py[i].toFixed(1), +pz[i].toFixed(1)]),
      rest: () => restLen,
    },
  }
}
