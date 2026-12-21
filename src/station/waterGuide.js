import './waterGuide.css'

// Step-by-step help when the tender's water tank runs dry: a small card on the left that ticks off
// what to do (stop at a station, walk to the tower chain, fill a bucket by hand, carry it to the
// tender hatch, pour it in) and highlights the step you are on. It appears once the tank is empty
// and goes away when the tank has water again (or the player taps the cross). DOM is built once and
// only touched when a step or a number changes.

const STEPS = [
  { t: 'Stop the train', d: 'Brake beside a station with a water tower' },
  { t: 'Get out and walk to the tower', d: 'Stand next to its chain' },
  { t: 'Fill the bucket', d: 'Hold <kbd>E</kbd> (FILL BUCKET) at the chain' },
  { t: 'Carry it to the tender', d: 'Climb up and stand by the round hatch on top' },
  { t: 'Pour it in', d: 'Hold <kbd>E</kbd> (POUR). Repeat until the tank has water' },
]
const NEED = 0.3 // tank fraction that ends the guide

export function createWaterGuide() {
  const root = document.createElement('div')
  root.className = 'water-guide hidden'
  root.innerHTML = '<div class="wg-head"><b>Out of water!</b><button type="button" class="wg-x" aria-label="Close">&times;</button></div><div class="wg-sub">Fetch some by hand from the station:</div><ol class="wg-list"></ol><div class="wg-bar"><i></i></div>'
  const list = root.querySelector('.wg-list')
  const bar = root.querySelector('.wg-bar i')
  const items = STEPS.map((s) => {
    const li = document.createElement('li')
    li.innerHTML = `<b>${s.t}</b><span>${s.d}</span>`
    list.appendChild(li)
    return li
  })
  document.body.appendChild(root)
  let active = false
  let dismissed = false
  let armed = true // re-arms once the tank has been filled past NEED
  let step = -1
  let barQ = -1
  const x = root.querySelector('.wg-x')
  x.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    dismissed = true
    set(false)
  })
  function set(on) {
    if (on === active) return
    active = on
    root.classList.toggle('hidden', !on)
    if (!on) step = -1
  }

  // s: { tank, stopped, near, handMode, bucket, nearHatch, pouring, filling }
  function update(dt, s) {
    if (s.tank >= NEED) {
      if (active) set(false)
      armed = true
      dismissed = false
      return
    }
    if (s.tank <= 0.004 && armed && !dismissed) {
      armed = false
      set(true)
    }
    if (!active) return
    // The step you are on: the first one not done yet.
    let cur = 0
    if (s.stopped) cur = 1
    if (s.stopped && (s.near || s.bucket > 0)) cur = 2
    if (s.bucket >= 0.999 || (s.bucket > 0 && !s.near)) cur = 3
    if (s.bucket > 0 && s.nearHatch) cur = 4
    if (cur !== step) {
      step = cur
      for (let i = 0; i < items.length; i++) {
        items[i].className = i < cur ? 'done' : i === cur ? 'now' : ''
      }
    }
    // The bar shows the bucket while filling/pouring, else the tank.
    const q = Math.round((s.bucket > 0 ? s.bucket : s.tank / NEED) * 50)
    if (q !== barQ) {
      barQ = q
      bar.style.transform = `scaleX(${Math.min(1, q / 50)})`
    }
  }
  return { update, get active() { return active } }
}
