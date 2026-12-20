import { BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, InstancedMesh, MeshStandardMaterial, SphereGeometry } from 'three'
import { SLOTS, TYPES } from './look.js'

// The whole crowd in five draw calls (plus three shadow casters): one
// InstancedMesh per part shape, every passenger owning a fixed block of slots
// in each (look.js SLOTS). A slot a passenger does not use, or a detail part
// faded out by distance, gets a zero matrix (nothing is rasterised). Colours
// are set once when a passenger is dressed. Matrices are written straight into
// the instance buffers by the passengers' update.

const ZERO = new Float32Array(16)

export function createCrowd(scene, max) {
  // Shapes per quality: Low uses coarser spheres and cylinders (most of the crowd's triangles).
  const sets = {
    high: {
      box: new BoxGeometry(1, 1, 1),
      head: new SphereGeometry(0.5, 14, 10),
      ball: new SphereGeometry(0.5, 8, 5),
      cyl: new CylinderGeometry(0.42, 0.5, 1, 10),
      cone: new CylinderGeometry(0.24, 0.5, 1, 12, 1),
    },
    low: {
      head: new SphereGeometry(0.5, 10, 7),
      ball: new SphereGeometry(0.5, 5, 3),
      cyl: new CylinderGeometry(0.42, 0.5, 1, 7),
      cone: new CylinderGeometry(0.24, 0.5, 1, 8, 1),
    },
  }
  sets.low.box = sets.high.box
  const geos = sets.high
  let quality = 'high'
  const material = new MeshStandardMaterial({ roughness: 0.82, metalness: 0 })
  const meshes = {}
  for (const t of TYPES) {
    const m = new InstancedMesh(geos[t], material, max * SLOTS[t])
    m.instanceMatrix.setUsage(DynamicDrawUsage)
    m.instanceMatrix.array.fill(0)
    m.setColorAt(0, new Color(1, 1, 1))
    m.frustumCulled = false
    m.castShadow = t === 'box' || t === 'head'
    m.receiveShadow = t !== 'ball'
    m.count = 0
    scene.add(m)
    meshes[t] = m
  }
  const arrays = Object.fromEntries(TYPES.map((t) => [t, meshes[t].instanceMatrix.array]))
  const used = new Uint8Array(max)
  let top = 0 // highest used index + 1 (instance count)
  const col = new Color()

  function refreshCount() {
    top = 0
    for (let i = 0; i < max; i++) if (used[i]) top = i + 1
    for (const t of TYPES) meshes[t].count = top * SLOTS[t]
  }

  return {
    meshes,
    arrays,
    // Takes a free block for a passenger with these parts; returns its index or -1.
    alloc(parts) {
      let i = 0
      while (i < max && used[i]) i++
      if (i >= max) return -1
      used[i] = 1
      const next = { box: 0, head: 0, ball: 0, cyl: 0, cone: 0 }
      for (const t of TYPES) {
        const a = arrays[t]
        for (let k = 0; k < SLOTS[t]; k++) a.set(ZERO, (i * SLOTS[t] + k) * 16)
      }
      for (const p of parts) {
        p.slot = i * SLOTS[p.type] + next[p.type]++
        meshes[p.type].setColorAt(p.slot, col.set(p.color))
      }
      for (const t of TYPES) {
        meshes[t].instanceColor.needsUpdate = true
        meshes[t].instanceMatrix.needsUpdate = true
      }
      refreshCount()
      return i
    },
    free(i, parts) {
      if (i < 0 || !used[i]) return
      for (const p of parts) arrays[p.type].set(ZERO, p.slot * 16)
      used[i] = 0
      for (const t of TYPES) meshes[t].instanceMatrix.needsUpdate = true
      refreshCount()
    },
    hide(parts) {
      for (const p of parts) arrays[p.type].set(ZERO, p.slot * 16)
    },
    touch() {
      for (const t of TYPES) meshes[t].instanceMatrix.needsUpdate = true
    },
    get count() {
      return top
    },
    // 'high' or 'low' (Low preset): swaps the shapes, nothing else changes.
    setQuality(q) {
      if (q === quality) return
      quality = q
      for (const t of TYPES) meshes[t].geometry = sets[q][t]
    },
  }
}
