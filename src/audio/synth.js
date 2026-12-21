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

// --- Cab effects (Phase 2) -------------------------------------------------------------------

function noise(len, rand) {
  const d = new Float32Array(len)
  for (let i = 0; i < len; i++) d[i] = rand() * 2 - 1
  return d
}
// Adds a decaying sine partial into d.
function partial(d, sr, start, f, decay, amp, attack = 0.001) {
  const s0 = Math.floor(start * sr)
  const end = Math.min(d.length, s0 + Math.ceil(decay * 9.5 * sr)) // e^-9.5: silent from here
  // A decaying phasor by recurrence (same result as sin * exp per sample, far cheaper).
  const w = (2 * Math.PI * f) / sr
  const k = Math.exp(-1 / (decay * sr))
  const c = Math.cos(w) * k
  const sn = Math.sin(w) * k
  let re = amp
  let im = 0
  const aN = attack * sr
  for (let i = s0; i < end; i++) {
    const n = i - s0
    d[i] += im * (n < aN ? n / aN : 1)
    const r2 = re * c - im * sn
    im = re * sn + im * c
    re = r2
  }
}

// Shovel: a scrape into the coal, then lumps rattling off the blade. Variant = seed.
export function shovel(sr, variant) {
  const rand = mulberry32(700 + variant)
  const len = Math.floor(sr * 0.55)
  const scrape = noise(len, rand)
  biquad(scrape, sr, 'bandpass', 2600 + variant * 300, 0.9)
  const d = new Float32Array(len)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] = scrape[i] * (t < 0.22 ? Math.sin((Math.PI * t) / 0.22) * 0.55 : 0)
  }
  // Coal lumps: short knocks at random times.
  for (let k = 0; k < 7 + variant; k++) {
    const at = 0.2 + rand() * 0.3
    partial(d, sr, at, 700 + rand() * 1600, 0.012, 0.25 + rand() * 0.2)
  }
  return normalize(d, 0.8)
}

// Coal hitting the fire bed: a soft whump with crackle.
export function coalHit(sr, variant) {
  const rand = mulberry32(760 + variant)
  const len = Math.floor(sr * 0.5)
  const d = noise(len, rand)
  biquad(d, sr, 'lowpass', 900, 0.7)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] *= Math.exp(-t / 0.12) * 0.8
    if (rand() < 0.002) d[i] += (rand() * 2 - 1) * 0.9 // crackle
  }
  partial(d, sr, 0, 70 + variant * 8, 0.06, 0.5)
  return normalize(d, 0.75)
}

// Heavy iron door or coal clanging off it: inharmonic partials with a thud.
export function clank(sr, variant) {
  const rand = mulberry32(800 + variant)
  const len = Math.floor(sr * 0.7)
  const d = noise(len, rand)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.006) * 0.6
  const base = 210 + variant * 25
  for (const [m, decay, amp] of [[1, 0.25, 0.5], [2.37, 0.16, 0.35], [3.9, 0.09, 0.25], [5.6, 0.05, 0.18]]) partial(d, sr, 0, base * m * (0.98 + rand() * 0.04), decay, amp)
  partial(d, sr, 0, 85, 0.05, 0.5)
  return normalize(d, 0.8)
}

// Lever ratchet: two or three quick pawl clicks.
export function ratchet(sr, variant) {
  const rand = mulberry32(850 + variant)
  const len = Math.floor(sr * 0.16)
  const d = new Float32Array(len)
  const clicks = 2 + (variant % 2)
  for (let k = 0; k < clicks; k++) {
    const at = k * 0.045 + rand() * 0.006
    const s0 = Math.floor(at * sr)
    for (let i = s0; i < Math.min(len, s0 + sr * 0.01); i++) d[i] += (rand() * 2 - 1) * Math.exp(-(i - s0) / sr / 0.0015)
    partial(d, sr, at, 2900 + rand() * 600, 0.008, 0.4)
  }
  biquad(d, sr, 'highpass', 900, 0.7)
  return normalize(d, 0.7)
}

// Valve wheel: a squeak (rising sine) and the hiss of water in the pipe.
export function valve(sr, variant) {
  const rand = mulberry32(900 + variant)
  const len = Math.floor(sr * 0.75)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 3600, 0.8)
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const hissEnv = Math.min(1, t / 0.2) * Math.exp(-Math.max(0, t - 0.4) / 0.15) * 0.35
    const f = 900 + 500 * (t / 0.3) + 40 * Math.sin(2 * Math.PI * 23 * t)
    ph += (2 * Math.PI * f) / sr
    const squeak = t < 0.3 ? Math.sin(ph) * Math.sin((Math.PI * t) / 0.3) * 0.45 : 0
    d[i] = d[i] * hissEnv + squeak
  }
  return normalize(d, 0.7)
}

// Hammer on boiler plate: bright ring plus a hard click.
export function hammer(sr, variant) {
  const rand = mulberry32(950 + variant)
  const len = Math.floor(sr * 0.6)
  const d = noise(len, rand)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.003)
  const base = 620 + variant * 45
  for (const [m, decay, amp] of [[1, 0.18, 0.5], [2.7, 0.1, 0.35], [5.2, 0.05, 0.25], [8.9, 0.03, 0.15]]) partial(d, sr, 0, base * m, decay, amp)
  return normalize(d, 0.85)
}

// Boiler burst: a deep boom, then a roar of escaping steam.
export function burst(sr) {
  const rand = mulberry32(990)
  const len = Math.floor(sr * 2.6)
  const hiss = noise(len, rand)
  biquad(hiss, sr, 'highpass', 1200, 0.7)
  const rumble = noise(len, rand)
  biquad(rumble, sr, 'lowpass', 160, 0.9)
  const d = new Float32Array(len)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] = rumble[i] * Math.exp(-t / 0.35) * 3 + hiss[i] * Math.min(1, t / 0.05) * Math.exp(-t / 1.4) * 0.5
  }
  partial(d, sr, 0, 48, 0.4, 0.9)
  return normalize(d, 0.95)
}

// Boiler warning bell: two strikes of a small brass bell.
export function alarm(sr) {
  const len = Math.floor(sr * 0.9)
  const d = new Float32Array(len)
  for (const at of [0, 0.22]) for (const [f, decay, amp] of [[1480, 0.35, 0.5], [2960 * 1.01, 0.18, 0.25], [4180, 0.1, 0.15]]) partial(d, sr, at, f, decay, amp)
  return normalize(d, 0.8)
}

// Smooth Stop chime: three rising bell notes.
export function chime(sr) {
  const len = Math.floor(sr * 1.4)
  const d = new Float32Array(len)
  ;[[0, 1046.5], [0.12, 1318.5], [0.24, 1568]].forEach(([at, f]) => {
    partial(d, sr, at, f, 0.5, 0.45)
    partial(d, sr, at, f * 2.01, 0.2, 0.15)
  })
  return normalize(d, 0.7)
}

// --- Money (Phase 9, interface bus) --------------------------------------------------------
// One coin tick: a bright two-partial ping with a tiny click; the variant nudges the pitch.
export function coin(sr, v) {
  const len = Math.floor(sr * 0.32)
  const d = new Float32Array(len)
  const f = 1760 * (1 + v * 0.045)
  partial(d, sr, 0, f, 0.05, 0.5)
  partial(d, sr, 0, f * 1.505, 0.035, 0.28)
  partial(d, sr, 0, f * 2.76, 0.02, 0.12)
  partial(d, sr, 0, 5200, 0.004, 0.25)
  return normalize(d, 0.6)
}
// A bounty jingle: a handful of coins tumbling, rising.
export function coins(sr) {
  const len = Math.floor(sr * 0.9)
  const d = new Float32Array(len)
  const at = [0, 0.07, 0.13, 0.2, 0.26, 0.34]
  at.forEach((t, i) => {
    const f = 1568 * (1 + i * 0.09)
    partial(d, sr, t, f, 0.07, 0.4)
    partial(d, sr, t, f * 1.5, 0.05, 0.2)
  })
  return normalize(d, 0.65)
}
// Money out: a dull two-note drop (a thud and a low bell) so a loss never sounds like a gain.
export function cashLoss(sr) {
  const len = Math.floor(sr * 0.55)
  const d = new Float32Array(len)
  partial(d, sr, 0, 196, 0.1, 0.6)
  partial(d, sr, 0.09, 147, 0.14, 0.55)
  partial(d, sr, 0, 392, 0.04, 0.2)
  return normalize(d, 0.6)
}
// The payout bell: the till rings, then a long shimmer.
export function kaching(sr) {
  const len = Math.floor(sr * 1.6)
  const d = new Float32Array(len)
  for (const [at, f] of [[0, 2093], [0.09, 2637]]) {
    partial(d, sr, at, f, 0.25, 0.45)
    partial(d, sr, at, f * 2.4, 0.12, 0.18)
  }
  partial(d, sr, 0.1, 1046.5, 0.5, 0.3)
  partial(d, sr, 0.1, 3136, 0.45, 0.16)
  return normalize(d, 0.7)
}

