import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3 } from 'three'
import { INSPECTION, STATION } from '../config.js'
import { Kit } from '../station/kit.js'
import { mulberry32 } from '../textures.js'

// The bag search, in the world: the passenger's suitcase lands on the inspection
// table and its lid swings open. Inside lie their things, some under others (a folded
// shirt over whatever they would rather you did not see). Aim at a thing to read what
// it is; Use it: clutter on top is lifted out onto the table, anything else is held
// up and turned over. Nothing is labelled a red flag: dynamite, a rope with a mask, a
// big sack of gold or the passenger's own Wanted poster speak for themselves; a
// pistol with a permit is a rancher's.
// Pooled: one case, 12 item meshes (geometry per kind built once, then swapped in).

const ITEM_SLOTS = 12
const BAG_SCALE = 1.35
const SERIF = '"Rockwell", "Georgia", "Times New Roman", serif'

// Item geometry, lying in the case: x across, y up, z deep (centred, m).
function build(kind, color) {
  const k = new Kit()
  const ball = (x, y, z, sx, sy, sz, c) => {
    const g = new SphereGeometry(0.5, 10, 7)
    g.scale(sx, sy, sz)
    k.add(g, c, x, y, z)
  }
  switch (kind) {
    case 'shirt':
      k.box(0, 0.015, 0, 0.2, 0.03, 0.15, color ?? '#b8322a')
      k.box(0, 0.032, -0.06, 0.08, 0.008, 0.03, '#efe6d2') // collar
      for (let i = 0; i < 3; i++) k.box(0, 0.032, -0.02 + i * 0.035, 0.008, 0.004, 0.008, '#efe6d2')
      for (const x of [-0.06, 0.06]) k.box(x, 0.031, 0, 0.012, 0.004, 0.14, '#3a2a22') // folds
      break
    case 'scarf':
      k.box(0, 0.012, 0, 0.22, 0.024, 0.08, '#9a2a22')
      for (let i = -2; i <= 2; i++) k.box(i * 0.04, 0.026, 0, 0.008, 0.004, 0.08, '#e8d8b8')
      break
    case 'socks':
      k.box(-0.025, 0.015, 0, 0.04, 0.03, 0.12, '#8a8478')
      k.box(0.025, 0.015, 0.01, 0.04, 0.03, 0.12, '#7a7468')
      break
    case 'novel':
      k.box(0, 0.012, 0, 0.09, 0.024, 0.13, '#c8a040')
      k.box(0, 0.025, -0.02, 0.06, 0.003, 0.02, '#3a2a14')
      break
    case 'bible':
      k.box(0, 0.015, 0, 0.09, 0.03, 0.12, '#1c1816')
      k.box(0, 0.031, 0, 0.012, 0.003, 0.06, '#c9a040')
      k.box(0, 0.031, -0.01, 0.04, 0.003, 0.012, '#c9a040')
      break
    case 'letters':
      for (let i = 0; i < 3; i++) k.box(i * 0.004, 0.004 + i * 0.006, i * 0.004, 0.12, 0.005, 0.08, '#f0e6cc')
      k.box(0, 0.02, 0, 0.012, 0.006, 0.085, '#8a2a1a')
      break
    case 'comb':
      k.box(-0.04, 0.008, 0, 0.07, 0.016, 0.035, '#d8c8a0')
      k.box(0.04, 0.01, 0, 0.06, 0.02, 0.04, '#e8e0c8') // soap
      break
    case 'bread':
      ball(0, 0.03, 0, 0.14, 0.07, 0.08, '#b0763a')
      k.box(0.09, 0.02, 0.02, 0.05, 0.04, 0.04, '#e8c860')
      break
    case 'cup':
      k.cyl(0, 0.035, 0, 0.035, 0.07, '#a8acb0', 12)
      break
    case 'tobacco':
      k.cyl(0, 0.015, 0, 0.04, 0.03, '#6a4a2a', 12)
      k.cyl(0, 0.031, 0, 0.041, 0.004, '#c9a040', 12)
      break
    case 'harmonica':
      k.box(0, 0.012, 0, 0.1, 0.024, 0.03, '#b8bcc0')
      for (let i = 0; i < 6; i++) k.box(-0.04 + i * 0.016, 0.012, -0.016, 0.008, 0.012, 0.004, '#2a2a2a')
      break
    case 'medicine':
      for (let i = 0; i < 3; i++) {
        k.cyl(-0.05 + i * 0.05, 0.04, 0, 0.018, 0.08, ['#3a5a2a', '#5a3a1a', '#2a3a5a'][i], 8)
        k.box(-0.05 + i * 0.05, 0.04, -0.018, 0.026, 0.03, 0.003, '#efe2c0')
      }
      break
    case 'purse':
      ball(0, 0.025, 0, 0.08, 0.05, 0.07, '#6a4428')
      k.box(0, 0.05, 0, 0.05, 0.008, 0.01, '#c9a040')
      break
    case 'pistol':
      k.cyl(-0.03, 0.02, 0, 0.012, 0.13, '#3a3c40', 8, 0, Math.PI / 2)
      k.cyl(0.04, 0.02, 0, 0.024, 0.04, '#4a4c50', 10, 0, Math.PI / 2)
      k.box(0.09, 0.015, 0.03, 0.035, 0.024, 0.06, '#6a4428', 0, 0.4)
      if (color === 'permit') {
        k.box(-0.02, 0.006, 0.07, 0.1, 0.003, 0.06, '#efe2c0')
        k.box(-0.02, 0.008, 0.07, 0.06, 0.002, 0.006, '#2a1c10')
      }
      break
    case 'rope': {
      for (let i = 0; i < 3; i++) {
        const g = new TorusGeometry(0.075 - i * 0.012, 0.012, 6, 18)
        g.rotateX(Math.PI / 2)
        k.add(g, '#b8945a', 0, 0.012 + i * 0.006, 0)
      }
      break
    }
    case 'mask':
      ball(0, 0.012, 0, 0.13, 0.03, 0.09, '#141212')
      ball(-0.03, 0.026, -0.01, 0.025, 0.006, 0.02, '#5a4a3a')
      ball(0.03, 0.026, -0.01, 0.025, 0.006, 0.02, '#5a4a3a')
      break
    case 'dynamite':
      for (let i = 0; i < 3; i++) k.cyl(0, 0.025, -0.04 + i * 0.04, 0.02, 0.17, '#b02a1e', 10, 0, Math.PI / 2)
      k.box(0.02, 0.026, 0, 0.03, 0.05, 0.13, '#f0e6d0')
      for (let i = 0; i < 3; i++) k.box(0.1, 0.03, -0.04 + i * 0.04, 0.04, 0.004, 0.004, '#2a2a2a')
      break
    case 'gold':
      ball(0, 0.06, 0, 0.16, 0.12, 0.14, '#8a6a3a')
      k.cyl(0, 0.125, 0, 0.02, 0.03, '#5a4020', 8)
      for (let i = 0; i < 5; i++) k.cyl(0.08 + i * 0.012, 0.006, 0.05 - i * 0.02, 0.016, 0.006, '#e8b830', 10)
      break
    default:
      k.box(0, 0.015, 0, 0.1, 0.03, 0.1, '#a08a6a')
  }
  return k.merge()
}

