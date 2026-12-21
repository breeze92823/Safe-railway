import { Vector3 } from 'three'
import { CAMERA, FALL, LASSO, STATION } from '../config.js'
import { vibrate } from '../audio/engineAudio.js'
import * as bloxity from '../bloxity.js'
import { hideDeathUi, setDeathUiVisible, showDeathUi } from './deathUi.js'
import { addYaw, feel, getYaw, kickDip } from '../camera.js'
import { inputState, setStunned } from '../input.js'
import { player, resetPlayer, setCarriedPose } from '../player.js'

// Falling off and getting back on (Phase 8). Never a game over.
//
//   fall   riding.js hands you to the ground (a roof edge, a missed jump, a shove, zero
//          health on a roof or platform): the view tumbles, you roll to a stop in the dust
//          and the train pulls away; a loose horse is called to stand near you.
//   ground on your feet beside the line, lasso out. Three ways back:
//            1. rope the rear rail or a coach handle (drag, then mash to climb aboard)
//            2. catch a loose horse (rope it in or walk up), mount, gallop after the train,
//               and jump to the coach steps when alongside
//            3. the steps, while the train is slow (riding.js, as before)
//   drag   the rope reels you in through the dust behind the last car; then mash.
//   ride   on a horse: the stick steers it (relative to the view), RUN bursts.
//   lost   too far behind (FALL.lost): fade out, respawn at the next station (no fine yet:
//          if one ever appears it is in Wins/money only, never Gems/Robux).
// While you are carried (dragged, mashing, riding) player.mounted is set, so the ground
// controller (player.js) leaves you alone; this module places you every frame.

const TAU = Math.PI * 2
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

