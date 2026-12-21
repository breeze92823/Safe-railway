import * as THREE from 'three'
import { Group, Matrix4, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { buildDefaultCharacter, loadBaseCharacter } from '../avatar/character.js'
import { disposeAnimator, makeAnimator } from '../avatar/animator.js'
import { applyProportions, attachEquippedAccessories } from '../avatar/loader.js'
import { origin } from '../origin.js'
import { NET } from './crewNet.js'
import * as bloxity from '../bloxity.js'

// The other crew members (Phase 13c). At most two avatars are ever alive (a train has 3 seats), built
// once and reused, so nothing is allocated per frame. Each is drawn from the room's snapshot buffer,
// a little in the past (NET.delay, widened when the link wobbles), by interpolating between the two
// snapshots around that moment IN CAR SPACE: the avatar rides the swaying car like a passenger and a
// jittery train or network cannot make it slide on the floor. If the buffer runs dry it carries on
// along its last velocity for NET.extrapolate seconds, then stands still.

const TAU = Math.PI * 2
const POSE = () => ({ on: false, flags: 0, car: 0, x: 0, y: 0, z: 0, yaw: 0, speed: 0 })

// The same car and mode: a pose can be blended with this one.
const sameKind = (p, a) => p.on && p.car === a.car && ((p.flags ^ a.flags) & 16) === 0

function lerpAngle(a, b, t) {
  let d = (b - a) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return a + d * t
}

// One skinned mesh per material instead of one per body part: a remote avatar is then 1-2 draws (2-4
// with the shadow pass) instead of 6 (12). Only when every part is skinned to the same bones.
function mergeParts(root) {
  const groups = new Map()
  root.traverse((o) => {
    if (o.isSkinnedMesh && o.visible) {
      const list = groups.get(o.material.uuid)
      if (list) list.push(o)
      else groups.set(o.material.uuid, [o])
    }
  })
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const sk = list[0].skeleton
    if (!list.every((m) => m.skeleton.bones.length === sk.bones.length && m.skeleton.bones.every((b, i) => b === sk.bones[i]))) continue
    const geo = mergeGeometries(list.map((m) => m.geometry))
    if (!geo) continue
    const merged = new SkinnedMesh(geo, list[0].material)
    merged.bind(sk, list[0].bindMatrix)
    merged.castShadow = list[0].castShadow
    merged.frustumCulled = false
    merged.name = 'merged_parts'
    list[0].parent.add(merged)
    for (const m of list) {
      m.parent.remove(m)
      m.geometry.dispose()
    }
  }
}

