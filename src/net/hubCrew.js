import { Client } from '@colyseus/sdk'
import { SAVE } from '../config.js'
import * as bloxity from '../bloxity.js'

// Joining the crew a hub platform sent us to (?crew=<id>&order=<n>). The hub hands out an ID, not a room: Boxity pins each
// player's matchmaker relay to the room it joins, so a room the server makes by itself can't be reached (relay 404 / 4404).
// So the first member (order 0) makes the room with that id through their OWN relay, and the others find it in Boxity's
// directory and join through the creator's relay, like a friend invite. A member who never sees it listed (the creator never
// came) makes it after a wait; making an id that already exists on the pod lands in that same room.
export const HUB_CREW_ID = /^h[a-z0-9]{11}$/

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function openHubCrew({ id, order = 0 }) {
  return async (opts) => {
    if (SAVE.url) return { room: await new Client(SAVE.url.replace(/^http/, 'ws')).create('crew', { ...opts, crew: id }), relay: '' } // local dev: one server
    const deadline = Date.now() + 45000
    let createAt = Date.now() + (order > 0 ? 5000 + order * 2500 : 0)
    const failed = []
    while (Date.now() < deadline) {
      const loc = await bloxity.locateRoom(id).catch(() => null)
      if (loc) {
        try {
          return { room: await new Client(loc.endpoint).joinById(id, opts), relay: loc.relayRoomId || '' }
        } catch (e) {
          failed.push(`join: ${e?.message || e}${e?.code ? ` [${e.code}]` : ''}`)
        }
      } else if (Date.now() >= createAt) {
        try {
          const uid = bloxity.authState.user ? String(bloxity.authState.user.id ?? '') : ''
          const e = await bloxity.resolveServerEndpoint(uid)
          return { room: await new Client(e.endpoint).create('crew', { ...opts, crew: id }), relay: e.relayRoomId || '' }
        } catch (e) {
          failed.push(`create: ${e?.message || e}${e?.code ? ` [${e.code}]` : ''}`)
          createAt = Date.now() + 4000 // probably made a moment ago by a crew mate: look in the directory again first
        }
      }
      await sleep(1500)
    }
    throw new Error(failed.slice(0, 3).join(' | ') || 'the crew never arrived')
  }
}
