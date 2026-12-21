// Free items for videos (Boxity plays and checks every video; the save server verifies the reward token and gives the item):
// a panel of the video items with saved progress ("2/4"), a cash-bonus video, and a small popup offering one now and then.
// Admins control counts, order, BEST tag and the popup from Boxity's dashboard: follow the config, never hard-code it. Only
// for signed-in players on Boxity (ads available); never opens during a video, and the panel closes when a video starts.
import * as bloxity from '../bloxity.js'

// What each item is called if the SDK config is unavailable (ids are the shop's item ids).
const FALLBACK = [
  { id: 'coat-duster', name: 'Dusty Duster', description: 'A weathered long coat.', videos: 1 },
  { id: 'whistle-chime', name: 'Chime Whistle', description: 'A bright, bell-like whistle.', videos: 2 },
  { id: 'paint-crimson', name: 'Crimson Paint', description: 'Paint the engine deep crimson.', videos: 3 },
  { id: 'whistle-shriek', name: 'Shriek Whistle', description: 'A piercing steam shriek.', videos: 4 },
  { id: 'rifle', name: 'Rifle', description: 'A long gun for the roof bandits.', videos: 10, best: true },
]
const CSS = `
.vid{position:fixed;inset:0;z-index:75;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);font-family:Fredoka,system-ui,sans-serif}
.vid.on{display:flex}
.vid-card{width:min(92vw,460px);max-height:min(86dvh,640px);overflow:auto;background:#2a1a10;border:3px solid #e8c27a;border-radius:14px;color:#fff1d6;padding:clamp(12px,3vw,20px);display:flex;flex-direction:column;gap:10px}
.vid-card h2{margin:0;font-size:clamp(20px,4.4vw,26px);color:#ffd27a;display:flex;justify-content:space-between;align-items:center}
.vid-x{min-width:44px;min-height:44px;border:2px solid #e8dcc0;border-radius:12px;background:rgba(0,0,0,.3);color:#fff6e6;font-size:22px;cursor:pointer}
.vid-row{display:flex;gap:10px;align-items:center;background:rgba(255,255,255,.06);border-radius:10px;padding:8px 10px}
.vid-row>div{flex:1;min-width:0}
.vid-row b{display:block;font-size:16px}
.vid-row small{opacity:.75;font-size:12px}
.vid-best{background:#e8a93a;color:#2a1608;border-radius:6px;padding:0 6px;font-size:11px;margin-left:6px}
.vid-go{min-height:44px;min-width:92px;border:0;border-radius:10px;background:#3c8f5a;color:#fff;font:inherit;font-weight:600;cursor:pointer;touch-action:manipulation}
.vid-go:disabled{background:#6b5a46;color:#cdb99a;cursor:default}
.vid-msg{font-size:13px;opacity:.85;min-height:1.2em}
.vid-pop{position:fixed;right:max(10px,env(safe-area-inset-right));bottom:30%;z-index:62;display:none;width:min(54vw,230px);background:#2a1a10;border:3px solid #e8c27a;border-radius:12px;color:#fff1d6;padding:8px 10px;font-family:Fredoka,system-ui,sans-serif;gap:6px;flex-direction:column}
.vid-pop.on{display:flex}
.vid-pop b{color:#ffd27a}`

