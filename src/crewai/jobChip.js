import './ai.css'
import { railMenu } from '../railMenu.js'

// The job chip (Phase 14): Engineer / Conductor / Marshal. Tapping one is "I'm on it": the AI crew covers the others and hands a job
// back the moment the player takes it (any control of that job counts too, the chip only makes it stick). Tap the lit one to let go.
// Built once; afterwards only attributes change.
const JOBS = [
  { j: 1, name: 'Engineer', hint: 'coal, steam, brakes' },
  { j: 2, name: 'Conductor', hint: 'passengers' },
  { j: 3, name: 'Marshal', hint: 'bandits' },
]

export function createJobChip({ set, get }) {
  const host = document.querySelector('.hud') ?? document.body
  const box = document.createElement('div')
  box.className = 'job-chip hidden'
  host.appendChild(box)
  // Portrait phones: one small button showing the job (box[data-job]) that opens the three choices.
  railMenu(box, '<i></i>', 'Choose your job')
  const btns = JOBS.map((d) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('aria-pressed', 'false')
    b.innerHTML = `${d.name}<small>${d.hint}</small>`
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    b.addEventListener('pointerup', (e) => {
      e.preventDefault()
      e.stopPropagation()
      set(get() === d.j ? 0 : d.j)
      sync()
    })
    box.appendChild(b)
    return b
  })
  let shown = false
  let lastJob = -1
  function sync() {
    const j = get()
    if (j === lastJob) return
    lastJob = j
    box.dataset.job = `${j}`
    btns.forEach((b, i) => b.setAttribute('aria-pressed', JOBS[i].j === j ? 'true' : 'false'))
  }
  return {
    show(on) {
      if (on === shown) return
      shown = on
      box.classList.toggle('hidden', !on)
      if (on) sync()
    },
    sync,
  }
}