// Soft UI click.
export function click(sr) {
  const len = Math.floor(sr * 0.05)
  const d = new Float32Array(len)
  partial(d, sr, 0, 1800, 0.008, 0.6)
  return normalize(d, 0.5)
}

// --- Cab loops (seamless) ----------------------------------------------------------------

// Steam whistle: three detuned pipes (a minor-ish chord) over breathy noise.
// Phase 10 cosmetics: 'whistle-chime' (five low pipes, mellow) and 'whistle-shriek' (a sharp
// high two-note scream with more steam); anything else is the standard three-pipe chord.
const WHISTLES = {
  'whistle-chime': { band: 900, q: 0.5, breath: 0.14, pipes: [[261.6, 0.26], [329.6, 0.22], [392, 0.2], [466.2, 0.15], [523.3, 0.12]] },
  'whistle-shriek': { band: 2700, q: 0.9, breath: 0.26, pipes: [[1046.5, 0.34], [1174.7, 0.3], [2093, 0.06]] },
  // Part D: one per route set (SHOP.items `finish`).
  'whistle-dust': { band: 1800, q: 0.8, breath: 0.22, pipes: [[587.3, 0.34], [622.3, 0.3]] }, // a two-pipe wail that beats like a howl
  'whistle-canyon': { band: 700, q: 0.5, breath: 0.15, pipes: [[196, 0.32], [246.9, 0.26], [293.7, 0.2]] }, // three deep pipes
  'whistle-silver': { band: 2200, q: 0.7, breath: 0.12, pipes: [[659.3, 0.28], [830.6, 0.24], [987.8, 0.2], [1318.5, 0.1]] }, // a bright major chord
  'whistle-trestle': { band: 500, q: 0.45, breath: 0.2, pipes: [[146.8, 0.38], [174.6, 0.2], [220, 0.12]] }, // a long low moan
  'whistle-thunder': { band: 1200, q: 0.4, breath: 0.32, pipes: [[311.1, 0.3], [370, 0.28], [466.2, 0.24], [554.4, 0.16]] }, // hard and wide, lots of steam
  'whistle-gold': { band: 1300, q: 0.55, breath: 0.1, pipes: [[392, 0.22], [493.9, 0.2], [587.3, 0.18], [740, 0.14], [880, 0.1], [987.8, 0.06]] }, // six soft pipes
}
export function whistleLoop(sr, kind = '') {
  const W = WHISTLES[kind] ?? { band: 1500, q: 0.6, breath: 0.18, pipes: [[440, 0.32], [523.3, 0.26], [659.3, 0.22], [880, 0.08]] }
  const rand = mulberry32(1100)
  const len = Math.floor(sr * 1.25)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', W.band, W.q)
  for (let i = 0; i < len; i++) d[i] *= W.breath
  for (const [f, amp] of W.pipes) {
    const ff = Math.round(f * 1.25) / 1.25 // whole cycles in the loop
    for (let i = 0; i < len; i++) d[i] += Math.sin((2 * Math.PI * ff * i) / sr) * amp
  }
  return normalize(seamless(d, sr, 0.2), 0.8)
}

// Safety valve: a shrill, unsteady scream of steam.
export function safetyLoop(sr) {
  const rand = mulberry32(1200)
  const len = Math.floor(sr * 2.25)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 3800, 1.4)
  const e = noise(len, rand)
  biquad(e, sr, 'highpass', 2000, 0.7)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] = d[i] * 1.2 + e[i] * 0.3 + Math.sin(2 * Math.PI * 2840 * t + 0.6 * Math.sin(2 * Math.PI * 4 * t)) * 0.25
  }
  return normalize(seamless(d, sr, 0.25), 0.75)
}

// Brake squeal: wavering steel-on-steel tone with grit.
export function squealLoop(sr) {
  const rand = mulberry32(1300)
  const len = Math.floor(sr * 2.25)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 2400, 2)
  let ph = 0
  let ph2 = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const f = 2350 + 120 * Math.sin(2 * Math.PI * 3 * t) + 60 * Math.sin(2 * Math.PI * 7.3 * t)
    ph += (2 * Math.PI * f) / sr
    ph2 += (2 * Math.PI * f * 1.51) / sr
    const wob = 0.6 + 0.4 * Math.sin(2 * Math.PI * 1.7 * t)
    d[i] = d[i] * 0.5 + (Math.sin(ph) * 0.4 + Math.sin(ph2) * 0.15) * wob
  }
  return normalize(seamless(d, sr, 0.25), 0.7)
}

// Steam hiss (injector, leaks, scalding cab).
export function hissLoop(sr) {
  const rand = mulberry32(1400)
  const len = Math.floor(sr * 2.25)
  const d = noise(len, rand)
  biquad(d, sr, 'highpass', 1500, 0.7)
  biquad(d, sr, 'peaking', 5000, 1, 4)
  return normalize(seamless(d, sr, 0.25), 0.6)
}

// Fire roar from the open firebox: low rumble with flicker.
export function roarLoop(sr) {
  const rand = mulberry32(1500)
  const len = Math.floor(sr * 2.25)
  const d = noise(len, rand)
  biquad(d, sr, 'lowpass', 380, 0.8)
  biquad(d, sr, 'peaking', 120, 1, 5)
  for (let i = 0; i < len; i++) d[i] *= 0.75 + 0.25 * Math.sin((2 * Math.PI * 5.3 * i) / sr) * Math.sin((2 * Math.PI * 1.3 * i) / sr)
  return normalize(seamless(d, sr, 0.25), 0.75)
}

// --- Tension strings (music) ------------------------------------------------------------

// A bowed low string: band-limited saw with vibrato and a slow swell. dur in s.
export function bowed(sr, midi, dur) {
  const f = 440 * Math.pow(2, (midi - 69) / 12)
  const len = Math.floor(sr * (dur + 0.6))
  const d = new Float32Array(len)
  const harmonics = Math.min(14, Math.floor(6000 / f))
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    ph += (2 * Math.PI * f * (1 + 0.004 * Math.sin(2 * Math.PI * 5.2 * t) * Math.min(1, t / 0.6))) / sr
    let v = 0
    for (let h = 1; h <= harmonics; h++) v += Math.sin(ph * h) / h
    const env = Math.min(1, t / 0.45) * (t > dur ? Math.exp(-(t - dur) / 0.18) : 1)
    d[i] = v * env
  }
  biquad(d, sr, 'lowpass', 1400, 0.7)
  biquad(d, sr, 'peaking', 220, 1, 3)
  return normalize(d, 0.7)
}

// --- Moving about (riderAudio.js) ----------------------------------------------------------

// Footstep on a surface: 'wood' (planks: knock and hollow body), 'metal' (tin roof or
// iron plate: click and ringing), 'coal' (a crunch of lumps), 'sand' (soft scuff).
// heavy = a landing: longer, lower, louder. Variant = seed.
export function footstep(sr, mat, variant, heavy = false) {
  const rand = mulberry32(1500 + variant * 7 + (heavy ? 300 : 0) + mat.length * 31)
  const len = Math.floor(sr * (heavy ? 0.4 : 0.2))
  const d = noise(len, rand)
  const H = heavy ? 1.8 : 1
  if (mat === 'wood') {
    biquad(d, sr, 'lowpass', 1300 - variant * 90, 0.7)
    for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / (0.01 * H)) * 0.7
    partial(d, sr, 0, (heavy ? 82 : 118) + variant * 9, 0.04 * H, 0.9)
    partial(d, sr, 0, 390 + variant * 35, 0.018 * H, 0.35)
    partial(d, sr, 0.004, 760 + variant * 50, 0.01, 0.12)
  } else if (mat === 'metal') {
    biquad(d, sr, 'highpass', 1800, 0.7)
    for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.005) * 0.6
    const base = 480 + variant * 43
    for (const [m, decay, amp] of [[1, 0.08, 0.32], [2.31, 0.055, 0.24], [4.07, 0.035, 0.16], [6.2, 0.02, 0.1]]) partial(d, sr, 0, base * m * (0.98 + rand() * 0.04), decay * H, amp)
    partial(d, sr, 0, heavy ? 95 : 140, 0.025 * H, 0.55)
  } else if (mat === 'coal') {
    // Grains: a cluster of tiny clicks spread over the step.
    d.fill(0)
    const grains = heavy ? 30 : 14
    for (let g = 0; g < grains; g++) {
      const at = Math.pow(rand(), 1.6) * (heavy ? 0.18 : 0.09)
      const s0 = Math.floor(at * sr)
      const amp = (0.4 + rand() * 0.6) * (1 - at * 4)
      for (let i = 0; i < Math.floor(sr * 0.006) && s0 + i < len; i++) d[s0 + i] += (rand() * 2 - 1) * amp * Math.exp(-i / (sr * 0.0015))
    }
    biquad(d, sr, 'bandpass', 1900 + variant * 150, 0.6)
    partial(d, sr, 0, 90, 0.03 * H, 0.35)
  } else {
    biquad(d, sr, 'bandpass', 650 + variant * 60, 0.6)
    for (let i = 0; i < len; i++) {
      const t = i / sr
      d[i] *= Math.min(1, t / 0.008) * Math.exp(-t / (0.045 * H))
    }
    if (heavy) partial(d, sr, 0, 70, 0.05, 0.6)
  }
  return normalize(d, heavy ? 0.9 : 0.75)
}