export function createVideoPanel({ saves, hud, onOpen = () => {}, onGranted = () => {} }) {
  const css = document.createElement('style')
  css.textContent = CSS
  document.head.appendChild(css)
  const root = document.createElement('div')
  root.className = 'vid'
  root.innerHTML = '<div class="vid-card"><h2><span>Free items</span><button class="vid-x" type="button" aria-label="Close">×</button></h2><div class="vid-list"></div><div class="vid-msg"></div></div>'
  document.body.appendChild(root)
  const list = root.querySelector('.vid-list')
  const msg = root.querySelector('.vid-msg')
  const pop = document.createElement('div')
  pop.className = 'vid-pop'
  document.body.appendChild(pop)
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'touchstart']) {
    root.addEventListener(ev, (e) => e.stopPropagation(), { passive: true })
    pop.addEventListener(ev, (e) => e.stopPropagation(), { passive: true })
  }

  const st = { open: false, state: null, cfg: null, busy: false, cooldownUntil: 0, popAt: 0, popUntil: 0, popItem: '', popShown: false, tick: 0 }

  // Available only signed in, on Boxity, with ads.
  const available = () => saves.who.kind === 'user' && bloxity.adsAvailable()

  async function load() {
    const [state, cfg] = await Promise.all([saves.request('/api/railway/video'), bloxity.videoConfig()])
    if (state) st.state = state
    st.cfg = cfg
    render()
  }

  // The items on offer, in config order (the SDK's; else the server's counts over the fallback names).
  function items() {
    const owned = st.state?.owned ?? saves.progress.owned ?? []
    const src = st.cfg?.items?.length ? st.cfg.items : FALLBACK.map((f) => ({ ...f, enabled: true, ...(st.state?.config?.find((c) => c.id === f.id) ?? {}) }))
    return src.filter((i) => i.enabled !== false && !owned.includes(i.id) && FALLBACK.some((f) => f.id === i.id)).map((i) => ({ ...FALLBACK.find((f) => f.id === i.id), ...i }))
  }
  const progressOf = (id) => st.state?.videos?.[id] ?? 0
  const left = () => Math.max(0, st.cooldownUntil - Date.now())
  const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.ceil((ms % 60000) / 1000)).padStart(2, '0')}`

  function render() {
    list.textContent = ''
    const wait = left()
    const add = (title, small, label, onGo, best) => {
      const row = document.createElement('div')
      row.className = 'vid-row'
      const d = document.createElement('div')
      const b = document.createElement('b')
      b.textContent = title
      if (best) {
        const t = document.createElement('span')
        t.className = 'vid-best'
        t.textContent = 'BEST'
        b.appendChild(t)
      }
      const sm = document.createElement('small')
      sm.textContent = small
      d.append(b, sm)
      const go = document.createElement('button')
      go.type = 'button'
      go.className = 'vid-go'
      go.textContent = label
      go.disabled = st.busy || wait > 0
      go.onclick = onGo
      row.append(d, go)
      list.appendChild(row)
    }
    const cash = st.state?.ad
    if (cash && cash.left > 0) add(`+$${cash.amount} cash`, `${cash.left} left today`, wait > 0 ? mmss(wait) : '▶ 1 video', () => watch('cash'))
    for (const it of items()) add(it.name, it.description, wait > 0 ? mmss(wait) : `▶ ${progressOf(it.id)}/${it.videos}`, () => watch(it.id), it.best)
    if (!list.children.length) list.textContent = 'You have everything on offer. Check back later.'
  }

  async function watch(id) {
    if (st.busy) return
    st.busy = true
    msg.textContent = ''
    setOpen(false) // the ad covers the game: close the panel, bring it back only if the video did not count
    const cash = id === 'cash'
    const r = cash ? await bloxity.watchRewarded('cash') : await bloxity.watchItem(id)
    let counted = false
    if (r.status === 'completed' && r.rewardToken) {
      const res = await saves.request('/api/railway/video', cash ? { kind: 'cash', rewardToken: r.rewardToken } : { id, rewardToken: r.rewardToken })
      if (res?.ok) {
        counted = true
        await saves.refresh()
        if (cash) hud?.banner('Cash bonus', `+$${res.delta ?? ''}`, 'good', 2.4)
        else if (res.granted) {
          hud?.banner('New item', `${FALLBACK.find((f) => f.id === id)?.name ?? id} is yours`, 'good', 3)
          onGranted(id)
        }
        await load()
      }
    }
    st.busy = false
    if (!counted) {
      if (r.status === 'denied' && r.retryAfterMs) st.cooldownUntil = Date.now() + r.retryAfterMs
      msg.textContent = r.status === 'denied' ? (r.reason === 'cooldown' ? 'Next video soon.' : 'No more videos for now.') : 'No video right now, try again later.'
      setOpen(true)
    } else if (r.retryAfterMs) st.cooldownUntil = Date.now() + r.retryAfterMs
  }

  function setOpen(on) {
    if (on && !available()) return
    st.open = on
    root.classList.toggle('on', on)
    if (on) {
      hidePop(false)
      onOpen()
      load()
    }
  }
  root.querySelector('.vid-x').onclick = () => setOpen(false)
  root.addEventListener('pointerup', (e) => e.target === root && setOpen(false))
  window.addEventListener('keydown', (e) => {
    if (st.open && e.code === 'Escape') {
      e.stopImmediatePropagation()
      setOpen(false)
    }
  }, true)

  // --- The popup: "Chime Whistle FREE! 1/2" at a calm moment, a few seconds, at the side ---
  function hidePop(dismissed) {
    if (!st.popShown) return
    st.popShown = false
    pop.classList.remove('on')
    if (dismissed) bloxity.popupDismissed()
  }
  function showPop(it, showSec) {
    pop.textContent = ''
    const t = document.createElement('div')
    t.innerHTML = '<b></b> FREE! <span></span>'
    t.querySelector('b').textContent = it.name
    t.querySelector('span').textContent = `${progressOf(it.id)}/${it.videos}`
    const go = document.createElement('button')
    go.type = 'button'
    go.className = 'vid-go'
    go.textContent = '▶ Watch'
    go.onclick = () => {
      hidePop(true)
      watch(it.id)
    }
    const x = document.createElement('button')
    x.type = 'button'
    x.className = 'vid-go'
    x.style.background = '#6b5a46'
    x.textContent = 'Not now'
    x.onclick = () => hidePop(true)
    pop.append(t, go, x)
    pop.classList.add('on')
    st.popShown = true
    st.popUntil = Date.now() + showSec * 1000
  }

  return {
    open: () => setOpen(true),
    close: () => setOpen(false),
    get isOpen() {
      return st.open
    },
    get available() {
      return available()
    },
    // Ticked from the main loop. `calm`: no menu, panel, tutorial, danger, fight or station business is going on.
    update(dt, calm) {
      if (st.popShown && Date.now() > st.popUntil) hidePop(true)
      if (st.open && left() > 0 && (st.tick += dt) > 1) {
        st.tick = 0
        render()
      }
      if (!calm || st.open || st.popShown || st.busy || !available() || Date.now() < st.popAt) return
      st.popAt = Date.now() + 10_000 // at most once every 10 s (Boxity decides how often it really shows)
      ;(async () => {
        if (!st.state) await load()
        const list = items()
        if (!list.length || !(await bloxity.takePopupTurn())) return
        const pick = list.find((i) => progressOf(i.id) > 0) ?? list[0]
        showPop(pick, st.cfg?.popup?.showSec ?? 8)
      })()
    },
  }
}
