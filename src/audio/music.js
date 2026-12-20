import { MUSIC } from '../config.js'
import * as audio from './audio.js'
import { bowed, brass, harmonica, kick, pluck, snare, strum, tom } from './synth.js'

// Layered music. One beat clock, one key, one tempo for every layer; a layer
// switched on or off only fades on the next bar line, so layers never drift out
// of sync and nothing restarts on events. Notes are scheduled a little ahead on
// the audio clock (MUSIC.lookahead) from a timer, independent of frame rate.
//
// Phase 9 adds the arrival fanfare layer (fanfare()): brass over two bars, on a bar line.
// Phase 7 adds the bandit attack: a drums layer (kick, snare, toms) and a brass layer
// (stabs on the chord tones), both on the same beat clock; the fight holds the tempo
// up (MUSIC.fightBpm) so a slow train still gets a driving beat.
// Phase 4 adds the station layer (fingerpicked guitar and harmonica), which takes
// over from the travel layer while the train pulls in, waits and pulls out.
// Phase 2 adds the tension layer (low strings) while boiler pressure is in the red;
// Phase 6 also holds it on while a suspect is being inspected (request()).
// Phase 1 has the calm travel layer: boom-chick rhythm guitar (bass on 1 and 3,
// strums on 2 and 4 with an upstroke), and a picked arpeggio over the second
// half of the progression. Its tempo follows the train's speed. Later phases add
// tension, combat and station layers through addLayer().

const layers = new Map() // name -> { gain, on, want, parts(bar, beat, t, beatDur) }
let bpm = MUSIC.bpm.min
let targetBpm = MUSIC.bpm.min
let beat = 0 // beats since start
let nextTime = 0
let timer = null
let notes = null // pre-rendered buffers

async function renderNotes(ctx) {
  const sr = ctx.sampleRate
  const out = { strum: new Map(), bass: new Map(), pick: new Map() }
  const idle = () => new Promise((r) => setTimeout(r, 0)) // spread the work over frames
  let seed = 0
  for (const chord of MUSIC.progression) {
    const key = chord.tones.join(',')
    if (!out.strum.has(key)) {
      out.strum.set(key, { down: audio.makeBuffer([strum(sr, chord.tones, false, seed++)]), up: audio.makeBuffer([strum(sr, chord.tones, true, seed++)]) })
      await idle()
    }
    for (const m of [chord.root, chord.root + 7]) {
      if (!out.bass.has(m)) out.bass.set(m, audio.makeBuffer([pluck(sr, m, { bass: true })]))
    }
    for (const m of chord.tones) if (!out.pick.has(m + 12)) out.pick.set(m + 12, audio.makeBuffer([pluck(sr, m + 12)]))
    await idle()
  }
  return out
}

// Tension strings: a bowed low root and fifth per chord, one bar long at the
// slowest tempo (faster tempos overlap them a little, which only thickens the swell).
async function renderStrings(ctx) {
  const sr = ctx.sampleRate
  const out = new Map()
  const bar = (60 / MUSIC.bpm.min) * MUSIC.beatsPerBar
  for (const chord of MUSIC.progression) {
    for (const m of [chord.root, chord.root + 7, chord.root - 12]) {
      if (!out.has(m)) {
        out.set(m, audio.makeBuffer([bowed(sr, m, bar * 0.5)]))
        await new Promise((r) => setTimeout(r, 0))
      }
    }
  }
  return out
}
let strings = null

// Low strings: root + fifth swelling every half bar, a deep pedal on the bar line.
function tensionParts(bar, inBar, t, beatDur, layer) {
  if (!strings) return
  const chord = MUSIC.progression[bar % MUSIC.progression.length]
  if (inBar === 0) note(strings.get(chord.root - 12), layer, t, 0.55)
  if (inBar === 0 || inBar === 2) {
    note(strings.get(chord.root), layer, t, 0.5)
    note(strings.get(chord.root + 7), layer, t + beatDur * 0.04, 0.38)
  }
}

function note(buffer, layer, when, gain) {
  if (!buffer) return
  const ctx = audio.context()
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const g = ctx.createGain()
  g.gain.value = gain * (0.9 + Math.random() * 0.2)
  src.connect(g)
  g.connect(layer.gain)
  src.start(when + (Math.random() - 0.5) * 0.008) // a little human timing
  src.onended = () => g.disconnect()
}