// Ladder rung: a glove slapping iron, with a short ring.
export function rung(sr, variant) {
  const rand = mulberry32(1700 + variant)
  const len = Math.floor(sr * 0.25)
  const d = noise(len, rand)
  biquad(d, sr, 'lowpass', 1600, 0.7)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.008) * 0.8
  const base = 1250 + variant * 110
  for (const [m, decay, amp] of [[1, 0.06, 0.3], [2.7, 0.035, 0.18], [4.3, 0.02, 0.1]]) partial(d, sr, 0.002, base * m, decay, amp)
  partial(d, sr, 0, 160, 0.015, 0.4)
  return normalize(d, 0.75)
}

// Door hinge creak: stick-slip pulses whose rate rises as the door swings.
export function creak(sr, variant) {
  const rand = mulberry32(1800 + variant)
  const dur = 0.5 + variant * 0.12
  const len = Math.floor(sr * dur)
  const d = new Float32Array(len)
  let phase = 0
  for (let i = 0; i < len; i++) {
    const t = i / len
    const rate = 55 + 70 * t + 15 * Math.sin(t * 9 + variant)
    phase += rate / sr
    if (phase >= 1) {
      phase -= 1
      d[i] = 0.6 + rand() * 0.4
    }
  }
  const body = new Float32Array(d)
  biquad(d, sr, 'bandpass', 950 + variant * 120, 6)
  biquad(body, sr, 'bandpass', 2100 + variant * 200, 8)
  for (let i = 0; i < len; i++) {
    const t = i / len
    d[i] = (d[i] + body[i] * 0.5) * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.6
  }
  return normalize(d, 0.6)
}

// Clothes rustle (ducking): a short band of noise swept up.
export function rustle(sr, variant) {
  const rand = mulberry32(1900 + variant)
  const len = Math.floor(sr * 0.22)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 2200 + variant * 400, 0.5)
  biquad(d, sr, 'highpass', 900, 0.7)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] *= Math.min(1, t / 0.035) * Math.exp(-t / 0.06)
  }
  return normalize(d, 0.6)
}

// Paper (Wanted posters): a dry rustle with a few crisp crackles. Variant 0 = lift
// (open), 1 = set down (close), 2+ = a page turn.
export function paper(sr, variant) {
  const rand = mulberry32(2400 + variant)
  const dur = variant === 0 ? 0.34 : variant === 1 ? 0.26 : 0.2
  const len = Math.floor(sr * dur)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 3200 + variant * 500, 0.7)
  biquad(d, sr, 'highpass', 1200, 0.7)
  // Envelope: a swell (open) or a quick slap (close), with grainy amplitude.
  let grain = 1
  for (let i = 0; i < len; i++) {
    const t = i / sr
    if (i % 64 === 0) grain = 0.45 + rand() * 0.55
    const env = variant === 1 ? Math.min(1, t / 0.008) * Math.exp(-t / 0.07) : Math.sin(Math.PI * Math.min(1, t / dur)) ** 1.5
    d[i] *= env * grain
  }
  // Crackles: short bright clicks.
  for (let k = 0; k < 7; k++) {
    const at = Math.floor(rand() * (len - 400))
    const amp = 0.6 + rand() * 0.8
    for (let i = 0; i < 300; i++) d[at + i] += (rand() * 2 - 1) * amp * Math.exp(-i / 50)
  }
  biquad(d, sr, 'highpass', 900, 0.7)
  return normalize(d, 0.55)
}

// Roof wind loop: rushing air with flutter and gusts (one channel; call twice for stereo).
export function roofWindLoop(sr, variant) {
  const rand = mulberry32(2000 + variant)
  const len = Math.floor(sr * 4.5)
  const d = noise(len, rand)
  biquad(d, sr, 'highpass', 500, 0.6)
  biquad(d, sr, 'bandpass', 1050 + variant * 160, 0.35)
  for (let i = 0; i < len; i++) {
    const t = i / len
    const flutter = 0.82 + 0.18 * Math.sin((2 * Math.PI * 9.5 * i) / sr + variant)
    const gust = 0.55 + 0.25 * Math.sin(2 * Math.PI * (2 * t + variant * 0.4)) + 0.2 * Math.sin(2 * Math.PI * (5 * t + 0.3))
    d[i] *= flutter * gust
  }
  return normalize(seamless(d, sr, 0.3), 0.75)
}

// --- Stations (Phase 4) ----------------------------------------------------------------------

// Station bell: a hand bell rung three times (inharmonic partials, long ring).
export function bell(sr) {
  const rand = mulberry32(2100)
  const len = Math.floor(sr * 3.2)
  const d = new Float32Array(len)
  const base = 820
  for (let k = 0; k < 3; k++) {
    const at = k * 0.42 + rand() * 0.02
    const amp = 1 - k * 0.12
    for (const [m, decay, a] of [[1, 1.4, 0.5], [2.0, 0.9, 0.3], [2.76, 0.6, 0.22], [5.4, 0.25, 0.12], [8.9, 0.1, 0.06]]) partial(d, sr, at, base * m * (1 + (rand() - 0.5) * 0.003), decay, a * amp, 0.002)
    // Clapper tick.
    const s0 = Math.floor(at * sr)
    for (let i = 0; i < sr * 0.004 && s0 + i < len; i++) d[s0 + i] += (rand() * 2 - 1) * 0.3 * (1 - i / (sr * 0.004))
  }
  return normalize(d, 0.8)
}

// Chain rattle: a run of small iron links knocking together.
export function chainRattle(sr, variant) {
  const rand = mulberry32(2200 + variant)
  const len = Math.floor(sr * 0.5)
  const d = new Float32Array(len)
  const links = 9 + variant * 2
  for (let k = 0; k < links; k++) {
    const at = Math.pow(rand(), 1.3) * 0.38
    const f = 1900 + rand() * 1600
    partial(d, sr, at, f, 0.012 + rand() * 0.01, 0.25 + rand() * 0.25)
    partial(d, sr, at, f * 2.3, 0.006, 0.12)
  }
  biquad(d, sr, 'highpass', 900, 0.7)
  return normalize(d, 0.7)
}

// Splash: a slap of water and falling drops.
export function splash(sr, variant) {
  const rand = mulberry32(2300 + variant)
  const len = Math.floor(sr * 0.6)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 1200 + variant * 250, 0.5)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] *= Math.min(1, t / 0.006) * Math.exp(-t / 0.09) * 0.8
  }
  for (let k = 0; k < 7; k++) {
    const at = 0.05 + rand() * 0.45
    const f = 900 + rand() * 1400
    // A drop: a short upward chirp.
    const s0 = Math.floor(at * sr)
    let ph = 0
    for (let i = 0; i < sr * 0.03 && s0 + i < len; i++) {
      const t = i / sr
      ph += (2 * Math.PI * f * (1 + t * 25)) / sr
      d[s0 + i] += Math.sin(ph) * Math.exp(-t / 0.008) * 0.25
    }
  }
  return normalize(d, 0.75)
}

