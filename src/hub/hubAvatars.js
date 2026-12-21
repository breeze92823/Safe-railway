import * as bloxity from '../bloxity.js'
import { CanvasTexture, Color, CapsuleGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SkinnedMesh, Sprite, SpriteMaterial, SRGBColorSpace, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { buildDefaultCharacter, loadBaseCharacter } from '../avatar/character.js'
import { disposeAnimator, makeAnimator } from '../avatar/animator.js'
import { applyProportions, attachEquippedAccessories } from '../avatar/loader.js'

// Everyone in the hub with their own Bloxity look (skin, cosmetics, proportions), the same look JSON the
// crew room relays. The nearest few get the full rig (merged to 1-2 draws each); the rest are cheap
// instanced capsules in their colour, so a crowded hub stays light on a phone. Name tags float above.

const TAU = Math.PI * 2
// Emote -> the animator's act code (animator.actOverlay): point, cheer (rope overhead), hello (arm out), stand-off (aim).
export const EMOTES = [
  { id: 0, act: 5, label: 'Point', icon: '👉' },
  { id: 1, act: 6, label: 'Yeehaw', icon: '🤠' },
  { id: 2, act: 2, label: 'Howdy', icon: '👋' },
  { id: 3, act: 4, label: 'Stand-off', icon: '🔫' },
]
const PALETTE = ['#c4452f', '#2f6fa8', '#3f8a3a', '#c98a2a', '#7a3a8a', '#2a8a8a', '#a83a5a', '#6a6a3a']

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
    list[0].parent.add(merged)
    for (const m of list) {
      m.parent.remove(m)
      m.geometry.dispose()
    }
  }
}

function nameSprite(text, color = '#f1e2b8') {
  const c = document.createElement('canvas')
  c.width = 320
  c.height = 64
  const x = c.getContext('2d')
  x.font = '600 34px Fredoka, Arial, sans-serif'
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  const w = Math.min(310, x.measureText(text).width + 30)
  x.fillStyle = 'rgba(30,18,10,0.72)'
  x.beginPath()
  x.roundRect(160 - w / 2, 8, w, 48, 24)
  x.fill()
  x.fillStyle = color
  x.fillText(text.length > 18 ? `${text.slice(0, 17)}…` : text, 160, 33)
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }))
  s.scale.set(2.4, 0.48, 1)
  s.renderOrder = 5
  return s
}

