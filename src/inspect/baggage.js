import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import { INSPECTION, STATION } from '../config.js'
import { mulberry32 } from '../textures.js'

// Baggage. The passenger's bag lands on the inspection table and its lid swings open
// (one small pooled mesh, shown only meanwhile); the search itself is a 2D view of
// the open bag: drag the clutter aside, tap anything to read what it is. Nothing is
// labelled a red flag: dynamite, a rope with a mask, a big sack of gold or the
// passenger's own Wanted poster speak for themselves; a pistol with a permit is a
// rancher's. The view is redrawn only when something moves (no per-frame work).

const SERIF = '"Rockwell", "Georgia", "Times New Roman", serif'

// --- Item sprites (drawn centred at 0,0 in a w x h box) ---
function sprite(g, it, w, h) {
  const k = it.kind
  const rr = (x, y, ww, hh, r, fill, stroke) => {
    g.beginPath()
    g.roundRect(x, y, ww, hh, r)
    g.fillStyle = fill
    g.fill()
    if (stroke) {
      g.strokeStyle = stroke
      g.lineWidth = Math.max(1, w * 0.02)
      g.stroke()
    }
  }
  const ell = (x, y, rx, ry, fill) => {
    g.beginPath()
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    g.fillStyle = fill
    g.fill()
  }
  const x0 = -w / 2
  const y0 = -h / 2
  switch (k) {
    case 'shirt':
      rr(x0, y0, w, h, w * 0.08, it.color ?? '#e8e0cc', 'rgba(0,0,0,0.25)')
      g.strokeStyle = 'rgba(0,0,0,0.25)'
      g.beginPath()
      g.moveTo(-w * 0.18, y0)
      g.lineTo(0, y0 + h * 0.22)
      g.lineTo(w * 0.18, y0)
      g.stroke()
      for (let i = 0; i < 4; i++) ell(0, y0 + h * (0.32 + i * 0.16), w * 0.025, w * 0.025, '#8a7a5a')
      break
    case 'scarf':
      rr(x0, -h * 0.25, w, h * 0.5, h * 0.2, '#7a2a2a', 'rgba(0,0,0,0.3)')
      for (let i = 1; i < 6; i++) g.fillRect(x0 + (w * i) / 6, -h * 0.25, w * 0.03, h * 0.5)
      break
    case 'socks':
      rr(x0, y0, w * 0.45, h, w * 0.1, '#8a8478', 'rgba(0,0,0,0.3)')
      rr(x0 + w * 0.5, y0 + h * 0.1, w * 0.45, h * 0.9, w * 0.1, '#7a7468', 'rgba(0,0,0,0.3)')
      break
    case 'novel':
    case 'bible': {
      rr(x0, y0, w, h, w * 0.05, k === 'bible' ? '#1c1816' : '#c8a040', 'rgba(0,0,0,0.4)')
      g.fillStyle = k === 'bible' ? '#c9a040' : '#3a2a14'
      if (k === 'bible') {
        g.fillRect(-w * 0.04, -h * 0.28, w * 0.08, h * 0.5)
        g.fillRect(-w * 0.18, -h * 0.14, w * 0.36, h * 0.08)
      } else {
        g.font = `700 ${Math.round(Math.min(h * 0.14, w * 0.24))}px ${SERIF}`
        g.textAlign = 'center'
        g.fillText('WILD', 0, -h * 0.1)
        g.fillText('WEST', 0, h * 0.1)
      }
      break
    }
    case 'letters':
      for (let i = 0; i < 3; i++) {
        rr(x0 + i * 4, y0 + i * 4, w - 8, h - 8, 2, '#f0e6cc', 'rgba(0,0,0,0.3)')
      }
      g.strokeStyle = 'rgba(0,0,0,0.3)'
      g.beginPath()
      g.moveTo(x0 + 8, y0 + 8)
      g.lineTo(0, 0)
      g.lineTo(w / 2, y0 + 8)
      g.stroke()
      g.fillStyle = '#8a2a1a'
      g.fillRect(-w * 0.05, -h * 0.5, w * 0.1, h)
      break
    case 'comb':
      rr(x0, y0, w * 0.55, h, 3, '#d8c8a0', 'rgba(0,0,0,0.3)')
      g.fillStyle = '#4a3020'
      g.fillRect(x0 + w * 0.62, y0, w * 0.38, h * 0.25)
      for (let i = 0; i < 9; i++) g.fillRect(x0 + w * 0.62 + i * w * 0.042, y0 + h * 0.25, w * 0.02, h * 0.5)
      break
    case 'bread':
      ell(-w * 0.12, 0, w * 0.38, h * 0.42, '#b0763a')
      g.strokeStyle = '#7a4a20'
      for (let i = -2; i <= 2; i++) {
        g.beginPath()
        g.moveTo(-w * 0.12 + i * w * 0.12, -h * 0.25)
        g.lineTo(-w * 0.12 + i * w * 0.12 + w * 0.06, h * 0.2)
        g.stroke()
      }
      g.beginPath()
      g.moveTo(w * 0.28, -h * 0.2)
      g.lineTo(w * 0.5, h * 0.3)
      g.lineTo(w * 0.15, h * 0.3)
      g.closePath()
      g.fillStyle = '#e8c860'
      g.fill()
      break
    case 'cup':
    case 'tobacco':
      ell(0, 0, w * 0.48, h * 0.48, k === 'cup' ? '#a8acb0' : '#6a4a2a')
      ell(0, 0, w * 0.38, h * 0.38, k === 'cup' ? '#7a7e84' : '#8a6a3a')
      break
    case 'harmonica':
      rr(x0, y0, w, h, 3, '#b8bcc0', 'rgba(0,0,0,0.4)')
      g.fillStyle = '#2a2a2a'
      for (let i = 0; i < 8; i++) g.fillRect(x0 + w * 0.08 + i * w * 0.11, -h * 0.12, w * 0.06, h * 0.24)
      break
    case 'medicine':
      for (let i = 0; i < 3; i++) {
        rr(x0 + i * w * 0.34, y0 + h * 0.15, w * 0.28, h * 0.85, 4, ['#3a5a2a', '#5a3a1a', '#2a3a5a'][i], 'rgba(0,0,0,0.4)')
        g.fillStyle = '#efe2c0'
        g.fillRect(x0 + i * w * 0.34 + 3, y0 + h * 0.45, w * 0.28 - 6, h * 0.25)
      }
      break
    case 'purse':
      ell(0, h * 0.08, w * 0.45, h * 0.4, '#6a4428')
      g.fillStyle = '#c9a040'
      g.fillRect(-w * 0.3, -h * 0.35, w * 0.6, h * 0.1)
      break
    case 'pistol': {
      g.fillStyle = '#3a3c40'
      g.fillRect(x0, y0 + h * 0.18, w * 0.7, h * 0.2) // barrel
      ell(x0 + w * 0.62, y0 + h * 0.32, w * 0.1, h * 0.17, '#4a4c50') // cylinder
      g.beginPath()
      g.moveTo(x0 + w * 0.6, y0 + h * 0.35)
      g.lineTo(x0 + w * 0.95, y0 + h * 0.3)
      g.lineTo(x0 + w * 0.98, y0 + h * 0.92)
      g.lineTo(x0 + w * 0.8, y0 + h * 0.95)
      g.lineTo(x0 + w * 0.72, y0 + h * 0.55)
      g.closePath()
      g.fillStyle = '#6a4428'
      g.fill()
      if (it.caption.includes('permit')) {
        g.save()
        g.rotate(0.12)
        rr(x0 + w * 0.05, y0 + h * 0.5, w * 0.5, h * 0.45, 2, '#efe2c0', 'rgba(0,0,0,0.3)')
        g.fillStyle = '#2a1c10'
        g.font = `700 ${Math.round(h * 0.11)}px ${SERIF}`
        g.textAlign = 'center'
        g.fillText('PERMIT', x0 + w * 0.3, y0 + h * 0.66)
        g.restore()
      }
      break
    }
    case 'rope':
      g.strokeStyle = '#b8945a'
      g.lineWidth = Math.max(2, w * 0.06)
      for (let i = 0; i < 4; i++) {
        g.beginPath()
        g.ellipse(0, 0, w * (0.46 - i * 0.07), h * (0.46 - i * 0.07), 0, 0, Math.PI * 2)
        g.stroke()
      }
      break
    case 'mask':
      ell(0, 0, w * 0.5, h * 0.42, '#141212')
      ell(-w * 0.2, -h * 0.05, w * 0.1, h * 0.09, '#5a4a3a')
      ell(w * 0.2, -h * 0.05, w * 0.1, h * 0.09, '#5a4a3a')
      break
    case 'dynamite':
      for (let i = 0; i < 3; i++) rr(x0, y0 + i * h * 0.3, w * 0.88, h * 0.26, h * 0.1, '#b02a1e', 'rgba(0,0,0,0.4)')
      g.fillStyle = '#f0e6d0'
      g.fillRect(x0 + w * 0.3, y0, w * 0.14, h * 0.86)
      g.strokeStyle = '#2a2a2a'
      g.lineWidth = 2
      for (let i = 0; i < 3; i++) {
        g.beginPath()
        g.moveTo(x0 + w * 0.88, y0 + i * h * 0.3 + h * 0.13)
        g.lineTo(x0 + w, y0 + i * h * 0.3 + h * 0.05)
        g.stroke()
      }
      break
    case 'gold':
      ell(0, h * 0.06, w * 0.48, h * 0.44, '#8a6a3a')
      g.fillStyle = '#5a4020'
      g.fillRect(-w * 0.1, -h * 0.45, w * 0.2, h * 0.14)
      g.fillStyle = '#f0c040'
      g.font = `700 ${Math.round(h * 0.34)}px ${SERIF}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('$', 0, h * 0.1)
      for (let i = 0; i < 5; i++) ell(w * (0.25 + i * 0.05), h * (0.38 - (i % 2) * 0.05), w * 0.06, h * 0.05, '#e8b830')
      break
    case 'poster':
      rr(x0, y0, w, h, 2, '#ecdcb2', 'rgba(0,0,0,0.35)')
      g.strokeStyle = 'rgba(0,0,0,0.2)'
      g.beginPath()
      g.moveTo(0, y0)
      g.lineTo(0, -y0)
      g.stroke()
      g.fillStyle = '#2a1c10'
      g.font = `900 ${Math.round(h * 0.2)}px ${SERIF}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('WANTED', 0, -h * 0.25)
      g.font = `600 ${Math.round(h * 0.09)}px ${SERIF}`
      g.fillText((it.name ?? '').replace(/ ".*" /, ' '), 0, h * 0.2)
      ell(0, h * 0.0, w * 0.12, h * 0.1, 'rgba(52,38,26,0.5)')
      break
    default:
      rr(x0, y0, w, h, 4, '#a08a6a', 'rgba(0,0,0,0.3)')
  }
}

