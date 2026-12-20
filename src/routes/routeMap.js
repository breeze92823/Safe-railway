import { ECONOMY, ROUTE_MAP } from '../config.js'
import { routeById } from '../routes.js'

// The route map (Phase 11): a full-screen card list opened from the depot panel, the payout screen
// and the store. Route 1 and 2 are real; 3-6 are shown as locked "coming later" stops (Phase 16).
// Each card: number, name, length, stops, landmark, best payout and the unlock rule (with the
// player's progress). Tapping RIDE on an unlocked card starts the next run on that route
// (`onPick(id)`), but only where a run may start: the payout screen, or the depot before leaving
// (`canPick()`); elsewhere the map is for reading. Built once; opening writes text only where a
// number changed. DOM only: 0 draw calls.

const el = (tag, cls, parent, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  parent?.appendChild(e)
  return e
}
const dollars = (n) => `$${Math.round(n).toLocaleString('en-US')}`

export function createRouteMap({ saves, onPick, canPick, prefetch = () => {}, sfx = null }) {
  const root = el('div', 'rmap hidden', document.body)
  const card = el('div', 'rmap-card', root)
  const head = el('div', 'rmap-head', card)
  el('div', 'rmap-title', head, 'ROUTE MAP')
  const close = el('button', 'rmap-close', head, '\u00d7')
  close.type = 'button'
  close.setAttribute('aria-label', 'Close the route map')
  const note = el('div', 'rmap-note', card)
  const list = el('div', 'rmap-list', card)

  const rows = ROUTE_MAP.map((r) => {
    const real = ECONOMY.routes.find((x) => x.id === r.id)
    const row = el('div', 'rmap-row', list)
    const num = el('div', 'rmap-num', row, String(r.id))
    const body = el('div', 'rmap-body', row)
    const name = el('div', 'rmap-name', body, r.name)
    const meta = el('div', 'rmap-meta', body)
    const stops = real ? real.legs : r.stops + 1
    el('span', '', meta, `~${real ? real.minutes : r.minutes} min`)
    el('span', '', meta, `${stops - 1} ${stops - 1 === 1 ? 'stop' : 'stops'} + the end of the line`)
    el('div', 'rmap-view', body, r.landmark)
    // The line: dots for the stops.
    const line = el('div', 'rmap-line', body)
    for (let i = 0; i <= stops; i++) el('i', i === 0 ? 'dep' : i === stops ? 'end' : 'stop', line)
    const best = el('div', 'rmap-best', body)
    const rule = el('div', 'rmap-rule', body)
    const btn = el('button', 'rmap-btn', row, 'RIDE')
    btn.type = 'button'
    if (real) btn.addEventListener('click', () => pick(r.id))
    return { r, real, row, num, best, rule, btn, last: '' }
  })

  function ruleText(real, p) {
    const u = real.unlock
    if (!u) return ''
    const from = routeById(u.after).name
    return `Finish ${from} with ${u.aboard}+ passengers aboard and reputation ${u.rep} (yours: ${p.rep})`
  }

  function refresh() {
    const p = saves.progress
    const may = canPick()
    for (const x of rows) {
      const { r, real } = x
      let state = 'later'
      let btnText = 'COMING LATER'
      let bestText = ''
      let ruleStr = r.later ?? 'Coming in a later update'
      let disabled = true
      if (real) {
        const unlocked = p.routes.unlocked.includes(real.id)
        const selected = p.routes.selected === real.id
        state = unlocked ? (selected ? 'selected' : 'open') : 'locked'
        const best = p.routes.best[real.id]
        bestText = unlocked ? (best ? `Best payout ${dollars(best)}` : 'Not ridden yet') : ''
        ruleStr = unlocked ? '' : ruleText(real, p)
        btnText = !unlocked ? 'LOCKED' : may ? (selected ? 'RIDE AGAIN' : 'RIDE') : selected ? 'NEXT RUN' : 'OPEN'
        disabled = !unlocked || !may
      }
      const key = `${state}|${btnText}|${bestText}|${ruleStr}|${disabled}`
      if (key === x.last) continue
      x.last = key
      x.row.className = `rmap-row ${state}`
      x.best.textContent = bestText
      x.rule.textContent = ruleStr
      x.btn.textContent = btnText
      x.btn.disabled = disabled
    }
    note.textContent = may ? 'Pick where the next run goes.' : 'Routes are picked at the depot before leaving, or after a run.'
  }

  let busy = false
  async function pick(id) {
    if (busy || !canPick() || !saves.progress.routes.unlocked.includes(id)) return
    busy = true
    sfx?.click?.()
    try {
      await onPick(id)
      api.close()
    } finally {
      busy = false
    }
  }

  // The one-off banner the first time a route unlocks (the caller plays the fanfare).
  let banner = null
  let bannerTimer = 0
  function announce(id) {
    const r = routeById(id)
    if (!banner) {
      banner = el('div', 'rmap-unlock', document.body)
      el('b', '', banner, 'NEW ROUTE UNLOCKED')
      el('span', '', banner)
      el('small', '', banner)
    }
    banner.querySelector('span').textContent = r.name
    banner.querySelector('small').textContent = ROUTE_MAP.find((x) => x.id === id)?.landmark ?? ''
    banner.classList.add('on')
    clearTimeout(bannerTimer)
    bannerTimer = setTimeout(() => banner.classList.remove('on'), 5200)
  }

  const api = {
    announce,
    get isOpen() {
      return !root.classList.contains('hidden')
    },
    // zoom: the first run's map pulls back from Route 1 to show the whole line (CSS only).
    open(opts = null) {
      refresh()
      root.classList.remove('hidden', 'zoom')
      if (opts?.zoom) {
        void root.offsetWidth
        root.classList.add('zoom')
      }
      // Start loading the other unlocked routes' worlds while the player reads the map.
      for (const x of rows) if (x.real && saves.progress.routes.unlocked.includes(x.real.id)) prefetch(x.real)
    },
    close() {
      root.classList.add('hidden')
      root.classList.remove('zoom')
    },
    refresh,
  }
  close.addEventListener('click', () => api.close())
  root.addEventListener('pointerdown', (e) => {
    if (e.target === root) api.close()
  })
  saves.onChange(() => api.isOpen && refresh())
  return api
}
