import { createAim } from '../inspect/aim.js'

// The one revolver (Phase 7). The Phase 6 view model (inspect/aim.js: draw, aim zoom,
// recoil, drum, reload spin, muzzle flash) is shared by the inspection spot and the
// fights aboard: both ask for it with request(source, on) and it is drawn while any
// source wants it, so the ammo count and the reload carry across.

export function createGun({ camera, scene, particles, sfx }) {
  const aim = createAim({ camera, scene, particles, sfx })
  const wants = new Set()
  return {
    aim,
    request(source, on) {
      if (on) wants.add(source)
      else wants.delete(source)
      aim.setDrawn(wants.size > 0)
      if (!wants.size) aim.setAiming(false)
    },
    wanted: (source) => wants.has(source),
    // After the first-person camera.
    update(dt, yaw, moving) {
      aim.update(dt, yaw, moving)
    },
  }
}
