import { waitForAll } from './loadingScreen.js' // first import: the loading screen is up before anything else builds
import * as THREE from 'three'
import { ACESFilmicToneMapping, Clock, Group, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three'
import { AUDIO, FEATURES, CAMERA, CANYON, DEV_MODE, FOG, GRAPHICS_PRESETS, LIGHT, ORIGIN, TIME_OF_DAY, SAVE, STATION, TRAIN, WEAPONS, graphicsPreset, RENDER } from './config.js'
import * as bloxity from './bloxity.js'
import * as cfg from './config.js'
import { inputState, install as installInput, onKey } from './input.js'
import { installTouch, onWorldTap } from './touch.js'
import { createPlayerBody, interpolate as interpolatePlayer, player, resetPlayer, respawn, setSpawnProvider, shiftPlayer } from './player.js'
import { addYaw, feel, getCameraSensitivity, getPitch, getYaw, setCameraSensitivity, setShake, setShakeScale, shiftCamera, syncYawToPlayer, update as updateCamera } from './camera.js'
import * as physics from './physics.js'
import { bodyCount, initPhysics, stepPhysics } from './physics.js'
import { createLighting } from './lighting.js'
import { createWorld } from './world.js'
import { createPostFx } from './postfx.js'
import { setNeonBloom } from './propkit.js'
import { origin, onRebase, rebase } from './origin.js'
import { createTrack, heightAt as trackHeightAt, initPath, nearestS, sampleAt } from './track.js'
import { createTerrain } from './terrain.js'
import { createDesertPack } from './world/desertPack.js'
import { createRouteWorld } from './world/routeWorld.js'
import * as stream from './world/stream.js'
import { currentRoute, onRoute, routeById, setRoute } from './routes.js'
import { createParticles } from './particles.js'
import { createTrain } from './train/train.js'
import { createCrewNet } from './net/crewNet.js'
import { HUB_CREW_ID, openHubCrew } from './net/hubCrew.js'
import { createCrewUi } from './net/crewUi.js'
import './net/crew.css'
import './hub/backToHub.js' // a small HUB pill back to Junction Town (hub.html)
import { createRemoteEngine } from './net/remoteEngine.js'
import { createRemotes } from './net/remotes.js'
import { wireCrew } from './net/crewGame.js'
import * as audio from './audio/audio.js'
import * as music from './audio/music.js'
import { createCanyonAudio } from './audio/canyonAudio.js'
import { createBossWorld } from './events/boss.js'
import { createRivalWorld } from './events/rival.js'
import { createFeatureWorld, spanAhead, stationBlocked } from './events/features.js'
import { riverAt, themeMix, weight as canyonWeight, zoneAt } from './world/zones.js'
import { createTrainAudio } from './audio/trainAudio.js'
import { createEngineAudio } from './audio/engineAudio.js'
import { createCab } from './train/cab.js'
import { createRiding } from './train/riding.js'
import { createRiderAudio } from './audio/riderAudio.js'
import { createStations } from './station/station.js'
import { createTower } from './station/tower.js'
import { createStationAudio } from './audio/stationAudio.js'
import { createPassengers } from './passengers/passengers.js'
import { dailyFor, dayOf } from './shared/daily.js'
import { createLedgerBook, ledgerNews } from './ledger/ledgerBook.js'
import { createHud } from './hud.js'
import './run/run.css'
import { createRun } from './run/run.js'
import { createCashAudio } from './audio/cashAudio.js'
import './shop/shop.css'
import './routes/routeMap.css'
import './onboarding/onboarding.css'
import { createGus } from './onboarding/gus.js'
import { createVideoPanel } from './shop/videoPanel.js'
import { createTutorial } from './onboarding/tutorial.js'
import { firstRunGoals, runGoals } from './onboarding/goals.js'
import { createRouteMap } from './routes/routeMap.js'
import { createSaves } from './save/sync.js'
import { createSaveMark } from './save/mark.js'
import { createLoadout } from './shop/loadout.js'
import { createPlates } from './train/plates.js'
import { createShop } from './shop/shop.js'
import { createWanted } from './station/wanted.js'
import { createInspection } from './inspect/inspection.js'
import { createInspectAudio } from './audio/inspectAudio.js'
import { createBanditAudio } from './audio/banditAudio.js'
import { createEventAudio } from './audio/eventAudio.js'
import { createEvents } from './events/events.js'
import { createGun } from './combat/gun.js'
import { createEffects } from './combat/effects.js'
import { createCombat } from './combat/combat.js'
import { createRiders } from './bandits/riders.js'
import { createDirector } from './bandits/director.js'
import { createReveal } from './bandits/reveal.js'
import { createLassoAudio } from './audio/lassoAudio.js'
import { createLasso } from './combat/lasso.js'
import { createLassoUi } from './combat/lassoUi.js'
import { createRecover } from './combat/recover.js'
import { createShove } from './combat/shove.js'
import { createJumpers } from './bandits/jumpers.js'
import { timescale } from './timescale.js'
import { createPerf } from './perf.js'
import { buildDefaultCharacter, loadBaseCharacter } from './avatar/character.js'
import { applyProportions, attachEquippedAccessories } from './avatar/loader.js'
import { disposeAnimator, makeAnimator } from './avatar/animator.js'

// Boot order: Bloxity SDK -> renderer -> Rapier (async wasm) -> sky + lighting,
// track path, desert terrain, player body, train -> audio (unlocks on the first
// tap) -> avatar (async, swaps in when ready) -> loop. The SDK is optional at every step.
// Dev only (Phase 16d): a free camera for looking at what the first-person view cannot (a shed car, the uncoupler, the rival train).
//   __game.freeCam.nearCar(i, dx, dy, dz)  sit beside car i (offset in metres, render axes), looking at it, and follow it
//   __game.freeCam.set(x, y, z, yaw, pitch) a fixed spot (render space)      __game.freeCam.off() back to the player
const freeCam = {
  on: false,
  mode: '',
  car: 0,
  off3: [8, 3, 0],
  fix: [0, 0, 0, 0, 0],
  set(x, y, z, yaw = 0, pitch = 0) {
    this.on = true
    this.mode = 'fix'
    this.fix = [x, y, z, yaw, pitch]
  },
  nearCar(i, dx = 8, dy = 3, dz = 0) {
    this.on = true
    this.mode = 'car'
    this.car = i
    this.off3 = [dx, dy, dz]
  },
  off() {
    this.on = false
  },
  apply(cam) {
    if (this.mode === 'car') {
      const c = train.cars[this.car]
      if (!c) return
      cam.position.set(c.root.position.x + this.off3[0], c.root.position.y + this.off3[1], c.root.position.z + this.off3[2])
      cam.lookAt(c.root.position.x, c.root.position.y + 1.5, c.root.position.z)
    } else {
      cam.position.set(this.fix[0], this.fix[1], this.fix[2])
      cam.rotation.set(this.fix[4], this.fix[3], 0, 'YXZ')
    }
    cam.updateMatrixWorld()
  },
}
let lighting = null
let renderer = null
let postfx = null
let terrain = null
let track = null
let particles = null
let perf = null
let presetName = ''
let lastPreset = null
let onPresetTrain = null // the train's interior lights follow the preset (set once the train exists)
let ceiling = null // Phase 17d: the preset the player chose, while adaptive quality has stepped below it

function applyPreset(name, auto = false) {
  if (!auto) ceiling = null // a choice of the player's own
  const next = graphicsPreset(name)
  presetName = GRAPHICS_PRESETS[name] ? name : Object.keys(GRAPHICS_PRESETS).find((k) => graphicsPreset(k) === next) ?? name
  renderer.shadowMap.enabled = next.shadows
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, next.dpr))
  lighting?.setShadows(next)
  postfx?.configure(next)
  setNeonBloom(next.bloom)
  postfx?.setSize(window.innerWidth, window.innerHeight)
  terrain?.setView(next.view, next.scenery)
  track?.setView(next.view)
  particles?.setQuality(next.particles)
  audio.setSpatial(next.spatialAudio)
  setShakeScale(next.dpr <= 1 ? 0.5 : 1) // Phase 17c: Low shakes half as much
  if (scene?.fog) {
    const fogFar = Math.min(FOG.far, next.view * 0.95)
    lighting?.setFogRange(Math.min(FOG.near, fogFar * 0.3), fogFar)
  }
  perf?.setPreset(presetName)
  lastPreset = next
  onPresetTrain?.(next)
}

