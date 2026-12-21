// Run: npx esbuild scripts/save-test.mjs --bundle --platform=node --format=esm --define:import.meta.env.VITE_DEV_MODE='"false"' --define:import.meta.env.DEV=false --define:import.meta.env.VITE_SAVE_URL='""' --outfile=%TEMP%/save.mjs && node %TEMP%/save.mjs
// The client's save rules (src/save/progress.js); the backend mirrors them (test/Railway.test.ts).
import { apply as applyRaw, fresh, levelOf, migrate, payoutOf } from '../src/save/progress.js'
import { LEDGER, SAVE, SHOP, levelPrice } from '../src/config.js'
import { DAY_MS, contractsFor, dailyFor, dayOf } from '../src/shared/daily.js'
const DAY = 20800 // a fixed UTC day for every op below
const apply = (p, o, x) => applyRaw(p, o, { now: DAY * DAY_MS + 5000, ...x })
const CONTRACTS_ON = LEDGER.contracts
LEDGER.contracts = 0 // the older checks below are about money and unlocks: no contract pays into them
let fails = 0
const eq = (a, b, m) => { if (a !== b) { fails++; console.log('FAIL', m, a, '!=', b) } else console.log('ok  ', m, a) }
const run = (net) => { const team = Math.round(net * 0.7); return { version: 1, route: 1, legs: 3, time: 500, net, team, personal: net - team, players: [{ id: 0, team, personal: net - team, total: net }], ledger: {}, bonus: { amount: 0 }, loan: { repay: 0 }, rep: -10 } }
let id = 0
const op = (o) => ({ id: `o${++id}`, ...o })

const p = fresh()
eq(p.equipped.gun, 'revolver', 'starts with the revolver')
eq(apply(p, op({ kind: 'payout', run: run(500) })).delta, 500, 'payout into the wallet')
eq(p.runs, 1, 'a run counted'); eq(p.rep, -10, 'reputation kept'); eq(p.history[0].paid, 500, 'history keeps what was paid')
eq(payoutOf({ ...run(300), team: 1 }), -1, 'books that do not add up pay nothing')
eq(apply(p, op({ kind: 'buy', item: 'lasso2' })).reason, 'funds', 'cannot buy past the wallet')
eq(apply(p, op({ kind: 'buy', item: 'rifle' })).delta, -450, 'rifle bought'); eq(p.equipped.gun, 'rifle', 'and worn at once')
eq(apply(p, op({ kind: 'buy', item: 'rifle' })).reason, 'owned', 'not twice')
eq(apply(p, op({ kind: 'equip', slot: 'paint', item: 'paint-navy' })).reason, 'item', 'cannot wear what is not owned')
eq(apply(p, op({ kind: 'equip', slot: 'gun', item: 'rifle' })).reason, 'same', 'equipping the same thing saves nothing')
const o = op({ kind: 'payout', run: run(100) }); apply(p, o); eq(apply(p, o).reason, 'dup', 'an op applies once')
eq(p.wallet, 150, 'wallet 500 - 450 + 100')
const m = migrate({ wallet: -5, owned: ['rifle', 'gatling'], equipped: { gun: 'rifle' }, train: { tender: { paid: { me: 1100 } }, bogus: {} }, version: 0 })
eq(m.wallet, 0, 'negative wallet cleaned'); eq(m.owned.includes('gatling'), false, 'unknown items dropped'); eq(!!m.train.tender && !m.train.bogus, true, 'train upgrades kept, junk dropped')
const acct = fresh(); const g = fresh(); g.wallet = 300; g.owned.push('rifle'); g.equipped.gun = 'rifle'; g.runs = 2
eq(apply(acct, op({ kind: 'migrate', guestId: 'g-1', guest: g })).delta, 300, 'guest wallet joins the account')
eq(acct.equipped.gun, 'rifle', 'guest choice carried'); eq(apply(acct, op({ kind: 'migrate', guestId: 'g-1', guest: g })).reason, 'dup', 'never twice')

