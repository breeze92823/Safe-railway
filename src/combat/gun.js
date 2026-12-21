import { createAim } from '../inspect/aim.js'

// The gun in hand (Phase 7, Phase 10). The Phase 6 view model (inspect/aim.js: draw, aim zoom,
// recoil, drum, reload spin, muzzle flash) is shared by the inspection spot and the
// fights aboard: both ask for it with request(source, on) and it is drawn while any
// source wants it, so the ammo count and the reload carry across.
// Phase 10: the revolver or, once bought, the rifle (WEAPONS); Part D: the shotgun. `setWeapon` is the equipped
// choice from the shop; `cycle` swaps between the owned guns (key 1 while drawn, the touch ⇄).
// `stats` (damage, range, interval) is what combat.js reads for a shot.

export function createGun({ camera, scene, particles, sfx }) {
  const aim = createAim({ camera, scene, particles, sfx })
  const wants = new Set()
  const owned = { revolver: true, rifle: false, shotgun: false }
  const ORDER = ['revolver', 'rifle', 'shotgun'] // the cycle (key 1 / the touch \u21c4) goes through the owned ones in this order
  const listeners = []
  const changed = () => {
    for (const fn of listeners) fn(aim.weapon)
  }
  const count = () => ORDER.reduce((n, w) => n + (owned[w] ? 1 : 0), 0)
  return {
    aim,
    request(source, on) {
      if (on) wants.add(source)
      else wants.delete(source)
      aim.setDrawn(wants.size > 0)
      if (!wants.size) aim.setAiming(false)
    },
    wanted: (source) => wants.has(source),
    setOwned(o) {
      owned.rifle = !!o.rifle
      owned.shotgun = !!o.shotgun // Part D
      if (!owned[aim.weapon]) aim.setWeapon('revolver')
      changed()
    },
    setWeapon(name) {
      if (!owned[name]) name = 'revolver'
      aim.setWeapon(name)
      changed()
    },
    // Swap to the next owned gun. Returns true if it swapped.
    cycle() {
      if (count() < 2) return false
      let i = ORDER.indexOf(aim.weapon)
      do i = (i + 1) % ORDER.length
      while (!owned[ORDER[i]])
      aim.setWeapon(ORDER[i])
      changed()
      return true
    },
    // Straight to one gun (keys 3 / 4), if owned. Returns true if it is (now) in hand.
    pick(name) {
      if (!owned[name]) return false
      if (aim.weapon !== name) {
        aim.setWeapon(name)
        changed()
      }
      return true
    },
    owns: (name) => !!owned[name],
    get canSwap() {
      return count() > 1
    },
    get weapon() {
      return aim.weapon
    },
    get stats() {
      return aim.stats
    },
    onChange: (fn) => listeners.push(fn),
    // After the first-person camera.
    update(dt, yaw, moving) {
      aim.update(dt, yaw, moving)
    },
  }
}
