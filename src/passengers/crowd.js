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
const CHECK = 9 // pattern checks per metre

export function createCrowd(scene, max) {
  // Shapes per quality: Low uses coarser spheres and cylinders (most of the crowd's triangles).
  const sets = {
    high: {
      box: new BoxGeometry(1, 1, 1),
      head: new SphereGeometry(0.5, 15, 10), // big round heads: the face is painted, a few more rings than before
      ball: new SphereGeometry(0.5, 7, 4), // up to 22 a passenger (eyes, lids, nose, mittens, toes): kept coarse
      cyl: new CylinderGeometry(0.42, 0.5, 1, 10),
      cone: new CylinderGeometry(0.24, 0.5, 1, 12, 1),
    },
    low: {
      head: new SphereGeometry(0.5, 11, 8),
      ball: new SphereGeometry(0.5, 5, 3),
      cyl: new CylinderGeometry(0.42, 0.5, 1, 7),
      cone: new CylinderGeometry(0.24, 0.5, 1, 8, 1),
    },
  }
  sets.low.box = sets.high.box
  const geos = sets.high
  let quality = 'high'
  const material = new MeshStandardMaterial({ roughness: 0.82, metalness: 0 })
  // Cloth patterns (plaid, gingham) drawn in the shader from a per-instance `pattern`:
  // stripes in metres of the part's own size, so a sleeve and a shirt front match.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'attribute float pattern;\nvarying float vPat;\nvarying vec2 vPc;\n#include <common>')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vPat = pattern;
vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
vec3 pp = position * sc;
vec3 an = abs(normal);
vPc = an.z > 0.5 ? pp.xy : (an.x > 0.5 ? pp.zy : pp.xz);`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'varying float vPat;\nvarying vec2 vPc;\n#include <common>')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (vPat > 0.5) {
  vec2 q = vPc * ${CHECK.toFixed(1)};
  float a = step(0.5, fract(q.x * 0.5));
  float b = step(0.5, fract(q.y * 0.5));
  if (vPat < 1.5) {
    // Plaid: dark bands crossing, thin pale threads.
    diffuseColor.rgb *= 1.0 - 0.34 * (a + b) * 0.5 - 0.12 * a * b;
    float l = max(step(0.9, fract(q.x * 1.5)), step(0.9, fract(q.y * 1.5)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.88, 0.8), 0.22 * l);
  } else {
    // Gingham: white squares, colour stripes, dark crossings.
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95), 0.6 * (1.0 - a) * (1.0 - b));
    diffuseColor.rgb *= 1.0 - 0.18 * a * b;
  }
}`,
      )
  }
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
  const patterns = {
    box: new InstancedBufferAttribute(new Float32Array(max * SLOTS.box), 1),
    ball: new InstancedBufferAttribute(new Float32Array(max * SLOTS.ball), 1),
  }
  sets.high.box.setAttribute('pattern', patterns.box)
  sets.high.ball.setAttribute('pattern', patterns.ball)
  sets.low.ball.setAttribute('pattern', patterns.ball)
  // The other shapes share the material: a zero pattern attribute each.
  for (const t of ['cyl', 'cone']) for (const q of ['high', 'low']) sets[q][t].setAttribute('pattern', new InstancedBufferAttribute(new Float32Array(max * SLOTS[t]), 1))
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
  // Instance slots are handed out one by one (lowest free first), not in fixed blocks per
  // passenger, so the draw count follows the parts really in use. A passenger with 38 of
  // 54 box slots costs 38, not 54 (the triangle counter and the vertex stage both saw the
  // zero-size leftovers). The head is the exception: one per passenger at the passenger's index (faceCell).
  const taken = Object.fromEntries(TYPES.map((t) => [t, new Uint8Array(max * SLOTS[t])]))
  const lowest = Object.fromEntries(TYPES.map((t) => [t, 0])) // slots below this are all taken
  let top = 0 // highest used index + 1 (instance count of heads)
  const col = new Color()
  // alloc/free change which slots are in use: the next upload sends every slot (zeroed ones included), not just the range in use.
  let fullDue = false
  function uploadAll() {
    fullDue = true
    for (const t of TYPES) {
      meshes[t].instanceMatrix.clearUpdateRanges()
      meshes[t].instanceMatrix.needsUpdate = true
    }
  }

  function takeSlot(t, i) {
    if (t === 'head') return i
    const a = taken[t]
    let k = lowest[t]
    while (a[k]) k++
    a[k] = 1
    lowest[t] = k + 1
    return k
  }
  function refreshCount() {
    top = 0
    for (let i = 0; i < max; i++) if (used[i]) top = i + 1
    for (const t of TYPES) {
      if (t === 'head') {
        meshes[t].count = top
        continue
      }
      const a = taken[t]
      let n = Math.min(a.length, lowest[t])
      for (let k = a.length - 1; k >= n; k--) {
        if (a[k]) {
          n = k + 1
          break
        }
      }
      meshes[t].count = n
    }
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
      arrays.head.set(ZERO, i * 16)
      for (const p of parts) {
        p.slot = takeSlot(p.type, i)
        arrays[p.type].set(ZERO, p.slot * 16)
        meshes[p.type].setColorAt(p.slot, col.set(p.color))
        if (patterns[p.type]) patterns[p.type].array[p.slot] = p.pat ?? 0
      }
      patterns.box.needsUpdate = true
      patterns.ball.needsUpdate = true
      for (const t of TYPES) meshes[t].instanceColor.needsUpdate = true
      uploadAll()
      refreshCount()
      return i
    },
    free(i, parts) {
      if (i < 0 || !used[i]) return
      for (const p of parts) {
        arrays[p.type].set(ZERO, p.slot * 16)
        if (p.type !== 'head') {
          taken[p.type][p.slot] = 0
          if (p.slot < lowest[p.type]) lowest[p.type] = p.slot
        }
      }
      used[i] = 0
      uploadAll()
      refreshCount()
    },
    hide(parts) {
      for (const p of parts) arrays[p.type].set(ZERO, p.slot * 16)
    },
    // Per-frame upload of the posed matrices: only the slots in use (mesh.count), not the whole pool. Slots past the count are never
    // drawn, and a slot is zeroed and fully re-uploaded (alloc/free leave no update range) before it comes back into use.
    touch() {
      if (fullDue) {
        uploadAll() // alloc/free since the last touch: send every slot once more
        fullDue = false
        return
      }
      for (const t of TYPES) {
        const m = meshes[t]
        if (!m.count) continue
        const a = m.instanceMatrix
        a.clearUpdateRanges()
        a.addUpdateRange(0, m.count * 16)
        a.needsUpdate = true
      }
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
