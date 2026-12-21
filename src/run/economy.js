import { CREW_SIZE, ECONOMY, crewOf } from '../config.js'
import { currentRoute } from '../routes.js'

// The cash box and the run's books (Phase 9). No drawing, no browser: plain numbers, so the
// arithmetic can be tested alone (scripts/economy-test.mjs) and the result object saved in
// Phase 10. Everything is whole dollars. Fines and bills never push the cash box below $0, but COAL
// can be bought on credit (the loan): the cash box then shows NEGATIVE, up to a credit limit, and the
// borrowed part costs +25% interest at the payout.
//
//   float + fares + bounties + bandits - penalties - coal - water (+ tow) = cash box
//   cash box + completion bonus - loan repaid (principal + 25%) = net crew payout
//   net = 70% team pool + 30% personal bonuses (split by each player's tally; solo gets both)
//
// Crew size (CREW_SIZE, no AI crew): fares and the completion bonus are multiplied by the crew's pot, bounties/drops/rewards by its bounty x, so a player in a
// group earns a little more per head than alone; a solo run starts with a bigger float, loses less to a robbery and to the tow.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const KINDS = ['fares', 'bounties', 'bandits', 'wrongArrest', 'robbed', 'leftBehind', 'tow', 'coal', 'water', 'shed', 'blast', 'herd', 'limit', 'rival']

