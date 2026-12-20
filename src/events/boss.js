import { BOSS } from '../config.js'
import { createBoss } from '../shared/boss.js'
import './events.css'

// The gang boss, the client side (Phase 16c). The RULES live in shared/boss.js (the crew room runs them for a crew; this module runs
// the same code for a solo run, offline). This file turns what the player does into claims and draws what the rules say:
//   - the director asks `hook()` at each attack: the boss takes the first slot after BOSS.minRun s on Routes 5-6 (solo: the rules decide,
//     crew: the room's `attack` event said so via expect());
//   - a shot that lands on him is a `hit` claim (rider only: the horse is armoured, so the riders module never reports a horse hit),
//     a rope on him is the `finish` claim and only lands in the last phase; the room (or the solo rules) answers with bossHp /
//     bossPhase / bossEnd and this module drops him from the saddle or rides him off;
//   - one health bar (DOM, cheap on every preset): the gang's name, his name, the phase and what to do.
const PHASE_TEXT = ['', 'Shoot his gang down first', 'Shoot the rider: his horse wears armour', 'Rope him to finish it!']

export function createBossWorld({ riders, director, run, hud, music, sfx, getRoute, net = null, soloAi = null }) {
  const bar = document.createElement('div')
  bar.className = 'boss-bar'
  bar.innerHTML = '<div class="boss-name"></div><div class="boss-track"><i></i></div><div class="boss-tip"></div>'
  document.body.appendChild(bar)
  const nameEl = bar.querySelector('.boss-name')
  const fillEl = bar.querySelector('i')
  const tipEl = bar.querySelector('.boss-tip')
  const view = { on: false, id: 0, hp: 1, max: 1, phase: 0 }
  let rules = null
  let serial = -1
  let expecting = false
  let pending = 0 // escorts to roll for the attack that is about to be warned
  const stats = { fights: 0, hits: 0, wins: 0 }

  function show(on) {
    bar.classList.toggle('on', on)
  }
  function paint() {
    fillEl.style.transform = `scaleX(${Math.max(0, view.hp / view.max)})`
    tipEl.textContent = PHASE_TEXT[view.phase] ?? ''
    bar.dataset.phase = String(view.phase)
  }

  const host = {
    emit: (k, d) => handle({ k, ...d }),
    get economy() {
      return run.economy
    },
    payee: () => 0,
    isHuman: () => true, // solo: the only human seat is the player's (seat 0)
    onEnd: () => {},
  }

  function newRun() {
    serial = run.serial
    rules = net ? null : createBoss({ route: getRoute(), rand: Math.random, host, enabled: getRoute().id >= 5 })
    view.on = false
    show(false)
  }

  function handle(ev) {
    switch (ev.k) {
      case 'boss': {
        view.on = true
        view.id = ev.id
        view.hp = view.max = ev.hp
        view.phase = 1
        nameEl.textContent = `${BOSS.names[ev.gang] ?? 'The gang'} · ${BOSS.bosses[ev.boss] ?? 'the boss'}`
        paint()
        show(true)
        stats.fights++
        hud.banner(BOSS.names[ev.gang] ?? 'A gang', `${BOSS.bosses[ev.boss] ?? 'Their boss'} is riding for the train`, 'bad', 3.2)
        music?.request?.('brass', 'boss', true)
        break
      }
      case 'bossHp':
        if (ev.id === view.id) {
          view.hp = ev.hp
          view.max = ev.max
          paint()
        }
        break
      case 'bossPhase':
        if (ev.id === view.id) {
          view.phase = ev.phase
          paint()
          if (ev.phase === 2) hud.banner('The boss closes in', 'His horse wears armour: aim for the rider', 'bad', 2.4)
          else if (ev.phase === 3) hud.banner('He is staggering', 'Rope him to bring him down', 'good', 2.6)
        }
        break
      case 'bossEnd': {
        if (ev.id !== view.id) break
        view.on = false
        show(false)
        music?.request?.('brass', 'boss', false)
        const b = riders.boss
        if (ev.how === 'down') {
          stats.wins++
          if (b) riders.felled(b)
          hud.banner('Gang boss down!', `$${ev.amount} bounty for the crew`, 'good', 3.6)
        } else {
          if (b) riders.leave(b)
          hud.banner('The boss got away', ev.amount ? `He took $${ev.amount} from the cash box` : 'The gang rides off', 'bad', 3)
        }
        break
      }
      default:
        break
    }
  }

  riders.onBoss((kind, r, head, dir, dmg) => {
    if (kind === 'hit') {
      stats.hits++
      const w = dmg >= 2 ? 2 : 1
      if (net) net.cmd({ c: 'bossHit', part: 'rider', w })
      else rules?.hit(0, 'rider', w)
      return false
    }
    // 'rope': only the last phase lets it land; the answer (bossEnd) drops him.
    if (net) {
      if (view.phase === 3) net.cmd({ c: 'bossFinish', how: 'rope' }) // the room says whether it counts
    } else rules?.finish(0, 'rope')
    return false
  })
  riders.onDown(() => {
    if (!net) rules?.escortDown()
  })
  // The director asks at each attack: how many escorts if the boss takes this slot (0 = an ordinary attack).
  director.setBossHook?.(() => {
    if (net) {
      const n = pending
      pending = 0
      return n
    }
    return rules && rules.want(run.state?.time ?? 0) && run.active ? rules.start() : 0
  })
  // An attack that ends some other way (a stop breaks it off, the riders give up) takes the boss with it.
  director.onEnd?.(() => {
    if (!net) rules?.abort()
  })
  soloAi?.attachBoss?.({ hit: (seat, part, w) => !!rules?.hit(seat, part, w) })

  return {
    handle,
    get view() {
      return view
    },
    get stats() {
      return stats
    },
    // Crew: the room's `attack` event says this one is the boss (escorts = the riders it rolled).
    expect(escorts) {
      expecting = true
      pending = escorts
    },
    fillView(v) {
      v.bossPhase = view.on ? view.phase : 0
    },
    update(dt) {
      if (serial !== run.serial) newRun()
      if (rules) rules.update(dt)
      void expecting
    },
    dev: { get rules() { return rules }, forceNext() { if (rules) rules.state.planned = true } },
  }
}
