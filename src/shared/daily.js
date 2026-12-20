import { DISGUISE, LEDGER } from '../config.js'

// The Outlaw Ledger, the daily wanted poster and the daily contracts (Phase 17a). Pure: no DOM, no clock.
// The SAME file runs in the browser, in the crew room and in the save server (bundled by scripts/sync-shared.mjs),
// so a day's poster, its contracts and what counts toward them can never differ between screens.
//
// The server owns the date (`dayOf(Date.now())`, UTC) and the save; a client only claims "this run arrested these
// kinds" (a bitmask in the run's player line) and the server checks the claim against the run's own counts.

export const DAY_MS = 86400000
export const dayOf = (ms) => Math.floor(ms / DAY_MS)

// Ledger entries: bit i of a mask. 0 is "plain" (an outlaw with no disguise), 1-11 the disguise kinds (config DISGUISE.kinds
// order is NOT used, the order here is the saved one and must never change), 12 an accomplice, 13 a gang boss, 14 the daily poster.
export const KINDS = ['plain', 'beard', 'hat', 'dye', 'patch', 'specs', 'gloves', 'preacher', 'doctor', 'lady', 'bandana', 'cane', 'accomplice', 'boss', 'poster']
export const KIND_BIT = Object.fromEntries(KINDS.map((k, i) => [k, i]))
export const ALL_MASK = (1 << KINDS.length) - 1
export const BIT_ACCOMPLICE = 12
export const BIT_BOSS = 13
export const BIT_POSTER = 14

// The ledger bit of a poster's outlaw (look.outlaw): the daily poster and the accomplice trump the disguise.
export function bitOfOutlaw(o) {
  if (!o) return -1
  if (o.daily) return BIT_POSTER
  if (o.helper) return BIT_ACCOMPLICE
  const b = KIND_BIT[o.kind]
  return b === undefined || b > 11 ? -1 : b
}

export const popcount = (m) => {
  let n = 0
  for (m >>>= 0; m; m &= m - 1) n++
  return n
}
const pageMask = (p) => p.bits.reduce((a, b) => a | (1 << b), 0)
export const PAGE_MASKS = LEDGER.pages.map(pageMask)

// Pages completed by `seen` (an array of page indexes).
export const pagesDone = (seen) => PAGE_MASKS.map((m, i) => ((seen & m) === m ? i : -1)).filter((i) => i >= 0)

// --- A small seeded generator (every screen and the server derive the same day) ---
export function rngOf(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const mix = (day, salt) => Math.imul((day | 0) + 0x9e3779b1 * salt, 2654435761) >>> 0

// --- The daily wanted poster ---
// One high-bounty outlaw per UTC day: its disguise kind, its look seed and its stop. `legs` is the route's leg count (the last
// stop is the end of the line and has no crowd), so `stop` is 0..legs-2.
export function dailyFor(day, legs = 3) {
  const r = rngOf(mix(day, 1))
  const kinds = DISGUISE.kinds
  const kind = kinds[Math.floor(r() * kinds.length)]
  const stop = Math.floor(r() * Math.max(1, legs - 1))
  const name = Math.floor(r() * LEDGER.daily.names.length)
  return { day, kind, stop, seed: Math.floor(r() * 1e9) + 1, name }
}

// --- Contracts: three a day, the same for everyone with the same highest route open ---
// A run adds to a contract's progress (`gain`), progress sums over the UTC day, a contract pays once when it reaches `n`.
// `s` is one run's numbers for one player: { arrests, wrong, bandits, aboard, tows, robbed, bridgesClean, net }.
export const CONTRACTS = [
  { id: 'arrest', text: (n) => `Arrest ${n} outlaws with no wrongful arrests`, n: () => 3, pay: 90, gain: (s) => (s.wrong === 0 ? s.arrests : 0) },
  { id: 'bandits', text: (n) => `Drop ${n} bandits`, n: () => 6, pay: 80, gain: (s) => s.bandits },
  { id: 'aboard', text: (n) => `Carry ${n} passengers to the end of the line`, n: () => 14, pay: 80, gain: (s) => s.aboard },
  { id: 'clean', text: (n) => `Finish ${n} runs with no tow and nobody robbed`, n: () => 2, pay: 100, gain: (s) => (s.tows === 0 && s.robbed === 0 ? 1 : 0) },
  { id: 'earn', text: (n) => `Bring home $${n.toLocaleString('en-US')} in the crew payout`, n: (top) => [300, 500, 800, 1500, 2500, 4000][top - 1] ?? 300, pay: 100, gain: (s) => s.net },
  { id: 'bridge', text: (n) => `Cross ${n} bridges under the speed limit`, n: () => 2, pay: 120, gain: (s) => s.bridgesClean, from: 3 },
]
const payScale = (top) => 1 + 0.6 * (Math.max(1, Math.min(6, top)) - 1)

// The day's three contracts for a player whose highest open route is `top` (bridge limits start on Route 3).
export function contractsFor(day, top = 1) {
  const pool = CONTRACTS.filter((c) => !c.from || top >= c.from)
  const r = rngOf(mix(day, 2))
  const out = []
  while (out.length < LEDGER.contracts && pool.length) {
    const c = pool.splice(Math.floor(r() * pool.length), 1)[0]
    out.push({ i: CONTRACTS.indexOf(c), id: c.id, n: c.n(top), text: c.text(c.n(top)), pay: Math.round((c.pay * payScale(top)) / 5) * 5 })
  }
  return out
}

// What one run adds to each contract (clamped: no single run can finish a contract with a silly number).
export function runGains(list, s) {
  return list.map((c) => Math.max(0, Math.min(c.n, Math.floor(CONTRACTS[c.i].gain(s) || 0))))
}

// One player's numbers from a run summary (progress.summary shape). `player` is the seat id.
export function statsOf(run, player = 0) {
  const st = run.stats ?? {}
  const q = run.players?.find((x) => x.id === player)
  return { arrests: st.arrests | 0, wrong: st.wrong | 0, bandits: st.bandits | 0, robbed: st.robbed | 0, bridgesClean: st.bridgesClean | 0, aboard: run.aboard | 0, tows: run.tows | 0, net: q ? q.total : 0 }
}

// Pure rules for the `ledger` part of a save (shared by client progress.js and the server):
//   ledger: { seen: mask, claimed: mask of finished pages, dailyDay, day, top (highest route when `day` began), prog: [a,b,c], paid: mask }
export const freshLedger = () => ({ seen: 0, claimed: 0, dailyDay: -1, day: -1, top: 1, prog: [0, 0, 0], paid: 0 })

export function cleanLedger(l) {
  const i = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : lo)
  return {
    seen: i(l?.seen, 0, ALL_MASK),
    claimed: i(l?.claimed, 0, (1 << LEDGER.pages.length) - 1),
    dailyDay: i(l?.dailyDay ?? -1, -1, 1e7),
    day: i(l?.day ?? -1, -1, 1e7),
    top: i(l?.top ?? 1, 1, 6),
    prog: [0, 1, 2].map((k) => i(Array.isArray(l?.prog) ? l.prog[k] : 0, 0, 1e6)),
    paid: i(l?.paid, 0, 7),
  }
}