// Settings come from the portal's settings menu (or their defaults offline).
function applySetting(key, value) {
  if (key === 'camera_sensitivity') setCameraSensitivity(value)
  else if (key === 'fullscreen') bloxity.requestFullscreen(value)
  else if (key === 'show_fps') perf?.setVisible(value || import.meta.env.DEV)
  else if (key.endsWith('_volume')) audio.setVolume(key.slice(0, -'_volume'.length), value)
  else if (key === 'graphics_quality' && renderer) applyPreset(value)
}
bloxity.onSetting(applySetting)
bloxity.init()
// Boxity's platform features, wired at once (the SDK wants registerFeature right after init); the handlers late-bind to what
// exists once the world is built (`hooks`).
const hooks = { emote: null, chat: null }
bloxity.installPlatformFeatures({ walks: true, emote: (id) => hooks.emote?.(id), stopEmote: () => hooks.emote?.(''), chat: (m) => hooks.chat?.(m) })
bloxity.onAdBreak((on) => audio.setAdMute(on)) // the frame loop stops the game while platform.adBreak

// --- Renderer ---------------------------------------------------------------
const preset = graphicsPreset(bloxity.settings.graphics_quality)
renderer = new WebGLRenderer({ antialias: preset.antialias, powerPreference: 'high-performance' })
renderer.outputColorSpace = SRGBColorSpace
renderer.toneMapping = ACESFilmicToneMapping
renderer.toneMappingExposure = RENDER.exposure
renderer.shadowMap.enabled = preset.shadows
renderer.shadowMap.type = PCFSoftShadowMap
renderer.setPixelRatio(Math.min(window.devicePixelRatio, preset.dpr))
document.body.appendChild(renderer.domElement)
installInput(() => bloxity.showMenu(), renderer.domElement) // Esc opens the portal menu

const scene = new Scene()
const camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far)
postfx = createPostFx(renderer, scene, camera)
postfx.configure(preset)
perf = createPerf(renderer)

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight)
  postfx.setSize(window.innerWidth, window.innerHeight)
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', resize)
resize()

// --- Physics, sky, route, terrain, train ------------------------------------------
bloxity.loadingStep('Starting physics')
await initPhysics()

lighting = createLighting(scene, renderer, preset)
const world = createWorld(scene) // clouds
initPath(TRAIN.startS)
bloxity.loadingStep('Laying track')
track = createTrack(scene)
const firstPack = createDesertPack(scene) // Route 1's scenery; the canyon is code-split and built when wanted
stream.flush()
terrain = createTerrain(scene, firstPack)
const routeWorld = createRouteWorld({ scene, lighting })
routeWorld.attach(terrain, firstPack)
particles = createParticles(scene, renderer)
createPlayerBody() // before the train: its tick runs first, then the train may shove the player
// --- Crew run (Phase 13c): ?crew=new makes a room, ?crew=<roomId> joins one. The SERVER then drives the
// train, the cash box and the stops; this client draws them, sends its controls and its pose. ---
// A friend's invite opens the page with ?roomId=: it joins at once, unless the player is still in Old Gus's lesson
// (the tutorial stays solo): then the Crew panel offers it afterwards.
function lessonDoneCached() {
  return true // the lesson no longer gates crews
  // eslint-disable-next-line no-unreachable
  try {
    const q = new URLSearchParams(location.search)
    const id = (import.meta.env.DEV && q.get('devUser')) || localStorage.getItem(`${SAVE.key}:last`) || ''
    return !!id && JSON.parse(localStorage.getItem(`${SAVE.key}:user:${id}`) || 'null')?.base?.onboarding?.done === true
  } catch {
    return false
  }
}
const launchRoom = bloxity.launchRoomId()
const crewParam = new URLSearchParams(location.search).get('crew') || (launchRoom && lessonDoneCached() ? launchRoom : '')
const pendingRoom = !crewParam && launchRoom ? launchRoom : ''
const hubQ = new URLSearchParams(location.search)
const hubCrew = HUB_CREW_ID.test(crewParam) // a crew a hub platform sent here (made by its first member)
const crewNet = crewParam
  ? createCrewNet({
      roomId: crewParam,
      open: hubCrew ? openHubCrew({ id: crewParam, order: Number(hubQ.get('order')) || 0 }) : null,
      route: hubCrew ? Number(hubQ.get('route')) || 0 : 0,
      name: bloxity.displayName(),
      endpoint: async () => {
        const devUrl = import.meta.env.DEV && new URLSearchParams(location.search).get('crewUrl') // a bad-network proxy (netem.mjs)
        if (devUrl) return devUrl
        if (SAVE.url) return SAVE.url.replace(/^http/, 'ws')
        if (crewParam !== 'new') {
          // Joining a friend's room: the matchmaker's directory says where it lives (full or gone = null).
          const list = await bloxity.crewRoomCandidates(crewParam)
          if (!list.length) throw new Error('that crew is full or gone')
          return list
        }
        const id = bloxity.authState.user ? String(bloxity.authState.user.id ?? '') : ''
        const e = await bloxity.resolveServerEndpoint(id)
        return { endpoint: e.endpoint, relayRoomId: e.relayRoomId }
      },
      auth: async () => {
        for (let i = 0; i < 100 && !bloxity.authState.ready; i++) await new Promise((r) => setTimeout(r, 100))
        const token = bloxity.getToken()
        if (token) return { token }
        return { dev: (import.meta.env.DEV && new URLSearchParams(location.search).get('devUser')) || '' }
      },
    })
  : null
