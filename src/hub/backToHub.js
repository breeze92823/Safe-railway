// A small "Junction Town" pill in the game page that goes back to the hub (hub.html). Tap twice: the
// first tap asks, so a run is never left by accident. Self-contained: no game state is read.
// Styled by .hub-back in hud.css: bottom-right with a mouse, beside the touch top buttons on a phone
// (bottom-right is where the cab controls live on touch).
import { showLoading } from '../loadingScreen.js'
const q = new URLSearchParams(location.search)
const btn = document.createElement('button')
btn.type = 'button'
btn.className = 'hub-back'
btn.textContent = '⌂ HUB'
let armed = 0
btn.onclick = () => {
  if (!armed) {
    btn.textContent = 'LEAVE RUN?'
    btn.classList.add('armed')
    armed = setTimeout(() => ((armed = 0), (btn.textContent = '⌂ HUB'), btn.classList.remove('armed')), 3000)
    return
  }
  const keep = new URLSearchParams()
  for (const k of ['devUser', 'hubUrl', 'q']) if (q.get(k)) keep.set(k, q.get(k))
  showLoading('Heading to Junction Town...')
  location.href = `./hub.html${keep.size ? `?${keep}` : ''}`
}
document.body.appendChild(btn)
