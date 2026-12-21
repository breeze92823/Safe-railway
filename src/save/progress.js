import { LEVELS, ONBOARD, SAVE, SHOP, levelPrice } from '../config.js'
import { ALL_MASK, applyLedger, cleanLedger, dayOf, freshLedger, pagesDone, popcount } from '../shared/daily.js'
import { LEDGER } from '../config.js'
import { ROUTES, repChange, routeById, tenderShovels, unlocksAfter } from '../routes.js'

// The saved progress (Phase 10), schema v1. Plain data and pure functions only (no DOM, no
// storage), so the same rules run on the client, in scripts/save-test.mjs, and mirrored on the
// backend (Safe-railway-backend/src/railway/progress.ts), which is the authority when signed in.
//
// Changes are ops, never whole snapshots: the client queues them while offline and the server
// re-checks each against its own prices and the saved wallet, so a client cannot grant itself
// money or items. Each op has a unique id (replays are ignored).
//   { id, kind: 'payout', run: <economy.result()>, player }   wallet += that player's share
//   { id, kind: 'buy', item }                                   wallet -= price, item owned
//   { id, kind: 'equip', slot, item }                           an owned item in its slot
//   { id, kind: 'select', route }                              the route the next run uses (unlocked only)
//   { id, kind: 'migrate', guestId, guest: <a guest save> }     a guest's progress joins the account
//
// Schema v2 (Phase 11) adds `routes: { unlocked: [1], best: { 1: $ }, selected: 1 }`: a payout for a
// route that is not unlocked is refused, and the unlock itself is decided here (never sent by the
// client). v1 saves migrate in place (see MIGRATIONS).
//
// Schema v3 (Phase 12) adds `onboarding: { taught, done, rewarded }`: `taught` is a bitmask of the
// lessons seen (ONBOARD.bits; only ever ORed), `done` = the first run is over (or skipped), `rewarded`
// = Old Gus's tip is paid or forfeited. Ops: `onboard { taught }` (bits only, gives nothing) and `skip`
// (done, tip forfeited). `lessons` = the later short lessons seen (ONBOARD.lessons, op `lesson { bit }`, only ever ORed,
// never set by a payout; a pre-lessons save with 2+ runs gets them all). The tip is paid only inside a `payout` op that carries `tutorial: true`, once,
// while the saved onboarding is not done; no op can ever lower a flag (so nothing "resets" it).
//
// Schema v5 (Part D) adds `levels: { [id]: 2..5 }`: an item with `levels` (SHOP.items) is bought at level 1 (owned, as before), then
// `buy { item, level }` raises it one step at a time for levelPrice(item, level) (never skipping, never past its max). Items may need a
// route: `minRoute` (the route is open) or `finish` (a run on that route has been paid: its route set). Money only.
//
// Train upgrades belong to the train: `train[id] = { paid: { [who]: dollars } }`, so co-op can
// later split one upgrade between the crew (Phase 13). Solo pays it all; 'me' stands for the
// local player until there is networking.

export const ITEMS = new Map(SHOP.items.map((it) => [it.id, it]))
const FREE = SHOP.items.filter((it) => it.price === 0 && it.page === undefined).map((it) => it.id)
export const GUEST_LEDGER_MAX = 5 // a guest save joining an account brings at most this many Ledger kinds (never a whole page)
const topRoute = (p) => Math.max(1, ...p.routes.unlocked)
const int = (v, lo = 0, hi = 1e12) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : lo)

export function fresh() {
  return {
    version: SAVE.version,
    wallet: 0,
    owned: FREE.slice(),
    equipped: { ...SHOP.defaults },
    train: {},
    levels: {},
    routes: { unlocked: [1], best: {}, selected: 1 },
    onboarding: { taught: 0, done: false, rewarded: false, lessons: 0 },
    ledger: freshLedger(),
    rep: 0,
    runs: 0,
    bestPayout: 0,
    history: [],
    applied: [], // recent op ids (replay guard), newest last
    migrated: [], // guest save ids already merged into this account (never twice)
  }
}

