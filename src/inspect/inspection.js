import { Vector3 } from 'three'
import { CHARACTER, INSPECTION, STATION, TRAIN } from '../config.js'
import { player } from '../player.js'
import { inputState } from '../input.js'
import { request } from '../audio/music.js'
import { createInspectAudio, voiceRate } from '../audio/inspectAudio.js'
import { vibrate } from '../audio/engineAudio.js'
import { BONE } from '../passengers/look.js'
import { FACE } from '../passengers/faces.js'
import { createArrest } from './arrest.js'
import { createBaggage } from './baggage.js'
import { createNotice } from './notice.js'
import { paintId, paintTicket } from './papers.js'
import { createSharpFace } from './sharpface.js'
import { createInspectUi } from './ui.js'

// Inspection, aimed and hands-on. At a stop the waiting passengers line up at the
// inspection post and step up one at a time. Walk up to the one on the spot: your
// revolver comes out and the crosshair tells you what it is on.
//   - Shoot the hat off (it flips away and lands on the boards): baldness, grey roots,
//     dyed hair show. The gun only knocks hats off; aimed at a person it tips down.
//   - Use (E / USE) what you aim at: their face (where are you headed?), the beard
//     (a tug: a fake one slips), their hands (held out to show), the ticket in their
//     hand (the ticket and ID: the same name?), the bag (opened on the table; aim at a
//     thing in it and Use it to lift it out or turn it over).
//   - Look at their boots; watch their nerves (sweat, glances at the sheriff).
//   - Board, Refuse or Arrest (tap twice). Arrest reveals the truth; the station
//     report at the end tells the rest. A departure timer (60-120 s) runs from arrival.
// No money yet (Phase 9 pays in Wins/money only, never premium currency).

const I = INSPECTION
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const KIND_TEXT = { plain: 'with no disguise', beard: 'wearing a fake beard', hat: 'with a hat over a bald head', dye: 'with dyed hair', patch: 'with an eyepatch on the wrong eye', specs: 'in spectacles', gloves: 'in gloves', preacher: 'dressed as a preacher', doctor: 'dressed as a doctor', lady: 'dressed as a lady', bandana: 'behind a bandana', cane: 'with a cane and a faked limp' }
const RANGE = 6 // m the crosshair reaches
const SPOT_BUSY = new Set(['approach', 'cuff', 'struggle']) // an arrest still on the spot

