// The Bloxity (Legion) SDK facade. Every SDK call goes through here. Nothing
// here may throw when the SDK is missing: a blocked sdk.bloxity.io leaves the
// game fully playable on the default avatar and keyboard controls.
// Docs: https://docs.bloxity.io/#html5
import { GAME_SLUG, GAME_TITLE, LEADERBOARDS, SETTINGS, DEV_MODE, coerceSetting } from './config.js'

export function sdk() {
  if (DEV_MODE) return null
  return (typeof window !== 'undefined' && window.Legion && window.Legion.SDK) || null
}

// --- State --------------------------------------------------------------
export const settings = {}
for (const key of Object.keys(SETTINGS)) settings[key] = coerceSetting(key, SETTINGS[key].def)

// `user` is only written from onUserChanged (re-reading getUser()). `ready`
// flips once auth has settled so the signed-in avatar load isn't pre-empted.
export const authState = { ready: false, user: null, guest: null }

let latestEquipped = null
let latestProportions = null
const avatarListeners = new Set()
const proportionListeners = new Set()
const authListeners = new Set()
const settingListeners = new Set()
const respawnListeners = new Set()
const unsubscribers = []

function emit(listeners, ...args) {
  for (const fn of listeners) {
    try {
      fn(...args)
    } catch (err) {
      console.warn('[bloxity] listener threw', err)
    }
  }
}

// Fires on any customizer change (may fire twice: optimistic, then confirmed;
// keep handlers idempotent). Each returns an unsubscribe.
export function onAvatarChanged(fn) {
  avatarListeners.add(fn)
  return () => avatarListeners.delete(fn)
}
export function onProportionsChanged(fn) {
  proportionListeners.add(fn)
  return () => proportionListeners.delete(fn)
}
export function subscribeAuth(fn) {
  authListeners.add(fn)
  fn(authState)
  return () => authListeners.delete(fn)
}
// fn(key, value) on every change of a SETTINGS key (already coerced).
export function onSetting(fn) {
  settingListeners.add(fn)
  return () => settingListeners.delete(fn)
}
// The portal's own pause-menu "Respawn" button.
export function onRespawnRequest(fn) {
  respawnListeners.add(fn)
  return () => respawnListeners.delete(fn)
}

// --- Auth ---------------------------------------------------------------
// The SDK fires onUserChanged immediately with a null user, then again once the
// portal handshake answers; a null user only settles auth after a grace period.
const GUEST_SETTLE_MS = 2500
let settleTimer = null

function settleAuth() {
  settleTimer = null
  if (authState.ready) return
  authState.ready = true
  emit(authListeners, authState)
}

function onUser() {
  const SDK = sdk()
  const user = SDK ? SDK.auth.getUser() : null
  latestEquipped = null // a different account's equip event must not linger
  latestProportions = null

  if (user || authState.ready) {
    if (settleTimer) clearTimeout(settleTimer)
    settleTimer = null
    authState.ready = true
  } else if (!settleTimer) {
    settleTimer = setTimeout(settleAuth, GUEST_SETTLE_MS)
  }
  authState.user = user
  try {
    authState.guest = user || typeof SDK.auth.getGuest !== 'function' ? null : SDK.auth.getGuest()
  } catch {
    authState.guest = null
  }
  emit(authListeners, authState)
}

// Name for the HUD badge.
export function displayName() {
  const u = authState.user
  if (u) return u.displayName || u.username || u.name || 'Player'
  const g = authState.guest
  if (g) return g.displayName || g.username || g.name || 'Guest'
  return sdk() ? 'Guest' : 'Offline'
}