// Water gush loop: a heavy stream hitting water (low roar plus bubbling).
export function gushLoop(sr, variant) {
  const rand = mulberry32(2400 + variant)
  const len = Math.floor(sr * 3.5)
  const d = noise(len, rand)
  const low = new Float32Array(d)
  biquad(d, sr, 'bandpass', 1500 + variant * 200, 0.6)
  biquad(low, sr, 'lowpass', 380, 0.7)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const wob = 0.75 + 0.25 * Math.sin(2 * Math.PI * 3.1 * t + variant) * Math.sin(2 * Math.PI * 0.7 * t)
    d[i] = d[i] * 0.6 * wob + low[i] * 1.4
  }
  // Bubbles.
  for (let k = 0; k < 60; k++) {
    const at = rand() * 3.4
    const f = 500 + rand() * 900
    const s0 = Math.floor(at * sr)
    let ph = 0
    for (let i = 0; i < sr * 0.04 && s0 + i < len; i++) {
      const t = i / sr
      ph += (2 * Math.PI * f * (1 + t * 12)) / sr
      d[s0 + i] += Math.sin(ph) * Math.exp(-t / 0.012) * 0.12
    }
  }
  return normalize(seamless(d, sr, 0.3), 0.7)
}

// Crowd murmur loop: several voices of formant-filtered babble, no words. Rendered
// one voice at a time (murmurVoice, summed into one buffer) so the work can be
// spread over frames, then murmurFinish filters it and makes it loop.
export const MURMUR_SECONDS = 5
export function murmurVoice(sr, seed, out) {
  const rand = mulberry32(2500 + seed * 13)
  const len = out.length
  const f0 = 95 + rand() * 120 // speaking pitch
  let ph = 0
  let syl = 0
  let sylN = 1
  let env = 0
  let start = 0
  const buf = new Float32Array(len)
  // Formant changes per syllable: filter each syllable's span on its own.
  for (let i = 0; i < len; i++) {
    if (syl <= 0) {
      if (i > start) biquad(buf.subarray(start, i), sr, 'bandpass', 350 + rand() * 1100, 1.2)
      start = i
      sylN = Math.floor((0.09 + rand() * 0.18) * sr)
      syl = sylN
      env = rand() < 0.22 ? 0 : 0.4 + rand() * 0.6
    }
    syl--
    const t = 1 - syl / sylN
    ph += (2 * Math.PI * f0 * (1 + 0.06 * Math.sin(t * 3))) / sr
    buf[i] = (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + (rand() - 0.5) * 0.4) * env * Math.sin(Math.PI * t)
  }
  biquad(buf.subarray(start), sr, 'bandpass', 700, 1.2)
  for (let i = 0; i < len; i++) out[i] += buf[i]
  return out
}
export function murmurFinish(sr, d) {
  biquad(d, sr, 'lowpass', 2200, 0.7)
  biquad(d, sr, 'highpass', 140, 0.7)
  return normalize(seamless(d, sr, 0.5), 0.6)
}

// Harmonica note: a reed (rich odd and even harmonics) with a breathy attack,
// a little scoop up into the pitch and vibrato as it holds.
export function harmonica(sr, midi, dur) {
  const rand = mulberry32(2600 + midi)
  const f = 440 * Math.pow(2, (midi - 69) / 12)
  const len = Math.floor(sr * (dur + 0.2))
  const d = new Float32Array(len)
  const amps = [1, 0.7, 0.55, 0.35, 0.28, 0.18, 0.12, 0.08]
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const scoop = 1 - 0.018 * Math.exp(-t / 0.05)
    const vib = 1 + 0.006 * Math.sin(2 * Math.PI * 5.6 * t) * Math.min(1, Math.max(0, (t - 0.25) / 0.3))
    ph += (2 * Math.PI * f * scoop * vib) / sr
    let v = 0
    for (let h = 0; h < amps.length; h++) v += Math.sin(ph * (h + 1)) * amps[h]
    const env = Math.min(1, t / 0.035) * (t > dur ? Math.exp(-(t - dur) / 0.06) : 1) * (0.85 + 0.15 * Math.sin(2 * Math.PI * 1.3 * t))
    d[i] = v * env + (rand() - 0.5) * 0.08 * env
  }
  biquad(d, sr, 'peaking', 1600, 1.2, 5)
  biquad(d, sr, 'lowpass', 5200, 0.7)
  return normalize(d, 0.6)
}

// --- Inspection (Phase 6) -------------------------------------------------------------------

// A burst of filtered noise added into d at time `at` (s): length len (s), decay tau (s).
function noiseHit(d, sr, at, len, tau, amp, rand) {
  const s0 = Math.floor(at * sr)
  const n = Math.floor(len * sr)
  for (let i = 0; i < n && s0 + i < d.length; i++) d[s0 + i] += (rand() * 2 - 1) * amp * Math.exp(-i / sr / tau)
}

// Handcuffs: the ratchet teeth zipping shut, a chain jingle, the lock's click.
export function cuffs(sr, variant) {
  const rand = mulberry32(3000 + variant)
  const len = Math.floor(sr * 0.75)
  const d = new Float32Array(len)
  const teeth = 6 + variant
  for (let k = 0; k < teeth; k++) {
    const at = 0.02 + k * (0.022 + rand() * 0.006)
    noiseHit(d, sr, at, 0.006, 0.0012, 0.6, rand)
    partial(d, sr, at, 3400 + rand() * 900, 0.01, 0.25)
  }
  for (let k = 0; k < 5; k++) partial(d, sr, 0.25 + rand() * 0.3, 2200 + rand() * 2600, 0.05 + rand() * 0.05, 0.12) // chain links
  noiseHit(d, sr, 0.5, 0.01, 0.002, 0.9, rand)
  partial(d, sr, 0.5, 1700, 0.03, 0.5) // the lock
  partial(d, sr, 0.5, 520, 0.04, 0.3)
  biquad(d, sr, 'highpass', 400, 0.7)
  return normalize(d, 0.8)
}

// Bag clasp: a spring snap and a soft knock of the frame.
export function clasp(sr, variant) {
  const rand = mulberry32(3050 + variant)
  const len = Math.floor(sr * 0.3)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0.005, 0.008, 0.0015, 1, rand)
  partial(d, sr, 0.005, 1900 + variant * 240, 0.025, 0.5)
  partial(d, sr, 0.012, 3800 + variant * 300, 0.012, 0.3)
  partial(d, sr, 0.02, 160, 0.05, 0.6) // leather and frame
  noiseHit(d, sr, 0.09, 0.01, 0.003, 0.4, rand) // the second catch
  partial(d, sr, 0.09, 2100, 0.02, 0.3)
  return normalize(d, 0.75)
}

// Rummaging in a bag: cloth and paper rustles in grains.
export function rummage(sr, variant) {
  const rand = mulberry32(3100 + variant)
  const dur = 0.55
  const len = Math.floor(sr * dur)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 1800 + variant * 350, 0.6)
  let grain = 0
  for (let i = 0; i < len; i++) {
    if (i % 400 === 0) grain = rand() < 0.35 ? 0.1 : 0.4 + rand() * 0.6
    const t = i / sr
    d[i] *= grain * Math.sin((Math.PI * t) / dur)
  }
  for (let k = 0; k < 3; k++) partial(d, sr, rand() * dur * 0.8, 300 + rand() * 500, 0.02, 0.2) // something knocks
  return normalize(d, 0.6)
}

// A fake beard torn half off: a quick ripping tear (spirit gum letting go).
export function rip(sr, variant) {
  const rand = mulberry32(3150 + variant)
  const dur = 0.32
  const len = Math.floor(sr * dur)
  const d = new Float32Array(len)
  let t = 0
  while (t < dur - 0.01) {
    noiseHit(d, sr, t, 0.006, 0.0015 + rand() * 0.002, 0.5 + rand() * 0.5, rand)
    t += 0.004 + rand() * 0.012 * (1 + t * 4)
  }
  biquad(d, sr, 'bandpass', 2600, 0.6)
  return normalize(d, 0.75)
}

// A hat swept off (or something swung): a soft rising air whoosh.
export function whoosh(sr, variant) {
  const rand = mulberry32(3200 + variant)
  const dur = 0.32
  const len = Math.floor(sr * dur)
  const d = noise(len, rand)
  // Moving bandpass: filter in short slices with rising centre.
  const slice = 512
  for (let s = 0; s < len; s += slice) {
    const k = s / len
    biquad(d.subarray(s, Math.min(len, s + slice + 64)), sr, 'bandpass', 500 + k * 1800 + variant * 150, 1.2)
  }
  for (let i = 0; i < len; i++) d[i] *= Math.sin((Math.PI * i) / len) ** 2
  return normalize(d, 0.55)
}

// A rubber stamp thumped onto paper on a wooden desk.
export function stampThump(sr, variant) {
  const rand = mulberry32(3250 + variant)
  const len = Math.floor(sr * 0.35)
  const d = new Float32Array(len)
  partial(d, sr, 0, 95 + variant * 10, 0.06, 1)
  partial(d, sr, 0, 210, 0.03, 0.5)
  noiseHit(d, sr, 0, 0.03, 0.006, 0.6, rand)
  return normalize(biquad(d, sr, 'lowpass', 3000, 0.7), 0.85)
}

