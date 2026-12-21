import { BufferGeometry, Mesh, MeshBasicMaterial, MeshDepthMaterial, RGBADepthPacking } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Shadow proxies: a model split into one mesh per material (a train car has 7-10) also costs one shadow draw per mesh, although the
// shadow pass only needs the shape. shadowProxy(group) merges the group's static shadow casters into one positions-only mesh on
// SHADOW_LAYER, which only the sun's shadow camera renders (lighting.js enables the layer on it; the view camera never does), and
// stops the material meshes casting. The shadow is the same, in one draw call instead of one per material.

export const SHADOW_LAYER = 7
const mats = new Map() // material side -> proxy material (the shadow pass picks the culled side from it, like the originals')

// group: its direct children are the casters (static relative to the group). Returns the proxy (or null if there was nothing to merge).
export function shadowProxy(group) {
  const bySide = new Map()
  for (const m of group.children) {
    if (!m.isMesh || m.isInstancedMesh || !m.castShadow) continue
    if (m.material.alphaTest > 0 || m.material.alphaMap || m.material.displacementMap) continue // shadow shape depends on the material: keep its own
    const g = new BufferGeometry()
    g.setAttribute('position', m.geometry.attributes.position.clone())
    if (m.geometry.index) g.setIndex(m.geometry.index.clone())
    m.updateMatrix()
    g.applyMatrix4(m.matrix)
    const side = m.material.side
    ;(bySide.get(side) ?? bySide.set(side, []).get(side)).push({ mesh: m, geo: g.index ? g.toNonIndexed() : g })
  }
  let proxy = null
  for (const [side, list] of bySide) {
    if (list.length < 2) {
      for (const it of list) it.geo.dispose() // a lone caster keeps casting itself
      continue
    }
    if (!mats.has(side)) mats.set(side, new MeshBasicMaterial({ side, colorWrite: false, depthWrite: false }))
    proxy = new Mesh(mergeGeometries(list.map((it) => it.geo)), mats.get(side))
    for (const it of list) {
      it.geo.dispose()
      it.mesh.castShadow = false
    }
    proxy.name = 'shadow'
    proxy.layers.set(SHADOW_LAYER)
    proxy.castShadow = true
    proxy.receiveShadow = false
    group.add(proxy)
  }
  return proxy
}

// Stable depth materials. three.js draws every shadow caster with ONE shared depth material, so a pass that mixes plain, instanced
// (with and without instance colours) and skinned casters switches that material's shader program several times a frame, and each
// switch rebuilds the program's parameter object and cache key: garbage every frame for the collector. Giving each kind of caster
// its own (identical) depth material keeps every program fixed. Plain meshes keep three's default. Same shadows, no churn.
const depthKinds = new Map()
function depthFor(kind) {
  let m = depthKinds.get(kind)
  if (!m) depthKinds.set(kind, (m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })))
  return m
}
function assignDepth(o) {
  if (!o.isMesh || !o.castShadow || o.customDepthMaterial || o.morphTargetInfluences) return
  if (o.isSkinnedMesh) o.customDepthMaterial = depthFor('skinned')
  else if (o.isInstancedMesh) o.customDepthMaterial = depthFor(o.instanceColor ? 'instancedColor' : 'instanced')
}
// Gives casters under root (that lack one) their kind's depth material; cheap enough to run now and then for new objects.
export function stableDepth(root) {
  root.traverse(assignDepth)
}
