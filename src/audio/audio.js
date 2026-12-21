import { AUDIO } from '../config.js'

// The one audio manager. Every sound goes through it.
//
// Graph: voice -> bus (music, effects, ambience, interface, voice) -> [duck] ->
// master -> limiter -> speakers. Music, effects and ambience pass through a duck
// gain that priority cues pull down for a moment; interface and voice don't.
//
// Voices: a fixed pool of AUDIO.maxVoices slots, each a persistent gain + 3D
// panner + stereo panner. A play request takes a free slot or steals a
// lower-priority one; per-sound caps (`max`) and cooldowns stop the same sound
// stacking into noise; every play gets a small random pitch/volume change and a
// random pick among the sound's variants. On the Low preset positional sounds use
// the cheap stereo path (manual pan + distance falloff) instead of 3D panning.
//
// Browser safety: the context is created and resumed on the first tap/key
// (autoplay rules), iOS is put in 'playback' mode so the silent switch doesn't
// mute it, the context suspends while the tab is hidden and resumes when it
// returns; sounds are synthesised once and reused.

const BUSES = ['music', 'effects', 'ambience', 'interface', 'voice']
const DUCKED = new Set(['music', 'effects', 'ambience'])

let ctx = null
let master = null
let duckGain = null
let echoIn = null
let echoOut = null
const echoSends = [] // loop sends (set with the echo level)
let echoLevel = 0
const buses = {}
const volumes = { master: 1, ...Object.fromEntries(BUSES.map((b) => [b, 1])) }
const sounds = new Map() // name -> { buffers, bus, max, cooldown, gain, pitch, priority, last }
const slots = []
const readyListeners = []
let unlocked = false
let spatial = true
let simOffset = null
const listenerState = { x: 0, y: 0, z: 0, fx: 0, fz: -1, rx: 1, rz: 0 }

export const isReady = () => unlocked
export const context = () => ctx
export const bus = (name) => buses[name]

export function onReady(fn) {
  if (unlocked) fn(ctx)
  else readyListeners.push(fn)
}

function build() {
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return false
  ctx = new AC({ latencyHint: 'interactive' })
  const L = AUDIO.limiter
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = L.threshold
  limiter.knee.value = L.knee
  limiter.ratio.value = L.ratio
  limiter.attack.value = L.attack
  limiter.release.value = L.release
  limiter.connect(ctx.destination)
  master = ctx.createGain()
  master.connect(limiter)
  duckGain = ctx.createGain()
  duckGain.connect(master)
  for (const name of BUSES) {
    const g = ctx.createGain()
    g.connect(DUCKED.has(name) ? duckGain : master)
    buses[name] = g
  }
  // The canyon's echo: one send bus shared by every sound that asks (a delay with filtered feedback).
  const E = AUDIO.canyon.echo
  echoIn = ctx.createGain()
  const echoDelay = ctx.createDelay(1)
  echoDelay.delayTime.value = E.delay
  const echoLp = ctx.createBiquadFilter()
  echoLp.type = 'lowpass'
  echoLp.frequency.value = E.lowpass
  const echoFb = ctx.createGain()
  echoFb.gain.value = E.feedback
  echoOut = ctx.createGain()
  echoOut.gain.value = 0
  echoIn.connect(echoDelay)
  echoDelay.connect(echoLp)
  echoLp.connect(echoFb)
  echoFb.connect(echoDelay)
  echoLp.connect(echoOut)
  echoOut.connect(duckGain)
  applyVolumes()
  const P = AUDIO.panner
  for (let i = 0; i < AUDIO.maxVoices; i++) {
    const input = ctx.createGain()
    const panner = ctx.createPanner()
    panner.panningModel = 'equalpower'
    panner.distanceModel = 'inverse'
    panner.refDistance = P.refDistance
    panner.rolloffFactor = P.rolloff
    panner.maxDistance = P.maxDistance
    const stereo = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain()
    const send = ctx.createGain()
    send.gain.value = 0
    send.connect(echoIn)
    slots.push({ input, panner, stereo, send, source: null, end: 0, start: 0, name: '', group: null, rank: 0, priority: 0, routed: null, bus: null })
  }
  return true
}

let adMuted = false
// An ad break (Boxity's rewarded video or midroll): silence the game while it plays.
export function setAdMute(on) {
  adMuted = on
  applyVolumes()
}

