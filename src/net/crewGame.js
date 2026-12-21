import { bitOfOutlaw } from '../shared/daily.js'
import { ledgerNews } from '../ledger/ledgerBook.js'
import { Vector3 } from 'three'
import './recall.css'
import { onKey } from '../input.js'
import { CREW, OUTLAWS, SHOP, TRAIN } from '../config.js'
import { paidOf } from '../save/progress.js'
import { origin } from '../origin.js'
import { currentRoute } from '../routes.js'
import { createRemoteSounds } from './remoteSounds.js'
import { setCrewSize } from '../crewSize.js'

// Crew mode glue (Phase 13c): joins the network layer to the game that already exists. It
//   - turns the room's snapshots into the run's HUD (cash box, leg, the stop marks) and the payout screen,
//   - puts the player on the train when they arrive, sends their pose (10/s) and look,
//   - plays what the others do (shovel, door, valve, hammer) through the audio manager as `remote`
//     sounds: positioned in 3D, capped with everything else, never ducking the music,
//   - shows the room's news (a stop, a rescue tow, the end of the line).
// Everything that matters (money, the train, the stops) is the room's; this only draws and sends.


export function wireCrew({ inspection = null, events = null, bossWorld = null, net, remotes, run, stations, hud, saves, riding, train, sfx, player, inputState, bloxity, switchRoute, announce, passengers, director, gun, teleportTo, lasso, recover }) {
  const cars = train.cars
  const tmp = new Vector3()
  const pose = { flags: 0, car: 0, x: 0, y: 0, z: 0, yaw: 0, speed: 0 }
  let placed = false
  let joined = false
  let atDepot = true
  let lastS0 = NaN
  let lastIdx = -1
  let clock = 0
  const voices = createRemoteSounds({ sfx, remotes, selfSeat: () => net.seat })

  net.on('welcome', (m) => {
    const route = m.route
    if (route && route !== currentRoute().id) switchRoute(route)
    sendProfile()
    // Boxity's own invite button now brings friends to this room.
    bloxity.updateRoom(net.st.relay ? `${net.st.relay}~${net.st.roomId}` : net.st.roomId)
    // A new run at the depot: stand in the cab. Joining one in progress: wait on the next platform (below).
    atDepot = !m.snap || (m.snap.run.leg === 0 && m.snap.s < 200)
    if (atDepot) placeOnTrain(m.seat)
  })
  net.on('snap', (snap) => {
    run.crewSync(snap.run)
    if (snap.st.s0 !== lastS0 || snap.st.i !== lastIdx) {
      const newStop = snap.st.i !== lastIdx
      lastS0 = snap.st.s0
      lastIdx = snap.st.i
      // One seed per stop of this run: every crew member's crowd (who is an outlaw, their papers) is the same.
      if (newStop) passengers.reseed((snap.run.serial + 1) * 1009 + snap.st.i * 31 + 7)
      stations.crewPlace(snap.st.s0, snap.st.i, newStop)
    }
    if (!atDepot && !joined && net.seat >= 0) joinAtStation(snap)
  })
  // The stop's outlaws go to the room once (it counts the arrests against them): everyone's crowd is the same, so any report is.
  stations.onPlace((st) => {
    if (!net.connected || !st.outlaws) return
    const tiers = st.outlaws.map((o) => (o.outlaw?.helper ? 10 : 0) + Math.floor(Math.max(0, OUTLAWS.crimes.indexOf(o.outlaw?.crime)) / 3)) // +10 marks an accomplice (Phase 16b)
    const kinds = st.outlaws.map((o) => bitOfOutlaw(o.outlaw)) // the Outlaw Ledger kind of each (Phase 17a)
    net.cmd({ c: 'manifest', tiers: tiers.map((t, i) => (st.outlaws[i].outlaw?.daily ? 9 : t)), kinds })
  })
  net.on('restart', () => {
    stations.crewReset()
    lastS0 = NaN
    lastIdx = -1
    run.crewRestart()
  })
  net.on('payout', async (m) => {
    const mine = m.paid?.[net.seat]
    const from = saves.progress.wallet
    const before = structuredClone(saves.progress)
    const guest = mine?.reason === 'guest' // no account to pay into: book the run in this browser's own save
    if (guest) saves.act({ kind: 'payout', run: m.result, player: net.seat })
    run.crewPayout(m.result, { from, to: guest ? saves.progress.wallet : mine?.ok && Number.isFinite(mine.wallet) ? mine.wallet : from })
    const ok = guest ? true : await saves.refresh()
    if (ok) run.setNews(ledgerNews(before, saves.progress)) // the room paid the Ledger and contracts; the refreshed save says what moved
    if (ok && mine?.unlocked?.length) announce(mine.unlocked[0])
  })
  // Players riding = seats holding a player (connected or held): the danger this screen rolls follows it (CREW_SIZE).
  const syncCrew = () => setCrewSize(net.st.roster.filter(Boolean).length)
  net.on('roster', syncCrew)
  net.on('welcome', syncCrew)
  net.on('snap', (s) => events?.setWeather(s.hz.w)) // the run's night / rain, the same on every screen
  net.on('ev', (list) => {
    for (const ev of list) onEvent(ev)
  })
  net.on('status', (s) => {
    if (s === 'lost') hud.banner('Connection lost', 'Reconnecting: your seat is held for a minute', 'bad', 3)
  })
  net.on('no', (m) => {
    // A shared job somebody is already on (the room says who): a claim, never a lock.
    if (m.by >= 0 && (m.c === 'hammer' || m.c === 'claim')) hud.banner(`${nameOf(m.by)} is on it`, 'Wait a moment, or help with another job', 'bad', 1.6)
  })
  lasso.setMateProvider((eye, fwd, range, best) => remotes.fallenCandidate(eye, fwd, range, best))
  lasso.setHandlers({ mate: (seat) => net.cmd({ c: 'rescue', seat }) })
  gun.aim.onFire((weapon) => net.connected && net.cmd({ c: 'fire', gun: weapon }))
  // The room is gone or full (an old invite, a bad code): say so, then go back to a solo train.
  net.on('failed', (err) => {
    const why = String(err?.message || err || '').slice(0, 140)
    hud.banner('Could not join that crew', why ? `${why}: back to your own train` : 'It may be full or finished: back to your own train', 'bad', 12)
    setTimeout(() => {
      const u = new URL(location.href)
      u.searchParams.delete('crew')
      u.searchParams.delete('roomId')
      location.replace(u.toString())
    }, 12000)
  })

  // --- Team recall: pay CREW.recall.cost from the cash box and everyone off the train is put back aboard ---
  let fallenMask = 0 // seats the room said fell off (cleared when a snapshot shows them back on a car, or on a recall)
  const recallChip = document.createElement('button')
  recallChip.type = 'button'
  recallChip.className = 'recall-chip hidden'
  recallChip.innerHTML = `RECALL TEAM $${CREW.recall.cost} <kbd>9</kbd>`
  document.body.appendChild(recallChip)
  const recallNow = () => {
    if (fallenMask && net.connected) net.cmd({ c: 'recall' })
  }
  recallChip.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    recallNow()
  })
  onKey('Digit9', recallNow)
  const showChip = () => recallChip.classList.toggle("hidden", !fallenMask)
  net.on('snap', (s) => {
    if (!fallenMask) return
    for (let i = 0; i < 3; i++) {
      const p = s.poses?.[i]
      if (fallenMask & (1 << i) && p?.on && !(p.flags & 16)) fallenMask &= ~(1 << i)
    }
    showChip()
  })
  // Back aboard now: the cab, spread by seat (this also closes the rope / death screen).
  function boardNow(seat) {
    recover.reset()
    const C = TRAIN.cab
    riding.placeOnCar(0, (seat - 1) * 0.45, C.floor, C.zone.zMin + 0.7)
  }

  function onEvent(ev) {
    switch (ev.k) {
      case 'fell':
        fallenMask |= 1 << ev.seat
        showChip()
        if (ev.seat === net.seat) hud.banner('Left behind!', `A crew mate can pay $${CREW.recall.cost} to recall the team [9]`, 'bad', 3)
        else hud.banner(`${nameOf(ev.seat)} fell off!`, `Rope him back aboard, or recall the team for $${CREW.recall.cost} [9]`, 'bad', 2.8)
        break
      case 'recall':
        fallenMask &= ~ev.mask
        showChip()
        if (ev.mask & (1 << net.seat)) boardNow(net.seat)
        hud.banner(`${nameOf(ev.by)} paid $${ev.paid} to recall the team`, ev.mask & (1 << net.seat) ? 'You are back on the train' : 'The crew is back aboard', 'good', 3)
        break
      case 'decision':
        inspection?.crewDecision(ev, ev.seat === net.seat)
        break
      case 'arrive':
        hud.banner(`Arrived at ${ev.name}`, ev.leg >= run.legs ? 'End of the line' : 'Passengers are boarding', 'good', 2.4)
        break
      case 'board':
        hud.banner('All aboard', `${ev.board} boarded, ${ev.alight} got off: ${ev.aboard} aboard`, 'good', 2)
        break
      case 'tow':
        hud.banner('Rescue tow', 'A company engine is hauling the train to the next station', 'bad', 3)
        break
      case 'stop':
        if (ev.kind === 'smooth') hud.banner('Smooth Stop!', `${ev.distance.toFixed(1)} m from the mark`, 'good', 1.6)
        break
      case 'rescue':
        if (ev.target === net.seat) {
          const ok = recover.haul()
          hud.banner(`${nameOf(ev.by)} roped you!`, ok ? 'Hold on: mash to climb aboard' : 'Get back to the train', 'good', 2.6)
        } else hud.banner(`${nameOf(ev.by)} roped ${nameOf(ev.target)} back aboard`, 'Crew rescue', 'good', 2.4)
        break
      case 'bounty':
        hud.banner(`Outlaw caught! +$${ev.amount}`, ev.seat === net.seat ? 'Your arrest' : `${nameOf(ev.seat)} made the arrest`, 'good', 2.2)
        break
      case 'penalty':
        hud.banner(`Wrong arrest: -$${ev.amount}`, ev.seat === net.seat ? 'An honest passenger' : `${nameOf(ev.seat)} arrested an honest passenger`, 'bad', 2.2)
        break
      case 'robbed':
        hud.banner(`An outlaw got away: -$${ev.amount}`, 'He robbed the cash box', 'bad', 2.4)
        break
      case 'attack':
        // The room says bandits come: this game draws them (the same director that plays them solo).
        if (ev.boss) bossWorld?.expect(ev.riders)
        director.setScript({ riders: ev.riders, after: 0, length: ev.length })
        director.armScript(true)
        break
      case 'attackEnd':
        director.armScript(false)
        if (director.state?.phase !== 'idle') director.stop()
        break
      default:
        // Special bandits and events (Phase 15): haz, plant, spook, shed, blast, hazEnd
        events?.handle(ev)
        break
    }
    voices.handle(ev, tmp) // teammates' sounds, positioned, capped
  }

  const nameOf = (seat) => net.st.roster[seat]?.name || 'A crew member'

  // Joining a run in progress: stand on the NEXT platform and board when the train comes in (never teleported onto a moving train).
  function joinAtStation(snap) {
    const st = stations.current
    if (!st?.active) return
    joined = true
    const C = stations.toRender(st, -25 + (net.seat - 1) * 2, 3.6, 0.45, {})
    teleportTo(C.x, C.y, C.z, C.yaw)
    const eta = snap.v > 1 ? Math.max(0, (snap.st.s0 - (snap.s - TRAIN.cab.z)) / snap.v) : 0
    hud.banner('Joined the crew', snap.st.stopped ? 'The train is at the platform: climb aboard' : `The train reaches ${st.name} in about ${Math.round(eta)} s: wait on the platform`, 'good', 4)
  }

  // Standing in the cab (beside the controls), spread a little by seat.
  // With 2 or 3 players each starts somewhere different: the cab, a coach roof or the tender's coal. The spot order is rotated
  // by a hash of the room id (the same on every client), and a seat takes spot (seat + rotation), so no two share one.
  function topAt(ci, x, z) {
    let y = -Infinity
    for (const b of cars[ci].def.deck.boxes) if (b.walk && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && b.y1 > y) y = b.y1
    return y
  }
  function placeOnTrain(seat) {
    if (placed) return
    placed = true
    const C = TRAIN.cab
    const crew = (net.st.roster || []).filter((r) => r && r.uid).length
    if (crew >= 2 && seat >= 0) {
      const spots = [
        [0, 0, null, C.zone.zMin + 0.7], // the cab (y from the cab floor)
        [2, 0, 2.5], // coach 2 roof
        [3, 0, -2.5], // coach 3 roof
        [1, 0, -1.4], // the tender's coal
      ]
      let h = 0
      for (const ch of String(net.st.roomId || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0
      const [ci, x, z, cabZ] = spots[(seat + h) % spots.length]
      if (ci === 0) {
        riding.placeOnCar(0, x + (seat % 3 - 1) * 0.3, C.floor, cabZ)
        return
      }
      const y = topAt(ci, x, z)
      if (y > -Infinity) {
        riding.placeOnCar(ci, x, y + 0.05, z)
        return
      }
    }
    riding.placeOnCar(0, (seat - 1) * 0.45, C.floor, C.zone.zMin + 0.7)
  }

  function sendProfile() {
    let avatar = ''
    try {
      const look = bloxity.authState.user ? { equipped: bloxity.getEquippedAvatar(), proportions: bloxity.getProportions(), skin: bloxity.getSkinTextureUrl(), outfitKey: bloxity.getOutfitKey() } : null
      avatar = look ? JSON.stringify(look) : ''
      if (avatar.length > 2900) avatar = JSON.stringify({ equipped: look.equipped, outfitKey: look.outfitKey })
      if (avatar.length > 2900) avatar = ''
    } catch {
      avatar = ''
    }
    const eq = saves.progress.equipped
    net.sendProfile({ avatar, gun: eq.gun, coat: eq.coat })
  }
  bloxity.onAvatarChanged(() => net.connected && sendProfile())
  bloxity.onProportionsChanged(() => net.connected && sendProfile())

  // This player's pose (car space on the train, world space off it).
  function ownPose() {
    const st = riding.state
    pose.flags = (player.ducking ? 1 : 0) | (inputState.sprint ? 2 : 0) | (st.mode === 'ladder' ? 4 : 0) | (st.grounded ? 8 : 0)
    if (st.mode !== 'off' && st.ci >= 0) {
      pose.car = st.ci
      pose.x = st.x
      pose.y = st.y
      pose.z = st.z
      pose.yaw = player.facing - cars[st.ci].yaw
      pose.speed = Math.hypot(st.vx, st.vz)
    } else {
      pose.flags |= 16
      pose.x = player.position.x + origin.x
      pose.y = player.position.y
      pose.z = player.position.z + origin.z
      pose.yaw = player.facing
      pose.speed = Math.hypot(player.velocity.x, player.velocity.z)
    }
    return pose
  }

  // A tap on a train upgrade in the store, in a crew run: chip in what the wallet holds (up to what is left)
  // toward the first seat's train. The room moves the money (never this client); the upgrade then rides with the whole crew.
  async function chip(id) {
    const it = SHOP.items.find((i) => i.id === id)
    const p = saves.progress
    const ask = Math.min(p.wallet, it.price - paidOf(p, id))
    if (!(ask > 0)) return { ok: false, reason: 'funds' }
    const r = await net.chipIn(id, 0, ask)
    if (r.ok) {
      hud.banner(`Chipped in $${r.paid}`, r.owned ? `${it.name} is paid up: it rides with the whole crew from the next run` : `Toward ${it.name}: the crew pays the rest`, 'good', 3)
      await saves.refresh()
    }
    return r
  }

  return {
    chip,
    update(dt) {
      clock += dt
      voices.tick(dt)
      if (net.connected) net.sendPose(ownPose(), clock)
    },
  }
}