export function createRecover({ camera, riding, train, terrain, stations, riders, lasso, hud, ui, sfx, particles, quality, combat, groundAt, run }) {
  const st = {
    mode: 'none', // none | fall | rise | ground | drag | mash | ride | lost
    t: 0,
    sinceFall: 0, // s since leaving the train
    airborne: false,
    skidT: 0,
    hinted: false,
    anchor: null, // the grab being climbed to
    mash: 0,
    mashT: 0,
    horse: null,
    near: null, // loose horse in reach (prompt)
    jumpStep: { step: null, d: 0 },
    jumpCi: -1,
    near2: { step: null, d: 0 },
    promptOn: '',
    lostT: 0,
    drag0: 0,
    dragT: 0,
    gallopBuzz: 0,
    spawnT: -1,
  }
  const v = new Vector3()
  const w = new Vector3()
  const a = new Vector3()
  const touch = () => document.body.classList.contains('touch-ui')

  const carried = () => st.mode === 'drag' || st.mode === 'mash' || st.mode === 'ride'
  lasso.setBlocker(() => carried() || st.mode === 'lost' || st.mode === 'fall' || st.mode === 'rise')

  // --- Falling ---
  function onFall(cause, high) {
    st.mode = 'fall'
    st.t = 0
    st.sinceFall = 0
    st.skidT = 0
    st.airborne = true
    st.hinted = false
    st.spawnT = 1.2
    setStunned(true)
    player.friction = FALL.friction
    if (lasso.selected) lasso.setSelected(false)
    lasso.release(false)
    vibrate(...FALL.shake)
    kickDip(8)
    hud.banner(cause === 'shove' ? 'Shoved off!' : 'Fell off the train!', 'Roll with it... the train is pulling away', 'bad', 2.4)
    void high
  }
  riding.onFall(onFall)

  function finishFall() {
    st.mode = 'rise'
    st.t = 0
    setStunned(false)
    player.friction = 0
  }
  function standUp() {
    st.mode = 'ground'
    st.t = 0
    if (!st.hinted) {
      st.hinted = true
      hud.banner('Get back aboard!', touch() ? 'LASSO the rear rail or a loose horse, or run to the steps' : 'Swing the lasso at the rear rail or a loose horse (hold click, let go): or run to the steps', '', 4.5)
      lasso.setSelected(true)
    }
  }

  // --- Ropes caught (lasso.js) ---
  const gp = new Vector3()
  function ropeRail(g) {
    if (player.riding) return
    st.mode = 'drag'
    st.t = 0
    st.anchor = g
    st.mash = 0
    st.dragT = 0
    player.mounted = true
    player.friction = 0
    setStunned(true)
    if (lasso.selected) lasso.setSelected(false)
    grabPos(gp)
    st.drag0 = Math.hypot(gp.x - player.position.x, gp.z - player.position.z)
    hud.banner('Hold on!', 'The rope pulls you after the train', 'good', 2)
  }
  function grabPos(out) {
    return out.set(st.anchor.x, st.anchor.y, st.anchor.z).applyMatrix4(train.cars[st.anchor.ci].body.matrixWorld)
  }
  lasso.setHandlers({ rail: ropeRail })
  // A crew mate roped you (Phase 13d, the room confirmed it): the rope reels you to the rear rail as if you had caught it
  // yourself, then you mash to climb. Only when you are lying beside the line.
  function haul() {
    if (st.mode !== 'ground' && st.mode !== 'rise') return false
    const g = lasso.rearGrab()
    if (!g) return false
    ropeRail(g)
    return true
  }

  // The spot behind the anchor where the rope holds you: its car's back axis.
  function standoffPoint(out) {
    const c = train.cars[st.anchor.ci]
    grabPos(out)
    const bx = Math.sin(c.yaw)
    const bz = Math.cos(c.yaw)
    out.x += bx * LASSO.drag.standoff
    out.z += bz * LASSO.drag.standoff
    out.y = Math.max(terrain.heightAt(out.x, out.z), groundAt(out.x, out.z)) + 0.05
    return out
  }

  // --- The mash ---
  function mash() {
    if (st.mode !== 'mash') return
    st.mash = Math.min(1, st.mash + LASSO.mash.gain)
    sfx.play('mash', null, { rate: 0.9 + st.mash * 0.4 })
    vibrate(8)
    feel.offsetY = -0.06 // each pull jolts the view
  }
  window.addEventListener('keydown', (e) => {
    if (e.repeat || st.mode !== 'mash') return
    if (e.code === 'KeyF' || e.code === 'KeyE' || e.code === 'Space') mash()
  })

  function climbAboard() {
    const c = train.cars[st.anchor.ci]
    const far = riding.stepNear(st.anchor.ci, player.position.x, player.position.z)
    const step = far.step
    st.mode = 'none'
    ui.setMash(false)
    lasso.release(true)
    // Let the controller have you back for the climb's first tick.
    player.mounted = false
    player.velocity.x = player.velocity.y = player.velocity.z = 0
    player.grounded = true
    setStunned(false)
    feel.offsetY = 0
    if (step) {
      riding.boardAt(st.anchor.ci, step, 0.9, 1.1)
      hud.banner('Back aboard!', '', 'good', 1.6)
      vibrate(30, 20, 40)
    }
    sfx.play('ropeSnap', c.root.position, { gain: 0.5 })
  }
  function slip() {
    st.mode = 'ground'
    st.t = 0
    ui.setMash(false)
    lasso.release(true)
    player.mounted = false
    player.velocity.x = player.velocity.y = player.velocity.z = 0
    setStunned(false)
    feel.offsetY = 0
    hud.banner('The rope slipped!', 'Throw again', 'bad', 1.6)
    vibrate(60, 40, 90)
    lasso.setSelected(true)
  }

  // --- Horses ---
  function nearHorse() {
    if (st.mode !== 'ground' && st.mode !== 'none') return null
    if (player.riding || player.mounted || combat.down) return null
    return riders.nearestHorse(player.position.x, player.position.z, FALL.ride.mount)
  }
  function mountHorse(h) {
    if (!riders.mount(h)) return
    st.mode = 'ride'
    st.t = 0
    st.horse = h
    player.mounted = true
    player.friction = 0
    player.grounded = true
    lasso.release(false)
    if (lasso.selected) lasso.setSelected(false)
    hud.banner('Yeehaw!', touch() ? 'Stick steers the horse. RUN to gallop. JUMP at the steps.' : 'WASD steers it where you look. Shift gallops. Space jumps aboard at the steps.', 'good', 3.4)
    sfx.play('ropeCreak', null, { gain: 0.4, rate: 1.4 })
  }
  function dismount(toTrain = false) {
    const h = st.horse
    st.horse = null
    st.mode = 'ground'
    st.t = 0
    ui.setMash(false)
    sfx.rush(0)
    if (h) {
      const px = h.x + Math.cos(h.hd) * 1.6
      const pz = h.z + Math.sin(h.hd) * 1.6
      if (!toTrain) {
        riders.dismount(h)
        resetPlayer({ x: px, y: terrain.heightAt(px, pz) + 0.1, z: pz }, getYaw() + Math.PI)
      } else riders.dismount(h)
    }
    player.mounted = false
    feel.roll = 0
    feel.bobY = 0
  }

  // The context button / F off the train with no step near.
  function extra() {
    if (st.mode === 'mash' || st.mode === 'drag') return mash()
    if (st.mode === 'ride') return dismount()
    const h = nearHorse()
    if (h) mountHorse(h)
  }
  riding.setExtraAction(extra)

  function setPrompt(kind) {
    if (st.promptOn === kind) return
    if (!kind && riding.prompting) {
      st.promptOn = ''
      return
    }
    st.promptOn = kind
    if (kind === 'mount') hud.setPrompt('Press <kbd>F</kbd> to mount the horse', 'MOUNT')
    else if (kind === 'jump') hud.setPrompt('Press <kbd>Space</kbd> to jump aboard (or <kbd>F</kbd> to get off)', 'GET OFF')
    else if (kind === 'off') hud.setPrompt('Press <kbd>F</kbd> to get off the horse', 'GET OFF')
    else hud.setPrompt(null)
  }

  // --- Lost: fade, respawn at the next station ---
  // Boxity's death screen: its ads and countdown run while the "Left behind" card shows; the player respawns only when
  // Boxity says so (the countdown is over), or watches a revive video (no fine). Without Boxity: at once, as before.
  function openDeath() {
    st.respawnGo = false
    st.revived = false
    const handle = bloxity.deathBegin()
    if (!handle) {
      st.respawnGo = true
      return
    }
    bloxity.canRevive().then((canRevive) => {
      if (st.mode !== 'lost') return
      showDeathUi({
        handle,
        text: 'You fell off the train.',
        canRevive,
        onRespawn: () => {
          if (bloxity.deathRespawn()) {
            hideDeathUi()
            st.respawnGo = true
          }
        },
        onRevive: async () => {
          setDeathUiVisible(false)
          const ok = await bloxity.watchRevive()
          if (st.mode !== 'lost') return
          if (ok) {
            hideDeathUi()
            st.revived = true
            st.respawnGo = true
          } else setDeathUiVisible(true)
        },
      })
    })
  }
  function lose() {
    st.mode = 'lost'
    st.t = 0
    openDeath()
    ui.setFade(true)
    setStunned(true)
    lasso.release(false)
    if (lasso.selected) lasso.setSelected(false)
    if (st.horse) {
      riders.dismount(st.horse)
      st.horse = null
    }
    player.mounted = false
    sfx.rush(0)
    sfx.scrape(0)
  }
  function toStation() {
    const sta = stations.current
    const P = STATION.platform
    const u = P.u0 + 9
    const vv = (P.v0 + P.v1) / 2
    stations.toRender(sta, u, vv, P.top, v)
    stations.toRender(sta, u, 0, 0, w)
    terrain.ensureAround(v.x, v.z)
    resetPlayer({ x: v.x, y: v.y + 0.1, z: v.z }, 0)
    addYaw(Math.atan2(-(w.x - v.x), -(w.z - v.z)) - getYaw())
    setStunned(false)
    player.friction = 0
    st.mode = 'none'
    stations.setForceVisible(true)
    lasso.release(false)
    const fine = st.revived ? 0 : run?.leftBehind() ?? 0
    hud.banner('Left behind', `${st.revived ? 'Revived' : 'Respawned'} at ${sta.name}. The train will be along${fine ? `. Fine: $${fine}` : ''}`, 'bad', 3.4)
    ui.setFade(false)
  }

  function reset() {
    if (st.mode === 'lost') {
      bloxity.deathHide() // Boxity's menu Reset Character is instant: close the death screen without a countdown
      hideDeathUi()
    }
    stations.setForceVisible(false)
    if (st.mode === 'lost') ui.setFade(false)
    if (st.horse) riders.dismount(st.horse)
    st.horse = null
    st.mode = 'none'
    player.mounted = false
    player.friction = 0
    setStunned(false)
    ui.setMash(false)
    sfx.scrape(0)
    sfx.rush(0)
    lasso.release(false)
  }

  // Behind the last car, by how much (m); Infinity when the train is gone.
  function behind() {
    const last = train.cars[train.tailIndex].root.position
    return Math.hypot(last.x - player.position.x, last.z - player.position.z)
  }

  // --- Frame update (after riders.update, before the camera) ---
  let dustT = 0
  function update(dt) {
    if (player.riding) {
      stations.setForceVisible(false)
      if (st.mode !== 'none') reset()
      setPrompt('')
      ui.setMash(false)
      return
    }
    st.t += dt
    const speed = Math.hypot(player.velocity.x, player.velocity.z)

    switch (st.mode) {
      case 'fall': {
        st.sinceFall += dt
        if (st.spawnT > 0 && (st.spawnT -= dt) <= 0) {
          if (!riders.callBack(player.position.x, player.position.z)) riders.spawnStray(player.position.x, player.position.z)
        }
        // Skid: scrape and dust while sliding, the thump when landing.
        if (player.grounded) {
          if (st.airborne) {
            st.airborne = false
            vibrate(...FALL.shake)
            kickDip(10)
            sfx.play('ragThud', player.renderPosition, { gain: 1 })
            burst(player.renderPosition, 6)
          }
          st.skidT -= dt
          if (speed > 1.5 && st.skidT <= 0) {
            st.skidT = 0.26
            sfx.play('scrape', player.renderPosition, { gain: clamp(speed / 7, 0.3, 1) })
            burst(player.renderPosition, 2)
          }
        }
        if (st.t > FALL.roll.time && player.grounded && speed < 1.4) finishFall()
        else if (st.t > FALL.roll.time + 3) finishFall()
        break
      }
      case 'rise':
        if (st.t > FALL.rise) standUp()
        break
      case 'ground':
      case 'none':
        if (st.mode === 'ground') {
          st.sinceFall += dt
          const d = behind()
          const rolling = Math.abs(train.speed) > 3
          if ((rolling && d > FALL.lost.dist) || (rolling && st.sinceFall > FALL.lost.time) || st.sinceFall > FALL.lost.time * 3) lose()
        }
        {
          const h = nearHorse()
          st.near = h
          setPrompt(h ? 'mount' : '')
        }
        break
      case 'drag':
        dragTick(dt)
        break
      case 'mash':
        mashTick(dt)
        break
      case 'ride':
        rideTick(dt, speed)
        break
      case 'lost':
        if (st.t > FALL.lost.fade && st.respawnGo) toStation()
        break
    }
    // Mash / drag meter.
    if (st.mode === 'mash') ui.setMash(true, st.mash, touch() ? 'TAP FAST!' : 'MASH F / SPACE!')
    else if (st.mode === 'drag') ui.setMash(true, st.mash, 'Hold on...')
    else ui.setMash(false)
    void dustT
  }

  function burst(p, n) {
    const k = quality() < 0.2 ? Math.ceil(n / 2) : n
    for (let i = 0; i < k; i++) particles.emit('dust', p.x + (Math.random() - 0.5) * 0.8, p.y + 0.1, p.z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 2 - player.velocity.x * 0.2, 0.6 + Math.random() * 0.8, (Math.random() - 0.5) * 2 - player.velocity.z * 0.2, 0.7)
  }

  // Reeled in behind the last car: dragged along the ground.
  const tv = { x: 0, z: 0 }
  function place(x, y, z, vx, vz) {
    setCarriedPose(x, y, z)
    player.renderPosition.x = x
    player.renderPosition.y = y
    player.renderPosition.z = z
    player.velocity.x = vx
    player.velocity.z = vz
    player.velocity.y = 0
    player.grounded = false
    player.ducking = false
  }
  function towVelocity() {
    // The anchor car's ground velocity.
    const c = train.cars[st.anchor.ci]
    tv.x = -Math.sin(c.yaw) * train.speed
    tv.z = -Math.cos(c.yaw) * train.speed
    return tv
  }
  function dragTick(dt) {
    st.dragT += dt
    standoffPoint(v)
    towVelocity()
    const px = player.position.x
    const pz = player.position.z
    const dx = v.x - px
    const dz = v.z - pz
    const d = Math.hypot(dx, dz)
    // Closing speed ramps up as the rope takes the strain.
    const close = LASSO.drag.closing * smooth(st.dragT / 0.5)
    const step = Math.min(d, close * dt)
    const nx = px + tv.x * dt + (d > 1e-3 ? (dx / d) * step : 0)
    const nz = pz + tv.z * dt + (d > 1e-3 ? (dz / d) * step : 0)
    const gy = Math.max(terrain.heightAt(nx, nz), groundAt(nx, nz)) + 0.05
    place(nx, gy, nz, tv.x + (d > 1e-3 ? (dx / d) * close : 0), tv.z + (d > 1e-3 ? (dz / d) * close : 0))
    // Feel: scrape, dust kicked up, a juddering view, buzz.
    sfx.scrape(clamp(d / 6 + 0.35, 0.35, 1), 0.9 + Math.min(0.4, (Math.abs(train.speed) + close) / 80))
    if (Math.random() < dt * 40) burst(player.renderPosition, 1)
    if (Math.random() < dt * 5) vibrate(12)
    // Turn the view toward the train.
    const to = Math.atan2(-(v.x - nx), -(v.z - nz))
    let dy = to - getYaw()
    dy = Math.atan2(Math.sin(dy), Math.cos(dy))
    addYaw(dy * Math.min(1, dt * 3))
    if (d < 0.7 && st.dragT > 0.6) {
      st.mode = 'mash'
      st.t = 0
      st.mash = LASSO.mash.start
      st.mashT = 0
      sfx.play('ropeSnap', player.renderPosition, { gain: 0.6 })
      vibrate(30, 20, 40)
    }
  }
  function mashTick(dt) {
    st.mashT += dt
    if (st.mash >= 0.999) return climbAboard()
    st.mash = Math.max(0, st.mash - LASSO.mash.decay * dt)
    feel.offsetY *= Math.exp(-14 * dt)
    standoffPoint(v)
    towVelocity()
    // Held on the end of the rope right behind the platform, bouncing in the dust.
    const bounce = Math.sin(st.mashT * 19) * 0.05
    place(v.x, v.y + bounce, v.z, tv.x, tv.z)
    sfx.scrape(0.8, 1)
    if (Math.random() < dt * 30) burst(player.renderPosition, 1)
    if (st.mash >= 1) climbAboard()
    else if (st.mashT > LASSO.mash.time || (st.mash <= 0 && st.mashT > 2.2)) slip()
  }

  // --- On a horse ---
  const yawF = new Vector3()
  function rideTick(dt, speed) {
    const h = st.horse
    if (!h?.alive || !h.ridden) return dismount()
    // The stick, in the view's frame -> a world direction for the horse.
    const yaw = getYaw()
    const mx = inputState.move.x
    const mz = inputState.move.z
    h.input.x = mx
    h.input.z = mz
    h.input.burst = inputState.sprint
    h.goal.x = -Math.sin(yaw) * mz + Math.cos(yaw) * mx
    h.goal.z = -Math.cos(yaw) * mz - Math.sin(yaw) * mx
    riders.saddlePos(h, yawF)
    const F = FALL.ride
    place(yawF.x, yawF.y - 0.05, yawF.z, Math.sin(h.hd) * h.sp, -Math.cos(h.hd) * h.sp)
    player.grounded = true
    player.dims.height = F.eye / CAMERA.eyeHeight
    // Feel: a gallop bounce, a lean into turns, wind rush.
    const gal = h.pose.gallop + h.pose.canter * 0.5
    feel.bobY = -Math.abs(Math.sin(h.pose.phase * TAU)) * 0.07 * gal
    feel.bobX = Math.sin(h.pose.phase * TAU) * 0.025 * gal
    feel.roll = clamp(-h.pose.turn * 0.07, -0.1, 0.1)
    sfx.rush(clamp(h.sp / F.burst, 0, 1) * 0.9, 0.8 + h.sp * 0.02)
    st.gallopBuzz -= dt
    if (h.sp > 8 && st.gallopBuzz <= 0) {
      st.gallopBuzz = 0.7
      vibrate(6)
    }
    if (h.sp > 6 && Math.random() < dt * 12) burst(yawF.set(h.x - Math.sin(h.hd) * 1.6, h.y, h.z + Math.cos(h.hd) * 1.6), 1)
    // Alongside a coach step: jump aboard.
    st.jumpCi = -1
    st.jumpStep.step = null
    if (h.sp < 3 || Math.abs(train.speed) > 0.1) {
      let best = F.jumpRange
      for (const ci of [2, 3]) {
        riding.stepNear(ci, h.x, h.z, st.near2)
        if (st.near2.step && st.near2.d < best) {
          best = st.near2.d
          st.jumpCi = ci
          st.jumpStep.step = st.near2.step
          st.jumpStep.d = st.near2.d
        }
      }
    }
    if (st.jumpStep.step) {
      setPrompt('jump')
      if (inputState.jump) {
        inputState.jump = false
        leapAboard(h)
      }
    } else setPrompt(h.sp < 2 ? 'off' : '')
    inputState.jump = false
  }

  function leapAboard(h) {
    const ci = st.jumpCi
    const step = st.jumpStep.step
    st.mode = 'none'
    sfx.rush(0)
    riders.dismount(h)
    st.horse = null
    player.mounted = false
    player.velocity.x = player.velocity.y = player.velocity.z = 0
    player.grounded = true
    feel.roll = 0
    feel.bobY = feel.bobX = 0
    setPrompt('')
    riding.boardAt(ci, step, 0.75, 1.5)
    hud.banner('Jumped aboard!', '', 'good', 1.6)
    vibrate(30, 20, 40)
    sfx.play('ropeSnap', null, { gain: 0.4, rate: 1.3 })
  }

  // --- The fall's view: tumble, lie in the dust, get up; towed low; the horse's seat ---
  function afterCamera() {
    let roll = 0
    let drop = 0
    let pitch = 0
    const R = FALL.roll
    if (st.mode === 'fall') {
      const k = clamp(st.t / R.time, 0, 1)
      const e = 1 - (1 - k) * (1 - k)
      roll = TAU * R.spins * e
      pitch = Math.sin(k * Math.PI * 3) * 0.35 * (1 - k)
      drop = R.drop * smooth(st.t / 0.35)
      roll += 0.5 * smooth((st.t - R.time * 0.5) / R.time)
    } else if (st.mode === 'rise') {
      const k = 1 - smooth(st.t / FALL.rise)
      drop = R.drop * k
      roll = 0.5 * k
      pitch = 0.25 * k
    } else if (st.mode === 'drag' || st.mode === 'mash') {
      drop = 0.9
      roll = Math.sin(st.t * 9) * 0.05
      pitch = -0.2 + Math.sin(st.t * 13) * 0.03
    } else if (st.mode === 'lost') {
      drop = 0
    } else return
    camera.position.y -= drop
    if (roll) camera.rotateZ(roll)
    if (pitch) camera.rotateX(pitch)
    if (st.mode === 'drag' || st.mode === 'mash') {
      camera.position.x += (Math.random() - 0.5) * LASSO.drag.shake
      camera.position.y += (Math.random() - 0.5) * LASSO.drag.shake
    }
    camera.updateMatrixWorld()
  }

  return {
    update,
    afterCamera,
    mash,
    reset,
    extra,
    get mode() {
      return st.mode
    },
    haul,
    get busy() {
      return carried() || st.mode === 'fall' || st.mode === 'rise' || st.mode === 'lost'
    },
    get horse() {
      return st.horse
    },
    // Dev: fall off now (as if walked off a roof edge).
    dev: {
      state: st,
      fall: () => onFall('edge', 3),
      lose,
      mount: (h) => mountHorse(h ?? riders.nearestHorse(player.position.x, player.position.z, 60)),
    },
  }
}
