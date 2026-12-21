// A one-button menu for a group of HUD buttons (portrait phones): a small toggle opens a tray of the
// buttons and the tray closes again when one of them is used or the player taps anywhere else.
// Wide layouts never see the toggle (CSS hides it), so the buttons stay as they were there.
// Returns { toggle, close }.
export function railMenu(box, html, label) {
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'rail-toggle'
  toggle.setAttribute('aria-label', label)
  toggle.setAttribute('aria-expanded', 'false')
  toggle.innerHTML = html
  box.insertBefore(toggle, box.firstChild)

  const set = (on) => {
    box.classList.toggle('open', on)
    toggle.setAttribute('aria-expanded', on ? 'true' : 'false')
  }
  toggle.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  toggle.addEventListener('pointerup', (e) => {
    e.preventDefault()
    e.stopPropagation()
    set(!box.classList.contains('open'))
  })
  // A button in the tray was used: close (capture, so it runs even if the button stops the event).
  box.addEventListener(
    'pointerup',
    (e) => {
      if (!toggle.contains(e.target)) set(false)
    },
    true,
  )
  // A tap anywhere else closes it too.
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (box.classList.contains('open') && !box.contains(e.target)) set(false)
    },
    true,
  )
  return { toggle, close: () => set(false) }
}
