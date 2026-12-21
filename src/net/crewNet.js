import { Client } from '@colyseus/sdk'
import { decodeSnap, newSnap, writePose } from '../shared/wire.js'

// The crew connection (Phase 13c): one websocket to the room's SERVER-authoritative train. It
//   - joins (or creates) a `crew` room with the Bloxity token (dev: a dev id) and keeps the seat,
//   - decodes the binary snapshots (10/s) into a ring of preallocated objects (no per-frame garbage),
//   - estimates the server clock so remote poses and the train can be read at "now - a small delay",
//   - sends the player's controls as small commands and their pose at 10/s,
//   - hands out the events (shovel, door, payout, ...) to whoever listens.
// Nothing here draws or decides anything: the room does, this only carries it.

const RING = 16
export const NET = {
  poseEvery: 0.1, // s between own poses (and a keep-alive every 0.5 s while standing still)
  delay: 0.15, // s remote avatars are drawn behind the newest snapshot (one and a half snapshots)
  delayMax: 0.3,
  ctlEvery: 0.1, // s between two commands of one continuous control (throttle, brake)
  extrapolate: 0.25, // s a remote avatar is carried on its velocity when the buffer runs dry
}

export function createCrewNet({ endpoint, open = null, auth, name = '', route = 0, roomId = '', onStatus = () => {} }) {
  const ring = Array.from({ length: RING }, () => ({ at: 0, snap: newSnap() }))
  let head = -1
  let count = 0
  const listeners = {}
  const st = {
    status: 'idle', // idle | connecting | on | lost
    seat: -1,
    roster: [null, null, null],
    profiles: [null, null, null],
    rtt: 0,
    offset: 0, // local ms minus server ms (min-filtered one-way latency included)
    gotOffset: false,
    gap: 0, // smoothed ms between snapshots
    delay: NET.delay,
    jitter: 0,
    bytes: { down: 0, up: 0, snaps: 0 },
    cars: 4,
    route: 0,
    relay: '',
  }
  let room = null
  let lastSnapAt = 0
  const emit = (name, a, b) => {
    const l = listeners[name]
    if (l) for (const fn of l) fn(a, b)
  }
  const setStatus = (s) => {
    if (st.status === s) return
    st.status = s
    onStatus(s)
    emit('status', s)
  }

  function onSnap(bytes) {
    const next = (head + 1) % RING
    const e = ring[next]
    if (!decodeSnap(bytes, e.snap)) return
    const now = performance.now()
    e.at = now
    // Out-of-order or duplicated (a reconnect): drop.
    // (A new run restarts the room's clock at 0: a big step back is that, not a stray old packet.)
    if (head >= 0 && e.snap.t <= ring[head].snap.t && e.snap.t > ring[head].snap.t - 2 && e.snap.run.serial === ring[head].snap.run.serial) return
    head = next
    count = Math.min(RING, count + 1)
    st.bytes.down += bytes.length
    st.bytes.snaps++
    // Server clock: the smallest (local - server) seen is the quickest packet; creep up slowly so a drift never sticks.
    const sample = now - e.snap.t * 1000
    if (!st.gotOffset || sample < st.offset) st.offset = sample
    else st.offset += (sample - st.offset) * 0.01
    st.gotOffset = true
    if (lastSnapAt) {
      const gap = now - lastSnapAt
      st.gap += (gap - st.gap) * 0.1
      st.jitter += (Math.abs(gap - st.gap) - st.jitter) * 0.1
      // The jitter buffer: 1.5 snapshots plus what the connection wobbles by, bounded.
      st.delay = Math.min(NET.delayMax, Math.max(NET.delay, (st.gap + 2.5 * st.jitter) / 1000 + 0.05))
    }
    lastSnapAt = now
    emit('snap', e.snap)
  }

  async function connect() {
    if (room || st.status === 'connecting') return
    setStatus('connecting')
    try {
      const a = await auth() // { token } or { dev }
      // The endpoint is a ws url, { endpoint, roomId, relayRoomId } (a friend's invite / the hub's crew), or a list of those to try in turn.
      // A hub crew (hubCrew.js) opens its room itself: made by the first member, joined through that member's relay.
      if (open) {
        const r = await open({ ...a, name, ...(route ? { route } : {}) })
        room = r.room
        st.relay = r.relay || ''
      }
      const found = room ? null : typeof endpoint === 'function' ? await endpoint() : endpoint
      const tries = (Array.isArray(found) ? found : [found]).map((t) => (t && typeof t === 'object' ? t : { endpoint: t }))
      const opts = { ...a, name, ...(route ? { route } : {}) }
      const failed = []
      for (const t of room ? [] : tries) {
        const join = t.roomId || (String(roomId).includes('~') ? String(roomId).split('~', 2)[1] : roomId)
        for (let k = 0; k < 2 && !room; k++) {
          try {
            st.relay = t.relayRoomId || ''
            const client = new Client(t.endpoint)
            room = join && join !== 'new' ? await client.joinById(join, opts) : await client.create('crew', opts)
          } catch (e) {
            room = null
            // The FIRST error is the real one: a failed join empties and deletes the room, so every retry after it says "room not found".
            failed.push(`${t.tag || 'server'}${k ? ' (retry)' : ''}: ${e?.message || e}${e?.code ? ` [${e.code}]` : ''}`)
            console.warn('[crew] join attempt failed', t.tag, t.endpoint, e)
            if (/not found|full|locked/i.test(String(e?.message)) && k === 0) break // retrying cannot help
            if (k === 0) await new Promise((r) => setTimeout(r, 1200))
          }
        }
        if (room) break
      }
      if (!room) throw new Error(failed.join(' | ') || 'no server')
      st.roomId = room.roomId
      room.onMessage('welcome', (m) => {
        st.seat = m.seat
        st.roster = m.roster
        st.profiles = m.profiles ?? st.profiles
        st.cars = m.cars ?? 4
        st.route = m.route ?? 0
        setStatus('on')
        emit('welcome', m)
      })
      room.onMessage('s', onSnap)
      room.onMessage('ev', (list) => emit('ev', list))
      room.onMessage('roster', (r) => {
        st.roster = r
        emit('roster', r)
      })
      room.onMessage('profiles', (p) => {
        st.profiles = p
        emit('profiles', p)
      })
      room.onMessage('emote', (m) => emit('emote', m))
      room.onMessage('payout', (m) => emit('payout', m))
      room.onMessage('chipped', (m) => {
        const r = chipWait
        chipWait = null
        r?.(m)
      })
      room.onMessage('restart', (m) => emit('restart', m))
      room.onMessage('left', () => {})
      room.onMessage('no', (m) => emit('no', m))
      room.onMessage('pong', (m) => {
        st.rtt = performance.now() - m.t
      })
      room.onDrop?.(() => setStatus('lost'))
      room.onReconnect?.(() => setStatus('on'))
      room.onLeave(() => {
        if (st.status !== 'lost') setStatus('lost')
        room = null
      })
      room.onError?.((code, msg) => console.warn('[crew] error', code, msg))
      pingTimer = setInterval(() => room?.send('ping', { t: performance.now() }), 2000)
    } catch (err) {
      console.warn('[crew] join failed', err)
      room = null
      setStatus('lost')
      emit('failed', err)
    }
  }
  let pingTimer = 0
  let chipWait = null
  const smooth = { on: false, t: 0 }

  // --- Sending ---
  const sent = new Map() // control -> { v, at, timer }
  // A command now. (A bad link must never stall the game: it is fire and forget.)
  function cmd(msg) {
    if (!room || st.status !== 'on') return
    room.send('cmd', msg)
  }
  // A continuous control (throttle, brake): at most one command per NET.ctlEvery, the last value always goes.
  function ctl(key, msg) {
    const now = performance.now()
    let c = sent.get(key)
    if (!c) sent.set(key, (c = { at: -1e9, timer: 0, msg: null }))
    c.msg = msg
    if (now - c.at >= NET.ctlEvery * 1000) {
      c.at = now
      cmd(msg)
    } else if (!c.timer) {
      c.timer = setTimeout(() => {
        c.timer = 0
        c.at = performance.now()
        cmd(c.msg)
      }, NET.ctlEvery * 1000 - (now - c.at))
    }
  }
  const poseBuf = new Uint8Array(16)
  const poseDv = new DataView(poseBuf.buffer)
  let poseAt = 0
  const last = { flags: -1, car: -1, x: 0, y: 0, z: 0, yaw: 0 }
  // The player's own pose, called every frame: goes out at 10/s (and when still, 2/s).
  function sendPose(p, nowS) {
    if (!room || st.status !== 'on') return
    const dt = nowS - poseAt
    if (dt < NET.poseEvery) return
    const moved = p.flags !== last.flags || p.car !== last.car || Math.abs(p.x - last.x) > 0.02 || Math.abs(p.y - last.y) > 0.02 || Math.abs(p.z - last.z) > 0.02 || Math.abs(p.yaw - last.yaw) > 0.02
    if (!moved && dt < 0.5) return
    poseAt = nowS
    last.flags = p.flags
    last.car = p.car
    last.x = p.x
    last.y = p.y
    last.z = p.z
    last.yaw = p.yaw
    const n = writePose(poseDv, 0, p)
    room.send('pose', poseBuf.slice(0, n))
    st.bytes.up += n + 8
  }
  function sendEmote(id) {
    if (room && st.status === 'on') room.send('emote', { id: id || '' })
  }
  function sendProfile(profile) {
    if (room && st.status === 'on') room.send('profile', profile)
  }

  return {
    st,
    ring,
    connect,
    cmd,
    ctl,
    sendPose,
    sendProfile,
    sendEmote,
    again: () => room?.send('again', {}),
    // Dev only (the room refuses it in production): __game.crew.net.dev('devHazard', { kind: 'dynamite' })
    dev: (type, msg = {}) => import.meta.env.DEV && room?.send(type, msg),
    // Chip in toward a train upgrade of seat `to`: resolves with the room's answer { ok, paid, owned, reason }.
    chipIn(item, to, amount) {
      return new Promise((resolve) => {
        if (!room || st.status !== 'on') return resolve({ ok: false, reason: 'offline' })
        chipWait = resolve
        room.send('chipin', { item, to, amount })
        setTimeout(() => chipWait === resolve && ((chipWait = null), resolve({ ok: false, reason: 'timeout' })), 8000)
      })
    },
    leave: () => {
      clearInterval(pingTimer)
      room?.leave()
    },
    on(name, fn) {
      ;(listeners[name] ??= []).push(fn)
    },
    get room() {
      return room
    },
    get seat() {
      return st.seat
    },
    get connected() {
      return st.status === 'on'
    },
    // The newest snapshot (decoded in place: read it, do not keep it).
    get latest() {
      return head >= 0 ? ring[head].snap : null
    },
    get head() {
      return head
    },
    get count() {
      return count
    },
    // The server's clock now, in seconds (the snapshot time base): the raw estimate, which jumps a little
    // whenever a faster packet moves the minimum. Use `smoothNow` for anything drawn.
    serverNow() {
      return (performance.now() - st.offset) / 1000
    },
    // The same clock, steered: it runs at the local rate +-10% toward the estimate, so a jittery link
    // can never make an avatar or the train jump in time. Advanced once per frame by `step(dt)`.
    step(dt) {
      if (!st.gotOffset || !(dt > 0)) return
      const target = (performance.now() - st.offset) / 1000
      if (!smooth.on || Math.abs(target - smooth.t) > 0.6) {
        smooth.on = true
        smooth.t = target
        return
      }
      const err = target - smooth.t
      smooth.t += dt + Math.max(-0.1 * dt, Math.min(0.1 * dt, err * dt))
    },
    get smoothNow() {
      return smooth.on ? smooth.t : (performance.now() - st.offset) / 1000
    },
  }
}
