// A small "Junction Town" pill in the game page that goes back to the hub (hub.html). Tap twice: the
// first tap asks, so a run is never left by accident. Self-contained: no game state is read.
const q = new URLSearchParams(location.search)
const btn = document.createElement('button')
btn.type = 'button'
btn.textContent = '⌂ HUB'
Object.assign(btn.style, {
  position: 'fixed', right: 'max(10px, env(safe-area-inset-right))', bottom: 'max(10px, env(safe-area-inset-bottom))', zIndex: 6, minHeight: '44px', minWidth: '64px', padding: '6px 14px',
  borderRadius: '999px', border: '2px solid #d9a441', background: 'rgba(42,27,18,.82)', color: '#f1e2b8', font: '600 14px Fredoka, Arial, sans-serif', opacity: '.8', touchAction: 'manipulation', cursor: 'pointer',
})
let armed = 0
btn.onclick = () => {
  if (!armed) {
    btn.textContent = 'LEAVE RUN?'
    btn.style.borderColor = '#38d15c'
    armed = setTimeout(() => ((armed = 0), (btn.textContent = '⌂ HUB'), (btn.style.borderColor = '#d9a441')), 3000)
    return
  }
  const keep = new URLSearchParams()
  for (const k of ['devUser', 'hubUrl', 'q']) if (q.get(k)) keep.set(k, q.get(k))
  location.href = `./hub.html${keep.size ? `?${keep}` : ''}`
}
document.body.appendChild(btn)
