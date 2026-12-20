import { ACESFilmicToneMapping, Clock, Group, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer } from 'three'
import { CAMERA, DEV_MODE, FOG, GRAPHICS_PRESETS, ORIGIN, STATION, TRAIN, graphicsPreset, RENDER } from './config.js'
import * as bloxity from './bloxity.js'
import { inputState, install as installInput, onKey } from './input.js'
import { installTouch, onWorldTap } from './touch.js'
import { createPlayerBody, interpolate as interpolatePlayer, player, resetPlayer, respawn, setSpawnProvider, shiftPlayer } from './player.js'
import { addYaw, feel, getCameraSensitivity, getPitch, getYaw, setCameraSensitivity, shiftCamera, syncYawToPlayer, update as updateCamera } from './camera.js'
import * as physics from './physics.js'
import { bodyCount, initPhysics, stepPhysics } from './physics.js'
import { createLighting } from './lighting.js'
import { createWorld } from './world.js'
import { createPostFx } from './postfx.js'
import { setNeonBloom } from './propkit.js'
import { origin, onRebase, rebase } from './origin.js'
import { createTrack, initPath, nearestS } from './track.js'
import { createTerrain } from './terrain.js'
import { createParticles } from './particles.js'
import { createTrain } from './train/train.js'
import * as audio from './audio/audio.js'
import * as music from './audio/music.js'
import { createTrainAudio } from './audio/trainAudio.js'
import { createEngineAudio } from './audio/engineAudio.js'
import { createCab } from './train/cab.js'
import { createRiding } from './train/riding.js'
import { createRiderAudio } from './audio/riderAudio.js'
import { createStations } from './station/station.js'
import { createTower } from './station/tower.js'
import { createStationAudio } from './audio/stationAudio.js'
import { createPassengers } from './passengers/passengers.js'
import { createHud } from './hud.js'
import { createWanted } from './station/wanted.js'
import { createInspection } from './inspect/inspection.js'
import { createInspectAudio } from './audio/inspectAudio.js'
import { createBanditAudio } from './audio/banditAudio.js'
import { createGun } from './combat/gun.js'
import { createEffects } from './combat/effects.js'
import { createCombat } from './combat/combat.js'
import { createRiders } from './bandits/riders.js'
import { createDirector } from './bandits/director.js'
import { createReveal } from './bandits/reveal.js'
import { createPerf } from './perf.js'
import { buildDefaultCharacter, loadBaseCharacter } from './avatar/character.js'
import { applyProportions, attachEquippedAccessories } from './avatar/loader.js'
import { disposeAnimator, makeAnimator } from './avatar/animator.js'

// Boot order: Bloxity SDK -> renderer -> Rapier (async wasm) -> sky + lighting,
// track path, desert terrain, player body, train -> audio (unlocks on the first
// tap) -> avatar (async, swaps in when ready) -> loop. The SDK is optional at every step.
let lighting = null
let renderer = null
let postfx = null
let terrain = null
let track = null
let particles = null
let perf = null
let presetName = ''

function applyPreset(name) {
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
  if (scene?.fog) {
    scene.fog.far = Math.min(FOG.far, next.view * 0.95)
    scene.fog.near = Math.min(FOG.near, scene.fog.far * 0.3)
  }
  perf?.setPreset(presetName)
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
terrain = createTerrain(scene)
particles = createParticles(scene, renderer)
createPlayerBody() // before the train: its tick runs first, then the train may shove the player
const train = createTrain(scene, particles)
const stations = createStations({ scene, train })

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
  pullDown: () => tower?.pullDown(),
  pullUp: () => tower?.pullUp(),
  read: () => wanted?.read(),
})
riding = createRiding({ train, terrain, scene, hud, sfx, groundAt: stations.groundAt })
const riderAudio = createRiderAudio({ particles, train })
cab = createCab({ train, camera, particles, hud, sfx, platforms: stations, riding })
onWorldTap((x, y) => cab.tap(x, y))

// --- Stations (Phase 4): water tower, passengers, station sound and music ---
const stationAudio = createStationAudio()
const quality = () => Math.max(0, Math.min(1, (particles.scale - 0.35) / 0.65)) // 0 on Low .. 1 on High
let tower = null
tower = createTower({ scene, stations, train, riding, hud, particles, sfx: stationAudio, quality })
const passengers = createPassengers({ scene, stations, train, riding, camera, sfx: stationAudio, hud, quality })
// --- Wanted board (Phase 5): posters of this station's outlaws; E or READ POSTERS opens them ---
const wanted = createWanted({ scene, stations, hud, sfx: stationAudio })
// --- Inspection (Phase 6): papers, the question, hat, beard, baggage; Board / Refuse / Arrest ---
const inspectSfx = createInspectAudio()
const gun = createGun({ camera, scene, particles, sfx: inspectSfx }) // the one revolver (inspection and fights)
const inspection = createInspection({ scene, camera, renderer, lighting, canvas: renderer.domElement, stations, passengers, wanted, hud, particles, quality, train, gun, sfx: inspectSfx })
// --- Bandits (Phase 7): riders, the chase, the fight aboard, outlaws revealing themselves ---
const banditSfx = createBanditAudio()
const effects = createEffects({ scene, camera, particles, train, quality, sfx: banditSfx })
const riders = createRiders({ scene, camera, train, terrain, particles, effects, sfx: banditSfx, quality })
let reveal = null
const folks = { raycast: (o, d, max) => reveal?.raycast(o, d, max) ?? null, hit: (f, d) => reveal?.hit(f, d) }
const combat = createCombat({ camera, canvas: renderer.domElement, gun, riding, train, terrain, stations, effects, sfx: banditSfx, riders, folks, inspection })
riders.setTarget(combat)
const director = createDirector({ riders, combat, passengers, stations, train, effects, sfx: banditSfx, hud, music })
reveal = createReveal({ passengers, stations, train, camera, combat, sfx: { play: (n, p, o) => (banditSfx.play(n, p, o) || inspectSfx.play(n, p, o)) }, hud, particles, arrest: inspection.arrest, director })
reveal.setEffects(effects)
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
bloxity.onRespawnRequest(respawn)

