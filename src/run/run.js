import { Vector3 } from 'three'
import { BOILER, ECONOMY, OUTLAWS, RUN, STATION, TRAIN } from '../config.js'
import { currentRoute } from '../routes.js'
import { bitOfOutlaw } from '../shared/daily.js'
import { createEconomy } from './economy.js'
import { settleAi } from '../shared/crewAi.js'
import { createRunUi } from './runUi.js'

// A run (Phase 9): the current route (routes.js) from the depot, route.legs stops, ending on
// arriving at the last one. It owns the cash box (economy.js), the purchases at a stop (coal from
// the cash box; water is free), the company loan, the rescue tow after a long stall, the arrival
// fanfare and the payout screen. Other systems report money through the small API below
// (fare, bounty, banditDown, wrongArrest, robbed, leftBehind), so none of them know about prices.
//
// States: running -> arrived (the last stop, the fanfare) -> payout (the screen) -> running again.

// Phase 10: onPayout(result) puts the player's share in their wallet and returns { from, to } for
// the payout screen; onShop(from) opens the depot store; canStore() says if it may open now.
export function createRun({ onMap = () => {}, onLedger = () => {}, startRun = null, stations, train, hud, camera, quality, music, cashSfx, sfx, getPassengers, onPayout = null, onShop = () => {}, canStore = () => true, crew = null }) {
  // crew (Phase 13c): { cmd(msg), again() }. The cash box, the books, the stops and the payout belong to
  // the SERVER in a crew run: this object then only shows what the room says and sends the buttons.
  const economy = createEconomy({ players: 4 }) // seat 0 = the player; 1-2 = the AI crew of a solo run (shared/crewAi.js); 3 = unused here
  let aiSeats = [] // AI crew seats of this run (Phase 14): their books are computed like a human's, their pay is settled by settleAi
  // The current run's route (it can change between runs, see restart)
  const R = {
    get legs() {
      return economy.route.legs
    },
    get name() {
      return economy.route.name
    },
    get float() {
      return economy.route.float
    },
  }
  const sim = train.sim
  let maxCoal = BOILER.start.coal // the tender (Phase 10: the bigger-tender upgrade changes it)
  const T = ECONOMY.tow
  const where = new Vector3()
  const s = {
    state: 'running', serial: 0, legsDone: 0, time: 0, departed: false, stall: 0, stallSec: -1, arriveT: 0, aboard: 0, towPhase: '', towT: 0, dryTold: false, last: { coal: -1, cash: -1, stopped: null }, quoteText: '',
  }

  const ui = createRunUi({
    economy,
    camera,
    quality,
    cashSfx,
    onRestart: () => (crew ? crew.again() : startRun ? startRun(() => restart()) : restart()),
    onBuyCoal: () => buyCoal(),
    onLoan: () => takeLoan(),
    onShop: (from) => onShop(from),
    onMap: (from) => onMap(from),
    onLedger: (from) => onLedger(from),
  })
  economy.onChange(() => ui.setCash(economy.cash))

  const pop = (amount, p) => ui.pop(amount < 0 ? `\u2212$${-amount}` : `+$${amount}`, amount < 0 ? 'loss' : 'gain', p)
  const tenderPos = () => {
    const c = train.cars[1]
    return where.set(c.x, c.y + 3.2, c.z)
  }

  // --- Money events from the rest of the game ---
  function fare(p, at) {
    if (crew) return
    const n = economy.fare()
    if (n) pop(n, at)
  }
  const bountyListeners = []
  const resultHooks = [] // Phase 16d: fn(economy) just before the books are closed (a gold shipment's cargo)
  function bounty(look, at, seat = 0) {
    const bit = bitOfOutlaw(look?.outlaw) // the Outlaw Ledger entry this arrest fills (-1: none)
    if (crew) return void crew.cmd(look?.outlaw?.helper ? { c: 'arrest', ok: true, helper: true } : bit >= 0 ? { c: 'arrest', ok: true, kind: bit } : { c: 'arrest', ok: true }) // the room decides the amount
    const crime = look?.outlaw?.crime
    const i = Math.max(0, OUTLAWS.crimes.indexOf(crime))
    const n = economy.bounty(look?.outlaw?.daily ? 99 : Math.floor(i / 3), seat, bit) // the day's poster pays the route's top tier
    pop(n, at)
    cashSfx.jingle()
    for (const fn of bountyListeners) fn(look, n)
    return n
  }
  function banditDown(at, seat = 0) {
    if (crew) return void crew.cmd({ c: 'down' })
    pop(economy.banditDown(seat), at)
  }
  function wrongArrest(at, seat = 0) {
    void seat
    if (crew) return void crew.cmd({ c: 'arrest', ok: false })
    const n = economy.wrongArrest()
    if (n) {
      pop(-n, at)
      cashSfx.loss()
    }
    return n
  }
  function robbed(at) {
    if (crew) return 0
    const n = economy.robbed()
    if (n) {
      pop(-n, at)
      cashSfx.loss()
    }
    return n
  }
  function leftBehind() {
    if (crew) return 0
    const n = economy.leftBehind()
    if (n) {
      pop(-n, null)
      cashSfx.loss()
    }
    return n
  }

  // --- Purchases at a stop ---
  const atStop = () => s.state === 'running' && stations.stopped && s.legsDone < R.legs
  // anywhere = the dev key (K): buy from the cash box away from a platform too (still charged).
  function buyCoal(anywhere = false) {
    if (crew) return atStop() ? void crew.cmd({ c: 'buyCoal' }) : undefined
    if (!(atStop() || (anywhere && s.state === 'running'))) return
    const q = economy.coalQuote(sim.coal, maxCoal)
    if (q.missing <= 0) return hud.banner('Tender full', 'No coal needed', 'good', 1.6)
    if (q.shovels <= 0) return hud.banner('Cash box empty', 'Take the company loan for coal', 'bad', 2.2)
    const n = economy.buyCoal(sim.coal, maxCoal)
    sim.coal = Math.min(maxCoal, sim.coal + n)
    sfx.play('coalHit', null)
    pop(-q.cost, tenderPos())
    cashSfx.loss()
    hud.banner(n < q.missing ? 'Coal bought' : 'Tender full', n < q.missing ? `${n} shovels for $${q.cost}: all the cash box could pay` : `${n} shovels for $${q.cost}`, 'good', 2)
    s.last.coal = -1
  }
  function takeLoan() {
    if (crew) return atStop() ? void crew.cmd({ c: 'loan' }) : undefined
    if (!atStop() || !economy.canLoan(sim.coal, maxCoal)) return
    const n = economy.takeLoan(sim.coal, maxCoal)
    if (n <= 0) return
    sim.coal = Math.min(maxCoal, sim.coal + n)
    sfx.play('coalHit', null)
    hud.banner('Company loan', `Coal for one leg on credit: repaid from the payout plus 25%`, 'good', 3)
    s.last.coal = -1
  }

  // --- The rescue tow ---
  function startTow() {
    s.towPhase = 'fade'
    s.towT = 0
    ui.fade(true)
    ui.setNote('')
    hud.banner('Rescue tow', 'A company engine is hauling you to the next station', 'bad', 3)
  }
  function updateTow(dt) {
    s.towT += dt
    if (s.towPhase === 'fade' && s.towT > 0.8) {
      // Under the fade: charge the box, put the next stop just ahead and hitch the train to it.
      const paid = economy.tow()
      if (paid) pop(-paid, null)
      cashSfx.loss()
      if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate([60, 40, 60])
      stations.placeAhead(train.s - TRAIN.cab.z, T.ahead, true)
      train.startTow(stations.current.s0 + TRAIN.cab.z)
      s.towPhase = 'pull'
      s.towT = 0
    } else if (s.towPhase === 'pull') {
      if (s.towT > 0.5) ui.fade(false)
      if (!train.towing) {
        s.towPhase = ''
        s.stall = 0
        ui.fade(false)
      }
    }
  }

  // --- Run flow ---
  stations.onArrive((st) => {
    if (crew || s.state !== 'running') return
    s.legsDone++
    s.stall = 0
    s.departed = true
    if (s.legsDone >= R.legs) {
      const pg = getPassengers()
      s.aboard = pg ? pg.aboard : 0
      s.state = 'arrived'
      s.arriveT = 0
      hud.banner(`Arrived at ${st.name}!`, `${R.name}: end of the line`, 'good', 3)
      music.fanfare()
      ui.setShop(false, '', '', false, '')
    }
  })
  stations.onDepart(() => {
    s.departed = true
  })

  function finish() {
    s.state = 'payout'
    ui.setNote('')
    for (const fn of resultHooks) fn(economy)
    const ids = [0, ...aiSeats]
    const r = economy.result({ aboard: s.aboard, time: s.time, legs: R.legs, seatIds: ids })
    if (aiSeats.length) settleAi(r, aiSeats) // an AI seat's pay never reaches the wallet: half comes back to the player, the rest is wages
    r.at = Date.now()
    const wallet = onPayout ? onPayout(r) : null
    ui.showPayout(r, wallet)
  }

  function restart() {
    ui.hidePayout()
    if (economy.route !== currentRoute()) economy.setRoute(currentRoute())
    economy.reset()
    ui.setCash(economy.cash)
    train.engineSim.refill()
    s.state = 'running'
    s.serial++
    s.legsDone = 0
    s.time = 0
    s.departed = false
    s.stall = 0
    s.stallSec = -1
    s.dryTold = false
    s.towPhase = ''
    s.last.coal = -1
    stations.startRun()
    stations.placeAhead(train.s - TRAIN.cab.z, STATION.first)
    hud.banner('New run', `${R.name}: ${R.legs - 1} ${R.legs === 2 ? 'stop' : 'stops'} and the end of the line, $${R.float} in the cash box`, 'good', 2.6)
  }

  function update(dt) {
    ui.update(dt)
    if (crew) return crewUpdate()
    if (s.state === 'arrived') {
      s.arriveT += dt
      if (s.arriveT > RUN.arriveDelay) finish()
      return
    }
    if (s.state !== 'running') return
    s.time += dt
    economy.state.time = s.time
    ui.setLeg(`Stop ${Math.min(s.legsDone + 1, R.legs)} of ${R.legs}`)

    // Stalled with the train away from a platform: count toward the tow.
    const speed = Math.abs(train.speed)
    if (!s.departed && speed > RUN.departMin) s.departed = true
    if (s.towPhase) {
      updateTow(dt)
      return
    }
    // Out of coal and steam and rolling about on a grade counts as stalled too (Phase 15: events must never strand a run)
    const dry = sim.coal <= 0 && sim.pressure < 0.06 && speed < 4
    const stalled = s.departed && !stations.stopped && (speed < RUN.stallSpeed || dry)
    s.stall = stalled ? s.stall + dt : 0
    const left = Math.ceil(T.stall - s.stall)
    const sec = s.stall > T.warnAt ? left : -1
    if (sec !== s.stallSec) {
      s.stallSec = sec
      ui.setNote(sec > 0 ? `Stalled: rescue tow in ${sec} s (costs $${economy.towCost()})` : '')
    }
    if (s.stall >= T.stall) startTow()

    // Out of coal: say so once, and what the ways out are.
    if (sim.coal <= 0 && !s.dryTold && !stations.stopped) {
      s.dryTold = true
      hud.banner('Out of coal!', 'Coast to a station for coal or a loan, or wait for the tow', 'bad', 3.4)
    } else if (sim.coal > 8) s.dryTold = false

    ui.setMapChip(!stations.stopped && !s.departed && s.legsDone === 0) // the depot: no platform panel yet
    // The shop panel at a platform; text rebuilt only when a number changed.
    maxCoal = BOILER.start.coal
    const stopped = atStop()
    const store = stopped && canStore()
    const coalInt = Math.floor(sim.coal)
    if (stopped !== s.last.stopped || coalInt !== s.last.coal || economy.cash !== s.last.cash || store !== s.last.store) {
      s.last.stopped = stopped
      s.last.store = store
      s.last.coal = coalInt
      s.last.cash = economy.cash
      if (!stopped) ui.setShop(false, '', '', false, '')
      else {
        const q = economy.coalQuote(sim.coal, maxCoal)
        const loan = economy.canLoan(sim.coal, maxCoal)
        const info = `Tender ${coalInt} of ${maxCoal}. Water is free at the tower`
        const coalText = q.missing <= 0 ? 'TENDER FULL' : q.shovels <= 0 ? 'NO CASH FOR COAL' : q.shovels < q.missing ? `BUY COAL $${q.cost} (all you can afford) [I]` : `BUY COAL $${q.cost} [I]`
        ui.setShop(true, info, coalText, q.shovels > 0, loan ? `COMPANY LOAN: one leg, repay +25% [0]` : '', store)
      }
    }
  }

  // --- Crew run: mirror the room's run (snapshot `run`), show its payout ---
  const cs = { cash: -1, shopKey: '' }
  function crewUpdate() {
    if (s.state !== 'running') return
    ui.setLeg(`Stop ${Math.min(s.legsDone + 1, R.legs)} of ${R.legs}`)
    const stopped = atStop()
    const coalInt = Math.floor(sim.coal)
    const store = stopped && canStore()
    const key = `${stopped}|${coalInt}|${cs.cash}|${store}`
    if (key === cs.shopKey) return
    cs.shopKey = key
    if (!stopped) return ui.setShop(false, '', '', false, '')
    const q = economy.coalQuote(sim.coal, maxCoal)
    const loan = economy.canLoan(sim.coal, maxCoal)
    ui.setShop(true, `Tender ${coalInt} of ${maxCoal}. Water is free at the tower`, q.missing <= 0 ? 'TENDER FULL' : q.shovels <= 0 ? 'NO CASH FOR COAL' : `BUY COAL $${q.cost} [I]`, q.shovels > 0, loan ? 'COMPANY LOAN: one leg, repay +25% [0]' : '', store)
  }
  // The room's numbers: cash box, leg, the run's state (not the payout: that is crewPayout).
  function crewSync(r) {
    if (!crew) return
    if (r.cash !== cs.cash) {
      cs.cash = r.cash
      economy.state.cash = r.cash // the quote buttons read the mirrored cash box
      ui.setCash(r.cash)
    }
    s.legsDone = r.leg
    if (r.leg > 0) s.departed = true
    if (r.state === 'arrived' && s.state === 'running') {
      s.state = 'arrived'
      music.fanfare()
      ui.setShop(false, '', '', false, '')
    }
  }
  function crewPayout(result, wallet) {
    s.state = 'payout'
    ui.setNote('')
    ui.showPayout(result, wallet)
  }
  function crewRestart() {
    ui.hidePayout()
    s.state = 'running'
    s.serial++
    s.legsDone = 0
    s.time = 0
    s.departed = false
    s.stall = 0
    cs.cash = -1
    cs.shopKey = ''
    hud.banner('New run', `${R.name}: ${R.legs - 1} ${R.legs === 2 ? 'stop' : 'stops'} and the end of the line`, 'good', 2.6)
  }

  return {
    economy,
    update,
    crewSync,
    crewPayout,
    setNews: (n) => ui.setNews(n),
    crewRestart,
    fare,
    bounty,
    onBounty: (fn) => bountyListeners.push(fn),
    onBeforeResult: (fn) => resultHooks.push(fn),
    banditDown,
    wrongArrest,
    robbed,
    leftBehind,
    buyCoal: (anywhere) => buyCoal(anywhere === true),
    takeLoan,
    // AI crew (Phase 14): purchases made BY an AI seat (no banners; the cash box pays as for a human).
    aiBuyCoal() {
      if (!atStop()) return false
      const n = economy.buyCoal(sim.coal, maxCoal)
      if (n <= 0) return false
      sim.coal = Math.min(maxCoal, sim.coal + n)
      sfx.play('coalHit', null)
      cashSfx.loss()
      s.last.coal = -1
      return true
    },
    aiLoan() {
      if (!atStop() || !economy.canLoan(sim.coal, maxCoal)) return false
      const n = economy.takeLoan(sim.coal, maxCoal)
      if (n <= 0) return false
      sim.coal = Math.min(maxCoal, sim.coal + n)
      s.last.coal = -1
      return true
    },
    get maxCoal() {
      return maxCoal
    },
    setAiSeats: (ids) => (aiSeats = ids.slice()),
    restart,
    fade: (on) => ui.fade(on),
    hidePayout: () => ui.hidePayout(),
    // The run has not left the depot (its route may still change).
    setAgain: (text) => ui.setAgain(text),
    get atDepot() {
      return s.state === 'running' && !s.departed && s.legsDone === 0
    },
    get active() {
      return s.state === 'running'
    },
    get towing() {
      return !!s.towPhase
    },
    get serial() {
      return s.serial
    },
    get legsDone() {
      return s.legsDone
    },
    get legs() {
      return R.legs
    },
    get phase() {
      return s.state
    },
    // At a platform with the run under way (the depot store may open).
    get atStop() {
      return atStop()
    },
    get payoutOpen() {
      return s.state === 'payout'
    },
    setWallet: (n) => ui.setWallet(n),
    get state() {
      return { state: s.state, legsDone: s.legsDone, legs: R.legs, cash: economy.cash, time: +s.time.toFixed(1), stall: +s.stall.toFixed(1), loanOwed: economy.loanOwed, rep: economy.rep, ledger: { ...economy.ledger }, tow: s.towPhase }
    },
    // Dev: end the run now with n passengers counted aboard.
    dev: {
      finish(n = 10, seconds = 0) {
        if (seconds) s.time = seconds
        s.aboard = n
        s.state = 'arrived'
        s.arriveT = RUN.arriveDelay
        music.fanfare()
      },
      stall(sec = T.stall - 1) {
        s.departed = true
        s.stall = sec
      },
    },
  }
}
