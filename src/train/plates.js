import { Mesh, MeshStandardMaterial } from 'three'
import { PLATES } from '../config.js'
import { Kit } from '../station/kit.js'

// Part D: the armoured plates on the coach sides (a train upgrade: shop item `plates`). One merged, vertex-coloured mesh per coach,
// a child of that coach's body (so it sways and sheds with it): 2 draw calls while owned, none otherwise. Built once, on first use.
// What they do is in combat/combat.js (GEAR.plates); this is only how they look.
export function createPlates(train) {
  let meshes = null
  function build() {
    const k = new Kit()
    const P = PLATES
    const len = (P.span * 2) / P.perRow
    for (const side of [-1, 1]) {
      for (const y of P.rows) {
        for (let i = 0; i < P.perRow; i++) {
          const z = -P.span + len * (i + 0.5)
          k.box(side * P.x, y, z, 0.03, P.height, len - 0.06, P.color)
          // Rivets at the corners (tiny boxes: cheap, and they catch the light).
          for (const dz of [-1, 1]) for (const dy of [-1, 1]) k.box(side * (P.x + 0.02), y + dy * (P.height / 2 - 0.05), z + dz * (len / 2 - 0.1), 0.015, 0.03, 0.03, P.rivet)
        }
      }
    }
    const geo = k.merge()
    const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.7 })
    meshes = P.coaches.map((ci) => {
      const m = new Mesh(geo, mat)
      m.castShadow = false
      m.receiveShadow = true
      train.cars[ci].body.add(m)
      return m
    })
  }
  return {
    set(on) {
      if (on && !meshes) build()
      if (meshes) for (const m of meshes) m.visible = on
    },
  }
}
