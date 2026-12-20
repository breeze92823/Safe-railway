// Run: npx esbuild scripts/economy-test.mjs --bundle --platform=node --format=esm --define:import.meta.env.VITE_DEV_MODE='"false"' --outfile=%TEMP%/eco.mjs && node %TEMP%/eco.mjs
import { createEconomy as make } from '../src/run/economy.js'
import { ECONOMY } from '../src/config.js'
// Fixed route numbers so the arithmetic checks do not move with tuning.
const ROUTE = { ...ECONOMY.routes[0], banditDrop: 15, shovelsPerLeg: 18, fullAt: 10, bountyTiers: [100, 150] }
const createEconomy = (o = {}) => make({ route: ROUTE, ...o })
let fails = 0
const eq = (a, b, m) => { if (a !== b) { fails++; console.log('FAIL', m, a, '!=', b) } else console.log('ok  ', m, a) }

// A good run: 2 boarding stops of 4, one arrest, 3 bandits, coal top-up.
let e = createEconomy({ random: () => 0.5 })
eq(e.cash, 20, 'float')
e.fare(4); e.fare(4); eq(e.ledger.fares, 120, 'fares 8 x 15')
e.bounty(0); eq(e.ledger.bounties, 100, 'bounty tier 0')
e.bounty(9); eq(e.ledger.bounties, 250, 'bounty clamps to the top tier')
for (let i = 0; i < 3; i++) e.banditDown(); eq(e.ledger.bandits, 45, '3 bandits')
let q = e.coalQuote(4, 24); eq(q.missing, 20, 'missing shovels'); eq(q.cost, q.full, 'can afford a full tender')
const sh = e.buyCoal(4, 24); eq(sh, 20, 'bought 20'); eq(e.ledger.coal, 23, 'coal cost $23 (20 x 20/18)')
eq(e.wrongArrest(), 75, 'wrong arrest -75')
const before = e.cash; const rob = e.robbed(); eq(rob, Math.round(before * 0.14), 'robbed 14% (rng .5)')
let r = e.result({ aboard: 10 })
eq(r.bonus.amount, 50, 'full coaches -> full bonus')
eq(r.float + r.ledger.fares + r.ledger.bounties + r.ledger.bandits - r.ledger.wrongArrest - r.ledger.robbed - r.ledger.leftBehind - r.ledger.tow - r.ledger.coal - r.ledger.water + r.bonus.amount - r.loan.repay, r.net, 'rows add up to net')
eq(r.team + r.personal, r.net, 'team + personal = net'); eq(r.players[0].total, r.net, 'solo gets both')

// Bonus scaling.
for (const [a, want] of [[0, 0], [5, 0], [6, 10], [7.5, 25], [10, 50], [14, 50]]) eq(createEconomy().result({ aboard: a }).bonus.amount, want, `bonus at ${a} aboard`)

// Cash box never negative; penalties take what is there.
e = createEconomy(); e.wrongArrest(); e.wrongArrest(); eq(e.cash, 0, 'cash floor 0'); eq(e.ledger.wrongArrest, 20, 'only what was there')

// Loan: only when short and low, one leg, repaid +25%.
e = createEconomy(); e.buyCoal(0, 24); eq(e.cash, 0, 'spent the float on coal ($20 buys 18)'); 
eq(e.canLoan(1, 24), true, 'loan offered when dry and broke')
const ls = e.takeLoan(1, 24); eq(ls, 18, 'loan = one leg'); eq(e.loanOwed, 20, 'owed principal')
r = e.result({ aboard: 10 }); eq(r.loan.repay, 25, 'repay 20 + 25%'); eq(r.net, Math.max(0, 0 + 50 - 25), 'net after repay')
e = createEconomy(); e.fare(2); eq(e.canLoan(1, 24), false, 'no loan with $50 in the box')

// Tow: 30% of the box, at least $50 (or what is there), reputation hit.
e = createEconomy(); e.fare(10); eq(e.cash, 170, 'cash'); eq(e.tow(), 51, 'tow 30% of 170'); eq(e.rep, -10, 'rep hit')
e = createEconomy(); eq(e.tow(), 20, 'tow takes at most the box'); 

// Co-op split by tally.
e = createEconomy({ players: 2 }); e.fare(8); e.banditDown(0); e.banditDown(0); e.banditDown(1); r = e.result({ aboard: 10 })
eq(r.players[0].total + r.players[1].total, r.net, 'two players add up'); console.log(JSON.stringify(r.players))
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0)