// Bring any older or partial save up to the current version. Unknown fields are dropped, bad
// values reset, so a hand-edited localStorage cannot break the game (the server re-checks anyway).
const MIGRATIONS = {
  // 0 -> 1: no earlier saves exist; kept as the pattern for the next schema change.
  0: (p) => p,
  // 1 -> 2: routes. A v1 save that finished any run has finished Route 1, so Route 2 is open;
  // best payouts per route are rebuilt from the kept history (and the saved best for Route 1).
  1: (p) => {
    const best = {}
    for (const h of Array.isArray(p.history) ? p.history : []) {
      const r = int(h?.route, 1, 6)
      best[r] = Math.max(best[r] ?? 0, int(h?.paid ?? h?.net))
    }
    if (int(p.bestPayout) > 0) best[1] = Math.max(best[1] ?? 0, int(p.bestPayout))
    const unlocked = [1]
    if (int(p.runs) > 0 || best[1] > 0) unlocked.push(2)
    return { ...p, routes: { unlocked, best, selected: 1 }, version: 2 }
  },
  // 2 -> 3: onboarding. A save that has finished any run skips the tutorial for good.
  2: (p) => {
    const played = int(p.runs) > 0 || int(p.bestPayout) > 0 || (Array.isArray(p.history) && p.history.length > 0)
    return { ...p, onboarding: played ? { taught: ONBOARD.mask, done: true, rewarded: true, lessons: ONBOARD.lessonsMask } : { taught: 0, done: false, rewarded: false, lessons: 0 }, version: 3 }
  },
  // 3 -> 4: the Outlaw Ledger and the day's contracts (Phase 17a). Past arrests were never recorded by kind: the book starts empty.
  3: (p) => ({ ...p, ledger: freshLedger(), version: 4 }),
  // 4 -> 5: upgrade levels (Part D). Everything owned is level 1.
  4: (p) => ({ ...p, levels: {}, version: 5 }),
}
// lessons: the later short lessons seen (ONBOARD.lessons). A save from before they existed has none recorded: a player with
// 2+ runs is past them (all marked), anyone newer still gets them.
function cleanOnboarding(o, runs = 0) {
  const done = o?.done === true
  const L = ONBOARD.lessonsMask
  const lessons = typeof o?.lessons === 'number' ? int(o.lessons, 0, L) & L : runs >= 2 ? L : 0
  return { taught: int(o?.taught, 0, ONBOARD.mask) & ONBOARD.mask, done, rewarded: done || o?.rewarded === true, lessons }
}
export function migrate(raw) {
  let p = raw && typeof raw === 'object' ? { ...raw } : {}
  let v = int(p.version, 0, SAVE.version)
  while (v < SAVE.version) p = MIGRATIONS[v++](p)
  const out = fresh()
  out.wallet = int(p.wallet)
  const owned = new Set(FREE)
  out.ledger = cleanLedger(p.ledger)
  if (Array.isArray(p.owned)) for (const id of p.owned) if (ITEMS.has(id) && !ITEMS.get(id).train && ITEMS.get(id).page === undefined) owned.add(id)
  for (const pg of pagesDone(out.ledger.seen)) if (out.ledger.claimed & (1 << pg)) owned.add(LEDGER.pages[pg].item) // a finished page's cosmetic is the ledger's, never the owned list's
  out.owned = [...owned]
  for (const slot of Object.keys(SHOP.defaults)) {
    const id = p.equipped?.[slot]
    if (owned.has(id) && ITEMS.get(id).slot === slot) out.equipped[slot] = id
  }
  if (p.train && typeof p.train === 'object') {
    for (const id of Object.keys(p.train)) {
      if (!ITEMS.get(id)?.train) continue
      const paid = {}
      for (const [who, n] of Object.entries(p.train[id]?.paid ?? {})) paid[String(who).slice(0, 64)] = int(n)
      out.train[id] = { paid }
    }
  }
  out.routes = cleanRoutes(p.routes)
  if (p.levels && typeof p.levels === 'object') {
    for (const id of Object.keys(p.levels)) {
      const it = ITEMS.get(id)
      const n = int(p.levels[id], 0, it?.levels ?? 1)
      if (it?.levels && n >= 2 && owns(out, id)) out.levels[id] = n
    }
  }
  out.onboarding = cleanOnboarding(p.onboarding, int(p.runs))
  out.rep = int(p.rep ?? 0, -1e6, 1e6)
  out.runs = int(p.runs)
  out.bestPayout = int(p.bestPayout)
  out.history = Array.isArray(p.history) ? p.history.slice(-SAVE.history).map(summary).filter(Boolean) : []
  out.applied = Array.isArray(p.applied) ? p.applied.filter((s) => typeof s === 'string').slice(-64) : []
  out.migrated = Array.isArray(p.migrated) ? p.migrated.filter((s) => typeof s === 'string').slice(-32) : []
  if (typeof p.guestId === 'string') out.guestId = p.guestId
  if (typeof p.migratedTo === 'string') out.migratedTo = p.migratedTo
  return out
}

