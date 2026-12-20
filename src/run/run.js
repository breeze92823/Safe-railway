import { Vector3 } from 'three'
import { BOILER, ECONOMY, OUTLAWS, RUN, STATION, TRAIN } from '../config.js'
import { currentRoute } from '../routes.js'
import { createEconomy } from './economy.js'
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
export function createRun({ onMap = () => {}, startRun = null, stations, train, hud, camera, quality, music, cashSfx, sfx, getPassengers, onPayout = null, onShop = () => {}, canStore = () => true }) {
  const economy = createEconomy()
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
    onRestart: () => (startRun ? startRun(() => restart()) : restart()),
    onBuyCoal: () => buyCoal(),
    onLoan: () => takeLoan(),
    onShop: (from) => onShop(from),
    onMap: (from) => onMap(from),
  })
  economy.onChange(() => ui.setCash(economy.cash))

  const pop = (amount, p) => ui.pop(amount < 0 ? `\u2212$${-amount}` : `+$${amount}`, amount < 0 ? 'loss' : 'gain', p)
  const tenderPos = () => {
    const c = train.cars[1]
    return where.set(c.x, c.y + 3.2, c.z)
  }

  // --- Money events from the rest of the game ---
  function fare(p, at) {
    const n = economy.fare()
    if (n) pop(n, at)
  }
  const bountyListeners = []
  function bounty(look, at) {
    const crime = look?.outlaw?.crime
    const i = Math.max(0, OUTLAWS.crimes.indexOf(crime))
    const n = economy.bounty(Math.floor(i / 3))
    pop(n, at)
    cashSfx.jingle()
    for (const fn of bountyListeners) fn(look, n)
    return n
  }
  function banditDown(at) {
    pop(economy.banditDown(), at)
  }
  function wrongArrest(at) {
    const n = economy.wrongArrest()
    if (n) {
      pop(-n, at)
      cashSfx.loss()
    }
    return n
  }
  function robbed(at) {
    const n = economy.robbed()
    if (n) {
      pop(-n, at)
      cashSfx.loss()
    }
    return n
  }
  function leftBehind() {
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
    if (s.state !== 'running') return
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
    const r = economy.result({ aboard: s.aboard, time: s.time, legs: R.legs })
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
    const stalled = s.departed && !stations.stopped && speed < RUN.stallSpeed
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

  return {
    economy,
    update,
    fare,
    bounty,
    onBounty: (fn) => bountyListeners.push(fn),
    banditDown,
    wrongArrest,
    robbed,
    leftBehind,
    buyCoal: (anywhere) => buyCoal(anywhere === true),
    takeLoan,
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
