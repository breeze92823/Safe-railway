import './lasso.css'

// The lasso, shove and rescue interface (DOM): the tool swap button, the swing button (touch:
// hold to swing, let go to throw), the aim ring with what it is on and the swing charge, the
// shove button, the climb-aboard mash button with its meter, a toast, the key hint and the
// fade for "left behind". Classes, text and transforms are touched only when they change.

function el(tag, cls, parent, html) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html !== undefined) e.innerHTML = html
  parent?.appendChild(e)
  return e
}
function press(parent, cls, html, down, up) {
  const b = el('button', `las-btn ${cls} hidden`, parent, html)
  b.type = 'button'
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    try {
      b.setPointerCapture(e.pointerId)
    } catch {
      // Fine without capture.
    }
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

export function createLassoUi(actions) {
  const root = el('div', 'las', document.body)
  const cross = el('div', 'las-cross hidden', root)
  const label = el('div', 'las-label hidden', root)
  const charge = el('div', 'las-charge hidden', root, '<div></div>')
  const chargeFill = charge.firstChild
  const tool = press(root, 'las-tool', 'LASSO', () => actions.toggle())
  const swing = press(root, 'las-swing', 'SWING', () => actions.swingStart(), () => actions.swingEnd())
  const shove = press(root, 'las-shove', 'SHOVE', () => actions.shove())
  const mash = press(root, 'las-mash', 'PULL!', () => actions.mash())
  const meter = el('div', 'las-meter hidden', root, '<div></div>')
  const meterFill = meter.firstChild
  const title = el('div', 'las-title hidden', root)
  const toast = el('div', 'las-toast hidden', root)
  const hint = el('div', 'las-hint hidden', root, '<kbd>Click</kbd> hold to swing, let go to throw &nbsp;<kbd>1</kbd> revolver &nbsp;<kbd>G</kbd> shove')
  const fade = el('div', 'las-fade', root)
  let toastT = 0
  const last = { show: null, swing: null, tool: null, shove: null, mash: null, hot: null, text: null, charge: -1, ready: null, meter: -1, title: null, hint: null, fade: null, aim: null }
  const set = (k, v) => {
    if (last[k] === v) return false
    last[k] = v
    return true
  }
  const vis = (e, on) => e.classList.toggle('hidden', !on)

  return {
    setSelected(on) {
      if (!set('tool', on)) return
      tool.classList.toggle('on', on)
    },
    setSwinging(on) {
      swing.classList.toggle('on', on)
    },
    // show: the lasso is out (or a rope is). usable: it may be used now (the tool button shows).
    show(out, usable) {
      if (set('show', out)) {
        vis(cross, out)
        vis(swing, out)
        vis(hint, out)
        if (!out) {
          vis(label, false)
          vis(charge, false)
          last.text = null
        }
      }
      if (set('aim', usable)) vis(tool, usable)
    },
    // label: what the ring is on ('' none), hot: 0/1, ready: 0..1 swing charge (0 hides it).
    aim(text, hot, ready) {
      if (set('hot', hot)) cross.classList.toggle('hot', !!hot)
      if (set('text', text)) {
        vis(label, !!text)
        if (text) label.textContent = text
      }
      const q = Math.round(ready * 20)
      if (set('charge', q)) {
        vis(charge, q > 0)
        chargeFill.style.transform = `scaleX(${ready})`
        if (set('ready', ready >= 1)) charge.classList.toggle('ready', ready >= 1)
      }
    },
    setShove(on) {
      if (set('shove', on)) vis(shove, on)
    },
    // The rope-climb mash: shown with its meter (0..1) and a title.
    setMash(on, k = 0, text = '') {
      if (set('mash', on)) {
        vis(mash, on)
        vis(meter, on)
        vis(title, on)
      }
      if (!on) return
      const q = Math.round(k * 50)
      if (set('meter', q)) meterFill.style.transform = `scaleX(${k})`
      if (set('title', text)) title.textContent = text
    },
    toast(text, seconds = 1.4) {
      toast.textContent = text
      toast.classList.remove('hidden')
      toastT = seconds
    },
    setFade(on) {
      if (set('fade', on)) fade.classList.toggle('on', on)
    },
    update(dt) {
      if (toastT > 0 && (toastT -= dt) <= 0) toast.classList.add('hidden')
    },
  }
}
