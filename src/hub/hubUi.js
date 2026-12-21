import './hub.css'
import { ECONOMY } from '../config.js'
import { EMOTES } from './hubAvatars.js'
import { routeName, SIZE_NAME } from './hubWorld.js'

// The hub's DOM: the crew-size picker (slot leader), my crew chip (countdown, START NOW, LEAVE), emote
// buttons, a virtual stick on touch, notices, the departure fade. Kept out of the top-left corner,
// which Boxity's own toolbar uses.

const NOTES = {
  full: 'That crew is full.',
  lesson: "Finish Old Gus's lesson first: crews open after it.",
  guest: 'Sign in with Bloxity to run a crew. Solo is open to everyone.',
}
const mmss = (ms) => {
  const t = Math.ceil(ms / 1000)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}
const el = (tag, cls, html = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  return e
}

export function createHubUi({ net, controls, getUnlocked, getSelected, onGuideDone }) {
  const root = el('div', 'hub')
  document.body.appendChild(root)
  const title = el('div', 'hub-title', 'JUNCTION TOWN<small></small>')
  const toast = el('div', 'hub-toast')
  const hint = el('div', 'hub-hint', matchMedia('(pointer: coarse)').matches ? '' : 'Click to steer the camera · Esc to release · WASD to walk · step on a platform to start a crew · 1-4 emotes')
  root.append(title, toast, hint)

  // --- how-to guide: shown until dismissed, "?" button reopens it ---
  const touch = matchMedia('(pointer: coarse)').matches
  const guide = el(
    'div',
    'hub-guide',
    `<button class="x" aria-label="Close help">✕</button><h3>HOW TO PLAY</h3><ol>
      <li><b>${touch ? 'Drag the stick' : 'Walk (WASD)'}</b> onto a <span class="glow">glowing blue platform</span> (look for the arrow)</li>
      <li><b>Pick a route and crew size</b>: SOLO starts at once</li>
      <li><b>Friends</b> step on your platform to join; <b>START NOW</b> or wait for the timer</li></ol>`,
  )
  const help = el('button', 'hub-help', '?')
  help.setAttribute('aria-label', 'How to play')
  root.append(guide, help)
  let guideOpen = true
  const setGuide = (on) => ((guideOpen = on), guide.classList.toggle('on', on), help.classList.toggle('lit', !on))
  // Finished (walked onto a platform) or skipped (✕): remembered for good through onGuideDone
  // (the backend save for signed-in players, localStorage for guests). The card stays hidden until
  // the saved flag is known (setGuideSeen), so a returning player never sees it flash.
  let guideDone = false
  const finishGuide = () => {
    if (guideDone) return
    guideDone = true
    onGuideDone?.()
  }
  guide.querySelector('.x').onclick = () => (setGuide(false), finishGuide())
  help.onclick = () => setGuide(!guideOpen)
  setGuide(false)
  const setGuideSeen = (seen) => {
    guideDone = seen
    setGuide(!seen)
  }

  // --- picker ---
  const picker = el('div', 'hub-picker')
  picker.innerHTML = '<h2>START A CREW</h2><div class="sub"></div><div class="bar"><i></i></div><div class="hub-routes"></div><div class="hub-sizes"></div>'
  const routesEl = picker.querySelector('.hub-routes')
  const sizesEl = picker.querySelector('.hub-sizes')
  const barEl = picker.querySelector('.bar i')
  const subEl = picker.querySelector('.sub')
  const cancel = el('button', 'hub-cancel', 'Cancel')
  picker.appendChild(cancel)
  root.appendChild(picker)
  let pickRoute = 1
  let pickerSlot = -1
  let pickerKey = ''
  const sizeInfo = [null, ['SOLO', 'AI crew rides along · leaves in 5s'], ['DUO', 'Wait 30s for a friend'], ['TRIO', 'Wait 30s for 2 more']]
  cancel.onclick = () => net.cancel()
  sizesEl.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b || b.disabled || pickerSlot < 0) return
    net.choose(pickerSlot, Number(b.dataset.size), pickRoute)
  })
  routesEl.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b || b.disabled) return
    pickRoute = Number(b.dataset.route)
    for (const x of routesEl.children) x.classList.toggle('sel', Number(x.dataset.route) === pickRoute)
  })
  function buildPicker() {
    const unlocked = getUnlocked()
    const key = `${unlocked.join()}|${net.st.guest}|${net.st.lesson}`
    if (key === pickerKey) return
    pickerKey = key
    if (!unlocked.includes(pickRoute)) pickRoute = getSelected()
    routesEl.innerHTML = ''
    for (const r of ECONOMY.routes) {
      const ok = unlocked.includes(r.id)
      const b = el('button', ok && r.id === pickRoute ? 'sel' : '', ok ? r.name : `🔒 ${r.name}`)
      b.dataset.route = r.id
      b.disabled = !ok
      routesEl.appendChild(b)
    }
    sizesEl.innerHTML = ''
    for (let n = 1; n <= 3; n++) {
      const b = el('button', '', `${sizeInfo[n][0]}<small>${sizeInfo[n][1]}</small>`)
      b.dataset.size = n
      b.disabled = n > 1 && (net.st.guest || net.st.lesson)
      sizesEl.appendChild(b)
    }
    subEl.textContent = net.st.lesson ? "Crews open after Old Gus's lesson: solo for now." : net.st.guest ? 'Sign in to run a crew with friends.' : 'Pick a route and how many players. Friends can then step onto your slot.'
  }

  // --- my crew chip ---
  const crew = el('div', 'hub-crew')
  const crewTxt = el('div', 'txt')
  const startBtn = el('button', 'go', 'START')
  const leaveBtn = el('button', '', 'LEAVE')
  crew.append(crewTxt, startBtn, leaveBtn)
  root.appendChild(crew)
  let crewSlot = -1
  startBtn.onclick = () => crewSlot >= 0 && net.start(crewSlot)
  leaveBtn.onclick = () => net.cancel()

  // --- emotes ---
  const emote = el('div', 'hub-emote')
  const fab = el('button', 'fab', '😀')
  const tray = el('div', 'tray')
  EMOTES.forEach((e, i) => {
    const b = el('button', '', e.icon)
    b.title = `${e.label} (${i + 1})`
    b.onclick = () => (controls.emote(i), emote.classList.remove('open'))
    tray.appendChild(b)
  })
  emote.append(tray, fab)
  fab.onclick = () => emote.classList.toggle('open')
  root.appendChild(emote)

  // --- stick (touch) ---
  const stick = el('div', 'hub-stick', '<i></i>')
  root.appendChild(stick)

  // --- departing / offline ---
  const fade = el('div', 'hub-fade')
  const offline = el('div', 'hub-offline', '<div>The hub is out of reach.</div>')
  const retry = el('button', '', 'Try again')
  retry.onclick = () => location.reload()
  const play = el('a', '', 'Play solo')
  play.href = `./index.html${location.search ? `${location.search}&` : '?'}nohub=1`
  offline.append(retry, play)
  document.body.append(fade, offline)

  let toastT = 0
  function notice(text, secs = 3.2) {
    toast.textContent = text
    toast.classList.add('on')
    toastT = secs
  }
  net.on('no', (m) => notice(NOTES[m.why] || 'Not now.'))
  net.on('status', (s) => {
    offline.classList.toggle('on', s === 'lost')
  })

  function update(dt, now) {
    if (toastT > 0 && (toastT -= dt) <= 0) toast.classList.remove('on')
    const st = net.st
    title.querySelector('small').textContent = st.players.size + 1 > 1 ? `${st.players.size + 1} here` : ''
    const slots = st.slots
    let mineChoosing = -1
    let mineOpen = -1
    if (slots)
      slots.forEach((s, i) => {
        if (s.s === 'choosing' && s.l === st.idx) mineChoosing = i
        else if ((s.s === 'open' || s.s === 'departing') && s.m.includes(st.idx)) mineOpen = i
      })
    // picker
    if (mineChoosing >= 0) {
      finishGuide() // they found a platform: the lesson is done
      pickerSlot = mineChoosing
      buildPicker()
      const left = Math.max(0, slots[mineChoosing].d - (now - st.slotsAt))
      barEl.style.transform = `scaleX(${Math.min(1, left / (st.hub?.pickMs || 15000))})`
      picker.querySelector('h2').textContent = `PLATFORM ${mineChoosing + 1}: START A CREW`
    } else pickerSlot = -1
    picker.classList.toggle('on', mineChoosing >= 0)
    // crew chip
    if (mineOpen >= 0) {
      const s = slots[mineOpen]
      crewSlot = mineOpen
      const left = Math.max(0, s.d - (now - st.slotsAt))
      const opened = s.o + (now - st.slotsAt)
      const leader = s.l === st.idx
      const solo = s.n === 1
      const wait = st.hub?.startNowAfterMs || 10000
      if (s.s === 'departing') {
        crewTxt.innerHTML = `<b>All aboard!</b>${routeName(s.r)}`
        startBtn.style.display = 'none'
      } else {
        crewTxt.innerHTML = `<b>${SIZE_NAME[s.n]} ${s.m.length}/${s.n} · ${mmss(left)}</b>${routeName(s.r)}${s.m.length < s.n ? ' · AI crew fills empty seats' : ''}`
        startBtn.style.display = leader && !solo ? '' : 'none'
        const ready = opened >= wait
        startBtn.disabled = !ready
        startBtn.textContent = ready ? 'START NOW' : `START ${Math.ceil((wait - opened) / 1000)}s`
      }
    }
    crew.classList.toggle('on', mineOpen >= 0)
    hint.style.display = mineOpen >= 0 || mineChoosing >= 0 ? 'none' : ''
    root.classList.toggle('busy', mineOpen >= 0 || mineChoosing >= 0)
    root.classList.toggle('inslot', mineOpen >= 0 || mineChoosing >= 0)
    root.classList.toggle('picking', mineChoosing >= 0)
    if (mineOpen < 0) crewSlot = -1
  }

  function departing(text) {
    fade.textContent = text
    fade.classList.add('on')
  }
  return { setGuideSeen, update, notice, departing, stick, hideHint: () => hint.classList.add('off'), root }
}