export function addLayer(name, gain, parts) {
  const ctx = audio.context()
  const node = ctx.createGain()
  node.gain.value = 0
  node.connect(audio.bus('music'))
  layers.set(name, { gain: node, level: gain, on: false, want: false, parts })
}

// Switch a layer; it takes effect on the next bar line (remembered until the layer exists).
export function setLayer(name, on) {
  const l = layers.get(name)
  if (l) l.want = on
  pending.set(name, on)
}
const pending = new Map()

// A layer several things may want at once (the tension strings: boiler in the red,
// a suspect under inspection): on while any source asks for it.
const requests = new Map() // layer -> Set of sources
export function request(name, source, on) {
  if (!requests.has(name)) requests.set(name, new Set())
  const set = requests.get(name)
  if (on) set.add(source)
  else set.delete(source)
  setLayer(name, set.size > 0)
}

// Tempo follows the train: 0..speedForMax m/s -> bpm.min..max.
let fight = false
export function setSpeed(speed) {
  const t = Math.max(0, Math.min(1, speed / MUSIC.speedForMax))
  targetBpm = MUSIC.bpm.min + (MUSIC.bpm.max - MUSIC.bpm.min) * t
  if (fight) targetBpm = Math.max(targetBpm, MUSIC.fightBpm)
}
// A bandit attack: drums and brass in on the next bar line, the tempo driven up.
export function setFight(on) {
  fight = on
  setLayer('drums', on)
  setLayer('brass', on && !bossOn)
}
// Phase 17b: the gang boss's own theme. A heavy half-time pulse of toms, a low brass pedal and a rising four-note motif every fourth bar,
// built from the same samples as the attack (no extra rendering), in the same key and tempo, on the bar line. The attack's brass stabs
// step aside while it plays so the two never fight; the drums carry on under it.
let bossOn = false
export function setBoss(on) {
  bossOn = on
  setLayer('boss', on)
  setLayer('brass', fight && !on)
}

function scheduleBeat(t) {
  const bpb = MUSIC.beatsPerBar
  const inBar = beat % bpb
  const bar = Math.floor(beat / bpb)
  const beatDur = 60 / bpm
  if (inBar === 0) {
    variant = variantWant // the route's travel variant changes on a bar line too
    // Bar line: layers switch here, fading over MUSIC.fade beats.
    for (const l of layers.values()) {
      if (l.want !== l.on) {
        l.on = l.want
        const g = l.gain.gain
        g.cancelScheduledValues(t)
        g.setValueAtTime(g.value, t)
        g.linearRampToValueAtTime(l.on ? l.level : 0, t + MUSIC.fade * beatDur)
      }
    }
  }
  for (const l of layers.values()) {
    if (!l.on && l.gain.gain.value < 0.001) continue
    l.parts(bar, inBar, t, beatDur, l)
  }
}

// Phase 11: the travel layer has a canyon variant (same tempo, key and progression), swapped on a
// bar line: the boom-chick thins out and a picked line answers itself, like an echo off the walls.
let variant = 'desert'
let variantWant = 'desert'
export function setRoute(theme) {
  variantWant = theme === 'canyon' || MUSIC.themes[theme] ? theme : 'desert'
}
function canyonParts(bar, inBar, t, beatDur, layer, chord) {
  const T = MUSIC.themes[variant]
  const C = T ?? MUSIC.canyon
  const oct = T ? T.oct : 12
  if (T && T.spark && (inBar === 1 || inBar === 3)) note(notes.pick.get(chord.tones[(bar + inBar) % chord.tones.length] + 24), layer, t + beatDur * 0.25, T.spark)
  if (inBar === 0) note(notes.bass.get(chord.root), layer, t, 0.9 * C.bass)
  if (inBar === 2) note(notes.bass.get(chord.root + 7), layer, t, 0.6 * C.bass)
  const tones = chord.tones
  const a = tones[(inBar * 2 + (bar & 1)) % tones.length] + oct
  const b = tones[(inBar * 2 + 3) % tones.length] + oct
  note(notes.pick.get(a), layer, t + beatDur / 2, C.pick)
  note(notes.pick.get(a), layer, t + beatDur / 2 + beatDur * 0.75, C.pick * C.echo * 3) // the answer, softer
  if (inBar === 1 || inBar === 3) {
    note(notes.pick.get(b), layer, t + beatDur * 0.75, C.pick * 0.8)
    note(notes.pick.get(b), layer, t + beatDur * 1.5, C.pick * C.echo * 2.4)
  }
}

