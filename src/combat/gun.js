import { createAim } from '../inspect/aim.js'

// The gun in hand (Phase 7, Phase 10). The Phase 6 view model (inspect/aim.js: draw, aim zoom,
// recoil, drum, reload spin, muzzle flash) is shared by the inspection spot and the
// fights aboard: both ask for it with request(source, on) and it is drawn while any
// source wants it, so the ammo count and the reload carry across.
// Phase 10: the revolver or, once bought, the rifle (WEAPONS). `setWeapon` is the equipped
// choice from the shop; `cycle` swaps between the owned guns (key 1 while drawn, the touch ⇄).
// `stats` (damage, range, interval) is what combat.js reads for a shot.

export function createGun({ camera, scene, particles, sfx }) {
  const aim = createAim({ camera, scene, particles, sfx })
  const wants = new Set()
  const owned = { revolver: true, rifle: false }
  const listeners = []
  const changed = () => {
    for (const fn of listeners) fn(aim.weapon)
  }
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
      if (!owned.rifle && aim.weapon === 'rifle') aim.setWeapon('revolver')
      changed()
    },
    setWeapon(name) {
      if (!owned[name]) name = 'revolver'
      aim.setWeapon(name)
      changed()
    },
    // Swap to the other owned gun. Returns true if it swapped.
    cycle() {
      if (!owned.rifle) return false
      aim.setWeapon(aim.weapon === 'rifle' ? 'revolver' : 'rifle')
      changed()
      return true
    },
    get canSwap() {
      return owned.rifle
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
