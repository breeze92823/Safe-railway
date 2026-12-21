import { waitForAll, showLoading } from '../loadingScreen.js' // first import: loading screen up before the hub builds
import { ACESFilmicToneMapping, PerspectiveCamera, SRGBColorSpace, Vector3, WebGLRenderer, Scene, PCFSoftShadowMap } from 'three'
import { COARSE_POINTER, ECONOMY, SAVE } from '../config.js'
import * as bloxity from '../bloxity.js'
import { createHubAvatars } from './hubAvatars.js'
import { createHubNet, devUser } from './hubNet.js'
import { createHubUi } from './hubUi.js'
import { createHubWorld, routeName } from './hubWorld.js'

// Junction Town (hub.html): the lobby. Walk around with everyone else (their Bloxity looks drawn), step
// onto one of four platforms to start or join a crew, and leave with it when the countdown ends. The
// hub room (backend src/hub) owns the slots; the game itself stays in index.html (solo or ?crew=<room>).

bloxity.init()
bloxity.installPlatformFeatures({ emote: (id) => controls.emote(id), stopEmote: () => controls.emote('') }) // ad breaks pause the hub; the lobby is a banner-ad screen
bloxity.adScreen('lobby')
bloxity.registerFeature('play_with_friends') // ?instantMultiplayer=true opens a private hub room (hubNet.js)
try {
  sessionStorage.removeItem('ifr-in-game') // back in the hub: the next visit to index.html comes here first
} catch {
  // storage blocked
}
const q = new URLSearchParams(location.search)
const quality = q.get('q') === 'low' || (COARSE_POINTER && q.get('q') !== 'high') ? (q.get('q') === 'low' ? 'low' : 'medium') : 'high'

const renderer = new WebGLRenderer({ antialias: !COARSE_POINTER, powerPreference: 'high-performance' })
renderer.outputColorSpace = SRGBColorSpace
renderer.toneMapping = ACESFilmicToneMapping
renderer.toneMappingExposure = 0.95
renderer.shadowMap.enabled = quality !== 'low'
renderer.shadowMap.type = PCFSoftShadowMap
const dprCap = quality === 'low' ? 1 : COARSE_POINTER ? 1.5 : 2
// Adaptive resolution: the render scale drops while frames are slow and climbs back when there is headroom.
let dpr = Math.min(devicePixelRatio, dprCap)
const DPR_MIN = Math.min(dpr, quality === 'low' ? 0.6 : 0.75)
const resize = () => {
  renderer.setPixelRatio(dpr)
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.fov = camera.aspect < 0.8 ? 72 : 62 // portrait phones see more of the plaza
  camera.updateProjectionMatrix()
}
const scene = new Scene()
const camera = new PerspectiveCamera(62, 1, 0.1, 700)
document.body.appendChild(renderer.domElement)
addEventListener('resize', resize)
resize()

const net = createHubNet()
const loadGate = waitForAll(['town', 'connect', 'fonts'], { label: (n) => ({ town: 'Building Junction Town...', connect: 'Connecting...', fonts: 'Loading fonts...' })[n] })
document.fonts?.ready.then(() => loadGate.ready('fonts'), () => loadGate.ready('fonts'))
const FALLBACK_LAYOUT = { bounds: { x: 44, zMin: -27, zMax: 30 }, spawn: { x: 0, z: 12, yaw: Math.PI }, platforms: [-30, -10, 10, 30].map((x) => ({ x, z: -16, hx: 5, hz: 4 })) }
const world = createHubWorld({ scene, layout: FALLBACK_LAYOUT, quality, renderer })
const avatars = createHubAvatars({ scene, maxFull: quality === 'low' ? 7 : COARSE_POINTER ? 10 : 16 })

// --- me ---
const me = { x: FALLBACK_LAYOUT.spawn.x, z: FALLBACK_LAYOUT.spawn.z, yaw: Math.PI, speed: 0, emote: '', emoteT: 0, name: bloxity.displayName(), avatar: '' }
let camYaw = 0
let camPitch = 0.42
const CAM_DIST = 7.5
let progress = { unlocked: [1], selected: 1, done: false }
const keys = new Set()
const stickVec = { x: 0, y: 0 }

