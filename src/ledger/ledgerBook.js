import { LEDGER, SHOP } from '../config.js'
import { currentRoute } from '../routes.js'
import { KINDS, contractsFor, dailyFor, dayOf, pagesDone } from '../shared/daily.js'
import './ledger.css'

// The Outlaw Ledger (Phase 17a): a collection book of every outlaw type, three pages, the day's contracts and the day's poster.
// DOM only, built once (no draw calls); opening rewrites only text and classes. The save owns every number shown here (save/progress.js,
// the server mirrors it); this file never changes the save. Money and cosmetics only.

const el = (tag, cls, parent, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  parent?.appendChild(e)
  return e
}
const dollars = (n) => `$${Math.round(n).toLocaleString('en-US')}`
const itemName = (id) => SHOP.items.find((i) => i.id === id)?.name ?? id

// What changed between two saves because of one run: for the payout card. Pure.
export function ledgerNews(before, after) {
  const a = after.ledger
  const b = before.ledger
  const kinds = KINDS.map((_, i) => i).filter((i) => a.seen & (1 << i) && !(b.seen & (1 << i)))
  const pages = LEDGER.pages.map((_, i) => i).filter((i) => a.claimed & (1 << i) && !(b.claimed & (1 << i)))
  const sameDay = a.day === b.day
  const list = contractsFor(a.day, a.top)
  const contracts = list.map((c, k) => ({
    text: c.text,
    pay: c.pay,
    have: a.prog[k],
    n: c.n,
    done: !!(a.paid & (1 << k)),
    now: !!(a.paid & (1 << k)) && !(sameDay && b.paid & (1 << k)),
  }))
  const daily = a.dailyDay === a.day && b.dailyDay !== a.day
  return { kinds, pages, contracts, daily, any: kinds.length > 0 || pages.length > 0 || daily || contracts.some((c) => c.have > 0) }
}

export function createLedgerBook({ saves, sfx = null }) {
  const root = el('div', 'ledger hidden', document.body)
  const card = el('div', 'ledger-card', root)
  const head = el('div', 'ledger-head', card)
  el('div', 'ledger-title', head, 'OUTLAW LEDGER')
  const close = el('button', 'ledger-close', head, '\u00d7')
  close.type = 'button'
  close.setAttribute('aria-label', 'Close the ledger')
  const body = el('div', 'ledger-body', card)

  // Today: the poster and three contracts.
  const today = el('section', 'ledger-today', body)
  el('h3', '', today, 'Today')
  const posterLine = el('div', 'ledger-poster', today)
  const conts = [0, 1, 2].map(() => {
    const row = el('div', 'ledger-contract', today)
    const text = el('span', 'lc-text', row)
    const bar = el('i', 'lc-bar', row)
    const pay = el('b', 'lc-pay', row)
    return { row, text, bar, pay }
  })
  // Pages.
  const pages = LEDGER.pages.map((pg, pi) => {
    const sec = el('section', 'ledger-page', body)
    const h = el('h3', '', sec)
    const title = el('span', '', h, `${pi + 1}. ${pg.name}`)
    const count = el('em', '', h)
    const grid = el('div', 'ledger-grid', sec)
    const entries = pg.bits.map((bit) => {
      const e = el('div', 'ledger-entry', grid)
      const nm = el('b', '', e)
      const sub = el('span', '', e)
      return { e, nm, sub, bit }
    })
    const reward = el('div', 'ledger-reward', sec)
    return { sec, title, count, entries, reward, pg }
  })

  function refresh() {
    const p = saves.progress
    const L = p.ledger
    const day = dayOf(saves.now())
    const route = currentRoute()
    const d = dailyFor(day, route.legs)
    posterLine.textContent =
      L.dailyDay === day
        ? `Today's poster: ${LEDGER.daily.names[d.name % LEDGER.daily.names.length]} is behind bars. A new face tomorrow.`
        : `Today's poster: ${LEDGER.daily.names[d.name % LEDGER.daily.names.length]}, wanted for ${LEDGER.daily.crime.toLowerCase()}. Waits at stop ${d.stop + 1} of ${route.name}. Reward ${dollars(LEDGER.daily.pay[route.id] ?? 150)} on top of the bounty.`
    const list = contractsFor(L.day === day ? L.day : day, L.day === day ? L.top : Math.max(1, ...p.routes.unlocked))
    conts.forEach((c, k) => {
      const t = list[k]
      const have = L.day === day ? L.prog[k] : 0
      const done = L.day === day && !!(L.paid & (1 << k))
      c.text.textContent = t ? `${t.text} (${Math.min(have, t.n)}/${t.n})` : ''
      c.bar.style.setProperty('--p', `${t ? Math.round((Math.min(have, t.n) / t.n) * 100) : 0}%`)
      c.pay.textContent = t ? (done ? 'PAID' : dollars(t.pay)) : ''
      c.row.classList.toggle('done', done)
    })
    const done = pagesDone(L.seen)
    for (const pg of pages) {
      let n = 0
      for (const en of pg.entries) {
        const seen = !!(L.seen & (1 << en.bit))
        if (seen) n++
        en.e.classList.toggle('seen', seen)
        en.nm.textContent = seen ? LEDGER.kindNames[en.bit] : '???'
        en.sub.textContent = seen ? 'Behind bars' : LEDGER.hint[en.bit]
      }
      pg.count.textContent = `${n}/${pg.entries.length}`
      const idx = pages.indexOf(pg)
      const owned = p.owned.includes(pg.pg.item)
      pg.reward.textContent = owned ? `Page complete: ${itemName(pg.pg.item)} is yours` : `Complete the page: ${itemName(pg.pg.item)} and ${dollars(pg.pg.bonus)}`
      pg.reward.classList.toggle('got', owned)
      pg.sec.classList.toggle('full', done.includes(idx))
    }
  }

  let isOpen = false
  const api = {
    open() {
      refresh()
      isOpen = true
      root.classList.remove('hidden')
      sfx?.play?.('paper_turn', null)
    },
    close() {
      isOpen = false
      root.classList.add('hidden')
    },
    get isOpen() {
      return isOpen
    },
  }
  close.addEventListener('click', api.close)
  root.addEventListener('pointerdown', (e) => {
    if (e.target === root) api.close()
  })
  addEventListener('keydown', (e) => {
    if (isOpen && e.code === 'Escape') api.close()
  })
  return api
}