// Clock tick (the departure timer's last seconds).
export function tick(sr, variant) {
  const rand = mulberry32(3300 + variant)
  const len = Math.floor(sr * 0.08)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.004, 0.0008, 0.5, rand)
  partial(d, sr, 0, 2600 + variant * 500, 0.008, 0.6)
  partial(d, sr, 0, 1100, 0.012, 0.3)
  return normalize(d, 0.6)
}

// Boots scuffling on boards (a struggle): scrapes and thumps.
export function scuffle(sr, variant) {
  const rand = mulberry32(3350 + variant)
  const dur = 0.5
  const len = Math.floor(sr * dur)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 700 + variant * 120, 0.7)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] *= 0.35 * Math.max(0, Math.sin(t * 19 + variant)) ** 3
  }
  for (let k = 0; k < 3; k++) partial(d, sr, rand() * dur * 0.8, 70 + rand() * 50, 0.05, 0.8)
  return normalize(d, 0.7)
}

// A voice without words: formant-filtered syllables at pitch f0. kind: 'talk', 'ow',
// 'effort', 'protest', 'huff'.
export function voice(sr, seed, kind = 'talk') {
  const rand = mulberry32(3400 + seed * 17)
  const P = {
    talk: { dur: 1.1, f0: 125, syl: [0.09, 0.17], gap: 0.15, glide: 0.08, breath: 0.25 },
    ow: { dur: 0.42, f0: 175, syl: [0.38, 0.4], gap: 0, glide: -0.45, breath: 0.3 },
    effort: { dur: 0.3, f0: 115, syl: [0.26, 0.28], gap: 0, glide: -0.1, breath: 0.65 },
    protest: { dur: 1.0, f0: 160, syl: [0.07, 0.13], gap: 0.05, glide: 0.25, breath: 0.3 },
    huff: { dur: 0.55, f0: 105, syl: [0.18, 0.22], gap: 0, glide: -0.3, breath: 1.4 },
    // Phase 7: a bandit's whoop, a passenger's cry, the alarm shout, a bandit hit.
    yell: { dur: 0.75, f0: 150, syl: [0.22, 0.5], gap: 0, glide: 0.6, breath: 0.25 },
    cower: { dur: 0.7, f0: 210, syl: [0.3, 0.68], gap: 0, glide: -0.25, breath: 0.35 },
    shout: { dur: 0.8, f0: 140, syl: [0.2, 0.38], gap: 0.02, glide: 0.35, breath: 0.2 },
    hit: { dur: 0.35, f0: 120, syl: [0.3, 0.33], gap: 0, glide: -0.55, breath: 0.5 },
    // Phase 12: Old Gus, a low gravelly mumble: one blip is two quick syllables.
    gus: { dur: 0.2, f0: 92, syl: [0.075, 0.1], gap: 0, glide: -0.12, breath: 0.7 },
  }[kind]
  const len = Math.floor(sr * P.dur)
  const out = new Float32Array(len)
  const buf = new Float32Array(len)
  let i = 0
  let ph = 0
  while (i < len) {
    const n = Math.min(len - i, Math.floor((P.syl[0] + rand() * (P.syl[1] - P.syl[0])) * sr))
    const silent = rand() < P.gap
    const formant = 380 + rand() * 1200
    const f0 = P.f0 * (0.92 + rand() * 0.16)
    buf.fill(0)
    for (let j = 0; j < n; j++) {
      const t = j / n
      ph += (2 * Math.PI * f0 * (1 + P.glide * t)) / sr
      const voiced = Math.sin(ph) + 0.55 * Math.sin(2 * ph) + 0.3 * Math.sin(3 * ph)
      const env = silent ? 0 : Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.7
      buf[j] = (voiced * (1 - Math.min(0.8, P.breath * 0.4)) + (rand() - 0.5) * P.breath) * env
    }
    const seg = buf.subarray(0, n)
    biquad(seg, sr, 'bandpass', formant, 1.4)
    biquad(seg, sr, 'peaking', formant * 2.2, 2, 6)
    out.set(seg, i)
    i += n
  }
  biquad(out, sr, 'lowpass', 3200, 0.7)
  biquad(out, sr, 'highpass', 90, 0.7)
  return normalize(out, 0.7)
}

// --- The inspector's revolver ---------------------------------------------------------------

// Gunshot: a sharp crack, a body boom and a short rolling tail. Variant = seed.
export function gunshot(sr, variant) {
  const rand = mulberry32(3600 + variant)
  const len = Math.floor(sr * 0.9)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.02, 0.0025, 1, rand) // crack
  const body = noise(len, rand)
  biquad(body, sr, 'lowpass', 1400 + variant * 120, 0.8)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] += body[i] * (Math.exp(-t / 0.05) * 0.9 + Math.exp(-t / 0.28) * 0.25) // boom, then the tail off the boards
  }
  partial(d, sr, 0, 62 + variant * 6, 0.09, 0.9)
  partial(d, sr, 0, 140, 0.04, 0.4)
  return normalize(d, 0.95)
}

// Ricochet: a whining pitch drop off metal (a hat's band, a nail in the boards).
export function ricochet(sr, variant) {
  const rand = mulberry32(3650 + variant)
  const dur = 0.5 + variant * 0.06
  const len = Math.floor(sr * dur)
  const d = new Float32Array(len)
  let ph = 0
  const f0 = 2600 + variant * 300
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const f = f0 * Math.exp(-t * 2.4) + 500
    ph += (2 * Math.PI * f) / sr
    d[i] = (Math.sin(ph) + 0.3 * Math.sin(ph * 2.01)) * Math.exp(-t / (dur * 0.45)) * Math.min(1, t / 0.004)
  }
  noiseHit(d, sr, 0, 0.01, 0.002, 0.8, rand)
  return normalize(d, 0.6)
}

// A hat struck clean off: a felt thwack.
export function thwack(sr, variant) {
  const rand = mulberry32(3700 + variant)
  const len = Math.floor(sr * 0.25)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 900 + variant * 150, 0.9)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.03)
  partial(d, sr, 0, 180, 0.05, 0.6)
  return normalize(d, 0.75)
}

// Reload spin: the gun whirled round, the drum buzzing.
export function spin(sr) {
  const rand = mulberry32(3750)
  const dur = 0.9
  const len = Math.floor(sr * dur)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 1500, 1.5)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] *= (0.4 + 0.6 * Math.abs(Math.sin(t * 2 * Math.PI * 5.5))) * Math.sin((Math.PI * t) / dur) * 0.6
  }
  for (let k = 0; k < 9; k++) partial(d, sr, k * 0.085, 3200 + rand() * 600, 0.006, 0.35) // the drum's pawl
  return normalize(d, 0.6)
}

// Dry fire: the hammer on an empty chamber.
export function dryfire(sr) {
  const rand = mulberry32(3800)
  const len = Math.floor(sr * 0.12)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.006, 0.0012, 0.8, rand)
  partial(d, sr, 0, 2400, 0.01, 0.4)
  return normalize(d, 0.6)
}


// --- Bandits (Phase 7) ---------------------------------------------------------------------

// A bandit's six-gun: more crack and less body than yours, heard from out in the open.
export function banditShot(sr, variant) {
  const rand = mulberry32(5100 + variant)
  const len = Math.floor(sr * 1.1)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.015, 0.0018, 1, rand)
  const body = noise(len, rand)
  biquad(body, sr, 'bandpass', 900 + variant * 160, 0.6)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] += body[i] * (Math.exp(-t / 0.035) * 0.8 + Math.exp(-t / 0.45) * 0.18) // a long open-air echo
  }
  partial(d, sr, 0, 80 + variant * 9, 0.07, 0.6)
  // The slap back off the coaches.
  noiseHit(d, sr, 0.11 + variant * 0.02, 0.05, 0.012, 0.25, rand)
  biquad(d, sr, 'highpass', 70, 0.7)
  return normalize(d, 0.9)
}

// A hoofbeat on hard sand: a dull knock and a scatter of grit.
export function hoof(sr, variant) {
  const rand = mulberry32(5200 + variant)
  const len = Math.floor(sr * 0.16)
  const d = noise(len, rand)
  biquad(d, sr, 'lowpass', 500 + variant * 90, 1.1)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.018)
  partial(d, sr, 0, 95 + variant * 12, 0.03, 1.1)
  partial(d, sr, 0.002, 230 + variant * 20, 0.012, 0.4)
  const grit = noise(len, rand)
  biquad(grit, sr, 'highpass', 2500, 0.7)
  for (let i = 0; i < len; i++) d[i] += grit[i] * 0.08 * Math.exp(-i / sr / 0.05)
  return normalize(d, 0.8)
}

