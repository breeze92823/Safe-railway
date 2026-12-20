import { AUDIO, TUTORIAL } from '../config.js'
import * as audio from '../audio/audio.js'
import * as synth from '../audio/synth.js'
import { LINES } from './lines.js'

// Old Gus's voice (Phase 12). Every line is a caption first (DOM, 0 draws, readable with the sound
// off) and a synthesized mumble second: one short blip (two syllables of formant babble, 5 variants,
// one registered sound with max 1, so it can never overlap itself or take more than 1 of the 24
// voices). The blip is a priority-1 voice-bus sound, so the audio manager re-ducks music, effects and
// ambience on each one: the music dips for as long as he talks and comes back under a second later.
//
// A line queue (fixed size, no allocation while playing): one line at a time, never interrupted;
// an urgent line goes to the front of the queue; a line already queued or said (`once`, `cool`)
// is ignored, so nothing stacks or nags. Tap the caption to move on; the SKIP chip (tutorial.js)
// asks to skip the whole tutorial.

const C = TUTORIAL.caption
const touch = () => window.matchMedia?.('(pointer: coarse)').matches
// What a {token} reads on a keyboard and on a phone.
const KEYS = { door: ['G', 'DOOR'], shovel: ['C', 'SHOVEL'], throttle: ['E', 'THR slider'], brake: ['X', 'BRK slider'], board: ['F', 'the button'], read: ['E', 'READ POSTERS'], arrest: ['M', 'Arrest'], lasso: ['2', 'LASSO'], swing: ['click', 'SWING'], tip: ['', ''] }