function lookJson() {
  try {
    const look = bloxity.authState.user ? { equipped: bloxity.getEquippedAvatar(), proportions: bloxity.getProportions(), skin: bloxity.getSkinTextureUrl() } : null
    let a = look ? JSON.stringify(look) : ''
    if (a.length > 2900) a = JSON.stringify({ equipped: look.equipped })
    return a.length > 2900 ? '' : a
  } catch {
    return ''
  }
}
function refreshMe() {
  me.name = bloxity.displayName()
  me.avatar = lookJson()
  net.sendProfile(me.avatar)
}
bloxity.onAvatarChanged(() => {
  refreshMe()
  avatars.rebuildMe()
})

const controls = {
  // A Boxity emote id ('' = stop): the emote picker is Boxity's; the hub only plays it and tells the others.
  emote(id) {
    me.emote = id
    me.emoteT = id ? 60 : 0
    net.emote(id)
  },
}
const ui = createHubUi({ net, controls, getUnlocked: () => progress.unlocked, getSelected: () => progress.selected, onGuideDone: () => void saveGuideDone() })

// The how-to card is shown to new players only: finishing or skipping it is saved on the backend
// (op `hubguide`) for signed-in players, and in localStorage for guests / when the server is out of reach.
const GUIDE_KEY = 'hubGuideDone'
const guideLocal = () => {
  try {
    return localStorage.getItem(GUIDE_KEY) === '1'
  } catch {
    return false
  }
}
async function saveGuideDone() {
  try {
    localStorage.setItem(GUIDE_KEY, '1')
  } catch {
    // private mode: the backend flag still holds for signed-in players
  }
  try {
    const a = await authHeader()
    if (!a || !net.st.http) return
    await fetch(`${net.st.http}/api/railway/ops`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: a }, body: JSON.stringify({ ops: [{ id: `hub-guide-${Date.now()}`, kind: 'hubguide' }] }) })
  } catch {
    // the local flag still hides it on this device
  }
}

// --- input ---
// --- camera: click the world to take the mouse (pointer lock), Esc gives it back (the browser does that itself).
// Esc on a FREE cursor opens Bloxity's menu, the same as the game. An Esc that only released the lock (or came
// within a moment of it) never opens the menu, so the two never fight.
const canvasEl = renderer.domElement
const isLocked = () => document.pointerLockElement === canvasEl
let unlockedAt = 0
document.addEventListener('pointerlockchange', () => {
  if (!isLocked()) unlockedAt = performance.now()
})
function requestLock() {
  if (isLocked() || COARSE_POINTER) return
  try {
    const r = canvasEl.requestPointerLock?.()
    if (r instanceof Promise) r.catch(() => {}) // refused (sandboxed frame, cooldown after Esc): drag still works
  } catch {
    // no pointer lock
  }
}
const releaseLock = () => isLocked() && document.exitPointerLock?.()
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (!e.repeat && !isLocked() && performance.now() - unlockedAt > 400) bloxity.showMenu()
    return
  }
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  if (e.repeat) return
  keys.add(e.code)
  ui.hideHint()
})
addEventListener('keyup', (e) => keys.delete(e.code))
addEventListener('blur', () => keys.clear())
{
  // mouse: click locks the cursor and the mouse steers; until the lock lands (or where it is refused) a drag turns it.
  // touch: drag anywhere on the world to look around.
  const c = canvasEl
  let drag = null
  const turn = (dx, dy) => {
    camYaw -= dx * 0.0045
    camPitch = Math.min(1.1, Math.max(0.12, camPitch + dy * 0.0035))
  }
  addEventListener('mousemove', (e) => isLocked() && turn(e.movementX || 0, e.movementY || 0))
  c.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button === 0 && !ui.root.classList.contains('picking')) requestLock()
    if (isLocked()) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
    c.setPointerCapture(e.pointerId)
    ui.hideHint()
  })
  c.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || isLocked()) return
    turn((e.clientX - drag.x) * 1.2, (e.clientY - drag.y) * 1.15)
    drag.x = e.clientX
    drag.y = e.clientY
  })
  const end = (e) => drag && e.pointerId === drag.id && (drag = null)
  c.addEventListener('pointerup', end)
  c.addEventListener('pointercancel', end)
  // virtual stick
  const s = ui.stick
  const knob = s.firstChild
  let sid = null
  const set = (e) => {
    const r = s.getBoundingClientRect()
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2)
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2)
    const l = Math.hypot(dx, dy)
    if (l > 1) (dx /= l), (dy /= l)
    stickVec.x = dx
    stickVec.y = dy
    knob.style.transform = `translate(${dx * 38}px, ${dy * 38}px)`
  }
  s.addEventListener('pointerdown', (e) => ((sid = e.pointerId), s.setPointerCapture(sid), set(e)))
  s.addEventListener('pointermove', (e) => e.pointerId === sid && set(e))
  const rel = (e) => {
    if (e.pointerId !== sid) return
    sid = null
    stickVec.x = stickVec.y = 0
    knob.style.transform = ''
  }
  s.addEventListener('pointerup', rel)
  s.addEventListener('pointercancel', rel)
}

