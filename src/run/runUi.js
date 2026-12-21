import { Vector3 } from 'three'
import { LEDGER, RUN } from '../config.js'

// The run's screens (Phase 9). Everything is built once; afterwards only text that changed is
// written (textContent, never innerHTML), numbers are animated on single nodes (no layout reads,
// fixed-width digits) and the floating pops and coins are small pools restarted by flipping
// between two CSS animations, so nothing is allocated while playing.
//   - cash readout (top centre): ticks toward the cash box with a coin sound, green up / red down
//   - pops: "+$15" where the money came from (projected once at spawn, then CSS does the rest)
//   - shop panel: buy coal / company loan at a stop (touch buttons; keys I and 0 on desktop)
//   - note line: stalled-tow countdown, tender info
//   - payout screen: rows count up one after another, the net, the 70/30 split, a coin burst

const money = (n) => `$${Math.abs(n)}`
// The cash box can go negative (coal on credit): shown with a minus sign and in red.
const cashText = (n) => (n < 0 ? `\u2212$${-n}` : `$${n}`)
const signed = (n) => (n < 0 ? `\u2212$${-n}` : `+$${n}`)
const lerp = (a, b, t) => a + (b - a) * t
const ease = (t) => 1 - (1 - t) * (1 - t)

function el(tag, cls, parent, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  parent?.appendChild(e)
  return e
}

