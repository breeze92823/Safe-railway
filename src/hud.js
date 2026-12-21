import './hud.css'
import { onReservedAreas } from './bloxity.js'
import { railMenu } from './railMenu.js'

// Phase 2 HUD. DOM is built once; every per-frame setter compares against the
// last value and only touches the DOM when something changed (no layout churn,
// no allocations in the frame loop).
//   - pressure echo: only for a player outside the cab, only out of the green band
//   - cab readout: coal, tank, boiler water, next platform, green run (in the cab)
//   - prompt / climb button, key help, crosshair + hover label (desktop)
//   - banners (Smooth Stop, overshoot, burst...), shovel timing ring
//   - boiler patch: steam veil, timer bar, a ring per leaking seam
//   - touch cab panel: throttle + brake sliders, shovel/door/whistle/water/leave
//   - touch context button (CLIMB IN, BOARD, CLIMB, LET GO, STEP OFF) beside the prompt

const ZONE_LABEL = { cold: 'COLD', low: 'LOW', green: 'GREEN', hot: 'HOT', red: 'RED', burst: 'BURST' }

function el(tag, className, parent, html) {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (html !== undefined) e.innerHTML = html
  parent?.appendChild(e)
  return e
}
const show = (e, on) => e.classList.toggle('hidden', !on)

// A button driven by pointer events (works for touch, pen and mouse): down(b), up(b).
function holdButton(parent, className, html, down, up) {
  const b = el('button', `hud-btn ${className}`, parent, html)
  b.type = 'button'
  let id = null
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (id !== null) return
    id = e.pointerId
    try {
      b.setPointerCapture(id)
    } catch {
      // Gone already.
    }
    down?.(b)
  })
  const end = (e) => {
    if (e.pointerId !== id) return
    id = null
    up?.(b)
  }
  b.addEventListener('pointerup', end)
  b.addEventListener('pointercancel', end)
  return b
}

// Vertical lever slider: value lo..hi from bottom to top; onChange(v) while dragged.
function slider(parent, className, label, lo, hi, onChange) {
  const s = el('div', `slider ${className}`, parent)
  const fill = el('div', 'fill', s)
  const rev = lo < 0 ? el('div', 'rev', s, 'REV') : null
  el('div', 'lbl', s, label)
  const thumb = el('div', 'thumb', s)
  let id = null
  const set = (e) => {
    const r = s.getBoundingClientRect()
    const t = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    let v = lo + t * (hi - lo)
    if (lo < 0 && v < 0 && v > lo * 0.5) v = 0 // detent between forward and reverse
    onChange(v)
  }
  s.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    id = e.pointerId
    try {
      s.setPointerCapture(id)
    } catch {
      // Ignore.
    }
    set(e)
  })
  s.addEventListener('pointermove', (e) => e.pointerId === id && set(e))
  const end = (e) => {
    if (e.pointerId === id) id = null
  }
  s.addEventListener('pointerup', end)
  s.addEventListener('pointercancel', end)
  let lastT = -1
  let lastF = -1
  return {
    el: s,
    // target: where the lever is pushed (thumb); actual: the lever itself (fill).
    show(target, actual) {
      const t = Math.round(((target - lo) / (hi - lo)) * 1000) / 10
      const f = Math.round(((Math.max(0, actual) - Math.max(0, lo)) / (hi - Math.max(0, lo))) * 1000) / 10
      if (t !== lastT) {
        thumb.style.top = `${100 - t}%`
        lastT = t
      }
      if (f !== lastF) {
        fill.style.height = `${f * (rev ? 0.82 : 1)}%`
        fill.style.bottom = rev ? '18%' : '0'
        lastF = f
      }
    },
  }
}

