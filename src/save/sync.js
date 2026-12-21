import { SAVE } from '../config.js'
import { apply, fresh, hasProgress, migrate, opId } from './progress.js'

// Saving (Phase 10). Never on the frame loop and never blocking it:
//   - Guests: the save lives in localStorage (written when the browser is idle).
//   - Signed in: the backend (POST /api/railway/ops) is the authority. Changes are queued ops,
//     applied at once on the client (optimistic) and sent debounced (after a payout, a purchase
//     or leaving the page), retried with backoff while offline. The queue and the last copy the
//     server confirmed are cached locally, so a reload offline loses nothing. When the server
//     answers, its copy replaces ours with the still-unsent ops replayed on top; an op it rejects
//     (a forged purchase, say) simply disappears, rolling the wallet back.
//   - First sign-in: a guest save with progress is merged into the account once (the server
//     records the guest id; the guest copy is marked as moved only after the server confirms).
// status(): 'local' (guest), 'saving', 'saved', 'offline' (will retry), 'error' (refused).

const now = () => performance.now() / 1000
const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 60))

function readJson(key) {
  try {
    const s = localStorage.getItem(key)
    return s ? JSON.parse(s) : null
  } catch {
    return null
  }
}
function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false // private mode / quota: the game goes on, the server copy (if any) still counts
  }
}