// --- Keys --------------------------------------------------------------------
onKey('KeyN', () => lighting.toggleDayNight())
onKey('KeyR', respawn)
onKey('KeyT', respawn)
if (import.meta.env.DEV || DEV_MODE) {
  // Dev: K refill coal and water, O pressure to the green, L next station just ahead.
  onKey('KeyK', () => train.engineSim.refill())
  onKey('KeyO', () => train.engineSim.setPressure(0.6))
  onKey('KeyL', () => stations.placeAhead(train.s - TRAIN.cab.z))
  // U: paint the outlaws' coats red (to check the posters against the crowd).
  let marked = false
  onKey('KeyU', () => passengers.markOutlaws((marked = !marked)))
  // Y: a bandit attack now (with its warning).
  onKey('KeyY', () => director.now())
}
installTouch({ day: () => lighting.toggleDayNight(), respawn })

// Adaptive quality: sustained low frame rate steps the preset down one notch.
const ORDER = ['Ultra', 'High', 'Medium', 'Low']
perf.onLow(() => {
  const i = ORDER.indexOf(presetName)
  if (i >= 0 && i < ORDER.length - 1) applyPreset(ORDER[i + 1])
})

// --- Loop -------------------------------------------------------------------
const clock = new Clock()
let shownLoading = true
let readySince = 0
let night = 0
let nearTimer = 0
const nearest = { s: 0, distance: 0 }

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1) // clamp huge frames (tab switch, breakpoint)
  const elapsed = clock.elapsedTime
  perf.begin()

  // Floating origin: keep the train near render-space zero.
  const tp = train.position
  if (tp.x * tp.x + tp.z * tp.z > ORIGIN.rebaseDistance * ORIGIN.rebaseDistance) rebase(Math.round(tp.x), Math.round(tp.z))

  stepPhysics(dt) // player controller, train, then the world, at the fixed rate
  interpolatePlayer()
  train.update(dt, physics.alpha)
  riding.update(dt) // after the train: the rider is drawn on its swaying bodies
  cab.update(dt)
  riderAudio.update(dt)
  stations.update(dt, train.s, train.speed)
  tower.update(dt, night)
  passengers.update(dt)
  wanted.update()
  inspection.update(dt)
  reveal.update(dt)
  director.update(dt)
  riders.update(dt)
  combat.update(dt)
  player.offSurface = player.riding || stations.groundAt(player.position.x, player.position.z) < player.position.y - 0.3 ? 'sand' : 'wood'
  hud.update(dt)

  const p = player.renderPosition
  playerGroup.position.set(p.x, p.y, p.z)
  playerGroup.rotation.y = player.facing

  updateCamera(camera, dt)
  combat.afterCamera() // knocked down: the view drops and tips
  gun.update(dt, getYaw(), Math.abs(inputState.move.x) + Math.abs(inputState.move.z) > 0.1) // the revolver in hand, and its aim zoom
  effects.update(dt)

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

  particles.update(dt, camera, scene.fog, renderer.domElement.height)
  world.update(dt, camera)
  lighting.update(dt, playerGroup.position)
  night += ((lighting.isNight() ? 1 : 0) - night) * Math.min(1, dt / 2)
  inspection.light(night) // after lighting.update: a lantern's worth of exposure on a night close-up
  train.setNight(night)
  cab.setNight(night)
  stations.setNight(night)
  terrain.setNight(night)
  world.setNight(night)
  particles.setLight(1 - night * 0.75)

  audio.updateListener(camera)
  trainAudio.update()
  music.setSpeed(Math.abs(train.speed))
  // Station layer: in as the train slows on the approach, out once it has pulled away.
  const off = stations.offset
  const wantStation = off > -SM.approach && off < SM.leave && (Math.abs(train.speed) < SM.slow || Math.abs(off) < STATION.boardWindow)
  if (wantStation !== stationMusic) {
    stationMusic = wantStation
    music.setLayer('station', wantStation)
    music.setLayer('travel', !wantStation)
  }

  postfx.render()
  perf.end(dt)

  // Loading ends once the scene has drawn and the avatar has had its chance (max ~5 s).
  if (shownLoading) {
    readySince += dt
    if (avatarReady || readySince > 5) {
      shownLoading = false
      bloxity.notifyFirstFrame()
    }
  }
  void elapsed
})

window.addEventListener('beforeunload', bloxity.teardown)

// Dev-only console hook, e.g. __game.teleport(-24, 0, 6, Math.PI / 2)
if (import.meta.env.DEV) {
  const teleport = (x, y, z, facing = player.facing) => {
    terrain.ensureAround(x, z)
    resetPlayer({ x, y, z }, facing)
    syncYawToPlayer()
  }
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
  window.__game = { stationView, player, scene, renderer, camera, postfx, bodies: bodyCount, teleport, riding, inputState, view: { addYaw, getYaw, feel }, train, terrain, track, origin, rebase, applyPreset, audio, music, cab, stations, tower, passengers, wanted, inspection, sim: train.sim, gun, combat, riders, director, reveal, effects, engineSim: train.engineSim }
}
