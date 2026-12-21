import { BufferAttribute, CanvasTexture, Mesh, MeshStandardMaterial, SRGBColorSpace } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { STATION, TRACK, TRAIN } from '../config.js'
import { origin, onRebase } from '../origin.js'
import { RAPIER, addFixed } from '../physics.js'
import * as physics from '../physics.js'
import { fontReady } from '../propkit.js'
import { currentRoute } from '../routes.js'
import { ensureAhead, gradeAt, heightAt, sampleAt } from '../track.js'
import { Frames, bend } from './kit.js'
import { lookFor } from './looks.js'
import { buildStation } from './model.js'

// Stations along the line (replaces the Phase 2 platform markers). Two are
// pooled: the one ahead (current) and the one just passed, which stays where it
// is until it is reused 3 km on. Each is built in station space (u along the
// line from the stop mark, v across it) and bent onto the curved rails; its
// static parts are 3 meshes (vertex-coloured kit, lamp glass, name boards) and
// a few dozen fixed box colliders the player walks among.
//
// Stop detection (Smooth Stop, overshoot, short) works on the cab centre as
// before, now against the stop mark. A stop with the cab within boardWindow of
// the mark puts every coach step at the platform: the station is then
// `stopped` and passengers get off and on (passengers/), and the tender's hatch
// is under the water tower (tower.js).

const P = STATION.platform
const U0 = P.u0 - 12
const U1 = 12

function paintSign(canvas, name, colors = {}) {
  const g = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  const bg = colors.sign ?? STATION.colors.sign
  const fg = colors.signText ?? STATION.colors.signText
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  g.strokeStyle = fg
  g.lineWidth = 6
  g.strokeRect(10, 10, w - 20, h - 20)
  g.strokeRect(20, 20, w - 40, h - 40)
  g.fillStyle = fg
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  let size = 74
  g.font = `700 ${size}px Fredoka, sans-serif`
  while (g.measureText(name.toUpperCase()).width > w - 70 && size > 30) {
    size -= 4
    g.font = `700 ${size}px Fredoka, sans-serif`
  }
  g.fillText(name.toUpperCase(), w / 2, h / 2 + 4)
}