const remoteEngine = crewNet ? createRemoteEngine(crewNet) : null
const train = createTrain(scene, particles, remoteEngine ? { engineSim: remoteEngine } : {})
onPresetTrain = (p) => train.setRealLights(p.trainLights !== false)
onPresetTrain(lastPreset ?? preset)
const stations = createStations({ scene, train })
if (crewNet) stations.setExternal(true)

// Respawn (R, the touch button, the portal) = beside the line just ahead of the engine.
setSpawnProvider(() => {
  const p = train.spawnPoint()
  terrain.ensureAround(p.x, p.z)
  return { x: p.x, y: terrain.heightAt(p.x, p.z) + 0.1, z: p.z, facing: p.facing }
})
respawn()

for (const key of Object.keys(bloxity.settings)) applySetting(key, bloxity.settings[key])
perf.setVisible(bloxity.settings.show_fps || import.meta.env.DEV)

// Floating origin: player and camera shift with everything else.
onRebase((dx, dz) => {
  shiftPlayer(dx, dz)
  shiftCamera(dx, dz)
})

// --- Audio ------------------------------------------------------------------------
audio.install()
music.start()
lighting.onTunnel((k) => music.setTunnel(k > 0.5)) // Phase 17b
const canyonAudio = createCanyonAudio()
let canyonAudioOn = false
let themedAudio = false
const tmx = { a: '', b: '', w: 0, z: null }
const riverPt = { x: 0, y: 0, z: 0 }
const riverHd = { x: 0, z: 0, heading: 0 }
const trainAudio = createTrainAudio(train)
const sfx = createEngineAudio()

// --- Walking on the train (Phase 3) and the engine cab (Phase 2): controls, HUD ---
let cab = null
let riding = null
const hud = createHud({
  board: () => riding.action(),
  leave: () => riding.leave(),
  throttle: (v) => cab.setThrottle(v),
  brake: (v) => cab.setBrake(v),
  shovelDown: () => cab.shovelDown(),
  shovelUp: () => cab.shovelUp(),
  door: () => cab.toggleDoor(),
  whistle: (on) => cab.setWhistle(on),
  valve: () => cab.toggleValve(),
  reverse: () => cab.toggleReverse(),
  pullDown: () => tower?.pullDown(),
  pullUp: () => tower?.pullUp(),
  read: () => wanted?.read(),
})
riding = createRiding({ train, terrain, scene, hud, sfx, groundAt: stations.groundAt })
const riderAudio = createRiderAudio({ particles, train })
cab = createCab({ train, camera, particles, hud, sfx, platforms: stations, riding })
onWorldTap((x, y) => cab.tap(x, y))