function applyVolumes() {
  if (!ctx) return
  master.gain.value = adMuted ? 0 : AUDIO.master * volumes.master
  for (const name of BUSES) buses[name].gain.value = (AUDIO.buses[name] ?? 1) * volumes[name]
}

// Bus volume 0..1 from settings: 'master', 'music', 'effects', 'ambience', 'interface', 'voice'.
export function setVolume(name, v) {
  if (!(name in volumes)) return
  volumes[name] = v
  applyVolumes()
}

export function setSpatial(on) {
  spatial = on
}
export const isSpatialPreset = () => spatial

// Registers a sound: buffers is an array of variants (AudioBuffer).
// group: sounds sharing one cap (every gun: 'gun'), the group's cap being the members' max;
// a member of higher rank takes the oldest lower-ranked voice when the group is full.
export function register(name, buffers, { bus = 'effects', max = 4, cooldown = 0.03, gain = 1, pitch = 0.05, priority = 0, group = null, rank = 0, echo = 0 } = {}) {
  sounds.set(name, { buffers, bus, max, cooldown, gain, pitch, priority, group, rank, echo, last: -1 })
}

// Wraps channel data (one Float32Array per channel) into an AudioBuffer.
export function makeBuffer(channels) {
  const b = ctx.createBuffer(channels.length, channels[0].length, ctx.sampleRate)
  channels.forEach((data, i) => b.copyToChannel(data, i))
  return b
}

function route(slot, toBus, positional) {
  const target = positional && spatial ? slot.panner : slot.stereo
  if (slot.routed !== target) {
    slot.input.disconnect()
    slot.input.connect(target)
    slot.routed = target
  }
  if (slot.bus !== toBus) {
    slot.panner.disconnect()
    slot.stereo.disconnect()
    slot.panner.connect(toBus)
    slot.stereo.connect(toBus)
    slot.panner.connect(slot.send)
    slot.stereo.connect(slot.send)
    slot.bus = toBus
  }
}

function freeSlotFor(priority, now, remote = false) {
  let best = null
  for (const s of slots) if (s.end <= now) return s
  if (remote) return null // another player's sound never takes a voice from anything
  // Your own sounds take a teammate's voice before anyone else's.
  for (const s of slots) if (s.remote && (!best || s.start < best.start)) best = s
  if (best) {
    try {
      best.source?.stop()
    } catch {
      // Already stopped.
    }
    return best
  }
  // Steal the oldest voice with lower or equal priority.
  for (const s of slots) if (s.priority <= priority && (!best || s.start < best.start)) best = s
  if (best?.source) {
    try {
      best.source.stop()
    } catch {
      // Already stopped.
    }
  }
  return best
}

// Plays a registered sound. opts: when (context time), x/y/z (world position,
// omit for non-positional), gain, rate, remote (another crew member's sound: never priority, never
// ducks the music, never steals a voice, and goes first when your own sound needs one).
// Returns false if it was capped or dropped.
export function play(name, opts = {}) {
  if (!unlocked || ctx.state !== 'running') return false
  const snd = sounds.get(name)
  if (!snd) return false
  const now = ctx.currentTime
  const when = Math.max(now, opts.when ?? now)
  if (when - snd.last < snd.cooldown) return false
  let active = 0
  let teammate = null
  for (const s of slots) {
    if (s.name !== name || s.end <= now) continue
    active++
    if (s.remote && (!teammate || s.start < teammate.start)) teammate = s
  }
  if (active >= snd.max) {
    // Full of this sound: your own takes a teammate's slot of it; a teammate's never takes yours.
    if (opts.remote || !teammate) return false
    try {
      teammate.source?.stop()
    } catch {
      // Already stopped.
    }
    teammate.end = now
  }
  if (snd.group) {
    let inGroup = 0
    let victim = null
    for (const s of slots) {
      if (s.group !== snd.group || s.end <= now) continue
      inGroup++
      // A teammate's sound goes first; otherwise a lower-ranked one, the oldest.
      if ((s.remote || s.rank < snd.rank) && (!victim || (s.remote && !victim.remote) || (s.remote === victim.remote && s.start < victim.start))) victim = s
    }
    if (inGroup >= snd.max) {
      if (opts.remote || !victim) return false
      try {
        victim.source?.stop()
      } catch {
        // Already stopped.
      }
      victim.end = now
    }
  }
  const prio = opts.remote ? 0 : snd.priority
  const slot = freeSlotFor(prio, now, opts.remote === true)
  if (!slot) return false

  const buffer = snd.buffers[Math.floor(Math.random() * snd.buffers.length)]
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const rate = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * snd.pitch)
  src.playbackRate.value = rate
  let g = snd.gain * (opts.gain ?? 1) * (0.9 + Math.random() * 0.2)

  const positional = opts.x !== undefined
  route(slot, buses[snd.bus], positional)
  if (positional) {
    if (spatial) {
      const p = slot.panner
      if (p.positionX) {
        p.positionX.value = opts.x
        p.positionY.value = opts.y
        p.positionZ.value = opts.z
      } else p.setPosition(opts.x, opts.y, opts.z)
    } else {
      // Cheap stereo: pan by the side the sound is on, inverse distance falloff.
      const L = listenerState
      const dx = opts.x - L.x
      const dz = opts.z - L.z
      const d = Math.hypot(dx, opts.y - L.y, dz)
      const P = AUDIO.panner
      g *= P.refDistance / (P.refDistance + P.rolloff * Math.max(0, d - P.refDistance))
      if (slot.stereo.pan) slot.stereo.pan.value = d > 0.01 ? Math.max(-1, Math.min(1, (dx * L.rx + dz * L.rz) / d)) : 0
    }
  } else if (slot.stereo.pan) slot.stereo.pan.value = 0
  slot.send.gain.value = snd.echo // 0 for most sounds; the wet level is the shared echo bus's
  slot.input.gain.value = g
  src.connect(slot.input)
  src.start(when)
  slot.source = src
  slot.start = when
  slot.end = when + buffer.duration / rate
  slot.name = name
  slot.group = snd.group
  slot.rank = snd.rank
  slot.priority = prio
  slot.remote = opts.remote === true
  snd.last = when
  if (prio > 0) duck()
  return true
}

