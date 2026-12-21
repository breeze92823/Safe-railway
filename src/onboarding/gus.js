import { TUTORIAL } from '../config.js'
import { LINES } from './lines.js'

// Old Gus's captions (Phase 12; the voice was removed: every line is text only, so the tutorial reads the
// same with the sound on or off and never ducks the music). DOM only, 0 draw calls.
//
// A line queue (fixed size, no allocation while playing): one line at a time, never interrupted;
// an urgent line goes to the front of the queue; a line already queued or said (`once`, `cool`)
// is ignored, so nothing stacks or nags. A `fix` line (a correction: the player did something wrong)
// shows in red, is urgent and cuts a normal line short. The SKIP chip (tutorial.js) asks to skip the
// whole tutorial.

const C = TUTORIAL.caption
const touch = () => document.body.classList.contains('touch-ui') || !!window.matchMedia?.('(pointer: coarse)').matches
// What a {token} reads on a keyboard and on a phone. Brake: X puts it on, Z takes it off; throttle: E opens, Q closes / REV.
const KEYS = {
  door: ['G', 'DOOR'],
  shovel: ['hold C', 'hold SHOVEL'],
  throttleUp: ['hold E', 'push THR up'],
  throttleDown: ['hold Q', 'pull THR down'],
  brakeOn: ['hold X', 'push BRK up'],
  brakeOff: ['hold Z', 'slide BRK all the way down'],
  valve: ['J', 'WATER'],
  board: ['F', 'the button'],
  read: ['E', 'READ POSTERS'],
  arrest: ['M', 'Arrest'],
  boardP: ['B', 'Board'],
  lasso: ['2', 'LASSO'],
  swing: ['hold the left mouse button', 'hold SWING'],
  gun: ['1 or V', 'GUN'],
  fire: ['left-click', 'FIRE'],
  aim: ['right-click', 'ZOOM'],
  reload: ['Q', 'the reload button'],
  hammer: ['Click', 'Tap'],
  posters: ['G', 'Posters'],
  pull: ['E at the chain', 'PULL CHAIN'],
  buyCoal: ['I (or BUY COAL)', 'BUY COAL'],
}

export function createGus({ root = document.querySelector('.hud') ?? document.body } = {}) {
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
  const queue = Array.from({ length: CAP }, () => ({ id: '', text: '', prio: 0, fix: false }))
  let qn = 0
  const said = new Map() // id -> time last said (s)
  const cur = { id: '', text: '', fix: false, prio: 0, t: 0, dur: 0, speakT: 0, mouthT: 0, on: false }
  let clock = 0
  let gap = 0
  let quiet = null // () => true when only corrections and `keep` lines should show
  let taughtFast = false // a returning player: fewer once-only lessons (tutorial.js decides what to say)
  let last = '' // the last variant text (never twice in a row)
  const stats = { said: 0, dropped: 0 }

  const resolve = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : KEYS[k] ? KEYS[k][touch() ? 1 : 0] : m))
  function pick(def) {
    const v = def.v
    if (v.length === 1) return v[0]
    let s = v[Math.floor(Math.random() * v.length)]
    if (s === last) s = v[(v.indexOf(s) + 1) % v.length]
    return s
  }
  function copy(to, from) {
    to.id = from.id
    to.text = from.text
    to.prio = from.prio
    to.fix = from.fix
  }

  function start(item) {
    cur.id = item.id
    cur.text = item.text
    cur.fix = item.fix
    cur.prio = item.prio
    cur.t = 0
    cur.dur = Math.max(C.min, item.text.length * C.char)
    cur.speakT = Math.min(cur.dur, item.text.length * 0.04) // the face "talks" while the line appears
    cur.mouthT = 0
    cur.on = true
    txt.textContent = item.text
    cap.classList.remove('hidden', 'out')
    cap.classList.toggle('urgent', item.prio > 0 && !item.fix)
    cap.classList.toggle('fix', item.fix)
    // Restart the pop-in animation without allocating.
    cap.style.animation = 'none'
    void cap.offsetWidth
    cap.style.animation = ''
    said.set(item.id, clock)
    stats.said++
  }

  const api = {
    // Queue a line by id. vars fills extra {tokens}. Returns true if it was accepted.
    say(id, vars = null) {
      const def = LINES[id]
      if (!def) return false
      // Quiet (a phone: little room over the game): only corrections and the lines marked `keep` are shown, the step
      // box and the control badge already say the rest.
      if (quiet && quiet() && !def.fix && !def.keep) return false
      if (cur.on && cur.id === id) return false
      for (let i = 0; i < qn; i++) if (queue[i].id === id) return false
      const when = said.get(id)
      if (when !== undefined && (def.once || clock - when < (def.cool ?? 0))) return false
      const fix = !!def.fix
      const prio = fix ? Math.max(1, def.prio ?? 1) : (def.prio ?? 0)
      let at = qn
      if (prio > 0) {
        at = 0
        while (at < qn && queue[at].prio >= prio) at++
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
      for (let i = qn; i > at; i--) copy(queue[i], queue[i - 1])
      const text = resolve(pick(def), vars)
      last = text
      queue[at].id = id
      queue[at].text = text
      queue[at].prio = prio
      queue[at].fix = fix
      qn++
      // A correction or an urgent line cuts a normal line short: it matters more than the chat.
      if (prio > 0 && cur.on && !cur.fix && cur.prio === 0 && cur.t > 0.6) cur.t = Math.max(cur.t, cur.dur + C.linger - 0.15)
      return true
    },
    // The line is stale (what it was about has happened): leave it out if it has not started.
    drop(id) {
      for (let i = 0; i < qn; i++) {
        if (queue[i].id !== id) continue
        for (let j = i; j < qn - 1; j++) copy(queue[j], queue[j + 1])
        qn--
        return true
      }
      return false
    },
    // Forget that a line was said, so a `once` / `cool` line can come back (a stuck player's reminder).
    forget(id) {
      said.delete(id)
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
    setQuiet(fn) {
      quiet = fn
    },
    setFast(v) {
      taughtFast = v
    },
    get fast() {
      return taughtFast
    },
    get speaking() {
      return cur.on && cur.t < cur.speakT
    },
    get current() {
      return cur.on ? cur.id : ''
    },
    get currentFix() {
      return cur.on && cur.fix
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
          // No sound: the face bobs while the line pops in, so it still reads as Gus talking.
          cur.mouthT -= realDt
          if (cur.mouthT <= 0) {
            cur.mouthT = 0.16
            face.classList.toggle('talk')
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
          for (let j = 0; j < qn - 1; j++) copy(queue[j], queue[j + 1])
          qn--
        }
      } else if (!cap.classList.contains('hidden') && cap.classList.contains('out') && (gap -= realDt) < -0.4) cap.classList.add('hidden')
    },
  }
  return api
}