// --- A run (Phase 9): the cash box, coal bought at stops, the loan and the tow, the payout screen ---
let passengers = null
const quality = () => Math.max(0, Math.min(1, (particles.scale - 0.35) / 0.65)) // 0 on Low .. 1 on High
const cashSfx = createCashAudio()
// --- Phase 10: the wallet, saved progress (save/) and the depot store (shop/) ---
// The save endpoint: VITE_SAVE_URL / localhost in dev, else the Bloxity game server (resolved once).
let saveUrl = SAVE.url
let saveUrlAsked = false
function saveEndpoint() {
  if (saveUrl || saveUrlAsked) return saveUrl
  saveUrlAsked = true
  try {
    const id = bloxity.authState.user ? String(bloxity.authState.user.id ?? bloxity.authState.user.userId ?? '') : ''
    bloxity
      .resolveServerEndpoint(id)
      .then((e) => {
        saveUrl = String(e?.endpoint ?? '').replace(/^ws/, 'http').replace(/\/$/, '')
      })
      .catch(() => {
        saveUrlAsked = false // try again on the next save
      })
  } catch {
    saveUrlAsked = false
  }
  return saveUrl
}
// Bloxity's game token proves who we are to the save server; local dev (no SDK) says `Dev <id>`.
function saveAuth() {
  const t = bloxity.getToken()
  if (t) return `Bearer ${t}`
  const dev = import.meta.env.DEV && new URLSearchParams(location.search).get('devUser')
  return dev ? `Dev ${dev}` : ''
}
const saves = createSaves({ endpoint: saveEndpoint, auth: saveAuth })
const saveMark = createSaveMark()
let shop = null
let ledgerBook = null
let combat = null
let tutorial = null
let firstMap = false // the first run's route map pulls back (zoom out) once
const run = createRun({
  stations, train, hud, camera, quality, music, cashSfx, sfx, getPassengers: () => passengers,
  // The player's share of the payout goes into their wallet (solo: team pool + personal bonus).
  onPayout(r) {
    const from = saves.progress.wallet
    const wasTutorial = !!tutorial?.active
    const before = structuredClone(saves.progress) // Phase 17a: what this run moves in the Ledger and the contracts is the difference
    const res = saves.act({ kind: 'payout', run: r, player: 0, tutorial: wasTutorial })
    // A route opened by this run: the fanfare and the banner, once, when it is certain (a guest at
    // once; signed in, once the server has confirmed the payout: it may refuse it).
    if (res.unlocked?.length) {
      pendingUnlock = res.unlocked[0]
      routeWorld.prefetch(routeById(pendingUnlock).theme) // load its world while the payout is read
      tryAnnounce(1400)
    }
    if (wasTutorial) {
      firstMap = true
      tutorial.onPayout(res.tip ?? 0)
      return { from, to: saves.progress.wallet, first: true, news: ledgerNews(before, saves.progress), ...firstRunGoals(saves.progress, r, res.tip ?? 0) }
    }
    return { from, to: saves.progress.wallet, news: ledgerNews(before, saves.progress), ...runGoals(saves.progress, before) } // Part D: the rank and the next buy
  },
  onShop: (from) => openShop(from),
  onMap: (from) => openMap(from),
  onLedger: () => ledgerBook?.open(),
  startRun: (go) => chooseRoute(saves.progress.routes.selected, { restart: false }).then(go),
  canStore: () => !combat?.fighting && !combat?.down,
  crew: crewNet ? { cmd: crewNet.cmd, again: crewNet.again } : null,
})
// --- Phase 11: routes. Choosing one switches the world (fade, new zone, sky, scenery pack), the
// books and the save, then starts the next run on it. ---
let choosing = false
let routeMap = null
let pendingUnlock = 0
function tryAnnounce(delay = 300) {
  if (!pendingUnlock) return
  const p = saves.progress
  if (!p.routes.unlocked.includes(pendingUnlock)) {
    if (saves.pending === 0) pendingUnlock = 0 // the server refused the run: nothing was unlocked
    return
  }
  if (saves.who.kind === 'user' && saves.pending > 0) return // wait for the server's word
  const id = pendingUnlock
  pendingUnlock = 0
  setTimeout(() => {
    routeMap.announce(id)
    music.fanfare()
    cashSfx.jingle()
    if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate([40, 40, 40, 40, 120])
  }, delay)
}
// The map may choose a route only where a run can start: the payout screen, or the depot before leaving.
const mayPick = () => !choosing && (run.payoutOpen || run.atDepot)
function openMap(from) {
  if (combat?.fighting || combat?.down) return hud.banner('Not now', 'The map is shut while bandits are about', 'bad', 1.8)
  if (shop?.isOpen && from !== 'store') shop.close()
  routeMap.open(firstMap && from === 'payout' ? { zoom: true } : null)
  if (from === 'payout') firstMap = false
}
async function chooseRoute(id, { restart = true } = {}) {
  if (choosing) return false
  const route = routeById(id)
  if (!saves.progress.routes.unlocked.includes(route.id)) return false
  choosing = true
  try {
    if (saves.progress.routes.selected !== route.id) saves.act({ kind: 'select', route: route.id })
    await routeWorld.switchTo(route, train.s, { fade: run.fade })
    setRoute(route.id)
    if (restart) run.restart()
    return true
  } finally {
    choosing = false
  }
}
onRoute((r) => {
  refreshDaily()
  loadout.setRoute()
  music.setRoute(r.theme) // the travel layer's canyon variant, on the next bar line
})
routeMap = createRouteMap({
  saves,
  canPick: mayPick,
  prefetch: (r) => routeWorld.prefetch(r.theme),
  sfx: cashSfx,
  async onPick(id) {
    // From the payout screen the pick starts the next run at once; from the depot it restarts the run there.
    if (run.payoutOpen) run.hidePayout()
    await chooseRoute(id)
  },
})
onKey('KeyM', () => (routeMap.isOpen ? routeMap.close() : openMap('key')))
onKey('KeyI', () => run.buyCoal())
onKey('Digit0', () => run.takeLoan())

// --- Stations (Phase 4): water tower, passengers, station sound and music ---
const stationAudio = createStationAudio()
let tower = null
tower = createTower({ scene, stations, train, riding, hud, particles, sfx: stationAudio, quality, net: crewNet })
passengers = createPassengers({ scene, stations, train, riding, camera, sfx: stationAudio, hud, quality })
refreshDaily()
// --- Wanted board (Phase 5): posters of this station's outlaws; E or READ POSTERS opens them ---
const wanted = createWanted({ scene, stations, hud, sfx: stationAudio })
// --- Inspection (Phase 6): papers, the question, hat, beard, baggage; Board / Refuse / Arrest ---
const inspectSfx = createInspectAudio()
const gun = createGun({ camera, scene, particles, sfx: inspectSfx }) // the one revolver (inspection and fights)
const inspection = createInspection({ scene, camera, renderer, lighting, canvas: renderer.domElement, stations, passengers, wanted, hud, particles, quality, train, gun, run, crew: crewNet ? { cmd: crewNet.cmd } : null, sfx: inspectSfx })
// --- Bandits (Phase 7): riders, the chase, the fight aboard, outlaws revealing themselves ---
const banditSfx = createBanditAudio()
const effects = createEffects({ scene, camera, particles, train, quality, sfx: banditSfx })
const riders = createRiders({ scene, camera, train, terrain, particles, effects, sfx: banditSfx, quality })
let reveal = null
const folks = { raycast: (o, d, max) => reveal?.raycast(o, d, max) ?? null, hit: (f, d, dmg) => reveal?.hit(f, d, dmg) }
combat = createCombat({ camera, canvas: renderer.domElement, gun, riding, train, terrain, stations, effects, sfx: banditSfx, riders, folks, inspection })
riders.setTarget(combat)
const director = createDirector({ riders, combat, passengers, stations, train, effects, sfx: banditSfx, hud, music, run })
reveal = createReveal({ passengers, stations, train, camera, combat, sfx: { play: (n, p, o) => (banditSfx.play(n, p, o) || inspectSfx.play(n, p, o)) }, hud, particles, arrest: inspection.arrest, director, run })
reveal.setEffects(effects)
// Money from the fight (Phase 9): $15 for every bandit dropped (shot, roped or shoved off; jumpers too), once each.
const dropAt = new Vector3()
riders.onDown((r) => {
  if (r.paid) return
  r.paid = true
  run.banditDown(dropAt.set(r.x, r.y + 1, r.z))
})
passengers.onBoarded((p, at) => run.fare(p, at))
// --- Lasso, falling off and getting back on, shoving, jumpers (Phase 8) ---
const lassoSfx = createLassoAudio()
const anySfx = { play: (n, p, o) => lassoSfx.play(n, p, o) || banditSfx.play(n, p, o) }
let lasso = null
let recover = null
let shove = null
const lassoUi = createLassoUi({ toggle: () => lasso.toggle(), swingStart: () => lasso.swingStart(), swingEnd: () => lasso.swingEnd(), shove: () => shove.shove(), mash: () => recover.mash() })
lasso = createLasso({ scene, camera, combat, riding, train, terrain, riders, particles, sfx: anySfx, quality, hud, ui: lassoUi, inspection })
recover = createRecover({ camera, riding, train, terrain, stations, riders, lasso, hud, ui: lassoUi, sfx: lassoSfx, particles, quality, combat, groundAt: stations.groundAt, run })
const gus = createGus()
if (crewNet) director.setScript({ riders: 0, after: 1e9, length: 70 }) // no attacks of its own: the room says when bandits come
tutorial = createTutorial({ train, cab, riding, stations, passengers, inspection, director, riders, combat, lasso, run, saves, hud, gus, player, wanted })
// Crew run: the other players' avatars, the room's HUD and sounds, then join.
// No AI crew: a solo run is the player alone (danger scaled to one: CREW_SIZE); a crew run draws the other players only.
const remotes = crewNet ? createRemotes({ scene, train, net: crewNet }) : null
// Special bandits and random events (Phase 15): solo runs the shared rules here (offline), a crew run draws what the room says.
const eventSfx = createEventAudio()
const events = createEvents({ scene, camera, train, terrain, particles, sfx: eventSfx, bandit: banditSfx, hud, music, lighting, riders, combat, passengers, run, stations, director, riding, recover, lasso, player, quality, net: crewNet, getRoute: currentRoute, getSeat: () => (crewNet ? Math.max(0, crewNet.seat) : 0) })
director.setGuard(() => events.blocksAttack || spanAhead(currentRoute(), train.s) < FEATURES.avoid * 3)
const featureWorld = createFeatureWorld({ scene, train, run, riding, player, lighting, hud, sfx: eventSfx, getRoute: currentRoute, net: crewNet, director })
const bossWorld = createBossWorld({ riders, director, run, hud, music, sfx: eventSfx, getRoute: currentRoute, net: crewNet })
const rivalWorld = createRivalWorld({ scene, train, hud, sfx: eventSfx, particles })
events.setRivalText(() => rivalWorld.text())
events.setExtra((ev) => (ev.k.startsWith('boss') ? bossWorld.handle(ev) : ev.k === 'haz' || ev.k === 'raceEnd' || ev.k === 'rivalEnd' ? rivalWorld.handle(ev) : featureWorld.handle(ev)))
stations.setBlocked((s) => stationBlocked(currentRoute(), s))
const crewGame = crewNet
  ? wireCrew({
      events,
      bossWorld,
      inspection,
      net: crewNet, remotes, run, stations, hud, saves, riding, train, sfx, player, inputState, bloxity, passengers, director, gun, lasso, recover,
      teleportTo: (x, y, z, yaw) => teleport(x, y, z, yaw),
      switchRoute: async (id) => {
        await routeWorld.switchTo(routeById(id), train.s, { fade: run.fade })
        setRoute(id)
      },
      announce: (id) => {
        pendingUnlock = id
        routeWorld.prefetch(routeById(id).theme)
        tryAnnounce(1400)
      },
    })
  : null