// The player's Bloxity profile picture (user, else the guest's derived one) as an absolute
// http(s) URL, '' when there is none. Relative paths resolve against the CDN (staticUrl).
export function getPfp() {
  const raw = authState.user?.pfp || authState.guest?.pfp
  if (typeof raw !== 'string' || !raw) return ''
  try {
    let base = 'https://static.bloxity.io'
    try {
      base = sdk()?.environment?.()?.staticUrl || base
    } catch {
      // Older SDK builds have no environment().
    }
    const url = new URL(raw, base)
    return /^https?:$/.test(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

// --- Init ---------------------------------------------------------------
let initialised = false

export function init() {
  if (initialised) return
  initialised = true

  const SDK = sdk()
  if (!SDK) {
    if (DEV_MODE) console.info('[bloxity] VITE_DEV_MODE=true: skipping SDK/CDN, running on the default avatar')
    else console.info('[bloxity] SDK not loaded: running offline on the default avatar')
    authState.ready = true
    emit(authListeners, authState)
    return
  }

  try {
    const onLocalhost = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)
    SDK.init(onLocalhost ? { gameSlug: GAME_SLUG, portalUrl: 'https://bloxity.io' } : { gameSlug: GAME_SLUG })
    SDK.game.loadingStep(`Loading ${GAME_TITLE}`)

    for (const key of Object.keys(SETTINGS)) {
      const off = SDK.settings.listen(key, (raw) => {
        const next = coerceSetting(key, raw)
        if (settings[key] === next) return
        settings[key] = next
        emit(settingListeners, key, next)
      })
      if (typeof off === 'function') unsubscribers.push(off)
    }
    SDK.settings.triggerAll?.()

    // Part D: declare the leaderboards right after init, so Boxity shows its trophy button (it draws the panel; the game never draws
    // its own). Scores are reported by the save server from the runs it accepted, never from here.
    try {
      SDK.leaderboard?.define?.(LEADERBOARDS)
    } catch (err) {
      console.warn('[bloxity] leaderboard.define failed', err)
    }

    unsubscribers.push(SDK.auth.onUserChanged(onUser))

    if (typeof SDK.avatar?.onAvatarChanged === 'function') {
      unsubscribers.push(
        SDK.avatar.onAvatarChanged((equipped) => {
          // The event payload wins over getEquipped(), which can lag the event.
          if (equipped && typeof equipped === 'object') latestEquipped = equipped
          emit(avatarListeners)
        }),
      )
    }
    if (typeof SDK.avatar?.onProportionsChanged === 'function') {
      unsubscribers.push(
        SDK.avatar.onProportionsChanged((proportions) => {
          if (proportions && typeof proportions === 'object') latestProportions = proportions
          emit(proportionListeners)
        }),
      )
    }

    unsubscribers.push(
      SDK.player.onEvent((event) => {
        if (event === 'respawn_request') emit(respawnListeners)
      }),
    )

    SDK.game.loadingStep('Building the island')
  } catch (err) {
    console.warn('[bloxity] init failed; running without the SDK', err)
    authState.ready = true
    emit(authListeners, authState)
  }
}

export function loadingStep(text) {
  try {
    sdk()?.game.loadingStep(text)
  } catch {
    // Non-fatal.
  }
}

let announcedFirstFrame = false

// Call once the scene has rendered: tells the portal loading is done.
export function notifyFirstFrame() {
  if (announcedFirstFrame) return
  announcedFirstFrame = true
  const SDK = sdk()
  if (!SDK) return
  try {
    SDK.game.loadingEnd()
    SDK.game.gameplayStart()
  } catch {
    // Non-fatal.
  }
}

export function teardown() {
  for (const off of unsubscribers.splice(0)) {
    try {
      off()
    } catch {
      // Tearing down anyway.
    }
  }
  try {
    sdk()?.game.gameplayEnd()
  } catch {
    // Non-fatal.
  }
}

// --- Avatar accessors (null when the SDK is unavailable or the call throws) ---
export function getEquippedAvatar() {
  if (latestEquipped) return latestEquipped
  try {
    return sdk()?.avatar.getEquipped() ?? null
  } catch {
    return null
  }
}

// { height, shoulderWidth, armLength, legOffsetX, torsoScaleX, neckHeight,
// headScale }, normalised around 1.0; loader.js applyProportions() consumes it.
export function getProportions() {
  try {
    const current = sdk()?.avatar.getProportions()
    return latestProportions ? { ...current, ...latestProportions } : current ?? null
  } catch {
    return latestProportions
  }
}

// Skin texture URL with the worn face, shirt and pants already drawn on.
export function getSkinTextureUrl() {
  try {
    const url = sdk()?.avatar?.getSkinTextureUrl?.()
    return typeof url === 'string' && url ? url : null
  } catch {
    return null
  }
}

export const canCustomize = () => typeof sdk()?.avatar?.toggleCustomizer === 'function'

// Opens / closes the portal's avatar editor; edits come back through onAvatarChanged.
export function toggleCustomizer() {
  try {
    sdk()?.avatar.toggleCustomizer()
  } catch {
    // Ignore.
  }
}

// The player's Bloxity game token: the save server verifies it (POST /v1/auth/game-token/verify)
// and takes the account from that, so it is sent as `Authorization: Bearer` and never logged.
// '' for a guest or without the SDK.
export function getToken() {
  try {
    const t = sdk()?.auth?.getToken?.()
    return typeof t === 'string' ? t : ''
  } catch {
    return ''
  }
}

// --- Game server ------------------------------------------------------
// Bloxity hosting has no fixed socket URL: the matchmaker picks a pod with room (or wakes one) and
// the SDK returns its endpoint (the dev channel reaches the dev backend, prod the prod one). Each
// endpoint is pinned to one pod, so net.js builds a new Client per resolve.
export function canResolveServer() {
  try {
    return typeof sdk()?.net?.resolveEndpoint === 'function'
  } catch {
    return false
  }
}
// { endpoint, relayRoomId }: relayRoomId is the matchmaker relay pinning the pod (the endpoint is
// {playUrl}/v1/ws/<relayRoomId>). Rejects (net.js retries with backoff) when the matchmaker can't answer.
export async function resolveServerEndpoint(userId) {
  const { endpoint, roomId, cold } = await sdk().net.resolveEndpoint(GAME_SLUG, userId ? { userId } : undefined)
  if (cold) console.info('[net] waking up a server...')
  return { endpoint, relayRoomId: roomId }
}

// The ?roomId= the page was opened with: the game page's Open Rooms Join button (a bare Colyseus
// room id) or a friend invite (what updateRoom() reported: "<relayRoomId>~<colyseusRoomId>").
export function launchRoomId() {
  try {
    return new URLSearchParams(location.search).get('roomId') || ''
  } catch {
    return ''
  }
}

// Where a launch room lives: { endpoint, roomId, relayRoomId }, or null when it is gone, full or
// can't be found. A bare id needs the matchmaker's cross-pod directory (a plain joinById through
// any relay would usually land on another pod); a relay~room id is joined through its relay.
export async function locateRoom(id) {
  const playUrl = (() => {
    try {
      return sdk()?.environment?.()?.playUrl
    } catch {
      return '' // Older SDK builds have no environment().
    }
  })()
  if (!playUrl || !id) return null
  const base = playUrl.replace(/\/$/, '')
  const [relay, roomId] = id.includes('~') ? id.split('~', 2) : ['', id]
  if (relay) return { endpoint: `${base.replace(/^http/i, 'ws')}/v1/ws/${encodeURIComponent(relay)}`, roomId, relayRoomId: relay }
  const res = await fetch(`${base}/v1/dir/${encodeURIComponent(GAME_SLUG)}/list`)
  const rooms = res.ok ? (await res.json())?.rooms ?? [] : []
  const r = rooms.find((r) => r.colyseusRoomId === roomId && !r.locked && r.players < r.maxPlayers)
  return r ? { endpoint: r.joinUrl, roomId: r.colyseusRoomId, relayRoomId: r.relayRoomId } : null
}

// Every way to reach a room a hub just made for a crew, best first: the directory (whichever pod holds it; it lags ~2 s behind
// the room's creation, so ask a few times), then the relay in a "relay~room" id (the relay of whoever built the link), then
// any extra endpoint given (the hub's own). The caller tries each in turn. [{ endpoint, roomId, relayRoomId, tag }]
// FIRST a fresh relay from the matchmaker: a relay lives only while someone's socket uses it, so once the whole crew has left the
// hub page the relay in the link (and the directory's) answers 404. A new resolve reaches the game's pod (one pod until it holds
// seatCap players), which is where the hub made the room.
export async function crewRoomCandidates(id, extraEndpoint = '', tries = 2, gapMs = 1000) {
  const bare = String(id).includes('~') ? String(id).split('~', 2)[1] : String(id)
  const out = []
  try {
    const uid = authState.user ? String(authState.user.id ?? '') : ''
    const fresh = await resolveServerEndpoint(uid)
    if (fresh?.endpoint) out.push({ endpoint: fresh.endpoint, roomId: bare, relayRoomId: fresh.relayRoomId || '', tag: 'fresh' })
  } catch {
    // no matchmaker answer: the old routes below
  }
  const before = out.length
  for (let i = 0; i < tries && out.length === before; i++) {
    const loc = await locateRoom(bare).catch(() => null)
    if (loc) out.push({ ...loc, tag: 'directory' })
    else if (i < tries - 1) await new Promise((r) => setTimeout(r, gapMs))
  }
  if (String(id).includes('~')) {
    const rel = await locateRoom(id).catch(() => null)
    if (rel) out.push({ ...rel, tag: 'relay' })
  }
  if (extraEndpoint) out.push({ endpoint: extraEndpoint, roomId: bare, relayRoomId: '', tag: 'hub' })
  return out
}

// Open rooms of one kind across ALL pods (the matchmaker's directory), fullest first: { endpoint, roomId,
// relayRoomId, players }. Two players resolved to different pods would otherwise each create their own
// room and never see each other, so the hub looks here before it creates one. [] when unknown.
export async function findOpenRooms(name) {
  try {
    const playUrl = sdk()?.environment?.()?.playUrl
    if (!playUrl) return []
    const res = await fetch(`${playUrl.replace(/\/$/, '')}/v1/dir/${encodeURIComponent(GAME_SLUG)}/list`)
    const rooms = res.ok ? (await res.json())?.rooms ?? [] : []
    return rooms
      .filter((r) => r.joinUrl && !r.locked && !r.private && r.players < r.maxPlayers && (!r.name || r.name === name))
      .sort((a, b) => b.players - a.players)
      .map((r) => ({ endpoint: r.joinUrl, roomId: r.colyseusRoomId, relayRoomId: r.relayRoomId, players: r.players }))
  } catch {
    return []
  }
}

// Reports the room this player is in ('' = not in a joinable room), so the portal's friend invites
// land in it.
export function updateRoom(roomId) {
  try {
    sdk()?.game?.updateRoom?.(roomId)
  } catch {
    // Ignore.
  }
}

// --- Portal -----------------------------------------------------------
export function showMenu() {
  try {
    sdk()?.portal.showMenu(true)
  } catch {
    // Ignore.
  }
}

// Where Boxity draws its own controls over the game: the toolbar in the top-left corner and
// the chat feed under it, as [{ id, left, top, width, height }] in CSS px. fn runs now and on
// every change (resize, toolbar change). Without the SDK (dev mode, blocked CDN) it gets the
// default footprint the SDK itself assumes until the portal reports, so the HUD is laid out
// the same everywhere. Returns an unsubscribe.
export function onReservedAreas(fn) {
  try {
    const off = sdk()?.ui?.onReservedAreasChange?.((areas) => fn(Array.isArray(areas) ? areas : []))
    if (typeof off === 'function') return off
  } catch {
    // Fall back to the estimate below.
  }
  const update = () => fn(estimatedReservedAreas(window.innerWidth, window.innerHeight))
  window.addEventListener('resize', update)
  update()
  return () => window.removeEventListener('resize', update)
}

// The SDK's estimate (legion-sdk ui.estimatedAreas): an 8 px margin round one row of buttons,
// the whole width on narrow phones, and the chat feed under it.
function estimatedReservedAreas(w, h) {
  const compact = w < 640 || h <= 500
  const toolbarHeight = 16 + (w < 640 ? 32 : w < 768 ? 40 : 44)
  const chatWidth = compact ? Math.min(w * 0.7, 260) : Math.min(w * 0.8, 360)
  return [
    { id: 'toolbar', left: 0, top: 0, width: Math.min(w, w < 480 ? w : 330), height: toolbarHeight },
    { id: 'chat', left: 0, top: toolbarHeight, width: Math.round(chatWidth + 8), height: compact ? 140 : 180 },
  ]
}

export function requestFullscreen(on) {
  try {
    const SDK = sdk()
    if (!SDK) return
    if (on) SDK.portal.requestFullscreen()
    else SDK.portal.exitFullscreen()
  } catch {
    // Ignore.
  }
}

// --- Platform features (docs.bloxity.io): ad breaks, screen ads, emotes, walks, chat bubbles, death screen, revive, events ---
// Everything below is a no-op without the SDK (dev mode, blocked CDN, standalone), so one code path works everywhere.
export const platform = { adBreak: false, events: [] }
const adListeners = new Set()
const eventListeners = new Set()
let featuresInstalled = false

// fn(on) when an ad break (a rewarded video or a platform midroll) starts / ends: pause the game and mute the sound between.
export function onAdBreak(fn) {
  adListeners.add(fn)
  return () => adListeners.delete(fn)
}
export function onEventsChanged(fn) {
  eventListeners.add(fn)
  fn(platform.events)
  return () => eventListeners.delete(fn)
}

// Call once, right after init(). `handlers`: { emote(id), stopEmote(), chat(message), earned(badge) }.
export function installPlatformFeatures(handlers = {}) {
  const SDK = sdk()
  if (!SDK || featuresInstalled) return
  featuresInstalled = true
  const safe = (fn) => {
    try {
      fn()
    } catch (err) {
      console.warn('[bloxity] feature failed', err)
    }
  }
  safe(() => {
    SDK.ads?.onBreakStart?.(() => {
      platform.adBreak = true
      emit(adListeners, true)
    })
    SDK.ads?.onBreakEnd?.(() => {
      platform.adBreak = false
      emit(adListeners, false)
    })
    // The screens this game has; each one is reported with adScreen() as it opens (gameplay banners are off until Boxity turns them on).
    SDK.ads?.declareScreens?.({ lobby: {}, results: {}, panel: {}, gameplay: {} })
  })
  safe(() => {
    if (handlers.emote) SDK.game?.registerFeature?.('emotes') // only what this page can play
    if (handlers.walks) SDK.game?.registerFeature?.('walks')
  })
  safe(() =>
    unsubscribers.push(
      SDK.player.onEvent((event, data) => {
        if (event === 'play_emote') handlers.emote?.(String(data ?? ''))
        else if (event === 'stop_emote') handlers.stopEmote?.()
      }),
    ),
  )
  safe(() => {
    const off = SDK.chat?.onMessage?.((m) => handlers.chat?.(m))
    if (typeof off === 'function') unsubscribers.push(off)
  })
  safe(() => {
    const off = SDK.badges?.onEarned?.((b) => handlers.earned?.(b))
    if (typeof off === 'function') unsubscribers.push(off)
  })
  safe(() => {
    const off = SDK.events?.onChange?.((list) => {
      platform.events = Array.isArray(list) ? list : []
      emit(eventListeners, platform.events)
    })
    if (typeof off === 'function') unsubscribers.push(off)
  })
}

// The effect lines Boxity promised for the live events ("2x Cash"), for the HUD.
export const eventLines = () => platform.events.flatMap((e) => (Array.isArray(e.effects) ? e.effects : [])).filter((l) => typeof l === 'string')

// Banner ads around the game's own screens: 'menu' | 'lobby' | 'results' | 'panel' | 'gameplay'. Only reports a change.
let adScreenType = ''
export function adScreen(type, options) {
  if (type === adScreenType) return
  adScreenType = type
  try {
    sdk()?.ads?.screen?.(type, options)
  } catch {
    // Ignore.
  }
}

// --- Chat bubbles ---
export const chatBubble = (message) => {
  try {
    return sdk()?.chat?.bubbleText?.(message) ?? String(message?.text ?? '').slice(0, 60)
  } catch {
    return String(message?.text ?? '').slice(0, 60)
  }
}
export function attachChatBubble(THREE, target, text, options) {
  try {
    return sdk()?.chat?.attachBubble?.(THREE, target, text, options) ?? null
  } catch {
    return null
  }
}

// --- Emotes and walks (clips: { len, loop, tracks: { bone: [[t, xDeg, yDeg, zDeg], ...] } }) ---
const emoteCache = new Map()
let emoteCatalog = null
export async function getEmoteClip(id) {
  if (!id) return null
  if (emoteCache.has(id)) return emoteCache.get(id)
  try {
    if (!emoteCatalog) {
      const api = sdk()?.environment?.()?.apiUrl || 'https://api.bloxity.io'
      emoteCatalog = fetch(`${api}/v1/avatar/emotes`)
        .then((r) => (r.ok ? r.json() : { emotes: [] }))
        .then((j) => new Map((j.emotes ?? []).map((e) => [e.id, e.clip])))
        .catch(() => new Map())
    }
    const clip = (await emoteCatalog).get(id) ?? null
    if (clip) emoteCache.set(id, clip)
    return clip
  } catch {
    return null
  }
}
const walkCache = new Map()
// The clip of a walk id ('-1' / unknown = null: the game's own walk).
export async function getWalkClip(walkId) {
  if (!walkId || walkId === '-1' || walkId === 'undefined') return null
  if (walkCache.has(walkId)) return walkCache.get(walkId)
  try {
    const w = await sdk()?.avatar?.getWalkById?.(walkId)
    const clip = w?.clip ?? null
    walkCache.set(walkId, clip)
    return clip
  } catch {
    return null
  }
}

// --- Death screen and revive videos ---
// begin(): Boxity's ads + countdown while the player is down. Returns a handle; without Boxity { instant: true } (respawn at once).
let death = null
let revivesUsed = 0
export function deathBegin() {
  const SDK = sdk()
  if (!SDK?.deathScreen?.show) return null
  try {
    death = SDK.deathScreen.show()
    return death
  } catch {
    death = null
    return null
  }
}
// true when the player may respawn now (the countdown is over); also closes the death screen.
export function deathRespawn() {
  try {
    if (!death) return true
    const ok = death.respawn()
    if (ok) {
      death = null
      revivesUsed = 0 // a normal respawn ends the run's revives
    }
    return ok
  } catch {
    death = null
    return true
  }
}
export function deathHide() {
  try {
    if (death) sdk()?.deathScreen?.hide?.()
  } catch {
    // Ignore.
  }
  death = null
}
// Whether the death UI should offer the Revive video button.
export async function canRevive() {
  const SDK = sdk()
  try {
    if (!SDK?.videoRewards?.watchRevive || !SDK.ads?.isAvailable?.()) return false
    const cfg = await SDK.videoRewards.getConfig?.()
    if (cfg && cfg.revive && cfg.revive.enabled === false) return false
    return revivesUsed < (cfg?.revive?.perRun ?? 1)
  } catch {
    return false
  }
}
// Plays the revive video: resolves true only when it completed (then the death screen is closed).
export async function watchRevive() {
  try {
    const r = await sdk().videoRewards.watchRevive()
    if (r?.status !== 'completed') return false
    revivesUsed++
    sdk()?.deathScreen?.hide?.()
    death = null
    return true
  } catch {
    return false
  }
}

// --- Rewarded videos: items for videos, a cash-bonus video and the popup offer (all play through Boxity, which checks them) ---
export function adsAvailable() {
  try {
    return !!sdk()?.ads?.isAvailable?.()
  } catch {
    return false
  }
}
// { declared, enabled, revive, items: [{ id, name, description, videos, kind, best, enabled }], popup: { enabled, showSec } } or null.
export async function videoConfig() {
  try {
    return (await sdk()?.videoRewards?.getConfig?.()) ?? null
  } catch {
    return null
  }
}
const safeVideo = async (fn) => {
  try {
    return (await fn()) ?? { status: 'error' }
  } catch {
    return { status: 'error' }
  }
}
// { status: 'completed' | 'skipped' | 'no-fill' | 'blocked' | 'denied' (reason, retryAfterMs) | 'disabled' | 'error', rewardToken? }
export const watchItem = (id) => safeVideo(() => sdk().videoRewards.watchItem(id))
export const watchRewarded = (placement) => safeVideo(() => sdk().ads.showRewarded(placement))
export async function takePopupTurn() {
  try {
    return !!(await sdk()?.videoRewards?.takePopupTurn?.())
  } catch {
    return false
  }
}
export function popupDismissed() {
  try {
    sdk()?.videoRewards?.popupDismissed?.()
  } catch {
    // Ignore.
  }
}

// --- Platform character kit (three.js): Boxity dresses a player.glb rig in a player's whole look from one outfit key ---
// Only while Boxity has the kit switched on for this game; dress() answers null otherwise (and for custom characters), and the
// caller keeps its own manual avatar code as the fallback. The key is what crew mates exchange instead of lists of item ids.
export function getOutfitKey() {
  try {
    const k = sdk()?.avatar?.getOutfitKey?.()
    return typeof k === 'string' && k.length < 400 ? k : ''
  } catch {
    return ''
  }
}
// -> a handle { update(key), dispose() } or null. THREE and GLTFLoader are the game's own (the SDK never bundles three.js).
export async function dressRig(THREE, GLTFLoader, root, outfitKey) {
  try {
    if (!outfitKey || !sdk()?.character?.isEnabled?.()) return null
    return (await sdk().character.dress({ THREE, GLTFLoader, root, outfitKey })) ?? null
  } catch {
    return null
  }
}

// Announce a platform feature this page really supports ('play_with_friends' once private rooms work).
export function registerFeature(name) {
  try {
    sdk()?.game?.registerFeature?.(name)
  } catch {
    // Ignore.
  }
}
