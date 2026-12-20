import './inspect.css'
import { IDCARD, TICKET, paintStamp } from './papers.js'

// The inspection interface (DOM): a panel of large buttons (bottom in portrait,
// right column in landscape; every one at least 44 px, keys shown on desktop), a
// speech bubble for answers, the papers view, a stamp that slams down on each
// decision, a toast, the departure timer chip and the station report card.
// Text and classes are only touched when they change.

const KEYS = { face: '1', hands: '2', boots: '3', papers: 'Q', ask: 'W', hat: 'E', beard: 'R', bag: 'T', posters: 'G', board: 'B', refuse: 'N', arrest: 'M' }

function el(tag, cls, parent, html) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html !== undefined) e.innerHTML = html
  parent?.appendChild(e)
  return e
}

export function createInspectUi(actions) {
  const root = el('div', 'insp hidden', document.body)
  const who = el('div', 'insp-who', root)
  const bubble = el('div', 'insp-bubble hidden', root, '<div class="q"></div><div class="a"></div><div class="v"></div>')
  bubble.addEventListener('click', () => bubble.classList.add('hidden')) // tap to clear the view
  let bubbleT = 0
  const bq = bubble.querySelector('.q')
  const ba = bubble.querySelector('.a')
  const bv = bubble.querySelector('.v')
  const panel = el('div', 'insp-panel', root)
  const buttons = {}
  const btn = (row, key, label, cls = '') => {
    const b = el('button', `insp-btn ${cls}`, row, `<span class="lbl">${label}</span><kbd>${KEYS[key]}</kbd>`)
    b.type = 'button'
    b.addEventListener('click', (e) => {
      e.preventDefault()
      actions[key]?.()
    })
    buttons[key] = b
    return b
  }
  const views = el('div', 'insp-row views', panel)
  // Step back (Esc) leads the first row: never in the top-left corner (Boxity's toolbar is there).
  const back = el('button', 'insp-btn insp-back', views, '&#10005;')
  back.type = 'button'
  back.setAttribute('aria-label', 'Step back')
  back.title = 'Step back (Esc)'
  btn(views, 'face', 'Face', 'view')
  btn(views, 'hands', 'Hands', 'view')
  btn(views, 'boots', 'Boots', 'view')
  btn(views, 'posters', 'Posters', 'posters')
  const checks = el('div', 'insp-row checks', panel)
  btn(checks, 'papers', 'Papers')
  btn(checks, 'ask', 'Ask')
  btn(checks, 'hat', 'Hat off')
  btn(checks, 'beard', 'Tug beard')
  btn(checks, 'bag', 'Bag')
  const decide = el('div', 'insp-row decide', panel)
  btn(decide, 'board', 'Board', 'good')
  btn(decide, 'refuse', 'Refuse', 'meh')
  btn(decide, 'arrest', 'Arrest', 'bad')
  back.addEventListener('click', (e) => {
    e.preventDefault()
    actions.back?.()
  })

  // --- Papers ---
  const papers = el('div', 'insp-papers hidden', document.body)
  const pHead = el('div', 'insp-papers-head', papers, '<span>Papers</span>')
  const lineChip = el('div', 'insp-line', pHead, '<span>Line stamp</span>')
  const lineCv = el('canvas', '', lineChip)
  lineCv.width = 120
  lineCv.height = 120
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

  const last = { show: null, timer: null, warn: null, n: null, who: null, hat: null, beard: null, bag: null, view: null, armed: null }
  const inset = { bottom: 0, right: 0 }
  function measure() {
    if (root.classList.contains('hidden')) {
      inset.bottom = inset.right = 0
      return
    }
    const r = panel.getBoundingClientRect()
    const landscape = window.innerWidth > window.innerHeight
    inset.right = landscape ? Math.max(0, window.innerWidth - r.left) : 0
    inset.bottom = landscape ? 0 : Math.max(0, window.innerHeight - r.top)
  }
  window.addEventListener('resize', () => requestAnimationFrame(measure))

  return {
    show(on) {
      if (last.show === on) return
      last.show = on
      root.classList.toggle('hidden', !on)
      document.body.classList.toggle('inspecting', on)
      if (on) requestAnimationFrame(measure)
      else {
        inset.bottom = inset.right = 0
        bubble.classList.add('hidden')
      }
    },
    get inset() {
      return inset
    },
    setWho(text) {
      if (last.who === text) return
      last.who = text
      who.textContent = text
    },
    // Which checks this passenger allows.
    setChecks(hat, beard, bag) {
      if (last.hat !== hat) buttons.hat.classList.toggle('hidden', !(last.hat = hat))
      if (last.beard !== beard) buttons.beard.classList.toggle('hidden', !(last.beard = beard))
      if (last.bag !== bag) buttons.bag.classList.toggle('hidden', !(last.bag = bag))
    },
    setView(v) {
      if (last.view === v) return
      last.view = v
      for (const k of ['face', 'hands', 'boots']) buttons[k].classList.toggle('on', k === v)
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
    bubbleText(a) {
      ba.textContent = a
    },
    hideBubble() {
      bubble.classList.add('hidden')
    },
    // Papers view (canvases painted by the caller through these).
    papersCanvases: { ticket, id: idCard },
    paintLineStamp(s) {
      const g = lineCv.getContext('2d')
      g.clearRect(0, 0, 120, 120)
      paintStamp(g, 60, 60, 52, s, { rot: 0, seed: 5 })
    },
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
    // Decision stamp: kind 'good' | 'meh' | 'bad'.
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
    // Departure timer: seconds left (null hides), people still to inspect.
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
      report.innerHTML = `<div class="card"><div class="rt">${title}</div><div class="rows">${rows.map(([label, n, kind]) => `<div class="row ${kind}"><span>${label}</span><b>${n}</b></div>`).join('')}</div>${notes.length ? `<div class="notes">${notes.map((n) => `<div>${n}</div>`).join('')}</div>` : ''}<button type="button" class="insp-btn ok">OK</button></div>`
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
      if (bubbleT > 0 && (bubbleT -= dt) <= 0) bubble.classList.add('hidden')
      if (stampT > 0 && (stampT -= dt) <= 0) stamp.classList.add('hidden')
      if (reportOpen && (reportT += dt) > reportSeconds) this.closeReport()
    },
  }
}
