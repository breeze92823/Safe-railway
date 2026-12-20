import './inspect.css'
import { IDCARD, TICKET } from './papers.js'

// The inspection interface (DOM), shown while a passenger stands on the inspection
// spot in front of you (body.engaged):
//   - a crosshair with what it is on ("Shoot the hat off", "Ask where they're headed")
//   - the decision bar at the top: Board / Refuse / Arrest (tap twice) / Posters
//   - touch: FIRE, USE (labelled with what it will do), ZOOM and RELOAD by the right
//     thumb (in place of jump / run / duck); desktop: the keys on the bar and a hint
//   - six chambers, a speech bubble, the papers (ticket and ID side by side), a stamp
//     that slams down on each decision, a toast, the departure timer and the report.
// Tap targets are 44 px or more; text and classes are only touched when they change.

const KEYS = { board: 'B', refuse: 'N', arrest: 'M', posters: 'G' }

function el(tag, cls, parent, html) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html !== undefined) e.innerHTML = html
  parent?.appendChild(e)
  return e
}
function button(parent, cls, html, fn) {
  const b = el('button', `insp-btn ${cls}`, parent, html)
  b.type = 'button'
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    fn?.()
  })
  return b
}

export function createInspectUi(actions) {
  const root = el('div', 'insp hidden', document.body)
  // Crosshair and what it is on.
  const cross = el('div', 'aim-cross', root)
  const label = el('div', 'aim-label hidden', root)
  // Decision bar.
  const bar = el('div', 'insp-bar', root)
  const who = el('div', 'insp-who', bar)
  const row = el('div', 'insp-row', bar)
  const buttons = {}
  for (const [key, text, cls] of [['board', 'Board', 'good'], ['refuse', 'Refuse', 'meh'], ['arrest', 'Arrest', 'bad'], ['posters', 'Posters', 'posters']]) {
    buttons[key] = button(row, cls, `<span class="lbl">${text}</span><kbd>${KEYS[key]}</kbd>`, () => actions[key]?.())
  }
  // Touch pad by the right thumb.
  const pad = el('div', 'insp-pad', root)
  const fire = button(pad, 'pad fire', 'FIRE', () => actions.fire?.())
  const use = button(pad, 'pad use', 'USE', () => actions.use?.())
  const zoom = button(pad, 'pad zoom', 'ZOOM', () => actions.zoom?.())
  const reload = button(pad, 'pad reload', '&#10227;', () => actions.reload?.())
  reload.setAttribute('aria-label', 'Reload')
  // Ammo and the desktop hint.
  const ammo = el('div', 'insp-ammo', root)
  const chambers = Array.from({ length: 6 }, () => el('span', 'ch on', ammo))
  el('div', 'insp-hint', root, '<kbd>Right mouse</kbd> aim &nbsp;<kbd>Click</kbd> shoot the hat &nbsp;<kbd>E</kbd> use &nbsp;<kbd>Q</kbd> reload')
  // Speech bubble.
  const bubble = el('div', 'insp-bubble hidden', root, '<div class="q"></div><div class="a"></div><div class="v"></div>')
  bubble.addEventListener('pointerdown', (e) => {
    e.stopPropagation()
    bubble.classList.add('hidden')
  })
  const bq = bubble.querySelector('.q')
  const ba = bubble.querySelector('.a')
  const bv = bubble.querySelector('.v')
  let bubbleT = 0

  // --- Papers ---
  const papers = el('div', 'insp-papers hidden', document.body)
  const pHead = el('div', 'insp-papers-head', papers, '<span>Ticket and ID: the same name?</span>')
  const pClose = el('button', 'insp-btn insp-papers-close', pHead, 'Done')
  pClose.type = 'button'
  const pTrack = el('div', 'insp-papers-track', papers)
  const ticket = el('canvas', 'insp-paper', pTrack)
  ticket.width = TICKET.w
  ticket.height = TICKET.h
  const idCard = el('canvas', 'insp-paper', pTrack)
  idCard.width = IDCARD.w
  idCard.height = IDCARD.h
  pClose.addEventListener('click', () => actions.papers?.())
  papers.addEventListener('click', (e) => {
    if (e.target === papers || e.target === pTrack) actions.papers?.()
  })

  // --- Stamp, toast, timer, report ---
  const stamp = el('div', 'insp-stamp hidden', document.body)
  const flash = el('div', 'insp-flash', document.body)
  const toast = el('div', 'insp-toast hidden', document.body)
  const timer = el('div', 'insp-timer hidden', document.body, '<span class="clock"></span><span class="t"></span><span class="n"></span>')
  const tT = timer.querySelector('.t')
  const tN = timer.querySelector('.n')
  const report = el('div', 'insp-report hidden', document.body)
  let toastT = 0
  let stampT = 0
  let reportT = 0
  let reportOpen = false

  const last = { show: null, timer: null, warn: null, n: null, who: null, label: null, hot: null, use: null, armed: null, ammo: -1, zoom: null }

  return {
    show(on) {
      if (last.show === on) return
      last.show = on
      root.classList.toggle('hidden', !on)
      document.body.classList.toggle('engaged', on)
      if (!on) bubble.classList.add('hidden')
    },
    setWho(text) {
      if (last.who === text) return
      last.who = text
      who.textContent = text
    },
    // What the crosshair is on: text (null: nothing), kind 'fire' | 'use' | 'no'; the USE button's word.
    target(text, kind, useWord) {
      const key = text ? `${kind}:${text}` : null
      if (last.label !== key) {
        last.label = key
        label.classList.toggle('hidden', !text)
        if (text) {
          label.textContent = text
          label.className = `aim-label ${kind}`
        }
        cross.className = `aim-cross ${text ? kind : ''}`
      }
      const u = useWord ?? 'USE'
      if (last.use !== u) {
        last.use = u
        use.textContent = u
        use.classList.toggle('live', u !== 'USE')
      }
      const hot = kind === 'fire'
      if (last.hot !== hot) fire.classList.toggle('live', (last.hot = hot))
    },
    setAmmo(n, reloading) {
      const k = reloading ? -1 : n
      if (last.ammo === k) return
      last.ammo = k
      chambers.forEach((c, i) => c.classList.toggle('on', !reloading && i < n))
      ammo.classList.toggle('reloading', reloading)
    },
    setZoom(on) {
      if (last.zoom !== on) zoom.classList.toggle('on', (last.zoom = on))
    },
    // Arrest armed (second tap confirms).
    setArmed(on) {
      if (last.armed === on) return
      last.armed = on
      buttons.arrest.classList.toggle('armed', on)
      buttons.arrest.querySelector('.lbl').textContent = on ? 'Confirm!' : 'Arrest'
    },
    press(key) {
      const b = buttons[key]
      if (!b) return
      b.classList.remove('pressed')
      void b.offsetWidth
      b.classList.add('pressed')
    },
    bubble(q, a, v) {
      bubbleT = 5 + a.length * 0.04
      bubble.classList.remove('hidden', 'pop')
      void bubble.offsetWidth
      bubble.classList.add('pop')
      bq.textContent = q ?? ''
      bq.classList.toggle('hidden', !q)
      ba.textContent = a
      bv.textContent = v ?? ''
      bv.classList.toggle('hidden', !v)
    },
    hideBubble() {
      bubble.classList.add('hidden')
    },
    papersCanvases: { ticket, id: idCard },
    papers(open) {
      papers.classList.toggle('hidden', !open)
      if (open) {
        papers.classList.remove('opening')
        void papers.offsetWidth
        papers.classList.add('opening')
      }
    },
    get papersOpen() {
      return !papers.classList.contains('hidden')
    },
    stamp(text, kind) {
      stamp.className = `insp-stamp ${kind}`
      stamp.textContent = text
      void stamp.offsetWidth
      stamp.classList.add('slam')
      stampT = 1.1
      if (kind === 'bad') {
        flash.classList.remove('on')
        void flash.offsetWidth
        flash.classList.add('on')
      }
    },
    toast(text, seconds = 1.6) {
      toast.textContent = text
      toast.classList.remove('hidden')
      toastT = seconds
    },
    timer(s, n, warn) {
      const on = s !== null
      if (last.timer !== (on ? Math.ceil(s) : null)) {
        last.timer = on ? Math.ceil(s) : null
        timer.classList.toggle('hidden', !on)
        if (on) {
          const k = Math.max(0, Math.ceil(s))
          tT.textContent = `${Math.floor(k / 60)}:${String(k % 60).padStart(2, '0')}`
        }
      }
      if (on && last.n !== n) {
        last.n = n
        tN.textContent = n > 0 ? `${n} waiting` : 'all done'
      }
      if (last.warn !== warn) timer.classList.toggle('warn', (last.warn = warn))
    },
    report(title, rows, notes, onClose) {
      report.innerHTML = `<div class="card"><div class="rt">${title}</div><div class="rows">${rows.map(([lab, n, kind]) => `<div class="row ${kind}"><span>${lab}</span><b>${n}</b></div>`).join('')}</div>${notes.length ? `<div class="notes">${notes.map((n) => `<div>${n}</div>`).join('')}</div>` : ''}<button type="button" class="insp-btn ok">OK</button></div>`
      report.classList.remove('hidden')
      reportOpen = true
      reportT = 0
      const close = () => {
        if (!reportOpen) return
        reportOpen = false
        report.classList.add('hidden')
        onClose?.()
      }
      report.querySelector('.ok').addEventListener('click', close)
      report.onclick = (e) => e.target === report && close()
      this.closeReport = close
    },
    closeReport() {},
    get reportOpen() {
      return reportOpen
    },
    update(dt, reportSeconds) {
      if (toastT > 0 && (toastT -= dt) <= 0) toast.classList.add('hidden')
      if (stampT > 0 && (stampT -= dt) <= 0) stamp.classList.add('hidden')
      if (bubbleT > 0 && (bubbleT -= dt) <= 0) bubble.classList.add('hidden')
      if (reportOpen && (reportT += dt) > reportSeconds) this.closeReport()
    },
  }
}
