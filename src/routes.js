import { ECONOMY, UPGRADES } from './config.js'

// The routes (Phase 11). ECONOMY.routes is the data; this is the one place that knows which route
// the next run (and the world around the train) uses. Nothing else in src/ may read routes[0].
// The selected route changes only between runs (the route map, RUN AGAIN), then every listener
// (economy, stations, terrain profile, lighting, music, loadout) switches in `onRoute`.

export const ROUTES = ECONOMY.routes
export const routeById = (id) => ROUTES.find((r) => r.id === id) ?? ROUTES[0]

let current = ROUTES[0]
const listeners = []

export const currentRoute = () => current
export function setRoute(id) {
  const r = routeById(id)
  if (r === current) return false
  const from = current
  current = r
  for (const fn of listeners) fn(r, from)
  return true
}
export const onRoute = (fn) => listeners.push(fn)

// Shovels the tender holds on a route: 1.33 legs stock, 1.78 with the upgrade (capped at 1.8).
export function tenderShovels(route, upgraded) {
  const legs = upgraded ? UPGRADES.tender.legs : UPGRADES.startLegs
  return Math.min(Math.round(route.shovelsPerLeg * legs), Math.floor(route.shovelsPerLeg * UPGRADES.tenderMaxLegs + 1e-6))
}

// Is the next route's unlock rule met by this run (a result / summary) and the reputation after it?
export function unlocksAfter(run, rep) {
  const out = []
  for (const r of ROUTES) {
    const u = r.unlock
    if (!u || u.after !== run.route) continue
    const aboard = typeof run.bonus === 'object' ? run.bonus?.aboard : run.aboard
    if ((aboard ?? 0) >= u.aboard && rep >= u.rep) out.push(r.id)
  }
  return out
}
// Reputation a finished run earns: its own change (a tow costs) plus the clean-run gain.
export function repChange(run) {
  const r = routeById(run.route)
  const aboard = typeof run.bonus === 'object' ? run.bonus?.aboard : run.aboard
  const tows = run.counts?.tows ?? run.tows ?? 0
  const gain = (aboard ?? 0) >= r.repAboard && !tows ? ECONOMY.repGain : 0
  return Math.max(-1e5, Math.min(1e5, Math.round(run.rep ?? 0))) + gain
}