// --- the player's walk ---
function walk(dt) {
  let ix = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
  let iz = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)
  ix += stickVec.x
  iz -= stickVec.y
  const l = Math.hypot(ix, iz)
  if (l > 1) (ix /= l), (iz /= l)
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight')
  const speed = l > 0.05 ? (sprint ? 7 : l > 0.6 ? 4.8 : 3) : 0
  me.speed += (speed - me.speed) * Math.min(1, dt * 10)
  if (l > 0.05) {
    const fx = -Math.sin(camYaw)
    const fz = -Math.cos(camYaw)
    const dx = fx * iz + -fz * ix
    const dz = fz * iz + fx * ix
    const want = Math.atan2(dx, dz)
    let d = want - me.yaw
    d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI
    me.yaw += d * Math.min(1, dt * 14)
    me.x += (dx / (Math.hypot(dx, dz) || 1)) * me.speed * dt
    me.z += (dz / (Math.hypot(dx, dz) || 1)) * me.speed * dt
  }
  const B = (net.st.layout || FALLBACK_LAYOUT).bounds
  me.x = Math.min(B.x - 0.5, Math.max(-B.x + 0.5, me.x))
  me.z = Math.min(B.zMax - 0.5, Math.max(-19.7, me.z)) // the platforms' back edge: the trains and rails are behind
  for (const c of world.colliders) {
    const dx = me.x - c.x
    const dz = me.z - c.z
    const d = Math.hypot(dx, dz)
    if (d < c.r + 0.4) (me.x = c.x + (dx / (d || 1)) * (c.r + 0.4)), (me.z = c.z + (dz / (d || 1)) * (c.r + 0.4))
  }
  if (me.emoteT > 0 && (me.emoteT -= dt) <= 0) me.emote = ''
  if (me.speed > 1 && me.emote) controls.emote('')
}

// --- net events ---
const nameOf = (i) => (i === net.st.idx ? 'You' : net.st.players.get(i)?.name || 'Someone')
net.on('welcome', (m) => {
  if (Math.hypot(me.x - FALLBACK_LAYOUT.spawn.x, me.z - FALLBACK_LAYOUT.spawn.z) < 0.01) (me.x = m.x), (me.z = m.z)
  refreshMe()
  void loadProgress()
})
net.on('slots', (s) => world.setSlots(s, net.st.slotsAt, nameOf))
net.on('whistle', () => beep(false))
net.on('go', (m) => void handOff(m))

async function authHeader() {
  const token = bloxity.getToken()
  return token ? `Bearer ${token}` : devUser ? `Dev ${devUser}` : ''
}
async function loadProgress() {
  try {
    const a = await authHeader()
    if (!a || !net.st.http) return ui.setGuideSeen(guideLocal())
    const res = await fetch(`${net.st.http}/api/railway/save`, { headers: { Authorization: a } })
    if (!res.ok) return ui.setGuideSeen(guideLocal())
    const p = (await res.json()).progress
    progress = { unlocked: p.routes.unlocked, selected: p.routes.selected, done: !!p.onboarding?.done }
    ui.setGuideSeen(p.hubGuide === true || guideLocal())
    if (p.hubGuide !== true && guideLocal()) void saveGuideDone() // finished as a guest: carry it to the account
  } catch {
    // keep route 1
    ui.setGuideSeen(guideLocal())
  }
}
let leaving = false
async function handOff(m) {
  if (leaving) return
  leaving = true
  beep(true)
  const where = routeName(m.route)
  ui.departing(m.mode === 'crew' ? `All aboard! Heading to ${where}...` : `Solo run: ${where}...`)
  const extra = new URLSearchParams()
  if (devUser) extra.set('devUser', devUser)
  const crewUrl = q.get('crewUrl')
  if (crewUrl) extra.set('crewUrl', crewUrl)
  let url
  if (m.mode === 'crew' && m.roomId) {
    extra.set('crew', m.roomId) // an id the first of us makes the room with (net/hubCrew.js)
    extra.set('order', String(m.order ?? 0))
    extra.set('route', String(m.route))
  } else if (m.route !== progress.selected) {
    // a solo run starts on the SAVED selected route: set it (the server checks it is unlocked)
    try {
      const a = await authHeader()
      if (a && net.st.http)
        await Promise.race([
          fetch(`${net.st.http}/api/railway/ops`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: a }, body: JSON.stringify({ ops: [{ id: `hub-select-${Date.now()}`, kind: 'select', route: m.route }] }) }),
          new Promise((r) => setTimeout(r, 1500)),
        ])
    } catch {
      // the run starts on the saved route
    }
  }
  if (!extra.has('crew')) extra.set('play', '1')
  url = `./index.html?${extra}`
  setTimeout(() => (showLoading('Loading your run...'), (location.href = url)), 1400)
}