function cleanRoutes(r) {
  const known = new Set(ROUTES.map((x) => x.id))
  const unlocked = new Set([1])
  if (Array.isArray(r?.unlocked)) for (const id of r.unlocked) if (known.has(id)) unlocked.add(id)
  const best = {}
  if (r?.best && typeof r.best === 'object') for (const id of Object.keys(r.best)) if (known.has(+id)) best[+id] = int(r.best[id])
  const selected = unlocked.has(r?.selected) ? r.selected : 1
  return { unlocked: [...unlocked].sort((a, b) => a - b), best, selected }
}

// A train upgrade is owned once the crew's chip-ins (`paid`, by who) add up to its price (Phase 13d).
export const paidOf = (p, id) => Object.values(p.train[id]?.paid ?? {}).reduce((a, b) => a + b, 0)
export const owns = (p, id) => (ITEMS.get(id)?.train ? paidOf(p, id) >= ITEMS.get(id).price : p.owned.includes(id))
// Part D: an item's level: 0 not owned, 1 bought, 2-5 raised.
export const levelOf = (p, id) => (owns(p, id) ? Math.max(1, p.levels?.[id] ?? 1) : 0)
// May this item be bought at all yet (its route)? Returns '' or why not: 'route' (minRoute not open) / 'finish' (that route not finished).
export function lockedBy(p, it) {
  if (it.minRoute && !p.routes.unlocked.includes(it.minRoute)) return 'route'
  if (it.finish && p.routes.best[it.finish] === undefined) return 'finish'
  return ''
}
export const isEquipped = (p, id) => {
  const it = ITEMS.get(id)
  return !!it && (it.slot ? p.equipped[it.slot] === id : owns(p, id))
}

