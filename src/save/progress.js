import { ECONOMY, SAVE, SHOP, UPGRADES } from '../config.js'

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
//   { id, kind: 'migrate', guestId, guest: <a guest save> }     a guest's progress joins the account
//
// Train upgrades belong to the train: `train[id] = { paid: { [who]: dollars } }`, so co-op can
// later split one upgrade between the crew (Phase 13). Solo pays it all; 'me' stands for the
// local player until there is networking.

export const ITEMS = new Map(SHOP.items.map((it) => [it.id, it]))
const FREE = SHOP.items.filter((it) => it.price === 0).map((it) => it.id)
const int = (v, lo = 0, hi = 1e12) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : lo)

export function fresh() {
  return {
    version: SAVE.version,
    wallet: 0,
    owned: FREE.slice(),
    equipped: { ...SHOP.defaults },
    train: {},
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
}
export function migrate(raw) {
  let p = raw && typeof raw === 'object' ? { ...raw } : {}
  let v = int(p.version, 0, SAVE.version)
  while (v < SAVE.version) p = MIGRATIONS[v++](p)
  const out = fresh()
  out.wallet = int(p.wallet)
  const owned = new Set(FREE)
  if (Array.isArray(p.owned)) for (const id of p.owned) if (ITEMS.has(id) && !ITEMS.get(id).train) owned.add(id)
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
  out.rep = int(p.rep, -1e6, 1e6)
  out.runs = int(p.runs)
  out.bestPayout = int(p.bestPayout)
  out.history = Array.isArray(p.history) ? p.history.slice(-SAVE.history).map(summary).filter(Boolean) : []
  out.applied = Array.isArray(p.applied) ? p.applied.filter((s) => typeof s === 'string').slice(-64) : []
  out.migrated = Array.isArray(p.migrated) ? p.migrated.filter((s) => typeof s === 'string').slice(-32) : []
  if (typeof p.guestId === 'string') out.guestId = p.guestId
  if (typeof p.migratedTo === 'string') out.migratedTo = p.migratedTo
  return out
}

export const owns = (p, id) => (ITEMS.get(id)?.train ? !!p.train[id] : p.owned.includes(id))
export const isEquipped = (p, id) => {
  const it = ITEMS.get(id)
  return !!it && (it.slot ? p.equipped[it.slot] === id : owns(p, id))
}

// The run result as kept in the history: the Phase 9 shape, numbers only.
export function summary(r) {
  if (!r || typeof r !== 'object') return null
  const L = r.ledger ?? {}
  const ledger = {}
  for (const k of ['fares', 'bounties', 'bandits', 'wrongArrest', 'robbed', 'leftBehind', 'tow', 'coal', 'water']) ledger[k] = int(L[k])
  const players = Array.isArray(r.players) ? r.players.slice(0, 4).map((q) => ({ id: int(q?.id, 0, 3), team: int(q?.team), personal: int(q?.personal), total: int(q?.total) })) : []
  return {
    version: 1,
    route: int(r.route, 1, 6),
    legs: int(r.legs, 0, 20),
    time: int(r.time, 0, 36000),
    float: int(r.float),
    ledger,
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
export function apply(p, op, { cap = null, budget = null, who = 'me' } = {}) {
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
    if (cap) n = Math.min(n, cap(op.run))
    p.wallet += n
    p.runs++
    p.bestPayout = Math.max(p.bestPayout, n)
    p.rep = int(op.run.rep, -1e6, 1e6)
    p.history.push({ ...summary(op.run), paid: n })
    if (p.history.length > SAVE.history) p.history.splice(0, p.history.length - SAVE.history)
    return done({ ok: true, delta: n })
  }
  if (op.kind === 'buy') {
    const it = ITEMS.get(op.item)
    if (!it) return { ok: false, reason: 'item' }
    if (owns(p, it.id)) return { ok: false, reason: 'owned' }
    if (it.id === 'tender' && UPGRADES.tender.coal > ECONOMY.routes[0].shovelsPerLeg * UPGRADES.tenderMaxLegs) return { ok: false, reason: 'cap' }
    if (p.wallet < it.price) return { ok: false, reason: 'funds' }
    p.wallet -= it.price
    if (it.train) p.train[it.id] = { paid: { [who]: it.price } }
    else p.owned.push(it.id)
    if (it.slot) p.equipped[it.slot] = it.id // a new purchase goes on at once
    return done({ ok: true, delta: -it.price })
  }
  if (op.kind === 'equip') {
    const it = ITEMS.get(op.item)
    if (!it || it.slot !== op.slot || !owns(p, it.id)) return { ok: false, reason: 'item' }
    if (p.equipped[it.slot] === it.id) return { ok: true, reason: 'same', delta: 0 } // nothing to save
    p.equipped[it.slot] = it.id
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
      if (owns(p, id) || it.price > left) continue
      left -= it.price
      p.owned.push(id)
    }
    for (const id of Object.keys(g.train)) {
      const it = ITEMS.get(id)
      if (owns(p, id) || it.price > left) continue
      left -= it.price
      p.train[id] = { paid: { [who]: it.price } }
    }
    // The guest's choices stand where the account still wears the defaults.
    for (const slot of Object.keys(SHOP.defaults)) {
      const id = g.equipped[slot]
      if (p.equipped[slot] === SHOP.defaults[slot] && owns(p, id)) p.equipped[slot] = id
    }
    const add = Math.min(g.wallet, left)
    p.wallet += add
    p.runs += g.runs
    p.bestPayout = Math.max(p.bestPayout, g.bestPayout)
    p.history = p.history.concat(g.history).sort((a, b) => a.at - b.at).slice(-SAVE.history)
    if (!p.runs || p.history.length === 0) p.rep = p.rep || g.rep
    p.migrated.push(gid)
    return done({ ok: true, delta: add })
  }
  return { ok: false, reason: 'kind' }
}

// A guest save worth carrying over (anything earned or bought).
export const hasProgress = (p) => p.wallet > 0 || p.runs > 0 || p.owned.length > FREE.length || Object.keys(p.train).length > 0

export const opId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
