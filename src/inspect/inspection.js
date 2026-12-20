import { Vector3 } from 'three'
import { INSPECTION, STATION, TRAIN } from '../config.js'
import { player } from '../player.js'
import { inputState, releaseKeys } from '../input.js'
import { request } from '../audio/music.js'
import { createInspectAudio, voiceRate } from '../audio/inspectAudio.js'
import { vibrate } from '../audio/engineAudio.js'
import { BONE } from '../passengers/look.js'
import { createArrest } from './arrest.js'
import { createBaggage } from './baggage.js'
import { createCloseup } from './closeup.js'
import { createNotice } from './notice.js'
import { paintId, paintTicket } from './papers.js'
import { createInspectUi } from './ui.js'

// Inspection (Phase 6). At a stop, the waiting passengers line up at the inspection
// post and step up to the spot one at a time. Walk up and press E (touch: INSPECT):
// the view eases into a close-up and the panel opens. Look at the face, the hands
// and the boots; read the papers against the railway notice; ask where they are
// headed; ask for the hat off; tug the beard; search the bag; check the posters.
// Then Board, Refuse or Arrest. A departure timer (60-120 s) runs from arrival;
// whoever is still waiting when it ends is left behind. Each decision is shown
// at once (Arrest reveals the truth; Board and Refuse only confirm), and the station
// report at the end tells everything: honest boarded, outlaws caught, wrong
// arrests, outlaws let through. No money yet (Phase 9 pays in Wins/money only).

const I = INSPECTION
const PROMPT = 'Press <kbd>E</kbd> to inspect the passenger'
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const KIND_TEXT = { plain: 'with no disguise', beard: 'wearing a fake beard', hat: 'with a hat over a bald head', dye: 'with dyed hair', patch: 'with an eyepatch on the wrong eye', specs: 'in spectacles', gloves: 'in gloves', preacher: 'dressed as a preacher', doctor: 'dressed as a doctor', lady: 'dressed as a lady', bandana: 'behind a bandana', cane: 'with a cane and a faked limp' }

