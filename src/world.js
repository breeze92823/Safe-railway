import { Group, IcosahedronGeometry, Mesh, MeshLambertMaterial } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { mulberry32 } from './textures.js'

// Sky dressing: a few flat-bottomed desert clouds on a ring that follows the
// camera (they read as far away, and a floating-origin shift never moves them).
// All puffs are merged into one mesh: one draw call.
const CLOUD_GLOW = 0.55

function makeClouds() {
  const rand = mulberry32(2024)
  const parts = []
  for (let i = 0; i < 12; i++) {
    const ang = rand() * Math.PI * 2
    const dist = 330 + rand() * 120
    const puffs = 4 + Math.floor(rand() * 4)
    const len = 26 + rand() * 30
    const cx = Math.cos(ang) * dist
    const cz = Math.sin(ang) * dist
    const cy = 90 + rand() * 60
    const c = Math.cos(-ang)
    const s = Math.sin(-ang)
    for (let p = 0; p <= puffs; p++) {
      const t = p / puffs - 0.5
      const r = p === puffs ? 0 : (1 - Math.abs(t) * 1.1) * (8 + rand() * 6)
      const g = new IcosahedronGeometry(1, 2)
      if (p === puffs) g.scale(len * 0.6, 3, 8) // flat underside
      else g.scale(r, r * 0.75, r)
      const lx = p === puffs ? 0 : t * len
      const ly = p === puffs ? 0 : r * 0.25 + rand() * 3
      const lz = p === puffs ? 0 : (rand() - 0.5) * 8
      // Tangent to the ring.
      g.translate(cx + -lz * c + lx * -s, cy + ly, cz + lz * s + lx * c)
      parts.push(g)
    }
  }
  return new Mesh(mergeGeometries(parts), new MeshLambertMaterial({ color: '#ffffff', emissive: '#f3e6dc', emissiveIntensity: CLOUD_GLOW, fog: false }))
}

export function createWorld(scene) {
  const clouds = makeClouds()
  clouds.frustumCulled = false
  const group = new Group()
  group.add(clouds)
  scene.add(group)
  return {
    update(dt, camera) {
      group.position.set(camera.position.x, 0, camera.position.z)
      clouds.rotation.y += dt * 0.002 // slow drift
    },
    // 0 = day, 1 = night: the clouds stop glowing.
    setNight(t) {
      clouds.material.emissiveIntensity = CLOUD_GLOW * (1 - t * 0.95)
    },
  }
}