const crewUi = createCrewUi({ net: crewNet, run, saves, bloxity, pendingRoom })
crewNet?.connect()
// Boxity extras that need the crew and the HUD: emotes (to the crew too), chat bubbles over the crew's heads, live events.
hooks.emote = (id) => {
  getClip(id).then((clip) => animator?.setEmote(clip))
  crewNet?.sendEmote(id)
}
const getClip = (id) => (id ? bloxity.getEmoteClip(id) : Promise.resolve(null))
crewNet?.on('emote', (m) => {
  if (m?.seat !== crewNet.seat) remotes?.playEmote(m.seat, m.id)
})
hooks.chat = (m) => {
  if (!crewNet || m.isLocalPlayer) return // first person: your own head is not on screen
  const seat = crewNet.st.roster.findIndex((r) => r && r.uid && String(r.uid) === String(m.userId))
  const group = seat >= 0 ? remotes?.groupOf(seat) : null
  if (group) bloxity.attachChatBubble(THREE, group, bloxity.chatBubble(m), { height: 2.2, scale: 0.4 })
}
let lastEventLines = ''
bloxity.onEventsChanged(() => {
  const lines = bloxity.eventLines().join(' · ')
  if (lines && lines !== lastEventLines) hud.banner('Boxity event', lines, 'good', 4)
  lastEventLines = lines
})
const jumpers = createJumpers({ riders, train, camera, passengers, reveal, director, combat, riding, sfx: anySfx, sfxStep: sfx, particles, hud, quality })
// Part D: a shotgun pellet throws a bandit on the train back along the shot, like a shove (into the car's frame, as shove.js does).
combat.setKnock((r, dir) => {
  const c = train.cars[r.jci]
  jumpers.shoved(r, Math.cos(c.yaw) * dir.x - Math.sin(c.yaw) * dir.z, Math.sin(c.yaw) * dir.x + Math.cos(c.yaw) * dir.z)
})
shove = createShove({ camera, riding, train, jumpers, combat, inspection, ui: lassoUi, sfx: lassoSfx, particles, lasso, recover })
shove.setExtra((eye, fwd, reach) => events.shoveAt(eye, fwd, reach))
// --- Phase 10: what the player owns and wears, applied to the game; the store; the save mark ---
const loadout = createLoadout({ gun, train, sfx, plates: createPlates(train) })
loadout.apply(saves.progress)
// Phase 17a: today's wanted poster waits at its stop until it has been arrested once today (the save says when).
function refreshDaily() {
  const day = dayOf(saves.now())
  passengers?.setDaily(saves.progress.ledger.dailyDay === day ? null : dailyFor(day, currentRoute().legs))
}
let landedNew = (() => {
  try {
    return sessionStorage.getItem('ifr-landed-new') === '1'
  } catch {
    return false
  }
})()
function checkLanded(p) {
  // A fresh-device landing (index.html sent a "new player" straight here): the FIRST time the save is known, an account that has
  // already done the tutorial goes on to the hub; a real new player stays for the tutorial run. Never again (the payout also sets `done`).
  if (!landedNew || !saves.synced) return
  landedNew = false
  try {
    sessionStorage.removeItem('ifr-landed-new')
    if (p.onboarding.done && !crewNet) {
      sessionStorage.removeItem('ifr-in-game')
      location.replace(`./hub.html${location.search}`)
    }
  } catch {}
}
checkLanded(saves.progress)
saves.onChange((p) => {
  checkLanded(p)
  refreshDaily()
  loadout.apply(p)
  tryAnnounce()
  // The saved route (a sign-in, a reload) is the next run's, as long as this one has not left the depot.
  if (!choosing && run.atDepot && p.routes.selected !== currentRoute().id) chooseRoute(p.routes.selected)
  if (shop?.isOpen && run.payoutOpen) run.setWallet(p.wallet)
})
ledgerBook = createLedgerBook({ saves, sfx: stationAudio })
saves.onStatus((s) => {
  saveMark.set(s)
  shop?.setStatus(s)
})
saves.onReject((op, reason) => {
  if (op?.kind === 'buy') hud.banner('Purchase refused', reason === 'funds' ? 'The saved wallet could not pay for it' : 'The server did not accept it', 'bad', 3)
  else if (op?.kind === 'payout') hud.banner('Payout not saved', reason === 'time' || reason === 'rate' ? 'That run was too quick to count' : 'The server did not accept that run', 'bad', 3)
})
const videoPanel = createVideoPanel({ saves, hud, onOpen: () => ledgerBook?.isOpen && ledgerBook.close?.() })
shop = createShop({
  onFree: () => videoPanel.open(),
  freeAvailable: () => videoPanel.available,
  chip: crewGame ? (id) => crewGame.chip(id) : null,
  onMap: () => openMap('store'),
  saves,
  sfx: cashSfx,
  quality,
  // Only at a stop (or on the payout screen), never during an attack.
  canOpen(from) {
    if (from === 'payout') return run.payoutOpen
    if (combat.fighting || combat.down) {
      hud.banner('Not now', 'The store is shut while bandits are about', 'bad', 1.8)
      return false
    }
    if (!run.atStop) {
      hud.banner('Depot store', 'Opens when the train stands at a platform', 'good', 1.8)
      return false
    }
    return true
  },
})
shop.setStatus(saves.status)
function openShop(from) {
  return shop.open(from)
}
onKey('KeyB', () => (shop.isOpen ? shop.close() : openShop(run.payoutOpen ? 'payout' : 'station')))
// Guns: 1 cycles the owned guns while one is drawn (from the lasso, 1 brings the gun back first);
// 3 takes the rifle straight out, 4 the shotgun (Part D). Touch: the ⇄ button on the fight pad.
window.addEventListener('keydown', (e) => {
  if (e.repeat || shop.isOpen || e.target instanceof HTMLInputElement) return
  if (e.code === WEAPONS.keys.cycle && combat.armed && gun.aim.drawn) gun.cycle()
  else if ((e.code === WEAPONS.keys.rifle && gun.pick('rifle')) || (e.code === WEAPONS.keys.shotgun && gun.pick('shotgun'))) {
    if (!combat.armed && combat.allowed) combat.alarm()
  }
})
// Signed in -> the account's save on the backend; a guest -> this browser. The last account's
// cached copy loads at once so the first run already has the player's gear.
const lastKey = `${SAVE.key}:last`
let lastUser = ''
try {
  lastUser = (import.meta.env.DEV && new URLSearchParams(location.search).get('devUser')) || localStorage.getItem(lastKey) || ''
} catch {
  lastUser = ''
}
saves.setIdentity(lastUser)
bloxity.subscribeAuth((s) => {
  if (!s.ready) return
  let id = s.user ? String(s.user.id ?? s.user.userId ?? s.user.uid ?? '') : ''
  if (!id && import.meta.env.DEV) id = new URLSearchParams(location.search).get('devUser') || ''
  try {
    if (id) localStorage.setItem(lastKey, id)
    else localStorage.removeItem(lastKey)
  } catch {
    // storage off: nothing to remember
  }
  saves.setIdentity(id)
})
function respawnPlayer() {
  recover.reset()
  respawn()
}
onKey('KeyE', () => wanted.read()) // (at the inspection spot, E is Use: inspection.js takes it first)
const SM = STATION.music
let stationMusic = false

