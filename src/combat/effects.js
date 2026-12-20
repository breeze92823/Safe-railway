import { AdditiveBlending, CanvasTexture, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from 'three'
import { EFFECTS } from '../config.js'
import { onRebase } from '../origin.js'
import { mulAffine } from '../passengers/rig.js'

// Fight effects, all pooled in two instanced draw calls that share one painted atlas:
//   glow (additive): bandit muzzle flashes, tracer streaks (High only)
//   flat (alpha):    far riders as gallop-cycle impostors, dust clouds on the horizon,
//                    crack decals on the coach windows (stuck to the car, cleared at a stop)
// Atlas (1024 x 256, 128 px cells): row 0 = 6 gallop frames with a rider, the dust
// cloud, a crack; row 1 = the flash, the tracer, 6 gallop frames without a rider.
// Impact particles (splinters, glass bits, sparks, dust) go to the shared particle pool.
// No allocation per frame: matrices are written straight into the instance buffers.

const CELL = 1 / 8
const ROW = 1 / 2
export const CELLS = { gallop: 0, cloud: 6, crack: 7, flash: 8, tracer: 9, loose: 10 }

function paintAtlas() {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 256
  const g = c.getContext('2d')
  // Gallop silhouettes (side view, heading +x), with and without a rider.
  const frame = (cx, cy, k, rider) => {
    const ph = (k / 6) * Math.PI * 2
    g.save()
    g.translate(cx, cy)
    g.fillStyle = '#fff'
    g.strokeStyle = '#fff'
    g.lineCap = 'round'
    const bob = Math.sin(ph * 1) * 3
    const rock = Math.sin(ph + 1.2) * 0.1
    g.translate(0, -bob)
    g.rotate(-rock)
    // Legs: the gallop's footfalls (hind pair, then fore pair), upper + lower segments.
    const leg = (x, off, front) => {
      const p = ((k / 6 - off) % 1 + 1) % 1
      const a = p < 0.34 ? -0.7 + (1.4 * p) / 0.34 : 0.7 - 1.4 * ((p - 0.34) / 0.66)
      const fold = p >= 0.34 ? Math.sin(Math.PI * ((p - 0.34) / 0.66)) * (front ? 1.2 : -1) : 0
      g.lineWidth = 7
      const kx = x + Math.sin(a) * 16
      const ky = 10 + Math.cos(a) * 16
      g.beginPath()
      g.moveTo(x, 6)
      g.lineTo(kx, ky)
      const b = a - fold
      g.lineWidth = 5
      g.lineTo(kx + Math.sin(b) * 17, ky + Math.cos(b) * 17)
      g.stroke()
    }
    leg(20, 0.5, true)
    leg(16, 0.62, true)
    leg(-22, 0, false)
    leg(-26, 0.12, false)
    // Body, neck, head, tail.
    g.beginPath()
    g.ellipse(-2, 0, 30, 14, 0, 0, Math.PI * 2)
    g.fill()
    g.lineWidth = 14
    g.beginPath()
    g.moveTo(22, -2)
    g.lineTo(36, -20)
    g.stroke()
    g.beginPath()
    g.ellipse(42, -20, 12, 7, 0.5, 0, Math.PI * 2)
    g.fill()
    g.lineWidth = 5
    g.beginPath()
    g.moveTo(-30, -4)
    g.quadraticCurveTo(-44, -2 + Math.sin(ph) * 3, -48, 8)
    g.stroke()
    if (rider) {
      // Rider: legs astride, body, big hat, an arm out.
      g.lineWidth = 10
      g.beginPath()
      g.moveTo(-2, -12)
      g.lineTo(-4, -36)
      g.stroke()
      g.beginPath()
      g.arc(-3, -45, 9, 0, Math.PI * 2)
      g.fill()
      g.fillRect(-18, -53, 30, 4)
      g.fillRect(-9, -63, 13, 11)
      g.lineWidth = 4
      g.beginPath()
      g.moveTo(-3, -30)
      g.lineTo(14, -32 + Math.sin(ph) * 2)
      g.stroke()
    }
    g.restore()
  }
  for (let k = 0; k < 6; k++) {
    frame(k * 128 + 66, 82, k, true)
    frame((10 + k - 8) * 128 + 66, 128 + 82, k, false)
  }
  // Dust cloud: soft lumpy puffs.
  const cx0 = 6 * 128
  for (let i = 0; i < 14; i++) {
    const x = cx0 + 20 + Math.random() * 88
    const y = 50 + Math.random() * 50
    const r = 14 + Math.random() * 22
    const grd = g.createRadialGradient(x, y, 0, x, y, r)
    grd.addColorStop(0, 'rgba(255,255,255,0.55)')
    grd.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grd
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  // Crack: radial cracks and a ring round a hole.
  const cx = 7 * 128 + 64
  g.strokeStyle = 'rgba(255,255,255,0.95)'
  g.lineWidth = 1.6
  for (let i = 0; i < 11; i++) {
    let a = (i / 11) * Math.PI * 2 + Math.random() * 0.3
    let x = cx
    let y = 64
    g.beginPath()
    g.moveTo(x, y)
    const len = 30 + Math.random() * 30
    for (let s = 0; s < 5; s++) {
      a += (Math.random() - 0.5) * 0.5
      x += Math.cos(a) * (len / 5)
      y += Math.sin(a) * (len / 5)
      g.lineTo(x, y)
    }
    g.stroke()
  }
  for (const r of [9, 20]) {
    g.beginPath()
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const rr = r * (0.8 + Math.random() * 0.4)
      g.lineTo(cx + Math.cos(a) * rr, 64 + Math.sin(a) * rr)
    }
    g.stroke()
  }
  g.fillStyle = 'rgba(30,24,20,0.9)'
  g.beginPath()
  g.arc(cx, 64, 4, 0, Math.PI * 2)
  g.fill()
  // Muzzle flash: a star of tongues and a hot core.
  const fx = 0 * 128 + 64
  const fy = 128 + 64
  g.save()
  g.translate(fx, fy)
  for (let i = 0; i < 7; i++) {
    g.rotate((Math.PI * 2) / 7)
    const grd = g.createLinearGradient(0, 0, 58, 0)
    grd.addColorStop(0, 'rgba(255,240,200,1)')
    grd.addColorStop(1, 'rgba(255,120,20,0)')
    g.fillStyle = grd
    g.beginPath()
    g.moveTo(0, -6)
    g.lineTo(50 + (i % 2) * 10, 0)
    g.lineTo(0, 6)
    g.fill()
  }
  g.restore()
  const core = g.createRadialGradient(fx, fy, 0, fx, fy, 26)
  core.addColorStop(0, 'rgba(255,255,240,1)')
  core.addColorStop(1, 'rgba(255,180,60,0)')
  g.fillStyle = core
  g.fillRect(fx - 26, fy - 26, 52, 52)
  // Tracer: a thin hot streak.
  const tg = g.createLinearGradient(128, 0, 256, 0)
  tg.addColorStop(0, 'rgba(255,200,120,0)')
  tg.addColorStop(0.7, 'rgba(255,230,180,0.9)')
  tg.addColorStop(1, 'rgba(255,255,230,1)')
  g.fillStyle = tg
  g.fillRect(128, 128 + 60, 128, 8)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

function cellMaterial(map, opts) {
  const m = new MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, ...opts })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'attribute vec2 aCell;\nattribute float aAlpha;\nvarying float vAlpha;\n#include <common>')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vMapUv * vec2(${CELL}, ${ROW}) + aCell;\nvAlpha = aAlpha;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'varying float vAlpha;\n#include <common>')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vAlpha;')
  }
  return m
}