// Item size (fraction of the bag's width, aspect h/w).
const SIZE = { shirt: [0.34, 0.8], scarf: [0.4, 0.4], socks: [0.18, 0.7], novel: [0.16, 1.4], bible: [0.15, 1.35], letters: [0.2, 0.7], comb: [0.2, 0.4], bread: [0.22, 0.6], cup: [0.12, 1], tobacco: [0.11, 1], harmonica: [0.16, 0.35], medicine: [0.2, 0.7], purse: [0.13, 0.9], pistol: [0.26, 0.6], rope: [0.2, 0.95], mask: [0.16, 0.7], dynamite: [0.22, 0.6], gold: [0.2, 0.95], poster: [0.18, 1.1] }

export function createBaggage({ scene, stations, sfx }) {
  // --- 3D: a bag on the table, lid opening ---
  const bagMat = new MeshStandardMaterial({ color: '#6a4428', roughness: 0.8 })
  const liningMat = new MeshStandardMaterial({ color: '#3a2a22', roughness: 1 })
  const bag = new Group()
  const body = new Mesh(new BoxGeometry(0.52, 0.2, 0.32), bagMat)
  body.position.y = 0.1
  const lining = new Mesh(new BoxGeometry(0.48, 0.02, 0.28), liningMat)
  lining.position.y = 0.19
  const hinge = new Group()
  hinge.position.set(0, 0.2, -0.16)
  const lid = new Mesh(new BoxGeometry(0.52, 0.05, 0.32), bagMat)
  lid.position.set(0, 0.025, 0.16)
  hinge.add(lid)
  bag.add(body, lining, hinge)
  bag.visible = false
  for (const m of [body, lid, lining]) m.castShadow = true
  scene.add(bag)
  const T = { x: 0, y: 0, z: 0, yaw: 0 }
  let lidT = 0
  let lidWant = 0
  let st = null

  // --- 2D search view ---
  const root = document.createElement('div')
  root.className = 'bag-search hidden'
  root.innerHTML = `<div class="bag-head"><span class="bag-title">Baggage</span><button type="button" class="insp-btn bag-done">Done</button></div><canvas class="bag-canvas"></canvas><div class="bag-caption">Drag things aside. Tap anything to look at it.</div>`
  document.body.appendChild(root)
  const cv = root.querySelector('canvas')
  const g = cv.getContext('2d')
  const caption = root.querySelector('.bag-caption')
  const title = root.querySelector('.bag-title')
  let items = []
  let selected = null
  let open = false
  let onDone = null
  let dirty = false
  let W = 0
  let H = 0
  let dpr = 1

  function layout(list, seed) {
    const rand = mulberry32(seed)
    const notable = list.filter((i) => !i.clutter)
    const clutter = list.filter((i) => i.clutter)
    const out = []
    const place = (it, x, y, top) => {
      const [sw, asp] = SIZE[it.kind] ?? [0.18, 0.8]
      out.push({ ...it, x, y, w: sw, h: sw * asp, rot: (rand() - 0.5) * 0.6, top })
    }
    // Notable things at the bottom, scattered; clutter over them (and elsewhere).
    for (const it of notable) place(it, 0.18 + rand() * 0.64, 0.2 + rand() * 0.6, false)
    clutter.forEach((it, i) => {
      const under = out[i % Math.max(1, notable.length)]
      if (i < notable.length && under) place(it, under.x + (rand() - 0.5) * 0.06, under.y + (rand() - 0.5) * 0.06, true)
      else place(it, 0.15 + rand() * 0.7, 0.15 + rand() * 0.7, true)
    })
    return out
  }

  function resize() {
    const r = cv.getBoundingClientRect()
    dpr = Math.min(2, window.devicePixelRatio || 1)
    W = Math.max(1, Math.round(r.width))
    H = Math.max(1, Math.round(r.height))
    cv.width = Math.round(W * dpr)
    cv.height = Math.round(H * dpr)
    dirty = true
  }

  // The bag's inside fills the canvas (normalised x, y in 0..1 across its width/height).
  function draw() {
    dirty = false
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.fillStyle = '#2a1c14'
    g.fillRect(0, 0, W, H)
    g.fillStyle = '#4a2e22'
    g.beginPath()
    g.roundRect(W * 0.04, H * 0.05, W * 0.92, H * 0.9, 14)
    g.fill()
    g.strokeStyle = '#1c120c'
    g.lineWidth = 4
    g.stroke()
    // Lining stitches.
    g.setLineDash([6, 6])
    g.strokeStyle = 'rgba(200, 160, 110, 0.35)'
    g.lineWidth = 1.5
    g.strokeRect(W * 0.07, H * 0.09, W * 0.86, H * 0.82)
    g.setLineDash([])
    for (const it of items) {
      const w = it.w * W
      const h = it.h * W
      g.save()
      g.translate(it.x * W, it.y * H)
      g.rotate(it.rot)
      g.shadowColor = 'rgba(0, 0, 0, 0.45)'
      g.shadowBlur = 8
      g.shadowOffsetY = 3
      sprite(g, it, w, h)
      g.restore()
      if (it === selected) {
        g.save()
        g.translate(it.x * W, it.y * H)
        g.rotate(it.rot)
        g.strokeStyle = '#ffe08a'
        g.lineWidth = 3
        g.strokeRect(-w / 2 - 5, -h / 2 - 5, w + 10, h + 10)
        g.restore()
      }
    }
  }
  function frame() {
    if (dirty && open) draw()
    if (open) requestAnimationFrame(frame)
  }

  // Topmost item under (px, py) css px.
  function hit(px, py) {
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i]
      const dx = px - it.x * W
      const dy = py - it.y * H
      const c = Math.cos(-it.rot)
      const s = Math.sin(-it.rot)
      const lx = dx * c - dy * s
      const ly = dx * s + dy * c
      if (Math.abs(lx) <= (it.w * W) / 2 + 6 && Math.abs(ly) <= (it.h * W) / 2 + 6) return i
    }
    return -1
  }
  const drag = { id: -1, i: -1, sx: 0, sy: 0, ox: 0, oy: 0, moved: false }
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    const r = cv.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    const i = hit(x, y)
    if (i < 0) return
    cv.setPointerCapture(e.pointerId)
    // Bring it to the top.
    const it = items.splice(i, 1)[0]
    items.push(it)
    drag.id = e.pointerId
    drag.i = items.length - 1
    drag.sx = x
    drag.sy = y
    drag.ox = it.x
    drag.oy = it.y
    drag.moved = false
    dirty = true
  })
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag.id) return
    const r = cv.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    if (!drag.moved && Math.hypot(x - drag.sx, y - drag.sy) > 6) {
      drag.moved = true
      sfx.play('rummage', null)
    }
    if (!drag.moved) return
    const it = items[drag.i]
    it.x = Math.max(0.02, Math.min(0.98, drag.ox + (x - drag.sx) / W))
    it.y = Math.max(0.03, Math.min(0.97, drag.oy + (y - drag.sy) / H))
    dirty = true
  })
  const up = (e) => {
    if (e.pointerId !== drag.id) return
    const it = items[drag.i]
    drag.id = -1
    if (!drag.moved && it) {
      selected = it
      caption.textContent = it.caption
      caption.classList.add('on')
      sfx.play('paper_turn', null)
    }
    dirty = true
  }
  cv.addEventListener('pointerup', up)
  cv.addEventListener('pointercancel', up)
  root.querySelector('.bag-done').addEventListener('click', () => close())
  window.addEventListener('resize', () => open && requestAnimationFrame(resize))

  function close() {
    if (!open) return
    open = false
    root.classList.add('hidden')
    lidWant = 0
    sfx.play('clasp', null)
    onDone?.()
  }

  return {
    // p: the passenger (their dossier's bag), done: called when closed.
    open(p, done) {
      st = p.st
      bagMat.color.set(p.look.bagColor ?? '#6a4428')
      bag.visible = true
      lidT = 0
      lidWant = 1
      onDone = done
      items = layout(p.dossier.bag ?? [], p.look.seed + 77)
      selected = null
      caption.textContent = 'Drag things aside. Tap anything to look at it.'
      caption.classList.remove('on')
      title.textContent = p.look.bag === 'doctor' ? "Doctor's bag" : p.look.bag === 'carpet' ? 'Carpet bag' : 'Suitcase'
      sfx.play('clasp', null)
      // The 2D view slides in once the lid is up.
      setTimeout(() => {
        if (!lidWant) return
        open = true
        root.classList.remove('hidden')
        requestAnimationFrame(() => {
          resize()
          frame()
        })
      }, 380)
    },
    close,
    hide() {
      bag.visible = false
    },
    get isOpen() {
      return open
    },
    update(dt) {
      if (!bag.visible) return
      lidT = Math.max(0, Math.min(1, lidT + Math.sign(lidWant - lidT) * dt * 3))
      hinge.rotation.x = -lidT * 1.9
      if (st) {
        const t = INSPECTION.table
        stations.toRender(st, t.u, t.v, STATION.platform.top + t.h, T)
        bag.position.set(T.x, T.y, T.z)
        bag.rotation.y = T.yaw
      }
      if (lidWant === 0 && lidT <= 0.01) bag.visible = false
    },
  }
}