// --- Player avatar ----------------------------------------------------------
// The Bloxity base rig (player.glb; procedural fallback if it fails), dressed
// with the signed-in player's equipped cosmetics and body proportions. It
// rebuilds on customizer edits and sign-in/out. The game is first person only,
// so the local avatar stays hidden (kept for other players once networking lands).
const playerGroup = new Group()
playerGroup.visible = false
scene.add(playerGroup)
let avatar = null
let animator = null
let generation = 0
let avatarReady = false

function setAvatar(next) {
  if (avatar) playerGroup.remove(avatar)
  disposeAnimator(animator)
  avatar = next
  playerGroup.add(avatar)
  animator = makeAnimator(avatar)
}

setAvatar(buildDefaultCharacter()) // visible immediately; replaced once the rig loads

async function loadAvatar() {
  // The SDK fires twice per change (optimistic + confirmed); only the newest load may land.
  const mine = ++generation
  try {
    const group = await loadBaseCharacter()
    if (mine !== generation) return
    const equipped = bloxity.authState.user ? bloxity.getEquippedAvatar() : null
    await attachEquippedAccessories(group, equipped, { skinTextureUrl: bloxity.getSkinTextureUrl() })
    if (mine !== generation) return
    applyProportions(group, bloxity.authState.user ? bloxity.getProportions() : null)
    setAvatar(group)
  } finally {
    if (mine === generation) avatarReady = true
  }
}

let signedIn = null
bloxity.subscribeAuth((s) => {
  const now = !!s.user
  if (now !== signedIn) {
    signedIn = now
    loadAvatar() // also runs once at start to swap in the real rig
  }
})
bloxity.onAvatarChanged(loadAvatar)
bloxity.onProportionsChanged(() => applyProportions(avatar, bloxity.getProportions()))
bloxity.onRespawnRequest(() => respawnPlayer())

// --- Keys --------------------------------------------------------------------
onKey('KeyN', () => lighting.toggleDayNight())
onKey('KeyR', () => respawnPlayer())
onKey('KeyT', () => respawnPlayer())
if (import.meta.env.DEV || DEV_MODE) {
  // Dev: K buys coal from the cash box anywhere (a free refill: __game.engineSim.refill()), O pressure to the green, L next station just ahead.
  onKey('KeyK', () => run.buyCoal(true))
  onKey('KeyO', () => train.engineSim.setPressure(0.6))
  onKey('KeyL', () => stations.placeAhead(train.s - TRAIN.cab.z))
  // U: paint the outlaws' coats red (to check the posters against the crowd).
  let marked = false
  onKey('KeyU', () => passengers.markOutlaws((marked = !marked)))
  // Y: a bandit attack now (with its warning).
  onKey('KeyY', () => director.now())
}
installTouch({ day: TIME_OF_DAY.allowNight ? () => lighting.toggleDayNight() : null, respawn: () => respawnPlayer() })