// The run result as kept in the history: the Phase 9 shape, numbers only.
export function summary(r) {
  if (!r || typeof r !== 'object') return null
  const L = r.ledger ?? {}
  const ledger = {}
  for (const k of ['fares', 'bounties', 'bandits', 'wrongArrest', 'robbed', 'leftBehind', 'tow', 'coal', 'water', 'shed', 'blast', 'herd', 'limit', 'rival']) ledger[k] = int(L[k])
  const players = Array.isArray(r.players) ? r.players.slice(0, 4).map((q) => ({ id: int(q?.id, 0, 3), team: int(q?.team), personal: int(q?.personal), total: int(q?.total), ledger: int(q?.ledger, 0, ALL_MASK) })) : []
  const C = r.counts ?? {}
  const S = r.stats ?? {}
  const stats = { arrests: int(S.arrests ?? C.bounties, 0, 99), wrong: int(S.wrong ?? C.wrongArrest, 0, 99), bandits: int(S.bandits ?? C.bandits, 0, 999), robbed: int(S.robbed ?? C.robbed, 0, 99), bridges: int(S.bridges ?? C.bridges, 0, 9), bridgesClean: int(S.bridgesClean ?? C.bridgesClean, 0, 9), boss: int(S.boss ?? C.boss, 0, 1) }
  return {
    version: 1,
    route: int(r.route, 1, 6),
    aboard: int(typeof r.bonus === 'object' ? r.bonus?.aboard : r.aboard, 0, 99),
    tows: int(r.counts?.tows ?? r.tows, 0, 99),
    legs: int(r.legs, 0, 20),
    time: int(r.time, 0, 36000),
    float: int(r.float),
    ledger,
    stats,
    bonus: int(typeof r.bonus === 'object' ? r.bonus?.amount : r.bonus),
    loan: int(typeof r.loan === 'object' ? r.loan?.repay : r.loan),
    cashBox: int(r.cashBox),
    net: int(r.net),
    team: int(r.team),
    personal: int(r.personal),
    players,
    rep: int(r.rep, -1e6, 1e6),
    at: int(r.at ?? Date.now(), 0, 1e15),
    ...(r.paid !== undefined ? { paid: int(r.paid) } : {}),
  }
}

// What a run pays this player: their team share + personal bonus, if the books are consistent.
export function payoutOf(run, player = 0) {
  const s = summary(run)
  if (!s || s.team + s.personal !== s.net) return -1
  const p = s.players.find((q) => q.id === player)
  if (!p || p.team + p.personal !== p.total || p.total > s.net) return -1
  return p.total
}