export function createRunUi({ economy, camera, quality, cashSfx, onRestart, onBuyCoal, onLoan, onShop, onMap = () => {}, onLedger = () => {} }) {
  const host = document.querySelector('.hud') ?? document.body
  const root = el('div', 'run-ui', host)

  // --- Cash readout ---
  const cash = el('div', 'run-cash', root)
  const cashVal = el('b', '', cash, cashText(economy.cash))
  const cashSub = el('span', '', cash, '')
  // The note, the shop and the chips join the HUD's top column (.hud-flow) so they stack, never overlap, on a phone.
  const flow = host.querySelector('.hud-flow') ?? root
  const chipRow = host.querySelector('.hud-chips') ?? root
  const note = el('div', 'run-note hidden', flow)

  // --- Shop panel ---
  const shop = el('div', 'run-shop hidden', flow)
  const shopInfo = el('div', 'run-shop-info', shop, '')
  const coalBtn = el('button', 'run-btn', shop, '')
  const loanBtn = el('button', 'run-btn loan hidden', shop, '')
  const storeBtn = el('button', 'run-btn shopb hidden', shop, '') // Phase 10
  const mapBtn = el('button', 'run-btn loan', shop, '') // Phase 11
  storeBtn.innerHTML = 'DEPOT STORE<span class="kb"> [B]</span>'
  mapBtn.innerHTML = 'ROUTE MAP<span class="kb"> [M]</span>'
  coalBtn.type = loanBtn.type = storeBtn.type = mapBtn.type = 'button'
  const press = (b, fn) => {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    b.addEventListener('pointerup', (e) => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    })
  }
  press(coalBtn, () => onBuyCoal())
  press(loanBtn, () => onLoan())
  press(storeBtn, () => onShop('station'))
  press(mapBtn, () => onMap('station'))
  // At the depot (the run has not left yet) there is no platform panel: a small chip instead.
  const mapChip = el('button', 'run-btn loan run-mapchip hidden', chipRow, '')
  mapChip.innerHTML = 'ROUTE MAP<span class="kb"> [M]</span>'
  mapChip.type = 'button'
  press(mapChip, () => onMap('depot'))
  const ledgerChip = el('button', 'run-btn loan run-mapchip run-ledgerchip hidden', chipRow, 'LEDGER') // Phase 17a
  ledgerChip.type = 'button'
  press(ledgerChip, () => onLedger('depot'))

  // --- Pops ---
  const pops = []
  for (let i = 0; i < RUN.popCap; i++) pops.push({ e: el('div', 'run-pop hidden', root), flip: false, t: 0 })
  let popNext = 0
  const v = new Vector3()

  // --- Tow fade ---
  const fade = el('div', 'run-fade', root)

  // --- Payout screen ---
  const pay = el('div', 'run-pay hidden', document.body)
  const card = el('div', 'run-card', pay)
  const title = el('div', 'run-title', card, 'Run complete')
  const sub = el('div', 'run-sub', card, '')
  const rowsEl = el('div', 'run-rows', card)
  const ROWS = [
    ['float', 'Cash box float'],
    ['fares', 'Fares'],
    ['bounties', 'Bounties'],
    ['bandits', 'Bandits dropped'],
    ['penalties', 'Penalties'],
    ['coal', 'Coal and water'],
    ['bonus', 'Completion bonus'],
    ['loan', 'Company loan repaid'],
  ]
  const rows = ROWS.map(([key, label]) => {
    const e = el('div', 'run-row', rowsEl)
    const l = el('span', 'l', e)
    const name = el('em', '', l, label)
    const detail = el('small', '', l, '')
    const val = el('b', 'v', e, '$0')
    return { key, e, name, detail, val, target: 0, shown: -1, neg: false, hidden: false }
  })
  const netRow = el('div', 'run-net', card)
  el('span', '', netRow, 'Net crew payout')
  const netVal = el('b', '', netRow, '$0')
  const split = el('div', 'run-split', card)
  const splitTeam = el('div', '', split)
  const splitPers = el('div', '', split)
  const splitYou = el('div', 'you', split)
  // Phase 10: the player's wallet (their share lands in it), and the store beside RUN AGAIN.
  const walletRow = el('div', 'run-wallet', card)
  el('span', '', walletRow, 'Your wallet')
  const walletVal = el('b', '', walletRow, '$0')
  const newsBox = el('div', 'run-news hidden', card) // Phase 17a: ledger entries, pages, the daily poster and contracts this run moved
  const nextBox = el('div', 'run-next hidden', card) // the first run: the tip and three reasons to ride again (Phase 12)
  const actions = el('div', 'run-actions', card)
  const shopBtn = el('button', 'run-btn big shopb', actions, 'SHOP')
  const mapPay = el('button', 'run-btn big shopb', actions, 'MAP') // Phase 11: the route map
  const ledgerPay = el('button', 'run-btn big shopb', actions, 'LEDGER') // Phase 17a
  ledgerPay.type = 'button'
  press(ledgerPay, () => onLedger('payout'))
  const again = el('button', 'run-btn big', actions, 'RUN AGAIN')
  again.type = shopBtn.type = mapPay.type = 'button'
  press(again, () => onRestart())
  press(shopBtn, () => onShop('payout'))
  press(mapPay, () => onMap('payout'))
  const hint = el('div', 'run-hint', card, 'Tap to skip the count')
  const coins = []
  for (let i = 0; i < RUN.burst.high; i++) coins.push({ e: el('i', 'run-coin hidden', pay), flip: false })

  // --- State ---
  const st = {
    shown: economy.cash, from: economy.cash, to: economy.cash, t: 1, text: -1, dir: 0, tickT: 0,
    payout: false, seq: 0, rowT: 0, rowCount: 0, netT: -1, result: null, flip: false, noteText: '', subText: '', shopKey: '',
    walletFrom: 0, walletTo: 0, walletT: -1, walletShown: -1,
  }
  cashVal.textContent = cashText(Math.round(st.shown))
  cashVal.classList.toggle('debt', st.shown < 0)

  function setCash(target) {
    if (target === st.to) return
    st.from = st.shown
    st.to = target
    st.t = 0
    st.dir = target > st.from ? 1 : -1
    cash.classList.toggle('up', st.dir > 0)
    cash.classList.toggle('down', st.dir < 0)
  }

  function pop(text, kind, p) {
    const o = pops[popNext]
    popNext = (popNext + 1) % (quality() < 0.34 ? Math.max(2, RUN.popCap >> 1) : RUN.popCap)
    let x = window.innerWidth * 0.5
    let y = window.innerHeight * 0.3
    if (p) {
      v.copy(p).project(camera)
      if (v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1) {
        x = (v.x * 0.5 + 0.5) * window.innerWidth
        y = (-v.y * 0.5 + 0.5) * window.innerHeight
      }
    }
    const e = o.e
    e.textContent = text
    e.className = `run-pop ${kind}`
    e.style.left = `${Math.round(Math.max(30, Math.min(window.innerWidth - 30, x)))}px`
    e.style.top = `${Math.round(Math.max(60, Math.min(window.innerHeight - 90, y)))}px`
    o.flip = !o.flip
    e.style.animationName = o.flip ? 'run-pop-a' : 'run-pop-b'
    o.t = 1.5
  }

  function burst() {
    const n = quality() > 0.85 ? RUN.burst.high : quality() > 0.34 ? RUN.burst.medium : RUN.burst.low
    for (let i = 0; i < coins.length; i++) {
      const c = coins[i]
      if (i >= n) {
        c.e.classList.add('hidden')
        continue
      }
      c.e.classList.remove('hidden')
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4
      const d = 90 + Math.random() * 190
      c.e.style.setProperty('--dx', `${Math.round(Math.cos(a) * d)}px`)
      c.e.style.setProperty('--dy', `${Math.round(Math.sin(a) * d - 40)}px`)
      c.e.style.setProperty('--r', `${Math.round((Math.random() - 0.5) * 720)}deg`)
      c.e.style.animationDelay = `${Math.round(Math.random() * 180)}ms`
      c.flip = !c.flip
      c.e.style.animationName = c.flip ? 'run-coin-a' : 'run-coin-b'
    }
  }

  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
  function nextHtml(w) {
    let h = ''
    if (w.tip > 0) h += `<div class="rn-tip">Old Gus's tip: +${money(w.tip)}, already in your wallet${w.afford ? `. Enough for: ${esc(w.afford)}` : ''}</div>`
    for (const g of w.goals ?? []) h += `<div class="rn-goal"><b>${esc(g.title)}</b><span>${esc(g.sub)}</span><i style="--p:${Math.round(Math.max(0, Math.min(1, g.pct)) * 100)}%"></i></div>`
    return h
  }
  // What this run moved in the Outlaw Ledger and the day's contracts (ledger/ledgerBook.js ledgerNews). Safe to call again once a signed-in
  // save has confirmed (a crew payout), and with null to clear it.
  function setNews(n) {
    if (!n?.any) {
      newsBox.classList.add('hidden')
      return
    }
    let h = ''
    for (const k of n.kinds) h += `<span class="nw"><b>New in the Ledger:</b> ${esc(LEDGER.kindNames[k])}</span>`
    for (const pg of n.pages) h += `<span class="nw ok"><b>Page complete:</b> ${esc(LEDGER.pages[pg].name)}. A new cosmetic and ${money(LEDGER.pages[pg].bonus)}</span>`
    if (n.daily) h += `<span class="nw ok"><b>Today's poster caught!</b> A bonus on top of the bounty</span>`
    for (const c of n.contracts) if (c.have > 0 || c.now) h += `<span class="nw ${c.now ? 'ok' : ''}">${c.now ? `<b>Contract done +${money(c.pay)}:</b> ` : 'Contract: '}${esc(c.text)} (${Math.min(c.have, c.n)}/${c.n})</span>`
    newsBox.innerHTML = h
    newsBox.classList.remove('hidden')
  }
  function showPayout(r, wallet = null) {
    setNews(wallet?.news ?? null)
    st.result = r
    st.walletFrom = wallet ? wallet.from : 0
    st.walletTo = wallet ? wallet.to : 0
    st.walletT = -1
    st.walletShown = -1
    walletVal.textContent = money(st.walletFrom)
    walletRow.classList.remove('on')
    walletRow.classList.toggle('hidden', !wallet)
    shopBtn.classList.remove('on')
    mapPay.classList.remove('on')
    ledgerPay.classList.remove('on')
    st.first = !!wallet?.first
    nextBox.classList.add('hidden')
    st.goals = !!wallet?.goals?.length // the first run: the tip and three goals; later (Part D): the rank and the next buy
    if (st.goals) nextBox.innerHTML = nextHtml(wallet)
    shopBtn.classList.remove('hint-glow')
    mapPay.classList.remove('hint-glow')
    st.payout = true
    const L = r.ledger
    const pen = L.wrongArrest + L.robbed + L.leftBehind + L.tow + (L.shed || 0) + (L.blast || 0) + (L.herd || 0) + (L.limit || 0) + (L.rival || 0)
    // The rows must add up to the net (the books are whole dollars).
    if (import.meta.env.DEV && !r.unpaidLoan && r.float + L.fares + L.bounties + L.bandits - pen - L.coal - L.water + r.bonus.amount - r.loan.repay !== r.net) console.warn('Payout rows do not add up', r)
    const parts = []
    if (r.counts.wrongArrest) parts.push(`${r.counts.wrongArrest} wrong arrest`)
    if (r.counts.robbed) parts.push('robbed')
    if (r.counts.leftBehind) parts.push('left behind')
    if (r.counts.tows) parts.push('rescue tow')
    if (r.counts.tow) parts.push('team recall')
    if (r.counts.shed) parts.push('last car lost')
    if (r.counts.blast) parts.push('dynamite blast')
    if (r.counts.limit) parts.push('bridge speed limit')
    if (r.counts.rival) parts.push('lost a race')
    if (r.counts.herd) parts.push('cattle')
    const targets = {
      float: r.float, fares: L.fares, bounties: L.bounties, bandits: L.bandits, penalties: -pen, coal: -(L.coal + L.water), bonus: r.bonus.amount, loan: -r.loan.interest,
    }
    const details = {
      float: 'The depot float', fares: `${r.counts.fares} passengers boarded`, bounties: `${r.counts.bounties} outlaw${r.counts.bounties === 1 ? '' : 's'} arrested`, bandits: `${r.counts.bandits} dropped`,
      penalties: parts.join(', '), coal: 'Water was free', bonus: `${Math.round(r.bonus.fullness * 100)}% full: ${Math.round(r.bonus.share * 100)}% of the bonus`, loan: r.loan.principal > 0 ? `25% interest on ${money(r.loan.principal)} of coal on credit` : 'No coal on credit',
    }
    for (const row of rows) {
      const t = targets[row.key]
      row.target = t
      row.shown = -1
      row.neg = t < 0
      const hide = (row.key === 'penalties' && !pen) || (row.key === 'loan' && !r.loan.principal) || (row.key === 'bandits' && !r.counts.bandits && !L.bandits)
      if (hide !== row.hidden) {
        row.hidden = hide
        row.e.classList.toggle('hidden', hide)
      }
      row.detail.textContent = details[row.key]
      row.val.textContent = row.neg ? '\u2212$0' : '$0'
      row.e.classList.remove('on')
    }
    title.textContent = `${r.routeName}: run complete`
    sub.textContent = `${r.legs} stops in ${Math.floor(r.time / 60)}:${String(r.time % 60).padStart(2, '0')}${r.unpaidLoan ? `, ${money(r.unpaidLoan)} of the loan unpaid` : ''}`
    splitTeam.textContent = `Team pool 70%: ${money(r.team)}`
    splitPers.textContent = `Personal bonuses 30%: ${money(r.personal)}`
    // A crew of 2-3 shares a bigger pot (CREW_SIZE.pot): shown as the crew bonus, per head against riding alone.
    const crewBonus = r.crew > 1 && r.pot ? Math.round((r.pot / r.crew - 1) * 100) : 0
    splitYou.textContent =
      r.players.length === 1
        ? `You (solo): ${money(r.players[0].total)}`
        : r.players.map((p) => `Player ${p.id + 1}: ${money(p.total)}`).join('  ') + (crewBonus > 0 ? `  (crew bonus: fares and bonus +${crewBonus}% a head)` : '')
    netVal.textContent = '$0'
    netRow.classList.remove('on')
    split.classList.remove('on')
    again.classList.remove('on')
    st.seq = 0
    st.rowT = -0.35
    st.rowCount = -1
    st.netT = -1
    st.netShown = -1
    pay.classList.remove('hidden')
    card.scrollTop = 0
    if (document.pointerLockElement) document.exitPointerLock?.()
  }
  function hidePayout() {
    st.payout = false
    st.result = null
    pay.classList.add('hidden')
  }
  function finishCount() {
    for (const row of rows) {
      if (row.hidden) continue
      row.e.classList.add('on')
      row.val.textContent = signed(row.target).replace('+', row.key === 'float' ? '' : '+')
    }
    netVal.textContent = money(st.result.net)
    netRow.classList.add('on')
    split.classList.add('on')
    again.classList.add('on')
    shopBtn.classList.add('on')
    mapPay.classList.add('on')
    ledgerPay.classList.add('on')
    if (st.goals) nextBox.classList.remove('hidden')
    if (st.first) {
      shopBtn.classList.add('hint-glow')
      mapPay.classList.add('hint-glow')
    }
    walletRow.classList.add('on')
    if (st.walletT < 0) st.walletT = 0 // the wallet counts up after the net
    hint.classList.add('hidden')
    if (st.netT < 0) endSequence()
    st.seq = rows.length + 1
  }
  function endSequence() {
    st.netT = 0
    cashSfx.kaching()
    burst()
    if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(RUN.vibrate)
  }
  pay.addEventListener('pointerup', (e) => {
    if (e.target === again || e.target === shopBtn || !st.payout || !st.result || st.seq > rows.length) return
    finishCount()
  })

  // The count: rows one after another, then the net; each count ticks a coin whose pitch climbs.
  // Phase 10: the player's share ticks into their wallet once the net is shown.
  function updateWallet(dt) {
    if (st.walletT < 0 || st.walletT > 1) return
    st.walletT = Math.min(1.0001, st.walletT + dt / 0.9)
    const k = Math.min(1, st.walletT)
    const n = Math.round(lerp(st.walletFrom, st.walletTo, ease(k)))
    if (n !== st.walletShown) {
      st.walletShown = n
      walletVal.textContent = money(n)
    }
    st.tickT -= dt
    if (st.tickT <= 0 && k < 1 && st.walletTo > st.walletFrom) {
      st.tickT = lerp(RUN.tick.max, RUN.tick.min, k)
      cashSfx.tick(0.5 + k * 0.5)
    }
  }
  function updatePayout(dt) {
    updateWallet(dt)
    const r = st.result
    if (!r || st.seq > rows.length) return
    if (st.seq === rows.length) {
      // The net.
      st.rowT += dt
      if (st.rowT < 0) return
      const dur = 1.1
      const k = Math.min(1, st.rowT / dur)
      const n = Math.round(r.net * ease(k))
      if (n !== st.netShown) {
        st.netShown = n
        netVal.textContent = money(n)
      }
      st.tickT -= dt
      if (st.tickT <= 0 && k < 1) {
        st.tickT = lerp(RUN.tick.max, RUN.tick.min, k)
        cashSfx.tick(k)
      }
      if (k >= 1) {
        finishCount()
        endSequence()
      }
      return
    }
    const row = rows[st.seq]
    if (row.hidden || row.target === 0) {
      if (!row.hidden) {
        row.e.classList.add('on')
        row.val.textContent = row.neg ? '\u2212$0' : '$0'
        st.rowT = -0.08
      }
      st.seq++
      if (st.seq === rows.length) st.rowT = -0.25
      return
    }
    st.rowT += dt
    if (st.rowT < 0) return
    if (st.rowCount < 0 || st.rowCount !== st.seq) {
      st.rowCount = st.seq
      row.e.classList.add('on')
    }
    const dur = Math.max(0.28, Math.min(RUN.count.row, 0.25 + Math.abs(row.target) * 0.004))
    const k = Math.min(1, st.rowT / dur)
    const n = Math.round(Math.abs(row.target) * ease(k))
    if (n !== row.shown) {
      row.shown = n
      row.val.textContent = row.neg ? `\u2212$${n}` : row.key === 'float' ? `$${n}` : `+$${n}`
    }
    st.tickT -= dt
    if (st.tickT <= 0 && k < 1) {
      st.tickT = lerp(RUN.tick.max, RUN.tick.min, k)
      if (row.neg) cashSfx.loss()
      else cashSfx.tick(k)
    }
    if (k >= 1) {
      st.seq++
      st.rowT = -0.12
      st.rowCount = -1
      if (st.seq === rows.length) st.rowT = -0.25
    }
  }

  function setShop(show, info, coalText, coalOn, loanText, storeOn = false) {
    const key = `${show}|${info}|${coalText}|${coalOn}|${loanText}|${storeOn}`
    if (key === st.shopKey) return
    st.shopKey = key
    shop.classList.toggle('hidden', !show)
    storeBtn.classList.toggle('hidden', !storeOn)
    shopInfo.textContent = info
    coalBtn.textContent = coalText
    coalBtn.classList.toggle('off', !coalOn)
    loanBtn.textContent = loanText
    loanBtn.classList.toggle('hidden', !loanText)
  }

  return {
    pop,
    setCash,
    setLeg(text) {
      if (text !== st.subText) cashSub.textContent = st.subText = text
    },
    setNote(text) {
      if (text === st.noteText) return
      st.noteText = text
      note.textContent = text
      note.classList.toggle('hidden', !text)
    },
    setShop,
    setMapChip: (on) => {
      mapChip.classList.toggle('hidden', !on)
      ledgerChip.classList.toggle('hidden', !on)
    },
    setNews,
    // The run-again button names the next route.
    setAgain: (text) => {
      if (again.textContent !== text) again.textContent = text
    },
    fade: (on) => fade.classList.toggle('on', on),
    showPayout,
    hidePayout,
    // The wallet after a purchase made from the payout screen.
    setWallet(n) {
      st.walletT = 2
      st.walletTo = n
      walletVal.textContent = money(n)
    },
    get payoutOpen() {
      return st.payout
    },
    update(dt) {
      // The cash readout eases toward the box; the text is written only when the dollar changes.
      if (st.t < 1) {
        st.t = Math.min(1, st.t + dt / RUN.count.cash)
        st.shown = lerp(st.from, st.to, ease(st.t))
        const n = Math.round(st.shown)
        if (n !== st.text) {
          st.text = n
          cashVal.textContent = cashText(n)
          cashVal.classList.toggle('debt', n < 0)
        }
        st.tickT -= dt
        if (st.tickT <= 0 && st.t < 1) {
          st.tickT = lerp(RUN.tick.max, RUN.tick.min, st.t)
          if (st.dir > 0) cashSfx.tick(st.t)
        }
        if (st.t >= 1) {
          cash.classList.remove('up', 'down')
        }
      }
      for (const o of pops) if (o.t > 0 && (o.t -= dt) <= 0) o.e.classList.add('hidden')
      if (st.payout) updatePayout(dt)
    },
  }
}