export function createGus({ root = document.querySelector('.hud') ?? document.body } = {}) {
  // --- Voice (rendered after the first tap, like the other sounds) ---
  audio.onReady(async (ctx) => {
    const sr = ctx.sampleRate
    audio.register('gus', Array.from({ length: 5 }, (_, v) => audio.makeBuffer([synth.voice(sr, 60 + v, 'gus')])), { ...AUDIO.sounds.gus })
  })

  // --- Caption ---
  const stack = document.createElement('div')
  stack.className = 'gus-stack'
  root.appendChild(stack)
  const cap = document.createElement('div')
  cap.className = 'gus-cap hidden'
  cap.innerHTML = '<div class="gus-face" aria-hidden="true">G</div><div class="gus-body"><div class="gus-who">OLD GUS</div><div class="gus-txt"></div></div>'
  stack.appendChild(cap)
  const txt = cap.querySelector('.gus-txt')
  const face = cap.querySelector('.gus-face')
  const skip = document.createElement('button')
  skip.type = 'button'
  skip.className = 'gus-skip hidden'
  skip.textContent = 'Skip tutorial'
  stack.appendChild(skip)

  // --- Queue ---
  const CAP = C.maxQueue + 1
  const queue = Array.from({ length: CAP }, () => ({ id: '', text: '', prio: 0 }))
  let qn = 0
  const said = new Map() // id -> time last said (s)
  const cur = { id: '', text: '', t: 0, dur: 0, blipT: 0, blips: 0, speakT: 0, linger: 0, on: false }
  let clock = 0
  let gap = 0
  let taughtFast = false // a returning player: fewer once-only lessons (tutorial.js decides what to say)
  let last = '' // the last variant text (never twice in a row)
  const stats = { said: 0, blips: 0, dropped: 0 }

  const resolve = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : KEYS[k] ? KEYS[k][touch() ? 1 : 0] : m))
  function pick(def) {
    const v = def.v
    if (v.length === 1) return v[0]
    let s = v[Math.floor(Math.random() * v.length)]
    if (s === last) s = v[(v.indexOf(s) + 1) % v.length]
    return s
  }

  function start(item) {
    cur.id = item.id
    cur.text = item.text
    cur.t = 0
    cur.dur = Math.max(C.min, item.text.length * C.char)
    cur.speakT = Math.min(cur.dur, item.text.length * 0.05)
    cur.blipT = 0
    cur.blips = 0
    cur.linger = 0
    cur.on = true
    txt.textContent = item.text
    cap.classList.remove('hidden', 'out')
    cap.classList.toggle('urgent', item.prio > 0)
    // Restart the pop-in animation without allocating.
    cap.style.animation = 'none'
    void cap.offsetWidth
    cap.style.animation = ''
    said.set(item.id, clock)
    stats.said++
  }

  return {
    // Queue a line by id. vars fills extra {tokens}. Returns true if it was accepted.
    say(id, vars = null) {
      const def = LINES[id]
      if (!def) return false
      if (cur.on && cur.id === id) return false
      for (let i = 0; i < qn; i++) if (queue[i].id === id) return false
      const when = said.get(id)
      if (when !== undefined && (def.once || clock - when < (def.cool ?? 0))) return false
      const prio = def.prio ?? 0
      let at = qn
      if (prio > 0) {
        at = 0
        while (at < qn && queue[at].prio > 0) at++
      }
      if (qn >= CAP) {
        // Full: drop the newest low-priority line, or this one.
        if (prio === 0) {
          stats.dropped++
          return false
        }
        qn--
        stats.dropped++
        if (at > qn) at = qn
      }
      for (let i = qn; i > at; i--) {
        queue[i].id = queue[i - 1].id
        queue[i].text = queue[i - 1].text
        queue[i].prio = queue[i - 1].prio
      }
      const text = resolve(pick(def), vars)
      last = text
      queue[at].id = id
      queue[at].text = text
      queue[at].prio = prio
      qn++
      return true
    },
    // The line is stale (what it was about has happened): leave it out if it has not started.
    drop(id) {
      for (let i = 0; i < qn; i++) {
        if (queue[i].id !== id) continue
        for (let j = i; j < qn - 1; j++) {
          queue[j].id = queue[j + 1].id
          queue[j].text = queue[j + 1].text
          queue[j].prio = queue[j + 1].prio
        }
        qn--
        return true
      }
      return false
    },
    // Dismiss the line being shown (a tap on the caption).
    next() {
      if (cur.on) cur.t = Math.max(cur.t, cur.dur + C.linger)
    },
    clear() {
      qn = 0
      cur.on = false
      cap.classList.add('hidden')
      face.classList.remove('talk')
    },
    said: (id) => said.has(id),
    setFast(v) {
      taughtFast = v
    },
    get fast() {
      return taughtFast
    },
    get speaking() {
      return cur.on && cur.t < cur.speakT
    },
    get busy() {
      return cur.on || qn > 0
    },
    get stats() {
      return { ...stats, queued: qn, current: cur.on ? cur.id : '' }
    },
    cap,
    skip,
    stack,
    // realDt: not slowed by hit-stop. Called every frame; nothing here allocates.
    update(realDt) {
      clock += realDt
      if (cur.on) {
        cur.t += realDt
        if (cur.t < cur.speakT) {
          // The mumble: a blip every ~0.24 s while he talks.
          cur.blipT -= realDt
          if (cur.blipT <= 0) {
            cur.blipT = C.blip[0] + Math.random() * (C.blip[1] - C.blip[0])
            const rate = 0.92 + Math.random() * 0.2 + (cur.blips % 3 === 2 ? 0.07 : 0)
            if (audio.isReady() && audio.play('gus', { rate })) stats.blips++
            cur.blips++
            face.classList.toggle('talk', cur.blips % 2 === 0)
          }
        } else face.classList.remove('talk')
        if (cur.t >= cur.dur + C.linger) {
          cur.on = false
          gap = C.gap
          cap.classList.add('out')
          face.classList.remove('talk')
        }
      } else if (qn > 0) {
        gap -= realDt
        if (gap <= 0) {
          start(queue[0])
          for (let j = 0; j < qn - 1; j++) {
            queue[j].id = queue[j + 1].id
            queue[j].text = queue[j + 1].text
            queue[j].prio = queue[j + 1].prio
          }
          qn--
        }
      } else if (!cap.classList.contains('hidden') && cap.classList.contains('out') && (gap -= realDt) < -0.4) cap.classList.add('hidden')
    },
  }
}
