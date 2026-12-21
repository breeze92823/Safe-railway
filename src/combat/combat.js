import { Matrix4, Vector3 } from 'three'
import { BANDITS, COMBAT, STATION } from '../config.js'
import { vibrate } from '../audio/engineAudio.js'
import { inputState, onKey, setStunned } from '../input.js'
import { player } from '../player.js'
import { createCombatUi } from './ui.js'
import { GEAR } from '../shop/gear.js'

// The player's side of a fight (Phase 7).
//
// The revolver (combat/gun.js) can be drawn anywhere on the train (V, or GUN on touch;
// it comes out by itself when an attack is called). It is holstered in the cab (hands
// on the controls), on a ladder, at a station stop unless a fight is on, and while
// inspecting (the inspection spot draws it itself). Shots are rays from the middle of
// the view: riders (head counts double) and revealed outlaws are hit, a horse takes
// nothing, a fired shot that finds nobody kicks up dust where it lands. From inside a
// coach a shot only leaves through a window (cracking it); the walls and roof stop it.
// The gun stays down while the crosshair is on honest folk.
//
// Health: bandit shots that find you take COMBAT/BANDITS damage, flash red at the screen
// edge, kick the view and buzz the phone. Odds depend on cover: on a roof (ducked or
// not), at a coach window, deeper inside, ducked, and the range. At zero you are knocked
// down: the view drops and tips, a few seconds later you get up at the nearest coach end
// with some health back. Health refills after a few seconds out of fire.

const C = COMBAT
const A = BANDITS.accuracy
const COACHES = [2, 3]
const W = { x: 1.45, lo: 2.3, hi: 3.1, z: 5.7, half: 6.3, roof: 3.55 } // coach walls (car space)
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