export function createSaves({ endpoint, auth = () => '' }) {
  const K = SAVE.key
  const keys = {
    guest: `${K}:guest`,
    user: (id) => `${K}:user:${id}`,
  }
  const st = {
    skew: 0, // ms the server's clock is ahead of this device's
    who: { kind: 'guest', id: '' },
    base: fresh(), // last copy the authority confirmed (guest: the save itself)
    pending: [], // ops not yet confirmed by the server
    view: fresh(), // base + pending: what the game shows
    status: 'local',
    flushAt: -1,
    inFlight: false,
    tries: 0,
    retryAt: -1,
    loaded: false,
    lastMs: 0, // how long the last save round trip took
    serial: 0, // bumped on every identity switch (stale answers are dropped)
    synced: false, // the identity's save is known (a guest at once; signed in once the server answered, or the cache stands in offline)
  }
  const listeners = { change: [], status: [], reject: [] }
  const emit = (name, ...a) => {
    for (const fn of listeners[name]) fn(...a)
  }
  const setStatus = (s) => {
    if (s === st.status) return
    st.status = s
    emit('status', s)
  }

  // --- Guest save ---
  function guestSave() {
    const g = migrate(readJson(keys.guest))
    if (!g.guestId) g.guestId = `g-${opId()}`
    return g
  }
  let guestWrite = false
  function persistGuest() {
    if (guestWrite) return
    guestWrite = true
    idle(() => {
      guestWrite = false
      if (st.who.kind === 'guest') writeJson(keys.guest, st.base)
    })
  }

  // --- Signed-in cache: the confirmed copy + the queue ---
  let cacheWrite = false
  function persistCache() {
    if (cacheWrite || st.who.kind !== 'user') return
    cacheWrite = true
    const id = st.who.id
    idle(() => {
      cacheWrite = false
      if (st.who.kind === 'user' && st.who.id === id) writeJson(keys.user(id), { base: st.base, pending: st.pending })
    })
  }

  function rebuild() {
    const v = migrate(st.base)
    for (const op of st.pending) apply(v, op)
    st.view = v
    emit('change', v)
  }

  // --- Server calls ---
  const url = (path) => `${endpoint()}${path}`
  async function call(path, body, { timeout = 8000, keepalive = false } = {}) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeout)
    try {
      // The server takes the account from the Bloxity game token (`auth()`), never from an id we send.
      const a = auth()
      if (!a) throw Object.assign(new Error('no token'), { status: 401 })
      const res = await fetch(url(path), {
        method: body ? 'POST' : 'GET',
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), Authorization: a },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl.signal,
        keepalive,
      })
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
      return await res.json()
    } finally {
      clearTimeout(timer)
    }
  }

  async function flush({ keepalive = false } = {}) {
    if (st.who.kind !== 'user' || st.inFlight || !st.pending.length || !endpoint()) return
    st.inFlight = true
    st.flushAt = -1
    const serial = st.serial
    const sent = st.pending.slice(0, 32)
    setStatus('saving')
    const t0 = performance.now()
    try {
      const res = await call('/api/railway/ops', { ops: sent }, { keepalive })
      if (serial !== st.serial) return
      st.lastMs = Math.round(performance.now() - t0)
      const done = new Set()
      for (const r of res.results ?? []) {
        done.add(r.id)
        if (!r.ok) emit('reject', sent.find((o) => o.id === r.id), r.reason)
      }
      st.pending = st.pending.filter((o) => !done.has(o.id))
      st.base = migrate(res.progress)
      if (Number.isFinite(res.serverTime)) st.skew = res.serverTime - Date.now() // the server owns the date (daily poster, contracts)
      st.tries = 0
      st.retryAt = -1
      persistCache()
      rebuild()
      if (st.pending.length) st.flushAt = now() + 0.2
      else setStatus('saved')
    } catch (err) {
      if (serial !== st.serial) return
      // 4xx: the request itself is bad (it would fail forever): drop the batch, keep playing.
      // A 401 (token missing or not yet valid) is not the batch's fault: keep it and retry like offline.
      if (err.status >= 400 && err.status < 500 && err.status !== 401 && err.status !== 408 && err.status !== 429) {
        st.pending = st.pending.filter((o) => !sent.includes(o))
        persistCache()
        rebuild()
        setStatus('error')
      } else {
        const B = SAVE.backoff
        st.retryAt = now() + B[Math.min(st.tries, B.length - 1)]
        st.tries++
        setStatus('offline')
      }
    } finally {
      st.inFlight = false
    }
  }

  // --- Identity ---
  async function useGuest() {
    st.serial++
    st.synced = false
    st.who = { kind: 'guest', id: '' }
    st.base = guestSave()
    st.pending = []
    persistGuest()
    setStatus('local')
    st.synced = true
    rebuild()
  }

  async function useUser(id) {
    st.serial++
    st.synced = false
    const serial = st.serial
    st.who = { kind: 'user', id }
    const cached = readJson(keys.user(id))
    st.base = migrate(cached?.base)
    st.pending = Array.isArray(cached?.pending) ? cached.pending.filter((o) => o && typeof o.id === 'string') : []
    rebuild()
    // A guest save with progress joins the account once.
    const g = guestSave()
    if (hasProgress(g) && g.migratedTo !== id && !st.pending.some((o) => o.kind === 'migrate' && o.guestId === g.guestId)) {
      const { migratedTo, guestId, ...guest } = g
      void migratedTo
      st.pending.unshift({ id: `m-${guestId}`, kind: 'migrate', guestId, guest })
      rebuild()
    }
    if (!endpoint()) {
      setStatus('offline')
      st.synced = true // the cached copy stands in
      rebuild()
      return
    }
    setStatus('saving')
    const t0 = performance.now()
    try {
      const res = await call('/api/railway/save', null, { timeout: SAVE.loadTimeout * 1000 })
      if (serial !== st.serial) return
      st.lastMs = Math.round(performance.now() - t0)
      st.base = migrate(res.progress)
      if (Number.isFinite(res.serverTime)) st.skew = res.serverTime - Date.now() // the server owns the date (daily poster, contracts)
      persistCache()
      rebuild()
      setStatus(st.pending.length ? 'saving' : 'saved')
      if (st.pending.length) st.flushAt = now()
      st.synced = true
      rebuild()
    } catch {
      if (serial !== st.serial) return
      st.synced = true
      rebuild()
      setStatus('offline') // the cached copy stands in; the queue goes out once the server is back
      st.retryAt = now() + SAVE.backoff[0]
    }
  }

  // The guest copy is marked as moved only once the account has confirmed the merge.
  listeners.change.push((v) => {
    if (st.who.kind !== 'user') return
    const g = readJson(keys.guest)
    if (!g || g.migratedTo === st.who.id || !g.guestId || !st.base.migrated.includes(g.guestId)) return
    const left = fresh()
    left.guestId = g.guestId
    left.migratedTo = st.who.id
    writeJson(keys.guest, left)
    void v
  })

  function setIdentity(userId) {
    const id = userId ? String(userId) : ''
    if (id && st.who.kind === 'user' && st.who.id === id) return st.loadPromise
    if (!id && st.who.kind === 'guest' && st.loaded) return st.loadPromise
    st.loaded = true
    st.loadPromise = id ? useUser(id) : useGuest()
    return st.loadPromise
  }

  // Leaving the page: send what is queued now (keepalive survives the unload).
  const leave = () => {
    if (st.who.kind === 'user' && st.pending.length) flush({ keepalive: true })
    if (st.who.kind === 'guest') writeJson(keys.guest, st.base)
  }
  window.addEventListener('pagehide', leave)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leave()
  })
  window.addEventListener('online', () => {
    if (st.pending.length) st.flushAt = now()
  })

  // Crew run (Phase 13c): the ROOM paid this account, so read the save again to see the new wallet.
  async function refresh() {
    if (st.who.kind !== 'user' || !endpoint()) return false
    const serial = st.serial
    try {
      const res = await call('/api/railway/save', null, { timeout: SAVE.loadTimeout * 1000 })
      if (serial !== st.serial) return false
      st.base = migrate(res.progress)
      if (Number.isFinite(res.serverTime)) st.skew = res.serverTime - Date.now() // the server owns the date (daily poster, contracts)
      persistCache()
      rebuild()
      return true
    } catch {
      return false
    }
  }

  return {
    setIdentity,
    refresh,
    // A direct call to the save server for what is not an op (rewarded videos: the server checks Boxity's token itself).
    // null when signed out, offline or refused; the caller refreshes the save afterwards.
    async request(path, body) {
      if (st.who.kind !== 'user' || !endpoint()) return null
      try {
        return await call(path, body)
      } catch {
        return null
      }
    },
    // Do something to the progress. Returns { ok, reason, delta } at once (optimistic).
    act(op) {
      op = { id: opId(), ...op }
      const v = migrate(st.view)
      const r = apply(v, op)
      if (!r.ok || r.reason === 'dup' || r.reason === 'same') return r
      if (st.who.kind === 'guest') {
        apply(st.base, op)
        persistGuest()
        rebuild()
        setStatus('local')
        return r
      }
      st.pending.push(op)
      persistCache()
      rebuild()
      st.flushAt = now() + SAVE.debounce
      return r
    },
    // Ticked from the main loop (cheap: a couple of comparisons); the network work is async.
    update() {
      if (st.who.kind !== 'user' || st.inFlight) return
      const t = now()
      if (st.flushAt >= 0 && t >= st.flushAt && (st.retryAt < 0 || t >= st.retryAt)) flush()
      else if (st.retryAt >= 0 && t >= st.retryAt && st.pending.length) flush()
      else if (st.retryAt >= 0 && t >= st.retryAt && st.status === 'offline' && !st.pending.length) {
        st.retryAt = -1
        useUser(st.who.id) // the first load failed: try again
      }
    },
    flushNow: () => flush(),
    get progress() {
      return st.view
    },
    // The server's time (ms): the day of the daily poster and the contracts is decided from it, never from this device's clock alone.
    now: () => Date.now() + st.skew,
    get synced() {
      return st.synced
    },
    get status() {
      return st.status
    },
    get who() {
      return st.who
    },
    get pending() {
      return st.pending.length
    },
    get lastMs() {
      return st.lastMs
    },
    onChange: (fn) => listeners.change.push(fn),
    onStatus: (fn) => listeners.status.push(fn),
    onReject: (fn) => listeners.reject.push(fn),
  }
}