function posterTexture(name) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 320
  const g = c.getContext('2d')
  g.fillStyle = '#ecdcb2'
  g.fillRect(0, 0, 256, 320)
  g.strokeStyle = 'rgba(0,0,0,0.2)'
  g.lineWidth = 3
  g.beginPath()
  g.moveTo(128, 0)
  g.lineTo(128, 320)
  g.stroke()
  g.fillStyle = '#2a1c10'
  g.textAlign = 'center'
  g.font = `900 56px ${SERIF}`
  g.fillText('WANTED', 128, 70)
  g.fillStyle = 'rgba(52,38,26,0.55)'
  g.beginPath()
  g.ellipse(128, 160, 50, 60, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#2a1c10'
  g.font = `600 24px ${SERIF}`
  g.fillText(name.replace(/ ".*" /, ' '), 128, 270, 236)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

// Layout: up to 6 cells on the case floor; anything more lies on top of them
// (clutter first over the red flags).
const CELLS = [[-0.15, -0.065], [0, -0.065], [0.15, -0.065], [-0.15, 0.07], [0, 0.07], [0.15, 0.07]]

export function createBaggage({ scene, stations, sfx }) {
  const T = { x: 0, y: 0, z: 0, yaw: 0 }
  // --- The case ---
  const leather = new MeshStandardMaterial({ color: '#7a3a22', roughness: 0.7 })
  const lining = new MeshStandardMaterial({ color: '#3a4a6a', roughness: 1 })
  const metal = new MeshStandardMaterial({ color: '#b8b0a0', roughness: 0.35, metalness: 0.8 })
  const caseG = new Group()
  const W = 0.56
  const D = 0.36
  const Hc = 0.1
  const parts = [
    [new BoxGeometry(W, 0.02, D), leather, 0, 0.01, 0],
    [new BoxGeometry(W, Hc, 0.02), leather, 0, Hc / 2, -D / 2],
    [new BoxGeometry(W, Hc, 0.02), leather, 0, Hc / 2, D / 2],
    [new BoxGeometry(0.02, Hc, D), leather, -W / 2, Hc / 2, 0],
    [new BoxGeometry(0.02, Hc, D), leather, W / 2, Hc / 2, 0],
    [new BoxGeometry(W - 0.03, 0.004, D - 0.03), lining, 0, 0.022, 0],
  ]
  for (const [g, m, x, y, z] of parts) {
    const mesh = new Mesh(g, m)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    caseG.add(mesh)
  }
  for (const x of [-0.14, 0.14]) {
    const c = new Mesh(new BoxGeometry(0.04, 0.03, 0.012), metal)
    c.position.set(x, Hc - 0.01, -D / 2 - 0.01)
    caseG.add(c)
  }
  const handle = new Mesh(new BoxGeometry(0.14, 0.02, 0.03), leather)
  handle.position.set(0, Hc * 0.6, -D / 2 - 0.03)
  caseG.add(handle)
  // Lid on a hinge along the far edge (+z), opening up and back.
  const hinge = new Group()
  hinge.position.set(0, Hc, D / 2)
  const lidShell = new Mesh(new BoxGeometry(W, 0.06, D), leather)
  lidShell.position.set(0, 0.03, -D / 2)
  const lidLining = new Mesh(new BoxGeometry(W - 0.03, 0.004, D - 0.03), lining)
  lidLining.position.set(0, -0.001, -D / 2)
  hinge.add(lidShell, lidLining)
  caseG.add(hinge)
  caseG.visible = false
  caseG.scale.setScalar(BAG_SCALE) // cartoon-sized luggage: the things inside read from where you stand
  scene.add(caseG)

  // --- Items ---
  const itemMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 })
  const posterMat = new MeshStandardMaterial({ roughness: 0.9 })
  const posterGeo = new BoxGeometry(0.13, 0.004, 0.16)
  const geoCache = new Map()
  const slots = Array.from({ length: ITEM_SLOTS }, () => {
    const m = new Mesh(posterGeo, itemMat)
    m.castShadow = true
    m.visible = false
    caseG.add(m)
    return { mesh: m, item: null, home: new Vector3(), lift: 0, out: 0, outTo: new Vector3(), layer: 0, under: null, spin: 0, busy: -1 }
  })
  const geoFor = (kind, color) => {
    const key = `${kind}:${color ?? ''}`
    if (!geoCache.has(key)) geoCache.set(key, build(kind, color))
    return geoCache.get(key)
  }

  let open = false
  let lid = 0
  let lidWant = 0
  let st = null
  let outCount = 0
  const wp = new Vector3()

  function layout(p) {
    const rand = mulberry32(p.look.seed + 91)
    const list = p.dossier.bag ?? []
    const notable = list.filter((i) => !i.clutter)
    const clutter = list.filter((i) => i.clutter)
    const base = notable.slice()
    while (base.length < CELLS.length && clutter.length > notable.length) base.push(clutter.pop())
    const top = clutter // the rest lie on top, over the notable things first
    let s = 0
    const placed = []
    base.slice(0, CELLS.length).forEach((it, i) => {
      const slot = slots[s++]
      const [x, z] = CELLS[i]
      slot.home.set(x + (rand() - 0.5) * 0.02, 0.026, z + (rand() - 0.5) * 0.02)
      slot.layer = 0
      placed.push(slot)
      assign(slot, it, p)
    })
    top.forEach((it, i) => {
      if (s >= ITEM_SLOTS) return
      const slot = slots[s++]
      const under = placed[i % Math.max(1, placed.length)]
      slot.home.set(under.home.x + (rand() - 0.5) * 0.03, 0.06, under.home.z + (rand() - 0.5) * 0.03)
      slot.layer = 1
      slot.under = under
      assign(slot, it, p)
    })
    for (; s < ITEM_SLOTS; s++) {
      slots[s].item = null
      slots[s].mesh.visible = false
    }
  }
  function assign(slot, it, p) {
    slot.item = it
    slot.lift = 0
    slot.out = 0
    slot.busy = -1
    slot.spin = 0
    const m = slot.mesh
    if (it.kind === 'poster') {
      posterMat.map?.dispose()
      posterMat.map = posterTexture(it.name ?? '')
      posterMat.needsUpdate = true
      m.geometry = posterGeo
      m.material = posterMat
    } else {
      m.geometry = geoFor(it.kind, it.kind === 'shirt' ? p.look.shirt : it.kind === 'pistol' && it.caption.includes('permit') ? 'permit' : null)
      m.material = itemMat
    }
    m.position.copy(slot.home)
    m.rotation.set(0, (Math.random() - 0.5) * 0.5, 0)
    m.visible = true
  }

  function place() {
    if (!st) return
    const t = INSPECTION.table
    stations.toRender(st, t.u, t.v, STATION.platform.top + t.h, T)
    caseG.position.set(T.x, T.y, T.z)
    caseG.rotation.y = T.yaw + Math.PI / 2 // local +z toward the building: the lid opens away from the track side
  }

  return {
    get isOpen() {
      return open
    },
    // Put p's bag on the table, open.
    open(p) {
      st = p.st
      leather.color.set(p.look.bagColor ?? '#7a3a22')
      layout(p)
      open = true
      lid = 0
      lidWant = 1
      outCount = 0
      caseG.visible = true
      place()
      sfx.play('clasp', null)
      setTimeout(() => open && sfx.play('clasp', null, { rate: 1.1 }), 140)
    },
    close() {
      if (!open) return
      open = false
      lidWant = 0
      sfx.play('clasp', null)
    },
    hide() {
      open = false
      lidWant = 0
      caseG.visible = false
    },
    // Things that can be aimed at: { slot, x, y, z, r } in render space (pushes into out).
    targets(out) {
      if (!open || lid < 0.6) return out
      for (const s of slots) {
        if (!s.item || s.out > 0.5) continue
        s.mesh.getWorldPosition(wp)
        out.push({ kind: 'item', slot: s, x: wp.x, y: wp.y + 0.02, z: wp.z, r: (s.layer ? 0.085 : 0.075) * BAG_SCALE, label: s.item.caption, layer: s.layer })
      }
      return out
    },
    // Use a thing: clutter on top is lifted out onto the table; anything else is held up.
    use(slot) {
      if (slot.busy >= 0) return
      sfx.play('rummage', null)
      if (slot.layer === 1 && slot.out === 0) {
        slot.busy = 0
        slot.outTo.set(-0.42, Math.floor(outCount / 2) * 0.035, -0.1 + (outCount % 2) * 0.2) // on the table beside the case
        outCount++
        slot.mode = 'out'
      } else {
        slot.busy = 0
        slot.mode = 'lift'
      }
    },
    update(dt) {
      if (!caseG.visible) return
      place()
      lid += Math.sign(lidWant - lid) * dt * 3.2
      lid = Math.max(0, Math.min(1, lid))
      hinge.rotation.x = -lid * 1.95
      if (lidWant === 0 && lid <= 0) {
        caseG.visible = false
        return
      }
      for (const s of slots) {
        if (!s.item || s.busy < 0) continue
        s.busy += dt
        const m = s.mesh
        if (s.mode === 'out') {
          // Up, across and down onto the table beside the case.
          const k = Math.min(1, s.busy / 0.55)
          const e = k * k * (3 - 2 * k)
          m.position.lerpVectors(s.home, s.outTo, e)
          m.position.y += Math.sin(Math.PI * k) * 0.12
          m.rotation.z = Math.sin(Math.PI * k) * 0.4
          if (k >= 1) {
            s.out = 1
            s.busy = -1
          }
        } else {
          // Held up and turned over, then put back.
          const k = Math.min(1, s.busy / 1.4)
          const up = Math.sin(Math.PI * Math.min(1, k * 1.25)) * 0.16
          m.position.set(s.home.x, s.home.y + up, s.home.z)
          m.rotation.x = Math.sin(Math.PI * k) * 0.9
          m.rotation.z = k * Math.PI * 2 * (k < 1 ? 1 : 0)
          if (k >= 1) {
            m.rotation.set(0, m.rotation.y, 0)
            s.busy = -1
          }
        }
      }
    },
  }
}