// A horse's snort: a blast of breath through the nostrils, a flutter.
export function snort(sr, variant) {
  const rand = mulberry32(5300 + variant)
  const dur = 0.5
  const len = Math.floor(sr * dur)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 700 + variant * 120, 0.7)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] *= Math.sin(Math.PI * Math.min(1, t / dur)) ** 0.6 * (0.6 + 0.4 * Math.sin(t * 2 * Math.PI * 38))
  }
  return normalize(d, 0.6)
}

// A whinny: a high voiced neigh that wobbles down.
export function whinny(sr, variant) {
  const rand = mulberry32(5400 + variant)
  const dur = 1.1
  const len = Math.floor(sr * dur)
  const d = new Float32Array(len)
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const f = (900 - 520 * (t / dur) + 60 * variant) * (1 + 0.06 * Math.sin(2 * Math.PI * 17 * t))
    ph += (2 * Math.PI * f) / sr
    const env = Math.min(1, t / 0.05) * Math.exp(-t / 0.5)
    d[i] = (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.25 * Math.sin(3 * ph) + (rand() - 0.5) * 0.4) * env
  }
  biquad(d, sr, 'bandpass', 1400, 0.6)
  return normalize(d, 0.55)
}

// A body hitting the dust: a soft heavy thump.
export function thud(sr, variant) {
  const rand = mulberry32(5500 + variant)
  const len = Math.floor(sr * 0.3)
  const d = noise(len, rand)
  biquad(d, sr, 'lowpass', 350 + variant * 60, 0.9)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.05)
  partial(d, sr, 0, 60 + variant * 7, 0.08, 1.2)
  return normalize(d, 0.85)
}

// A window cracking: a sharp tick and a short tinkle of shards.
export function glassCrack(sr, variant) {
  const rand = mulberry32(5600 + variant)
  const len = Math.floor(sr * 0.5)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.01, 0.0015, 0.9, rand)
  for (let k = 0; k < 7 + variant; k++) partial(d, sr, 0.01 + rand() * 0.25, 3000 + rand() * 4000, 0.02 + rand() * 0.03, 0.25 * (1 - k / 12))
  biquad(d, sr, 'highpass', 900, 0.7)
  return normalize(d, 0.6)
}

// A bullet into the planks: a woody thock and a splintering crackle.
export function woodHit(sr, variant) {
  const rand = mulberry32(5700 + variant)
  const len = Math.floor(sr * 0.22)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 1100 + variant * 180, 1.2)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.02)
  partial(d, sr, 0, 320 + variant * 40, 0.025, 0.8)
  for (let k = 0; k < 5; k++) noiseHit(d, sr, 0.015 + rand() * 0.08, 0.004, 0.001, 0.3, rand)
  return normalize(d, 0.75)
}

// A near miss: a short tearing whizz past the ear.
export function whiz(sr, variant) {
  const rand = mulberry32(5800 + variant)
  const dur = 0.22
  const len = Math.floor(sr * dur)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 2600 + variant * 500, 2.5)
  for (let i = 0; i < len; i++) {
    const t = i / len
    d[i] *= Math.sin(Math.PI * t) ** 2
  }
  return normalize(d, 0.5)
}

// Brass: a bright stab (sawtooth-ish with a quick swell and growl). midi, seconds.
export function brass(sr, midi, dur, seed = 0) {
  const f = 440 * Math.pow(2, (midi - 69) / 12)
  const len = Math.floor(sr * (dur + 0.15))
  const d = new Float32Array(len)
  const harmonics = Math.min(16, Math.floor(7000 / f))
  let ph = 0
  const det = 1 + (seed % 3) * 0.002
  for (let i = 0; i < len; i++) {
    const t = i / sr
    ph += (2 * Math.PI * f * det * (1 + 0.003 * Math.sin(2 * Math.PI * 6 * t))) / sr
    // Brightness rises with the swell (a brass "blat").
    const env = Math.min(1, t / 0.03) * (t > dur ? Math.exp(-(t - dur) / 0.05) : 1 - 0.3 * Math.min(1, t / dur))
    let v = 0
    for (let h = 1; h <= harmonics; h++) v += (Math.sin(ph * h) / h) * Math.min(1, env * 2 * (1.2 - h / harmonics))
    d[i] = v * env
  }
  biquad(d, sr, 'lowpass', 2600, 0.8)
  biquad(d, sr, 'peaking', 1100, 1.2, 4)
  return normalize(d, 0.6)
}

// The bugle-like warning sting: a rising four-note call on one brass note set.
export function bugle(sr) {
  const notes = [[0, 67, 0.16], [0.18, 72, 0.16], [0.36, 76, 0.16], [0.56, 79, 0.7]]
  const len = Math.floor(sr * 1.5)
  const d = new Float32Array(len)
  notes.forEach(([at, m, dur], k) => {
    const n = brass(sr, m, dur, k)
    const o = Math.floor(at * sr)
    for (let i = 0; i < n.length && o + i < len; i++) d[o + i] += n[i]
  })
  return normalize(d, 0.75)
}

// Drums for the attack layer.
export function kick(sr, variant) {
  const len = Math.floor(sr * 0.4)
  const d = new Float32Array(len)
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    ph += (2 * Math.PI * (48 + 90 * Math.exp(-t / 0.03) + variant * 2)) / sr
    d[i] = Math.sin(ph) * Math.exp(-t / 0.16)
  }
  noiseHit(d, sr, 0, 0.005, 0.001, 0.4, mulberry32(5900 + variant))
  return normalize(d, 0.9)
}
export function snare(sr, variant) {
  const rand = mulberry32(5950 + variant)
  const len = Math.floor(sr * 0.3)
  const d = noise(len, rand)
  biquad(d, sr, 'highpass', 1200, 0.7)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / (0.07 + variant * 0.01)) * 0.7
  partial(d, sr, 0, 190 + variant * 8, 0.06, 0.8)
  return normalize(d, 0.75)
}
export function tom(sr, midi) {
  const f = 440 * Math.pow(2, (midi - 69) / 12)
  const len = Math.floor(sr * 0.5)
  const d = new Float32Array(len)
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    ph += (2 * Math.PI * f * (1 + 0.5 * Math.exp(-t / 0.02))) / sr
    d[i] = Math.sin(ph) * Math.exp(-t / 0.22)
  }
  noiseHit(d, sr, 0, 0.01, 0.002, 0.25, mulberry32(Math.floor(f)))
  return normalize(d, 0.8)
}

// Far-off gallop rumble (loop): many hooves blurred together into a drumming roll.
export function gallopLoop(sr) {
  const rand = mulberry32(6000)
  const dur = 2.4
  const len = Math.floor(sr * dur)
  const d = new Float32Array(len)
  const hits = Math.floor(dur * 14)
  for (let k = 0; k < hits; k++) {
    const at = (k / hits) * dur + (rand() - 0.5) * 0.03
    partial(d, sr, Math.max(0, at), 80 + rand() * 50, 0.03, 0.5 + rand() * 0.5)
    noiseHit(d, sr, Math.max(0, at), 0.02, 0.006, 0.25, rand)
  }
  biquad(d, sr, 'lowpass', 600, 0.7)
  return normalize(seamless(d, sr, 0.2), 0.7)
}

// --- Phase 8: lasso, dust drag, shoving ------------------------------------------------

// One lap of the loop overhead: a short airy whum (rate is raised as the swing speeds up).
export function lassoWhirl(sr, variant) {
  const rand = mulberry32(7100 + variant)
  const len = Math.floor(sr * 0.3)
  const d = noise(len, rand)
  const slice = 384
  for (let s = 0; s < len; s += slice) {
    const k = s / len
    biquad(d.subarray(s, Math.min(len, s + slice + 48)), sr, 'bandpass', 380 + Math.sin(k * Math.PI) * 900 + variant * 90, 1.4)
  }
  for (let i = 0; i < len; i++) d[i] *= Math.sin((Math.PI * i) / len) ** 1.6
  partial(d, sr, 0.02, 140 + variant * 12, 0.05, 0.25)
  return normalize(d, 0.6)
}