// Phase 16d: night, rain and snow thin and colour the travel layer (same tempo, key, progression): a low sustained note at night,
// light high drops in rain, a slow high chime in snow. The layer's own level stays the player's music volume.
let weatherNow = 0
let tunnelNow = false
export function setTunnel(on) {
  tunnelNow = !!on
}
export function setWeather(w) {
  weatherNow = w | 0
}
function weatherParts(bar, inBar, t, beatDur, layer, chord) {
  const tones = chord.tones
  if (tunnelNow && inBar === 0) note(notes.bass.get(chord.root), layer, t, 0.5) // Phase 17b: inside a tunnel a low pedal rings under the line
  if (weatherNow === 1) {
    if (inBar === 0 || inBar === 2) note(notes.pick.get(tones[(bar + inBar) % tones.length]), layer, t + beatDur * 0.5, 0.13)
  } else if (weatherNow === 2) {
    note(notes.pick.get(tones[(bar * 3 + inBar) % tones.length] + 24), layer, t + beatDur * 0.75, 0.09)
  } else if (weatherNow === 3) {
    if (inBar === 0) note(notes.pick.get(tones[bar % tones.length] + 24), layer, t + beatDur * 0.25, 0.13)
  }
}
function travelParts(bar, inBar, t, beatDur, layer) {
  const prog = MUSIC.progression
  const chord = prog[bar % prog.length]
  if (weatherNow || tunnelNow) weatherParts(bar, inBar, t, beatDur, layer, chord)
  if (variant !== 'desert') return canyonParts(bar, inBar, t, beatDur, layer, chord)
  const sh = notes.strum.get(chord.tones.join(','))
  // Boom-chick.
  if (inBar === 0) note(notes.bass.get(chord.root), layer, t, 0.9)
  if (inBar === 2) note(notes.bass.get(chord.root + 7), layer, t, 0.75)
  if (inBar === 1 || inBar === 3) note(sh.down, layer, t, 0.55)
  if (inBar === 3) note(sh.up, layer, t + beatDur / 2, 0.35)
  // Picked arpeggio on the second half of the progression.
  if ((bar % prog.length) >= 4) {
    const tones = chord.tones
    const a = tones[(inBar * 2) % tones.length] + 12
    const b = tones[(inBar * 2 + 2) % tones.length] + 12
    note(notes.pick.get(a), layer, t + beatDur / 2, 0.28)
    if (inBar === 1 || inBar === 3) note(notes.pick.get(b), layer, t + beatDur * 0.75, 0.2)
  }
}

// --- Station layer: a Travis-style fingerpicked guitar (alternating bass, chord
// tones on the off-beats) and a harmonica answering every other phrase. Same key,
// progression and beat clock as the rest. ---
// Harmonica melody per progression bar: [beat, midi, beats].
const MELODY = [
  [[0, 71, 1], [1, 74, 1], [2, 79, 2]],
  [[0, 76, 1.5], [1.5, 74, 0.5], [2, 72, 2]],
  [],
  [[2, 74, 0.5], [2.5, 71, 0.5], [3, 67, 1]],
  [[0, 71, 1], [1, 76, 1.5], [2.5, 74, 0.5], [3, 71, 1]],
  [[0, 72, 2], [2, 67, 2]],
  [[0, 69, 1], [1, 74, 1], [2, 78, 2]],
  [[0, 76, 1], [1, 72, 1], [2, 69, 2]],
]
let station = null
async function renderStation(ctx) {
  const sr = ctx.sampleRate
  const beat = 60 / MUSIC.bpm.min
  const harp = new Map()
  for (const bar of MELODY) {
    for (const [, m, b] of bar) {
      const key = `${m}:${b}`
      if (!harp.has(key)) {
        harp.set(key, audio.makeBuffer([harmonica(sr, m, b * beat * 0.92)]))
        await new Promise((r) => setTimeout(r, 0))
      }
    }
  }
  return { harp }
}