export function createHud(actions) {
  const root = el('div', 'hud', document.body)
  const docStyle = document.documentElement.style

  // Portrait phones: the status strip, the chips row, the note and the shop stack in one column under
  // Boxity's chat (.hud-flow; `display: contents` elsewhere, so the wide layouts are unchanged). Its
  // bottom edge (--flow-b) is where the middle band for Gus, banners and alerts starts.
  const flow = el('div', 'hud-flow', root)
  const chips = el('div', 'hud-chips', root) // ROUTE MAP / CREW / LEDGER: one menu button on the right edge in portrait
  railMenu(chips, '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>', 'Map, crew and ledger')
  let hudTop = 64
  const updateFlow = () => {
    const r = flow.getBoundingClientRect()
    const b = r.height > 0 ? Math.round(r.bottom + 8) : hudTop
    docStyle.setProperty('--flow-b', `${b}px`)
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(updateFlow).observe(flow)
  window.addEventListener('resize', () => requestAnimationFrame(updateFlow))

  // Keep the HUD out of Boxity's toolbar and chat rectangles.
  onReservedAreas((areas) => {
    const w = window.innerWidth
    let top = 12
    let clearL = 0
    let barB = 0
    let chatR = 0
    for (const a of areas) {
      if (a.left + a.width > w - 180) top = Math.max(top, a.top + a.height + 8)
      if (a.id === 'chat' || a.left === 0) clearL = Math.max(clearL, a.left + a.width + 8)
      if (a.top <= 1) barB = Math.max(barB, a.top + a.height)
      else if (a.left <= 1) chatR = Math.max(chatR, a.left + a.width)
    }
    hudTop = Math.round(top)
    root.style.setProperty('--hud-top', `${hudTop}px`)
    root.style.setProperty('--clear-l', `${Math.round(Math.min(clearL, w * 0.45))}px`)
    // The narrow column right of the chat feed (portrait): the cash badge and the skip chip live there.
    docStyle.setProperty('--hud-top', `${hudTop}px`)
    docStyle.setProperty('--bar-b', `${Math.round(barB)}px`)
    docStyle.setProperty('--chat-r', `${Math.round(Math.min(chatR, w * 0.75))}px`)
    requestAnimationFrame(updateFlow)
  })

  // --- Right column (desktop / landscape); the top status strip in portrait ---
  const col = el('div', 'hud-col', flow)
  const echo = el('div', 'echo hidden', col)
  const echoDial = el('div', 'dial', echo)
  const echoText = el('span', '', echo)
  const readout = el('div', 'readout hidden', col)
  const rows = {}
  for (const [k, label, short] of [['coal', 'Coal', 'Coal'], ['tank', 'Tank', 'Tank'], ['water', 'Boiler water', 'Boiler'], ['platform', 'Station', 'Station'], ['green', 'Green run', 'Green']]) {
    const tile = el('div', `ro ro-${k}`, readout)
    el('span', '', tile, `<i class="lf">${label}</i><i class="ls">${short}</i>`)
    rows[k] = el('b', '', tile)
  }

  // --- Prompt, keys, crosshair ---
  const prompt = el('div', 'prompt hidden', root)
  const prompt2 = el('div', 'prompt second hidden', root)
  const prompt3 = el('div', 'prompt second hidden', root)
  const keys = el(
    'div',
    'keys hidden',
    root,
    '<kbd>E</kbd><kbd>Q</kbd> throttle &nbsp;<kbd>X</kbd><kbd>Z</kbd> brake<br><kbd>C</kbd> shovel (hold, release in the green)<br><kbd>G</kbd> firebox door &nbsp;<kbd>H</kbd> whistle &nbsp;<kbd>J</kbd> water &nbsp;<kbd>V</kbd> reverse<br><kbd>F</kbd> leave the cab &nbsp;walk out the back to the tender',
  )
  const cross = el('div', 'cross hidden', root)
  const hover = el('div', 'hover hidden', root)

  // --- Banner ---
  const bannerWrap = el('div', 'banner-wrap hidden', root)
  let bannerTimer = 0
  let keysTimer = 0

  // --- Shovel ring ---
  const ring = el('div', 'shovel-ring hidden', root, 'SHOVEL')

  // --- Patch ---
  const veil = el('div', 'steam-veil', root)
  const patchBar = el('div', 'patch-bar hidden', root, '<div class="pt">Patch the boiler! Hammer every leak</div><div class="bar"><div class="fill"></div></div>')
  const patchText = patchBar.querySelector('.pt')
  const patchFill = patchBar.querySelector('.fill')
  const seams = []

  // --- Touch: context button and cab panel ---
  const climb = holdButton(root, 'climb hidden', '', () => actions.board())
  const pull = holdButton(root, 'climb pull hidden', '', () => actions.pullDown(), () => actions.pullUp())
  const read = holdButton(root, 'climb pull read hidden', '', () => actions.read())
  const panel = el('div', 'cab-panel', root)
  const throttle = slider(panel, 'throttle', 'THR', -0.35, 1, (v) => actions.throttle(v))
  const brake = slider(panel, 'brake', 'BRK', 0, 1, (v) => actions.brake(v))
  const grid = el('div', 'cab-grid', panel)
  const shovelBtn = holdButton(grid, 'shovel', 'SHOVEL', () => actions.shovelDown(), () => actions.shovelUp())
  const doorBtn = holdButton(grid, 'door', 'DOOR', () => actions.door())
  const whistleBtn = holdButton(grid, 'whistle', 'WHISTLE', () => actions.whistle(true), () => actions.whistle(false))
  const waterBtn = holdButton(grid, 'water', 'WATER', () => actions.valve())
  const reverseBtn = holdButton(grid, 'reverse', 'REVERSE', () => actions.reverse())
  holdButton(grid, 'leave', 'LEAVE', () => actions.leave())

  // Last-shown values, so the DOM is only touched on change.
  const last = { read: null, pull: null, fill: -1, echo: '', echoP: -1, riding: null, prompt: null, hover: null, cross: null, ring: -2, sweet: null, door: null, reverse: null, valve: null, whistle: null, rows: {}, patch: null }

  function setRow(k, text, low) {
    if (last.rows[k] === text) return
    last.rows[k] = text
    rows[k].textContent = text
    rows[k].classList.toggle('low', !!low)
  }

  return {
    setRiding(on) {
      if (last.riding === on) return
      last.riding = on
      root.classList.toggle('in-cab', on)
      document.body.classList.toggle('in-cab', on)
      show(readout, on)
      show(keys, on)
      keysTimer = on ? 15 : 0 // the key help steps aside after a while
    },
    // html: desktop prompt or null; the touch context button shows with it, labelled `label`.
    setPrompt(html, label = '') {
      if (last.prompt === html) return
      last.prompt = html
      show(prompt, !!html)
      show(climb, !!html)
      if (html) {
        prompt.innerHTML = html
        climb.textContent = label
      }
    },
    // A second, hold-to-use context action (the water tower chain): desktop prompt + touch button.
    setPull(html, label = '') {
      if (last.pull === html) return
      last.pull = html
      show(prompt2, !!html)
      show(pull, !!html)
      if (html) {
        prompt2.innerHTML = html
        pull.textContent = label
      } else actions.pullUp()
    },
    // A tap-to-use context action (read the Wanted board): desktop prompt + touch button.
    setRead(html, label = '') {
      if (last.read === html) return
      last.read = html
      show(prompt3, !!html)
      show(read, !!html)
      if (html) {
        prompt3.innerHTML = html
        read.textContent = label
      }
    },
    // zone: boiler zone or null to hide. p: pressure 0..1.
    setEcho(zone, p) {
      const key = zone ?? ''
      if (key !== last.echo) {
        last.echo = key
        show(echo, !!zone)
        if (zone) {
          echo.className = `echo ${zone}`
          echoText.className = `z-${zone}`
          echoText.textContent = zone === 'burst' ? 'BOILER BURST!' : `PRESSURE ${ZONE_LABEL[zone]}`
        }
      }
      const q = Math.round(p * 100)
      if (zone && q !== last.echoP) {
        last.echoP = q
        echoDial.style.setProperty('--p', (q / 100).toFixed(2))
      }
    },
    readout(coal, tank, water, platform, green) {
      setRow('coal', `${Math.ceil(coal)}`, coal < 6)
      setRow('tank', `${Math.round(tank * 100)}%`, tank < 0.15)
      setRow('water', `${Math.round(water * 100)}%`, water < 0.3)
      setRow('platform', platform === null ? '-' : platform < 0 ? `${Math.round(-platform)} m back` : `${platform < 1000 ? Math.round(platform) + ' m' : (platform / 1000).toFixed(1) + ' km'}`)
      setRow('green', green < 1000 ? `${Math.round(green)} m` : `${(green / 1000).toFixed(2)} km`)
    },
    setCrosshair(on, hot, label) {
      const c = on ? (hot ? 2 : 1) : 0
      if (c !== last.cross) {
        last.cross = c
        show(cross, on)
        cross.classList.toggle('hot', !!hot)
      }
      const h = on && label ? label : null
      if (h !== last.hover) {
        last.hover = h
        show(hover, !!h)
        if (h) hover.innerHTML = h
      }
    },
    banner(title, sub = '', kind = '', seconds = 2.6) {
      bannerWrap.innerHTML = `<div class="banner ${kind}"><div class="t">${title}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`
      show(bannerWrap, true)
      bannerTimer = seconds
    },
    // f: 0..1 charge (null hides), window: [w0, w1], sweet: inside it now.
    shovel(f, w0, w1, sweet) {
      const q = f === null ? -1 : Math.round(f * 100) / 100
      if (q !== last.ring) {
        if ((q < 0) !== (last.ring < 0)) show(ring, q >= 0)
        last.ring = q
        if (q >= 0) {
          ring.style.setProperty('--f', q)
          ring.style.setProperty('--w0', w0)
          ring.style.setProperty('--w1', w1)
          shovelBtn.style.setProperty('--f', q)
        } else shovelBtn.style.setProperty('--f', 0)
      }
      if (sweet !== last.sweet) {
        last.sweet = sweet
        ring.classList.toggle('sweet', sweet)
        shovelBtn.classList.toggle('sweet', sweet)
      }
    },
    controls(sim) {
      throttle.show(sim.throttleTarget, sim.throttle)
      brake.show(sim.brakeTarget, sim.brakeForce)
      if (sim.doorOpen !== last.door) doorBtn.classList.toggle('on', (last.door = sim.doorOpen))
      const rv = sim.throttleTarget < -0.02
      if (rv !== last.reverse) reverseBtn.classList.toggle('on', (last.reverse = rv))
      if (sim.valveOpen !== last.valve) waterBtn.classList.toggle('on', (last.valve = sim.valveOpen))
      if (sim.whistle !== last.whistle) whistleBtn.classList.toggle('on', (last.whistle = sim.whistle))
    },
    // patch: { time, seams } or null; screen: Float32Array of x, y, visible per seam (css px).
    patch(patch, total, screen, riding, onHit) {
      const on = !!patch
      if (on !== last.patch) {
        last.patch = on
        show(patchBar, on)
        if (!on) for (const s of seams) show(s, false)
      }
      veil.classList.toggle('on', on && riding)
      if (!on) return
      const fq = Math.round(Math.max(0, patch.time / total) * 200)
      if (fq !== last.fill) {
        last.fill = fq
        patchFill.style.transform = `scaleX(${fq / 200})`
      }
      let left = 0
      for (let i = 0; i < patch.seams.length; i++) if (patch.seams[i] > 0) left++
      const text = riding ? `Patch the boiler! ${left} leak${left === 1 ? '' : 's'} - ${Math.ceil(patch.time)} s` : `Boiler burst! Get to the cab - ${Math.ceil(patch.time)} s`
      if (patchText.textContent !== text) patchText.textContent = text
      for (let i = 0; i < patch.seams.length; i++) {
        let s = seams[i]
        if (!s) {
          s = el('button', 'seam hidden', root)
          s.type = 'button'
          s.addEventListener('pointerdown', (e) => {
            e.preventDefault()
            e.stopPropagation()
            onHitRef.fn?.(i)
            s.classList.remove('hit')
            void s.offsetWidth
            s.classList.add('hit')
          })
          seams[i] = s
        }
        const vis = riding && patch.seams[i] > 0 && screen[i * 3 + 2] > 0
        show(s, vis)
        if (vis) {
          s.style.left = `${Math.round(screen[i * 3])}px`
          s.style.top = `${Math.round(screen[i * 3 + 1])}px`
          const t = `${patch.seams[i]}`
          if (s.textContent !== t) s.textContent = t
        }
      }
      onHitRef.fn = onHit
    },
    update(dt) {
      if (keysTimer > 0) {
        keysTimer -= dt
        if (keysTimer <= 0) show(keys, false)
      }
      if (bannerTimer > 0) {
        bannerTimer -= dt
        if (bannerTimer <= 0) show(bannerWrap, false)
      }
    },
  }
}
const onHitRef = { fn: null }
