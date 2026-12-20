import { BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { FEATURES as F, RUNMODS } from '../config.js'
import { origin } from '../origin.js'
import { applyRun, clearOf, createLimits, featuresFor, goldFor, nextSpan } from '../shared/features.js'
import { heightAt, sampleAt } from '../track.js'
import { lastZone } from '../world/zones.js'
import { disposeTree } from '../world/packs.js'
import './events.css'

// Tunnels, low portals and the bridge speed limit, the client side (Phase 16b). The RULES live in shared/features.js (the room
// runs them for a crew, this module runs the same code for a solo run); this file draws and plays them:
//   tunnels   one merged mesh per run (walls, roof, two portal frames: ~1k triangles each, one draw), a hill over it in
//             terrain.js. A bell rings F.warn seconds before a portal (never closer than F.portalMin m) and a DUCK chip counts
//             down. The portal beam is F.lintel m over the rail: a player standing on a roof is knocked off (riding.throwOff),
//             crouching passes (player.ducking). Inside, the exposure dips (lighting.setTunnel) and comes back at the far portal.
//             A fallen or walking player is never trapped: the tunnel has no collider, the hill over it is ground.
//   limit     a sign chip from F.limit.sign m out ("LIMIT 9 · 320 m"), then on the span ("stay under 9": red when over). The
//             fine is the rules' (host.economy.fine), shown as a banner; the room's `limit` event does the same in a crew run.
const m4 = new Matrix4()
const q = new Quaternion()
const p3 = new Vector3()
const one = new Vector3(1, 1, 1)
const UP = new Vector3(0, 1, 0)
const o = {}

// The route's spans for the zone now under the train (cached by zone start): what stations, attacks and events keep clear of.
const cache = { key: '', f: null }
function currentFeatures(route) {
  const z = lastZone()
  if (!z || route.id < 3) return null
  const k = `${route.id}:${z.s0}`
  if (cache.key !== k) {
    cache.key = k
    cache.f = featuresFor(route, z.s0)
  }
  return cache.f
}
// Is a station mark at s too close to a tunnel or the limited bridge?
export function stationBlocked(route, s) {
  const f = currentFeatures(route)
  return !!f && !clearOf(f, s, F.avoid + 40)
}
// Metres ahead of s to the next span (0 inside, 1e9 none).
export function spanAhead(route, s) {
  const f = currentFeatures(route)
  return f ? nextSpan(f, s) : 1e9
}

function slab(w, h, l, x, y, z, yaw) {
  const g = new BoxGeometry(w, h, l)
  q.setFromAxisAngle(UP, yaw)
  m4.compose(p3.set(x, y, z), q, one)
  g.applyMatrix4(m4)
  return g.toNonIndexed()
}
function buildTunnels(f) {
  if (!f.tunnels.length) return null
  sampleAt(f.tunnels[0].a, o)
  const bx = o.x
  const bz = o.z
  const parts = []
  for (const t of f.tunnels) {
    for (let s = t.a; s < t.b; s += 10) {
      const sm = Math.min(s + 5, t.b)
      sampleAt(sm, o)
      const yaw = Math.PI - o.heading
      const cs = Math.cos(o.heading)
      const sn = Math.sin(o.heading)
      const y = heightAt(sm)
      const px = o.x - bx
      const pz = o.z - bz
      parts.push(slab(9.2, 0.8, 10.4, px, y + 5.5, pz, yaw))
      for (const side of [-1, 1]) parts.push(slab(0.8, 5.2, 10.4, px + cs * side * 4.2, y + 2.6, pz + sn * side * 4.2, yaw))
    }
    for (const s of [t.a, t.b]) {
      sampleAt(s, o)
      const yaw = Math.PI - o.heading
      const cs = Math.cos(o.heading)
      const sn = Math.sin(o.heading)
      const y = heightAt(s)
      const px = o.x - bx
      const pz = o.z - bz
      parts.push(slab(12, 1.0, 1.6, px, y + F.lintel + 0.5, pz, yaw)) // the beam: its underside is the lintel
      for (const side of [-1, 1]) parts.push(slab(1.8, F.lintel + 1, 1.6, px + cs * side * 5.0, y + (F.lintel + 1) / 2, pz + sn * side * 5.0, yaw))
    }
  }
  const geo = mergeGeometries(parts)
  for (const g of parts) g.dispose()
  const mesh = new Mesh(geo, new MeshStandardMaterial({ color: '#5b524a', roughness: 0.95, flatShading: true, side: 2 }))
  mesh.frustumCulled = false
  mesh.userData.base = { x: bx, z: bz }
  return mesh
}

export function createFeatureWorld({ scene, train, run, riding, player, lighting, hud, sfx, getRoute, net = null, director = null }) {
  const root = new Group()
  root.name = 'tunnels'
  scene.add(root)
  let feats = null
  let mesh = null
  let key = ''
  let serial = -1
  let limits = null
  let tIdx = 0 // the next tunnel whose portal is ahead
  let belled = -1
  let prevPs = 0
  let dim = 0
  let chipText = ''
  let chipBad = false
  let limState = 0 // 0 none, 1 sign in view, 2 on the span
  const chip = document.createElement('div')
  chip.className = 'hz-chip'
  chip.style.top = 'calc(env(safe-area-inset-top, 0px) + 92px)'
  document.body.appendChild(chip)
  const stats = { knocks: 0, bells: 0, ducked: 0, fines: 0, gold: 0 }
  // A gold shipment's cargo, paid at the end of the line if the last car is still aboard (solo: the room pays a crew's).
  run.onBeforeResult?.((eco) => {
    if (net || !feats?.gold || shedSeen) return
    const pay = RUNMODS.gold.pay[getRoute().id] ?? 0
    eco.saved(pay, 0)
    stats.gold += pay
    hud.banner('Gold delivered', `+$${pay} cargo payment`, 'good', 3)
  })
  director?.setPlanScale?.((n) => (goldFor(getRoute(), run.serial) ? Math.min(RUNMODS.gold.attacksMax, n * RUNMODS.gold.attacksX) : n))

  function setChip(text, bad) {
    if (text === chipText && bad === chipBad) return
    chipText = text
    chipBad = bad
    chip.textContent = text
    chip.classList.toggle('on', !!text)
    chip.classList.toggle('bad', bad)
  }

  function rebuild() {
    const route = getRoute()
    const z = lastZone()
    const k = `${route.id}:${z?.s0}`
    if (k === key) return
    key = k
    if (mesh) {
      root.remove(mesh)
      disposeTree(mesh)
      mesh = null
    }
    feats = z && route.id >= 3 ? featuresFor(route, z.s0) : null
    if (feats && !feats.spans.length) feats = null
    if (feats) {
      mesh = buildTunnels(feats)
      if (mesh) root.add(mesh)
    }
  }

  function handle(ev) {
    if (ev.k === 'limitEnter') {
      hud.banner('Bridge limit', `Stay under ${Math.round(ev.speed * 3.6)} km/h on the bridge`, '', 2.2)
    } else if (ev.k === 'limit') {
      if (ev.amount > 0) {
        stats.fines += ev.amount
        hud.banner('Over the bridge limit', `Fined $${ev.amount} (${ev.over}s too fast)`, 'bad', 2.6)
        sfx?.play?.('pin', null, { gain: 0.6, rate: 0.8 })
      } else hud.banner('Bridge crossed', 'Under the limit: no fine', 'good', 1.8)
    }
  }

  let announced = false
  let shedSeen = false
  function newRun() {
    serial = run.serial
    announced = false
    shedSeen = false
    rebuild()
    if (feats) applyRun(feats, getRoute(), run.serial)
    tIdx = 0
    belled = -1
    limits = null
    if (feats?.limit && !net) limits = createLimits({ features: feats, host: { emit: (k, d) => handle({ k, ...d }), economy: run.economy } })
    prevPs = -1
  }

  return {
    handle,
    get stats() {
      return stats
    },
    get features() {
      return feats
    },
    // Solo: the shared rules' view of the line for the AI engineer (the limit sign as a human reads it).
    fillView(v) {
      if (feats?.limit) {
        const d = feats.limit.a - train.s
        v.limSpeed = feats.limit.speed
        v.limEnd = feats.limit.b - train.s
        v.limDist = d < F.limit.sign ? d : 1e9
      } else {
        v.limSpeed = 0
        v.limDist = 1e9
        v.limEnd = -1
      }
    },
    // Solo: how far to the next tunnel/limit span (stations, attack starts and hazards keep clear of them).
    update(dt) {
      if (serial !== run.serial) newRun()
      if (train.shed) shedSeen = true
      if (feats && !announced && run.active && !run.atDepot) {
        announced = true
        if (feats.damaged) hud.banner('Damaged bridge', `The trestle is weak: crawl across at ${Math.round(feats.limit.speed * 3.6)} km/h`, 'bad', 3)
        else if (feats.gold) hud.banner('Gold shipment aboard', 'Twice the bandits; keep the last car to be paid', 'bad', 3)
      }
      else if (!feats && key !== `${getRoute().id}:${lastZone()?.s0}`) rebuild()
      if (mesh) mesh.position.set(mesh.userData.base.x - origin.x, 0, mesh.userData.base.z - origin.z)
      if (!feats) {
        if (dim > 0) lighting.setTunnel((dim = 0))
        setChip('', false)
        return
      }
      const s = train.s
      const speed = Math.abs(train.speed)
      limits?.update(dt, { trainS: s, speed: train.speed, running: run.active })
      // --- the bridge limit chip ---
      const L = feats.limit
      let text = ''
      let bad = false
      limState = 0
      if (L && s < L.b && s > L.a - F.limit.sign) {
        if (s < L.a) {
          limState = 1
          text = `BRIDGE LIMIT ${Math.round(L.speed * 3.6)} km/h · ${Math.max(0, Math.round((L.a - s) / 10) * 10)} m`
          bad = speed > L.speed + 3.5 && L.a - s < 140
        } else {
          limState = 2
          bad = speed > L.speed + F.limit.over
          text = bad ? `TOO FAST · ${Math.round(L.speed * 3.6)} km/h` : `ON THE BRIDGE · stay under ${Math.round(L.speed * 3.6)} km/h`
        }
      }
      // --- tunnels: the bell, the duck, the dim ---
      const T = feats.tunnels
      while (tIdx < T.length && s > T[tIdx].b + 60) tIdx++
      let dimWant = 0
      if (tIdx < T.length) {
        const t = T[tIdx]
        const ahead = t.a - s
        const bell = Math.max(F.portalMin, speed * F.warn)
        if (ahead < bell && ahead > -80 && player.riding) {
          const secs = Math.max(0, ahead / Math.max(speed, 3))
          if (belled !== tIdx) {
            belled = tIdx
            stats.bells++
            sfx?.play?.('bell', null)
          }
          if (ahead > 0 && player.onRoof) {
            text = player.ducking ? `TUNNEL · ${secs.toFixed(1)}s` : `DUCK! TUNNEL · ${secs.toFixed(1)}s`
            bad = !player.ducking
          }
        }
        // The player's own place on the line decides the knock (the cars pass the portal one by one).
        if (player.riding && ahead < 90 && ahead > -(F.avoid + 160)) {
          const car = train.cars?.[riding.carIndex]
          const ps = car ? car.s - riding.z : s // the player's own place on the line: the car's arc position, shifted by where they stand in it (-Z is forward)
          if (prevPs >= 0 && prevPs < t.a && ps >= t.a && ps < t.a + 40 && player.onRoof) {
            if (player.ducking) stats.ducked++
            else if (riding.throwOff(Math.random() < 0.5 ? -1 : 1, 'tunnel')) {
              stats.knocks++
              hud.banner('Knocked off!', 'Duck for low tunnels', 'bad', 2)
            }
          }
          prevPs = ps
          // Exposure: dark between the portals, easing over 14 m either side.
          const inside = Math.min(ps - (t.a - 14), t.b + 14 - ps)
          dimWant = Math.max(0, Math.min(1, inside / 28))
        } else prevPs = -1
      } else prevPs = -1
      dim += (dimWant - dim) * Math.min(1, dt * 6)
      lighting.setTunnel(dim < 0.01 ? 0 : dim)
      setChip(text, bad)
    },
    dev: { get tIdx() { return tIdx }, get chip() { return chipText } },
  }
}
