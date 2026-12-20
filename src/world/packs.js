import { Color, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three'
import { TERRAIN } from '../config.js'
import { origin } from '../origin.js'
import { mulberry32 } from '../textures.js'

// Route packs (Phase 11). A pack is everything a route adds to the world beyond the shared
// terrain: its scenery kinds (one InstancedMesh each, for every chunk), the ring of far
// silhouettes, and for the canyon the river and the bridge. Only the current route's pack is in
// memory (plus the next one while it loads in the background); `dispose()` frees its geometry,
// materials and textures. The interface terrain.js and main.js use:
//
//   theme, kinds[], count(kind), nearFraction, ring (Mesh | null), root (Group)
//   allow(kind, d, s, lat) -> may `kind` stand d m from the track at arc length s, lat m beside it
//   addColliders(chunk, bx, bz, density)   push Rapier colliders for the chunk's items
//   rebuild(chunks, density)               rewrite every instance from the loaded chunks
//   setNight(t), update(camera, train, dt) -> the ring follows the camera, the river flows
//   dispose()

export const ITEM = 6 // floats per scattered item: lx, y, lz, yaw, scale, rank

const SIZE = TERRAIN.chunkSize
const m = new Matrix4()
const q = new Quaternion()
const p = new Vector3()
const sc = new Vector3()
const up = new Vector3(0, 1, 0)

// One InstancedMesh per kind, shared by every chunk of this pack's theme.
export function createInstanceSet({ root, kinds, small, defs, maxChunks }) {
  const meshes = {}
  for (const kind of kinds) {
    const d = defs[kind]
    const mesh = new InstancedMesh(d.geo, d.mat, d.count * maxChunks)
    mesh.count = 0
    mesh.castShadow = d.shadow
    mesh.receiveShadow = true
    mesh.frustumCulled = false // instances span the whole view; one bounding sphere would be wrong
    const palette = d.colors.map((c) => new Color(c))
    // Pre-fill colours once; instance i keeps its colour by slot.
    const rand = mulberry32(kind.length * 101 + 7)
    const c = new Color()
    for (let i = 0; i < mesh.instanceMatrix.count; i++) {
      c.copy(palette[Math.floor(rand() * palette.length)]).multiplyScalar(0.85 + rand() * 0.3)
      mesh.setColorAt(i, c)
    }
    meshes[kind] = mesh
    root.add(mesh)
  }
  return {
    meshes,
    // Rewrites every instance from the loaded chunks of `theme` (on load/unload/rebase only).
    rebuild(chunks, density, theme) {
      for (const kind of kinds) {
        const mesh = meshes[kind]
        const d = defs[kind]
        const sy = d.stretch ?? [0.8, 0.5]
        let n = 0
        const max = mesh.instanceMatrix.count
        const isSmall = small.has(kind)
        for (const chunk of chunks.values()) {
          if (chunk.theme !== theme) continue
          if (isSmall && !chunk.near) continue // small things only close by
          const list = chunk.items[kind]
          if (!list) continue
          const bx = chunk.cx * SIZE - origin.x
          const bz = chunk.cz * SIZE - origin.z
          for (let i = 0; i < list.length && n < max; i += ITEM) {
            if (list[i + 5] >= density) continue
            const k = list[i + 4]
            p.set(bx + list[i], list[i + 1] - (d.sink ?? 0.1), bz + list[i + 2])
            q.setFromAxisAngle(up, list[i + 3])
            sc.set(k, k * (sy[0] + list[i + 5] * sy[1]), k)
            mesh.setMatrixAt(n++, m.compose(p, q, sc))
          }
        }
        mesh.count = n
        mesh.instanceMatrix.needsUpdate = true
      }
    },
    dispose() {
      for (const kind of kinds) {
        meshes[kind].dispose()
        root.remove(meshes[kind])
      }
    },
  }
}

// Free the GPU memory of everything under `obj` (geometries, materials and their textures).
const MAPS = ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'alphaMap', 'aoMap']
export function disposeTree(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose()
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []
    for (const mat of mats) {
      for (const k of MAPS) mat[k]?.dispose()
      mat.dispose()
    }
  })
}