// Apply one finished run's ledger claim and contract progress for a player. Mutates `led` (a cleaned ledger).
//   claim: the player's ledger mask from the run; run: the summary; player: seat id; top: highest open route; day: server day.
// Returns { kinds: [new bit indexes], pages: [page indexes now done], daily: $, contracts: [{ i, have, n, pay, done, paidNow }], money: $ }.
// Bounds: new bits are limited by the run's arrests (a boss and a poster count as one each), accomplice only from Route 3, boss
// only on Routes 5-6; a forged mask can never add more kinds than the run's own bounty count.
export function applyLedger(led, claim, run, player, top, day) {
  const out = { kinds: [], pages: [], daily: 0, contracts: [], money: 0 }
  if (led.day !== day) {
    led.day = day
    led.top = Math.max(1, Math.min(6, top | 0)) // the day's contracts are fixed by the highest route open when the day began for this save
    led.prog = [0, 0, 0]
    led.paid = 0
  }
  const arrests = run.stats?.arrests | 0
  const boss = run.stats?.boss | 0
  let allow = arrests + boss
  const route = run.route | 0
  let m = (claim | 0) & ALL_MASK
  if (route < 3) m &= ~(1 << BIT_ACCOMPLICE)
  if (route < 5) m &= ~(1 << BIT_BOSS)
  if (!boss) m &= ~(1 << BIT_BOSS)
  if (m & (1 << BIT_POSTER) && led.dailyDay === day) m &= ~(1 << BIT_POSTER)
  for (let b = 0; b < KINDS.length && allow > 0; b++) {
    if (!(m & (1 << b))) continue
    const isNew = !(led.seen & (1 << b))
    if (b === BIT_POSTER) {
      led.dailyDay = day
      out.daily = LEDGER.daily.pay[route] ?? LEDGER.daily.pay[1]
      out.money += out.daily
    } else if (!isNew) continue // already in the book: costs the run no arrest
    allow--
    if (isNew) {
      led.seen |= 1 << b
      out.kinds.push(b)
    }
  }
  for (const pg of pagesDone(led.seen)) {
    if (led.claimed & (1 << pg)) continue
    led.claimed |= 1 << pg
    out.pages.push(pg)
    out.money += LEDGER.pages[pg].bonus
  }
  const list = contractsFor(day, led.top)
  const gains = runGains(list, statsOf(run, player))
  for (let k = 0; k < list.length; k++) {
    const c = list[k]
    const before = led.prog[k]
    led.prog[k] = Math.min(c.n, before + gains[k])
    let paidNow = 0
    if (led.prog[k] >= c.n && !(led.paid & (1 << k))) {
      led.paid |= 1 << k
      paidNow = c.pay
      out.money += c.pay
    }
    out.contracts.push({ i: c.i, have: led.prog[k], n: c.n, pay: c.pay, done: !!(led.paid & (1 << k)), paidNow })
  }
  return out
}