export function createStations({ scene, train }) {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 })
  // Lamp glass is part of the same mesh: its vertices carry glow = 1, which adds
  // the emissive colour (bright at night) in the shader, so it costs no extra draw call.
  const glow = { value: 0.15 }
  material.emissive.set(STATION.colors.lampGlass)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glow
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'attribute float glow;\nvarying float vGlow;\n#include <common>').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'uniform float uGlow;\nvarying float vGlow;\n#include <common>')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlow * uGlow;')
  }

  // Hatch offset: the tender's hatch arc length relative to the cab centre (u of the tower).
  const tender = train.cars[1]
  const towerU = tender.s - STATION.hatch.z - (train.s - TRAIN.cab.z)

  let nameIndex = 0
  const pool = [0, 1].map((id) => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 112
    const tex = new CanvasTexture(canvas)
    tex.colorSpace = SRGBColorSpace
    tex.anisotropy = 4
    const signMaterial = new MeshStandardMaterial({ map: tex, roughness: 0.8, vertexColors: true })
    const st = {
      id,
      active: false,
      visible: false, // drawn: within STATION.drawRange of the train
      s0: 0,
      y: 0,
      ax: 0,
      az: 0,
      name: '',
      canvas,
      tex,
      frames: new Frames(U0, U1),
      mesh: null,
      signs: null,
      signMaterial,
      colliders: [],
      solids: null,
      serial: 0, // bumped on every placement: passengers belong to one serial
    }
    return st
  })
  let current = 0
  let forceVisible = false // a player left behind respawns at the next station: it is drawn although the train is far
  const tmp = { x: 0, z: 0, h: 0 }

  // First stop mark at or after `from` on level track, with the tower clear of a telegraph pole.
  let blocked = null // Phase 16b: (s) => true near a tunnel or the limited bridge
  function levelSpot(from) {
    for (let s = from; s < from + STATION.flatSearch; s += 6) {
      if (blocked && blocked(s)) continue
      const pole = (((s + towerU) % TRACK.pole.spacing) + TRACK.pole.spacing) % TRACK.pole.spacing
      if (pole < 6 || pole > TRACK.pole.spacing - 6) continue
      let ok = true
      for (let t = s + P.u0 - 30; t <= s + U1 + 30 && ok; t += 5) if (Math.abs(gradeAt(t)) > 0.0008) ok = false
      if (ok) return s
    }
    return from
  }

  function clearColliders(st) {
    for (const c of st.colliders) physics.world.removeCollider(c, false)
    st.colliders.length = 0
  }

  const straight = new Map() // look -> { mesh, signs, solids } before bending (never drawn; cloned per placement)
  function straightStation(look) {
    let b = straight.get(look)
    if (b) return b
    const built = buildStation(towerU, look)
    const glowAttr = (geo, v) => geo.setAttribute('glow', new BufferAttribute(new Float32Array(geo.attributes.position.count).fill(v), 1))
    glowAttr(built.geometry, 0)
    glowAttr(built.glass, 1)
    b = { mesh: mergeGeometries([built.geometry, built.glass]), signs: built.signs, solids: built.solids }
    built.geometry.dispose()
    built.glass.dispose()
    if (straight.size >= 8) {
      // ~0.9 MB each: keep the last few looks (a route has fewer stations than this).
      const [oldLook, old] = straight.entries().next().value
      old.mesh.dispose()
      old.signs.dispose()
      straight.delete(oldLook)
    }
    straight.set(look, b)
    return b
  }

  function place(st, from, keep = false, exact = false) {
    ensureAhead(from + STATION.flatSearch + 100)
    st.s0 = exact ? from : levelSpot(from)
    st.y = heightAt(st.s0)
    st.frames.fill(st.s0, st.y, sampleAt)
    st.frames.at(0, 0, tmp)
    st.ax = tmp.x
    st.az = tmp.z
    if (!keep || st.name === undefined) {
      const list = currentRoute().stations
      st.nameIndex = nameIndex // the line's next stops follow this one (inspect/notice.js)
      st.name = list[nameIndex % list.length]
      nameIndex++
    }
    st.serial++
    st.active = true

    // Geometry: the straight model is built once per look (it is seeded, so every build is identical) and cached; each placement
    // bends a copy to the curve here. Building it took 15-30 ms on desktop, a visible hitch on phones at every departure.
    const built = straightStation(lookFor(st.name))
    for (const [key, geo, mat, shadow] of [
      ['mesh', built.mesh.clone(), material, true],
      ['signs', built.signs.clone(), st.signMaterial, false],
    ]) {
      bend(geo, st.frames, st.ax, st.az)
      if (st[key]) {
        st[key].geometry.dispose()
        st[key].geometry = geo
      } else {
        st[key] = new Mesh(geo, mat)
        st[key].castShadow = shadow
        st[key].receiveShadow = true
        st[key].matrixAutoUpdate = false
        scene.add(st[key])
      }
      st[key].visible = true
    }
    st.solids = built.solids
    position(st)
    const look = lookFor(st.name)
    paintSign(st.canvas, st.name, look.colors)
    st.tex.needsUpdate = true
    fontReady.then(() => {
      paintSign(st.canvas, st.name, look.colors)
      st.tex.needsUpdate = true
    })

    // Colliders: long solids split into short pieces so they follow the curve.
    clearColliders(st)
    for (const b of built.solids) {
      const n = Math.max(1, Math.ceil(b.hu / 3))
      const hu = b.hu / n
      for (let k = 0; k < n; k++) {
        const u = b.u - b.hu + hu * (2 * k + 1)
        st.frames.at(u, b.v, tmp)
        const yaw = Math.PI - tmp.h
        st.colliders.push(
          addFixed(
            RAPIER.ColliderDesc.cuboid(b.hv, b.hy, hu + 0.02),
            { x: tmp.x - origin.x, y: st.y + b.y, z: tmp.z - origin.z },
            { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
          ),
        )
      }
    }
    for (const fn of listeners.place) fn(st)
  }

  function position(st) {
    for (const key of ['mesh', 'signs']) {
      const m = st[key]
      m.position.set(st.ax - origin.x, 0, st.az - origin.z)
      m.updateMatrix()
      m.updateMatrixWorld()
    }
  }

  onRebase((dx, dz) => {
    for (const st of pool) {
      if (!st.active) continue
      position(st)
      for (const c of st.colliders) {
        const t = c.translation()
        c.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz })
      }
    }
  })

  const listeners = { stop: [], place: [], arrive: [], depart: [] }

  // --- Stop detection ---
  let movedSince = false
  let stillFor = 0
  const result = { kind: '', distance: 0, offset: 0 }
  const state = { stopped: false, arrived: false, offset: 0 }

  let external = false // crew run: stop marks come from the server (crewPlace)
  let crewIndex = -1
  let spacingOverride = null // Phase 12: the scripted first run shortens its second leg
  function advance(fromS) {
    const old = pool[current]
    current = 1 - current
    state.stopped = false
    state.arrived = false
    place(pool[current], Math.max(fromS + 400, old.s0 + (spacingOverride ? spacingOverride(currentRoute().spacing) : currentRoute().spacing)))
  }

  place(pool[0], TRAIN.startS + STATION.first)
  // Build the rest of this route's station looks now, during loading (2-4 per route), so no departure builds one mid-run.
  for (const name of currentRoute().stations) straightStation(lookFor(name))

  // Render-space point and station heading at (u, v, y) of station st.
  function toRender(st, u, v, y, out) {
    st.frames.at(u, v, tmp)
    out.x = tmp.x - origin.x
    out.y = st.y + y
    out.z = tmp.z - origin.z
    out.yaw = Math.PI - tmp.h // the station frame's yaw: local +Z (u) -> forward, +X (v) -> left
    return out
  }
  const loc = { u: 0, v: 0 }
  // Render (x, z) -> station (u, v) of station st.
  function toLocal(st, x, z, out = loc) {
    return st.frames.local(x + origin.x, z + origin.z, out)
  }

  // Platform top under a render-space point, or -Infinity.
  function groundAt(x, z) {
    for (const st of pool) {
      if (!st.active) continue
      const dx = x + origin.x - st.ax
      const dz = z + origin.z - st.az
      if (dx * dx + dz * dz > 70 * 70) continue
      toLocal(st, x, z)
      if (loc.u > P.u0 - 0.9 && loc.u < P.u1 + 0.9 && loc.v > P.v0 && loc.v < P.v1) return st.y + P.top
    }
    return -Infinity
  }

  return {
    towerU,
    pool,
    toRender,
    toLocal,
    groundAt,
    get current() {
      return pool[current]
    },
    get stopped() {
      return state.stopped
    },
    setForceVisible(on) {
      forceVisible = on
    },
    get offset() {
      return state.offset
    },
    onStop: (fn) => listeners.stop.push(fn),
    onPlace: (fn) => listeners.place.push(fn),
    onArrive: (fn) => listeners.arrive.push(fn),
    onDepart: (fn) => listeners.depart.push(fn),
    // Cab centre arc length -> m to the stop mark (negative once past it), or null.
    distanceTo(cabS) {
      const st = pool[current]
      return st.active ? st.s0 - cabS : null
    },
    // Dev: the next station this far ahead of the cab (or with its stop mark at or after s).
    placeAhead(cabS, ahead = STATION.devAhead, keep = false) {
      state.stopped = state.arrived = false
      place(pool[current], cabS + ahead, keep)
    },
    // fn(spacing) -> spacing for the next leg, or null: the scripted first run (onboarding/).
    setBlocked(fn) {
      blocked = fn
    },
    setSpacing(fn) {
      spacingOverride = fn
    },
    // Crew run (Phase 13c): the server decides where each stop mark is. A new index = the next stop
    // (the one passed stays where it is); the same index at a new place = a rescue tow moved it.
    setExternal(on) {
      external = on
    },
    // A new run in the same room: its first stop is a new stop, not a moved one.
    crewReset() {
      crewIndex = -2
    },
    // force: a new stop is always built again (from the crew's seed), even where the boot-time station happens to stand.
    crewPlace(s0, index, force = false) {
      if (!force && pool[current].active && pool[current].s0 === s0) return
      const keep = index === crewIndex && pool[current].name !== undefined
      if (crewIndex !== -1 && index !== crewIndex) current = 1 - current
      crewIndex = index
      nameIndex = index
      state.stopped = state.arrived = false
      place(pool[current], s0, keep, true)
    },
    // A new run: the route's first station name comes next.
    startRun() {
      nameIndex = 0
    },
    setNight(t) {
      glow.value = 0.15 + t * 3.2
    },
    update(dt, trainS, speed) {
      // Only stations near the train are drawn (the passed one hides once it is far behind).
      for (const p of pool) {
        const vis = p.active && (Math.abs(trainS - p.s0) < STATION.drawRange || (forceVisible && p === pool[current]))
        if (vis !== p.visible) {
          p.visible = vis
          p.mesh.visible = p.signs.visible = vis
        }
      }
      const st = pool[current]
      const cabS = trainS - TRAIN.cab.z
      const off = cabS - st.s0
      state.offset = off
      if (Math.abs(speed) > 0.5) movedSince = true // a creep to the posts after a short stop counts as a new stop
      if (Math.abs(speed) < STATION.stopSpeed) stillFor += dt
      else stillFor = 0
      const still = stillFor > 0.5

      // Stopped at the platform: every coach step faces it.
      const atPlatform = still && Math.abs(off) <= STATION.boardWindow
      if (atPlatform !== state.stopped) {
        state.stopped = atPlatform
        if (atPlatform && !state.arrived) {
          state.arrived = true
          for (const fn of listeners.arrive) fn(st)
        }
      }
      // Pulling out after having stopped here.
      if (state.arrived && !atPlatform && Math.abs(speed) > 0.6 && off > -STATION.boardWindow) {
        state.arrived = false
        for (const fn of listeners.depart) fn(st)
      }
      // Well past: move on to the next one (in a crew run the server says where it is).
      if (off > 650 && !external) advance(cabS)

      if (!movedSince || !still) return
      movedSince = false
      result.offset = off
      if (Math.abs(off) <= STATION.window) {
        result.kind = 'smooth'
        result.distance = Math.abs(off)
      } else if (off > STATION.window && off < 500) {
        result.kind = 'overshoot'
        result.distance = off - STATION.window
      } else if (off < -STATION.window && off > -400) {
        result.kind = 'short'
        result.distance = -STATION.window - off
      } else return
      for (const fn of listeners.stop) fn(result)
    },
  }
}
