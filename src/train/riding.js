import { BoxGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from 'three'
import { HAZARDS, PLAYER_DIMS, RIDE, TRAIN } from '../config.js'
import { inputState, isHeld, onKey } from '../input.js'
import { onForcedLeave, player, resetPlayer, setRidingPose } from '../player.js'
import { addYaw, feel, getYaw } from '../camera.js'
import { alpha, onTick } from '../physics.js'
import { FAR, blocks, groundUnder } from './deck.js'
import { createDoors } from './doors.js'

// Walking on the moving train. While player.riding the rider lives in the
// frame of the car under their feet (car space): walking, running, jumping,
// ducking, ladders and the scripted climbs aboard and down are simulated there
// against the car's deck (deck.js), then placed in the world through the car's
// pose every tick and through its drawn, swaying body every frame. Nothing is
// integrated in world space, so at any speed, on curves and grades, the rider
// never slides or jitters. Crossing the middle of a coupling (walking over a
// bridge plate or mid-jump) hands the rider to the next car: position, the
// previous tick's position (for interpolation) and velocity are re-expressed in
// that car's frame, so the hand-over is invisible.
//
// Falling clear of a car hands the player back to the world controller
// (player.js) beside the track, keeping only part of the train's speed.
// F (or the touch context button): board at a step, grab or let go of a
// ladder, step down off a platform, leave the cab. C / DUCK: duck.

const TAU = Math.PI * 2
const L = RIDE.ladder
const CAB = TRAIN.cab
const smooth = (t) => t * t * (3 - 2 * t)
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

export function createRiding({ train, terrain, scene, hud, sfx, groundAt = () => -Infinity }) {
  let ice = 0
  const cars = train.cars
  const r = RIDE.radius
  const rg = r * 0.6 // footprint for standing on an edge

  // --- Rider state (car space of cars[ci]) ---
  const st = {
    mode: 'off', // off | walk | ladder | climb (scripted: board, leave, ladder on/off)
    ci: -1,
    x: 0,
    y: 0,
    z: 0,
    px: 0,
    py: 0,
    pz: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: false,
    sinceGrounded: 0,
    jumpQueued: 0,
    ground: null, // deck box underfoot
    duck: 0, // eased 0..1
    ducking: false,
    ladder: null,
    lh: 0, // height climbed on the ladder (feet above its foot)
    rung: 0,
    autoGrab: 0,
    eyeLag: 0, lean: 0, // m the eye still has to catch up after a step (frame-eased)
    anim: { kind: '', t: 0, dur: 1, from: new Vector3(), to: new Vector3(), lift: 0, step: null },
    pending: null, // action queued from a key or button, run at the next tick
    shown: false, // first-boarding help shown
    knockT: 0, // s of loose footing after a shove (little traction: you slide)
    lastFall: '', // why the rider last left the train: edge | jump | knock | shove
  }
  const fallListeners = []
  let extraAction = null // fn() run by the context button / F off the train when no step is near (mount, mash)
  const out = { y: 0, box: null }

  const mA = new Matrix4()
  const mB = new Matrix4()
  const mInv = new Matrix4()
  const wp = new Vector3()
  const wpPrev = new Vector3()
  const lp = new Vector3()
  const tmp = new Vector3()

  const doors = createDoors(train, scene, sfx)

  // --- Gloved hands on the ladder (2 instances, hidden unless climbing) ---
  const hands = new InstancedMesh(new BoxGeometry(0.11, 0.12, 0.18), new MeshStandardMaterial({ color: '#8a5a32', roughness: 0.8 }), 2)
  hands.frustumCulled = false
  hands.visible = false
  hands.castShadow = false
  scene.add(hands)
  const handY = [0, 0]
  const handM = new Matrix4()
  const handL = new Matrix4()

  // --- Helpers ---
  const car = () => cars[st.ci]
  const deckOf = (i) => cars[i].def.deck
  const heightNow = () => RIDE.height + (RIDE.duckHeight - RIDE.height) * st.duck
  const standZ = (ld) => ld.face + ld.e * (r + 0.04)

  function inCab() {
    return st.mode === 'walk' && st.ci === 0 && Math.abs(st.x) < CAB.zone.x && st.z > CAB.zone.zMin && st.z < CAB.zone.zMax && st.y < CAB.floor + 0.5
  }

  // Car-space point -> world, through the car's pose at this tick.
  function toWorld(i, x, y, z, outV) {
    train.carMatrixOf(cars[i], mA)
    return outV.set(x, y, z).applyMatrix4(mA)
  }

  // Re-expresses the rider in car ni's frame (position, previous position, velocity).
  function transfer(ni) {
    train.carMatrixOf(cars[st.ci], mA)
    train.carMatrixOf(cars[ni], mB)
    mInv.copy(mB).invert().multiply(mA)
    tmp.set(st.x, st.y, st.z).applyMatrix4(mInv)
    st.x = tmp.x
    st.y = tmp.y
    st.z = tmp.z
    tmp.set(st.px, st.py, st.pz).applyMatrix4(mInv)
    st.px = tmp.x
    st.py = tmp.y
    st.pz = tmp.z
    const e = mInv.elements // rotation part (rigid: no scale)
    const vx = st.vx
    const vy = st.vy
    const vz = st.vz
    st.vx = e[0] * vx + e[4] * vy + e[8] * vz
    st.vy = e[1] * vx + e[5] * vy + e[9] * vz
    st.vz = e[2] * vx + e[6] * vy + e[10] * vz
    st.ci = ni
    st.ground = null
  }

  // --- Boarding, leaving, falling off ---
  const stepTmp = new Vector3()
  // Nearest boarding step to the player on the ground: { ci, step, d } or null.
  const near = { ci: -1, step: null, d: 0 }
  function nearestStep() {
    near.step = null
    let best = RIDE.boardRange
    for (let i = 0; i < cars.length; i++) {
      const steps = deckOf(i).steps
      for (const s of steps) {
        stepTmp.set(s.x, s.y, s.z).applyMatrix4(cars[i].root.matrixWorld)
        const d = Math.hypot(stepTmp.x - player.position.x, stepTmp.z - player.position.z)
        if (d < best && Math.abs(stepTmp.y - player.position.y) < 2.6) {
          best = d
          near.ci = i
          near.step = s
          near.d = d
        }
      }
    }
    return near.step ? near : null
  }

  function startAnim(kind, dur, tx, ty, tz, lift, step = null) {
    const a = st.anim
    a.kind = kind
    a.t = 0
    a.dur = dur
    a.from.set(st.x, st.y, st.z)
    a.to.set(tx, ty, tz)
    a.lift = lift
    a.step = step
    st.mode = 'climb'
    st.vx = st.vy = st.vz = 0
  }

  function board(ci, step, time = RIDE.boardTime, lift = 0.45) {
    // Player's world feet -> car space (this runs inside a tick: tick poses).
    train.carMatrixOf(cars[ci], mA)
    mInv.copy(mA).invert()
    tmp.set(player.position.x, player.position.y, player.position.z).applyMatrix4(mInv)
    st.ci = ci
    st.x = st.px = tmp.x
    st.y = st.py = tmp.y
    st.z = st.pz = tmp.z
    st.grounded = false
    st.ground = null
    player.riding = true
    player.velocity.x = player.velocity.y = player.velocity.z = 0
    startAnim('board', time, step.to.x, step.to.y, step.to.z, lift, step)
    if (step.cab) addYaw(cars[ci].yaw - getYaw()) // look at the backhead
    lastYaw = null
    sfx.play('lever', toWorld(ci, step.x, 1.2, step.z, wp), { rate: 0.6 })
    sfx.play('step_metal', wp, { gain: 0.8 })
    if (!st.shown) {
      st.shown = true
      const touch = document.body.classList.contains('touch-ui')
      hud.banner('All aboard', touch ? 'JUMP the gaps between cars, DUCK under trouble, CLIMB the ladders' : '<kbd>Space</kbd> jump the gaps  <kbd>Shift</kbd> run  <kbd>C</kbd> duck  <kbd>F</kbd> ladders and steps', '', 3.5)
    }
  }

  // Steps down off the car at a step (cab or platform).
  function leaveVia(step) {
    startAnim('leave', RIDE.boardTime * 0.8, step.out.x, 0.3, step.out.z, 0.2, step)
  }

  // Back to the world controller at a car-space point, with a world velocity.
  function release(x, y, z, wvx, wvy, wvz, grounded) {
    toWorld(st.ci, x, y, z, wp)
    st.mode = 'off'
    player.riding = false
    let fy = wp.y
    if (grounded) {
      const ground = Math.max(terrain.heightAt(wp.x, wp.z), groundAt(wp.x, wp.z)) // sand or a station platform
      fy = Math.max(ground, wp.y - 0.4) + 0.1
    }
    resetPlayer({ x: wp.x, y: fy, z: wp.z }, getYaw() + Math.PI)
    player.velocity.x = wvx
    player.velocity.y = wvy
    player.velocity.z = wvz
    player.grounded = grounded && !wvy
    hands.visible = false
    feel.roll = 0
    feel.offsetY = 0
    st.eyeLag = 0
  }

  function finishLeave() {
    const step = st.anim.step
    const c = car()
    const v = train.speed
    let vx = 0
    let vy = 0
    let vz = 0
    if (Math.abs(v) > RIDE.leaveSafeSpeed) {
      const ox = Math.cos(c.yaw) * step.side
      const oz = -Math.sin(c.yaw) * step.side
      vx = -Math.sin(c.yaw) * v * 0.85 + ox * 3
      vy = 4
      vz = -Math.cos(c.yaw) * v * 0.85 + oz * 3
    }
    release(step.out.x, 0, step.out.z, vx, vy, vz, true)
  }

  // Fell clear of the car: hand over to the world, outside the car's shove box.
  function fallOff() {
    const c = car()
    const hw = c.def.box.hw
    const minX = hw + PLAYER_DIMS.radius + 0.12
    const x = Math.abs(st.x) < minX && Math.abs(st.z - c.def.box.z) < c.def.box.hl ? Math.sign(st.x || 1) * minX : st.x
    const yaw = c.yaw
    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    const keep = train.speed * RIDE.fallKeep
    const wvx = -sy * keep + st.vx * cy + st.vz * sy
    const wvz = -cy * keep - st.vx * sy + st.vz * cy
    const cause = st.lastFall || (st.y < RIDE.fallY ? 'jump' : 'edge')
    st.lastFall = ''
    const high = st.y
    const ci = st.ci
    release(x, st.y, st.z, wvx, st.vy, wvz, false)
    for (const fn of fallListeners) fn(cause, high, ci)
  }
  // Thrown off at once (zero health on a roof or platform, a shove): out through the nearer side.
  function throwOff(side, cause = 'knock') {
    if (st.mode === 'off' || !player.riding) return false
    const c = car()
    st.lastFall = cause
    st.mode = 'walk'
    st.grounded = false
    st.ground = null
    st.ladder = null
    st.x = (side || Math.sign(st.x) || 1) * (c.def.box.hw + PLAYER_DIMS.radius + 0.25)
    st.vx = (side || 1) * 4.5
    st.vy = Math.max(st.vy, 3.5)
    fallOff()
    return true
  }

  onForcedLeave(() => {
    st.mode = 'off'
    hands.visible = false
    feel.roll = 0
    feel.offsetY = 0
  })

  // --- Ladders ---
  // Ladder the rider can take here: { ladder, top } or null (grounded, walking).
  const ladderHit = { ladder: null, top: false }
  function nearLadder() {
    if (st.mode !== 'walk' || !st.grounded) return null
    for (const ld of deckOf(st.ci).ladders) {
      const sz = standZ(ld)
      if (Math.abs(st.y - ld.y0) < 0.3 && Math.hypot(st.x - ld.x, st.z - sz) < L.reach) {
        ladderHit.ladder = ld
        ladderHit.top = false
        return ladderHit
      }
      if (Math.abs(st.y - ld.y1) < 0.3 && Math.hypot(st.x - ld.exitX, st.z - ld.exitZ) < L.reach + 0.35) {
        ladderHit.ladder = ld
        ladderHit.top = true
        return ladderHit
      }
    }
    return null
  }

  function grab(ld, top) {
    st.ladder = ld
    st.duck = 0
    const H = ld.y1 - ld.y0
    if (top) startAnim('mountTop', L.topTime, ld.x, ld.y0 + H - 0.45, standZ(ld), 0.15)
    else startAnim('mount', L.grabTime, ld.x, ld.y0 + 0.05, standZ(ld), 0)
    handY[0] = handY[1] = ld.y0 + (top ? H - 0.45 : 0.05) + 1.3
  }

  function letGo(push) {
    const ld = st.ladder
    st.mode = 'walk'
    st.grounded = false
    st.sinceGrounded = RIDE.coyoteTime + 1
    st.vz = ld.e * push
    st.vy = push > 1.5 ? 4.5 : 0
    st.vx = 0
    st.ladder = null
  }

  // --- Actions (F / the touch context button), run inside the next tick ---
  function action() {
    st.pending = 'action'
  }
  function runAction() {
    if (st.mode === 'off') {
      const n = nearestStep()
      if (n) board(n.ci, n.step)
      else extraAction?.()
      return
    }
    if (st.mode === 'ladder') {
      letGo(1)
      return
    }
    if (st.mode !== 'walk' || !st.grounded) return
    const lh = nearLadder()
    if (lh && facingLadder(lh)) {
      grab(lh.ladder, lh.top)
      return
    }
    const s = platformStep()
    if (s) leaveVia(s)
  }
  // Is the view turned toward the ladder (the wall at its foot, the roof end at its top)?
  function facingLadder(hit) {
    const ly = getYaw() - car().yaw
    const toward = -Math.cos(ly) * (hit.top ? hit.ladder.e : -hit.ladder.e)
    return toward > 0.3
  }
  // The step the rider can step down from: in the cab (nearest side), or at a platform.
  function platformStep() {
    const steps = deckOf(st.ci).steps
    if (inCab()) {
      for (const s of steps) if (s.cab && Math.sign(st.x || 1) === s.side) return s
    }
    for (const s of steps) {
      if (s.cab) continue
      if (Math.abs(st.y - s.to.y) < 0.3 && Math.hypot(st.x - s.to.x, st.z - s.to.z) < 0.9) return s
    }
    return null
  }
  onKey('KeyF', action)

  // --- Physics tick (after the train's) ---
  let jumped = false
  function moveAxis(boxes, dx, dz, height, step) {
    // One axis at a time: move, then push out of anything that blocks, along that axis.
    st.x += dx
    st.z += dz
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i]
      if (!blocks(b, st.y, height, step)) continue
      if (st.x + r <= b.x0 || st.x - r >= b.x1 || st.z + r <= b.z0 || st.z - r >= b.z1) continue
      if (dx > 0) {
        st.x = b.x0 - r - 1e-4
        st.vx = Math.min(0, st.vx)
      } else if (dx < 0) {
        st.x = b.x1 + r + 1e-4
        st.vx = Math.max(0, st.vx)
      } else if (dz > 0) {
        st.z = b.z0 - r - 1e-4
        st.vz = Math.min(0, st.vz)
      } else if (dz < 0) {
        st.z = b.z1 + r + 1e-4
        st.vz = Math.max(0, st.vz)
      }
    }
  }

  function walkTick(dt) {
    const c = car()
    const deck = c.def.deck
    const boxes = deck.boxes
    const cab = inCab()

    // Ducking (not at the controls); stays down under something low.
    const wantDuck = !cab && (isHeld('KeyC') || inputState.duck)
    if (wantDuck !== st.ducking) {
      if (wantDuck || !ceilingWithin(boxes, RIDE.height)) {
        st.ducking = wantDuck
        sfx.play('rustle', toWorld(st.ci, st.x, st.y + 1, st.z, wp), { rate: wantDuck ? 1 : 1.15 })
      }
    }
    st.duck += ((st.ducking ? 1 : 0) - st.duck) * (1 - Math.exp(-RIDE.duckEase * dt))
    const height = heightNow()

    // Stick, relative to the car (the view turns with it).
    const ly = getYaw() - c.yaw
    const fx = -Math.sin(ly)
    const fz = -Math.cos(ly)
    const rx = Math.cos(ly)
    const rz = -Math.sin(ly)
    const mv = inputState.move
    const len = Math.hypot(mv.x, mv.z)
    const k = len > 1 ? 1 / len : 1
    const speed = st.ducking ? RIDE.duckSpeed : cab ? CAB.walkSpeed * (inputState.sprint ? 1.45 : 1) : inputState.sprint ? RIDE.runSpeed : RIDE.walkSpeed
    const wx = (fx * mv.z + rx * mv.x) * k * speed
    const wz = (fz * mv.z + rz * mv.x) * k * speed

    const roof = st.grounded && st.ground?.roof
    if (st.grounded) {
      const ease = 1 - Math.exp(-(st.knockT > 0 ? 1.6 : roof ? RIDE.roofTraction * (1 - ice * (1 - HAZARDS.ice.traction)) : RIDE.traction) * dt)
      st.vx += (wx - st.vx) * ease
      st.vz += (wz - st.vz) * ease
      // Balance: the roof's sway pulls sideways, fading out at the edge.
      if (roof) {
        const B = RIDE.balance
        const roll = c.body.rotation.z
        const ax = 9.8 * Math.sin(roll) * B.gain * (c.def.sway >= 1 ? B.coach : B.other)
        const g = st.ground
        const toEdge = ax > 0 ? g.x1 - st.x : st.x - g.x0
        st.vx += ax * clamp(toEdge / B.edge, 0, 1) * dt
      }
    } else {
      // Air steering toward the stick (as one vector).
      const dx = wx - st.vx
      const dz = wz - st.vz
      const d = Math.hypot(dx, dz)
      const m = RIDE.airAccel * dt
      if (d > m && len > 0.05) {
        st.vx += (dx / d) * m
        st.vz += (dz / d) * m
      } else if (len > 0.05) {
        st.vx = wx
        st.vz = wz
      }
    }

    // Through a coach door: a gentle pull to the middle of the opening.
    for (const dr of deck.doors) {
      if (Math.abs(st.z - dr.z) < 0.9 && Math.abs(st.x) < 0.75 && st.y < 2 && Math.abs(st.vz) > 0.4) st.x -= st.x * Math.min(1, RIDE.doorAssist * dt)
    }

    // Ladders: walking into the foot of one (or off the roof end at its top) grabs it.
    const lh = nearLadder()
    if (lh && len > 0.4) {
      const e = lh.ladder.e
      const into = (lh.top ? wz * e : -wz * e) / (speed * Math.min(1, len) || 1)
      const past = lh.top ? (st.z - lh.ladder.exitZ) * e > 0.05 : true
      st.autoGrab = into > 0.7 && past ? st.autoGrab + dt : 0
      if (st.autoGrab > L.autoGrab) {
        st.autoGrab = 0
        grab(lh.ladder, lh.top)
        return
      }
    } else st.autoGrab = 0

    // Jump (buffered, with coyote time).
    if (inputState.jump) {
      st.jumpQueued = RIDE.jumpBuffer
      inputState.jump = false
    }
    st.sinceGrounded = st.grounded ? 0 : st.sinceGrounded + dt
    jumped = false
    if (st.jumpQueued > 0 && st.sinceGrounded <= RIDE.coyoteTime && !cab) {
      st.vy = RIDE.jumpSpeed * (st.ducking ? 0.8 : 1)
      st.jumpQueued = 0
      st.sinceGrounded = RIDE.coyoteTime + 1
      st.grounded = false
      jumped = true
    }
    st.jumpQueued = Math.max(0, st.jumpQueued - dt)

    // Horizontal, against the deck.
    const step = st.grounded ? RIDE.stepUp : st.vy <= 0 ? 0.15 : 0.02
    moveAxis(boxes, st.vx * dt, 0, height, step)
    moveAxis(boxes, 0, st.vz * dt, height, step)

    // Vertical.
    if (st.grounded) {
      groundUnder(deck, st.x, st.z, rg, st.y + RIDE.stepUp, out)
      if (out.y > FAR && out.y >= st.y - RIDE.snapDown) {
        const dy = out.y - st.y
        if (Math.abs(dy) > 0.02) st.eyeLag -= dy // the eye eases over the step
        st.y = out.y
        st.vy = 0
        st.ground = out.box
      } else {
        st.grounded = false
        st.ground = null
      }
    }
    if (!st.grounded) {
      const vyBefore = st.vy
      st.vy += RIDE.gravity * dt
      let ny = st.y + st.vy * dt
      if (st.vy > 0) {
        // Ceiling.
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i]
          if (st.x + r * 0.9 <= b.x0 || st.x - r * 0.9 >= b.x1 || st.z + r * 0.9 <= b.z0 || st.z - r * 0.9 >= b.z1) continue
          if (b.y0 >= st.y + height - 0.02 && b.y0 < ny + height) {
            ny = b.y0 - height
            st.vy = 0
          }
        }
      } else {
        groundUnder(deck, st.x, st.z, rg, st.y + 0.15, out)
        if (out.y > FAR && ny <= out.y) {
          player.landImpact = Math.max(0, -Math.min(vyBefore, st.vy))
          const dy = out.y - ny
          ny = out.y
          if (dy > 0.02) st.eyeLag -= Math.min(0.15, dy)
          st.vy = 0
          st.grounded = true
          st.ground = out.box
          st.sinceGrounded = 0
        }
      }
      st.y = ny
    }

    // Hand-over across a coupling (the middle of the gap).
    const half = train.coupling / 2
    // (a coupling the uncoupler has opened is no way across: Phase 15)
    if (st.z > c.def.back + half && st.ci < cars.length - 1 && !cars[st.ci + 1].detached) transfer(st.ci + 1)
    else if (st.z < c.def.front - half && st.ci > 0 && !c.detached) transfer(st.ci - 1)

    // Off the train: clear of the sides, or below every floor.
    const cc = car()
    if (!st.grounded && (Math.abs(st.x) > cc.def.box.hw + PLAYER_DIMS.radius + 0.1 || st.y < RIDE.fallY)) fallOff()
  }

  function ceilingWithin(boxes, height) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i]
      if (st.x + r <= b.x0 || st.x - r >= b.x1 || st.z + r <= b.z0 || st.z - r >= b.z1) continue
      if (b.y0 >= st.y + heightNow() - 0.05 && b.y0 < st.y + height) return true
    }
    return false
  }

  function ladderTick(dt) {
    const ld = st.ladder
    const H = ld.y1 - ld.y0
    if (inputState.jump) {
      inputState.jump = false
      letGo(2.5)
      return
    }
    const climb = clamp(inputState.move.z, -1, 1)
    st.lh += climb * L.speed * dt
    st.x = ld.x
    st.z = standZ(ld)
    if (st.lh >= H) {
      st.lh = H
      st.y = ld.y0 + H
      startAnim('top', L.topTime, ld.exitX, ld.y1, ld.exitZ, 0.25)
      return
    }
    if (st.lh <= 0 && climb < 0) {
      st.lh = 0
      st.y = ld.y0
      st.mode = 'walk'
      st.grounded = true
      st.ladder = null
      return
    }
    st.lh = Math.max(0, st.lh)
    st.y = ld.y0 + st.lh
    const k = Math.floor(st.lh / L.rung)
    if (k !== st.rung) {
      st.rung = k
      sfx.play('rung', toWorld(st.ci, ld.x, ld.y0 + st.lh + 1.25, ld.face + ld.e * 0.1, wp), { rate: climb < 0 ? 0.92 : 1 })
    }
  }

  function climbTick(dt) {
    const a = st.anim
    a.t = Math.min(1, a.t + dt / a.dur)
    const e = smooth(a.t)
    const lift = Math.sin(a.t * Math.PI) * a.lift
    st.x = a.from.x + (a.to.x - a.from.x) * e
    st.z = a.from.z + (a.to.z - a.from.z) * e
    if (a.kind === 'leave') st.y = a.from.y + (a.to.y - a.from.y) * e * e + lift
    else st.y = a.from.y + (a.to.y - a.from.y) * e + lift
    if (a.t < 1) return
    switch (a.kind) {
      case 'board':
      case 'top':
        st.mode = 'walk'
        st.grounded = true
        st.y = a.to.y
        st.ladder = a.kind === 'top' ? null : st.ladder
        if (a.kind === 'top') sfx.play('step_metal', toWorld(st.ci, st.x, st.y, st.z, wp))
        break
      case 'mount':
      case 'mountTop':
        st.mode = 'ladder'
        st.lh = st.y - st.ladder.y0
        st.rung = Math.floor(st.lh / L.rung)
        sfx.play('rung', toWorld(st.ci, st.x, st.y + 1.2, st.z, wp), { rate: 0.9 })
        break
      case 'leave':
        finishLeave()
        break
    }
  }

  function tick(dt) {
    const action = st.pending
    st.pending = null
    if (action === 'action') runAction()
    else if (action && action.kind === 'board') board(action.ci, action.step, action.time, action.lift)
    if (st.knockT > 0) st.knockT = Math.max(0, st.knockT - dt)
    if (st.mode === 'off') {
      // The world controller owns the player; keep ducking in step with the keys.
      return
    }
    st.px = st.x
    st.py = st.y
    st.pz = st.z
    if (st.mode === 'walk') walkTick(dt)
    else if (st.mode === 'ladder') ladderTick(dt)
    else if (st.mode === 'climb') climbTick(dt)
    if (st.mode === 'off') return

    // Into the world: the body for queries, the player's state for camera, sound and HUD.
    const c = car()
    toWorld(st.ci, st.x, st.y, st.z, wp)
    wpPrev.set(player.position.x, player.position.y, player.position.z)
    setRidingPose(wp.x, wp.y, wp.z, wpPrev.x, wpPrev.y, wpPrev.z)
    const cy = Math.cos(c.yaw)
    const sy = Math.sin(c.yaw)
    player.velocity.x = st.vx * cy + st.vz * sy
    player.velocity.z = -st.vx * sy + st.vz * cy
    player.velocity.y = st.vy
    player.grounded = st.mode === 'walk' ? st.grounded : st.mode === 'ladder'
    player.facing = getYaw() + Math.PI
    player.surface = st.ground?.mat ?? 'metal'
    player.onRoof = (st.mode === 'walk' && !!st.ground?.roof) || (st.mode !== 'walk' && st.y > 2.4)
    player.climbing = st.mode === 'ladder' || (st.mode === 'climb' && st.anim.kind !== 'board' && st.anim.kind !== 'leave')
    player.carry.x = -sy * train.speed
    player.carry.z = -cy * train.speed
  }
  onTick(tick)

  // --- Frame update ---
  let lastYaw = null
  let viewCar = -1
  let time = 0
  let promptKey = ''

  function placeHands(dt, c) {
    const ld = st.ladder
    const show = !!ld && (st.mode === 'ladder' || (st.mode === 'climb' && st.anim.kind !== 'top'))
    hands.visible = show
    if (!show) return
    const lh = st.y - ld.y0
    const top = Math.floor((lh + 1.9) / L.rung) // hands grip around eye height, where they are seen
    for (let i = 0; i < 2; i++) {
      const kk = (top & 1) === i ? top : top - 1
      const target = ld.y0 + Math.min(kk * L.rung, ld.y1 - ld.y0 + 0.45)
      handY[i] += (target - handY[i]) * (1 - Math.exp(-14 * dt))
      handL.makeTranslation(ld.x + (i ? 0.2 : -0.2), handY[i] + 0.02, ld.face + ld.e * 0.12)
      handM.multiplyMatrices(c.body.matrixWorld, handL)
      hands.setMatrixAt(i, handM)
    }
    hands.instanceMatrix.needsUpdate = true
  }

  function update(dt) {
    time += dt
    for (const c of cars) c.root.updateMatrixWorld(true)
    const riding = st.mode !== 'off' && player.riding

    // Ducking off the train too (eye height, slower walk).
    if (!riding) {
      const want = isHeld('KeyC') || inputState.duck
      if (want !== st.ducking) {
        st.ducking = want
        sfx.play('rustle', null, { rate: want ? 1 : 1.15 })
      }
      st.duck += ((st.ducking ? 1 : 0) - st.duck) * (1 - Math.exp(-RIDE.duckEase * dt))
    }
    player.ducking = st.ducking
    player.dims.height = heightNow()

    if (riding) {
      const c = car()
      // Drawn position: interpolated in car space, placed by the swaying body.
      lp.set(st.px + (st.x - st.px) * alpha, st.py + (st.y - st.py) * alpha, st.pz + (st.z - st.pz) * alpha).applyMatrix4(c.body.matrixWorld)
      player.renderPosition.x = lp.x
      player.renderPosition.y = lp.y
      player.renderPosition.z = lp.z
      // The view turns with the car underfoot.
      if (viewCar !== st.ci) lastYaw = null
      viewCar = st.ci
      if (lastYaw !== null) {
        let d = c.yaw - lastYaw
        if (d > Math.PI) d -= TAU
        if (d < -Math.PI) d += TAU
        addYaw(d)
      }
      lastYaw = c.yaw
      // Feel: the body's sway rolls the view (more on roofs, with wind buffeting at speed).
      const F = RIDE.feel
      const onRoof = player.onRoof
      const speedK = Math.min(1, Math.abs(train.speed) / 20)
      const buffet = onRoof ? F.buffet * speedK * (Math.sin(time * 7.3) * 0.6 + Math.sin(time * 13.1 + 1.3) * 0.4) : 0
      feel.roll = c.body.rotation.z * (onRoof ? F.roofRoll : F.roll) + buffet
      st.eyeLag *= Math.exp(-RIDE.feel.stepEase * dt)
      feel.offsetY = st.eyeLag
      if (st.mode === 'ladder') {
        const ph = st.lh / L.rung
        feel.bobY = -F.ladderBob * (1 - Math.cos(ph * TAU)) * 0.5
        feel.bobX = F.ladderBob * 0.4 * Math.sin(ph * Math.PI)
      } else {
        // Phase 17: standing at a cab window the view leans out toward it (up to 0.4 m past the wall line, eased) so the track
        // ahead is seen past the boiler. Visual only: the body and its collisions stay inside.
        const want = inCab() && Math.abs(st.x) > 0.85 ? Math.sign(st.x) * Math.min(0.4, (Math.abs(st.x) - 0.85) * 1.6) : 0
        st.lean += (want - st.lean) * (1 - Math.exp(-8 * dt))
        feel.bobX = st.lean
      }
      placeHands(dt, c)
    } else {
      lastYaw = null
      viewCar = -1
      feel.roll = 0
      feel.offsetY = 0
      st.lean = 0
      feel.bobX = 0
      hands.visible = false
    }
    doors.update(dt, riding ? st.ci : -1, st.x, st.y, st.z)

    // Prompt (desktop) and the touch context button.
    let key = ''
    if (!riding) {
      const n = nearestStep()
      if (n) key = n.step.cab ? 'cab' : 'board'
    } else if (st.mode === 'ladder') key = 'ladder'
    else if (st.mode === 'walk' && st.grounded) {
      const lh = nearLadder()
      if (lh && facingLadder(lh)) key = 'climb'
      else if (!inCab() && platformStep()) key = 'stepoff'
    }
    if (key !== promptKey) {
      promptKey = key
      const P = PROMPTS[key]
      hud.setPrompt(P ? P[0] : null, P ? P[1] : '')
    }
  }

  return {
    update,
    action,
    doors,
    leave: () => (inCab() ? action() : null),
    onFall: (fn) => fallListeners.push(fn),
    // Is the context button / prompt already used by a step, ladder or the cab?
    get prompting() {
      return promptKey !== ''
    },
    setExtraAction: (fn) => {
      extraAction = fn
    },
    // Knocked about on the train: a car-space impulse (m/s) and a hop; the footing stays loose for `time`.
    knock(vx, vz, up, time) {
      if (st.mode !== 'walk') return false
      const kk = 1 + ice * (HAZARDS.ice.shove - 1) // a shove carries further on ice (Phase 16c)
      st.vx += vx * kk
      st.vz += vz * kk
      st.vy = Math.max(st.vy, up)
      st.grounded = false
      st.sinceGrounded = RIDE.coyoteTime + 1
      st.knockT = time
      st.lastFall = 'shove'
      st.ladder = null
      return true
    },
    throwOff,
    // Snow: 0..1 how icy the roofs are (looser footing, longer shoves).
    setIce(k) {
      ice = k
    },
    // A scripted climb aboard from where the player is (rope, a horse): runs in the next tick.
    boardAt(ci, step, time, lift) {
      st.pending = { kind: 'board', ci, step, time, lift }
    },
    // The step of car ci nearest to a world point (render space), or null: { step, d }.
    stepNear(ci, x, z, out = { step: null, d: 0 }) {
      out.step = null
      let best = 1e9
      for (const s of deckOf(ci).steps) {
        if (s.cab) continue
        stepTmp.set(s.x, s.y, s.z).applyMatrix4(cars[ci].root.matrixWorld)
        const d = Math.hypot(stepTmp.x - x, stepTmp.z - z)
        if (d < best) {
          best = d
          out.step = s
          out.d = d
        }
      }
      return out
    },
    // The rider's footing: on a car roof, or on a coach end platform (outside the coach body).
    get exposed() {
      if (st.mode === 'off' || !player.riding) return false
      return !!player.onRoof || Math.abs(st.z - car().def.box.z) > 5.9 || st.ci < 2
    },
    get inCab() {
      return inCab()
    },
    get boardingCab() {
      return st.mode === 'climb' && st.anim.kind === 'board' && !!st.anim.step?.cab
    },
    get carIndex() {
      return st.ci
    },
    get x() {
      return st.x
    },
    get y() {
      return st.y
    },
    get z() {
      return st.z
    },
    get mode() {
      return st.mode
    },
    // Dev: the raw rider state (car space).
    get state() {
      return st
    },
    // Dev: put the rider on car i at car-space (x, y, z), standing.
    placeOnCar(i, x, y, z) {
      if (!player.riding) {
        player.riding = true
        player.velocity.x = player.velocity.y = player.velocity.z = 0
      }
      st.ci = i
      st.x = st.px = x
      st.y = st.py = y
      st.z = st.pz = z
      st.vx = st.vy = st.vz = 0
      st.mode = 'walk'
      st.grounded = false
      st.ground = null
      lastYaw = null
    },
  }
}

const PROMPTS = {
  cab: ['Press <kbd>F</kbd> to climb into the cab', 'CLIMB IN'],
  board: ['Press <kbd>F</kbd> to climb aboard', 'BOARD'],
  climb: ['Press <kbd>F</kbd> or walk into the ladder to climb', 'CLIMB'],
  ladder: ['<kbd>W</kbd> <kbd>S</kbd> climb &nbsp;<kbd>F</kbd> let go &nbsp;<kbd>Space</kbd> jump off', 'LET GO'],
  stepoff: ['Press <kbd>F</kbd> to step off the train', 'STEP OFF'],
}
