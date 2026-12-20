import { SAVE } from '../config.js'

// The small save mark in the corner (Phase 10): "Saved" for a moment after a save lands,
// "Saving..." while one is out, "Offline, will retry" until the server is back. Text and a class
// only change when the status does; nothing here runs per frame except one timer comparison.
const TEXT = { saving: 'Saving\u2026', saved: 'Saved \u2713', offline: 'Offline, will retry', error: 'Save refused', local: 'Saved on this device \u2713' }

export function createSaveMark() {
  const e = document.createElement('div')
  e.className = 'save-mark'
  e.setAttribute('aria-live', 'polite')
  document.body.appendChild(e)
  let hideAt = -1
  let shown = ''
  return {
    set(status) {
      if (status === shown) return
      shown = status
      e.textContent = TEXT[status] ?? ''
      e.className = `save-mark on ${status}`
      hideAt = status === 'offline' || status === 'saving' ? -1 : performance.now() / 1000 + SAVE.markFor
    },
    update() {
      if (hideAt >= 0 && performance.now() / 1000 > hideAt) {
        hideAt = -1
        e.classList.remove('on')
        shown = ''
      }
    },
  }
}