// --- Phase 11: schema v2 (routes) ---
const r1 = (aboard, o = {}) => ({ ...run(300), bonus: { amount: 0, aboard }, counts: { tows: 0 }, rep: 0, ...o })
let q = fresh()
eq(q.routes.unlocked.join(), '1', 'a new save has Route 1 only')
eq(apply(q, op({ kind: 'payout', run: { ...r1(9), route: 2 } })).reason, 'locked', 'a payout for a locked route is refused')
eq(apply(q, op({ kind: 'select', route: 2 })).reason, 'locked', 'cannot select a locked route')
let r = apply(q, op({ kind: 'payout', run: r1(3) })); eq(q.routes.unlocked.join(), '1', 'a thin train does not unlock Route 2'); eq(q.rep, 0, 'no reputation for a thin train')
r = apply(q, op({ kind: 'payout', run: r1(7) })); eq(q.rep, 5, 'a good run earns +5'); eq(q.routes.unlocked.join(), '1,2', 'Route 2 unlocks after a good Route 1'); eq(r.unlocked.join(), '2', 'the payout says what it unlocked')
eq(q.routes.best[1], 300, 'best payout kept per route')
eq(apply(q, op({ kind: 'select', route: 2 })).ok, true, 'select an unlocked route'); eq(q.routes.selected, 2, 'selected')
eq(apply(q, op({ kind: 'payout', run: { ...r1(9), route: 2 } })).ok, true, 'Route 2 pays once unlocked')
let t = fresh(); apply(t, op({ kind: 'payout', run: r1(9, { counts: { tows: 1 }, rep: -10 }) })); eq(t.routes.unlocked.join(), '1', 'a towed run does not unlock Route 2'); eq(t.rep, -10, 'the tow costs reputation')
// v1 -> v2
const v1 = { version: 1, wallet: 120, owned: ['revolver', 'rifle'], equipped: { gun: 'rifle' }, train: {}, rep: 5, runs: 3, bestPayout: 400, history: [{ route: 1, net: 250, paid: 250 }], applied: [], migrated: [] }
const mm = migrate(v1)
eq(mm.version, SAVE.version, 'v1 loads as current'); eq(mm.routes.unlocked.join(), '1,2', 'a v1 save that finished a run has Route 2'); eq(mm.routes.best[1], 400, 'best rebuilt'); eq(mm.wallet, 120, 'wallet kept'); eq(mm.equipped.gun, 'rifle', 'items kept')
eq(migrate({ version: 1, wallet: 5 }).routes.unlocked.join(), '1', 'a v1 save with no runs stays on Route 1')
eq(migrate({ routes: { unlocked: [1, 9, 2], selected: 2, best: { 7: 5 } }, version: 2 }).routes.unlocked.join(), '1,2', 'unknown routes dropped')
// --- Phase 12: schema v3 (onboarding) ---
const v2old = { version: 2, wallet: 80, owned: ['revolver'], equipped: {}, train: {}, routes: { unlocked: [1, 2], best: { 1: 300 }, selected: 1 }, rep: 5, runs: 2, bestPayout: 300, history: [{ route: 1, net: 250, paid: 250 }], applied: [], migrated: [] }
const m3 = migrate(v2old)
eq(m3.version, SAVE.version, 'v2 loads as current'); eq(m3.onboarding.done, true, 'a v2 save with runs skips the tutorial'); eq(m3.onboarding.rewarded, true, '...and has no tip to claim'); eq(m3.wallet, 80, 'v2 wallet kept')
const v2new = migrate({ version: 2, wallet: 0 }); eq(v2new.onboarding.done, false, 'a v2 save with no runs still gets the tutorial')
eq(migrate({ version: 3, onboarding: { taught: 9999, done: 'yes' } }).onboarding.taught, 63, 'taught bits bounded'); eq(migrate({ version: 3, onboarding: { done: 'yes' } }).onboarding.done, false, 'only a real true counts as done')
let n = fresh()
eq(apply(n, op({ kind: 'onboard', taught: 3 })).ok, true, 'lessons saved'); eq(n.onboarding.taught, 3, 'bits ORed'); apply(n, op({ kind: 'onboard', taught: 4 })); eq(n.onboarding.taught, 7, 'bits only ever added')
eq(apply(n, op({ kind: 'onboard', taught: 0 })).reason, 'same', 'zero changes nothing'); eq(n.onboarding.taught, 7, 'no op lowers a lesson')
eq(apply(n, op({ kind: 'reset' })).reason, 'kind', 'there is no reset op')
const tr = apply(n, op({ kind: 'payout', run: r1(7), tutorial: true })); eq(tr.tip, 100, 'the first tutorial payout carries the tip'); eq(n.wallet, 400, 'wallet = payout + tip'); eq(n.onboarding.done && n.onboarding.rewarded, true, 'onboarding done')
const tr2 = apply(n, op({ kind: 'payout', run: r1(7), tutorial: true })); eq(tr2.tip, 0, 'the tip is never paid twice'); eq(n.wallet, 700, 'second payout is plain')
let sk = fresh(); apply(sk, op({ kind: 'skip' })); eq(sk.onboarding.done, true, 'skip finishes onboarding'); eq(apply(sk, op({ kind: 'payout', run: r1(7), tutorial: true })).tip, 0, 'a skipper forfeits the tip')
let pl = fresh(); eq(apply(pl, op({ kind: 'payout', run: r1(7) })).tip, 0, 'a payout without the tutorial flag gets no tip'); eq(pl.onboarding.done, true, 'but any payout ends onboarding')
let r2t = fresh(); r2t.routes.unlocked.push(2); eq(apply(r2t, op({ kind: 'payout', run: { ...r1(9), route: 2 }, tutorial: true })).tip, 0, 'the tip is Route 1 only')
// --- Gradual lessons: onboarding.lessons (op `lesson`), apart from the first payout's bits ---
const ls = fresh(); apply(ls, op({ kind: 'payout', run: r1(7), tutorial: true })); eq(ls.onboarding.lessons, 0, 'the first payout leaves the later lessons')
eq(apply(ls, op({ kind: 'lesson', bit: 1 })).ok, true, 'a lesson is saved'); eq(ls.onboarding.lessons, 1, 'lesson bit set')
eq(apply(ls, op({ kind: 'lesson', bit: 1 })).reason, 'same', 'twice = same'); eq(apply(ls, op({ kind: 'lesson', bit: 0 })).reason, 'same', 'zero = same')
apply(ls, op({ kind: 'payout', run: r1(7) })); eq(ls.onboarding.lessons, 1, 'a payout keeps the lessons')
eq(migrate({ version: 5, runs: 3, onboarding: { taught: 63, done: true, rewarded: true } }).onboarding.lessons, 255, 'a veteran save has every lesson')
eq(migrate({ version: 5, runs: 1, onboarding: { taught: 63, done: true, rewarded: true } }).onboarding.lessons, 0, 'one run in: the lessons still come')
eq(migrate(JSON.parse(JSON.stringify(ls))).onboarding.lessons, 1, 'lessons survive a reload')
const lg = fresh(); const lgg = fresh(); lgg.onboarding.lessons = 1; apply(lg, op({ kind: 'migrate', guestId: 'g-lesson', guest: lgg })); eq(lg.onboarding.lessons, 1, 'a guest\'s lessons join the account')
const ga = fresh(); const gg = fresh(); gg.onboarding = { taught: 15, done: true, rewarded: true }; apply(ga, op({ kind: 'migrate', guestId: 'g-9', guest: gg })); eq(ga.onboarding.done, true, 'a guest who finished joins the account as done')

