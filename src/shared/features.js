import { FEATURES as F, RUNMODS, THEMES } from '../config.js'

// Tunnels and bridge speed limits (Phase 16b), headless: the SAME rules run in the crew room (shared/crewSim.js)
// and in the solo game. A route's features are data (THEMES.<theme>.tunnels / .limit, metres from the zone start),
// so every screen and the room derive identical spans from the zone start. Nobody draws anything here.
//
//   featuresFor(route, s0)      -> { tunnels: [{a, b}], limit: { a, b, speed } | null, spans: [{a, b}] }
//   clearOf(f, s)               -> true when s is more than F.avoid m from every span (stations, attacks, hazards)
//   nextSpan(f, s)              -> metres ahead to the next span start (0 inside one, 1e9 none)
//   createLimits({ features, host })  update(dt, ctx) fines a bounded amount per crossing (never a fail)
//
// The limit: while the train's front is on the bridge span and over the limit (+F.limit.over) for longer than a
// short grace, seconds over are counted; leaving the span costs min(cap, seconds * perSec) from the cash box
// (host.economy.fine, never below $0). One event `limit {id, over, amount, speed}` per crossing, and `limitEnter`
// when the span is entered (clients show the gauge marker). Tunnel knocks are physical and client-owned; they cost
// recovery time, not money.

const THEME_OF = { 3: 'hills', 4: 'trestle', 5: 'pass', 6: 'coast' }

export function featuresFor(route, s0) {
  const T = THEMES[THEME_OF[route.id]]
  const out = { tunnels: [], limit: null, spans: [], s0 }
  if (!T) return out
  for (const t of T.tunnels ?? []) out.tunnels.push({ a: s0 + t.at, b: s0 + t.at + t.len })
  if (T.limit) out.limit = { a: s0 + T.limit.at - T.limit.half, b: s0 + T.limit.at + T.limit.half, speed: T.limit.speed }
  for (const t of out.tunnels) out.spans.push(t)
  if (out.limit) out.spans.push(out.limit)
  return out
}

// The run's modifiers, rolled from its serial so every screen and the room agree (idempotent: safe to call again each run).
//   f.damaged  the bridge is damaged this run: the limit span's speed drops (RUNMODS.damaged.speed)
//   f.gold     a gold shipment: more attacks, a cargo payment at the end (RUNMODS.gold)
export function applyRun(f, route, serial) {
  let a = ((serial | 0) * 2654435761 + route.id * 40503) >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const r1 = next()
  const r2 = next()
  f.damaged = !!f.limit && r1 < (RUNMODS.damaged.chance[route.id] || 0)
  f.gold = r2 < (RUNMODS.gold.chance[route.id] || 0)
  if (f.limit) {
    f.limit.base ??= f.limit.speed
    f.limit.speed = f.damaged ? RUNMODS.damaged.speed : f.limit.base
  }
  return f
}

export const goldFor = (route, serial) => applyRun({ limit: null }, route, serial).gold

export function clearOf(f, s, margin = F.avoid) {
  for (let i = 0; i < f.spans.length; i++) {
    const sp = f.spans[i]
    if (s > sp.a - margin && s < sp.b + margin) return false
  }
  return true
}
export function nextSpan(f, s) {
  let best = 1e9
  for (let i = 0; i < f.spans.length; i++) {
    const sp = f.spans[i]
    if (s >= sp.a && s <= sp.b) return 0
    if (sp.a > s && sp.a - s < best) best = sp.a - s
  }
  return best
}

export function createLimits({ features, host }) {
  const lim = features.limit
  const st = { id: 0, inside: false, done: false, t: 0, over: 0 }
  return {
    get active() {
      return !!lim
    },
    get state() {
      return st
    },
    reset() {
      st.inside = st.done = false
      st.t = st.over = 0
    },
    // ctx: { trainS (the front), speed (m/s), running }
    update(dt, ctx) {
      if (!lim || !ctx.running) return
      const on = ctx.trainS >= lim.a && ctx.trainS <= lim.b
      if (on && !st.inside && !st.done) {
        st.inside = true
        st.t = 0
        st.over = 0
        st.id++
        host.emit('limitEnter', { id: st.id, speed: lim.speed })
      }
      if (st.inside) {
        if (on) {
          st.t += dt
          if (st.t > F.limit.grace && Math.abs(ctx.speed) > lim.speed + F.limit.over) st.over += dt
        }
        if (!on || ctx.trainS > lim.b) {
          st.inside = false
          st.done = true
          const amount = st.over > 0.05 ? host.economy.fine('limit', Math.min(F.limit.cap, Math.round(st.over * F.limit.perSec))) : 0
          host.economy.bridge?.(!amount)
          host.emit('limit', { id: st.id, over: Math.round(st.over * 10) / 10, amount, speed: lim.speed })
        }
      }
    },
  }
}