function stationParts(bar, inBar, t, beatDur, layer) {
  if (!station || !notes) return
  const prog = MUSIC.progression
  const k = bar % prog.length
  const chord = prog[k]
  const G = MUSIC.station.guitar
  // Alternating bass on every beat: root, fifth, root, fifth.
  note(notes.bass.get(inBar % 2 ? chord.root + 7 : chord.root), layer, t, (inBar === 0 ? 0.8 : 0.62) * G)
  // Pinch on beat 1, then chord tones on the off-beats.
  const tones = chord.tones
  if (inBar === 0) note(notes.pick.get(tones[tones.length - 1] + 12), layer, t + 0.004, 0.32 * G)
  const tone = tones[(inBar * 2 + (bar & 1)) % tones.length] + 12
  note(notes.pick.get(tone), layer, t + beatDur / 2, (inBar === 3 ? 0.22 : 0.28) * G)
  // Harmonica: phrases in bars 0-1 and 4-7 of every other pass round the progression.
  const pass = Math.floor(bar / prog.length)
  if (pass % 2 === 0 && (k === 2 || k === 3)) return
  for (const [b, m, len] of MELODY[k]) {
    if (b >= inBar && b < inBar + 1) note(station.harp.get(`${m}:${len}`), layer, t + (b - inBar) * beatDur, MUSIC.station.harmonica)
  }
}

// --- Bandit attack: drums and brass (Phase 7) ---
let fightKit = null
async function renderFight(ctx) {
  const sr = ctx.sampleRate
  const idle = () => new Promise((r) => setTimeout(r, 0))
  const kit = { kick: [], snare: [], tom: [], brass: new Map() }
  for (let v = 0; v < 3; v++) {
    kit.kick.push(audio.makeBuffer([kick(sr, v)]))
    kit.snare.push(audio.makeBuffer([snare(sr, v)]))
  }
  await idle()
  for (const m of [45, 50, 55]) kit.tom.push(audio.makeBuffer([tom(sr, m)]))
  await idle()
  const beat = 60 / MUSIC.fightBpm
  for (const chord of MUSIC.progression) {
    for (const m of [chord.tones[0], chord.tones[1], chord.tones[2], chord.root + 12]) {
      for (const len of [0.5, 1.5]) {
        const key = `${m}:${len}`
        if (!kit.brass.has(key)) {
          kit.brass.set(key, audio.makeBuffer([brass(sr, m, len * beat * 0.9, m)]))
          await idle()
        }
      }
    }
  }
  return kit
}
const pickOf = (list) => list[Math.floor(Math.random() * list.length)]

// Gallop rhythm: kick on 1 and the "and" of 2, snare on 2 and 4, a tom fill into every 4th bar.
function drumParts(bar, inBar, t, beatDur, layer) {
  if (!fightKit) return
  const K = fightKit
  if (inBar === 0 || inBar === 2) note(pickOf(K.kick), layer, t, inBar === 0 ? 0.95 : 0.75)
  if (inBar === 1) note(pickOf(K.kick), layer, t + beatDur * 0.5, 0.55)
  if (inBar === 1 || inBar === 3) note(pickOf(K.snare), layer, t, 0.7)
  // Galloping ghost notes on the snare (da-da-DUM).
  note(pickOf(K.snare), layer, t + beatDur * 0.75, 0.16)
  if (bar % 4 === 3 && inBar === 3) for (let k = 0; k < 3; k++) note(K.tom[2 - k], layer, t + (beatDur * k) / 3, 0.6)
}

// Brass: a long chord stab on the bar line, short pushes on the off-beat of 3 (two bars in four).
function brassParts(bar, inBar, t, beatDur, layer) {
  if (!fightKit) return
  const chord = MUSIC.progression[bar % MUSIC.progression.length]
  const B = fightKit.brass
  if (inBar === 0) {
    for (const m of [chord.tones[0], chord.tones[1], chord.tones[2]]) note(B.get(`${m}:1.5`), layer, t, 0.4)
  }
  if (inBar === 2 && bar % 2 === 1) {
    for (const m of [chord.tones[1], chord.root + 12]) note(B.get(`${m}:0.5`), layer, t + beatDur * 0.5, 0.35)
  }
}