// --- Phase 17a: the Outlaw Ledger, the daily poster, contracts ---
LEDGER.contracts = CONTRACTS_ON
const lrun = (route, o = {}) => {
  const r = r1(9, { route, time: 600, ...o })
  r.stats = { arrests: 0, wrong: 0, bandits: 0, robbed: 0, bridges: 0, bridgesClean: 0, boss: 0, ...(o.stats ?? {}) }
  r.players = [{ id: 0, team: r.team, personal: r.personal, total: r.net, ledger: o.mask ?? 0 }]
  return r
}
const bit = (...b) => b.reduce((a, x) => a | (1 << x), 0)
let L = fresh()
eq(L.ledger.seen, 0, 'a new save has an empty ledger')
let lr = apply(L, op({ kind: 'payout', run: lrun(1, { net: 10, team: 7, personal: 3, mask: bit(1, 2), stats: { arrests: 2 } }) }))
eq(L.ledger.seen, bit(1, 2), 'two arrests fill two ledger entries'); eq(lr.ledger.kinds.join(), '1,2', 'the payout names the new entries')
lr = apply(L, op({ kind: 'payout', run: lrun(1, { mask: bit(1, 2, 3, 4, 5), stats: { arrests: 1 } }) }))
eq(L.ledger.seen, bit(1, 2, 3), 'a forged mask adds no more kinds than the run had arrests')
L = fresh()
lr = apply(L, op({ kind: 'payout', run: lrun(1, { mask: bit(1, 12), stats: { arrests: 5 } }) }))
eq(L.ledger.seen, bit(1), 'an accomplice entry is refused on Route 1')
lr = apply(L, op({ kind: 'payout', run: lrun(4, { mask: bit(13), stats: { arrests: 5 } }) })); eq(L.ledger.seen & bit(13), 0, 'a boss entry is refused below Route 5 and with no boss kill')
L.routes.unlocked = [1, 2, 3, 4, 5]; L.rep = 99
lr = apply(L, op({ kind: 'payout', run: lrun(5, { mask: bit(13, 12), stats: { arrests: 1, boss: 1 } }) })); eq(L.ledger.seen & bit(13), bit(13), 'a boss kill on Route 5 fills the boss entry')
// A page: all six of page 0 = the cosmetic and the money, once
L = fresh()
const before = L.wallet
lr = apply(L, op({ kind: 'payout', run: lrun(1, { net: 10, team: 7, personal: 3, mask: bit(0, 1, 2, 3, 4, 5), stats: { arrests: 6 } }) }))
eq(lr.ledger.pages.join(), '0', 'six kinds finish page 1'); eq(L.owned.includes('paint-gilt'), true, 'the page pays its cosmetic'); eq(L.wallet - before, 10 + LEDGER.pages[0].bonus + lr.ledger.contracts.reduce((a, c) => a + c.paidNow, 0), 'and a little money')
lr = apply(L, op({ kind: 'payout', run: lrun(1, { net: 10, team: 7, personal: 3, mask: bit(0, 1), stats: { arrests: 2 } }) })); eq(lr.ledger.pages.length, 0, 'a page pays once')
eq(apply(L, op({ kind: 'buy', item: 'coat-marshal' })).reason, 'item', 'a Ledger cosmetic cannot be bought')
eq(migrate({ ...L, owned: [...L.owned, 'coat-marshal'] }).owned.includes('coat-marshal'), false, 'nor listed into a save by hand')
eq(migrate(L).owned.includes('paint-gilt'), true, 'the finished page keeps its cosmetic through a reload')
// The daily poster pays once a day; the day comes from the clock
L = fresh(); L.routes.unlocked = [1, 2]
lr = apply(L, op({ kind: 'payout', run: lrun(2, { mask: bit(14), stats: { arrests: 1 } }) }), { now: 20800 * DAY_MS + 9 }); eq(lr.ledger.daily, LEDGER.daily.pay[2], 'the daily poster pays its money')
lr = apply(L, op({ kind: 'payout', run: lrun(2, { mask: bit(14), stats: { arrests: 1 } }) }), { now: 20800 * DAY_MS + 99999 }); eq(lr.ledger.daily, 0, 'but only once the same day')
lr = apply(L, op({ kind: 'payout', run: lrun(2, { mask: bit(14), stats: { arrests: 1 } }) }), { now: 20801 * DAY_MS + 3 }); eq(lr.ledger.daily, LEDGER.daily.pay[2], 'a new UTC day, a new poster')
eq(JSON.stringify(dailyFor(20800, 3)), JSON.stringify(dailyFor(20800, 3)), 'the poster is the same for everyone'); eq(dailyFor(20800, 3).stop < 2, true, 'it waits at a stop with a crowd')
eq(dailyFor(20800, 3).kind !== dailyFor(20801, 3).kind || dailyFor(20800, 3).seed !== dailyFor(20801, 3).seed, true, 'and changes with the day')
// Contracts: three, the same for the same day, progress sums over the day, each pays once
const cs = contractsFor(DAY, 1) // a fresh save opens its day at top 1
eq(cs.length, 3, 'three contracts a day'); eq(JSON.stringify(cs), JSON.stringify(contractsFor(DAY, 1)), 'same for everyone'); eq(contractsFor(DAY, 1).every((c) => c.id !== 'bridge'), true, 'no bridge contract before Route 3')
let C = fresh()
const first = cs[0]
const stats = { arrest: { arrests: 3 }, bandits: { bandits: 6 }, aboard: { bridgesClean: 0 }, clean: {}, earn: {}, bridge: {} }
const lc = (o, runNo = 0) => lrun(1, { net: 1000, team: 700, personal: 300, bonus: { amount: 0, aboard: 20 }, tows: 0, stats: o, time: 600 + runNo })
let paid = 0
for (let k = 0; k < 4; k++) { const r = apply(C, op({ kind: 'payout', run: lc({ arrests: 3, bandits: 6, wrong: 0 }, k) })); paid += r.ledger.contracts.reduce((a, c) => a + c.paidNow, 0) }
eq(C.ledger.paid, 7, 'four good runs finish all three contracts'); eq(paid, cs.reduce((a, c) => a + c.pay, 0), 'and each pays exactly once')
let W = fresh(); const rw = apply(W, op({ kind: 'payout', run: lc({ arrests: 3, wrong: 1 }, 0) })); eq(rw.ledger.contracts.find((c, i) => cs[i].id === 'arrest')?.have ?? 0, 0, 'wrong arrests count for nothing toward the no-wrongful-arrest contract')
const nextDay = apply(C, op({ kind: 'payout', run: lc({ arrests: 3, bandits: 6 }, 9) }), { now: 20801 * DAY_MS + 5 }); eq(C.ledger.day, 20801, 'a new day resets the contracts'); eq(nextDay.ledger.contracts.every((c) => c.have <= c.n), true, 'progress never passes the goal')
// guests: a hand-edited guest ledger brings at most 5 kinds, never a page, no money
const acct2 = fresh(); const gl = fresh(); gl.ledger.seen = 0x7fff; gl.ledger.claimed = 7; gl.owned.push('paint-gilt'); const w0 = acct2.wallet
apply(acct2, op({ kind: 'migrate', guestId: 'g-L', guest: gl })); eq(acct2.owned.includes('paint-gilt'), false, 'a guest cannot bring a Ledger cosmetic'); eq(acct2.ledger.seen === 0x1f, true, 'a guest brings at most five entries'); eq(acct2.ledger.claimed, 0, 'and no claimed pages'); eq(acct2.wallet, w0, 'and no money')
// v3 -> v4
const v3 = migrate({ version: 3, wallet: 50, runs: 2, history: [], routes: { unlocked: [1, 2], best: {}, selected: 1 }, onboarding: { taught: 63, done: true, rewarded: true } })
eq(v3.version, SAVE.version, 'v3 loads as current'); eq(v3.ledger.seen, 0, 'with an empty ledger'); eq(v3.wallet, 50, 'and the wallet kept')

