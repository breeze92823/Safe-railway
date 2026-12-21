import { AdditiveBlending, CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three'
import { GUN, WEAPONS } from '../config.js'
import { Kit } from '../station/kit.js'

// The inspector's revolver, held in first person (a child of the camera): drawn when
// a passenger stands on the inspection spot in front of you, holstered otherwise.
//   - Aim (hold the right mouse button / ZOOM on touch): the gun comes to the middle
//     and the view narrows, so faces read on a phone.
//   - Fire: a kick up and back on a spring, the hammer falls and recocks, the drum
//     turns a chamber, a muzzle flash, sparks and a puff of smoke at the muzzle.
//   - Reload (when empty, or Q / RELOAD): a spin round the trigger guard, six clicks.
//   - Lowered: aimed at a person (not their hat), the gun tips down and will not fire.
// Everything is one vertex-coloured mesh plus the drum and hammer (they move), one
// hand, and the flash sprite: four draw calls while drawn, none while holstered.
// The caller decides what a shot hits (fire() returns false when the gun refuses).
// Phase 10: a second gun, the rifle (WEAPONS.rifle): its own long model (body + a bolt that
// cycles after each shot), slower fire, heavier kick, deeper crack, its own magazine and zoom.
// setWeapon() swaps with a dip out of view and back; setSleeve() repaints the coat sleeves.
// Part D: the double-barrel shotgun (WEAPONS.shotgun): side-by-side barrels, two shells, a hard shove into the shoulder.

const G = GUN

function revolver() {
  const steel = '#5a6068'
  const dark = '#2e3238'
  const wood = '#7a4a26'
  const brass = '#c9a040'
  const k = new Kit()
  // Barrel along -z (the muzzle at z = -0.21), frame, grip down and back.
  k.cyl(0, 0.02, -0.12, 0.014, 0.19, steel, 10, Math.PI / 2)
  k.box(0, 0.035, -0.11, 0.012, 0.012, 0.16, dark) // rib
  k.box(0, 0.045, -0.2, 0.006, 0.014, 0.01, steel) // front sight
  k.box(0, 0.01, 0.0, 0.03, 0.06, 0.07, steel) // frame round the drum
  k.box(0, -0.035, 0.035, 0.026, 0.03, 0.05, steel) // under the frame
  k.box(0, -0.085, 0.075, 0.034, 0.12, 0.045, wood, 0.55, 0, 0) // grip
  k.box(0, -0.035, 0.028, 0.006, 0.04, 0.028, dark) // trigger guard
  k.box(0, -0.03, 0.022, 0.004, 0.026, 0.006, dark, 0.3) // trigger
  k.box(0, -0.05, 0.1, 0.036, 0.01, 0.01, brass, 0.55) // butt cap
  const drum = new Kit()
  drum.cyl(0, 0, 0, 0.026, 0.055, steel, 12, Math.PI / 2)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    drum.cyl(Math.cos(a) * 0.016, Math.sin(a) * 0.016, -0.028, 0.006, 0.004, dark, 6, Math.PI / 2)
  }
  const hammer = new Kit()
  hammer.box(0, 0.03, 0, 0.01, 0.04, 0.012, dark)
  hammer.box(0, 0.05, 0.008, 0.012, 0.008, 0.02, dark)
  return { body: k.merge(), drum: drum.merge(), hammer: hammer.merge() }
}