let actx = null
function beep(loud) {
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)()
    const t = actx.currentTime
    for (const [f, d] of [[392, 0], [494, 0.02]]) {
      const o = actx.createOscillator()
      const g = actx.createGain()
      o.type = 'triangle'
      o.frequency.setValueAtTime(f * 0.9, t + d)
      o.frequency.linearRampToValueAtTime(f, t + d + 0.25)
      g.gain.setValueAtTime(0.0001, t + d)
      g.gain.exponentialRampToValueAtTime(loud ? 0.18 : 0.05, t + d + 0.08)
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + (loud ? 1.1 : 0.7))
      o.connect(g).connect(actx.destination)
      o.start(t + d)
      o.stop(t + d + 1.2)
    }
  } catch {
    // no audio
  }
}

// --- loop ---
const camPos = new Vector3()
const look = new Vector3()
let last = performance.now()
let sendAt = 0
let t = 0
let first = true
let framesDrawn = 0
net.connect()
let slowMs = 16
let tuneAt = 0
function tuneResolution(nowMs, ms) {
  slowMs += (ms - slowMs) * 0.05
  if (nowMs - tuneAt < 2000) return
  tuneAt = nowMs
  const cap = Math.min(devicePixelRatio, dprCap)
  const next = slowMs > 24 ? Math.max(DPR_MIN, dpr - 0.15) : slowMs < 15 ? Math.min(cap, dpr + 0.1) : dpr
  if (Math.abs(next - dpr) > 0.01) {
    dpr = next
    renderer.setPixelRatio(dpr)
    renderer.setSize(innerWidth, innerHeight)
  }
}
function frame(nowMs) {
  if (bloxity.platform.adBreak) {
    last = nowMs
    requestAnimationFrame(frame)
    return
  }
  const dt = Math.min(0.1, (nowMs - last) / 1000)
  if (!document.hidden) tuneResolution(nowMs, nowMs - last)
  last = nowMs
  t += dt
  if (!leaving) walk(dt)
  else me.speed = 0
  for (const p of net.st.players.values()) if (p.emoteT > 0) p.emoteT -= dt
  // camera
  const ch = Math.cos(camPitch)
  camPos.set(me.x + Math.sin(camYaw) * ch * CAM_DIST, 1.0 + Math.sin(camPitch) * CAM_DIST, me.z + Math.cos(camYaw) * ch * CAM_DIST)
  camera.position.lerp(camPos, 1 - Math.exp(-14 * dt))
  look.set(me.x, 1.5, me.z)
  camera.lookAt(look)
  // everyone
  avatars.update(dt, net.st.players, me, camera.position)
  if (net.st.slots) world.setSlots(net.st.slots, net.st.slotsAt, nameOf, nowMs)
  world.update(dt, t, camera.position)
  ui.update(dt, nowMs)
  if (ui.root.classList.contains('picking') || leaving) releaseLock() // the picker's buttons need the cursor (the crew chip: Esc, then click)
  // my position to the room, 10/s
  if (nowMs - sendAt > 100 && net.connected) {
    sendAt = nowMs
    net.sendMove(me.x, me.z, ((me.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), me.speed, 1)
  }
  renderer.render(scene, camera)
  if (net.connected) loadGate.ready('connect')
  if (!first && ++framesDrawn > 6) loadGate.ready('town')
  if (first) {
    first = false
    bloxity.notifyFirstFrame()
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

if (import.meta.env.DEV) window.__hub = { net, world, avatars, me, progress: () => progress, teleport: (x, z) => ((me.x = x), (me.z = z)), camera, renderer, dpr: () => dpr, setCam: (y, p) => ((camYaw = y), (camPitch = p)), emote: controls.emote, ui }
