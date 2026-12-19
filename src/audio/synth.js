// Procedural sound: every effect and instrument note is rendered once into an
// AudioBuffer from code (noise, filters, Karplus-Strong plucked strings), so the
// game ships no audio files. Each function returns Float32Array channel data;
// audio.js wraps it into buffers.
import { mulberry32 } from '../textures.js'

// RBJ biquad, run in place over a Float32Array.
function biquad(data, sr, type, freq, q = 0.707, gainDb = 0) {
  const w = (2 * Math.PI * freq) / sr
  const cos = Math.cos(w)
  const alpha = Math.sin(w) / (2 * q)
  const A = Math.pow(10, gainDb / 40)
  let b0, b1, b2, a0, a1, a2
  if (type === 'lowpass') {
    b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha
  } else if (type === 'highpass') {
    b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha
  } else if (type === 'bandpass') {
    b0 = alpha; b1 = 0; b2 = -alpha
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha
  } else {
    // peaking
    b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A
    a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < data.length; i++) {
    const x = data[i]
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x; y2 = y1; y1 = y
    data[i] = y
  }
  return data
}

function normalize(data, peak = 0.9) {
  let m = 0
  for (let i = 0; i < data.length; i++) m = Math.max(m, Math.abs(data[i]))
  if (m > 0) for (let i = 0; i < data.length; i++) data[i] *= peak / m
  return data
}

// Makes a loop seamless: crossfades the last `fade` seconds into the start.
function seamless(data, sr, fade = 0.25) {
  const n = Math.floor(sr * fade)
  const out = new Float32Array(data.length - n)
  out.set(data.subarray(0, out.length))
  for (let i = 0; i < n; i++) {
    const t = i / n
    out[i] = data[out.length + i] * (1 - t) + data[i] * t
  }
  return out
}

// --- Train effects ---------------------------------------------------------------------

// Exhaust chuff: a band-limited noise blast with a low thump. Variant = seed.
export function chuff(sr, variant) {
  const rand = mulberry32(100 + variant)
  const len = Math.floor(sr * 0.34)
  const d = new Float32Array(len)
  for (let i = 0; i < len; i++) d[i] = rand() * 2 - 1
  biquad(d, sr, 'bandpass', 520 + variant * 70, 0.7)
  biquad(d, sr, 'lowpass', 2400, 0.7)
  const thumpF = 62 + variant * 6
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const env = Math.min(1, t / 0.006) * Math.exp(-t / (0.085 + variant * 0.01))
    const tail = Math.exp(-t / 0.2) * 0.25
    d[i] = d[i] * (env + tail) + Math.sin(2 * Math.PI * thumpF * t) * Math.exp(-t / 0.05) * 0.5
  }
  return normalize(d, 0.85)
}

// Wheel over a rail joint: a sharp click plus ringing steel and a wooden thunk.
export function clack(sr, variant) {
  const rand = mulberry32(200 + variant)
  const len = Math.floor(sr * 0.14)
  const d = new Float32Array(len)
  for (let i = 0; i < len; i++) d[i] = rand() * 2 - 1
  biquad(d, sr, 'highpass', 1800, 0.7)
  const partials = [
    [880 + variant * 40, 0.035, 0.35],
    [1930 + variant * 60, 0.025, 0.25],
    [3150 + variant * 90, 0.015, 0.15],
  ]
  for (let i = 0; i < len; i++) {
    const t = i / sr
    let v = d[i] * Math.exp(-t / 0.004) * 0.9
    for (const [f, decay, amp] of partials) v += Math.sin(2 * Math.PI * f * t) * Math.exp(-t / decay) * amp
    v += Math.sin(2 * Math.PI * (150 + variant * 10) * t) * Math.exp(-t / 0.02) * 0.6
    d[i] = v
  }
  return normalize(d, 0.8)
}

// Rolling rumble loop: brown noise, low-passed, with a slow wheel-flutter.
export function rollLoop(sr) {
  const rand = mulberry32(300)
  const len = Math.floor(sr * 2.25)
  const d = new Float32Array(len)
  let b = 0
  for (let i = 0; i < len; i++) {
    b = (b + (rand() * 2 - 1) * 0.02) * 0.998
    d[i] = b
  }
  biquad(d, sr, 'lowpass', 260, 0.8)
  biquad(d, sr, 'peaking', 90, 1.2, 6)
  for (let i = 0; i < len; i++) d[i] *= 0.8 + 0.2 * Math.sin((2 * Math.PI * 8 * i) / sr)
  return normalize(seamless(d, sr), 0.8)
}