export function createRemotes({ scene, train, net }) {
  const profileOf = (seat) => net.st.profiles[seat]
  const rosterOf = (seat) => net.st.roster[seat]
  const cars = train.cars
  const slots = [null, null, null]
  // What each seat is playing now (an emote id, '' = none) and the clips: kept here so an emote that arrives before the avatar is
  // built, or while its look reloads (a new animator), still shows.
  const emoteIds = ['', '', '']
  const emoteClips = [null, null, null]
  const v = new Vector3()
  const pa = POSE()
  const pb = POSE()
  const out = POSE()
  let tr = 0

  function make(seat) {
    const group = new Group()
    group.visible = false
    scene.add(group)
    const s = { seat, group, root: null, animator: null, look: '', gen: 0, shown: false, last: POSE(), lastT: -1, duck: 0, car: -1, key: -2, vx: 0, vy: 0, vz: 0, vyaw: 0 }
    setRoot(s, buildDefaultCharacter())
    loadLook(s) // the real rig, then the player's own look once the profile arrives
    return s
  }
  function setRoot(s, root) {
    if (s.root) s.group.remove(s.root)
    s.kit?.dispose()
    s.kit = null
    disposeAnimator(s.animator)
    s.root = root
    s.group.add(root)
    s.animator = makeAnimator(root)
    s.animator?.setEmote(emoteClips[s.seat])
    s.animator?.setWalk(s.walk ?? null)
  }
  async function loadLook(s) {
    const gen = ++s.gen
    const prof = profileOf(s.seat)
    let look = null
    try {
      look = prof?.avatar ? JSON.parse(prof.avatar) : null
    } catch {
      look = null
    }
    try {
      const g = await loadBaseCharacter()
      if (gen !== s.gen) return
      // Boxity's character kit dresses the rig from the outfit key (null when it is off: then the manual path below).
      const kit = look?.outfitKey ? await bloxity.dressRig(THREE, GLTFLoader, g, look.outfitKey) : null
      if (gen !== s.gen) {
        kit?.dispose()
        return
      }
      if (!kit) {
        await attachEquippedAccessories(g, look?.equipped ?? null, { skinTextureUrl: look?.skin ?? null })
        if (gen !== s.gen) return
        applyProportions(g, look?.proportions ?? null)
        mergeParts(g)
      }
      setRoot(s, g)
      s.kit = kit
      s.look = prof?.avatar ?? ''
      bloxity.getWalkClip(look?.equipped?.walkId).then((clip) => {
        if (gen !== s.gen) return
        s.walk = clip
        s.animator?.setWalk(clip)
      }) // their Boxity walk, if any
    } catch (err) {
      console.warn('[remotes] look failed', err)
    }
  }

  // The pose of `seat` at server time t, into `o`. False when that seat is not on the train.
  function sample(seat, t, o) {
    const n = net.count
    const ring = net.ring
    const R = ring.length
    let a = -1
    let b = -1
    for (let k = 0; k < n; k++) {
      const i = (net.head - k + R) % R
      if (ring[i].snap.t <= t) {
        a = i
        break
      }
      b = i
    }
    if (a < 0) a = b // older than everything we have: the oldest
    if (a < 0) return false
    const A = ring[a].snap.poses[seat]
    if (!A.on) return false
    if (b >= 0 && b !== a) {
      const B = ring[b].snap.poses[seat]
      const span = ring[b].snap.t - ring[a].snap.t
      if (sameKind(B, A) && span > 0) {
        const f = Math.min(1, Math.max(0, (t - ring[a].snap.t) / span))
        o.on = true
        o.flags = A.flags
        o.car = A.car
        o.x = A.x + (B.x - A.x) * f
        o.y = A.y + (B.y - A.y) * f
        o.z = A.z + (B.z - A.z) * f
        o.yaw = lerpAngle(A.yaw, B.yaw, f)
        o.speed = A.speed + (B.speed - A.speed) * f
        return true
      }
      // A different car or mode between the two: no blending across it.
      const pick = B.on && t - ring[a].snap.t > span * 0.5 ? B : A
      Object.assign(o, pick)
      return true
    }
    // Newer than the newest: carry on along the velocity of the last two snapshots, briefly.
    const prev = (a - 1 + R) % R
    const P = count1(prev, a) ? ring[prev].snap.poses[seat] : null
    Object.assign(o, A)
    const ahead = Math.min(NET.extrapolate, Math.max(0, t - ring[a].snap.t))
    if (P && sameKind(P, A) && ahead > 0) {
      const dt = ring[a].snap.t - ring[prev].snap.t
      if (dt > 0.02) {
        o.x += ((A.x - P.x) / dt) * ahead
        o.y = A.y
        o.z += ((A.z - P.z) / dt) * ahead
      }
    }
    return true
  }
  const count1 = (prev, a) => net.count > 1 && prev !== a && net.ring[prev].snap.t < net.ring[a].snap.t

  function update(dt) {
    if (!net.connected || !net.count) {
      for (const s of slots) if (s?.shown) hide(s)
      return
    }
    tr = net.smoothNow - net.st.delay
    for (let seat = 0; seat < 3; seat++) {
      const mine = seat === net.seat
      const rostered = rosterOf(seat)
      let s = slots[seat]
      if (mine || !rostered || !sample(seat, tr, out)) {
        if (s?.shown) hide(s)
        continue
      }
      if (!s) s = slots[seat] = make(seat)
      const prof = profileOf(seat)
      const key = prof?.avatar ?? ''
      if (s.look !== key && s.gen >= 0) {
        s.look = key
        loadLook(s)
      }
      place(s, dt)
    }
    if (probe.on) rec()
  }

  function place(s, dt) {
    const g = s.group
    // What is drawn chases the interpolated pose with a ~70 ms time constant, in the car's own frame (or
    // the world's when off the train): the last bit of network wobble (a late packet, a catch-up) is
    // absorbed instead of shown. A change of car or mode starts from the new place.
    const key = out.flags & 16 ? -1 : Math.min(out.car, cars.length - 1)
    const k = s.key !== key || !s.shown ? 1 : 1 - Math.exp(-dt * 14)
    s.key = key
    s.vx += (out.x - s.vx) * k
    s.vy += (out.y - s.vy) * k
    s.vz += (out.z - s.vz) * k
    s.vyaw = k === 1 ? out.yaw : lerpAngle(s.vyaw, out.yaw, k)
    let yaw
    if (key < 0) {
      g.position.set(s.vx - origin.x, s.vy, s.vz - origin.z)
      yaw = s.vyaw
      s.car = -1
    } else {
      const car = cars[key]
      v.set(s.vx, s.vy, s.vz).applyMatrix4(car.body.matrixWorld)
      g.position.copy(v)
      yaw = car.yaw + s.vyaw
      s.car = key
    }
    g.rotation.y = yaw
    // Crouching: a squat, not a new animation.
    const duck = out.flags & 1 ? 1 : 0
    s.duck += (duck - s.duck) * Math.min(1, dt * 10)
    g.scale.y = 1 - 0.28 * s.duck
    if (!s.shown) {
      s.shown = true
      g.visible = true
    }
    s.animator?.update(dt, { grounded: (out.flags & 12) !== 0, speed: out.speed, verticalVelocity: 0, turn: 0, act: (out.flags >> 5) & 7 })
  }
  function hide(s) {
    s.shown = false
    s.group.visible = false
  }

  // Lasso aim assist (Phase 13d): the best crew mate lying OFF the train in the aim cone within range, or null.
  const cand = { seat: -1, cos: 0, t: 0, x: 0, y: 0, z: 0, label: '' }
  function fallenCandidate(eye, fwd, range, bestCos) {
    let hit = null
    for (const s of slots) {
      if (!s?.shown || s.key !== -1) continue
      const dx = s.group.position.x - eye.x
      const dy = s.group.position.y + 0.9 - eye.y
      const dz = s.group.position.z - eye.z
      const dist = Math.hypot(dx, dy, dz)
      if (dist > range || dist < 1.5) continue
      const cos = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / dist
      if (cos > bestCos) {
        bestCos = cos
        hit = s
        cand.cos = cos
        cand.t = dist
        cand.x = s.group.position.x
        cand.y = s.group.position.y + 0.9
        cand.z = s.group.position.z
      }
    }
    if (!hit) return null
    cand.seat = hit.seat
    cand.label = rosterOf(hit.seat)?.name || 'Crew mate'
    return cand
  }
  // Dev: records one remote seat's car-space position every frame, to measure how smooth it is.
  const probe = { on: false, seat: 0, n: 0, buf: new Float32Array(3 * 4000), t: new Float32Array(4000) }
  const inv = new Matrix4()
  const rec = () => {
    const s = slots[probe.seat]
    if (!probe.on || !s?.shown || probe.n >= 4000) return
    // Car-space, so the train's own motion cancels: what is left is the avatar's walk on the floor.
    const car = cars[s.car >= 0 ? s.car : 0]
    v.copy(s.group.position).applyMatrix4(inv.copy(car.body.matrixWorld).invert())
    probe.buf[probe.n * 3] = v.x
    probe.buf[probe.n * 3 + 1] = v.y
    probe.buf[probe.n * 3 + 2] = v.z
    probe.t[probe.n++] = performance.now()
  }
  return {
    fallenCandidate,
    // A crew mate's Boxity emote (id '' = stop) and their group, for a chat bubble above the head.
    async playEmote(seat, id) {
      if (seat < 0 || seat > 2) return
      emoteIds[seat] = id
      const clip = id ? await bloxity.getEmoteClip(id) : null
      if (emoteIds[seat] !== id) return // a newer pick came in while the clip loaded
      emoteClips[seat] = clip
      slots[seat]?.animator?.setEmote(clip)
    },
    groupOf: (seat) => (slots[seat]?.shown ? slots[seat].group : null),
    probe,
    rec,
    update,
    // Where a seat is drawn now (render space) for sounds and markers, or null.
    positionOf(seat, outV) {
      const s = slots[seat]
      return s?.shown ? outV.copy(s.group.position) : null
    },
    get shown() {
      return slots.filter((s) => s?.shown).length
    },
    slots,
  }
}