function bossParts(bar, inBar, t, beatDur, layer) {
  if (!fightKit) return
  const chord = MUSIC.progression[bar % MUSIC.progression.length]
  const K = fightKit
  const B = K.brass
  const lowKey = `${chord.root + 12}:1.5`
  note(K.tom[inBar & 1], layer, t, inBar === 0 ? 0.85 : 0.5) // a tom on every beat
  if (inBar === 2) note(pickOf(K.kick), layer, t + beatDur * 0.5, 0.65)
  if (inBar === 0) {
    note(B.get(lowKey), layer, t, 0.55)
    note(B.get(`${chord.tones[0]}:1.5`), layer, t, 0.3)
  }
  if (inBar === 2) note(B.get(`${chord.tones[1]}:0.5`), layer, t, 0.4)
  if (bar % 4 === 3) {
    const m = [chord.tones[0], chord.tones[1], chord.tones[2], chord.root + 12][inBar]
    note(B.get(`${m}:0.5`), layer, t, 0.45) // the rising motif
  }
}

// --- Arrival fanfare (Phase 9): a short brass figure over two bars, in on a bar line ---
const fan = { start: -1, done: true }
function fanfareParts(bar, inBar, t, beatDur) {
  if (!fightKit || fan.done) return
  if (fan.start < 0) fan.start = bar
  const n = bar - fan.start
  if (n >= MUSIC.fanfare.bars) {
    fan.done = true
    setLayer('fanfare', false)
    return
  }
  const chord = MUSIC.progression[bar % MUSIC.progression.length]
  const B = fightKit.brass
  const layer = layers.get('fanfare')
  if (n === 0) {
    if (inBar === 0) for (const m of chord.tones.slice(0, 3)) note(B.get(`${m}:1.5`), layer, t, 0.42)
    if (inBar === 2) {
      note(B.get(`${chord.tones[1]}:0.5`), layer, t, 0.4)
      note(B.get(`${chord.tones[2]}:0.5`), layer, t + beatDur * 0.5, 0.4)
    }
    if (inBar === 3) note(B.get(`${chord.root + 12}:0.5`), layer, t, 0.45)
  } else {
    if (inBar === 0) {
      for (const m of chord.tones.slice(0, 3)) note(B.get(`${m}:1.5`), layer, t, 0.5)
      note(B.get(`${chord.root + 12}:1.5`), layer, t, 0.4)
    }
    if (inBar === 3) note(B.get(`${chord.tones[2]}:0.5`), layer, t + beatDur * 0.5, 0.35)
  }
}
// Play the arrival fanfare (on the next bar line, then it fades itself out after MUSIC.fanfare.bars).
export function fanfare() {
  fan.start = -1
  fan.done = false
  setLayer('fanfare', true)
}

function tick() {
  const ctx = audio.context()
  if (!ctx || ctx.state !== 'running') return
  const now = ctx.currentTime
  // Back from a suspended context (tab switch): carry on from now, no burst of old notes.
  if (nextTime < now - 0.05) nextTime = now + 0.05
  while (nextTime < now + MUSIC.lookahead) {
    scheduleBeat(nextTime)
    bpm += (targetBpm - bpm) * 0.25
    nextTime += 60 / bpm
    beat++
  }
}

// Starts once audio is unlocked and the notes are rendered.
export function start() {
  audio.onReady(async (ctx) => {
    notes = await renderNotes(ctx)
    addLayer('travel', MUSIC.travel.gain, travelParts)
    setLayer('travel', pending.get('travel') ?? true)
    nextTime = ctx.currentTime + 0.1
    timer = setInterval(tick, 25)
    strings = await renderStrings(ctx)
    addLayer('tension', MUSIC.tension.gain, tensionParts)
    if (pending.get('tension')) setLayer('tension', true)
    station = await renderStation(ctx)
    addLayer('station', MUSIC.station.gain, stationParts)
    if (pending.get('station')) setLayer('station', true)
    fightKit = await renderFight(ctx)
    addLayer('drums', MUSIC.drums.gain, drumParts)
    addLayer('brass', MUSIC.brass.gain, brassParts)
    addLayer('fanfare', MUSIC.fanfare.gain, fanfareParts)
    addLayer('boss', MUSIC.boss.gain, bossParts)
    if (pending.get('boss')) setLayer('boss', true)
    if (pending.get('fanfare') && !fan.done) setLayer('fanfare', true)
    if (pending.get('drums')) setLayer('drums', true)
    if (pending.get('brass') && !bossOn) setLayer('brass', true)
  })
}

export const isRunning = () => timer !== null

// Dev: which layers are on (or switching on at the next bar line).
export const layerStates = () => Object.fromEntries([...layers].map(([n, l]) => [n, { on: l.on, want: l.want, gain: +l.gain.gain.value.toFixed(3) }]))
