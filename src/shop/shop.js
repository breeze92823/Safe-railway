import { RANKS, SHOP, SPYGLASS, ATTACKS, WEAPONS, levelPrice, levelStat, rankOf } from '../config.js'
import { currentRoute, tenderShovels } from '../routes.js'
import { ITEMS, isEquipped, levelOf, lockedBy, owns } from '../save/progress.js'
import { baseValues as B } from './loadout.js'

// The depot store (Phase 10). Opened at a stop (the platform panel's SHOP button, key B) or from
// the payout screen, never during an attack. Three tabs: Weapons, Train, Cosmetics.
// Each row: a painted icon (canvas, drawn once: no 3D preview, so it costs nothing on any preset),
// the name, what it does with before -> after numbers, and one button: Buy $n (tap again to
// confirm: purchases can't be undone), Equip, Equipped / In use. Everything is priced in dollars.
// The DOM is built once; switching tabs flips a class on three prebuilt lists and a refresh writes
// only text or classes that changed, so tabs never re-layout the page. A purchase gives, within
// the same tap: the till sound, the row's pop, a coin burst from the button and a buzz.
// Part D: an item with levels gets a second button (LEVEL n -> n+1, $price; tap again to confirm) and its stats read
// "now -> next level"; an item that needs a route says which (Route 3 open / Finish Route 2); the header shows the crew rank.

const money = (n) => `$${n.toLocaleString('en-US')}`

function el(tag, cls, parent, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  parent?.appendChild(e)
  return e
}

// --- What each item changes: [label, now, next] ---------------------------------------------
// level: the item's level now (0 = not owned). Not owned: the stock numbers -> level 1. Owned: level n -> n + 1 ('' at the top).
const pct = (v) => `${Math.round(v * 100)}%`
function statsOf(id, level = 0) {
  const R = WEAPONS.revolver
  const leg = currentRoute().shovelsPerLeg
  const L = (key, n) => levelStat(id, key, n)
  const nx = (key, f = (v) => v) => (level >= 5 ? '' : f(L(key, level + 1)))
  switch (id) {
    case 'rifle':
      if (!level)
        return [
          ['Range', `${R.range} m`, `${L('range', 1)} m`],
          ['Damage', `${R.damage}\u00d7`, `${WEAPONS.rifle.damage}\u00d7`],
          ['Time between shots', `${R.interval} s`, `${WEAPONS.rifle.interval} s`],
          ['Rounds', R.rounds, WEAPONS.rifle.rounds],
          ['Aim zoom', `${R.zoom}\u00d7`, `${WEAPONS.rifle.zoom}\u00d7`],
        ]
      return [['Reload', `${L('reloadTime', level)} s`, nx('reloadTime', (v) => `${v} s`)], ['Range', `${L('range', level)} m`, nx('range', (v) => `${v} m`)]]
    case 'shotgun':
      if (!level)
        return [
          ['Pellets a shot', 1, L('pellets', 1)],
          ['Range', `${R.range} m`, `${L('range', 1)} m`],
          ['Shells', R.rounds, WEAPONS.shotgun.rounds],
          ['On a roof', 'hits', 'throws him off'],
        ]
      return [['Pellets a shot', L('pellets', level), nx('pellets')], ['Range', `${L('range', level)} m`, nx('range', (v) => `${v} m`)]]
    case 'revolver':
      return [['Range', `${R.range} m`, ''], ['Rounds', R.rounds, '']]
    case 'lasso2':
      return [
        ['Throw range', `${level ? L('range', level) : B.range} m`, level >= 5 ? '' : `${L('range', level + 1)} m`],
        ['Reach to the train', `${level ? L('railRange', level) : B.railRange} m`, level >= 5 ? '' : `${L('railRange', level + 1)} m`],
        ['Reel-in speed', `${level ? L('closing', level) : B.closing} m/s`, level >= 5 ? '' : `${L('closing', level + 1)} m/s`],
        ['Tug on a rider', level ? L('pull', level) : B.pull, level >= 5 ? '' : L('pull', level + 1)],
      ]
    case 'spyglass':
      return [['Warning before an attack', `${ATTACKS.warn[0]}-${ATTACKS.warn[1]} s`, `+${SPYGLASS.extra} s (solo)`], ['Riders counted by side', 'no', 'yes']]
    case 'tender':
      return [['Tender', `${tenderShovels(currentRoute(), false)} shovels (${(tenderShovels(currentRoute(), false) / leg).toFixed(1)} legs)`, `${tenderShovels(currentRoute(), true)} shovels (${(tenderShovels(currentRoute(), true) / leg).toFixed(1)} legs)`]]
    case 'boiler':
      return [['Red-zone warning', `${level ? L('warning', level) : B.warning} s`, level >= 5 ? '' : `${L('warning', level + 1)} s`]]
    case 'brake':
      return [['Brake lag', `${level ? L('brakeLag', level) : B.brakeLag} s`, level >= 5 ? '' : `${L('brakeLag', level + 1)} s`]]
    case 'plates':
      return [['Shots stopped (coaches, roofs)', level ? pct(L('block', level)) : '0%', level >= 5 ? '' : pct(L('block', level + 1))]]
    default:
      return []
  }
}

