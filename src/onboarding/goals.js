import { ECONOMY, RANKS, SHOP, levelPrice, rankOf } from '../config.js'
import { levelOf, lockedBy, owns } from '../save/progress.js'

// What the first payout screen shows besides the books (Phase 12): the item the tip makes
// affordable, and three reasons to ride again: the next route, the next upgrade, a personal best.
// Pure data from the saved progress and the run's result; all prices are dollars (Wins/money).
const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`

// Part D: every later payout shows two goals: the crew rank (and a rank-up, once) and the cheapest next thing to buy (an item the
// player's routes allow, or the next level of one they own). `before` is the save before this payout (for the rank-up).
export function runGoals(p, before) {
  const rk = rankOf(p.rep)
  const was = rankOf(before?.rep ?? p.rep)
  const R = RANKS[rk]
  const next = RANKS[rk + 1]
  const rank = next
    ? { title: rk > was ? `New rank: ${R.name}!` : `Rank: ${R.name}`, sub: `${next.name} at reputation ${next.rep} (you have ${p.rep}). A clean run with the coaches full earns it.`, pct: (p.rep - R.rep) / (next.rep - R.rep) }
    : { title: rk > was ? `New rank: ${R.name}!` : `Rank: ${R.name}`, sub: 'The top of the line.', pct: 1 }
  let best = null
  for (const it of SHOP.items) {
    if (it.page !== undefined || it.price <= 0) continue
    const lv = it.levels ? levelOf(p, it.id) : owns(p, it.id) ? 1 : 0
    if (!lv && lockedBy(p, it)) continue
    if (lv && (!it.levels || lv >= it.levels)) continue
    const cost = lv ? levelPrice(it, lv + 1) : it.price
    const name = lv ? `${it.name} level ${lv + 1}` : it.name
    if (!best || cost < best.cost) best = { name, cost }
  }
  const buy = best ? { title: 'Next buy', sub: `${best.name} ${money(best.cost)}: you have ${money(p.wallet)}`, pct: p.wallet / best.cost } : { title: 'Next buy', sub: 'Everything in the store is yours, at every level', pct: 1 }
  return { goals: [rank, buy], rankUp: rk > was ? R.name : '' }
}

export function firstRunGoals(p, r, tip) {
  const need = ECONOMY.routes[1].unlock
  const aboard = r.bonus?.aboard ?? 0
  const open = p.routes.unlocked.includes(2)
  const cosmetic = SHOP.items.filter((it) => it.tab === 'cosmetics' && it.price > 0 && !owns(p, it.id) && it.price <= p.wallet).sort((a, b) => b.price - a.price)[0]
  const upgrade = SHOP.items.filter((it) => it.tab !== 'cosmetics' && it.price > 0 && !owns(p, it.id)).sort((a, b) => a.price - b.price)[0]
  const best = p.routes.best[1] ?? r.net
  return {
    tip,
    afford: cosmetic ? `${cosmetic.name} (${money(cosmetic.price)})` : '',
    goals: [
      open
        ? { title: 'Next route', sub: 'Route 2, Red Rock Canyon, is open: a river and a trestle bridge. Tap MAP.', pct: 1 }
        : { title: 'Next route', sub: `Route 2 stays greyed out until a run ends with ${need.aboard}+ aboard and a clean name (you had ${aboard}).`, pct: Math.min(1, aboard / need.aboard) },
      upgrade
        ? { title: 'Next upgrade', sub: `${upgrade.name} ${money(upgrade.price)}: you have ${money(p.wallet)}`, pct: p.wallet / upgrade.price }
        : { title: 'Next upgrade', sub: 'Everything in the store is yours', pct: 1 },
      { title: 'Personal best', sub: `Your best on Route 1 is ${money(best)}. More passengers and every outlaw beat it.`, pct: 1 },
    ],
  }
}
