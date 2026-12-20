import './combat.css'
import { inputState } from '../input.js'

// The fight interface (DOM): crosshair (with what it is on), six chambers, the touch pad
// (FIRE / ZOOM / RELOAD where the inspection pad has them, plus JUMP and DUCK), a draw /
// holster button on touch, the health bar (shown in a fight or just after a hit), red at
// the screen edge on a hit, the knocked-down screen and a desktop key hint.
// Classes and text are only touched when they change (no layout work per frame).

function el(tag, cls, parent, html) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html !== undefined) e.innerHTML = html
  parent?.appendChild(e)
  return e
}
function button(parent, cls, html, down, up) {
  const b = el('button', `cmb-btn ${cls}`, parent, html)
  b.type = 'button'
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    down?.(b)
  })
  if (up) {
    const end = (e) => {
      e.preventDefault()
      up(b)
    }
    b.addEventListener('pointerup', end)
    b.addEventListener('pointercancel', end)
  }
  return b
}

export function createCombatUi(actions) {
  const root = el('div', 'cmb', document.body)
  const cross = el('div', 'cmb-cross hidden', root)
  const label = el('div', 'cmb-label hidden', root)
  const ammo = el('div', 'cmb-ammo hidden', root)
  const chambers = Array.from({ length: 6 }, () => el('span', 'ch on', ammo))
  const pad = el('div', 'cmb-pad hidden', root)
  const fire = button(pad, 'fire', 'FIRE', () => actions.fire())
  const zoom = button(pad, 'zoom', 'ZOOM', () => actions.zoom())
  const reload = button(pad, 'reload', '&#10227;', () => actions.reload())
  reload.setAttribute('aria-label', 'Reload')
  // Phase 10: swap revolver / rifle (shown once the rifle is owned).
  const swap = button(pad, 'swap hidden', '&#8644;', () => actions.swap())
  swap.setAttribute('aria-label', 'Swap guns')
  button(pad, 'jump', 'JUMP', () => {
    inputState.jump = true
  })
  const duck = button(pad, 'duck', 'DUCK', (b) => {
    inputState.duck = !inputState.duck
    b.classList.toggle('on', inputState.duck)
  })
  const gun = button(root, 'cmb-gun hidden', 'GUN', () => actions.toggle())
  const health = el('div', 'cmb-health off', root, '<span>&#10084;</span><div class="bar"><div class="fill"></div></div>')
  const fill = health.querySelector('.fill')
  const hurt = el('div', 'cmb-hurt', root)
  const down = el('div', 'cmb-down hidden', root, '<div>Knocked down!</div><div class="s">Getting back up...</div>')
  const hint = el('div', 'cmb-hint hidden', root, '<kbd>V</kbd> holster &nbsp;<kbd>Click</kbd> fire &nbsp;<kbd>Right mouse</kbd> aim &nbsp;<kbd>Q</kbd> reload')
  const toast = el('div', 'cmb-toast hidden', root)
  let toastT = 0
  let hurtK = 0
  const last = { armed: null, gun: null, drawn: null, ammo: -1, rounds: 6, hot: null, no: null, text: null, zoom: null, hp: -1, show: null, low: null, down: null, swap: null, weapon: '' }
  const set = (k, v) => {
    if (last[k] === v) return false
    last[k] = v
    return true
  }

  return {
    // Drawn aboard (the fight HUD) vs not.
    setArmed(on) {
      if (!set('armed', on)) return
      for (const e of [cross, ammo, pad, hint]) e.classList.toggle('hidden', !on)
      document.body.classList.toggle('armed', on)
      if (!on) {
        label.classList.add('hidden')
        last.text = null
        // The pad's DUCK toggle is not the cluster's: let go of a duck held from the pad.
        if (duck.classList.contains('on')) {
          duck.classList.remove('on')
          inputState.duck = false
        }
      }
    },
    // The touch draw/holster button: shown while the gun may be drawn.
    setGunButton(show, drawn) {
      if (set('gun', show)) gun.classList.toggle('hidden', !show)
      if (set('drawn', drawn)) {
        gun.classList.toggle('drawn', drawn)
        gun.textContent = drawn ? 'HOLSTER' : 'GUN'
        gun.style.fontSize = drawn ? '10px' : ''
      }
    },
    // Phase 10: the swap button and which gun's rounds the chambers show (the rifle holds 5).
    setSwap(show, weapon, rounds) {
      if (set('swap', show)) swap.classList.toggle('hidden', !show)
      if (set('weapon', weapon)) {
        last.rounds = rounds
        last.ammo = -2
        ammo.classList.toggle('rifle', weapon === 'rifle')
        chambers.forEach((c, i) => c.classList.toggle('hidden', i >= rounds))
      }
    },
    setAmmo(n, reloading) {
      const k = reloading ? -1 : n
      if (!set('ammo', k)) return
      chambers.forEach((c, i) => c.classList.toggle('on', !reloading && i < n))
      ammo.classList.toggle('reloading', reloading)
    },
    // What the crosshair is on: hot (a rider), no (folks: the gun stays down), text.
    target(hot, no, text) {
      if (set('hot', hot)) {
        cross.classList.toggle('hot', hot)
        fire.classList.toggle('hot', hot)
      }
      if (set('no', no)) cross.classList.toggle('no', no)
      if (set('text', text)) {
        label.classList.toggle('hidden', !text)
        if (text) label.textContent = text
      }
    },
    setZoom(on) {
      if (set('zoom', on)) zoom.classList.toggle('on', on)
    },
    // Health 0..1; show: the bar is on screen.
    health(k, show) {
      const q = Math.round(k * 100)
      if (set('hp', q)) fill.style.transform = `scaleX(${k})`
      if (set('show', show)) health.classList.toggle('off', !show)
      if (set('low', k < 0.3)) health.classList.toggle('low', k < 0.3)
    },
    hurt(amount = 1) {
      hurtK = Math.min(1, hurtK + amount)
    },
    setDown(on) {
      if (!set('down', on)) return
      down.classList.remove('hidden')
      down.classList.toggle('on', on)
    },
    toast(text, seconds = 1.4) {
      toast.textContent = text
      toast.classList.remove('hidden')
      toastT = seconds
    },
    update(dt) {
      if (hurtK > 0) {
        hurtK = Math.max(0, hurtK - dt * 2.6)
        hurt.style.opacity = hurtK.toFixed(2)
      }
      if (toastT > 0 && (toastT -= dt) <= 0) toast.classList.add('hidden')
    },
  }
}