export function createInspection({ scene, camera, renderer, lighting, canvas, stations, passengers, wanted, hud, particles, quality, train }) {
  const sfx = createInspectAudio()
  const closeup = createCloseup({ scene, camera, renderer, passengers, stations })
  const baggage = createBaggage({ scene, stations, sfx })
  const arrest = createArrest({ scene, passengers, particles, sfx, quality })
  const notice = createNotice({ scene, stations, stamp: passengers.lineStamp })
  const ui = createInspectUi({
    face: () => view('face'),
    hands: () => view('hands'),
    boots: () => view('boots'),
    papers: () => papers(),
    ask: () => ask(),
    hat: () => hat(),
    beard: () => beard(),
    bag: () => bag(),
    posters: () => posters(),
    board: () => decide('board'),
    refuse: () => decide('refuse'),
    arrest: () => decide('arrest'),
    back: () => stepBack(),
  })
  ui.paintLineStamp(passengers.lineStamp)

  // --- State ---
  const S = { on: false, p: null, view: 'face', armedT: 0, chain: false, hatAsks: 0, papersFor: null, busy: 0, fx: { hat: -1, stall: -1, beard: -1, ow: -1 }, glanceT: 2, glanceFor: 0, sweatT: 1, avertDir: 1 }
  let session = null
  const loc = { u: 0, v: 0 }
  const v3 = new Vector3()
  let near = false
  let reportDelay = -1

  // --- A stop: the timer and the tally ---
  stations.onArrive((st) => {
    const n = passengers.stop.boarding
    if (n <= 0) return
    session = {
      st,
      time: Math.min(I.timer.max, I.timer.base + I.timer.per * n),
      tally: { honestBoarded: 0, caught: 0, wrongArrest: 0, letThrough: 0, honestRefused: 0, outlawRefused: 0, leftBehind: 0 },
      notes: [],
      decided: 0,
      reported: false,
      lastTick: 99,
    }
    reportDelay = -1
  })
  stations.onDepart(() => {
    if (!session) return
    if (S.on) end(true)
    arrest.flush()
    if (!session.reported) showReport()
  })
  passengers.onLeftBehind((p) => {
    if (session && p.st === session.st) session.tally.leftBehind++
  })

  function timeUp() {
    // Everyone still waiting misses the train.
    if (S.on) end(true)
    for (const p of passengers.pool) if (waiting(p)) passengers.leftBehind(p)
    passengers.stop.boarding = 0
    hud.banner('Time!', 'The train is due out: no more boarding here', 'bad', 2.4)
  }

  const waiting = (p) => p.alive && p.st === session?.st && p.space === 'st' && (p.state === 'boardSoon' || p.state === 'iqueue' || p.state === 'atSpot' || p.then === 'iqueue' || (p.state === 'standUp' && p.then === 'iqueue'))

  function remaining() {
    let n = 0
    for (const p of passengers.pool) if (waiting(p)) n++
    return n + (S.on ? 1 : 0)
  }

  function showReport() {
    if (!session || session.reported) return
    session.reported = true
    const t = session.tally
    const rows = [
      ['Honest passengers boarded', t.honestBoarded, 'good'],
      ['Outlaws caught', t.caught, 'good'],
      ['Wrong arrests', t.wrongArrest, t.wrongArrest ? 'bad' : ''],
      ['Outlaws let through', t.letThrough, t.letThrough ? 'bad' : ''],
      ['Honest passengers refused', t.honestRefused, ''],
      ['Outlaws refused', t.outlawRefused, ''],
      ['Left behind', t.leftBehind, ''],
    ]
    sfx.play('stamp', null)
    ui.report(`${session.st.name}: station report`, rows, session.notes, () => {})
  }

  // --- Starting and ending an inspection ---
  function start() {
    const p = passengers.front
    if (!p || S.on || arrestBusyOnSpot()) return
    passengers.ensureDossier(p)
    S.on = true
    S.p = p
    S.view = 'face'
    S.hatAsks = 0
    S.armedT = 0
    S.fx.hat = S.fx.stall = S.fx.beard = S.fx.ow = -1
    S.glanceT = 1 + Math.random() * 2
    S.avertDir = Math.random() < 0.5 ? -1 : 1
    p.focus = true
    passengers.script(p, inspectTick, true)
    closeup.open(p, 'face')
    releaseKeys()
    inputState.noLock = true
    if (document.pointerLockElement) document.exitPointerLock?.()
    const d = p.dossier
    ui.setChecks(d.canHat, d.canBeard, !!d.bag)
    ui.setView('face')
    ui.setArmed(false)
    ui.setWho(session ? `Passenger ${session.decided + 1} of ${session.decided + remaining()}` : 'Passenger')
    ui.show(true)
    ui.hideBubble()
    hud.setInspect(null)
    request('tension', 'inspect', true)
    sfx.play('voice', headPos(p), { rate: voiceRate(p.look), gain: 0.5 })
    p.talkFor = 0.6 // "Afternoon."
  }

  // Leaves the inspection view. keepScript: the passenger is handed to another script.
  function end(abort = false) {
    const p = S.p
    if (abort && p?.alive && p.state === 'script') passengers.leftBehind(p)
    if (p) resetPose(p)
    S.on = false
    S.p = null
    if (baggage.isOpen) baggage.close()
    baggage.hide()
    if (ui.papersOpen) ui.papers(false)
    if (wanted.isOpen) wanted.close()
    closeup.close()
    ui.show(false)
    inputState.noLock = false
    request('tension', 'inspect', false)
  }

  function resetPose(p) {
    for (const k of ['present', 'hatLift', 'shake', 'nod', 'struggle', 'protest', 'cross']) p.goal[k] = 0
    p.pose.hatHand = 0
    p.ctlYaw = null
    p.ctlPitch = 0
    p.bagOff = 0
  }

  function stepBack() {
    if (!S.on) return
    const p = S.p
    S.chain = false
    end()
    if (p?.alive) {
      p.focus = false
      passengers.unscript(p)
    }
  }

  const arrestBusyOnSpot = () => arrest.busy && arrest.phase !== 'drag' && arrest.phase !== 'return'

  // --- The passenger under inspection (script) ---
  function inspectTick(p, dt) {
    const d = p.dossier
    // Face the inspector.
    stations.toLocal(p.st, player.position.x, player.position.z, loc)
    const toward = Math.atan2(loc.v - p.x, loc.u - p.z)
    p.yaw += wrap(toward - p.yaw) * Math.min(1, dt * 4)
    p.speed = 0
    // Nerves: glances at the sheriff, eyes off the inspector, sweat.
    const n = d.nerves
    const sh = p.st.sheriff
    let yaw = null
    let pitch = 0
    if (n > 0.4 && sh?.alive) {
      S.glanceT -= dt
      if (S.glanceT <= 0) {
        S.glanceT = (I.nerves.glance[0] + Math.random() * (I.nerves.glance[1] - I.nerves.glance[0])) / n
        S.glanceFor = I.nerves.glanceFor
      }
      if (S.glanceFor > 0) {
        S.glanceFor -= dt
        yaw = clamp(wrap(Math.atan2(sh.x - p.x, sh.z - p.z) - p.yaw), -1.1, 1.1)
      }
    }
    if (yaw === null && n > 0.55 && S.view === 'face' && Math.sin(p.pose.tick * 0.9 + p.id) > -0.25) {
      yaw = S.avertDir * I.nerves.avert * n
      pitch = 0.1 * n
    }
    if (S.fx.stall >= 0) yaw = S.avertDir * 0.5
    p.ctlYaw = yaw
    p.ctlPitch = pitch
    if (n > I.nerves.sweat && quality() > 0.05) {
      S.sweatT -= dt
      if (S.sweatT <= 0) {
        S.sweatT = I.nerves.sweatEvery[0] + Math.random() * (I.nerves.sweatEvery[1] - I.nerves.sweatEvery[0])
        passengers.bonePos(p, BONE.head, (Math.random() - 0.5) * 0.18, 0.27, 0.13, v3)
        particles.emit('water', v3.x, v3.y, v3.z, 0, -0.15, 0, 0.12)
      }
    }
    // Reactions.
    const fx = S.fx
    if (fx.hat >= 0) {
      fx.hat += dt
      p.goal.hatLift = fx.hat < 0.32 ? 1 : 0
      if (fx.hat >= 0.32 && !p.pose.hatHand) {
        p.pose.hatHand = 1
        sfx.play('whoosh', headPos(p))
      }
      if (fx.hat > 1) fx.hat = -1
    }
    if (fx.stall >= 0) {
      fx.stall += dt
      p.goal.shake = fx.stall < 1.1 ? 1 : 0
      if (fx.stall > 1.3) fx.stall = -1
    }
    if (fx.beard >= 0) {
      fx.beard += dt
      p.beardSlip = Math.min(1, fx.beard / 0.15)
      if (fx.beard > 0.2) fx.beard = -1
    }
    if (fx.ow >= 0) {
      fx.ow += dt
      p.goal.struggle = fx.ow < 0.3 ? 0.5 : 0
      if (fx.ow > 0.6) fx.ow = -1
    }
  }

  const headPos = (p) => passengers.bonePos(p, BONE.head, 0, 0.13, 0, v3)

  // --- Checks ---
  function view(v) {
    if (!S.on) return
    ui.press(v)
    S.view = v
    ui.setView(v)
    closeup.view(v)
    const p = S.p
    p.goal.present = v === 'hands' ? 1 : 0
    sfx.play('click', null)
    if (v === 'hands') sfx.play('rummage', null, { gain: 0.5 }) // sleeves pulled back
  }

  function papers() {
    if (!S.on) return
    ui.press('papers')
    const p = S.p
    if (ui.papersOpen) {
      ui.papers(false)
      sfx.play('paper_close', null)
      return
    }
    if (S.papersFor !== p) {
      S.papersFor = p
      paintTicket(ui.papersCanvases.ticket, p.dossier.ticket, p.look.seed)
      paintId(ui.papersCanvases.id, p.dossier.id, p.look.seed)
    }
    ui.papers(true)
    sfx.play('paper_open', null)
  }

  function say(p, line, voice, q = null) {
    ui.bubble(q, line, voice ? `(in ${voice})` : '')
    sfx.play('voice', headPos(p), { rate: voiceRate(p.look) })
    p.talkFor = Math.min(2.4, 0.5 + line.length * 0.035)
  }

  function ask() {
    if (!S.on) return
    ui.press('ask')
    const p = S.p
    const d = p.dossier
    say(p, `"${d.answer}"`, d.voice, '"Where are you headed?"')
  }

  function hat() {
    if (!S.on) return
    const p = S.p
    const d = p.dossier
    if (!d.canHat || p.pose.hatHand) return
    ui.press('hat')
    S.hatAsks++
    if (d.hatRefuse && S.hatAsks === 1) {
      S.fx.stall = 0
      say(p, `"${pickLine(p, ['Ain\'t proper to bare my head, sir.', 'Rather not. Sun\'s fierce.', 'Is that... necessary?'])}"`, d.voice, '"Hat off, please."')
      sfx.play('grunt_huff', headPos(p), { rate: voiceRate(p.look), gain: 0.6 })
      return
    }
    S.fx.hat = 0
    if (d.hatRefuse) say(p, '"...Fine."', d.voice, '"Hat off. Now."')
    else ui.bubble('"Hat off, please."', pickLine(p, ['"Certainly."', '"Of course, sir."', '"There you go."']), '')
  }

  function beard() {
    if (!S.on) return
    const p = S.p
    const d = p.dossier
    if (!d.canBeard) return
    ui.press('beard')
    vibrate(15)
    if (p.look.disguise?.kind === 'beard') {
      if (p.beardSlip > 0.5) return
      S.fx.beard = 0
      sfx.play('rip', headPos(p))
      sfx.play('grunt_effort', headPos(p), { rate: voiceRate(p.look) })
      S.fx.stall = 0
      ui.bubble(null, `"${pickLine(p, ['Ah. That\'s... a new look I\'m trying.', 'Spirit gum ain\'t what it was.', 'Now see here...'])}"`, '')
      p.talkFor = 1.2
    } else {
      S.fx.ow = 0
      sfx.play('grunt_ow', headPos(p), { rate: voiceRate(p.look) })
      ui.bubble(null, `"${pickLine(p, ['Ow! It\'s real, mister!', 'Hey! That\'s attached!', 'Ow! Grew it myself!'])}"`, '')
      p.talkFor = 0.9
    }
  }

  function bag() {
    if (!S.on) return
    const p = S.p
    if (!p.dossier.bag || baggage.isOpen) return
    ui.press('bag')
    p.bagOff = 1
    p.goal.present = 0
    S.view = 'bag'
    closeup.view('bag')
    ui.show(false)
    document.body.classList.add('inspecting')
    baggage.open(p, () => {
      if (!S.on) return
      ui.show(true)
      view('face')
    })
  }

  function posters() {
    if (!S.on) return
    ui.press('posters')
    wanted.open()
  }

  const pickLine = (p, list) => list[(p.look.seed >> 3) % list.length]

  // --- Decisions ---
  function decide(kind) {
    if (!S.on) return
    const p = S.p
    const outlaw = !!p.look.outlaw
    if (kind === 'arrest' && S.armedT <= 0) {
      S.armedT = I.arrestConfirm
      ui.setArmed(true)
      ui.press('arrest')
      sfx.play('click', null)
      return
    }
    ui.press(kind)
    const t = session?.tally
    if (session) session.decided++
    const name = p.dossier.name
    S.chain = true
    if (kind === 'board') {
      if (t) outlaw ? t.letThrough++ : t.honestBoarded++
      if (outlaw && session) session.notes.push(`${p.look.outlaw.name} boarded as "${name}", ${KIND_TEXT[p.look.outlaw.kind]}.`)
      ui.stamp('BOARD', 'good')
      sfx.play('stamp', null)
      sfx.play('chime', null)
      ui.toast(`${name} boards`)
      end()
      p.goal.nod = 1
      let tt = 0
      passengers.script(p, (q, dt) => {
        tt += dt
        if (tt > 0.7) {
          q.goal.nod = 0
          passengers.board(q)
        }
      }, true)
    } else if (kind === 'refuse') {
      if (t) outlaw ? t.outlawRefused++ : t.honestRefused++
      ui.stamp('REFUSED', 'meh')
      sfx.play('stamp', null)
      ui.toast(`${name} is refused`)
      end()
      p.goal.cross = 1
      p.goal.shake = 1
      p.talkFor = 0.8
      sfx.play('grunt_huff', headPos(p), { rate: voiceRate(p.look) })
      let tt = 0
      passengers.script(p, (q, dt) => {
        tt += dt
        if (tt > 0.7) q.goal.shake = 0
        if (tt > 1.4) {
          q.goal.cross = 0
          passengers.leave(q)
        }
      }, true)
    } else {
      // Arrest: the truth comes out as the cuffs close.
      if (t) outlaw ? t.caught++ : t.wrongArrest++
      if (session) session.notes.push(outlaw ? `Caught ${p.look.outlaw.name} (${p.look.outlaw.crime.toLowerCase()}), ${KIND_TEXT[p.look.outlaw.kind]}.` : `${name} was an honest traveller.`)
      ui.stamp('ARREST', 'bad')
      sfx.play('stamp', null)
      vibrate([20, 40, 30])
      const sh = p.st?.sheriff
      closeup.setSheriff(sh)
      closeup.view('wide')
      ui.show(false)
      document.body.classList.add('inspecting')
      S.on = false
      S.p = null
      if (ui.papersOpen) ui.papers(false)
      resetPose(p)
      p.hiHead = false
      let done = false
      const finish = () => {
        if (done) return
        done = true
        closeup.close()
        document.body.classList.remove('inspecting')
        inputState.noLock = false
        request('tension', 'inspect', false)
      }
      arrest.arrest(p, !outlaw, voiceRate(p.look), {
        onCuffed: () => {
          if (outlaw) {
            hud.banner('Outlaw caught!', `${p.look.outlaw.name}, wanted for ${p.look.outlaw.crime.toLowerCase()}`, 'good', 3)
            wanted.markCaught(p.look)
            sfx.play('chime', null)
          } else hud.banner('Wrong arrest!', `${name} was an honest traveller`, 'bad', 3)
        },
        onDragged: finish,
      })
    }
  }

  // --- Keys while inspecting (before the game and the portal menu see them) ---
  const KEYMAP = { Digit1: () => view('face'), Digit2: () => view('hands'), Digit3: () => view('boots'), KeyQ: papers, KeyW: ask, KeyE: hat, KeyR: beard, KeyT: bag, KeyG: posters, KeyB: () => decide('board'), KeyN: () => decide('refuse'), KeyM: () => decide('arrest') }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!S.on && !closeup.active) return
      if (wanted.isOpen) return // the poster view has its own keys
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat || !S.on) return
      if (baggage.isOpen) {
        if (e.code === 'Escape' || e.code === 'KeyT') baggage.close()
        return
      }
      if (ui.papersOpen) {
        if (e.code === 'Escape' || e.code === 'KeyQ') papers()
        return
      }
      if (e.code === 'Escape') return stepBack()
      KEYMAP[e.code]?.()
    },
    true,
  )
  // Drag to look around the subject a little.
  const drag = { id: -1, x: 0, y: 0 }
  canvas.addEventListener('pointerdown', (e) => {
    if (!S.on) return
    drag.id = e.pointerId
    drag.x = e.clientX
    drag.y = e.clientY
  })
  window.addEventListener('pointermove', (e) => {
    if (!S.on || e.pointerId !== drag.id) return
    closeup.look(-(e.clientX - drag.x) * 0.005, (e.clientY - drag.y) * 0.004)
    drag.x = e.clientX
    drag.y = e.clientY
  })
  window.addEventListener('pointerup', (e) => e.pointerId === drag.id && (drag.id = -1))

  // --- Per frame (after passengers.update) ---
  function update(dt) {
    notice.update()
    arrest.update(dt)
    baggage.update(dt)
    closeup.sync()
    ui.update(dt, I.report.seconds)
    if (S.armedT > 0 && (S.armedT -= dt) <= 0) ui.setArmed(false)

    // Timer and tally.
    if (session && !session.reported) {
      session.time -= dt
      const left = remaining()
      const warn = session.time < I.timer.warn
      if (warn && Math.ceil(session.time) < session.lastTick && session.time > 0) {
        session.lastTick = Math.ceil(session.time)
        sfx.play('tick', null)
      }
      ui.timer(Math.max(0, session.time), left, warn && left > 0)
      if (session.time <= 0 && left > 0 && !session.timeUp) {
        session.timeUp = true
        timeUp()
      }
      if (left === 0 && !arrest.busy && !S.on && reportDelay < 0) reportDelay = 1.2
    } else ui.timer(null)
    if (reportDelay >= 0 && (reportDelay -= dt) < 0) showReport()

    // Who may be inspected, and the prompt.
    near = false
    const st = stations.current
    const front = passengers.front
    if (!S.on && !player.riding && front && front.st === st && !arrestBusyOnSpot()) {
      stations.toLocal(st, player.position.x, player.position.z, loc)
      const onPlatform = Math.abs(player.position.y - (st.y + STATION.platform.top)) < 0.6
      near = onPlatform && Math.hypot(loc.u - I.spot.u, loc.v - I.spot.v) < I.reach
    }
    if (front && !S.on && !closeup.active) closeup.prepare(front) // sharp face painted and uploaded ahead of the tap (once per passenger)
    const show = near && !wanted.isOpen && !ui.reportOpen
    hud.setInspect(show ? PROMPT : null, 'INSPECT')
    if (show && S.chain && !closeup.active) start()
    if (!near && !S.on) S.chain = false
  }

  // After the first-person camera: the close-up takes over the view.
  function afterCamera(dt) {
    closeup.update(dt, ui.inset)
  }

  // At night the close-up is lit as if by the inspector's lantern: exposure up with the dark.
  let baseExposure = renderer.toneMappingExposure
  let setExposure = -1
  function light(night) {
    // lighting.js sets the exposure only while day turns to night: anything not ours is the new base.
    if (renderer.toneMappingExposure !== setExposure) baseExposure = renderer.toneMappingExposure
    const k0 = closeup.blend * night
    const k = k0 * k0 * (3 - 2 * k0)
    lighting?.setFill(k)
    const want = baseExposure * (1 + I.camera.nightBoost * k)
    if (want !== renderer.toneMappingExposure) renderer.toneMappingExposure = want
    setExposure = renderer.toneMappingExposure
  }

  return {
    update,
    afterCamera,
    light,
    start: () => near && start(),
    get near() {
      return near
    },
    get active() {
      return S.on || closeup.active
    },
    get inspecting() {
      return S.on
    },
    // Dev: put the train at the current station's stop mark, and the player at the post.
    arriveNow() {
      const st = stations.current
      train.state.s = st.s0 + TRAIN.cab.z
      train.state.speed = 0
      return st.name
    },
    get session() {
      return session
    },
    // Dev: every waiting passenger's secrets.
    dossiers() {
      return passengers.pool
        .filter((p) => p.alive && p.dossier && p.st === stations.current)
        .map((p) => ({ name: p.dossier.name, outlaw: p.look.outlaw ? `${p.look.outlaw.name} (${p.look.outlaw.kind})` : null, state: p.state, forged: p.dossier.forged, bad: p.dossier.bad, flag: p.dossier.flag, nerves: +p.dossier.nerves.toFixed(2), answer: p.dossier.answer }))
    },
    ui,
    closeup,
  }
}
