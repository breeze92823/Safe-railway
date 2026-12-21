import { CanvasTexture, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import { STATION, WANTED } from '../config.js'
import { onRebase } from '../origin.js'
import { player } from '../player.js'
import { fontReady } from '../propkit.js'
import { mulberry32 } from '../textures.js'
import { releaseKeys } from '../input.js'
import { sketchFace } from '../passengers/faces.js'

// The Wanted board on each station platform and its full-screen view.
//
// Posters are drawn ONCE per outlaw when a station is placed, each into its own
// cached canvas (a fixed pool: 4 per pooled station, never reallocated). The board
// face is one more canvas per station, composed once from those posters, on one
// textured plane (one draw call while the station is drawn). The full-screen view
// shows the cached poster canvases themselves: nothing is redrawn per frame or per
// view, and no texture is created when it opens.
//
// Open it: walk up to the board and press E, or tap READ POSTERS (touch). Swipe or
// use the arrows / A D to move between posters; Esc, E or the close button shut it.

const W = WANTED
const PW = W.poster.w
const PH = W.poster.h
const SERIF = '"Rockwell", "Georgia", "Times New Roman", serif'
const MAX = 4

// --- Poster painter ----------------------------------------------------------------------
function fit(g, text, weight, size, maxW, family = SERIF) {
  let s = size
  g.font = `${weight} ${s}px ${family}`
  while (g.measureText(text).width > maxW && s > 10) {
    s -= 1
    g.font = `${weight} ${s}px ${family}`
  }
  return s
}

export function paintPoster(canvas, c) {
  const g = canvas.getContext('2d')
  const k = PW / 480 // layout below is in a 480 x 672 frame
  const C = W.colors
  const rand = mulberry32((c.seed ?? 1) + 5)
  g.save()
  g.setTransform(k, 0, 0, k, 0, 0)
  // Paper: base, speckles, a stain or two, darker edges, a torn corner.
  g.fillStyle = C.paper
  g.fillRect(0, 0, 480, 672)
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(90, 60, 30, ${0.03 + rand() * 0.06})`
    g.fillRect(rand() * 480, rand() * 672, 1 + rand() * 2, 1 + rand() * 2)
  }
  for (let i = 0; i < 2; i++) {
    const x = rand() * 480
    const y = rand() * 672
    const r = 30 + rand() * 60
    const grd = g.createRadialGradient(x, y, r * 0.2, x, y, r)
    grd.addColorStop(0, 'rgba(150, 100, 40, 0.10)')
    grd.addColorStop(0.8, 'rgba(150, 100, 40, 0.06)')
    grd.addColorStop(1, 'rgba(150, 100, 40, 0)')
    g.fillStyle = grd
    g.fillRect(0, 0, 480, 672)
  }
  const edge = g.createRadialGradient(240, 336, 230, 240, 336, 470)
  edge.addColorStop(0, 'rgba(120, 80, 30, 0)')
  edge.addColorStop(1, 'rgba(120, 80, 30, 0.35)')
  g.fillStyle = edge
  g.fillRect(0, 0, 480, 672)
  g.strokeStyle = C.ink
  g.lineWidth = 4
  g.strokeRect(16, 16, 448, 640)
  g.lineWidth = 1.5
  g.strokeRect(24, 24, 432, 624)

  // Header.
  g.fillStyle = C.ink
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  fit(g, 'WANTED', 900, 96, 400)
  g.fillText('WANTED', 240, 112)
  g.fillStyle = C.red
  fit(g, `FOR ${c.outlaw.crime.toUpperCase()}`, 700, 24, 400)
  g.fillText(`FOR ${c.outlaw.crime.toUpperCase()}`, 240, 146)
  if (c.outlaw.daily) {
    // The day's poster (Phase 17a): a gold ribbon across the top corner and a bigger reward line.
    g.save()
    g.translate(60, 60)
    g.rotate(-0.55)
    g.fillStyle = '#b8921f'
    g.fillRect(-70, -17, 140, 34)
    g.fillStyle = '#2a1c10'
    fit(g, "TODAY'S POSTER", 800, 17, 128)
    g.textBaseline = 'middle'
    g.fillText("TODAY'S POSTER", 0, 1)
    g.restore()
    g.textBaseline = 'alphabetic'
    g.textAlign = 'center'
  }

  // The sketch, framed.
  const fx = 70
  const fy = 162
  const fw = 340
  const fh = 300
  g.fillStyle = 'rgba(255, 250, 235, 0.35)'
  g.fillRect(fx, fy, fw, fh)
  g.save()
  g.beginPath()
  g.rect(fx, fy, fw, fh)
  g.clip()
  sketchFace(g, c, 240, fy + 156, 158, C.pencil)
  g.restore()
  g.strokeStyle = C.ink
  g.lineWidth = 2
  g.strokeRect(fx, fy, fw, fh)

  // Name and traits.
  g.fillStyle = C.ink
  fit(g, c.outlaw.name.toUpperCase(), 800, 36, 420)
  g.fillText(c.outlaw.name.toUpperCase(), 240, 504)
  g.textAlign = 'left'
  let y = 543
  for (const t of c.outlaw.traits) {
    fit(g, `•  ${t}`, 600, 27, 400)
    g.fillText(`•  ${t}`, 46, y)
    y += 33
  }
  g.textAlign = 'center'
  g.fillStyle = 'rgba(42, 28, 16, 0.8)'
  fit(g, 'Seen on this line. Tell the conductor.', 'italic 500', 17, 400)
  g.fillText('Seen on this line. Tell the conductor.', 240, 644)
  g.restore()
}

// --- Board face: the posters pinned on boards --------------------------------------------
function paintBoard(canvas, posters, n) {
  const g = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  const C = W.colors
  const rand = mulberry32(n * 31 + 7)
  g.fillStyle = C.board
  g.fillRect(0, 0, w, h)
  for (let x = 0; x < w; x += 64) {
    g.fillStyle = rand() < 0.5 ? C.boardDark : C.board
    g.globalAlpha = 0.45
    g.fillRect(x, 0, 62, h)
    g.globalAlpha = 1
    g.fillStyle = 'rgba(0, 0, 0, 0.35)'
    g.fillRect(x + 62, 0, 2, h)
  }
  if (!n) {
    g.fillStyle = C.paper
    g.font = `700 48px ${SERIF}`
    g.textAlign = 'center'
    g.fillText('NO NOTICES', w / 2, h / 2)
    return
  }
  const gap = 18
  const sw = Math.min(((h - 36) * PW) / PH, (w - 48 - gap * (n - 1)) / n)
  const sh = sw * (PH / PW)
  const x0 = (w - (sw * n + gap * (n - 1))) / 2
  const y0 = (h - sh) / 2
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (sw + gap)
    g.save()
    g.translate(x + sw / 2, y0 + sh / 2)
    g.rotate((rand() - 0.5) * 0.07)
    g.fillStyle = 'rgba(0, 0, 0, 0.35)'
    g.fillRect(-sw / 2 + 4, -sh / 2 + 6, sw, sh)
    g.drawImage(posters[i], -sw / 2, -sh / 2, sw, sh)
    g.fillStyle = '#3a3430'
    for (const sx of [-1, 1]) {
      g.beginPath()
      g.arc(sx * (sw / 2 - 10), -sh / 2 + 10, 4, 0, Math.PI * 2)
      g.fill()
    }
    g.restore()
  }
}

// A caught outlaw's poster: a red CAUGHT stamp across it (Phase 6).
function paintCaught(canvas) {
  const g = canvas.getContext('2d')
  g.save()
  g.translate(canvas.width / 2, canvas.height * 0.42)
  g.rotate(-0.32)
  g.globalAlpha = 0.85
  g.strokeStyle = W.colors.red
  g.fillStyle = W.colors.red
  g.lineWidth = canvas.width * 0.018
  const w = canvas.width * 0.78
  const h = canvas.width * 0.24
  g.strokeRect(-w / 2, -h / 2, w, h)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  fit(g, 'CAUGHT', 900, h * 0.72, w * 0.86)
  g.fillText('CAUGHT', 0, h * 0.04)
  g.restore()
}

export function createWanted({ scene, stations, hud, sfx }) {
  const geometry = new PlaneGeometry(W.width, W.height)
  const boards = stations.pool.map(() => {
    const canvas = document.createElement('canvas')
    canvas.width = W.texture.w
    canvas.height = W.texture.h
    const tex = new CanvasTexture(canvas)
    tex.colorSpace = SRGBColorSpace
    tex.anisotropy = 4
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ map: tex, roughness: 0.9 }))
    mesh.matrixAutoUpdate = false
    mesh.receiveShadow = true
    mesh.visible = false
    scene.add(mesh)
    const posters = Array.from({ length: MAX }, () => {
      const p = document.createElement('canvas')
      p.width = PW
      p.height = PH
      p.className = 'wanted-poster'
      return p
    })
    return { canvas, tex, mesh, posters, outlaws: [], st: null, serial: -1 }
  })

  const at = { x: 0, y: 0, z: 0, yaw: 0 }
  function position(b) {
    if (!b.st) return
    stations.toRender(b.st, W.u, W.v - 0.05, STATION.platform.top + W.y + W.height / 2, at)
    b.mesh.position.set(at.x, at.y, at.z)
    b.mesh.rotation.set(0, at.yaw - Math.PI / 2, 0) // face -v: toward the track
    b.mesh.updateMatrix()
    b.mesh.updateMatrixWorld()
  }

  function paint(b) {
    b.todo = 0
    const n = Math.min(MAX, b.outlaws.length)
    for (let i = 0; i < n; i++) {
      paintPoster(b.posters[i], b.outlaws[i])
      if (b.outlaws[i].caught) paintCaught(b.posters[i])
    }
    paintBoard(b.canvas, b.posters, n)
    b.tex.needsUpdate = true
  }
  // A new station's board is painted a poster per frame (update), not all in the frame the station is placed (it is placed far
  // ahead, out of sight). b.todo: posters still to paint + 1 for the board; 0 when done. finish() paints the rest at once.
  function paintStep(b) {
    const n = Math.min(MAX, b.outlaws.length)
    const i = n + 1 - b.todo
    if (i < n) {
      paintPoster(b.posters[i], b.outlaws[i])
      if (b.outlaws[i].caught) paintCaught(b.posters[i])
    } else {
      paintBoard(b.canvas, b.posters, n)
      b.tex.needsUpdate = true
    }
    b.todo--
  }
  function finish(b) {
    while (b.todo > 0) paintStep(b)
  }

  function place(st) {
    const b = boards[st.id]
    b.st = st
    b.serial = st.serial
    b.outlaws = (st.outlaws ?? []).slice(0, MAX)
    position(b)
    b.todo = Math.min(MAX, b.outlaws.length) + 1
    // Repaint once the web font is in (the posters themselves use a system serif;
    // this only matters if the first paint raced the page load).
    fontReady.then(() => b.serial === st.serial && paint(b))
  }
  stations.onPlace(place)
  for (const st of stations.pool) if (st.active) place(st)
  onRebase(() => boards.forEach(position))

  // --- Full-screen view ---
  const root = document.createElement('div')
  root.className = 'wanted hidden'
  root.innerHTML = `
    <div class="wanted-top"><span class="wanted-title"></span><span class="wanted-count"></span></div>
    <div class="wanted-track"></div>
    <button type="button" class="wanted-btn wanted-prev" aria-label="Previous poster">&#8249;</button>
    <button type="button" class="wanted-btn wanted-next" aria-label="Next poster">&#8250;</button>
    <button type="button" class="wanted-btn wanted-close" aria-label="Close">&#10005;</button>
    <div class="wanted-hint">Swipe or use <kbd>A</kbd> <kbd>D</kbd> &nbsp;·&nbsp; <kbd>Esc</kbd> to close</div>`
  document.body.appendChild(root)
  const track = root.querySelector('.wanted-track')
  const title = root.querySelector('.wanted-title')
  const count = root.querySelector('.wanted-count')
  let open = null // the board being read
  let index = 0

  function shown() {
    return open ? Math.min(MAX, open.outlaws.length) : 0
  }
  function setIndex(i, smooth = true) {
    const n = shown()
    if (!n) return
    const next = Math.max(0, Math.min(n - 1, i))
    if (next !== index) sfx.play('paper_turn', null)
    index = next
    const el = track.children[index]
    if (el) track.scrollTo({ left: el.offsetLeft - (track.clientWidth - el.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' })
    count.textContent = n > 1 ? `${index + 1} / ${n}` : ''
  }
  // Follow swipes: the poster nearest the middle is the current one.
  let scrollTimer = 0
  track.addEventListener('scroll', () => {
    clearTimeout(scrollTimer)
    scrollTimer = setTimeout(() => {
      const mid = track.scrollLeft + track.clientWidth / 2
      let best = 0
      let bd = Infinity
      ;[...track.children].forEach((el, i) => {
        const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid)
        if (d < bd) {
          bd = d
          best = i
        }
      })
      if (best !== index) {
        index = best
        sfx.play('paper_turn', null)
        const n = shown()
        count.textContent = n > 1 ? `${index + 1} / ${n}` : ''
      }
    }, 90)
  })

  function openBoard(b) {
    if (open || !b) return
    finish(b)
    open = b
    releaseKeys()
    if (document.pointerLockElement) document.exitPointerLock?.()
    const n = shown()
    track.replaceChildren(...b.posters.slice(0, n)) // the cached canvases themselves
    title.textContent = `Wanted at ${b.st?.name ?? 'this station'}`
    root.classList.remove('hidden')
    root.classList.add('opening')
    requestAnimationFrame(() => root.classList.remove('opening'))
    index = -1
    requestAnimationFrame(() => setIndex(0, false))
    sfx.play('paper_open', null)
  }
  function close() {
    if (!open) return
    open = null
    root.classList.add('hidden')
    sfx.play('paper_close', null)
  }
  root.querySelector('.wanted-close').addEventListener('click', close)
  root.querySelector('.wanted-prev').addEventListener('click', () => setIndex(index - 1))
  root.querySelector('.wanted-next').addEventListener('click', () => setIndex(index + 1))
  // Tap the dark around the posters to close.
  root.addEventListener('click', (e) => {
    if (e.target === root || e.target === track) close()
  })
  // Rotating the phone keeps the same poster in the middle.
  window.addEventListener('resize', () => open && requestAnimationFrame(() => setIndex(index, false)))
  // Keys while open: handled here first, never reaching the game (or the portal menu).
  window.addEventListener(
    'keydown',
    (e) => {
      if (!open) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat) return
      if (e.code === 'Escape' || e.code === 'KeyE' || e.code === 'KeyX') close()
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') setIndex(index - 1)
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') setIndex(index + 1)
    },
    true,
  )

  // --- Reach: standing on the platform in front of the board ---
  let near = null
  const loc = { u: 0, v: 0 }
  function update() {
    for (const b of boards) {
      const vis = !!b.st && !!b.st.mesh?.visible && b.serial === b.st.serial // drawn with its station
      if (vis && b.todo) finish(b) // never shown half painted
      if (b.mesh.visible !== vis) b.mesh.visible = vis
    }
    for (const b of boards) {
      if (b.todo) {
        paintStep(b)
        break
      }
    }
    near = null
    const st = stations.current
    const b = boards[st.id]
    if (b.st === st && st.active && !player.riding) {
      const p = player.position
      stations.toLocal(st, p.x, p.z, loc)
      const du = loc.u - W.u
      const dv = W.v - loc.v // in front of the face (track side)
      const onPlatform = Math.abs(p.y - (st.y + STATION.platform.top)) < 0.6
      if (onPlatform && Math.abs(du) < W.width / 2 + 0.6 && dv > 0 && dv < W.range) near = b
    }
    hud.setRead(near && !open ? 'Press <kbd>E</kbd> to read the Wanted posters' : null, 'READ POSTERS')
  }

  return {
    update,
    open: () => openBoard(near ?? boards[stations.current.id]),
    read: () => near && openBoard(near),
    close,
    get isOpen() {
      return !!open
    },
    get near() {
      return !!near
    },
    // An outlaw was caught: stamp their poster (and the board) CAUGHT.
    markCaught(look) {
      look.caught = true
      for (const b of boards) if (b.outlaws.includes(look)) paint(b)
    },
    // Dev: the poster canvases of the current station.
    posters: () => boards[stations.current.id].posters.slice(0, shown() || boards[stations.current.id].outlaws.length),
  }
}