// Voices in use right now: { active, remote (another crew member's), ducks (priority cues so far) }.
// For the HUD's debug line and the co-op tests.
export function voices() {
  const now = ctx ? ctx.currentTime : 0
  let active = 0
  let remote = 0
  for (const s of slots) if (s.end > now) (active++, s.remote && remote++)
  return { active, remote, ducks: duckCount }
}

// Dev / tests (Phase 17b): every registered sound with its caps and how many of it sound now, and the group caps.
export function inspect() {
  const now = ctx ? ctx.currentTime : 0
  const out = { total: 0, sounds: [], groups: {} }
  for (const s of slots) if (s.end > now) out.total++
  for (const [name, snd] of sounds) {
    let active = 0
    for (const s of slots) if (s.name === name && s.end > now) active++
    out.sounds.push({ name, max: snd.max, group: snd.group, active, priority: snd.priority, bus: snd.bus, cooldown: snd.cooldown, gain: snd.gain })
    if (snd.group) {
      const g = (out.groups[snd.group] ??= { max: 0, active: 0 })
      g.max = Math.max(g.max, snd.max)
    }
  }
  for (const s of slots) if (s.end > now && s.group) out.groups[s.group].active++
  return out
}
export const isRunningNow = () => !!ctx && ctx.state === 'running'

// How many of another crew member's voices are sounding now (no allocation: the AI crew's cap reads it per event).
export function remoteCount() {
  const now = ctx ? ctx.currentTime : 0
  let n = 0
  for (const s of slots) if (s.end > now && s.remote) n++
  return n
}

// The canyon's echo level 0..1 (the walls: 1 deep in the canyon, 0 on the flats).
export function setEcho(level) {
  if (!ctx) return
  const v = Math.max(0, Math.min(1, level))
  if (Math.abs(v - echoLevel) < 0.01) return
  echoLevel = v
  echoOut.gain.setTargetAtTime(v * AUDIO.canyon.echo.level, ctx.currentTime, 0.4)
}

// Briefly pulls music, effects and ambience down under a priority cue.
let duckCount = 0
export function duck(hold = 0.8) {
  duckCount++
  if (!ctx) return
  const D = AUDIO.duck
  const g = duckGain.gain
  const now = ctx.currentTime
  g.cancelScheduledValues(now)
  g.setTargetAtTime(D.amount, now, D.attack / 3)
  g.setTargetAtTime(1, now + hold, D.release / 3)
}