// The loop let go: a rising hiss and a snap of the wrist.
export function ropeThrow(sr, variant) {
  const rand = mulberry32(7200 + variant)
  const len = Math.floor(sr * 0.42)
  const d = noise(len, rand)
  const slice = 256
  for (let s = 0; s < len; s += slice) {
    const k = s / len
    biquad(d.subarray(s, Math.min(len, s + slice + 32)), sr, 'bandpass', 700 + k * 2600 + variant * 160, 1.1)
  }
  for (let i = 0; i < len; i++) d[i] *= Math.min(1, i / (sr * 0.02)) * Math.exp(-i / sr / 0.14)
  noiseHit(d, sr, 0, 0.03, 0.006, 0.7, rand)
  return normalize(d, 0.75)
}

// A rope taking weight: stick-slip fibres creaking (shorter, higher and raspier than a door).
export function ropeCreak(sr, variant) {
  const rand = mulberry32(7300 + variant)
  const dur = 0.4 + variant * 0.1
  const len = Math.floor(sr * dur)
  const d = new Float32Array(len)
  let phase = 0
  for (let i = 0; i < len; i++) {
    const t = i / len
    phase += (90 + 150 * t + 40 * Math.sin(t * 17 + variant)) / sr
    if (phase >= 1) {
      phase -= 1
      d[i] = 0.5 + rand() * 0.5
    }
  }
  const rasp = new Float32Array(d)
  biquad(d, sr, 'bandpass', 1500 + variant * 160, 5)
  biquad(rasp, sr, 'bandpass', 3100 + variant * 220, 6)
  for (let i = 0; i < len; i++) {
    const t = i / len
    d[i] = (d[i] + rasp[i] * 0.6) * Math.sin(Math.PI * Math.min(1, t * 1.2)) ** 0.7
  }
  return normalize(d, 0.55)
}

// A catch: the rope goes bar-taut (crack of the whip and a low twang).
export function ropeSnap(sr, variant) {
  const rand = mulberry32(7400 + variant)
  const len = Math.floor(sr * 0.5)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.06, 0.008, 1, rand)
  biquad(d, sr, 'highpass', 900, 0.7)
  partial(d, sr, 0, 120 + variant * 14, 0.09, 0.9)
  partial(d, sr, 0.004, 240 + variant * 20, 0.05, 0.4)
  partial(d, sr, 0, 62, 0.12, 0.6)
  return normalize(biquad(d, sr, 'lowpass', 7000, 0.7), 0.9)
}

// A missed loop landing slack in the dust: a soft slap and a hiss.
export function ropeSlap(sr, variant) {
  const rand = mulberry32(7500 + variant)
  const len = Math.floor(sr * 0.3)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 1800, 0.6)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.05) * 0.5
  partial(d, sr, 0, 90 + variant * 9, 0.05, 0.9)
  return normalize(d, 0.6)
}

// Dragged through the dust (loop): sand hissing, grit pops, a body bumping over the ground.
export function scrapeLoop(sr) {
  const rand = mulberry32(7600)
  const dur = 2
  const len = Math.floor(sr * dur)
  const d = noise(len, rand)
  biquad(d, sr, 'bandpass', 1100, 0.45)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] *= 0.55 + 0.25 * Math.sin(t * 2 * Math.PI * 3.5) + 0.2 * Math.sin(t * 2 * Math.PI * 9.1 + 1)
  }
  for (let k = 0; k < 9; k++) partial(d, sr, rand() * (dur - 0.2), 70 + rand() * 40, 0.05, 0.8)
  return normalize(seamless(d, sr, 0.2), 0.7)
}

// A shove landing: a cloth-and-body thump with a grunt of air.
export function shoveHit(sr, variant) {
  const rand = mulberry32(7700 + variant)
  const len = Math.floor(sr * 0.32)
  const d = noise(len, rand)
  biquad(d, sr, 'lowpass', 700 + variant * 120, 0.8)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.045)
  partial(d, sr, 0, 85 + variant * 8, 0.07, 1.1)
  noiseHit(d, sr, 0.0, 0.03, 0.005, 0.5, rand)
  return normalize(d, 0.85)
}

// --- Phase 10: the rifle and the shop ------------------------------------------------------

// Rifle: a sharper, longer crack than the revolver with a deep boom and a rolling echo.
export function rifleShot(sr, variant) {
  const rand = mulberry32(5100 + variant)
  const len = Math.floor(sr * 1.4)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.012, 0.0015, 1, rand) // supersonic crack
  const body = noise(len, rand)
  biquad(body, sr, 'lowpass', 900 + variant * 90, 0.8)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const echo = t > 0.32 ? Math.exp(-(t - 0.32) / 0.35) * 0.22 : 0 // off the canyon walls
    d[i] += body[i] * (Math.exp(-t / 0.08) * 1.0 + Math.exp(-t / 0.45) * 0.22 + echo)
  }
  partial(d, sr, 0, 48 + variant * 4, 0.14, 1)
  partial(d, sr, 0, 96, 0.06, 0.4)
  return normalize(d, 0.98)
}

// Part D: the double-barrel shotgun: a wide, low boom (no supersonic crack), a chesty thump and a short rolling tail.
export function shotgunShot(sr, variant) {
  const rand = mulberry32(5300 + variant)
  const len = Math.floor(sr * 1.1)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.02, 0.003, 0.9, rand) // the blast front
  const body = noise(len, rand)
  biquad(body, sr, 'lowpass', 600 + variant * 70, 0.7)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const echo = t > 0.26 ? Math.exp(-(t - 0.26) / 0.3) * 0.18 : 0
    d[i] += body[i] * (Math.exp(-t / 0.11) * 1.1 + Math.exp(-t / 0.4) * 0.2 + echo)
  }
  partial(d, sr, 0, 38 + variant * 3, 0.18, 1.2) // the thump
  partial(d, sr, 0, 76, 0.08, 0.5)
  return normalize(d, 1)
}

// Part D: the spyglass drawn: a brass tube slides out (a short scrape) and seats with a click.
export function spyglass(sr, variant) {
  const rand = mulberry32(5400 + variant)
  const len = Math.floor(sr * 0.3)
  const d = new Float32Array(len)
  const slide = noise(len, rand)
  biquad(slide, sr, 'bandpass', 3200 + variant * 300, 2)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] += slide[i] * (t < 0.16 ? 0.3 * (t / 0.16) : 0)
  }
  noiseHit(d, sr, 0.18, 0.006, 0.001, 0.8, rand)
  partial(d, sr, 0.18, 2600, 0.03, 0.4)
  return normalize(d, 0.55)
}

// The bolt worked: up, back (a slide), forward, down (a clack).
export function bolt(sr, variant) {
  const rand = mulberry32(5200 + variant)
  const len = Math.floor(sr * 0.42)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.006, 0.001, 0.5, rand)
  const slide = noise(len, rand)
  biquad(slide, sr, 'bandpass', 2400 + variant * 200, 1.2)
  for (let i = 0; i < len; i++) {
    const t = i / sr
    d[i] += slide[i] * (t > 0.04 && t < 0.15 ? 0.25 : 0) + slide[i] * (t > 0.22 && t < 0.3 ? 0.2 : 0)
  }
  noiseHit(d, sr, 0.3, 0.012, 0.001, 0.9, rand)
  partial(d, sr, 0.3, 1700, 0.02, 0.4)
  return normalize(d, 0.6)
}

// The till: the drawer thunks open and the bell rings (three voicings).
export function till(sr, v) {
  const rand = mulberry32(5300 + v)
  const len = Math.floor(sr * 1.1)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.03, 0.004, 0.5, rand) // drawer
  partial(d, sr, 0, 120, 0.06, 0.5)
  const f = [2349, 2489, 2217][v % 3]
  partial(d, sr, 0.05, f, 0.35, 0.5)
  partial(d, sr, 0.05, f * 2.76, 0.12, 0.15)
  partial(d, sr, 0.12, f * 1.25, 0.3, 0.3)
  return normalize(d, 0.7)
}

// A refused tap (not enough money): a soft low double knock.
export function shopNo(sr) {
  const len = Math.floor(sr * 0.32)
  const d = new Float32Array(len)
  partial(d, sr, 0, 220, 0.05, 0.6)
  partial(d, sr, 0.13, 175, 0.07, 0.6)
  return normalize(d, 0.5)
}

// --- Canyon ambience (Phase 11) ------------------------------------------------------------------

// The river: soft broadband water with slow swells and a gurgle band, seamless, 5 s.
export function riverLoop(sr, variant) {
  const rand = mulberry32(2600 + variant)
  const len = Math.floor(sr * 5)
  const d = noise(len, rand)
  const g = noise(len, rand)
  biquad(d, sr, 'highpass', 220, 0.6)
  biquad(d, sr, 'lowpass', 3200, 0.5)
  biquad(g, sr, 'bandpass', 520 + variant * 90, 2.2)
  for (let i = 0; i < len; i++) {
    const t = i / len
    const swell = 0.7 + 0.2 * Math.sin(2 * Math.PI * (3 * t + variant * 0.3)) + 0.1 * Math.sin(2 * Math.PI * (8 * t))
    const gurgle = 0.35 + 0.35 * Math.sin(2 * Math.PI * (11 * t + variant)) * Math.sin(2 * Math.PI * (4 * t))
    d[i] = d[i] * swell + g[i] * gurgle * 0.55
  }
  return normalize(seamless(d, sr, 0.4), 0.7)
}