function rifleGeo() {
  const steel = '#4d535b'
  const dark = '#25282d'
  const wood = '#8a5a2e'
  const brass = '#c9a040'
  const k = new Kit()
  // Origin at the grip (where the hand holds it), barrel along -z, stock back to +z.
  k.cyl(0, 0.035, -0.34, 0.011, 0.46, steel, 10, Math.PI / 2) // barrel
  k.box(0, 0.012, -0.28, 0.03, 0.026, 0.36, wood) // fore-end under the barrel
  k.box(0, 0.032, -0.03, 0.034, 0.05, 0.16, steel) // receiver
  k.box(0, 0.068, -0.03, 0.01, 0.014, 0.08, brass) // brass rail
  k.box(0, 0.055, -0.56, 0.006, 0.016, 0.01, steel) // front sight
  k.box(0, -0.035, 0.035, 0.006, 0.04, 0.03, dark) // trigger guard
  k.box(0, -0.035, 0.02, 0.004, 0.026, 0.006, dark, 0.3) // trigger
  k.box(0, -0.03, 0.06, 0.032, 0.07, 0.05, wood, 0.5, 0, 0) // wrist
  k.box(0, -0.022, 0.15, 0.034, 0.09, 0.14, wood, 0.12, 0, 0) // stock
  k.box(0, -0.03, 0.223, 0.035, 0.092, 0.008, dark, 0.12, 0, 0) // butt plate
  const bolt = new Kit()
  bolt.box(0, 0, 0, 0.012, 0.012, 0.06, steel)
  bolt.cyl(0.022, -0.006, 0.016, 0.006, 0.03, dark, 6, 0, Math.PI / 2) // handle
  bolt.box(0.04, -0.014, 0.016, 0.014, 0.014, 0.014, dark) // knob
  return { body: k.merge(), bolt: bolt.merge() }
}

// Part D: the double-barrel shotgun. Origin at the grip, barrels along -z (muzzles at z = -0.5), stock back to +z.
function shotgunGeo() {
  const steel = '#474c53'
  const dark = '#222428'
  const wood = '#6e4322'
  const brass = '#c9a040'
  const k = new Kit()
  for (const x of [-0.012, 0.012]) k.cyl(x, 0.036, -0.27, 0.012, 0.44, steel, 10, Math.PI / 2) // the two barrels
  k.box(0, 0.05, -0.27, 0.008, 0.006, 0.44, dark) // the rib between them
  k.box(0, 0.016, -0.2, 0.034, 0.024, 0.24, wood) // fore-end
  k.box(0, 0.03, -0.02, 0.04, 0.05, 0.1, steel) // action
  k.box(0, 0.062, 0.0, 0.012, 0.012, 0.03, dark) // top lever
  k.box(0, 0.058, -0.49, 0.006, 0.008, 0.008, brass) // bead sight
  k.box(0, -0.035, 0.035, 0.006, 0.04, 0.03, dark) // trigger guard
  k.box(-0.004, -0.035, 0.018, 0.004, 0.026, 0.006, dark, 0.3) // front trigger
  k.box(0.004, -0.035, 0.03, 0.004, 0.026, 0.006, dark, 0.3) // back trigger
  k.box(0, -0.028, 0.07, 0.034, 0.07, 0.06, wood, 0.5, 0, 0) // wrist
  k.box(0, -0.024, 0.16, 0.038, 0.1, 0.14, wood, 0.12, 0, 0) // stock
  k.box(0, -0.03, 0.234, 0.039, 0.102, 0.008, dark, 0.12, 0, 0) // butt plate
  return k.merge()
}

function handGeo(skin, sleeve) {
  const k = new Kit()
  k.box(0, -0.075, 0.075, 0.07, 0.07, 0.07, skin, 0.55) // palm round the grip
  for (let i = 0; i < 3; i++) k.box(-0.004, -0.06 - i * 0.026, 0.045, 0.074, 0.022, 0.03, skin, 0.55) // fingers wrapped
  k.box(-0.03, -0.035, 0.03, 0.02, 0.022, 0.05, skin, 0.2, 0.3) // thumb
  k.box(0, -0.12, 0.15, 0.085, 0.085, 0.09, sleeve, 0.55) // cuff
  k.box(0, -0.16, 0.24, 0.09, 0.09, 0.14, sleeve, 0.55) // forearm, into the view's corner
  return k.merge()
}

function flashTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30)
  grd.addColorStop(0, 'rgba(255,255,230,1)')
  grd.addColorStop(0.25, 'rgba(255,220,120,0.95)')
  grd.addColorStop(0.6, 'rgba(255,140,40,0.4)')
  grd.addColorStop(1, 'rgba(255,90,20,0)')
  g.fillStyle = grd
  g.beginPath()
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    const r = i % 2 ? 12 : 31
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r)
  }
  g.fill()
  return new CanvasTexture(c)
}

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

