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
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0)
