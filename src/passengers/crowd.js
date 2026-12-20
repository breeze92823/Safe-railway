import { BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, SphereGeometry, Vector2 } from 'three'
import { createFaceAtlas } from './faces.js'
import { SLOTS, TYPES } from './look.js'

// The whole crowd in five draw calls (plus three shadow casters) and two
// materials: one InstancedMesh per part shape, every passenger owning a fixed
// block of slots in each (look.js SLOTS). The heads use the second material,
// which paints each passenger's face from the shared face atlas (faces.js): a
// per-instance `faceCell` attribute picks the cell, the front of the sphere is
// projected onto it and the painting is laid over the skin colour. A slot a passenger does not use, or a detail part
// faded out by distance, gets a zero matrix (nothing is rasterised). Colours
// are set once when a passenger is dressed. Matrices are written straight into
// the instance buffers by the passengers' update.

const ZERO = new Float32Array(16)

export function createCrowd(scene, max) {
  // Shapes per quality: Low uses coarser spheres and cylinders (most of the crowd's triangles).
  const sets = {
    high: {
      box: new BoxGeometry(1, 1, 1),
      head: new SphereGeometry(0.5, 13, 9), // the face is painted, so the head needs few rings
      ball: new SphereGeometry(0.5, 8, 4),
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
  const faces = createFaceAtlas(max)
  const headMaterial = new MeshStandardMaterial({ roughness: 0.78, metalness: 0 })
  const faceUniforms = { faceMap: { value: faces.texture }, cellSize: { value: new Vector2(...faces.cellSize) } }
  headMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, faceUniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'attribute vec2 faceCell;\nuniform vec2 cellSize;\nvarying vec2 vFaceUv;\nvarying float vFront;\n#include <common>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceUv = faceCell + (position.xy * 0.9 + 0.5) * cellSize;\nvFront = normal.z;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'uniform sampler2D faceMap;\nvarying vec2 vFaceUv;\nvarying float vFront;\n#include <common>')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n{\n  vec4 face = texture2D(faceMap, vFaceUv);\n  float m = smoothstep(0.02, 0.3, vFront);\n  diffuseColor.rgb = diffuseColor.rgb * (1.0 - face.a * m) + face.rgb * m;\n}',
      )
  }
  const faceCell = new InstancedBufferAttribute(faces.cells, 2) // one head per passenger: instance i = cell i
  sets.high.head.setAttribute('faceCell', faceCell)
  sets.low.head.setAttribute('faceCell', faceCell)
  const meshes = {}
  for (const t of TYPES) {
    const m = new InstancedMesh(geos[t], t === 'head' ? headMaterial : material, max * SLOTS[t])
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
    faces,
    // Recolours one part (dev: marking outlaws).
    setColor(part, color) {
      meshes[part.type].setColorAt(part.slot, col.set(color))
      meshes[part.type].instanceColor.needsUpdate = true
    },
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
