import { Client } from '@colyseus/sdk'
import { SAVE } from '../config.js'
import * as bloxity from '../bloxity.js'

// The hub connection (Junction Town): one websocket to the `hub` room. The room owns the four boarding
// slots and relays everyone's walking position; this only carries messages, it decides nothing.
//   in : welcome, roster [{i,n,a}], slots [...], p (binary positions), em, no, go, whistle
//   out: m [x,z,yaw,speed,flags] ~10/s, profile {avatar}, choose, cancel, start, emote

const q = new URLSearchParams(location.search)
export const devUser = (import.meta.env.DEV && q.get('devUser')) || ''

export function createHubNet() {
  const st = { status: 'idle', idx: -1, layout: null, hub: null, guest: false, lesson: false, players: new Map(), slots: null, slotsAt: 0, relay: '', http: '', error: '' }
  const listeners = {}
  const emit = (n, a) => listeners[n]?.forEach((fn) => fn(a))
  const on = (n, fn) => ((listeners[n] ||= []).push(fn), () => listeners[n].splice(listeners[n].indexOf(fn), 1))
  let room = null

  const player = (i) => {
    let p = st.players.get(i)
    if (!p) st.players.set(i, (p = { i, name: '', avatar: '', x: 0, z: 0, yaw: 0, speed: 0, flags: 1, tx: 0, tz: 0, tyaw: 0, seen: false, emote: '', emoteT: 0 }))
    return p
  }

  async function auth() {
    for (let i = 0; i < 100 && !bloxity.authState.ready; i++) await new Promise((r) => setTimeout(r, 100))
    const token = bloxity.getToken()
    return token ? { token } : devUser ? { dev: devUser } : {}
  }

  async function connect() {
    if (room || st.status === 'connecting') return
    st.status = 'connecting'
    emit('status', st.status)
    try {
      const a = await auth()
      let target
      if (import.meta.env.DEV && q.get('hubUrl')) target = q.get('hubUrl')
      else if (SAVE.url) target = SAVE.url.replace(/^http/, 'ws')
      else {
        const id = bloxity.authState.user ? String(bloxity.authState.user.id ?? '') : ''
        const e = await bloxity.resolveServerEndpoint(id)
        target = e.endpoint
        st.relay = e.relayRoomId || ''
      }
      st.http = target.replace(/^ws/, 'http')
      st.wsEndpoint = target
      st.auth = a
      const opts = { ...a, name: bloxity.displayName() }
      // CrazyGames "Play with friends" opens ?instantMultiplayer=true: a fresh private room only invited friends can join.
      const instant = q.get('instantMultiplayer') === 'true'
      // A friend's invite or the game page's Join button: ?roomId=. The matchmaker's directory says which pod holds it.
      const launch = instant ? '' : bloxity.launchRoomId()
      if (launch) {
        try {
          const loc = await bloxity.locateRoom(launch)
          if (loc) {
            room = await new Client(loc.endpoint).joinById(loc.roomId, opts)
            st.wsEndpoint = loc.endpoint
            st.relay = loc.relayRoomId || st.relay
          }
        } catch {
          room = null // gone, full or not a hub room: normal matchmaking
        }
      }
      // Not invited: join a hub that already exists on ANY pod, so everyone shares one plaza.
      if (!room && !instant && !SAVE.url && !q.get('hubUrl')) {
        for (const r of (await bloxity.findOpenRooms('hub')).slice(0, 3)) {
          try {
            room = await new Client(r.endpoint).joinById(r.roomId, opts)
            st.relay = r.relayRoomId || ''
            st.wsEndpoint = r.endpoint
            break
          } catch {
            room = null // full, gone or not a hub: try the next
          }
        }
      }
      if (!room) {
        const client = new Client(target)
        room = instant ? await client.create('hub', { ...opts, private: true }) : await client.joinOrCreate('hub', opts)
      }
      bloxity.updateRoom(st.relay ? `${st.relay}~${room.roomId}` : room.roomId) // friends' invites land in this room
      room.onMessage('welcome', (m) => {
        st.idx = m.idx
        st.layout = m.layout
        st.hub = m.hub
        st.guest = !!m.guest
        st.lesson = !!m.lesson
        st.status = 'on'
        emit('welcome', m)
        emit('status', st.status)
      })
      room.onMessage('roster', (list) => {
        const alive = new Set()
        for (const r of list) {
          const p = player(r.i)
          p.name = r.n
          if (p.avatar !== r.a) (p.avatar = r.a), (p.lookDirty = true)
          alive.add(r.i)
        }
        for (const i of [...st.players.keys()]) if (!alive.has(i)) (emit('gone', st.players.get(i)), st.players.delete(i))
        emit('roster', list)
      })
      room.onMessage('slots', (s) => {
        st.slots = s
        st.slotsAt = performance.now()
        emit('slots', s)
      })
      room.onMessage('p', onPositions)
      room.onMessage('em', ([i, e]) => {
        const p = st.players.get(i)
        if (p) (p.emote = e || ''), (p.emoteT = e ? 60 : 0)
        emit('emote', { i, e })
      })
      room.onMessage('no', (m) => emit('no', m))
      room.onMessage('go', (m) => emit('go', m))
      room.onMessage('whistle', (m) => emit('whistle', m))
      room.onLeave(() => {
        st.status = 'lost'
        room = null
        emit('status', st.status)
      })
    } catch (err) {
      st.status = 'lost'
      st.error = String(err?.message || err)
      room = null
      emit('status', st.status)
    }
  }

  function onPositions(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength)
    const n = dv.getUint8(0)
    for (let k = 0, o = 1; k < n && o + 8 <= u.length; k++, o += 8) {
      const i = dv.getUint8(o)
      if (i === st.idx) continue
      const p = player(i)
      p.tx = dv.getInt16(o + 1, true) / 100
      p.tz = dv.getInt16(o + 3, true) / 100
      p.tyaw = (dv.getUint8(o + 5) / 255) * Math.PI * 2
      p.speed = dv.getUint8(o + 6) / 10
      p.flags = dv.getUint8(o + 7)
      if (!p.seen) (p.seen = true), (p.x = p.tx), (p.z = p.tz), (p.yaw = p.tyaw)
    }
  }

  const send = (type, msg) => room?.send(type, msg)
  return {
    st,
    on,
    connect,
    get connected() {
      return st.status === 'on'
    },
    sendMove: (x, z, yaw, speed, flags) => send('m', [Math.round(x * 100) / 100, Math.round(z * 100) / 100, Math.round(yaw * 1000) / 1000, Math.round(speed * 10) / 10, flags]),
    sendProfile: (avatar) => send('profile', { avatar }),
    choose: (slot, size, route) => send('choose', { slot, size, route }),
    cancel: () => send('cancel'),
    start: (slot) => send('start', { slot }),
    emote: (id) => send('emote', { id: id || '' }),
    leave: () => room?.leave(),
  }
}