// Adaptive quality: sustained low frame rate steps the preset down one notch.
const ORDER = ['Ultra', 'High', 'Medium', 'Low']
perf.onLow(() => {
  const i = ORDER.indexOf(presetName)
  if (i >= 0 && i < ORDER.length - 1) {
    ceiling ??= presetName
    applyPreset(ORDER[i + 1], true)
  }
})
perf.onHigh(
  () => {
    const i = ORDER.indexOf(presetName)
    if (i > 0) applyPreset(ORDER[i - 1], true)
    if (ORDER[i - 1] === ceiling) ceiling = null // back where the player put it
  },
  () => ceiling !== null && ORDER.indexOf(presetName) > ORDER.indexOf(ceiling),
)

// --- Loop -------------------------------------------------------------------
const clock = new Clock()
const loadGate = waitForAll(['scene', 'avatar', 'fonts'], { label: (n) => ({ scene: 'Building the world...', avatar: 'Getting your character...', fonts: 'Loading fonts...' })[n] })
document.fonts?.ready.then(() => loadGate.ready('fonts'), () => loadGate.ready('fonts'))
let shownLoading = true
let readySince = 0
let night = 0
let nearTimer = 0
const nearest = { s: 0, distance: 0 }

let fastForward = 0 // dev: frames pumped by __game.fast() skip drawing
function frame(stepDt) {
  const realDt = stepDt ?? Math.min(clock.getDelta(), 0.1) // clamp huge frames (tab switch, breakpoint)
  // An ad break (a rewarded video or a platform midroll) covers the game: nothing runs and nothing is heard until it ends.
  if (bloxity.platform.adBreak) return
  const dt = realDt * timescale.update(realDt) // hit-stop and slow motion scale the game's time
  const elapsed = clock.elapsedTime
  perf.begin()
  crewNet?.step(realDt) // the steered server clock the remote avatars and the train are drawn by

  // Floating origin: keep the train near render-space zero.
  const tp = train.position
  if (tp.x * tp.x + tp.z * tp.z > ORIGIN.rebaseDistance * ORIGIN.rebaseDistance) rebase(Math.round(tp.x), Math.round(tp.z))

  stepPhysics(dt) // player controller, train, then the world, at the fixed rate
  interpolatePlayer()
  train.update(dt, physics.alpha)
  riding.update(dt) // after the train: the rider is drawn on its swaying bodies
  // Solo: an empty cab holds (BOILER.hold): the levers stay put, the fire burns slower, the valve keeps it out of the red. A crew run's
  // engine is the room's (it holds when no connected player is in the engine car).
  if (!crewNet) train.engineSim.sim.hold = !riding.inCab
  remotes?.update(dt) // the other crew members, on the cars as they are now
  crewGame?.update(dt)
  crewUi.update()
  cab.update(dt)
  riderAudio.update(dt)
  stations.update(dt, train.s, train.speed)
  tower.update(dt, night)
  passengers.update(dt)
  wanted.update()
  inspection.update(dt)
  reveal.update(dt)
  director.update(dt)
  if (!crewNet) events.setEnabled(!tutorial.active) // Old Gus's lesson stays as it was: no special bandits, no weather
  events.update(dt)
  featureWorld.update(dt)
  bossWorld.update(dt)
  rivalWorld.update(dt)
  run.update(realDt) // the cash box and the run's flow (not slowed by hit-stop)
  if (!crewNet) tutorial.update(dt, realDt) // Old Gus: captions, hints, the scripted first run
  saves.update() // a due save goes out (async: never waits on the network)
  saveMark.update()
  // Banner ads around whichever of the game's screens is up (Boxity decides where; only a change is reported).
  bloxity.adScreen(shop.isOpen || videoPanel.isOpen || routeMap?.isOpen || ledgerBook?.isOpen ? 'panel' : run.phase === 'payout' ? 'results' : 'gameplay', { skip: run.phase === 'payout' ? ['top-left', 'bottom'] : ['top-left'] })
  shop.update(realDt)
  // Free items for videos: the offer popup only at a calm moment (stopped at a platform, nothing else going on).
  videoPanel.update(realDt, run.phase === 'running' && run.atStop && !shop.isOpen && !routeMap?.isOpen && !ledgerBook?.isOpen && !combat.fighting && !combat.down && !director.busy && !tutorial.active && !inspection.engaged && recover.mode !== 'lost')
  jumpers.update(dt)
  riders.update(dt)
  combat.update(dt)
  recover.update(dt)
  shove.update(dt)
  player.offSurface = player.riding || stations.groundAt(player.position.x, player.position.z) < player.position.y - 0.3 ? 'sand' : 'wood'
  hud.update(dt)

  const p = player.renderPosition
  playerGroup.position.set(p.x, p.y, p.z)
  playerGroup.rotation.y = player.facing

  setShake(player.riding ? Math.min(1, Math.abs(train.speed) / 22) * 0.6 : 0) // Phase 17c: the rumble follows the speed
  updateCamera(camera, dt)
  combat.afterCamera() // knocked down: the view drops and tips
  recover.afterCamera() // fell off: the tumble, towed through the dust
  shove.afterCamera()
  if (freeCam.on) freeCam.apply(camera, dt) // dev only: a camera that is not the player's eye
  gun.update(dt, getYaw(), Math.abs(inputState.move.x) + Math.abs(inputState.move.z) > 0.1) // the revolver in hand, and its aim zoom
  effects.update(dt)
  lasso.update(dt) // after the camera and the revolver: the rope hangs from the view

  // Streaming: track pieces and terrain around the train and the player.
  nearTimer -= dt
  if (nearTimer <= 0) {
    nearTimer = 0.25
    const n = nearestS(p.x + origin.x, p.z + origin.z)
    nearest.s = n.s
    nearest.distance = n.distance
  }
  track.update(train.s, nearest)
  terrain.update(train.position, p, camera)
  routeWorld.update(dt, train.s)

  particles.update(dt, camera, scene.fog, renderer.domElement.height)
  world.update(dt, camera)
  lighting.update(dt, playerGroup.position)
  night += ((lighting.isNight() ? 1 : 0) - night) * Math.min(1, dt / 2)
  // Low preset: no interior point lights, so the ambient fill lifts at night while the player is inside the cab or a coach.
  const insideTrain = !!riding && (riding.inCab || (player.riding && !player.onRoof && riding.carIndex >= 2 && !riding.exposed))
  const trainFill = (lastPreset ?? preset).trainLights === false && insideTrain ? night * LIGHT.train.lowFill : 0
  inspection.light(night, trainFill < 0.003 ? 0 : trainFill) // after lighting.update: a lantern's worth of exposure on a night close-up
  train.setNight(night)
  cab.setNight(night)
  stations.setNight(night)
  terrain.setNight(night)
  world.setNight(night)
  particles.setLight(1 - night * 0.75)
  lasso.setLight(1 - night * 0.7)

  audio.updateListener(camera)
  trainAudio.update()
  music.setSpeed(Math.abs(train.speed))
  // Canyon ambience: where the river is (beside the train), how canyon the ground is, the echo bus.
  {
    const w = canyonWeight(train.s)
    if (w > 0.01 || canyonAudioOn) {
      canyonAudioOn = w > 0.01
      sampleAt(train.s, riverHd)
      const lat = riverAt(train.s, zoneAt(train.s))
      riverPt.x = riverHd.x + Math.cos(riverHd.heading) * lat - origin.x
      riverPt.z = riverHd.z + Math.sin(riverHd.heading) * lat - origin.z
      riverPt.y = trackHeightAt(train.s) - CANYON.river.waterDrop
      const lp = player.renderPosition
      canyonAudio.update(w, riverPt, Math.hypot(riverPt.x - lp.x, riverPt.z - lp.z), Math.abs(train.speed))
    } else if (themedAudio || themeMix(train.s, tmx).a || tmx.b) {
      // Routes 3-6: wind and surf by the ground theme under the train (a blend while it eases in).
      themeMix(train.s, tmx)
      const A = AUDIO.themes[tmx.a]
      const B = AUDIO.themes[tmx.b]
      const wa = A ? tmx.w : 0
      const wb = B ? 1 - tmx.w : 0
      themedAudio = wa + wb > 0.01
      sampleAt(train.s, riverHd)
      riverPt.x = riverHd.x + Math.cos(riverHd.heading) * 80 - origin.x
      riverPt.z = riverHd.z + Math.sin(riverHd.heading) * 80 - origin.z
      riverPt.y = trackHeightAt(train.s) - 6
      canyonAudio.ambient(
        (A?.wind ?? 0) * wa + (B?.wind ?? 0) * wb,
        (A?.surf ?? 0) * wa + (B?.surf ?? 0) * wb,
        (A?.echo ?? 0) * wa + (B?.echo ?? 0) * wb,
        riverPt,
        Math.abs(train.speed),
      )
    }
  }
  // Station layer: in as the train slows on the approach, out once it has pulled away.
  const off = stations.offset
  const wantStation = off > -SM.approach && off < SM.leave && (Math.abs(train.speed) < SM.slow || Math.abs(off) < STATION.boardWindow)
  if (wantStation !== stationMusic) {
    stationMusic = wantStation
    music.setLayer('station', wantStation)
    music.setLayer('travel', !wantStation)
  }

  if (!fastForward) postfx.render()
  perf.end(realDt)

  // Loading ends once the scene has drawn and the avatar has had its chance (max ~5 s).
  if (shownLoading) {
    readySince += dt
    if (readySince > 0.2) loadGate.ready('scene') // a few frames have drawn
    if (avatarReady) loadGate.ready('avatar')
    if (avatarReady || readySince > 5) {
      shownLoading = false
      bloxity.notifyFirstFrame()
    }
  }
  void elapsed
}
renderer.setAnimationLoop(() => frame())

