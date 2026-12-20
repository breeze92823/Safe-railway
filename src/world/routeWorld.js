import { CANYON, THEMES, TIME_OF_DAY } from '../config.js'
import { createDesertPack } from './desertPack.js'
import * as stream from './stream.js'
import { beginZone, lastZone } from './zones.js'

// The route's world (Phase 11): which scenery pack, sky and zone the ground is dressed with, and
// how a route is loaded and switched without a hitch.
//
//   load(theme)      builds a pack in the background (time-sliced, world/stream.js). The canyon is
//                    code-split: its module is fetched only when first wanted.
//   prefetch(theme)  load() without waiting (the next route while this one plays).
//   switchTo(route)  waits for the pack, fades the screen out, starts the new zone at the train's
//                    position, swaps the pack, sky and fog, re-dresses the nearby chunks a few a
//                    frame, then fades in. The old pack is disposed by the terrain once no chunk
//                    uses it. Only the current route's pack (plus a prefetched next one) lives.

const moods = {
  desert: { day: TIME_OF_DAY.day, night: TIME_OF_DAY.night },
  canyon: {
    day: { ...TIME_OF_DAY.day, ...CANYON.sky, hemiGround: CANYON.sky.hemiGround },
    night: { ...TIME_OF_DAY.night, ...CANYON.night },
  },
}
for (const k of ['hills', 'trestle', 'pass', 'coast']) {
  moods[k] = { day: { ...TIME_OF_DAY.day, ...THEMES[k].sky }, night: { ...TIME_OF_DAY.night, ...THEMES[k].night } }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function createRouteWorld({ scene, lighting }) {
  const packs = new Map() // theme -> pack (built or building)
  const loading = new Map() // theme -> Promise<pack>
  let terrain = null
  let theme = 'desert'
  let time = 0
  let busy = false
  const stats = { loads: {}, switchMs: 0 }

  function load(want) {
    if (loading.has(want)) return loading.get(want)
    const t0 = performance.now()
    const p = (async () => {
      let pack = packs.get(want)
      if (!pack) {
        if (want === 'canyon') {
          const { createCanyonPack } = await import('./canyonPack.js')
          pack = createCanyonPack(scene)
        } else if (THEMES[want]) {
          const { createThemePack } = await import('./themePack.js')
          pack = createThemePack(scene, want)
        } else pack = createDesertPack(scene)
        packs.set(want, pack)
      }
      await pack.ready
      stats.loads[want] = Math.round(performance.now() - t0)
      return pack
    })()
    loading.set(want, p)
    return p
  }

  return {
    attach(t, first) {
      terrain = t
      packs.set(first.theme, first)
      theme = first.theme
    },
    load,
    prefetch(want) {
      if (want !== theme) load(want)
    },
    isLoaded: (want) => packs.has(want) && !!packs.get(want).ring,
    get theme() {
      return theme
    },
    get busy() {
      return busy
    },
    get stats() {
      return stats
    },
    get packs() {
      return packs
    },
    // Start `route` at the train: resolves once the new ground is dressed around it.
    async switchTo(route, trainS, { fade = null } = {}) {
      if (busy) return false
      busy = true
      const t0 = performance.now()
      try {
        const want = route.theme
        stream.setBudget(6) // nothing is moving yet: build faster
        const pack = await load(want)
        stream.setBudget(1.2)
        const same = want === theme && pack === terrain.pack
        // The same desert again changes nothing; the canyon needs a fresh bridge ahead.
        if (same && want === 'desert') return true
        if (fade) {
          fade(true)
          await sleep(420)
        }
        const zone = beginZone(want, trainS + (THEMES[want] ? THEMES.start : CANYON.start))
        if (pack !== terrain.pack) {
          const old = terrain.pack
          terrain.setPack(pack)
          packs.delete(old.theme)
          loading.delete(old.theme)
        }
        pack.begin(zone)
        lighting.setMoods(moods[want])
        theme = want
        // Re-dress the ground around the train quickly, behind the black screen.
        terrain.setRestyleBudget(8)
        const t1 = performance.now()
        while (terrain.stale() > 0 && performance.now() - t1 < 4000) await sleep(34)
        terrain.setRestyleBudget(1)
        if (fade) fade(false)
        stats.switchMs = Math.round(performance.now() - t0)
        return true
      } finally {
        busy = false
      }
    },
    // Each frame: queued route work, then the pack's river / bridge.
    update(dt, trainS) {
      time += dt
      stream.update()
      terrain?.pack.follow(trainS, time)
    },
    zone: () => lastZone(),
  }
}
