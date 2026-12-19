// Floating origin. Logic that spans the whole route (the track path, terrain
// chunk keys) works in absolute metres (JS doubles); everything drawn or
// simulated works in render space = absolute - origin, which stays within about
// a kilometre of zero so float32 (GPU, Rapier) never loses precision.
// rebase(dx, dz) moves the origin; every listener shifts its render-space state
// by (-dx, -dz) in the same frame.
export const origin = { x: 0, z: 0 }

const listeners = []
export function onRebase(fn) {
  listeners.push(fn)
}

export function setOrigin(x, z) {
  origin.x = x
  origin.z = z
}

export function rebase(dx, dz) {
  origin.x += dx
  origin.z += dz
  for (const fn of listeners) fn(dx, dz)
}