// A looping buffer with its own gain (and 3D position when positional).
export function loop(buffer, busName, { positional = false, echo = 0 } = {}) {
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.loop = true
  const gain = ctx.createGain()
  gain.gain.value = 0
  let panner = null
  src.connect(gain)
  if (positional) {
    panner = ctx.createPanner()
    panner.panningModel = 'equalpower'
    panner.distanceModel = 'inverse'
    panner.refDistance = AUDIO.panner.refDistance * 1.5
    panner.rolloffFactor = AUDIO.panner.rolloff
    panner.maxDistance = AUDIO.panner.maxDistance
    gain.connect(panner)
    panner.connect(buses[busName])
  } else gain.connect(buses[busName])
  if (echo > 0) {
    const send = ctx.createGain()
    send.gain.value = echo
    ;(panner ?? gain).connect(send)
    send.connect(echoIn)
  }
  src.start()
  let level = 0
  let rate = 1
  let source = src
  return {
    // Swap the looped sound (a new whistle): the new source starts under the same gain.
    setBuffer(b) {
      const next = ctx.createBufferSource()
      next.buffer = b
      next.loop = true
      next.playbackRate.value = rate
      next.connect(gain)
      next.start()
      try {
        source.stop()
      } catch {
        // already stopped
      }
      source.disconnect()
      source = next
    },
    setGain(v, ease = 0.15) {
      if (Math.abs(v - level) < 0.002) return
      level = v
      gain.gain.setTargetAtTime(v, ctx.currentTime, ease)
    },
    setRate(r) {
      rate = r
      source.playbackRate.value = r
    },
    setPosition(x, y, z) {
      if (!panner) return
      if (spatial) {
        if (panner.positionX) {
          panner.positionX.value = x
          panner.positionY.value = y
          panner.positionZ.value = z
        } else panner.setPosition(x, y, z)
      } else {
        // Low preset: keep it centred on the listener (falloff applied by the caller's gain).
        const L = listenerState
        if (panner.positionX) {
          panner.positionX.value = L.x
          panner.positionY.value = L.y
          panner.positionZ.value = L.z
        } else panner.setPosition(L.x, L.y, L.z)
      }
    },
  }
}

// Listener follows the camera every frame.
export function updateListener(camera) {
  const L = listenerState
  const e = camera.matrixWorld.elements
  L.x = e[12]
  L.y = e[13]
  L.z = e[14]
  L.fx = -e[8]
  L.fz = -e[10]
  L.rx = e[0]
  L.rz = e[2]
  if (!ctx) return
  const l = ctx.listener
  if (l.positionX) {
    l.positionX.value = L.x
    l.positionY.value = L.y
    l.positionZ.value = L.z
    l.forwardX.value = -e[8]
    l.forwardY.value = -e[9]
    l.forwardZ.value = -e[10]
    l.upX.value = e[4]
    l.upY.value = e[5]
    l.upZ.value = e[6]
  } else {
    l.setPosition(L.x, L.y, L.z)
    l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6])
  }
}
export const listener = listenerState

// Maps simulation time (s) to context time with a small, steady latency, so
// events stamped inside physics ticks play evenly spaced.
export function at(simTime) {
  if (!ctx) return 0
  const now = ctx.currentTime
  let t = simOffset === null ? -1 : simTime + simOffset
  if (t < now + 0.005 || t > now + 0.3) {
    simOffset = now + 0.06 - simTime
    t = simTime + simOffset
  }
  return t
}

// --- Unlock and lifecycle --------------------------------------------------------------
export function install() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'
  } catch {
    // Not supported.
  }
  const unlock = () => {
    if (!ctx && !build()) return
    const done = () => {
      if (ctx.state !== 'running' || unlocked) return
      unlocked = true
      // iOS: a silent buffer inside the gesture finishes the unlock.
      const s = ctx.createBufferSource()
      s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate)
      s.connect(ctx.destination)
      s.start()
      for (const fn of readyListeners.splice(0)) fn(ctx)
      for (const type of ['pointerdown', 'keydown', 'touchend']) window.removeEventListener(type, unlock, true)
    }
    if (ctx.state === 'running') done()
    else ctx.resume().then(done, () => {})
  }
  for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, unlock, true)

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.hidden) ctx.suspend().catch(() => {})
    else if (unlocked) {
      ctx.resume().catch(() => {})
      simOffset = null // resync event timing after the gap
    }
  })
  // iOS can interrupt the context (calls, other apps); a tap resumes it.
  window.addEventListener(
    'pointerdown',
    () => {
      if (ctx && unlocked && !document.hidden && ctx.state !== 'running') ctx.resume().catch(() => {})
    },
    true,
  )
}
