// Full-screen loading overlay shared by the game (index.html) and the hub (hub.html). It is created the moment this
// module runs (import it FIRST) so nothing half-built is ever seen, and is only removed by done() once the caller
// says everything is ready (or after a safety cap so a failed asset can never trap the player).
import { sdk, loadingStep } from './bloxity.js'
// Inside Bloxity the portal draws its own loading screen (SDK game.loadingStep / loadingEnd), so ours stays off there and only
// feeds it status text. It is used when the SDK is absent (dev, blocked CDN, standalone hosting).
const inPortal = !!sdk()
const el = document.createElement('div')
el.id = 'ifr-loading'
el.style.cssText =
  'position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;' +
  'background:radial-gradient(ellipse at 50% 40%,#5a3f2e 0%,#3b2a20 70%);color:#ffe9c4;font-family:Fredoka,system-ui,sans-serif;' +
  'transition:opacity .45s ease;opacity:1;touch-action:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
el.innerHTML =
  '<div style="font-size:clamp(22px,5vw,40px);font-weight:700;letter-spacing:.04em;text-align:center;text-shadow:0 3px 0 #1e130c">IRON FRONTIER RAILWAY</div>' +
  '<div style="width:min(70vw,320px);height:12px;border-radius:8px;background:#24170f;overflow:hidden;box-shadow:inset 0 2px 4px #0008">' +
  '<div id="ifr-load-bar" style="height:100%;width:8%;border-radius:8px;background:linear-gradient(90deg,#ffb347,#ffd98a);transition:width .3s ease"></div></div>' +
  '<div id="ifr-load-text" style="font-size:clamp(14px,3.4vw,18px);font-weight:500;opacity:.85">Loading...</div>'
const bar = el.querySelector('#ifr-load-bar')
const text = el.querySelector('#ifr-load-text')
const mount = () => !inPortal && document.body && !el.isConnected && document.body.appendChild(el)
mount()
if (!inPortal && !el.isConnected) document.addEventListener('DOMContentLoaded', mount, { once: true })

let finished = false
const steps = new Map()

/** Set the status text and optionally a 0..1 progress. */
export function loadingText(msg, progress) {
  if (finished) return
  if (inPortal) return loadingStep(msg)
  text.textContent = msg
  if (progress != null) bar.style.width = `${Math.max(8, Math.min(100, progress * 100))}%`
}

/** Show it again (leaving for the other page): covers the screen until the new page's own overlay takes over. */
export function showLoading(msg) {
  finished = false
  if (inPortal) return loadingStep(msg || 'Loading...')
  el.style.transition = 'none'
  el.style.opacity = '1'
  el.style.pointerEvents = 'auto'
  mount()
  loadingText(msg || 'Loading...', 0.1)
}

/**
 * Hide once every named requirement has been marked ready. `names` are the things to wait for; call ready(name) as each
 * finishes. `maxMs` is a safety cap. Returns { ready }.
 */
export function waitForAll(names, { maxMs = 20000, onDone, label = (n) => `Loading ${n}...` } = {}) {
  for (const n of names) steps.set(n, false)
  const check = () => {
    const total = steps.size
    const done = [...steps.values()].filter(Boolean).length
    const next = [...steps].find(([, v]) => !v)
    if (next) loadingText(label(next[0]), done / total)
    else finish()
  }
  const finish = () => {
    if (finished) return
    finished = true
    onDone?.()
    bar.style.width = '100%'
    el.style.opacity = '0'
    el.style.pointerEvents = 'none'
    setTimeout(() => el.remove(), 500)
  }
  setTimeout(finish, maxMs)
  check()
  return {
    ready(name) {
      if (steps.has(name)) steps.set(name, true)
      check()
    },
  }
}