export function createHubAvatars({ scene, maxFull = 14 }) {
  let lastCount = -1
  const ents = new Map() // player idx (or -1 = me) -> entity
  const farMat = new MeshStandardMaterial({ roughness: 0.8 })
  const farMesh = new InstancedMesh(new CapsuleGeometry(0.34, 1.0, 3, 8), farMat, 40)
  farMesh.count = 0
  farMesh.frustumCulled = false
  farMesh.castShadow = false
  scene.add(farMesh)
  const m4 = new Matrix4()
  const q = new Quaternion()
  const sc = new Vector3(1, 1, 1)
  const pos = new Vector3()
  const col = new Color()
  const hash = (s) => [...String(s)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7)

  function make(key, name, isMe) {
    const group = new Group()
    group.visible = false
    scene.add(group)
    const tag = nameSprite(name, isMe ? '#9fe8a8' : '#f1e2b8')
    tag.position.y = 2.35
    group.add(tag)
    const e = { key, group, tag, name, root: null, animator: null, built: false, look: null, gen: 0, full: false, x: 0, z: 0, yaw: 0, speed: 0, emote: '', playing: '', emoteT: 0, color: PALETTE[hash(name) % PALETTE.length], isMe }
    return e
  }
  function setRoot(e, root) {
    if (e.root) e.group.remove(e.root)
    disposeAnimator(e.animator)
    e.root = root
    e.group.add(root)
    e.animator = makeAnimator(root)
  }
  async function buildLook(e, avatarJson) {
    const gen = ++e.gen
    let look = null
    try {
      look = avatarJson ? (typeof avatarJson === 'string' ? JSON.parse(avatarJson) : avatarJson) : null
    } catch {
      look = null
    }
    e.looks = avatarJson ? 1 : 0
    try {
      const g = await loadBaseCharacter()
      if (gen !== e.gen) return
      await attachEquippedAccessories(g, look?.equipped ?? null, { skinTextureUrl: look?.skin ?? null })
      if (gen !== e.gen) return
      applyProportions(g, look?.proportions ?? null)
      mergeParts(g)
      setRoot(e, g)
      e.built = true
    } catch (err) {
      console.warn('[hub] look failed', err)
    }
  }
  function ensure(key, name, avatar, isMe) {
    let e = ents.get(key)
    if (!e) {
      e = make(key, name, isMe)
      ents.set(key, e)
      setRoot(e, buildDefaultCharacter())
      e.avatarKey = null
    }
    if (e.name !== name) {
      e.group.remove(e.tag)
      e.tag.material.map.dispose()
      e.name = name
      e.tag = nameSprite(name, isMe ? '#9fe8a8' : '#f1e2b8')
      e.tag.position.y = 2.35
      e.group.add(e.tag)
      e.color = PALETTE[hash(name) % PALETTE.length]
    }
    return e
  }

  // players: Map idx -> {name, avatar, x, z, yaw, speed, flags, emote, emoteT}; me: {x,z,yaw,speed,emote,emoteT,name,avatar}
  // Reused every frame (no garbage on phones): the draw list, the frame stamp that marks who is still here, the animator input.
  const list = []
  const input = { grounded: true, speed: 0, verticalVelocity: 0, turn: 0, act: 0 }
  const UP = new Vector3(0, 1, 0)
  let stamp = 0
  let cx = 0
  let cz = 0
  const byDistance = (a, b) => (a.isMe ? -1 : b.isMe ? 1 : (a.x - cx) ** 2 + (a.z - cz) ** 2 - ((b.x - cx) ** 2 + (b.z - cz) ** 2))
  let sortT = 0

  // players: Map idx -> {name, avatar, tx, tz, tyaw, speed, emote, emoteT}; me: {x,z,yaw,speed,emote,emoteT,name,avatar}
  function update(dt, players, me, camPos) {
    stamp++
    list.length = 0
    const mine = ensure(-1, me.name || 'You', me.avatar, true)
    mine.x = me.x
    mine.z = me.z
    mine.yaw = me.yaw
    mine.speed = me.speed
    mine.emote = me.emote
    mine.wantAvatar = me.avatar
    mine.stamp = stamp
    list.push(mine)
    const k = 1 - Math.exp(-9 * dt)
    for (const p of players.values()) {
      if (!p.seen) continue
      const e = ensure(p.i, p.name || 'Player', p.avatar, false)
      e.stamp = stamp
      e.wantAvatar = p.avatar
      e.x += (p.tx - e.x) * k
      e.z += (p.tz - e.z) * k
      if (!e.placed) (e.x = p.tx), (e.z = p.tz), (e.yaw = p.tyaw), (e.placed = true)
      let d = p.tyaw - e.yaw
      d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI
      e.yaw += d * k
      e.speed = p.speed
      e.emote = p.emoteT > 0 ? p.emote : ''
      list.push(e)
    }
    for (const [key, e] of ents) {
      if (e.stamp !== stamp) {
        scene.remove(e.group)
        disposeAnimator(e.animator)
        e.tag.material.map.dispose()
        ents.delete(key)
      }
    }
    // The nearest `maxFull` (and always me) get the full rig; re-ranked 4 times a second.
    cx = camPos.x
    cz = camPos.z
    if ((sortT -= dt) <= 0 || list.length !== lastCount) {
      sortT = 0.25
      lastCount = list.length
      list.sort(byDistance)
      list.forEach((e, i) => (e.rank = i))
    }
    let far = 0
    for (const e of list) {
      const full = e.isMe || e.rank < maxFull
      if (full && !e.built && !e.building) {
        e.building = true
        buildLook(e, e.wantAvatar).finally(() => (e.building = false))
        e.builtFor = e.wantAvatar
      } else if (full && e.built && e.builtFor !== e.wantAvatar && !e.building) {
        e.building = true
        e.builtFor = e.wantAvatar
        buildLook(e, e.wantAvatar).finally(() => (e.building = false))
      }
      e.full = full
      e.group.visible = full
      if (full) {
        e.group.position.set(e.x, 0.0, e.z)
        e.group.rotation.y = e.yaw
        input.speed = e.speed
        input.act = 0
        if (e.playing !== e.emote) {
          e.playing = e.emote
          const id = e.emote
          bloxity.getEmoteClip(id).then((clip) => e.emote === id && e.animator?.setEmote(clip)) // Boxity's emote clip (null = stop)
          if (!id) e.animator?.setEmote(null)
        }
        e.animator?.update(dt, input)
        e.tag.visible = (e.x - cx) ** 2 + (e.z - cz) ** 2 < 1600
      } else if (far < 40) {
        pos.set(e.x, 0.85, e.z)
        q.setFromAxisAngle(UP, e.yaw)
        farMesh.setMatrixAt(far, m4.compose(pos, q, sc))
        farMesh.setColorAt(far, col.set(e.color))
        far++
      }
    }
    farMesh.count = far
    farMesh.instanceMatrix.needsUpdate = true
    if (farMesh.instanceColor) farMesh.instanceColor.needsUpdate = true
  }

  return { update, count: () => ents.size, rebuildMe: () => ents.get(-1) && ((ents.get(-1).builtFor = undefined), (ents.get(-1).built = false)) }
}