export function createEffects({ scene, camera, particles, train, quality, sfx }) {
  const map = paintAtlas()
  const geo = new PlaneGeometry(1, 1)
  const geoB = geo.clone()
  const nA = EFFECTS.flashes + EFFECTS.tracers
  const nImp = 12
  const nB = nImp + 6 + EFFECTS.cracks
  const glow = new InstancedMesh(geo, cellMaterial(map, { blending: AdditiveBlending }), nA)
  const flat = new InstancedMesh(geoB, cellMaterial(map, { alphaTest: 0.04, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), nB)
  const cellA = new InstancedBufferAttribute(new Float32Array(nA * 2), 2)
  const cellB = new InstancedBufferAttribute(new Float32Array(nB * 2), 2)
  geo.setAttribute('aCell', cellA)
  geoB.setAttribute('aCell', cellB)
  const alphaA = new InstancedBufferAttribute(new Float32Array(nA).fill(1), 1)
  const alphaB = new InstancedBufferAttribute(new Float32Array(nB).fill(1), 1)
  alphaA.setUsage(DynamicDrawUsage)
  alphaB.setUsage(DynamicDrawUsage)
  geo.setAttribute('aAlpha', alphaA)
  geoB.setAttribute('aAlpha', alphaB)
  for (const m of [glow, flat]) {
    m.instanceMatrix.setUsage(DynamicDrawUsage)
    m.instanceMatrix.array.fill(0)
    m.frustumCulled = false
    m.renderOrder = 5
    m.setColorAt(0, new Color(1, 1, 1))
    for (let i = 0; i < m.count; i++) m.setColorAt(i, new Color(1, 1, 1))
    scene.add(m)
  }
  const A = glow.instanceMatrix.array
  const Bm = flat.instanceMatrix.array
  const setCell = (attr, i, cell) => {
    attr.array[i * 2] = (cell % 8) * CELL
    attr.array[i * 2 + 1] = 1 - (Math.floor(cell / 8) + 1) * ROW
    attr.needsUpdate = true
  }
  const col = new Color()

  // Slots. glow: [0, flashes) flashes, then tracers. flat: [0, 12) impostors, 6 clouds, cracks.
  const flashes = Array.from({ length: EFFECTS.flashes }, () => ({ t: 0, x: 0, y: 0, z: 0, s: 1, r: 0 }))
  const tracers = Array.from({ length: EFFECTS.tracers }, () => ({ t: 0, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 }))
  const imps = Array.from({ length: nImp }, () => ({ on: false, x: 0, y: 0, z: 0, frame: 0, flip: 1, s: 1, loose: false }))
  const clouds = Array.from({ length: 6 }, () => ({ t: 0, life: 1, x: 0, y: 0, z: 0, s: 10, vx: 0, vz: 0 }))
  const cracks = Array.from({ length: EFFECTS.cracks }, () => ({ on: false, ci: 0, local: new Float32Array(16) }))
  let fi = 0
  let ti = 0
  let ci = 0
  let cli = 0
  for (let i = 0; i < EFFECTS.flashes; i++) setCell(cellA, i, CELLS.flash)
  for (let i = 0; i < EFFECTS.tracers; i++) setCell(cellA, EFFECTS.flashes + i, CELLS.tracer)
  for (let i = 0; i < 6; i++) {
    setCell(cellB, nImp + i, CELLS.cloud)
    flat.setColorAt(nImp + i, col.setRGB(0.86, 0.72, 0.55))
  }
  for (let i = 0; i < EFFECTS.cracks; i++) setCell(cellB, nImp + 6 + i, CELLS.crack)

  onRebase((dx, dz) => {
    for (const f of flashes) {
      f.x -= dx
      f.z -= dz
    }
    for (const t of tracers) {
      t.ax -= dx
      t.az -= dz
      t.bx -= dx
      t.bz -= dz
    }
    for (const c of clouds) {
      c.x -= dx
      c.z -= dz
    }
  })

  const camR = new Vector3()
  const camU = new Vector3()
  const camP = new Vector3()
  const v = new Vector3()
  const w = new Vector3()
  const M = new Matrix4()
  const M2 = new Matrix4()
  const zero = (arr, i) => arr.fill(0, i * 16, i * 16 + 16)
  // Billboard: axes (rx, ry, rz) * sx and (ux, uy, uz) * sy, normal = their cross.
  function quad(arr, i, x, y, z, rx, ry, rz, sx, ux, uy, uz, sy) {
    const o = i * 16
    arr[o] = rx * sx
    arr[o + 1] = ry * sx
    arr[o + 2] = rz * sx
    arr[o + 3] = 0
    arr[o + 4] = ux * sy
    arr[o + 5] = uy * sy
    arr[o + 6] = uz * sy
    arr[o + 7] = 0
    arr[o + 8] = ry * uz - rz * uy
    arr[o + 9] = rz * ux - rx * uz
    arr[o + 10] = rx * uy - ry * ux
    arr[o + 11] = 0
    arr[o + 12] = x
    arr[o + 13] = y
    arr[o + 14] = z
    arr[o + 15] = 1
  }

  const api = {
    // A bandit's muzzle flash (world point, size m) with sparks and a puff (fewer on Low).
    flash(x, y, z, size = 0.7) {
      const f = flashes[fi]
      fi = (fi + 1) % flashes.length
      f.t = EFFECTS.flashTime
      f.x = x
      f.y = y
      f.z = z
      f.s = size * (0.8 + Math.random() * 0.5)
      f.r = Math.random() * 6.28
      const q = quality()
      if (q > 0.3) for (let k = 0; k < 3; k++) particles.emit('spark', x, y, z, (Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3, 0.6)
      particles.emit('smoke', x, y, z, 0, 0.4, 0, q > 0.3 ? 0.16 : 0.1)
    },
    // A tracer streak from a to b (High only: skipped on Low and Medium).
    tracer(ax, ay, az, bx, by, bz) {
      if (quality() < 0.75) return
      const t = tracers[ti]
      ti = (ti + 1) % tracers.length
      t.t = EFFECTS.tracerTime
      t.ax = ax
      t.ay = ay
      t.az = az
      t.bx = bx
      t.by = by
      t.bz = bz
    },
    // A shot landing. kind: 'wood' | 'glass' | 'metal' | 'dust'. (nx, nz) the surface normal
    // (out of the car); car: train car index for glass (the crack sticks to it).
    impact(kind, x, y, z, nx, ny, nz, car = -1, local = null) {
      const q = quality()
      const n = q < 0.2 ? 2 : q < 0.7 ? 4 : 7
      const sv = train ? train.speed : 0
      void sv
      if (kind === 'wood') {
        for (let k = 0; k < n; k++) particles.emit('chip', x, y, z, nx * 2.5 + (Math.random() - 0.5) * 2.5, ny * 2 + Math.random() * 2.5, nz * 2.5 + (Math.random() - 0.5) * 2.5, 1)
        particles.emit('dust', x, y, z, nx * 0.6, 0.2, nz * 0.6, 0.3)
        sfx.play('wood', v.set(x, y, z))
      } else if (kind === 'glass') {
        for (let k = 0; k < n; k++) particles.emit('glint', x, y, z, nx * 1.5 + (Math.random() - 0.5) * 2, Math.random() * 1.5, nz * 1.5 + (Math.random() - 0.5) * 2, 1)
        sfx.play('glass', v.set(x, y, z))
        if (car >= 0 && local) api.crack(car, local)
      } else if (kind === 'metal') {
        for (let k = 0; k < n; k++) particles.emit('spark', x, y, z, nx * 3 + (Math.random() - 0.5) * 3, Math.random() * 3, nz * 3 + (Math.random() - 0.5) * 3, 0.7)
        sfx.play('ricochet', v.set(x, y, z), { gain: 0.6 })
      } else {
        for (let k = 0; k < Math.max(1, n >> 1); k++) particles.emit('dust', x, y + 0.1, z, (Math.random() - 0.5) * 1.2, 0.8 + Math.random(), (Math.random() - 0.5) * 1.2, 0.35)
      }
    },
    // A crack decal on car `car` at car-space (x, y, z) on a side window (x sign = the side).
    crack(car, p) {
      const c = cracks[ci]
      ci = (ci + 1) % cracks.length
      c.on = true
      c.ci = car
      const side = Math.sign(p.x) || 1
      const s = 0.45 + Math.random() * 0.25
      const a = Math.random() * 6.28
      // Plane faces out of the car (+-X), spun about its normal.
      M.makeRotationY(side * Math.PI / 2)
      M.multiply(M2.makeRotationZ(a))
      M.scale(v.set(s, s, s))
      M.elements[12] = p.x + side * 0.05
      M.elements[13] = p.y
      M.elements[14] = p.z
      c.local.set(M.elements)
    },
    clearCracks() {
      for (const c of cracks) c.on = false
    },
    // Dust rising on the horizon (the warning): a cloud of size s m drifting with (vx, vz).
    cloud(x, y, z, s, life, vx = 0, vz = 0) {
      const c = clouds[cli]
      cli = (cli + 1) % clouds.length
      c.t = 0
      c.life = life
      c.x = x
      c.y = y
      c.z = z
      c.s = s
      c.vx = vx
      c.vz = vz
    },
    // Far impostor slot i (0-11): a rider (or a riderless horse) at the gallop.
    impostor(i, on, x = 0, y = 0, z = 0, frame = 0, flip = 1, s = 1, loose = false, color = null) {
      const m = imps[i]
      m.on = on
      if (!on) return
      m.x = x
      m.y = y
      m.z = z
      m.frame = frame
      m.flip = flip
      m.s = s
      if (m.loose !== loose || m.cell !== frame) {
        m.loose = loose
        m.cell = frame
        setCell(cellB, i, (loose ? CELLS.loose : CELLS.gallop) + (frame % 6))
      }
      if (color) {
        flat.setColorAt(i, col.set(color))
        flat.instanceColor.needsUpdate = true
      }
    },
    update(dt) {
      camR.setFromMatrixColumn(camera.matrixWorld, 0)
      camU.setFromMatrixColumn(camera.matrixWorld, 1)
      camP.setFromMatrixPosition(camera.matrixWorld)
      // Flashes.
      for (let i = 0; i < flashes.length; i++) {
        const f = flashes[i]
        if (f.t <= 0) {
          zero(A, i)
          continue
        }
        f.t -= dt
        alphaA.array[i] = Math.max(0, f.t / EFFECTS.flashTime) * 0.6 + 0.4
        const c = Math.cos(f.r)
        const s = Math.sin(f.r)
        // Spun in the view plane.
        quad(A, i, f.x, f.y, f.z, camR.x * c + camU.x * s, camR.y * c + camU.y * s, camR.z * c + camU.z * s, f.s, camU.x * c - camR.x * s, camU.y * c - camR.y * s, camU.z * c - camR.z * s, f.s)
      }
      // Tracers: a long thin quad along the shot, turned to face the camera.
      for (let i = 0; i < tracers.length; i++) {
        const t = tracers[i]
        const o = flashes.length + i
        if (t.t <= 0) {
          zero(A, o)
          continue
        }
        t.t -= dt
        alphaA.array[o] = Math.max(0, t.t / EFFECTS.tracerTime)
        v.set(t.bx - t.ax, t.by - t.ay, t.bz - t.az)
        const len = v.length()
        v.multiplyScalar(1 / Math.max(len, 1e-3))
        w.set((t.ax + t.bx) / 2 - camP.x, (t.ay + t.by) / 2 - camP.y, (t.az + t.bz) / 2 - camP.z).cross(v).normalize()
        quad(A, o, (t.ax + t.bx) / 2, (t.ay + t.by) / 2, (t.az + t.bz) / 2, v.x, v.y, v.z, Math.min(len, 6), w.x, w.y, w.z, 0.06)
      }
      glow.instanceMatrix.needsUpdate = true
      alphaA.needsUpdate = true
      // Impostors: upright, turned to the camera, flipped by direction of travel.
      for (let i = 0; i < imps.length; i++) {
        const m = imps[i]
        if (!m.on) {
          zero(Bm, i)
          continue
        }
        v.set(camP.x - m.x, 0, camP.z - m.z).normalize()
        // Right = up x toward-camera.
        const rx = v.z
        const rz = -v.x
        quad(Bm, i, m.x, m.y + m.s * 0.95, m.z, rx * m.flip, 0, rz * m.flip, m.s * 2.4, 0, 1, 0, m.s * 2.4)
      }
      // Clouds: soft billboards that swell and fade.
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i]
        const o = nImp + i
        if (c.t >= c.life) {
          zero(Bm, o)
          continue
        }
        c.t += dt
        c.x += c.vx * dt
        c.z += c.vz * dt
        const k = c.t / c.life
        const s = c.s * (0.6 + k * 0.8)
        quad(Bm, o, c.x, c.y + s * 0.3, c.z, camR.x, 0, camR.z, s, 0, 1, 0, s * 0.6)
        alphaB.array[o] = Math.min(1, k * 4) * (1 - k) * 0.85
      }
      // Cracks: stuck to their car.
      for (let i = 0; i < cracks.length; i++) {
        const c = cracks[i]
        const o = nImp + 6 + i
        if (!c.on || !train.cars[c.ci]) {
          zero(Bm, o)
          continue
        }
        mulAffine(train.cars[c.ci].body.matrixWorld, c.local, 0, Bm, o * 16)
      }
      flat.instanceMatrix.needsUpdate = true
      alphaB.needsUpdate = true
    },
  }
  return api
}
