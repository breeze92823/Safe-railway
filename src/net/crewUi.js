// The Crew button and panel (Phase 13d). Built once; afterwards only text that changed is written.
//
//   chip   CREW (solo, at the depot or the payout screen) / CREW 2/3 (in a crew, always): opens the panel
//   panel  solo:    START A CREW, JOIN with a code, or a friend's invite waiting for you
//          crew:    the room code (copy), who is aboard, LEAVE CREW
//          never:   a guest (crews need an account: payouts go to it), or a player still in Old Gus's lesson
//
// Starting or joining reloads the page into crew mode (the train is driven by the server from the first frame, so
// there is nothing half-way to switch); leaving reloads back to solo. The tutorial stays solo: an invite that
// arrives during it waits here as a JOIN button until the lesson is done or skipped.

function el(tag, cls, parent, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  parent?.appendChild(e)
  return e
}
const press = (b, fn) => {
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  b.addEventListener('pointerup', (e) => {
    e.preventDefault()
    e.stopPropagation()
    fn()
  })
}

export function createCrewUi({ net, run, saves, bloxity, pendingRoom = '' }) {
  const host = document.querySelector('.hud') ?? document.body
  const chip = el('button', 'run-btn loan crew-chip hidden', host.querySelector('.hud-chips') ?? host, 'CREW')
  chip.type = 'button'

  const shade = el('div', 'crew-shade hidden', document.body)
  const card = el('div', 'crew-card', shade)
  el('h2', '', card, 'Crew run')
  const lead = el('p', 'crew-lead', card, '')
  const body = el('div', 'crew-body', card)

  // Solo: start / join.
  const solo = el('div', 'crew-solo', body)
  const startBtn = el('button', 'run-btn crew-big', solo, 'START A CREW')
  const inviteBtn = el('button', 'run-btn crew-big crew-invite hidden', solo, "JOIN YOUR FRIEND'S TRAIN")
  const joinRow = el('div', 'crew-join', solo)
  const code = el('input', 'crew-code', joinRow)
  code.type = 'text'
  code.placeholder = 'Room code'
  code.maxLength = 24
  code.autocomplete = 'off'
  code.spellcheck = false
  const joinBtn = el('button', 'run-btn', joinRow, 'JOIN')
  el('p', 'crew-hint', solo, "Up to 3 players share one train, one cash box and one payout. Once you are in a crew, Boxity's invite button brings friends to it.")

  // In a crew: code, who is aboard, leave.
  const inCrew = el('div', 'crew-in', body)
  const codeRow = el('div', 'crew-coderow', inCrew)
  const codeLabel = el('b', 'crew-roomcode', codeRow, '')
  const copyBtn = el('button', 'run-btn', codeRow, 'COPY')
  const rows = []
  for (let i = 0; i < 3; i++) rows.push(el('div', 'crew-seat', inCrew, ''))
  const status = el('p', 'crew-hint', inCrew, '')
  const leaveBtn = el('button', 'run-btn crew-big crew-leave', inCrew, 'LEAVE CREW')
  const closeBtn = el('button', 'run-btn crew-close', card, 'CLOSE')

  const msg = el('p', 'crew-msg', card, '')

  let open = false
  const last = { chip: '', lead: '', mode: '', rows: ['', '', ''], status: '', code: '', msg: '' }
  const setText = (node, key, v) => {
    if (last[key] !== v) {
      last[key] = v
      node.textContent = v
    }
  }

  const signedIn = () => !!bloxity.authState.user || (import.meta.env.DEV && new URLSearchParams(location.search).has('devUser'))
  const lessonDone = () => !!saves.progress.onboarding?.done
  const canStart = () => signedIn() && lessonDone()
  const params = (crew) => {
    const u = new URL(location.href)
    u.searchParams.delete('roomId')
    if (crew) u.searchParams.set('crew', crew)
    else u.searchParams.delete('crew')
    return u.toString()
  }
  const go = (crew) => {
    net?.leave?.()
    location.href = params(crew)
  }

  press(chip, () => toggle(true))
  press(closeBtn, () => toggle(false))
  press(shade, () => {})
  shade.addEventListener('pointerup', (e) => {
    if (e.target === shade) toggle(false)
  })
  press(startBtn, () => (canStart() ? go('new') : refresh(true)))
  press(inviteBtn, () => canStart() && pendingRoom && go(pendingRoom))
  const doJoin = () => {
    const v = code.value.trim()
    if (!v) return setText(msg, 'msg', 'Type the room code your friend shows.')
    if (!canStart()) return refresh(true)
    go(v)
  }
  press(joinBtn, doJoin)
  code.addEventListener('keydown', (e) => {
    e.stopPropagation() // typing a code must never drive the train
    if (e.key === 'Enter') doJoin()
  })
  code.addEventListener('keyup', (e) => e.stopPropagation())
  press(leaveBtn, () => {
    bloxity.updateRoom('')
    go('')
  })
  press(copyBtn, async () => {
    try {
      await navigator.clipboard.writeText(net.st.roomId || '')
      setText(msg, 'msg', 'Code copied')
    } catch {
      setText(msg, 'msg', 'Copy it by hand: ' + (net.st.roomId || ''))
    }
  })

  function toggle(on) {
    open = on
    shade.classList.toggle('hidden', !on)
    if (on) {
      if (document.pointerLockElement) document.exitPointerLock?.()
      refresh(true)
    }
  }

  // Cheap enough to call every frame: it only writes what changed.
  function refresh(force = false) {
    const crewing = !!net
    const show = crewing || run.atDepot || run.payoutOpen
    chip.classList.toggle('hidden', !show)
    if (crewing) {
      const n = net.st.roster.filter((r) => r && r.on).length
      setText(chip, 'chip', net.connected ? `CREW ${n}/3` : net.st.status === 'lost' ? 'CREW: OFFLINE' : 'CREW...')
    } else setText(chip, 'chip', 'CREW')
    if (!open && !force) return
    const mode = crewing ? 'crew' : 'solo'
    if (last.mode !== mode) {
      last.mode = mode
      solo.classList.toggle('hidden', crewing)
      inCrew.classList.toggle('hidden', !crewing)
    }
    if (crewing) {
      setText(lead, 'lead', 'You are in a crew. Everyone shares the train, the cash box and the payout.')
      setText(codeLabel, 'code', net.st.roomId ? `Room ${net.st.roomId}` : 'Joining...')
      for (let i = 0; i < 3; i++) {
        const r = net.st.roster[i]
        const t = r ? `${r.name}${i === net.seat ? ' (you)' : ''}  ${r.on ? 'aboard' : 'away: seat held'}` : 'Empty seat'
        if (last.rows[i] !== t) {
          last.rows[i] = t
          rows[i].textContent = t
          rows[i].classList.toggle('empty', !r)
        }
      }
      setText(status, 'status', net.connected ? 'A friend who joins mid-run waits on the next platform and boards when the train comes in.' : 'Connection lost: your seat is kept for a minute while the game reconnects.')
      return
    }
    inviteBtn.classList.toggle('hidden', !pendingRoom)
    const why = !signedIn() ? 'Sign in to Boxity to play with friends: your payout goes to your account.' : !lessonDone() ? "Finish (or skip) Old Gus's lesson first: it is a solo ride." : ''
    setText(lead, 'lead', why || 'Play together: up to 3 on one train.')
    for (const b of [startBtn, joinBtn, inviteBtn]) b.classList.toggle('off', !!why)
    if (force || why) setText(msg, 'msg', why ? '' : last.msg === 'Code copied' ? '' : last.msg)
  }

  return {
    update: () => refresh(false),
    open: () => toggle(true),
    close: () => toggle(false),
    get isOpen() {
      return open
    },
  }
}
