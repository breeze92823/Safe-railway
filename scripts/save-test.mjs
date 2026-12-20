// Run: npx esbuild scripts/save-test.mjs --bundle --platform=node --format=esm --define:import.meta.env.VITE_DEV_MODE='"false"' --define:import.meta.env.DEV=false --define:import.meta.env.VITE_SAVE_URL='""' --outfile=%TEMP%/save.mjs && node %TEMP%/save.mjs
// The client's save rules (src/save/progress.js); the backend mirrors them (test/Railway.test.ts).
import { apply, fresh, migrate, payoutOf } from '../src/save/progress.js'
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
eq(mm.version, 3, 'v1 loads as current (v3)'); eq(mm.routes.unlocked.join(), '1,2', 'a v1 save that finished a run has Route 2'); eq(mm.routes.best[1], 400, 'best rebuilt'); eq(mm.wallet, 120, 'wallet kept'); eq(mm.equipped.gun, 'rifle', 'items kept')
eq(migrate({ version: 1, wallet: 5 }).routes.unlocked.join(), '1', 'a v1 save with no runs stays on Route 1')
eq(migrate({ routes: { unlocked: [1, 9, 2], selected: 2, best: { 7: 5 } }, version: 2 }).routes.unlocked.join(), '1,2', 'unknown routes dropped')
// --- Phase 12: schema v3 (onboarding) ---
const v2old = { version: 2, wallet: 80, owned: ['revolver'], equipped: {}, train: {}, routes: { unlocked: [1, 2], best: { 1: 300 }, selected: 1 }, rep: 5, runs: 2, bestPayout: 300, history: [{ route: 1, net: 250, paid: 250 }], applied: [], migrated: [] }
const m3 = migrate(v2old)
eq(m3.version, 3, 'v2 loads as v3'); eq(m3.onboarding.done, true, 'a v2 save with runs skips the tutorial'); eq(m3.onboarding.rewarded, true, '...and has no tip to claim'); eq(m3.wallet, 80, 'v2 wallet kept')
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
const ga = fresh(); const gg = fresh(); gg.onboarding = { taught: 15, done: true, rewarded: true }; apply(ga, op({ kind: 'migrate', guestId: 'g-9', guest: gg })); eq(ga.onboarding.done, true, 'a guest who finished joins the account as done')
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0)