export function createCombat({ camera, canvas, gun, riding, train, terrain, stations, effects, sfx, riders, folks, inspection }) {
  const aim = gun.aim
  const ui = createCombatUi({
    fire: () => fire(),
    zoom: () => ui.setZoom(aim.toggleAim()),
    reload: () => aim.reload(),
    toggle: () => toggle(),
    swap: () => gun.cycle(),
  })
  const st = {
    health: C.health,
    sinceHit: 99,
    userDrawn: false,
    armed: false,
    allowed: false,
    fighting: false, // an attack or an outlaw fight is on (director / reveal)
    down: -1, // s knocked down, -1 = on your feet
    warnT: 0,
    suppressed: false, // the lasso is out: the revolver stays holstered
  }
  const drawHooks = []

  // --- Rays ---
  const o = new Vector3()
  const d = new Vector3()
  const p3 = new Vector3()
  const wp = new Vector3()
  const right = new Vector3()
  const up = new Vector3() // Part D: the shotgun cone's second axis
  const inv = new Matrix4()
  const lo = new Vector3()
  const ld = new Vector3()
  const probe = { kind: '', t: 0, res: null, folk: null, no: false, block: Infinity, blockKind: '', bx: 0, by: 0, bz: 0, ci: -1, lx: 0, ly: 0, lz: 0, window: -1 }

  // Inside a coach: where the ray leaves it (window: passes, cracking the glass; wall or
  // roof: stops). Sets probe.block (distance) and probe.window (distance, or -1).
  function coachExit() {
    probe.block = Infinity
    probe.window = -1
    if (!player.riding) return
    const ci = riding.carIndex
    if (!COACHES.includes(ci) || player.onRoof) return
    if (Math.abs(riding.x) > W.x || Math.abs(riding.z) > W.half || riding.y > W.roof) return
    const body = train.cars[ci].body.matrixWorld
    inv.copy(body).invert()
    lo.copy(o).applyMatrix4(inv)
    ld.copy(d).transformDirection(inv)
    // Side walls.
    let t = Infinity
    if (Math.abs(ld.x) > 1e-4) t = ((ld.x > 0 ? W.x : -W.x) - lo.x) / ld.x
    // Roof.
    let tr = Infinity
    if (ld.y > 1e-4) tr = (W.roof - lo.y) / ld.y
    // Ends (the end doors: let it through).
    let te = Infinity
    if (Math.abs(ld.z) > 1e-4) te = ((ld.z > 0 ? W.half : -W.half) - lo.z) / ld.z
    if (te < t && te < tr) return
    probe.ci = ci
    if (tr < t) {
      probe.block = tr
      probe.blockKind = 'wood'
      probe.lx = lo.x + ld.x * tr
      probe.ly = W.roof
      probe.lz = lo.z + ld.z * tr
      return
    }
    const y = lo.y + ld.y * t
    const z = lo.z + ld.z * t
    probe.lx = lo.x + ld.x * t
    probe.ly = y
    probe.lz = z
    if (y > W.lo && y < W.hi && Math.abs(z) < W.z) probe.window = t
    else {
      probe.block = t
      probe.blockKind = 'wood'
    }
  }

  let devAim = null // dev: aim at this world point instead of the view's middle
  // Phase 15: one extra shootable thing (the dynamite bundle): { raycast(o, d, max) -> distance or -1, hit(dir) }.
  let extra = null
  function look() {
    o.setFromMatrixPosition(camera.matrixWorld)
    if (devAim) d.copy(devAim).sub(o).normalize()
    else camera.getWorldDirection(d)
    probe.kind = ''
    probe.res = null
    probe.folk = null
    probe.no = false
    coachExit()
    const max = Math.min(gun.stats.range, probe.block) // the gun in hand (Phase 10: the rifle reaches farther)
    let best = max
    const res = riders.raycast(o, d, max)
    if (res) {
      best = res.t
      probe.kind = res.kind
      probe.res = res
      probe.t = res.t
    }
    if (extra) {
      const t = extra.raycast(o, d, best)
      if (t > 0 && t < best) {
        best = t
        probe.kind = 'extra'
        probe.res = null
        probe.t = t
      }
    }
    const f = folks?.raycast(o, d, Math.min(best, 30))
    if (f) {
      probe.folk = f
      probe.kind = f.honest ? 'folk' : 'outlaw'
      probe.t = f.t
      probe.no = f.honest
    }
  }

  // --- Fire ---
  function fire() {
    if (!st.armed || st.down >= 0) return
    look()
    if (probe.no) {
      aim.setLowered(true)
      if (st.warnT <= 0) {
        ui.toast('Not at folks!', 1.1)
        st.warnT = 1.4
      }
      return
    }
    if (!aim.fire()) return
    vibrate(18)
    inputState.look.dy -= 7
    // Through our own window: the glass cracks on the way out.
    if (probe.window > 0 && probe.window < (probe.kind ? probe.t : Infinity)) {
      p3.set(probe.lx, probe.ly, probe.lz)
      const body = train.cars[probe.ci].body.matrixWorld
      wp.copy(p3).applyMatrix4(body)
      effects.impact('glass', wp.x, wp.y, wp.z, d.x, d.y, d.z, probe.ci, p3)
    }
    if (probe.kind === 'extra') {
      extra.hit(d)
      return
    }
    // Part D: the shotgun throws a cone of pellets at the riders (the centre ray still decides an outlaw on foot or the bundle).
    if (gun.stats.pellets > 1 && probe.kind !== 'outlaw') {
      if (pellets()) return
    } else if (probe.kind === 'rider' || probe.kind === 'horse') {
      riders.hit(probe.res, d, gun.stats.damage)
      return
    }
    if (probe.kind === 'outlaw') {
      folks.hit(probe.folk, d, gun.stats.damage)
      return
    }
    if (probe.block < Infinity) {
      // Into the coach's own wall or roof.
      p3.set(probe.lx, probe.ly, probe.lz).applyMatrix4(train.cars[probe.ci].body.matrixWorld)
      effects.impact('wood', p3.x, p3.y, p3.z, -d.x, -d.y, -d.z)
      return
    }
    // Missed everyone: dust where the shot lands (a few samples against the terrain).
    for (let t = 4; t < gun.stats.range; t *= 1.35) {
      p3.set(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t)
      const gy = terrain.heightAt(p3.x, p3.z)
      if (p3.y < gy) {
        effects.impact('dust', p3.x, gy, p3.z, 0, 1, 0)
        break
      }
    }
  }

  // Part D: one shotgun blast (WEAPONS.shotgun.spread 0.025 rad: about 1.5 m across at 30 m). Each pellet is its own ray inside a cone (no allocation: the direction is jittered in place); a bandit
  // standing on the train (a jumper) that takes a pellet is thrown back along the shot (`knock`, bandits/jumpers.js blasted). Returns
  // true when any pellet found a rider.
  const pd = new Vector3()
  const knocked = new Set()
  let knock = null
  function pellets() {
    const S = gun.stats
    let any = false
    knocked.clear()
    for (let i = 0; i < S.pellets; i++) {
      const a = Math.random() * Math.PI * 2
      const r = i === 0 ? 0 : Math.sqrt(Math.random()) * S.spread // the first pellet flies true: an aimed shot always lands one
      // A small cone about d: two perpendicular axes from the view (right and up).
      right.setFromMatrixColumn(camera.matrixWorld, 0)
      up.setFromMatrixColumn(camera.matrixWorld, 1)
      pd.copy(d).addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize()
      const res = riders.raycast(o, pd, Math.min(S.range, probe.block))
      if (!res) continue
      any = true
      const rider = res.r
      riders.hit(res, pd, S.damage)
      if (rider?.jumper && rider.onTrain && !knocked.has(rider) && knock) {
        knocked.add(rider)
        knock(rider, pd)
      }
    }
    return any
  }

  // --- Being shot at (riders.js / reveal.js) ---
  const chestP = new Vector3()
  function chest(out) {
    out.setFromMatrixPosition(camera.matrixWorld)
    out.y -= 0.35
    return out
  }
  // Base hit odds from where you are, against a shooter at world (x, z).
  function cover(x, z) {
    const duck = player.ducking
    if (!player.riding) return A.exposed
    if (riding.inCab) return A.window * (duck ? 0.3 : 1)
    if (player.onRoof) return duck ? A.roofDucked : A.exposed
    const ci = riding.carIndex
    if (COACHES.includes(ci) && Math.abs(riding.z) < W.half && riding.y < W.roof) {
      if (duck) return A.ducked
      inv.copy(train.cars[ci].body.matrixWorld).invert()
      p3.set(x, 0, z).applyMatrix4(inv)
      const towards = Math.sign(p3.x) === Math.sign(riding.x)
      return towards && Math.abs(riding.x) > 0.45 ? A.window : A.inside
    }
    return A.exposed * (duck ? 0.5 : 1)
  }
  function visibleFrom(x, y, z, range) {
    if (st.down >= 0) return false
    chest(chestP)
    const dist = Math.hypot(chestP.x - x, chestP.z - z)
    return dist < range && cover(x, z) >= A.window
  }
  let damageScale = 1 // Phase 12: the scripted first run softens the riders' shots (1 everywhere else)
  // A shot at you from the muzzle; out: where it landed (you, or a near miss).
  function takeShot(muzzle, dist, out, accuracy = null) {
    chest(out)
    const base = accuracy ?? cover(muzzle.x, muzzle.z)
    const k = base * Math.pow(0.5, dist / A.far)
    if (st.down < 0 && Math.random() < k) {
      // Part D: armoured plates on the coach sides stop a share of what would hit you in a coach or on its roof.
      if (GEAR.plates > 0 && player.riding && COACHES.includes(riding.carIndex) && Math.random() < GEAR.plates) {
        chest(out)
        out.y -= 0.6
        chestP.set(muzzle.x - out.x, 0, muzzle.z - out.z).normalize()
        effects.impact('metal', out.x, out.y, out.z, chestP.x, 0.3, chestP.z)
        sfx.play('ricochet', out)
        return false
      }
      damage((BANDITS.damage[0] + Math.random() * (BANDITS.damage[1] - BANDITS.damage[0])) * damageScale, muzzle)
      return true
    }
    // A miss: into the car beside you (glass or panels), or the dust; a whizz past the ear.
    if (player.riding && COACHES.includes(riding.carIndex)) {
      const ci = riding.carIndex
      const body = train.cars[ci].body.matrixWorld
      inv.copy(body).invert()
      p3.copy(muzzle).applyMatrix4(inv)
      const side = Math.sign(p3.x) || 1
      const glass = Math.random() < 0.55
      p3.set(side * (glass ? 1.47 : 1.5), glass ? 2.4 + Math.random() * 0.6 : 1.6 + Math.random() * 0.6, Math.max(-5.5, Math.min(5.5, riding.z + (Math.random() - 0.5) * 3)))
      out.copy(p3).applyMatrix4(body)
      chestP.set(side, 0, 0).transformDirection(body)
      if (!player.onRoof) effects.impact(glass ? 'glass' : 'wood', out.x, out.y, out.z, chestP.x, chestP.y, chestP.z, ci, p3)
      else {
        out.set(out.x, out.y + 1.6, out.z)
        effects.impact('metal', out.x, out.y, out.z, chestP.x, 1, chestP.z)
      }
    } else {
      out.x += (Math.random() - 0.5) * 3
      out.z += (Math.random() - 0.5) * 3
      out.y = terrain.heightAt(out.x, out.z)
      effects.impact('dust', out.x, out.y, out.z, 0, 1, 0)
    }
    if (Math.random() < 0.6) {
      // Whizz: just off the ear, on the shooter's side.
      o.setFromMatrixPosition(camera.matrixWorld)
      p3.set(muzzle.x - o.x, 0, muzzle.z - o.z).normalize()
      sfx.play('whiz', p3.set(o.x + p3.x * 1.5, o.y, o.z + p3.z * 1.5))
    }
    return false
  }

  function damage(n, from) {
    st.health = Math.max(0, st.health - n)
    st.sinceHit = 0
    ui.hurt(0.85)
    vibrate(C.vibrate.hit)
    sfx.play('hurt', null)
    // The view kicks away from the shot.
    o.setFromMatrixPosition(camera.matrixWorld)
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    const side = Math.sign((from.x - o.x) * right.x + (from.z - o.z) * right.z) || 1
    inputState.look.dx -= side * C.kick
    inputState.look.dy -= C.kick * 0.6
    if (st.health <= 0) knockDown()
  }

  function knockDown() {
    // On a roof or a platform at zero health you are thrown off the train (never a game over:
    // recover.js rolls you to a stop and shows the ways back).
    if (player.riding && riding.exposed && !riding.inCab) {
      st.health = C.getUpHealth
      st.sinceHit = 0
      vibrate(C.vibrate.down)
      riding.throwOff(Math.sign(riding.x) || 1, 'knock')
      return
    }
    st.down = 0
    setStunned(true)
    ui.setDown(true)
    vibrate(C.vibrate.down)
    o.setFromMatrixPosition(camera.matrixWorld)
    sfx.play('thud', o.setY(o.y - 1.2), { gain: 0.9 })
    aim.setAiming(false)
    ui.setZoom(false)
  }
  function getUp() {
    st.down = -1
    setStunned(false)
    ui.setDown(false)
    st.health = C.getUpHealth
    if (player.riding) {
      // The nearest coach end platform.
      const ci = riding.carIndex
      const car = COACHES.includes(ci) ? ci : COACHES[0]
      const e = COACHES.includes(ci) ? (riding.z > 0 ? 1 : -1) : -1
      riding.placeOnCar(car, 0, 1.47, e * 6.75)
    }
  }

  // --- Draw / holster ---
  function toggle() {
    if (st.suppressed) {
      // The revolver is asked for while the lasso is out: swap.
      st.userDrawn = true
      for (const fn of drawHooks) fn()
      return
    }
    st.userDrawn = !st.userDrawn
    if (!st.userDrawn) {
      aim.setAiming(false)
      ui.setZoom(false)
    }
  }
  onKey('KeyV', () => {
    if (st.allowed || st.userDrawn) toggle()
  })
  window.addEventListener(
    'keydown',
    (e) => {
      if (!st.armed || e.repeat) return
      if (e.code === 'KeyQ') {
        e.preventDefault()
        e.stopImmediatePropagation()
        aim.reload()
      }
    },
    true,
  )
  window.addEventListener('pointerdown', (e) => {
    if (!st.armed || e.pointerType !== 'mouse') return
    if (e.button === 0 && document.pointerLockElement === canvas) fire()
    else if (e.button === 2 && (e.target === canvas || document.pointerLockElement === canvas)) aim.setAiming(true)
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse' && e.button === 2 && st.armed) aim.setAiming(false)
  })

  // --- Per frame (after riding / riders, before the camera) ---
  function update(dt) {
    ui.update(dt)
    if (st.warnT > 0) st.warnT -= dt
    st.sinceHit += dt
    if (st.down >= 0) {
      st.down += dt
      if (st.down > C.getUp) getUp()
    } else if (st.sinceHit > C.regenAfter && st.health < C.health) st.health = Math.min(C.health, st.health + C.regen * dt)

    const atStation = stations.stopped || (Math.abs(train.speed) < 0.5 && Math.abs(stations.offset) < STATION.boardWindow + 20)
    const mode = riding.mode
    st.allowed = !inspection.engaged && st.down < 0 && (player.riding || st.fighting) && !riding.inCab && !riding.boardingCab && mode !== 'ladder' && mode !== 'climb' && (!atStation || st.fighting)
    const want = st.allowed && st.userDrawn && !st.suppressed
    gun.request('train', want)
    const armed = want && aim.drawn
    if (armed !== st.armed) {
      st.armed = armed
      ui.setArmed(armed)
      if (!armed) {
        aim.setAiming(false)
        ui.setZoom(false)
      }
    }
    ui.setGunButton(st.allowed || (st.userDrawn && st.armed), st.userDrawn && st.allowed)
    if (st.armed) {
      look()
      const hot = probe.kind === 'rider' || probe.kind === 'outlaw' || probe.kind === 'extra'
      ui.target(hot, probe.no, probe.no ? 'Not at folks' : null)
      aim.setLowered(probe.no)
      ui.setSwap(gun.canSwap, gun.weapon, gun.stats.rounds)
      ui.setAmmo(aim.ammo, aim.reloading)
    }
    ui.health(st.health / C.health, st.fighting || st.sinceHit < C.showFor || st.down >= 0)
  }

  // After the camera is placed: knocked down, the view drops to the floor and tips over.
  function afterCamera() {
    if (st.down < 0) return
    const t = st.down
    const fallK = smooth(t / 0.45)
    const riseK = smooth((t - (C.getUp - 0.7)) / 0.7)
    const k = fallK * (1 - riseK)
    camera.position.y -= 1.05 * k
    camera.rotateZ(0.55 * k)
    camera.rotateX(0.35 * k)
    camera.updateMatrixWorld()
  }

  return {
    update,
    afterCamera,
    takeShot,
    visibleFrom,
    chest,
    // An attack was called: the gun comes out (if it can).
    alarm() {
      if (!st.suppressed) st.userDrawn = true
    },
    setExtra(x) {
      extra = x
    },
    // The lasso is the tool in hand (combat/lasso.js): the revolver stays down.
    setSuppressed(on) {
      st.suppressed = on
      if (on) {
        st.userDrawn = false
        aim.setAiming(false)
        ui.setZoom(false)
      } else st.userDrawn = true // swapping back: the revolver comes out
    },
    onDraw: (fn) => drawHooks.push(fn),
    get allowed() {
      return st.allowed
    },
    set fighting(on) {
      st.fighting = on
    },
    get fighting() {
      return st.fighting
    },
    get armed() {
      return st.armed
    },
    get health() {
      return st.health
    },
    get down() {
      return st.down >= 0
    },
    // The coach you are inside (not on its roof), or -1.
    get playerCar() {
      return player.riding && !player.onRoof ? riding.carIndex : -1
    },
    get ducking() {
      return player.ducking
    },
    toast: (t, s) => ui.toast(t, s),
    // Part D: fn(rider, dir) for a shotgun pellet that finds a bandit standing on the train (main.js: jumpers.blasted).
    setKnock(fn) {
      knock = fn
    },
    set damageScale(v) {
      damageScale = v
    },
    get damageScale() {
      return damageScale
    },
    // Dev.
    dev: {
      fire,
      // Fire at a world point (tests): ignores where the view looks.
      fireAt(p) {
        devAim = p
        fire()
        devAim = null
      },
      damage: (n = 20) => damage(n, o.setFromMatrixPosition(camera.matrixWorld).add(chestP.set(5, 0, 0))),
      get probe() {
        return { kind: probe.kind, t: +probe.t.toFixed(2), no: probe.no, window: probe.window, block: probe.block }
      },
      state: st,
    },
  }
}
