import { Vector3 } from 'three'
import { SHOVE } from '../config.js'
import { vibrate } from '../audio/engineAudio.js'
import { inputState } from '../input.js'
import { player } from '../player.js'
import { timescale } from '../timescale.js'

// Shoving (Phase 8): G, or the SHOVE button on touch. A short lunge with exaggerated comic
// knockback: a jumper on the roof within reach is thrown back along the view; near a roof
// edge it ends in a slow-motion tip-over (jumpers.shoved asks for it) and a ragdoll
// tumble in the dust. The friendly-shove bonus penalty waits for co-op and money (Phase 13/14).

export function createShove({ camera, riding, train, jumpers, combat, inspection, ui, sfx, particles, lasso, recover }) {
  const st = { cd: 0, lunge: 0, hint: 0 }
  const eye = new Vector3()
  const fwd = new Vector3()
  const v = new Vector3()

  let extraTarget = null // (eye, fwd, reach) => true when a shove hit something else (events.js: the uncoupler)
  const allowed = () => player.riding && riding.mode === 'walk' && !riding.inCab && !riding.boardingCab && !combat.down && !inspection.engaged && !recover.busy

  function shove() {
    if (st.cd > 0 || !allowed()) return false
    st.cd = SHOVE.cooldown
    st.lunge = 1
    camera.getWorldDirection(fwd)
    eye.setFromMatrixPosition(camera.matrixWorld)
    // The nearest jumper in reach, in front.
    let best = null
    let bd = SHOVE.reach
    for (const r of jumpers.aboard) {
      jumpers.worldOf(r, v)
      const dx = v.x - eye.x
      const dz = v.z - eye.z
      const d = Math.hypot(dx, dz)
      if (d > bd || Math.abs(v.y - (eye.y - 1.4)) > 2.2) continue
      const cos = (dx * fwd.x + dz * fwd.z) / (d * Math.hypot(fwd.x, fwd.z) || 1)
      if (cos < SHOVE.cone) continue
      bd = d
      best = r
    }
    vibrate(10)
    if (!best && extraTarget?.(eye, fwd, SHOVE.reach)) {
      // Phase 16d: the uncoupler working the pin from his horse beside the gap: a shove counters him like a shot or a rope.
      timescale.hitStop(SHOVE.hitStop)
      vibrate(...SHOVE.vibrate)
      inputState.look.dy -= 4
      ui.toast('Off you go!', 1)
      return true
    }
    if (!best) {
      sfx.play('shove', null, { gain: 0.35, rate: 1.4 })
      return true
    }
    // The shove direction in the car's frame (the jumper's own).
    const c = train.cars[best.jci]
    const dx = Math.cos(c.yaw) * fwd.x - Math.sin(c.yaw) * fwd.z
    const dz = Math.sin(c.yaw) * fwd.x + Math.cos(c.yaw) * fwd.z
    const out = jumpers.shoved(best, dx, dz)
    timescale.hitStop(SHOVE.hitStop)
    vibrate(...SHOVE.vibrate)
    inputState.look.dy -= 4
    if (out === 'tip') {
      // The tip-over: a beat of silence while he goes (jumpers.update turns it into a ragdoll when he clears the edge).
      ui.toast('Whoa!', 1)
    }
    return true
  }

  window.addEventListener('keydown', (e) => {
    if (e.code !== SHOVE.key || e.repeat || e.target instanceof HTMLInputElement) return
    if (inspection.engaged || riding.inCab) return // G is the firebox door in the cab and a key at the inspection spot
    shove()
  })

  // After the camera: the lunge (a quick push forward and down).
  function afterCamera() {
    if (st.lunge <= 0) return
    const k = Math.sin(st.lunge * Math.PI)
    camera.position.x += fwd.x * 0.28 * k
    camera.position.z += fwd.z * 0.28 * k
    camera.position.y -= 0.06 * k
    camera.rotateX(-0.06 * k)
    camera.updateMatrixWorld()
  }

  return {
    shove,
    afterCamera,
    setExtra(fn) {
      extraTarget = fn
    },
    update(dt) {
      if (st.cd > 0) st.cd -= dt
      if (st.lunge > 0) st.lunge = Math.max(0, st.lunge - dt * 4.5)
      ui.setShove(allowed() && !lasso.holding)
    },
  }
}
