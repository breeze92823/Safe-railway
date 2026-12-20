// Time-sliced work (Phase 11). Building a route's textures and geometry in one go would stall a
// frame, so a pack queues small tasks and the main loop runs as many as fit in a budget each
// frame (the default is well under a millisecond of a 16 ms frame; the route map gives it more
// because nothing is moving then). A task is a plain function; `done` promises tell when a batch
// finished. No per-frame allocation once the queue is built.

const queue = []
let busy = 0
let budgetMs = 1.2
let idleWaiters = []
export const stats = { maxTask: 0, worst: '', ran: 0, trace: null } // the slowest task so far (dev: __game.stream.stats)

export function enqueue(task, label = '') {
  queue.push({ task, label })
}
// Queue several tasks and get a promise for when they have all run.
export function enqueueBatch(tasks, label = '') {
  return new Promise((resolve) => {
    let left = tasks.length
    if (!left) return resolve()
    for (const t of tasks) {
      queue.push({
        task: () => {
          t()
          if (--left === 0) resolve()
        },
        label,
      })
    }
  })
}
export const setBudget = (ms) => {
  budgetMs = ms
}
export const pending = () => queue.length
// Resolves when the queue is empty.
export const whenIdle = () => (queue.length ? new Promise((r) => idleWaiters.push(r)) : Promise.resolve())

// Run tasks until the budget is used up (always at least one, so progress never stalls).
export function update() {
  if (!queue.length) return 0
  const t0 = performance.now()
  let n = 0
  do {
    const job = queue.shift()
    busy++
    const j0 = performance.now()
    try {
      job.task()
    } catch (err) {
      console.warn('[stream] task failed', job.label, err)
    }
    const took = performance.now() - j0
    if (took > stats.maxTask) {
      stats.maxTask = took
      stats.worst = job.label
    }
    stats.ran++
    if (stats.trace) stats.trace.push(`${job.label}:${took.toFixed(1)}`)
    busy--
    n++
  } while (queue.length && performance.now() - t0 < budgetMs)
  if (!queue.length && idleWaiters.length) {
    const w = idleWaiters
    idleWaiters = []
    for (const r of w) r()
  }
  return n
}
// Run everything now (a route chosen at boot, before the first frame).
export function flush() {
  while (queue.length) update()
}