window.addEventListener('beforeunload', bloxity.teardown)

// Put the player at a render-space point (the crew joins on a platform; dev: __game.teleport(-24, 0, 6, Math.PI / 2)).
function teleport(x, y, z, facing = player.facing) {
  terrain.ensureAround(x, z)
  resetPlayer({ x, y, z }, facing)
  syncYawToPlayer()
}
if (import.meta.env.DEV) {
  // Stand at station (u, v, y) of the current station looking at (tu, tv, ty).
  const stationView = (u, v, y, tu, tv, ty = 1.2) => {
    const st = stations.current
    const a = stations.toRender(st, u, v, y, {})
    const b = stations.toRender(st, tu, tv, ty, {})
    teleport(a.x, a.y + 0.1, a.z)
    addYaw(Math.atan2(-(b.x - a.x), -(b.z - a.z)) - getYaw())
    const eye = a.y + 0.1 + CAMERA.eyeHeight * player.dims.height
    const pitch = -Math.atan2(b.y - eye, Math.hypot(b.x - a.x, b.z - a.z)) // + looks down
    inputState.look.dy += (pitch - getPitch()) / (CAMERA.lookSensitivity * getCameraSensitivity())
  }
  // Fast-forward: pump `seconds` of game time through frame() without drawing (the dev pane only
  // draws during screenshots). hook(dt) runs before each frame; a truthy 'stop' return ends early.
  const fast = async (seconds, dt = 1 / 30, hook = null) => {
    fastForward++
    let t = 0
    try {
      while (t < seconds) {
        for (let i = 0; i < 120 && t < seconds; i++) {
          if (hook && hook(dt) === 'stop') return t
          frame(dt)
          t += dt
        }
        await new Promise((r) => setTimeout(r, 0))
      }
    } finally {
      fastForward--
    }
    return t
  }
  let pilot = null
  const autoRun = async (maxSeconds = 1200) => {
    const { createAutopilot } = await import('./dev/autopilot.js')
    pilot = createAutopilot({ train, stations, inspection, passengers, riders, director, run, riding, stationView })
    const t0 = performance.now()
    const t = await fast(maxSeconds, 1 / 30, (dt) => (pilot.tick(dt) === 'payout' ? 'stop' : null))
    return { simSeconds: Math.round(t), wallMs: Math.round(performance.now() - t0), log: pilot.log, run: run.state }
  }
  window.__game = { audioStress: (o) => import('./dev/audioStress.js').then((m) => m.audioStress(o)), freeCam, events, featureWorld, bossWorld, rivalWorld, remotes, crewUi, crew: crewNet && { net: crewNet, remotes, engine: remoteEngine }, tutorial, gus, sampleAt, trackHeightAt, routeWorld, stream, chooseRoute, cfg, saves, shop, loadout, fast, autoRun, run, stationView, player, scene, renderer, camera, postfx, bodies: bodyCount, teleport, riding, inputState, view: { addYaw, getYaw, getPitch, feel }, train, terrain, track, origin, rebase, applyPreset, audio, music, cab, stations, tower, passengers, wanted, inspection, sim: train.sim, gun, combat, riders, director, reveal, effects, lasso, recover, jumpers, shove, timescale, ragdolls: riders.ragdolls, engineSim: train.engineSim }
}