// Apply one op to p (mutates). Returns { ok, reason?, delta? }. `cap(run)` may clamp a payout and
// `budget(guest)` a guest save's worth in dollars (the server's plausibility caps); the client
// passes none.
export function apply(p, op, { cap = null, budget = null, who = 'me', now = Date.now() } = {}) {
  if (!op || typeof op.id !== 'string') return { ok: false, reason: 'bad' }
  if (p.applied.includes(op.id)) return { ok: true, reason: 'dup', delta: 0 }
  const done = (r) => {
    if (r.ok) {
      p.applied.push(op.id)
      if (p.applied.length > 64) p.applied.splice(0, p.applied.length - 64)
    }
    return r
  }
  if (op.kind === 'payout') {
    let n = payoutOf(op.run, op.player ?? 0)
    if (n < 0) return { ok: false, reason: 'books' }
    const run = summary(op.run)
    if (!p.routes.unlocked.includes(run.route)) return { ok: false, reason: 'locked' }
    if (cap) n = Math.min(n, cap(op.run))
    // Old Gus's tip: the first Route 1 run of an account that has not finished or skipped the tutorial.
    let tip = 0
    if (op.tutorial === true && run.route === 1 && !p.onboarding.done && !p.onboarding.rewarded) tip = ONBOARD.tip
    p.onboarding.done = true
    p.onboarding.rewarded = true
    p.onboarding.taught = ONBOARD.mask
    p.wallet += n + tip
    p.runs++
    p.bestPayout = Math.max(p.bestPayout, n)
    p.routes.best[run.route] = Math.max(p.routes.best[run.route] ?? 0, n)
    p.rep = Math.max(-1e6, Math.min(1e6, p.rep + repChange(run)))
    const topBefore = topRoute(p) // the day's contracts are set by the routes open BEFORE this run opens another
    const opened = unlocksAfter(run, p.rep).filter((id) => !p.routes.unlocked.includes(id))
    for (const id of opened) p.routes.unlocked.push(id)
    p.routes.unlocked.sort((a, b) => a - b)
    // Phase 17a: the Ledger entries this run's arrests earned, the daily poster and the day's contracts (money and cosmetics only).
    const led = applyLedger(p.ledger, run.players.find((q) => q.id === (op.player ?? 0))?.ledger ?? 0, run, op.player ?? 0, topBefore, dayOf(now))
    for (const pg of led.pages) if (!p.owned.includes(LEDGER.pages[pg].item)) p.owned.push(LEDGER.pages[pg].item)
    p.wallet += led.money
    p.history.push({ ...run, paid: n })
    if (p.history.length > SAVE.history) p.history.splice(0, p.history.length - SAVE.history)
    return done({ ok: true, delta: n + tip + led.money, tip, unlocked: opened, ledger: led })
  }
  if (op.kind === 'onboard') {
    const bits = int(op.taught, 0, ONBOARD.mask) & ONBOARD.mask
    if (p.onboarding.done || (p.onboarding.taught | bits) === p.onboarding.taught) return { ok: true, reason: 'same', delta: 0 }
    p.onboarding.taught |= bits
    return done({ ok: true, delta: 0 })
  }
  // A later lesson (ONBOARD.lessons) was played or skipped: bits only ever added, nothing given.
  if (op.kind === 'lesson') {
    const L = ONBOARD.lessonsMask
    const bits = int(op.bit, 0, L) & L
    if (!bits || (p.onboarding.lessons | bits) === p.onboarding.lessons) return { ok: true, reason: 'same', delta: 0 }
    p.onboarding.lessons |= bits
    return done({ ok: true, delta: 0 })
  }
  if (op.kind === 'skip') {
    if (p.onboarding.done) return { ok: true, reason: 'same', delta: 0 }
    p.onboarding.done = true
    p.onboarding.rewarded = true
    return done({ ok: true, delta: 0 })
  }
  if (op.kind === 'buy') {
    const it = ITEMS.get(op.item)
    if (!it || it.page !== undefined) return { ok: false, reason: 'item' } // Ledger rewards are earned, never bought
    const why = lockedBy(p, it)
    if (why) return { ok: false, reason: why }
    const level = op.level === undefined ? 1 : int(op.level, 0, LEVELS.max)
    if (level >= 2) {
      // The next level of an owned item, one step at a time, paid by this player alone.
      if (!it.levels || level > it.levels || levelOf(p, it.id) !== level - 1) return { ok: false, reason: 'level' }
      const cost = levelPrice(it, level)
      if (p.wallet < cost) return { ok: false, reason: 'funds' }
      p.wallet -= cost
      p.levels[it.id] = level
      return done({ ok: true, delta: -cost, level })
    }
    if (level !== 1) return { ok: false, reason: 'level' }
    if (owns(p, it.id)) return { ok: false, reason: 'owned' }
    if (it.id === 'tender' && ROUTES.some((r) => tenderShovels(r, true) > r.shovelsPerLeg * 1.8 + 1e-6)) return { ok: false, reason: 'cap' }
    // A train upgrade part-paid by the crew costs only what is left.
    const cost = it.train ? it.price - paidOf(p, it.id) : it.price
    if (p.wallet < cost) return { ok: false, reason: 'funds' }
    p.wallet -= cost
    if (it.train) p.train[it.id] = { paid: { ...(p.train[it.id]?.paid ?? {}), [who]: (p.train[it.id]?.paid?.[who] ?? 0) + cost } }
    else p.owned.push(it.id)
    if (it.slot) p.equipped[it.slot] = it.id // a new purchase goes on at once
    return done({ ok: true, delta: -cost })
  }
  if (op.kind === 'equip') {
    const it = ITEMS.get(op.item)
    if (!it || it.slot !== op.slot || !owns(p, it.id)) return { ok: false, reason: 'item' }
    if (p.equipped[it.slot] === it.id) return { ok: true, reason: 'same', delta: 0 } // nothing to save
    p.equipped[it.slot] = it.id
    return done({ ok: true, delta: 0 })
  }
  if (op.kind === 'select') {
    if (!p.routes.unlocked.includes(op.route) || !routeById(op.route)) return { ok: false, reason: 'locked' }
    if (p.routes.selected === op.route) return { ok: true, reason: 'same', delta: 0 }
    p.routes.selected = op.route
    return done({ ok: true, delta: 0 })
  }
  if (op.kind === 'migrate') {
    // Once per guest save: its wallet is added, its items and upgrades join the account's, its
    // runs count. The server limits what a (possibly hand-edited) guest save can bring with it.
    const gid = String(op.guestId ?? '').slice(0, 64)
    if (!gid) return { ok: false, reason: 'bad' }
    if (p.migrated.includes(gid)) return done({ ok: true, reason: 'dup', delta: 0 })
    const g = migrate(op.guest)
    let left = budget ? Math.max(0, budget(g)) : Infinity
    for (const id of g.owned) {
      const it = ITEMS.get(id)
      if (it.page !== undefined || owns(p, id) || it.price > left) continue // Ledger cosmetics come only from the account's own ledger
      left -= it.price
      p.owned.push(id)
    }
    for (const id of Object.keys(g.train)) {
      const it = ITEMS.get(id)
      if (owns(p, id) || it.price > left) continue
      left -= it.price
      p.train[id] = { paid: { [who]: it.price } }
    }
    for (const id of Object.keys(g.levels)) {
      const it = ITEMS.get(id)
      for (let n = levelOf(p, id) + 1; n <= g.levels[id] && owns(p, id); n++) {
        const cost = levelPrice(it, n)
        if (cost > left) break
        left -= cost
        p.levels[id] = n
      }
    }
    // The guest's choices stand where the account still wears the defaults.
    for (const slot of Object.keys(SHOP.defaults)) {
      const id = g.equipped[slot]
      if (p.equipped[slot] === SHOP.defaults[slot] && owns(p, id)) p.equipped[slot] = id
    }
    // Mirrors the server: an account that already had its tip gets none from a guest save.
    const tipAgain = g.onboarding.rewarded && p.onboarding.rewarded ? ONBOARD.tip : 0
    const add = Math.min(Math.max(0, g.wallet - tipAgain), left)
    p.wallet += add
    p.runs += g.runs
    p.bestPayout = Math.max(p.bestPayout, g.bestPayout)
    for (const id of g.routes.unlocked) if (!p.routes.unlocked.includes(id)) p.routes.unlocked.push(id)
    p.routes.unlocked.sort((a, b) => a - b)
    for (const id of Object.keys(g.routes.best)) p.routes.best[id] = Math.max(p.routes.best[id] ?? 0, g.routes.best[id])
    p.history = p.history.concat(g.history).sort((a, b) => a.at - b.at).slice(-SAVE.history)
    if (!p.runs || p.history.length === 0) p.rep = p.rep || g.rep
    // The guest's lessons carry over; a finished (or skipped) guest tutorial counts for the account.
    p.onboarding.taught |= g.onboarding.taught
    p.onboarding.lessons |= g.onboarding.lessons
    if (g.onboarding.done) p.onboarding = { taught: ONBOARD.mask, done: true, rewarded: true, lessons: p.onboarding.lessons }
    // The guest's Ledger entries (at most GUEST_LEDGER_MAX kinds, never enough for a page: a guest save cannot be checked).
    let room = GUEST_LEDGER_MAX
    for (let b = 0; b < 15 && room > 0; b++) {
      const bit = 1 << b
      if ((g.ledger.seen & bit) && !(p.ledger.seen & bit)) {
        p.ledger.seen |= bit
        room--
      }
    }
    p.migrated.push(gid)
    return done({ ok: true, delta: add })
  }
  return { ok: false, reason: 'kind' }
}

// A guest save worth carrying over (anything earned or bought).
export const hasProgress = (p) => p.wallet > 0 || p.runs > 0 || p.owned.length > FREE.length || Object.keys(p.train).length > 0 || Object.keys(p.levels ?? {}).length > 0

export const opId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
