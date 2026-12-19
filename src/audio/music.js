import { MUSIC } from '../config.js'
import * as audio from './audio.js'
import { bowed, pluck, strum } from './synth.js'

// Layered music. One beat clock, one key, one tempo for every layer; a layer
// switched on or off only fades on the next bar line, so layers never drift out
// of sync and nothing restarts on events. Notes are scheduled a little ahead on
// the audio clock (MUSIC.lookahead) from a timer, independent of frame rate.
//
// Phase 2 adds the tension layer (low strings) while boiler pressure is in the red.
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

// Switch a layer; it takes effect on the next bar line.
export function setLayer(name, on) {
  const l = layers.get(name)
  if (l) l.want = on
  if (name === 'tension') pendingTension = on
}
let pendingTension = false

// Tempo follows the train: 0..speedForMax m/s -> bpm.min..max.
export function setSpeed(speed) {
  const t = Math.max(0, Math.min(1, speed / MUSIC.speedForMax))
  targetBpm = MUSIC.bpm.min + (MUSIC.bpm.max - MUSIC.bpm.min) * t
}

function scheduleBeat(t) {
  const bpb = MUSIC.beatsPerBar
  const inBar = beat % bpb
  const bar = Math.floor(beat / bpb)
  const beatDur = 60 / bpm
  if (inBar === 0) {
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

function travelParts(bar, inBar, t, beatDur, layer) {
  const prog = MUSIC.progression
  const chord = prog[bar % prog.length]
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
    setLayer('travel', true)
    nextTime = ctx.currentTime + 0.1
    timer = setInterval(tick, 25)
    strings = await renderStrings(ctx)
    addLayer('tension', MUSIC.tension.gain, tensionParts)
    if (pendingTension) setLayer('tension', true)
  })
}

export const isRunning = () => timer !== null
