// Run: npx esbuild scripts/economy-test.mjs --bundle --platform=node --format=esm --define:import.meta.env.VITE_DEV_MODE='"false"' --outfile=%TEMP%/eco.mjs && node %TEMP%/eco.mjs
import { createEconomy as make } from '../src/run/economy.js'
import { CREW_SIZE, ECONOMY } from '../src/config.js'
// Fixed route numbers so the arithmetic checks do not move with tuning.
const ROUTE = { ...ECONOMY.routes[0], banditDrop: 15, shovelsPerLeg: 18, fullAt: 10, bountyTiers: [100, 150] }
// A solo run (no AI crew): the bigger float, the softer robbery and tow (CREW_SIZE.solo). Crew sizes are checked at the end.
const S = CREW_SIZE.solo
const FLOAT = Math.round(ROUTE.float * S.float)
const createEconomy = (o = {}) => make({ route: ROUTE, crew: 1, ...o })
let fails = 0
const eq = (a, b, m) => { if (a !== b) { fails++; console.log('FAIL', m, a, '!=', b) } else console.log('ok  ', m, a) }

// A good run: 2 boarding stops of 4, one arrest, 3 bandits, coal top-up.
let e = createEconomy({ random: () => 0.5 })
eq(e.cash, FLOAT, 'solo float (x1.5)')
e.fare(4); e.fare(4); eq(e.ledger.fares, 120, 'fares 8 x 15')
e.bounty(0); eq(e.ledger.bounties, 100, 'bounty tier 0')
e.bounty(9); eq(e.ledger.bounties, 250, 'bounty clamps to the top tier')
for (let i = 0; i < 3; i++) e.banditDown(); eq(e.ledger.bandits, 45, '3 bandits')
let q = e.coalQuote(4, 24); eq(q.missing, 20, 'missing shovels'); eq(q.cost, q.full, 'can afford a full tender')
const sh = e.buyCoal(4, 24); eq(sh, 20, 'bought 20'); eq(e.ledger.coal, 23, 'coal cost $23 (20 x 20/18)')
eq(e.wrongArrest(), 75, 'wrong arrest -75')
const before = e.cash; const rob = e.robbed(); eq(rob, Math.round(before * 0.14 * S.robbery), 'robbed 14% x solo share (rng .5)')
let r = e.result({ aboard: 10 })
eq(r.bonus.amount, 50, 'full coaches -> full bonus')
eq(r.float + r.ledger.fares + r.ledger.bounties + r.ledger.bandits - r.ledger.wrongArrest - r.ledger.robbed - r.ledger.leftBehind - r.ledger.tow - r.ledger.coal - r.ledger.water + r.bonus.amount - r.loan.interest, r.net, 'rows add up to net')
eq(r.team + r.personal, r.net, 'team + personal = net'); eq(r.players[0].total, r.net, 'solo gets both')

// Bonus scaling.
for (const [a, want] of [[0, 0], [5, 0], [6, 10], [7.5, 25], [10, 50], [14, 50]]) eq(createEconomy().result({ aboard: a }).bonus.amount, want, `bonus at ${a} aboard`)

// Cash box never negative; penalties take what is there.
e = createEconomy(); e.wrongArrest(); e.wrongArrest(); eq(e.cash, 0, 'cash floor 0'); eq(e.ledger.wrongArrest, FLOAT, 'only what was there')

// Loan: coal bought with an empty cash box goes on credit, the cash box shows NEGATIVE, only the 25% interest is due at the payout.
e = createEconomy(); e.buyCoal(0, 24); eq(e.cash, FLOAT - Math.ceil(24 * 20 / 18 - 1e-9), 'spent the float on a full tender')
eq(e.canLoan(1, 24), true, 'loan offered when dry and broke')
const ls = e.takeLoan(1, 24); eq(ls > 0, true, 'coal bought on credit'); eq(e.cash < 0, true, 'cash box shows negative'); eq(e.loanOwed > 0, true, 'principal recorded')
eq(e.cash >= -e.creditLimit(), true, 'never past the credit limit')
const owed = e.loanOwed
r = e.result({ aboard: 10 }); eq(r.loan.interest, Math.ceil(owed * 0.25), 'interest 25%'); eq(r.loan.repay, owed + r.loan.interest, 'repay = principal + interest'); eq(r.net, Math.max(0, e.cash + 50 - r.loan.interest), 'net after interest')
e = createEconomy(); e.fare(2); eq(e.canLoan(1, 24), false, 'no loan needed with cash in the box')

// Tow: 30% of the box, at least $50 (or what is there), reputation hit.
e = createEconomy(); e.fare(10); eq(e.cash, FLOAT + 150, 'cash'); eq(e.tow(), Math.max(50, Math.round((FLOAT + 150) * 0.3 * S.tow)), 'tow 30% x solo share, at least $50'); eq(e.rep, -10, 'rep hit')
e = createEconomy(); eq(e.tow(), FLOAT, 'tow takes at most the box'); 

// Co-op split by tally.
e = createEconomy({ players: 2, crew: 2 }); e.fare(8); e.banditDown(0); e.banditDown(0); e.banditDown(1); r = e.result({ aboard: 10 })
eq(r.players[0].total + r.players[1].total, r.net, 'two players add up'); console.log(JSON.stringify(r.players))

// Crew size: a duo/trio starts with the route's own float; fares, the bonus and bounties grow with the crew; nothing else does.
for (const n of [2, 3]) {
  e = createEconomy({ players: n, crew: n })
  eq(e.cash, ROUTE.float, `crew ${n}: the route's float`)
  eq(e.fare(1), Math.round(15 * CREW_SIZE.pot[n]), `crew ${n}: fare x pot`)
  eq(e.bounty(0), Math.round(100 * CREW_SIZE.bounty[n]), `crew ${n}: bounty x crew`)
  eq(e.result({ aboard: 10 }).bonus.amount, Math.round(50 * CREW_SIZE.pot[n]), `crew ${n}: bonus x pot`)
  eq(e.coalQuote(0, 18).cost, 20, `crew ${n}: coal costs the same`)
}
// A friend sitting down before anything moved: the float follows the crew; after the first fare it no longer changes.
e = createEconomy(); e.setCrew(2); eq(e.cash, ROUTE.float, 'float follows the crew before money moves')
e.fare(1); e.setCrew(1); eq(e.cash, ROUTE.float + Math.round(15 * CREW_SIZE.pot[2]), 'and stays once it has')
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0)