// Wind between the walls: a low, slowly rising and falling moan with a little whistle on the gusts.
export function canyonWindLoop(sr, variant) {
  const rand = mulberry32(2700 + variant)
  const len = Math.floor(sr * 6)
  const d = noise(len, rand)
  const w = noise(len, rand)
  biquad(d, sr, 'lowpass', 520, 0.8)
  biquad(w, sr, 'bandpass', 760 + variant * 110, 7)
  for (let i = 0; i < len; i++) {
    const t = i / len
    const gust = 0.5 + 0.3 * Math.sin(2 * Math.PI * (2 * t + variant * 0.25)) + 0.2 * Math.sin(2 * Math.PI * (5 * t + 0.4))
    d[i] = d[i] * gust * 1.2 + w[i] * 0.4 * Math.max(0, gust - 0.55) * 2.2
  }
  return normalize(seamless(d, sr, 0.5), 0.7)
}

// --- Special bandits and events (Phase 15) ------------------------------------------------------

// The dynamiter's signal: a shrill two-note whistle with a wobble (the warning: priority cue, ducks like the bugle).
export function signalWhistle(sr) {
  const len = Math.floor(sr * 1.1)
  const d = new Float32Array(len)
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const second = t > 0.42
    const f = (second ? 2350 : 1860) * (1 + 0.012 * Math.sin(2 * Math.PI * 31 * t)) * (second ? 1 - 0.1 * ((t - 0.42) / 0.68) : 1)
    ph += (2 * Math.PI * f) / sr
    const on = t < 0.34 ? Math.min(1, t / 0.02) * Math.min(1, (0.34 - t) / 0.03) : t > 0.42 ? Math.min(1, (t - 0.42) / 0.02) * Math.exp(-(t - 0.42) / 0.45) : 0
    d[i] = (Math.sin(ph) + 0.18 * Math.sin(2 * ph)) * on
  }
  return normalize(d, 0.7)
}

// A burning fuse (loop): a crackling hiss.
export function fuseLoop(sr) {
  const rand = mulberry32(7100)
  const len = Math.floor(sr * 1.6)
  const d = noise(len, rand)
  biquad(d, sr, 'highpass', 3200, 0.8)
  for (let i = 0; i < len; i++) d[i] *= 0.25 + 0.2 * Math.sin((i / sr) * 41) * Math.sin((i / sr) * 13)
  for (let k = 0; k < 26; k++) noiseHit(d, sr, rand() * 1.55, 0.004, 0.0012, 0.8, rand) // sparks popping
  // seamless: fade the ends into each other
  const f = Math.floor(sr * 0.05)
  for (let i = 0; i < f; i++) {
    const a = i / f
    d[i] = d[i] * a + d[len - f + i] * (1 - a) * (1 - a)
    d[len - f + i] *= 1 - a
  }
  return normalize(d, 0.45)
}

// The blast: a deep boom, a crack, rocks raining down.
export function blast(sr) {
  const rand = mulberry32(7200)
  const len = Math.floor(sr * 2.4)
  const d = noise(len, rand)
  biquad(d, sr, 'lowpass', 700, 0.8)
  for (let i = 0; i < len; i++) d[i] *= Math.exp(-i / sr / 0.5)
  partial(d, sr, 0, 46, 0.5, 1.6)
  partial(d, sr, 0, 90, 0.25, 0.9)
  noiseHit(d, sr, 0, 0.05, 0.012, 1.1, rand)
  for (let k = 0; k < 24; k++) {
    const at = 0.25 + rand() * 1.4
    noiseHit(d, sr, at, 0.012, 0.003, 0.35 * (1 - at / 2), rand)
    partial(d, sr, at, 300 + rand() * 900, 0.02, 0.1)
  }
  return normalize(d, 0.95)
}

// The coupling pin: a ring of metal and a clunk.
export function pinClunk(sr, variant) {
  const rand = mulberry32(7300 + variant)
  const len = Math.floor(sr * 0.5)
  const d = new Float32Array(len)
  noiseHit(d, sr, 0, 0.008, 0.002, 0.9, rand)
  partial(d, sr, 0, 760 + variant * 40, 0.12, 0.7)
  partial(d, sr, 0, 1540, 0.08, 0.3)
  partial(d, sr, 0.14, 90, 0.07, 0.8)
  return normalize(d, 0.8)
}

// The last car breaking away: groaning iron, a rattle of chain and a long rumble.
export function carShed(sr) {
  const rand = mulberry32(7400)
  const len = Math.floor(sr * 2.2)
  const d = noise(len, rand)
  biquad(d, sr, 'lowpass', 420, 0.8)
  for (let i = 0; i < len; i++) d[i] *= Math.min(1, i / sr / 0.1) * Math.exp(-i / sr / 1.0)
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    ph += (2 * Math.PI * (180 - 70 * (t / 2.2))) / sr
    d[i] += 0.28 * Math.sin(ph) * Math.exp(-t / 0.9) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 9 * t))
  }
  for (let k = 0; k < 14; k++) partial(d, sr, 0.05 + rand() * 0.6, 1800 + rand() * 2400, 0.02 + rand() * 0.04, 0.16)
  noiseHit(d, sr, 0, 0.02, 0.006, 0.9, rand)
  return normalize(d, 0.85)
}

// A cow's low moo: a voiced glide with a formant.
export function lowing(sr, variant) {
  const rand = mulberry32(7500 + variant)
  const dur = 1.3 + variant * 0.12
  const len = Math.floor(sr * dur)
  const d = new Float32Array(len)
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / sr
    const f = (118 + 22 * variant) * (1 + 0.25 * Math.min(1, t / 0.35) - 0.3 * Math.max(0, (t - 0.7) / (dur - 0.7))) * (1 + 0.015 * Math.sin(2 * Math.PI * 5.5 * t))
    ph += (2 * Math.PI * f) / sr
    const env = Math.min(1, t / 0.12) * Math.min(1, (dur - t) / 0.3)
    d[i] = (Math.sin(ph) + 0.6 * Math.sin(2 * ph) + 0.4 * Math.sin(3 * ph) + 0.25 * Math.sin(4 * ph) + (rand() - 0.5) * 0.12) * env
  }
  biquad(d, sr, 'bandpass', 520 + variant * 60, 0.9)
  return normalize(d, 0.6)
}

// Thunder: a long soft rolling rumble.
export function thunder(sr) {
  const rand = mulberry32(7600)
  const len = Math.floor(sr * 4.2)
  const d = noise(len, rand)
  biquad(d, sr, 'lowpass', 260, 0.9)
  const bumps = [0, 0.5, 1.1, 1.9, 2.6]
  for (let i = 0; i < len; i++) {
    const t = i / sr
    let e = 0
    for (const b of bumps) if (t >= b) e += Math.exp(-(t - b) / 0.8) * 0.5
    d[i] *= Math.min(1, t / 0.05) * e * Math.exp(-t / 2.2)
  }
  return normalize(d, 0.8)
}

// Rain (loop) and a sandstorm's wind (loop): shaped noise, seamless.
export function weatherLoop(sr, kind) {
  const rand = mulberry32(kind === 'rain' ? 7700 : 7800)
  const len = Math.floor(sr * 3)
  const d = noise(len, rand)
  if (kind === 'rain') {
    biquad(d, sr, 'highpass', 1400, 0.7)
    biquad(d, sr, 'lowpass', 9000, 0.7)
    for (let k = 0; k < 90; k++) noiseHit(d, sr, rand() * 2.95, 0.003, 0.0008, 0.5, rand) // big drops
  } else {
    biquad(d, sr, 'bandpass', 520, 0.5)
    for (let i = 0; i < len; i++) d[i] *= 0.65 + 0.35 * Math.sin((i / sr) * 2 * Math.PI * (1 / 3)) * Math.sin((i / sr) * 2 * Math.PI * (2 / 3) + 1)
  }
  const f = Math.floor(sr * 0.1)
  for (let i = 0; i < f; i++) {
    const a = i / f
    d[i] = d[i] * a + d[len - f + i] * (1 - a)
    d[len - f + i] *= 1 - a
  }
  return normalize(d, 0.5)
}