// Desert wind loop (one channel; call twice with different variants for stereo).
export function windLoop(sr, variant) {
  const rand = mulberry32(400 + variant)
  const len = Math.floor(sr * 6.25)
  const d = new Float32Array(len)
  for (let i = 0; i < len; i++) d[i] = rand() * 2 - 1
  biquad(d, sr, 'bandpass', 420 + variant * 90, 0.5)
  biquad(d, sr, 'lowpass', 1400, 0.7)
  // Gusts: a few slow swells.
  for (let i = 0; i < len; i++) {
    const t = i / len
    d[i] *= 0.45 + 0.3 * Math.sin(2 * Math.PI * (2 * t + variant * 0.3)) + 0.25 * Math.sin(2 * Math.PI * (3 * t + 0.7))
  }
  return normalize(seamless(d, sr, 0.25), 0.7)
}

// --- Instruments -------------------------------------------------------------------------

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12)

// Karplus-Strong plucked string with an allpass for exact tuning.
// brightness 0..1 shapes the pick noise; decay is the loop gain per period.
function pluckInto(out, sr, offset, midi, { brightness = 0.6, decay = 0.996, gain = 1, rand }) {
  const f = midiHz(midi)
  const period = sr / f - 0.5 // the averaging filter adds half a sample
  const N = Math.floor(period)
  const frac = period - N
  const C = (1 - frac) / (1 + frac)
  const line = new Float32Array(N + 1)
  // Pick noise, softened for darker tones.
  let lp = 0
  for (let i = 0; i <= N; i++) {
    const n = rand() * 2 - 1
    lp += (n - lp) * (0.15 + brightness * 0.85)
    line[i] = lp
  }
  let idx = 0
  let prev = 0
  let apX = 0
  let apY = 0
  const L = out.length
  for (let i = offset; i < L; i++) {
    const a = line[idx]
    const nextIdx = idx === N ? 0 : idx + 1
    const avg = (a + line[nextIdx]) * 0.5 * decay
    // Allpass fractional delay.
    const y = C * avg + apX - C * apY
    apX = avg
    apY = y
    line[idx] = y
    idx = nextIdx
    out[i] += a * gain
    prev = a
  }
  return prev
}

function guitarBody(d, sr) {
  biquad(d, sr, 'peaking', 110, 1.0, 4)
  biquad(d, sr, 'peaking', 230, 1.4, 3)
  biquad(d, sr, 'lowpass', 4200, 0.7)
  // Gentle release so buffers end in silence.
  const fade = Math.floor(sr * 0.3)
  for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= i / fade
  return d
}

// A strummed chord: strings struck 14 ms apart, low to high (down) or high to low (up).
export function strum(sr, tones, up, seed) {
  const rand = mulberry32(500 + seed)
  const d = new Float32Array(Math.floor(sr * 1.4))
  const order = up ? [...tones].reverse().slice(0, 4) : tones
  order.forEach((m, k) => {
    pluckInto(d, sr, Math.floor(sr * (0.014 * k + rand() * 0.003)), m, { brightness: up ? 0.75 : 0.6, decay: 0.993, gain: up ? 0.6 : 1 - k * 0.06, rand })
  })
  return normalize(guitarBody(d, sr), up ? 0.55 : 0.75)
}

// A single picked note (melody / bass).
export function pluck(sr, midi, { bass = false, seed = 0 } = {}) {
  const rand = mulberry32(600 + midi + seed)
  const d = new Float32Array(Math.floor(sr * (bass ? 1.1 : 1.3)))
  pluckInto(d, sr, 0, midi, { brightness: bass ? 0.3 : 0.7, decay: bass ? 0.994 : 0.995, rand })
  if (bass) biquad(d, sr, 'lowpass', 900, 0.7)
  return normalize(guitarBody(d, sr), bass ? 0.9 : 0.6)
}
