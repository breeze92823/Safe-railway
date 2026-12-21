// The "Left behind" panel: the game's own Respawn button (its label is Boxity's countdown, live only at 0) and a Revive video
// button, in the centre of the screen (Boxity's death-screen banners sit along the edges). Built once, only shown on Boxity:
// without it recover.js respawns at once as before.
let root = null
let btn = null
let revive = null
let sub = null
let counting = null

function build() {
  const css = document.createElement('style')
  css.textContent = `
.dead-ui{position:fixed;inset:0;display:none;align-items:center;justify-content:center;z-index:60;pointer-events:none;font-family:Fredoka,system-ui,sans-serif}
.dead-ui.on{display:flex}
.dead-card{pointer-events:auto;display:flex;flex-direction:column;gap:clamp(8px,2dvh,14px);align-items:center;padding:clamp(14px,3vw,26px) clamp(18px,4vw,36px);background:rgba(34,20,12,.88);border:3px solid #e8c27a;border-radius:14px;color:#fff1d6;text-align:center;max-width:min(86vw,420px);box-shadow:0 8px 30px rgba(0,0,0,.5)}
.dead-card h2{margin:0;font-size:clamp(22px,4.2vw,32px);color:#ffd27a;letter-spacing:.04em}
.dead-card p{margin:0;font-size:clamp(13px,2.4vw,16px);opacity:.85}
.dead-card button{min-height:48px;min-width:min(64vw,240px);font:inherit;font-size:clamp(16px,3vw,20px);font-weight:600;border:0;border-radius:10px;padding:10px 20px;cursor:pointer;touch-action:manipulation}
.dead-card .dead-go{background:#e8a93a;color:#2a1608}
.dead-card .dead-go:disabled{background:#6b5a46;color:#cdb99a;cursor:default}
.dead-card .dead-rev{background:#3c8f5a;color:#fff}
.dead-card .dead-rev[hidden]{display:none}`
  document.head.appendChild(css)
  root = document.createElement('div')
  root.className = 'dead-ui'
  root.innerHTML = '<div class="dead-card"><h2>Left behind</h2><p></p><button class="dead-go" type="button"></button><button class="dead-rev" type="button" hidden>▶ Watch a video to revive</button></div>'
  document.body.appendChild(root)
  sub = root.querySelector('p')
  btn = root.querySelector('.dead-go')
  revive = root.querySelector('.dead-rev')
}

// handle: Boxity's death handle (onCountdown); onRespawn() / onRevive() are the buttons; canRevive: show the video button.
export function showDeathUi({ handle, text, canRevive, onRespawn, onRevive }) {
  if (!root) build()
  sub.textContent = text
  btn.disabled = true
  btn.textContent = '…'
  revive.hidden = !canRevive
  revive.disabled = false
  btn.onclick = () => onRespawn()
  revive.onclick = () => {
    revive.disabled = true
    onRevive()
  }
  counting?.()
  counting = handle?.onCountdown?.((n) => {
    btn.disabled = n > 0
    btn.textContent = n > 0 ? `Respawn in ${n}` : 'RESPAWN'
  })
  if (!handle) {
    btn.disabled = false
    btn.textContent = 'RESPAWN'
  }
  root.classList.add('on')
}

export function hideDeathUi() {
  counting?.()
  counting = null
  root?.classList.remove('on')
}
// The video's ad covers the screen: hide the card while it runs, bring it back if the video did not count.
export function setDeathUiVisible(on) {
  root?.classList.toggle('on', on)
}