// --- Part D: pdV4 -> v5, upgrade levels, route locks ---
const pdV4 = migrate({ version: 4, wallet: 10, owned: ['revolver', 'rifle'], levels: { rifle: 3 } })
eq(pdV4.version, SAVE.version, 'v4 loads as current'); eq(JSON.stringify(pdV4.levels), '{}', 'a v4 save starts every item at level 1')
const PD_IT = new Map(SHOP.items.map((i) => [i.id, i]))
eq(levelPrice(PD_IT.get('brake'), 2), 1600, 'brake level 2 = $900 x 1.8, to $50'); eq(levelPrice(PD_IT.get('brake'), 5), 9450, 'brake level 5')
let PD = fresh(); PD.wallet = 100000; PD.routes.unlocked = [1, 2]
const pdAp = (op) => applyRaw(PD, { id: `t${Math.random()}`, ...op })
eq(pdAp({ kind: 'buy', item: 'rifle', level: 2 }).reason, 'level', 'no level 2 of an item not owned')
eq(pdAp({ kind: 'buy', item: 'rifle' }).ok, true, 'rifle bought (level 1)'); eq(levelOf(PD, 'rifle'), 1, 'level 1')
eq(pdAp({ kind: 'buy', item: 'rifle', level: 3 }).reason, 'level', 'no skipping a level')
let pdW0 = PD.wallet; eq(pdAp({ kind: 'buy', item: 'rifle', level: 2 }).ok, true, 'level 2'); eq(pdW0 - PD.wallet, levelPrice(PD_IT.get('rifle'), 2), 'paid the level price')
for (const n of [3, 4, 5]) pdAp({ kind: 'buy', item: 'rifle', level: n })
eq(levelOf(PD, 'rifle'), 5, 'up to level 5'); eq(pdAp({ kind: 'buy', item: 'rifle', level: 6 }).ok, false, 'never past the max')
eq(pdAp({ kind: 'buy', item: 'tender', level: 2 }).reason, 'level', 'the tender has no levels')
eq(pdAp({ kind: 'buy', item: 'shotgun' }).reason, 'route', 'the shotgun waits for Route 3')
eq(pdAp({ kind: 'buy', item: 'plates' }).reason, 'route', 'the plates wait for Route 5')
eq(pdAp({ kind: 'buy', item: 'paint-dust' }).reason, 'finish', 'a route set waits for that route to be finished')
PD.routes.unlocked.push(3); PD.routes.best[1] = 250
eq(pdAp({ kind: 'buy', item: 'shotgun' }).ok, true, 'shotgun once Route 3 is open'); eq(PD.equipped.gun, 'shotgun', 'and in hand')
eq(pdAp({ kind: 'buy', item: 'paint-dust' }).ok, true, 'the Route 1 set after a Route 1 payout')
PD.wallet = 10; eq(pdAp({ kind: 'buy', item: 'shotgun', level: 2 }).reason, 'funds', 'a level needs the money')
const pdBack = migrate(JSON.parse(JSON.stringify(PD))); eq(levelOf(pdBack, 'rifle'), 5, 'levels survive a reload')
const pdForged = migrate({ ...JSON.parse(JSON.stringify(PD)), levels: { rifle: 9, lasso2: 4, tender: 3 } })
eq(levelOf(pdForged, 'rifle'), 5, 'a pdForged level is capped'); eq(levelOf(pdForged, 'lasso2'), 0, 'no level on an item not owned'); eq(levelOf(pdForged, 'tender'), 0, 'no level on an item without levels')

console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0)