export function createInspection({ scene, camera, renderer, lighting, canvas, stations, passengers, wanted, hud, particles, quality, train, gun, run, crew = null, sfx: sharedSfx }) {
  const sfx = sharedSfx ?? createInspectAudio()
  const sharp = createSharpFace({ scene, renderer })
  const baggage = createBaggage({ scene, stations, sfx })
  const arrest = createArrest({ scene, passengers, particles, sfx, quality })
  const notice = createNotice({ scene, stations })
  const aim = gun.aim // the shared revolver (combat/gun.js)
  const ui = createInspectUi({
    fire: () => fire(),
    use: () => use(),
    zoom: () => ui.setZoom(aim.toggleAim()),
    reload: () => aim.reload(),
    papers: () => papers(),
    posters: () => posters(),
    board: () => decide('board'),
    refuse: () => decide('refuse'),
    arrest: () => decide('arrest'),
  })

  // --- State ---
  const S = { p: null, armedT: 0, papersFor: null, fx: { stall: -1, beard: -1, ow: -1, hands: -1, hat: -1 }, glanceT: 2, glanceFor: 0, sweatT: 1, avertDir: 1, blend: 0, warnT: 0 }
  let session = null
  const loc = { u: 0, v: 0 }
  const v3 = new Vector3()
  const o = new Vector3()
  const d = new Vector3()
  const c = new Vector3()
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
    disengage(true)
    arrest.flush()
    if (!session.reported) showReport()
  })
  passengers.onLeftBehind((p) => {
    if (session && p.st === session.st) session.tally.leftBehind++
  })

  const waiting = (p) => p.alive && p.st === session?.st && p.space === 'st' && (p.state === 'boardSoon' || p.state === 'iqueue' || p.state === 'atSpot' || p.then === 'iqueue' || (p.state === 'standUp' && p.then === 'iqueue') || (p === S.p && p.state === 'script'))

  function remaining() {
    let n = 0
    for (const p of passengers.pool) if (waiting(p)) n++
    return n
  }

  function timeUp() {
    disengage(true)
    for (const p of passengers.pool) if (waiting(p)) passengers.leftBehind(p)
    passengers.stop.boarding = 0
    hud.banner('Time!', 'The train is due out: no more boarding here', 'bad', 2.4)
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
    if (document.pointerLockElement) document.exitPointerLock?.()
    ui.report(`${session.st.name}: station report`, rows, session.notes, () => {})
  }

  // --- Engaging the passenger on the spot (automatic when you stand in front of them) ---
  function engage(p) {
    passengers.ensureDossier(p)
    S.p = p
    S.armedT = 0
    for (const k in S.fx) S.fx[k] = -1
    S.glanceT = 1 + Math.random() * 2
    S.avertDir = Math.random() < 0.5 ? -1 : 1
    p.focus = true
    passengers.script(p, inspectTick, true)
    sharp.set(p)
    ui.setArmed(false)
    ui.setWho(session ? `Passenger ${session.decided + 1} of ${session.decided + remaining()}` : 'Passenger')
    ui.show(true)
    ui.hideBubble()
    gun.request('inspect', true)
    request('tension', 'inspect', true)
    sfx.play('voice', headPos(p), { rate: voiceRate(p.look), gain: 0.5 })
    p.talkFor = 0.6 // "Afternoon."
  }

  // Stop inspecting. abort: the passenger missed the train.
  function disengage(abort = false) {
    const p = S.p
    if (p?.alive && p.state === 'script') {
      resetPose(p)
      if (abort) passengers.leftBehind(p)
      else passengers.unscript(p) // back on the spot, waiting
    }
    S.p = null
    sharp.set(null)
    if (baggage.isOpen) baggage.close()
    if (ui.papersOpen) ui.papers(false)
    ui.show(false)
    gun.request('inspect', false)
    aim.setAiming(false)
    ui.setZoom(false)
    request('tension', 'inspect', false)
  }

  function resetPose(p) {
    for (const k of ['present', 'hatLift', 'shake', 'nod', 'struggle', 'protest', 'cross']) p.goal[k] = 0
    p.ctlYaw = null
    p.ctlPitch = 0
    p.bagOff = 0
    p.ticketOut = 0
    p.focus = false
  }

  // --- The passenger being inspected (script) ---
  function inspectTick(p, dt) {
    const dd = p.dossier
    // Face the inspector; hold the ticket out.
    stations.toLocal(p.st, player.position.x, player.position.z, loc)
    p.yaw += wrap(Math.atan2(loc.v - p.x, loc.u - p.z) - p.yaw) * Math.min(1, dt * 4)
    p.speed = 0
    p.ticketOut = Math.min(1, p.ticketOut + dt * 3)
    // Nerves: glances at the sheriff, eyes off the inspector, sweat.
    const n = dd.nerves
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
    if (yaw === null && n > 0.55 && Math.sin(p.pose.tick * 0.9 + p.id) > -0.25) {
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
        passengers.bonePos(p, BONE.head, (Math.random() - 0.5) * 0.3, headCy(p) + 0.12, 0.2, v3)
        particles.emit('water', v3.x, v3.y, v3.z, 0, -0.15, 0, 0.12)
      }
    }
    // Reactions.
    const fx = S.fx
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
    if (fx.hands >= 0) {
      fx.hands += dt
      p.goal.present = fx.hands < 4 ? 1 : 0
      if (fx.hands > 4.5) fx.hands = -1
    }
    if (fx.hat >= 0) {
      // Startled by the shot: a jump, hands up to the bare head, then a glare (or a grumble).
      fx.hat += dt
      p.goal.protest = fx.hat < 0.9 ? 0.7 : 0
      p.goal.struggle = fx.hat < 0.25 ? 0.6 : 0
      if (fx.hat > 1.2) fx.hat = -1
    }
  }

  const headCy = (p) => 0.31 * p.look.headScale * CHARACTER.headBig * FACE.shapes[p.look.face.shape][1] * 0.42
  const headPos = (p) => passengers.bonePos(p, BONE.head, 0, headCy(p), 0, v3)

  // --- What the crosshair is on ---
  const hits = []
  const itemTargets = []
  let target = null
  function sphere(kind, x, y, z, r, extra) {
    c.set(x, y, z).sub(o)
    const t = c.dot(d)
    if (t < 0 || t > RANGE) return
    const d2 = c.lengthSq() - t * t
    if (d2 > r * r) return
    hits.push({ kind, t: t - Math.sqrt(r * r - d2), ...extra })
  }
  function boneSphere(p, kind, bone, x, y, z, r) {
    passengers.bonePos(p, bone, x, y, z, v3)
    sphere(kind, v3.x, v3.y, v3.z, r * p.look.scale)
  }
  const LABEL = {
    hat: ['Shoot the hat off', 'fire', null],
    face: ['Ask where they’re headed', 'use', 'ASK'],
    beard: ['Tug the beard', 'use', 'TUG'],
    hands: ['Ask to see their hands', 'use', 'HANDS'],
    ticket: ['Check the ticket and ID', 'use', 'PAPERS'],
    bag: ['Open the bag on the table', 'use', 'BAG'],
    body: ['Not at folks: aim for the hat', 'no', null],
  }
  const LOWER = new Set(['body', 'face', 'hands', 'ticket', 'beard', 'bag'])
  function findTarget() {
    hits.length = 0
    target = null
    const p = S.p
    if (!p?.alive) return
    camera.getWorldPosition(o)
    camera.getWorldDirection(d)
    const dd = p.dossier
    const cy = headCy(p)
    if (p.look.hat !== 'none' && !p.hatOff) boneSphere(p, 'hat', BONE.hat, 0, (p.look.hatY ?? 0.5) + 0.04, 0, 0.21)
    boneSphere(p, 'face', BONE.head, 0, cy - 0.04, 0.06, 0.22)
    if (dd.canBeard) boneSphere(p, 'beard', BONE.head, 0, cy - 0.2, 0.16, 0.13)
    boneSphere(p, 'hands', BONE.handL, 0, -0.08, 0, 0.11)
    boneSphere(p, 'hands', BONE.handR, 0, -0.08, 0, 0.11)
    if (p.ticketOut > 0.5) boneSphere(p, 'ticket', BONE.handL, 0, -0.13, 0.08, 0.1)
    if (dd.bag && !p.bagOff) boneSphere(p, 'bag', BONE.handR, 0, -0.2, 0, 0.2)
    boneSphere(p, 'body', BONE.spine, 0, 0.18, 0, 0.36)
    boneSphere(p, 'body', BONE.hips, 0, -0.1, 0, 0.3)
    boneSphere(p, 'body', BONE.kneeL, 0, -0.1, 0, 0.17)
    boneSphere(p, 'body', BONE.kneeR, 0, -0.1, 0, 0.17)
    itemTargets.length = 0
    for (const t of baggage.targets(itemTargets)) sphere('item', t.x, t.y, t.z, t.r, t)
    let best = null
    let bt = Infinity
    for (const h of hits) {
      // Anything beats the body behind it; the hat beats the head under it; the ticket the hand
      // holding it; things on top in the bag first.
      const tt = h.t + (h.kind === 'body' ? 1 : 0) - (h.kind === 'hat' ? 0.15 : 0) - (h.kind === 'ticket' ? 0.08 : 0) - (h.kind === 'item' ? h.layer * 0.05 : 0)
      if (tt < bt) {
        bt = tt
        best = h
      }
    }
    target = best
  }

  // --- Actions ---
  function fire() {
    if (!S.p) return
    findTarget()
    const tk = target?.kind
    if (tk && tk !== 'hat' && tk !== 'item') {
      // Never at a person: the gun stays down.
      aim.setLowered(true)
      if (S.warnT <= 0) {
        ui.toast('Not at folks! Aim for the hat', 1.2)
        S.warnT = 1.5
      }
      return
    }
    if (tk === 'item') return // not into their luggage either
    if (!aim.fire()) return
    vibrate(18)
    inputState.look.dy -= 7 // a kick of the view
    const p = S.p
    if (tk === 'hat') {
      passengers.bonePos(p, BONE.hat, 0, p.look.hatY ?? 0.5, 0, v3)
      stations.toLocal(p.st, v3.x + d.x, v3.z + d.z, loc)
      const lu = loc.u
      const lv = loc.v
      stations.toLocal(p.st, v3.x, v3.z, loc)
      passengers.shootHat(p, lu - loc.u, lv - loc.v, (q, settled) => {
        if (settled) return
        passengers.worldPos(q, 0, c)
        sfx.play('thwack', c, { gain: 0.4, rate: 0.7 })
      })
      sfx.play('thwack', v3)
      if (Math.random() < 0.6) sfx.play('ricochet', v3)
      for (let i = 0; i < 6; i++) particles.emit('spark', v3.x, v3.y, v3.z, d.x * 2 + (Math.random() - 0.5) * 2, Math.random() * 2, d.z * 2 + (Math.random() - 0.5) * 2, 0.3)
      S.fx.hat = 0
      p.talkFor = 0.9
      const dd = p.dossier
      sfx.play(dd.hatRefuse ? 'grunt_huff' : 'grunt_ow', headPos(p), { rate: voiceRate(p.look) })
      ui.bubble(null, dd.hatRefuse ? `"${pickLine(p, ['Now see here!', 'That was my good hat!', 'You had no call to do that.'])}"` : `"${pickLine(p, ['Whoa! My hat!', 'Hey, easy with that thing!', 'Land sakes!'])}"`, '')
      return
    }
    // A miss: into the boards (or off into the desert).
    const floorY = p.st.y + STATION.platform.top
    if (d.y < -0.02) {
      const t = (floorY - o.y) / d.y
      if (t > 0 && t < 30) {
        c.copy(o).addScaledVector(d, t)
        for (let i = 0; i < 4; i++) particles.emit('spark', c.x, c.y + 0.02, c.z, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 0.3)
        for (let i = 0; i < 3; i++) particles.emit('dust', c.x, c.y + 0.03, c.z, (Math.random() - 0.5) * 0.8, 0.5, (Math.random() - 0.5) * 0.8, 0.5)
        if (Math.random() < 0.5) sfx.play('ricochet', c)
      }
    }
  }

  function use() {
    if (!S.p) return
    findTarget()
    const p = S.p
    const dd = p.dossier
    switch (target?.kind) {
      case 'face':
        return say(p, `"${dd.answer}"`, dd.voice, '"Where are you headed?"')
      case 'beard':
        return beard()
      case 'hands':
        S.fx.hands = 0
        sfx.play('rummage', null, { gain: 0.5 })
        ui.bubble('"Let’s see your hands."', pickLine(p, ['"Sure thing."', '"Here."', '"What for?"']), '')
        return
      case 'ticket':
        return papers()
      case 'bag':
        p.bagOff = 1
        baggage.open(p)
        ui.bubble('"Open your bag on the table."', pickLine(p, ['"It’s just my things."', '"Go ahead."', '"Must you?"']), '')
        return
      case 'item':
        baggage.use(target.slot)
        ui.bubble(null, target.label, '')
        return
      default:
        sfx.play('click', null)
    }
  }

  function papers() {
    const p = S.p
    if (ui.papersOpen) {
      ui.papers(false)
      sfx.play('paper_close', null)
      return
    }
    if (!p) return
    if (S.papersFor !== p) {
      S.papersFor = p
      paintTicket(ui.papersCanvases.ticket, p.dossier.ticket, p.look.seed)
      paintId(ui.papersCanvases.id, p.dossier.id, p.look.seed)
    }
    if (document.pointerLockElement) document.exitPointerLock?.()
    ui.papers(true)
    sfx.play('paper_open', null)
  }

  function say(p, line, voice, q = null) {
    ui.bubble(q, line, voice ? `(in ${voice})` : '')
    sfx.play('voice', headPos(p), { rate: voiceRate(p.look) })
    p.talkFor = Math.min(2.4, 0.5 + line.length * 0.035)
  }

  function beard() {
    const p = S.p
    vibrate(15)
    if (p.look.disguise?.kind === 'beard') {
      if (p.beardSlip > 0.5) return
      S.fx.beard = 0
      sfx.play('rip', headPos(p))
      sfx.play('grunt_effort', headPos(p), { rate: voiceRate(p.look) })
      S.fx.stall = 0
      ui.bubble(null, `"${pickLine(p, ['Ah. That’s… a new look I’m trying.', 'Spirit gum ain’t what it was.', 'Now see here…'])}"`, '')
      p.talkFor = 1.2
    } else {
      S.fx.ow = 0
      sfx.play('grunt_ow', headPos(p), { rate: voiceRate(p.look) })
      ui.bubble(null, `"${pickLine(p, ['Ow! It’s real, mister!', 'Hey! That’s attached!', 'Ow! Grew it myself!'])}"`, '')
      p.talkFor = 0.9
    }
  }

  function posters() {
    if (!S.p) return
    ui.press('posters')
    if (document.pointerLockElement) document.exitPointerLock?.()
    wanted.open()
  }

  const pickLine = (p, list) => list[(p.look.seed >> 3) % list.length]

  // --- Decisions ---
  // In a crew the FIRST decision on a passenger wins and nobody can reverse it: the room (crewSim `decide`) accepts one per
  // passenger and every screen, the decider's included, plays it from the `decision` event (crewDecision below).
  const pendingDecisions = new Map() // cid -> timer: a decision sent and not yet answered
  function decide(kind) {
    const p = S.p
    if (!p) return
    if (kind === 'arrest' && S.armedT <= 0) {
      S.armedT = I.arrestConfirm
      ui.setArmed(true)
      ui.press('arrest')
      sfx.play('click', null)
      return
    }
    ui.press(kind)
    if (crew) {
      const cid = p.look.cid
      if (!(cid >= 0)) return
      crew.cmd({ c: 'decide', id: cid, how: kind })
      S.p = null // let go; the passenger waits where they stand until the room answers
      disengage()
      resetPose(p)
      clearTimeout(pendingDecisions.get(cid))
      pendingDecisions.set(cid, setTimeout(() => (pendingDecisions.delete(cid), p.alive && p.state === 'script' && passengers.unscript(p)), 3000)) // no answer: back in line
      return
    }
    if (session) session.decided++
    perform(p, kind, true)
  }
  // The room's verdict on a passenger, for every seat. `mine` = this seat decided first (only it books the money).
  function crewDecision(ev, mine) {
    clearTimeout(pendingDecisions.get(ev.id))
    pendingDecisions.delete(ev.id)
    const p = passengers.byCid(ev.id)
    if (!p) return
    if (!mine && S.p === p) ui.toast('A crew mate already decided')
    perform(p, ev.how, mine)
  }
  function perform(p, kind, mine) {
    const outlaw = !!p.look.outlaw
    const t = session?.tally
    const name = p.dossier.name
    // Let go of the passenger first (disengage on its own would put them back in line).
    if (S.p === p) {
      S.p = null
      disengage()
    }
    resetPose(p)
    const hatBack = (q, at) => {
      if (q.hatOff && at) {
        sfx.play('whoosh', headPos(q))
        passengers.hatOn(q) // dusted off and put back on
      }
    }
    if (kind === 'board') {
      if (t) outlaw ? t.letThrough++ : t.honestBoarded++
      if (outlaw && session) session.notes.push(`${p.look.outlaw.name} boarded as "${name}", ${KIND_TEXT[p.look.outlaw.kind]}.`)
      if (outlaw) p.letThrough = true // Phase 7: reveals themselves 1-3 minutes after departure (bandits/reveal.js)
      ui.stamp('BOARD', 'good')
      sfx.play('stamp', null)
      sfx.play('chime', null)
      ui.toast(`${name} boards`)
      p.goal.nod = 1
      let tt = 0
      passengers.script(p, (q, dt) => {
        tt += dt
        hatBack(q, tt > 0.35)
        if (tt > 0.8) {
          q.goal.nod = 0
          passengers.board(q)
        }
      }, true)
    } else if (kind === 'refuse') {
      if (t) outlaw ? t.outlawRefused++ : t.honestRefused++
      ui.stamp('REFUSED', 'meh')
      sfx.play('stamp', null)
      ui.toast(`${name} is refused`)
      p.goal.cross = 1
      p.goal.shake = 1
      p.talkFor = 0.8
      sfx.play('grunt_huff', headPos(p), { rate: voiceRate(p.look) })
      let tt = 0
      passengers.script(p, (q, dt) => {
        tt += dt
        hatBack(q, tt > 0.5)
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
      arrest.arrest(p, !outlaw, voiceRate(p.look), {
        onCuffed: () => {
          if (outlaw) {
            hud.banner('Outlaw caught!', `${p.look.outlaw.name}, wanted for ${p.look.outlaw.crime.toLowerCase()}`, 'good', 3)
            wanted.markCaught(p.look)
            if (mine) run?.bounty(p.look, headPos(p)) // the poster's bounty into the cash box (Phase 9); in a crew only the seat that decided books it
            sfx.play('chime', null)
          } else {
            const fine = mine ? run?.wrongArrest(headPos(p)) ?? 0 : 0
            hud.banner('Wrong arrest!', fine ? `${name} was an honest traveller. Fined $${fine}` : `${name} was an honest traveller`, 'bad', 3)
          }
        },
      })
    }
  }

  // --- Keys and buttons while engaged (before the game and the portal menu see them) ---
  const KEYMAP = { KeyE: use, KeyQ: () => aim.reload(), KeyB: () => decide('board'), KeyN: () => decide('refuse'), KeyM: () => decide('arrest'), KeyG: posters }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!S.p || wanted.isOpen) return
      if (ui.papersOpen) {
        if (e.code === 'Escape' || e.code === 'KeyE' || e.code === 'KeyQ') {
          e.preventDefault()
          e.stopImmediatePropagation()
          if (!e.repeat) papers()
        }
        return
      }
      const fn = KEYMAP[e.code]
      if (!fn) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) fn()
    },
    true,
  )
  // Mouse: the left button fires (with the cursor captured), the right button aims.
  window.addEventListener('pointerdown', (e) => {
    if (!S.p || e.pointerType !== 'mouse') return
    if (e.button === 0 && document.pointerLockElement === canvas) fire()
    else if (e.button === 2 && (e.target === canvas || document.pointerLockElement === canvas)) aim.setAiming(true)
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse' && e.button === 2) aim.setAiming(false)
  })

  // --- Per frame (after passengers.update) ---
  let near = false
  function update(dt) {
    notice.update()
    arrest.update(dt)
    baggage.update(dt)
    sharp.sync()
    ui.update(dt, I.report.seconds)
    if (S.armedT > 0 && (S.armedT -= dt) <= 0) ui.setArmed(false)
    if (S.warnT > 0) S.warnT -= dt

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
      if (left === 0 && !arrest.busy && !S.p && reportDelay < 0) reportDelay = 1.2
    } else ui.timer(null)
    if (reportDelay >= 0 && (reportDelay -= dt) < 0) showReport()

    // Who is in front of you: the passenger on the spot, while you stand within reach.
    near = false
    const st = stations.current
    const front = S.p ?? passengers.front
    if (!player.riding && front?.alive && front.st === st) {
      stations.toLocal(st, player.position.x, player.position.z, loc)
      const onPlatform = Math.abs(player.position.y - (st.y + STATION.platform.top)) < 0.6
      near = onPlatform && Math.hypot(loc.u - I.spot.u, loc.v - I.spot.v) < I.reach
    }
    if (front && !S.p) sharp.prepare(front) // painted and uploaded ahead of time
    const spotBusy = arrest.busy && SPOT_BUSY.has(arrest.phase)
    const want = near && !ui.reportOpen && !spotBusy ? front : null
    if (want !== S.p) {
      if (S.p) disengage()
      if (want && want.state === 'atSpot') engage(want)
    }
    S.blend = Math.max(0, Math.min(1, S.blend + (S.p ? dt : -dt) * 3))

    // The crosshair.
    if (S.p) {
      findTarget()
      const L = target ? (target.kind === 'item' ? [target.label, 'use', 'LIFT'] : LABEL[target.kind]) : null
      ui.target(L ? L[0] : null, L ? L[1] : null, L ? L[2] : null)
      aim.setLowered(!!target && LOWER.has(target.kind))
      ui.setAmmo(aim.ammo, aim.reloading)
    }
  }

  // After the first-person camera: the revolver and its aim zoom (now combat/gun.js, main.js).
  function afterCamera() {}

  // At night the inspection is lit as if by the inspector's lantern.
  let baseExposure = renderer.toneMappingExposure
  let setExposure = -1
  // minFill: a floor on the warm fill from elsewhere (the Low preset's train interior, main.js); only the inspection's own
  // share drives the exposure boost.
  function light(night, minFill = 0) {
    if (renderer.toneMappingExposure !== setExposure) baseExposure = renderer.toneMappingExposure
    const k0 = S.blend * night
    const k = k0 * k0 * (3 - 2 * k0)
    lighting?.setFill(Math.max(k, minFill))
    const want = baseExposure * (1 + I.camera.nightBoost * k)
    if (want !== renderer.toneMappingExposure) renderer.toneMappingExposure = want
    setExposure = renderer.toneMappingExposure
  }

  return {
    update,
    afterCamera,
    light,
    get near() {
      return near
    },
    get engaged() {
      return !!S.p
    },
    // The passenger at the table now, or null (the tutorial points at the outlaw after a wrong guess or two).
    get current() {
      return S.p
    },
    get session() {
      return session
    },
    // Dev: put the train at the current station's stop mark.
    arriveNow() {
      const st = stations.current
      train.state.s = st.s0 + TRAIN.cab.z
      train.state.speed = 0
      return st.name
    },
    // Dev: act from the console, and what the crosshair is on.
    dev: {
      fire,
      use,
      decide,
      aim,
      get target() {
        return target?.kind ?? null
      },
    },
    // Dev: every waiting passenger's secrets.
    dossiers() {
      return passengers.pool
        .filter((p) => p.alive && p.dossier && p.st === stations.current)
        .map((p) => ({ name: p.dossier.name, outlaw: p.look.outlaw ? `${p.look.outlaw.name} (${p.look.outlaw.kind})` : null, state: p.state, forged: p.dossier.forged, bad: p.dossier.bad, flag: p.dossier.flag, nerves: +p.dossier.nerves.toFixed(2), answer: p.dossier.answer }))
    },
    crewDecision,
    ui,
    arrest, // Phase 7: outlaws beaten aboard are cuffed at the next stop
  }
}