// --- Icons: small canvases painted once --------------------------------------------------
function paintIcon(c, kind, color) {
  const g = c.getContext('2d')
  const W = c.width
  g.clearRect(0, 0, W, W)
  g.save()
  g.scale(W / 64, W / 64)
  g.lineCap = g.lineJoin = 'round'
  const rr = (x, y, w, h, r, fill) => {
    g.fillStyle = fill
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.fill()
  }
  switch (kind) {
    case 'revolver':
      rr(10, 24, 36, 7, 3, '#5a6068')
      rr(26, 22, 14, 14, 4, '#3e434b')
      g.fillStyle = '#7a4a26'
      g.beginPath()
      g.moveTo(36, 34)
      g.lineTo(46, 34)
      g.lineTo(52, 52)
      g.lineTo(42, 54)
      g.fill()
      break
    case 'rifle':
      rr(4, 26, 44, 5, 2, '#4d535b')
      rr(16, 30, 22, 5, 2, '#8a5a2e')
      rr(36, 25, 10, 9, 2, '#3a3f46')
      g.fillStyle = '#8a5a2e'
      g.beginPath()
      g.moveTo(44, 30)
      g.lineTo(60, 34)
      g.lineTo(60, 44)
      g.lineTo(44, 36)
      g.fill()
      break
    case 'lasso':
      g.strokeStyle = '#d0a05c'
      g.lineWidth = 4
      g.beginPath()
      g.ellipse(30, 26, 18, 12, -0.3, 0, Math.PI * 2)
      g.stroke()
      g.beginPath()
      g.moveTo(40, 36)
      g.quadraticCurveTo(48, 50, 56, 56)
      g.stroke()
      g.strokeStyle = '#8f6c3c'
      g.lineWidth = 1.5
      g.setLineDash([3, 3])
      g.beginPath()
      g.ellipse(30, 26, 18, 12, -0.3, 0, Math.PI * 2)
      g.stroke()
      break
    case 'tender':
      rr(8, 22, 48, 26, 4, '#2e3740')
      g.fillStyle = '#1b1c1e'
      for (let i = 0; i < 7; i++) {
        g.beginPath()
        g.arc(14 + i * 6, 22, 5 + (i % 2) * 2, Math.PI, 0)
        g.fill()
      }
      g.fillStyle = '#17181a'
      for (const x of [18, 46]) {
        g.beginPath()
        g.arc(x, 50, 6, 0, Math.PI * 2)
        g.fill()
      }
      break
    case 'boiler':
      rr(10, 20, 44, 26, 13, '#2e3740')
      for (const x of [20, 32, 44]) rr(x - 1.5, 20, 3, 26, 1, '#c9a040')
      g.fillStyle = '#e04a2a'
      g.beginPath()
      g.arc(32, 14, 7, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = '#fff'
      g.fillRect(31, 9, 2, 6)
      break
    case 'brake':
      g.strokeStyle = '#8d939b'
      g.lineWidth = 6
      g.beginPath()
      g.arc(32, 34, 17, 0, Math.PI * 2)
      g.stroke()
      rr(12, 16, 8, 30, 3, '#a3261c')
      g.strokeStyle = '#ffd36a'
      g.lineWidth = 3
      g.beginPath()
      g.moveTo(52, 16)
      g.lineTo(46, 26)
      g.lineTo(54, 26)
      g.lineTo(48, 36)
      g.stroke()
      break
    case 'paint':
      rr(8, 26, 40, 20, 5, color)
      rr(40, 14, 16, 32, 3, color)
      rr(10, 14, 6, 14, 2, '#2e3740')
      g.fillStyle = '#17181a'
      for (const x of [18, 32, 48]) {
        g.beginPath()
        g.arc(x, 50, 6, 0, Math.PI * 2)
        g.fill()
      }
      rr(8, 30, 40, 3, 1, 'rgba(255,220,140,0.6)')
      break
    case 'coat':
      g.fillStyle = color
      g.beginPath()
      g.moveTo(20, 10)
      g.lineTo(44, 10)
      g.lineTo(54, 22)
      g.lineTo(50, 56)
      g.lineTo(14, 56)
      g.lineTo(10, 22)
      g.closePath()
      g.fill()
      g.strokeStyle = 'rgba(0,0,0,0.35)'
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(32, 14)
      g.lineTo(32, 56)
      g.stroke()
      rr(26, 8, 12, 8, 3, '#f0c49a')
      break
    case 'whistle':
      rr(24, 14, 16, 30, 4, '#c9a040')
      rr(20, 40, 24, 8, 3, '#8f6c1c')
      g.strokeStyle = 'rgba(255,255,255,0.8)'
      g.lineWidth = 2.5
      for (const r of [8, 14]) {
        g.beginPath()
        g.arc(32, 14, r, Math.PI * 1.15, Math.PI * 1.85)
        g.stroke()
      }
      break
    case 'shotgun': // Part D
      rr(4, 24, 42, 4, 2, '#4a4f56')
      rr(4, 29, 42, 4, 2, '#3c4046')
      rr(14, 32, 20, 5, 2, '#6e4322')
      rr(36, 23, 10, 12, 2, '#33373d')
      g.fillStyle = '#6e4322'
      g.beginPath()
      g.moveTo(44, 30)
      g.lineTo(60, 36)
      g.lineTo(60, 48)
      g.lineTo(44, 38)
      g.fill()
      break
    case 'spyglass':
      g.save()
      g.translate(32, 32)
      g.rotate(-0.5)
      rr(-26, -5, 18, 10, 2, '#8f6c1c')
      rr(-9, -6.5, 18, 13, 2, '#c9a040')
      rr(8, -8, 18, 16, 3, '#a07a24')
      rr(24, -9, 4, 18, 1, '#3a3f46')
      g.restore()
      break
    case 'plates':
      rr(6, 16, 52, 32, 3, '#2e3740')
      for (const [x, y] of [[8, 18], [33, 18], [8, 33], [33, 33]]) {
        rr(x, y, 23, 13, 2, '#4a4f55')
        g.fillStyle = '#9aa0a8'
        for (const [dx, dy] of [[3, 3], [20, 3], [3, 10], [20, 10]]) {
          g.beginPath()
          g.arc(x + dx, y + dy, 1.4, 0, Math.PI * 2)
          g.fill()
        }
      }
      break
    default: // locked rows: a padlock
      rr(18, 28, 28, 24, 5, '#6b6258')
      g.strokeStyle = '#6b6258'
      g.lineWidth = 5
      g.beginPath()
      g.arc(32, 28, 9, Math.PI, 0)
      g.stroke()
  }
  g.restore()
}

// chip (crew run, Phase 13d): (itemId) => Promise<{ ok }>: a train upgrade is paid in part by whoever taps it.
export function createShop({ saves, sfx, quality, canOpen, onClose, onMap = null, chip = null, onFree = null, freeAvailable = () => false }) {
  const root = el('div', 'shop hidden', document.body)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', 'Depot store')
  const card = el('div', 'shop-card', root)
  const head = el('div', 'shop-head', card)
  el('div', 'shop-title', head, 'Depot Store')
  const wallet = el('div', 'shop-wallet', head)
  el('i', 'shop-coin-icon', wallet)
  const walletVal = el('b', '', wallet, '$0')
  const rankEl = el('div', 'shop-rank', head) // Part D: the crew rank (from reputation), a badge and a title
  const mapB = onMap ? el('button', 'shop-close shop-map', head, 'MAP') : null // Phase 11: the route map
  if (mapB) {
    mapB.type = 'button'
    mapB.addEventListener('click', () => onMap())
  }
  const freeB = onFree ? el('button', 'shop-close shop-map', head, 'FREE') : null // items for videos (Boxity plays them)
  if (freeB) {
    freeB.type = 'button'
    freeB.hidden = true
    freeB.addEventListener('click', () => onFree())
  }
  const close = el('button', 'shop-close', head, '\u00d7')
  close.type = 'button'
  close.setAttribute('aria-label', 'Close the store')
  const tabsEl = el('div', 'shop-tabs', card)
  const body = el('div', 'shop-body', card)
  const foot = el('div', 'shop-foot', card)
  const status = el('span', 'shop-status', foot, '')
  el('span', 'shop-rule', foot, 'Dollars earned on the line only. Purchases can\u2019t be undone.')

  const tabs = {}
  const lists = {}
  for (const [key, label] of SHOP.tabs) {
    const b = el('button', 'shop-tab', tabsEl, label)
    b.type = 'button'
    tabs[key] = b
    lists[key] = el('div', 'shop-list hidden', body)
  }

  // Rows, built once.
  const rows = []
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  for (const it of SHOP.items) {
    const r = el('div', 'shop-row', lists[it.tab])
    const icon = el('canvas', 'shop-icon', r)
    icon.width = icon.height = Math.round(56 * dpr)
    paintIcon(icon, it.icon, it.color)
    const mid = el('div', 'shop-mid', r)
    el('div', 'shop-name', mid, it.name)
    el('div', 'shop-desc', mid, it.train ? `${it.desc} \u00b7 owned by the train` : it.desc)
    // Stat lines are built for the longest form the item can show and rewritten when its level changes (refresh).
    const statEls = []
    const n0 = Math.max(statsOf(it.id, 0).length, it.levels ? statsOf(it.id, 1).length : 0)
    if (n0) {
      const sl = el('div', 'shop-stats', mid)
      for (let i = 0; i < n0; i++) {
        const line = el('div', 'shop-stat', sl)
        statEls.push({ line, k: el('span', 'k', line), a: el('span', 'a', line), arrow: el('span', 'arrow', line, '\u2192'), b: el('b', 'b', line), text: '' })
      }
    }
    const right = el('div', 'shop-right', r)
    let preview = null
    if (it.slot === 'whistle') {
      preview = el('button', 'shop-preview', right, '\u25b6')
      preview.type = 'button'
      preview.setAttribute('aria-label', `Hear the ${it.name}`)
    }
    const btn = el('button', 'shop-buy', right, '')
    btn.type = 'button'
    let lvBtn = null
    if (it.levels) {
      lvBtn = el('button', 'shop-buy shop-level hidden', right, '')
      lvBtn.type = 'button'
    }
    const row = { it, r, btn, lvBtn, statEls, statLevel: -1, preview, label: '', cls: '', armedT: 0, lvLabel: '', lvCls: '', lvArmedT: 0 }
    rows.push(row)
    btn.addEventListener('pointerup', (e) => {
      e.preventDefault()
      press(row)
    })
    lvBtn?.addEventListener('pointerup', (e) => {
      e.preventDefault()
      pressLevel(row)
    })
    preview?.addEventListener('pointerup', (e) => {
      e.preventDefault()
      sfx.whistle(it.id)
    })
  }
  for (const L of SHOP.later) {
    const r = el('div', 'shop-row locked', lists[L.tab])
    const icon = el('canvas', 'shop-icon', r)
    icon.width = icon.height = Math.round(56 * dpr)
    paintIcon(icon, 'lock')
    const mid = el('div', 'shop-mid', r)
    el('div', 'shop-name', mid, L.name)
    el('div', 'shop-desc', mid, `Coming later \u00b7 unlocks on ${L.note}`)
    el('div', 'shop-right', r)
  }

  // Coin burst (pooled).
  const coins = []
  for (let i = 0; i < SHOP.burst.high; i++) coins.push({ e: el('i', 'shop-coin hidden', root), flip: false })

  const st = { open: false, tab: '', wallet: -1, from: '', status: '', rank: -1 }
  // Keep taps on the store from reaching the game (look drag, fire).
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'touchstart']) root.addEventListener(ev, (e) => e.stopPropagation(), { passive: true })
  root.addEventListener('pointerup', (e) => {
    if (e.target === root) setOpen(false)
  })
  close.addEventListener('pointerup', (e) => {
    e.preventDefault()
    setOpen(false)
  })
  for (const [key] of SHOP.tabs) {
    tabs[key].addEventListener('pointerup', (e) => {
      e.preventDefault()
      if (key !== st.tab) sfx.tap()
      showTab(key)
    })
  }
  window.addEventListener('keydown', (e) => {
    if (!st.open) return
    if (e.code === 'Escape' || e.code === 'KeyB') {
      e.preventDefault()
      e.stopImmediatePropagation()
      setOpen(false)
    }
  }, true)

  function showTab(key) {
    if (key === st.tab) return
    if (st.tab) {
      tabs[st.tab].classList.remove('on')
      lists[st.tab].classList.add('hidden')
    }
    st.tab = key
    tabs[key].classList.add('on')
    lists[key].classList.remove('hidden')
    body.scrollTop = 0
  }

  function setStats(row, level) {
    if (row.statLevel === level && row.statRoute === currentRoute().id) return
    row.statLevel = level
    row.statRoute = currentRoute().id
    const stats = statsOf(row.it.id, level)
    row.statEls.forEach((s, i) => {
      const [k, a, b] = stats[i] ?? ['', '', '']
      s.line.classList.toggle('hidden', !k)
      s.k.textContent = k
      s.a.textContent = String(a)
      s.arrow.classList.toggle('hidden', b === '')
      s.b.textContent = String(b)
    })
  }

  function refresh() {
    if (freeB) freeB.hidden = !freeAvailable()
    const p = saves.progress
    if (p.wallet !== st.wallet) {
      st.wallet = p.wallet
      walletVal.textContent = money(p.wallet)
    }
    const rk = rankOf(p.rep)
    if (rk !== st.rank) {
      st.rank = rk
      const R = RANKS[rk]
      const next = RANKS[rk + 1]
      rankEl.textContent = R.name
      rankEl.style.setProperty('--badge', R.badge)
      rankEl.title = next ? `Rank ${rk + 1} of ${RANKS.length}: ${next.name} at reputation ${next.rep}` : 'The top rank'
    }
    for (const row of rows) {
      const it = row.it
      const own = owns(p, it.id)
      const on = isEquipped(p, it.id)
      const level = it.levels ? levelOf(p, it.id) : own ? 1 : 0
      setStats(row, level)
      const why = own ? '' : lockedBy(p, it)
      let label
      let cls
      if (why) {
        label = why === 'route' ? `Opens on Route ${it.minRoute}` : `Finish Route ${it.finish}`
        cls = 'short locked'
      } else if (own) {
        if (!it.slot) {
          label = 'In use'
          cls = 'done'
        } else if (on) {
          label = 'Equipped'
          cls = 'done'
        } else {
          label = 'Equip'
          cls = 'equip'
        }
      } else if (it.page !== undefined) {
        label = 'Ledger page' // earned in the Outlaw Ledger, never bought (Phase 17a)
        cls = 'short'
      } else if (row.armedT > 0) {
        label = `Tap again: ${money(it.price)}`
        cls = 'confirm'
      } else {
        label = `Buy ${money(it.price)}`
        cls = p.wallet >= it.price ? 'buy' : 'buy short'
      }
      if (label !== row.label) row.btn.textContent = row.label = label
      if (cls !== row.cls) {
        row.btn.className = `shop-buy ${cls}`
        row.cls = cls
        row.r.classList.toggle('owned', own)
      }
      if (row.lvBtn) {
        // The level button: shown once owned. LEVEL n/5 -> raise for $x, or MAX.
        let lv = ''
        let lc = 'hidden'
        if (own) {
          if (level >= it.levels) {
            lv = `Level ${level}/${it.levels} \u00b7 max`
            lc = 'done'
          } else {
            const cost = levelPrice(it, level + 1)
            lv = row.lvArmedT > 0 ? `Tap again: ${money(cost)}` : `Level ${level} \u2192 ${level + 1}: ${money(cost)}`
            lc = row.lvArmedT > 0 ? 'confirm' : p.wallet >= cost ? 'buy' : 'buy short'
          }
        }
        if (lv !== row.lvLabel) row.lvBtn.textContent = row.lvLabel = lv
        if (lc !== row.lvCls) {
          row.lvBtn.className = `shop-buy shop-level ${lc}`
          row.lvCls = lc
        }
      }
    }
  }

  function burstFrom(btn) {
    const n = quality() > 0.85 ? SHOP.burst.high : quality() > 0.34 ? SHOP.burst.medium : SHOP.burst.low
    const b = btn.getBoundingClientRect() // one read, on the tap
    const x = Math.round(b.left + b.width / 2)
    const y = Math.round(b.top + b.height / 2)
    for (let i = 0; i < coins.length; i++) {
      const c = coins[i]
      if (i >= n) {
        c.e.classList.add('hidden')
        continue
      }
      c.e.classList.remove('hidden')
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2
      const d = 50 + Math.random() * 110
      c.e.style.left = `${x}px`
      c.e.style.top = `${y}px`
      c.e.style.setProperty('--dx', `${Math.round(Math.cos(a) * d)}px`)
      c.e.style.setProperty('--dy', `${Math.round(Math.sin(a) * d)}px`)
      c.e.style.setProperty('--r', `${Math.round((Math.random() - 0.5) * 540)}deg`)
      c.flip = !c.flip
      c.e.style.animationName = c.flip ? 'shop-coin-a' : 'shop-coin-b'
    }
  }

  function press(row) {
    const it = row.it
    const p = saves.progress
    if (owns(p, it.id)) {
      if (it.slot && !isEquipped(p, it.id)) {
        saves.act({ kind: 'equip', slot: it.slot, item: it.id })
        sfx.tap()
        row.r.classList.remove('pop')
        void row.r.offsetWidth
        row.r.classList.add('pop')
        refresh()
      }
      return
    }
    if (it.page !== undefined || lockedBy(p, it) || p.wallet < (it.train && chip ? 1 : it.price)) {
      sfx.no()
      row.btn.classList.remove('shake')
      void row.btn.offsetWidth
      row.btn.classList.add('shake')
      return
    }
    if (row.armedT <= 0) {
      // First tap arms it: the button asks once.
      for (const o of rows) (o.armedT = 0), (o.lvArmedT = 0)
      row.armedT = SHOP.confirmFor
      sfx.tap()
      refresh()
      return
    }
    row.armedT = 0
    if (it.train && chip) {
      chip(it.id).then((r) => {
        if (!r.ok) sfx.no()
        else {
          sfx.till()
          burstFrom(row.btn)
        }
        refresh()
      })
      return
    }
    const r = saves.act({ kind: 'buy', item: it.id })
    if (!r.ok) {
      sfx.no()
      refresh()
      return
    }
    sfx.till()
    burstFrom(row.btn)
    row.r.classList.remove('pop')
    void row.r.offsetWidth
    row.r.classList.add('pop')
    if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(SHOP.vibrate)
    refresh()
  }

  // Part D: raise an owned item one level (this player pays it all, also for a train upgrade: the crew run uses the highest level aboard).
  function pressLevel(row) {
    const it = row.it
    const p = saves.progress
    const level = levelOf(p, it.id)
    if (!level || level >= it.levels || p.wallet < levelPrice(it, level + 1)) {
      sfx.no()
      row.lvBtn.classList.remove('shake')
      void row.lvBtn.offsetWidth
      row.lvBtn.classList.add('shake')
      return
    }
    if (row.lvArmedT <= 0) {
      for (const o of rows) (o.armedT = 0), (o.lvArmedT = 0)
      row.lvArmedT = SHOP.confirmFor
      sfx.tap()
      refresh()
      return
    }
    row.lvArmedT = 0
    const r = saves.act({ kind: 'buy', item: it.id, level: level + 1 })
    if (!r.ok) {
      sfx.no()
      refresh()
      return
    }
    sfx.till()
    burstFrom(row.lvBtn)
    row.r.classList.remove('pop')
    void row.r.offsetWidth
    row.r.classList.add('pop')
    if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(SHOP.vibrate)
    refresh()
  }

  function setOpen(on, from = '') {
    if (on === st.open) return true
    if (on && !canOpen(from)) return false
    st.open = on
    st.from = from
    root.classList.toggle('hidden', !on)
    if (on) {
      for (const o of rows) (o.armedT = 0), (o.lvArmedT = 0)
      for (const o of rows) o.statLevel = -1 // the route may have changed (the tender's numbers)
      showTab(st.tab || 'weapons')
      refresh()
      if (document.pointerLockElement) document.exitPointerLock?.()
      sfx.tap()
    } else onClose?.(st.from)
    return true
  }

  saves.onChange(() => st.open && refresh())

  const STATUS = { local: 'Saved on this device', saving: 'Saving\u2026', saved: 'Saved', offline: 'Offline, will retry', error: 'Save refused' }
  return {
    open: (from) => setOpen(true, from),
    close: () => setOpen(false),
    get isOpen() {
      return st.open
    },
    setStatus(s) {
      const t = STATUS[s] ?? ''
      if (t !== st.status) status.textContent = st.status = t
      status.className = `shop-status ${s}`
    },
    update(dt) {
      if (!st.open) return
      let changed = false
      for (const row of rows) {
        if (row.armedT > 0 && (row.armedT -= dt) <= 0) changed = true
        if (row.lvArmedT > 0 && (row.lvArmedT -= dt) <= 0) changed = true
      }
      if (changed) refresh()
    },
  }
}