export function createAim({ camera, scene, particles, sfx }) {
  const fireListeners = []
  if (!camera.parent) scene.add(camera) // the view model rides on the camera
  const geos = revolver()
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55 })
  const handMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 })
  const root = new Group() // camera space: where the gun is held
  const gun = new Group() // the gun itself (recoil, spin) about the grip
  const body = new Mesh(geos.body, mat)
  const drum = new Mesh(geos.drum, mat)
  drum.position.set(0, 0.012, -0.002)
  const hammer = new Mesh(geos.hammer, mat)
  hammer.position.set(0, 0.025, 0.04)
  const hand = new Mesh(handGeo(G.hand.skin, G.hand.sleeve), handMat)
  const flash = new Mesh(new PlaneGeometry(0.16, 0.16), new MeshBasicMaterial({ map: flashTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }))
  flash.position.set(0, 0.02, -0.25)
  flash.visible = false
  const revolverG = new Group()
  revolverG.add(body, drum, hammer)
  const rg = rifleGeo()
  const rifleBody = new Mesh(rg.body, mat)
  const bolt = new Mesh(rg.bolt, mat)
  bolt.position.set(0, 0.04, -0.01)
  const rifleG = new Group()
  rifleG.add(rifleBody, bolt)
  rifleG.visible = false
  const shotgunBody = new Mesh(shotgunGeo(), mat) // Part D
  shotgunBody.visible = false
  gun.add(revolverG, rifleG, shotgunBody, flash)
  root.add(gun, hand)
  for (const m of [body, drum, hammer, hand, flash, rifleBody, bolt, shotgunBody]) {
    m.frustumCulled = false
    m.renderOrder = 10
  }
  root.visible = false
  camera.add(root)

  const st = {
    drawn: 0, // 0..1 up into view
    want: false,
    aim: 0, // 0..1 aiming in
    aiming: false,
    lower: 0, // 0..1 tipped down (aimed at a person)
    lowerWant: false,
    kick: 0, // recoil spring
    kickV: 0,
    drumA: 0,
    drumT: 0,
    hammer: 0, // 0 cocked .. 1 fallen
    flashT: 0,
    ammo: G.rounds,
    weapon: 'revolver',
    ammoBy: { revolver: WEAPONS.revolver.rounds, rifle: WEAPONS.rifle.rounds, shotgun: WEAPONS.shotgun.rounds },
    next: '', // weapon to switch to at the bottom of a swap dip
    swapT: -1, // s into a swap, -1 = none
    cool: 0, // s until the next shot may fire
    boltT: 1, // 0..1 through the rifle's bolt cycle
    boltSound: true,
    reload: -1, // s into a reload, -1 = none
    sway: 0,
    lastYaw: 0,
    lagX: 0,
    lagY: 0,
    t: 0,
  }
  const muzzle = new Vector3()
  const dir = new Vector3()

  let W = WEAPONS.revolver
  function show(name) {
    st.ammoBy[st.weapon] = st.ammo
    st.weapon = name
    W = WEAPONS[name]
    st.ammo = st.ammoBy[name]
    revolverG.visible = name === 'revolver'
    rifleG.visible = name === 'rifle'
    shotgunBody.visible = name === 'shotgun'
    flash.position.set(0, name === 'revolver' ? 0.02 : 0.035, name === 'rifle' ? -0.6 : name === 'shotgun' ? -0.52 : -0.25)
    st.reload = -1
    st.boltT = 1
  }
  function reload() {
    if (st.reload >= 0 || st.ammo === W.rounds || st.drawn < 0.9 || st.swapT >= 0) return
    st.reload = 0
    st.clicks = 0
    sfx.play('spin', null)
  }

  return {
    // Phase 10: which gun is in hand ('revolver' | 'rifle' | 'shotgun'). Drawn: a dip out of view and back.
    setWeapon(name) {
      if (!WEAPONS[name] || name === (st.next || st.weapon)) return
      if (st.drawn < 0.05) {
        show(name)
        return
      }
      st.next = name
      st.swapT = 0
      st.aiming = false
      sfx.play('rummage', null, { gain: 0.5, rate: 1.2 })
    },
    get weapon() {
      return st.weapon
    },
    get stats() {
      return W
    },
    // The coat on the gun hand (a cosmetic): the hand mesh is rebuilt with the new sleeve.
    setSleeve(color) {
      const old = hand.geometry
      hand.geometry = handGeo(G.hand.skin, color)
      old.dispose()
    },
    // Holster or draw.
    setDrawn(on) {
      if (on !== st.want) sfx.play('rummage', null, { gain: 0.5, rate: 1.4 }) // leather
      st.want = on
    },
    setAiming(on) {
      st.aiming = on
    },
    toggleAim() {
      st.aiming = !st.aiming
      return st.aiming
    },
    setLowered(on) {
      st.lowerWant = on
    },
    get aiming() {
      return st.aiming && st.drawn > 0.5
    },
    get aimAmount() {
      return st.aim
    },
    get ready() {
      return st.drawn > 0.9 && st.reload < 0 && st.ammo > 0
    },
    get ammo() {
      return st.ammo
    },
    get reloading() {
      return st.reload >= 0
    },
    get drawn() {
      return st.drawn > 0.5
    },
    reload,
    // Phase 13d: fn(weapon) on every shot that leaves the gun (the crew room relays it to the others' speakers).
    onFire: (fn) => fireListeners.push(fn),
    // Pull the trigger. Returns false if the gun does not fire (lowered, empty, busy).
    fire() {
      if (st.drawn < 0.9 || st.reload >= 0 || st.swapT >= 0 || st.cool > 0) return false
      if (st.lower > 0.5) return false
      if (st.ammo <= 0) {
        sfx.play('dryfire', null)
        st.kickV += 6
        reload()
        return false
      }
      st.ammo--
      st.kickV += W.kick
      st.cool = W.interval
      if (st.weapon === 'rifle') {
        st.boltT = 0
        st.boltSound = false
      } else if (st.weapon === 'shotgun') {
        // no moving parts: the kick and a big flash carry it
      } else {
        st.hammer = 1
        st.drumT = 0
      }
      st.flashT = G.flash * (st.weapon === 'rifle' ? 1.3 : st.weapon === 'shotgun' ? 1.6 : 1)
      flash.visible = true
      flash.rotation.z = Math.random() * Math.PI
      const s = (0.8 + Math.random() * 0.5) * (st.weapon === 'shotgun' ? 1.5 : 1)
      flash.scale.set(s, s, s)
      sfx.play(W.sound, null)
      for (const fn of fireListeners) fn(st.weapon)
      // Sparks and smoke at the muzzle (world space).
      flash.getWorldPosition(muzzle)
      camera.getWorldDirection(dir)
      for (let i = 0, n = st.weapon === 'shotgun' ? 9 : 5; i < n; i++) particles.emit('spark', muzzle.x, muzzle.y, muzzle.z, dir.x * 6 + (Math.random() - 0.5) * 2, dir.y * 6 + Math.random() * 1.5, dir.z * 6 + (Math.random() - 0.5) * 2, 0.4)
      particles.emit('smoke', muzzle.x, muzzle.y, muzzle.z, dir.x * 0.6, 0.3, dir.z * 0.6, st.weapon === 'shotgun' ? 0.3 : 0.18)
      if (st.ammo === 0) setTimeout(reload, st.weapon === 'revolver' ? 450 : 950)
      return true
    },
    // Per frame, after the camera is placed. yaw: the camera's yaw (rad) for sway lag.
    update(dt, yaw, moving) {
      st.t += dt
      st.drawn += (st.want ? 1 : -1) * dt / G.drawTime
      st.drawn = Math.max(0, Math.min(1, st.drawn))
      root.visible = st.drawn > 0.001
      const aimWant = st.aiming && st.drawn > 0.5 ? 1 : 0
      st.aim += (aimWant - st.aim) * Math.min(1, dt * 10)
      st.lower += ((st.lowerWant ? 1 : 0) - st.lower) * Math.min(1, dt * 8)
      // Recoil spring.
      st.kickV += (-st.kick * 320 - st.kickV * 22) * dt
      st.kick += st.kickV * dt
      st.hammer = Math.max(0, st.hammer - dt * 5)
      if (st.cool > 0) st.cool -= dt
      // The rifle's bolt: up, back, forward, down over the fire interval (with its clack).
      if (st.boltT < 1) {
        st.boltT = Math.min(1, st.boltT + dt / (W.interval * 0.85))
        const b = st.boltT
        if (!st.boltSound && b > 0.3) {
          st.boltSound = true
          sfx.play('bolt', null)
        }
        const back = b < 0.25 ? 0 : b < 0.55 ? smooth((b - 0.25) / 0.3) : 1 - smooth((b - 0.55) / 0.35)
        bolt.position.z = -0.01 + back * 0.07
        bolt.rotation.z = Math.sin(Math.PI * Math.min(1, b * 1.2)) * 0.9
      }
      // A weapon swap: down out of view, switch at the bottom, back up.
      let swapDip = 0
      if (st.swapT >= 0) {
        st.swapT += dt
        const T = WEAPONS.rifle.swap
        const k = st.swapT / T
        if (k >= 0.5 && st.next) {
          show(st.next)
          st.next = ''
        }
        swapDip = Math.sin(Math.PI * Math.min(1, k))
        if (k >= 1) st.swapT = -1
      }
      // Drum turns one chamber after a shot.
      if (st.drumT < 1) {
        st.drumT = Math.min(1, st.drumT + dt * 6)
        drum.rotation.z = st.drumA + smooth(st.drumT) * (Math.PI / 3)
        if (st.drumT >= 1) st.drumA += Math.PI / 3
      }
      hammer.rotation.x = st.hammer * 0.9
      if (st.flashT > 0 && (st.flashT -= dt) <= 0) flash.visible = false
      // Sway: lag behind the view turning, bob while walking, breathe.
      const dy = Math.atan2(Math.sin(yaw - st.lastYaw), Math.cos(yaw - st.lastYaw))
      st.lastYaw = yaw
      st.lagX += (dy * 0.6 - st.lagX) * Math.min(1, dt * 8)
      const breath = Math.sin(st.t * 1.6) * 0.004 * (1 - st.aim * 0.7)
      const bob = moving ? Math.sin(st.t * 9) * 0.008 : 0
      // Reload: a spin about the trigger guard, then clicks.
      let spin = 0
      let dip = 0
      if (st.reload >= 0) {
        st.reload += dt
        const k = st.reload / W.reloadTime
        dip = Math.sin(Math.PI * Math.min(1, k)) * 0.06
        spin = smooth(Math.min(1, k * 1.3)) * Math.PI * 4
        const clicks = Math.floor(k * 8)
        if (clicks > (st.clicks ?? 0) && clicks <= W.rounds) {
          st.clicks = clicks
          sfx.play('click', null, { rate: 1.6 })
        }
        if (k >= 1) {
          st.reload = -1
          st.ammo = W.rounds
          sfx.play('cuffs', null, { gain: 0.25, rate: 1.8 }) // the gate snaps shut
        }
      }
      // Place: hip (right of centre) -> aimed (centre), drawn up from below.
      const a = smooth(st.aim)
      const hidden = Math.min(1, 1 - smooth(st.drawn) + swapDip * 0.85)
      // (A narrow portrait view sees less to the side: the hip draws in.)
      const hip = W.hip ?? G.hip
      const aimP = W.aim ?? G.aim
      const hipX = hip[0] * Math.max(0.45, Math.min(1, camera.aspect))
      root.position.set(hipX + (aimP[0] - hipX) * a - st.lagX * 0.12, hip[1] + (aimP[1] - hip[1]) * a - hidden * 0.35 + breath + bob - dip, hip[2] + (aimP[2] - hip[2]) * a)
      root.rotation.set(-hidden * 0.9 - st.lower * 0.75, -st.lagX * 0.3 + (1 - a) * 0.06, 0)
      gun.position.set(0, st.kick * 0.012, st.kick * 0.03)
      gun.rotation.set(st.kick * 0.09 + spin, 0, 0)
      hand.position.copy(gun.position)
      hand.rotation.set(st.kick * 0.06, 0, 0)
      // The view narrows when aiming in.
      if (st.aim > 0.001) {
        camera.fov = camera.fov / (1 + (W.zoom - 1) * a)
        camera.updateProjectionMatrix()
      }
    },
  }
}
