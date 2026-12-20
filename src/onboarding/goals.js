import { ECONOMY, SHOP } from '../config.js'
import { owns } from '../save/progress.js'

// What the first payout screen shows besides the books (Phase 12): the item the tip makes
// affordable, and three reasons to ride again: the next route, the next upgrade, a personal best.
// Pure data from the saved progress and the run's result; all prices are dollars (Wins/money).
const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`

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