export function createEconomy({ cfg = ECONOMY, route = currentRoute(), random = Math.random, players = 1, crew = 1 } = {}) {
  const ledger = {}
  const tally = new Float64Array(Math.max(1, players)) // per-player bonus points (co-op: Phase 13/14)
  const counts = { fares: 0, bounties: 0, bandits: 0, wrongArrest: 0, robbed: 0, leftBehind: 0, loans: 0, tows: 0, shed: 0, blast: 0, herd: 0, limit: 0, rival: 0, bridges: 0, bridgesClean: 0, boss: 0 }
  const marks = new Int32Array(Math.max(1, players)) // per-player Outlaw Ledger bits earned this run (shared/daily.js KINDS; the server checks the claim)
  const s = { cash: 0, loan: 0, rep: 0, time: 0, float: 0 }
  const listeners = []
  let perShovel = route.coalPerLeg / route.shovelsPerLeg
  let size = crewOf(crew) // players riding (1-3): read when money moves, so a friend joining mid-run counts from then on
  const solo = () => size === 1
  const pot = () => CREW_SIZE.pot[size]
  const earn = () => CREW_SIZE.bounty[size]
  const floatOf = () => Math.round(route.float * (solo() ? CREW_SIZE.solo.float : 1))

  function reset() {
    for (const k of KINDS) ledger[k] = 0
    for (const k in counts) counts[k] = 0
    tally.fill(0)
    marks.fill(0)
    s.cash = s.float = floatOf()
    s.loan = 0
    s.rep = cfg.reputation
    s.time = 0
  }
  reset()

  // Tell whoever listens (the readout, the pops): kind, signed amount, who earned it.
  function emit(kind, amount, player) {
    for (const fn of listeners) fn(kind, amount, player)
  }

  function gain(kind, amount, player = 0) {
    amount = Math.round(amount)
    if (amount <= 0) return 0
    ledger[kind] += amount
    s.cash += amount
    if (kind === 'bounties' || kind === 'bandits') tally[player] += amount
    emit(kind, amount, player)
    return amount
  }
  // A penalty or a bill: whatever the cash box can cover, never below $0. Returns what was taken.
  function take(kind, amount, player = 0) {
    amount = Math.min(s.cash, Math.max(0, Math.round(amount)))
    if (amount <= 0) return 0
    ledger[kind] += amount
    s.cash -= amount
    emit(kind, -amount, player)
    return amount
  }

  return {
    get route() {
      return route
    },
    // Between runs: the next run's route (new float, fares, coal price).
    setRoute(r) {
      route = r
      perShovel = r.coalPerLeg / r.shovelsPerLeg
      reset()
    },
    ledger,
    counts,
    tally,
    marks,
    state: s,
    get perShovel() {
      return perShovel
    },
    reset,
    onChange: (fn) => listeners.push(fn),
    get cash() {
      return s.cash
    },
    get loanOwed() {
      return s.loan
    },
    get rep() {
      return s.rep
    },
    // Players riding (1-3). Set before reset() for a new run (the float depends on it); mid-run it changes what money moves next.
    get crew() {
      return size
    },
    setCrew(n) {
      size = crewOf(n)
      // Before any money has moved (the crew is still sitting down), the float follows the crew size.
      if (KINDS.every((k) => !ledger[k])) s.cash = s.float = floatOf()
    },
    get pot() {
      return pot()
    },

    fare: (n = 1) => (counts.fares += n, gain('fares', route.fare * n * pot())),
    // Phase 17a: a Ledger entry earned by `player` (bit of shared/daily.js KINDS).
    mark(player, bit) {
      if (player >= 0 && player < marks.length && bit >= 0 && bit < 15) marks[player] |= 1 << bit
    },
    // Phase 17a: one crossing of the limited bridge ended (clean = no fine).
    bridge(clean) {
      counts.bridges++
      if (clean) counts.bridgesClean++
    },
    // Arrest bounty by poster tier (0 = lowest this route pays).
    bounty(tier = 0, player = 0, bit = -1) {
      counts.bounties++
      if (bit >= 0) this.mark(player, bit)
      const t = route.bountyTiers
      return gain('bounties', t[clamp(Math.round(tier), 0, t.length - 1)] * earn(), player)
    },
    // Personal-bonus points that are not money (Smooth Stop, green time, clean shovels, rescues).
    credit(player, points) {
      if (points > 0 && player >= 0 && player < tally.length) tally[player] += points
    },
    banditDown(player = 0) {
      counts.bandits++
      return gain('bandits', (route.banditDrop ?? cfg.banditDrop) * earn(), player)
    },
    wrongArrest() {
      counts.wrongArrest++
      return take('wrongArrest', cfg.penalty.wrongArrest)
    },
    // An outlaw slipped through: takes a share of the cash box, up to the cap.
    robbed() {
      counts.robbed++
      const [lo, hi] = cfg.penalty.robbery
      return take('robbed', Math.max(0, s.cash) * (lo + random() * (hi - lo)) * (solo() ? CREW_SIZE.solo.robbery : 1))
    },
    // Phase 15: a bounded loss from a special bandit or an event ('shed' | 'blast' | 'herd'): what the box can cover, never below $0.
    fine(kind, amount) {
      counts[kind] = (counts[kind] ?? 0) + 1
      return take(kind, amount)
    },
    // Phase 15: a reward for foiling one (money only); it counts toward the player's personal share like a bounty.
    saved(amount, player = 0) {
      return gain('bandits', amount * earn(), player)
    },
    leftBehind() {
      counts.leftBehind++
      return take('leftBehind', cfg.penalty.leftBehind)
    },

    // --- Coal and water: paid from the cash box; coal can go on credit (the cash box then shows negative) ---
    creditLimit() {
      return Math.round(route.coalPerLeg * cfg.loan.legs)
    },
    coalQuote(coal, tender) {
      const missing = Math.max(0, tender - coal)
      const afford = Math.floor((s.cash + this.creditLimit()) / perShovel + 1e-9)
      const shovels = Math.min(Math.floor(missing), Math.max(0, afford))
      const cost = Math.ceil(shovels * perShovel - 1e-9)
      const credit = Math.max(0, cost - Math.max(0, s.cash)) // the part the cash box cannot pay: goes on the loan
      return { missing: Math.floor(missing), shovels, cost, credit, full: Math.ceil(Math.floor(missing) * perShovel - 1e-9) }
    },
    buyCoal(coal, tender) {
      const q = this.coalQuote(coal, tender)
      if (q.shovels <= 0) return 0
      ledger.coal += q.cost
      s.cash -= q.cost
      if (q.credit > 0) {
        s.loan += q.credit
        counts.loans++
      }
      emit('coal', -q.cost, 0)
      if (q.credit > 0) emit('loan', q.credit, 0)
      return q.shovels
    },
    buyWater(missing) {
      const cost = Math.round(cfg.waterPrice * missing)
      if (cost <= 0) return true
      if (s.cash < cost) return false
      take('water', cost)
      return true
    },
    // Kept for callers: "the loan" is now just buying coal when the cash box is short.
    canLoan(coal, tender) {
      const q = this.coalQuote(coal, tender)
      return q.shovels > 0 && q.credit > 0
    },
    takeLoan(coal, tender) {
      return this.buyCoal(coal, tender)
    },
    // The rescue tow: a share of the cash box (at least the minimum, or what is there) and a reputation hit.
    tow() {
      counts.tows++
      s.rep += cfg.tow.rep
      return take('tow', this.towCost())
    },
    towCost: () => Math.max(0, Math.min(s.cash, Math.max(cfg.tow.min, Math.round(s.cash * cfg.tow.share * (solo() ? CREW_SIZE.solo.tow : 1))))),

    // The books at the end of the run -> the saveable result.
    // seatIds: the seats the payout is split between (co-op: those who rode; default every tally slot).
    // weights: each seat's share of the TEAM pool (default equal): a player who joined at a later stop earns less of it.
    result({ aboard = 0, time = s.time, legs = route.legs, seatIds = null, weights = null } = {}) {
      const fullness = clamp(aboard / route.fullAt, 0, 1)
      const share = clamp((fullness - 0.5) / 0.5, 0, 1) // 0% at half full or less, 100% when full
      const bonus = Math.round(route.bonus * share * pot())
      // The borrowed principal is already out of the cash box (it shows negative); only the interest is still due.
      const interest = Math.ceil(s.loan * cfg.loan.interest - 1e-9)
      const repay = s.loan + interest
      const gross = s.cash + bonus
      const net = Math.max(0, gross - interest)
      const team = Math.round(net * cfg.split.team)
      const personal = net - team
      const ids = seatIds ?? Array.from(tally, (_, i) => i)
      const total = ids.reduce((a, i) => a + tally[i], 0)
      const n = ids.length
      const playersOut = []
      let given = 0
      let givenTeam = 0
      const wts = ids.map((_, i) => Math.max(0, weights?.[i] ?? 1))
      const wsum = wts.reduce((a, b) => a + b, 0) || n
      if (!(wts.reduce((a, b) => a + b, 0) > 0)) wts.fill(1)
      for (let i = 0; i < n; i++) {
        const last = i === n - 1
        const share_i = total > 0 ? tally[ids[i]] / total : 1 / n
        const personalPart = last ? personal - given : Math.round(personal * share_i)
        given += personalPart
        const teamPart = last ? team - givenTeam : Math.round(team * (wts[i] / wsum))
        givenTeam += teamPart
        playersOut.push({ id: ids[i], points: Math.round(tally[ids[i]]), team: teamPart, personal: personalPart, total: teamPart + personalPart, ledger: marks[ids[i]] | 0 })
      }
      return {
        version: 1,
        route: route.id,
        routeName: route.name,
        legs,
        time: Math.round(time),
        float: s.float,
        crew: size,
        pot: pot(),
        ledger: { ...ledger },
        counts: { ...counts },
        bonus: { amount: bonus, fullness, share, aboard, fullAt: route.fullAt },
        loan: { principal: s.loan, repay, interest },
        cashBox: s.cash,
        unpaidLoan: Math.max(0, interest - gross),
        net,
        team,
        personal,
        players: playersOut,
        rep: s.rep,
      }
    },
  }
}
