import { BoxGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RIDE, TRAIN } from '../config.js'

// Coach end doors: one InstancedMesh for every door on the train (one draw
// call). A door swings open into its coach when the rider comes near it on the
// same car and swings shut behind them, with a creak as it opens and a latch
// as it closes. Doors never block: they are always open by the time the rider
// reaches them (RIDE.door.range at walking speed). Passengers hold them open the same way (hold()).

const W = 0.88 // door leaf width (opening 0.9)
const H = 1.88
const FLOOR = 1.41 // coach floor top

export function createDoors(train, scene, sfx) {
  const list = []
  train.cars.forEach((car, ci) => {
    for (const d of car.def.deck.doors) list.push({ ci, z: d.z, e: d.e, open: 0, target: 0, held: false })
  })

  const leaf = new BoxGeometry(W, H, 0.05)
  leaf.translate(W / 2, H / 2, 0)
  const panel = new BoxGeometry(W - 0.3, 0.5, 0.07)
  panel.translate(W / 2, H * 0.68, 0)
  const knob = new BoxGeometry(0.05, 0.05, 0.12)
  knob.translate(W - 0.1, 1.0, 0)
  const geo = mergeGeometries([leaf.toNonIndexed(), panel.toNonIndexed(), knob.toNonIndexed()])
  const mesh = new InstancedMesh(geo, new MeshStandardMaterial({ color: TRAIN.colors.wood, roughness: 0.7 }), Math.max(1, list.length))
  mesh.castShadow = true
  mesh.frustumCulled = false
  mesh.count = list.length
  scene.add(mesh)

  const local = new Matrix4()
  const rot = new Matrix4()
  const m = new Matrix4()
  const pos = new Vector3()
  const D = RIDE.door

  return {
    // Someone else (a passenger) at car ci, car-space z, wants a door near there open this frame.
    hold(ci, z) {
      for (let i = 0; i < list.length; i++) {
        const d = list[i]
        if (d.ci === ci && Math.abs(z - d.z) < D.range) d.held = true
      }
    },
    // ci: the car the rider stands on (-1 = not riding), (x, y, z) in its car space.
    update(dt, ci, x, y, z) {
      for (let i = 0; i < list.length; i++) {
        const d = list[i]
        const car = train.cars[d.ci]
        const near = d.held || (ci === d.ci && Math.abs(z - d.z) < D.range && Math.abs(x) < 1.3 && y < FLOOR + 1.2)
        d.held = false
        const target = near ? 1 : 0
        if (target !== d.target) {
          d.target = target
          pos.set(0, FLOOR + 1.1, d.z).applyMatrix4(car.body.matrixWorld)
          if (target && d.open < 0.2) sfx.play('creak', pos)
        }
        const before = d.open
        d.open += (d.target - d.open) * (1 - Math.exp(-D.ease * dt))
        if (!d.target && before > 0.04 && d.open <= 0.04) {
          d.open = 0
          pos.set(0, FLOOR + 1.1, d.z).applyMatrix4(car.body.matrixWorld)
          sfx.play('latch', pos)
        }
        // Hinged on the left edge of the opening (seen from outside), swinging inward (-e).
        const hingeX = -d.e * (W / 2)
        local.makeTranslation(hingeX, FLOOR, d.z - d.e * 0.01)
        rot.makeRotationY(d.e > 0 ? 0 : Math.PI)
        local.multiply(rot)
        rot.makeRotationY(d.open * D.swing)
        local.multiply(rot)
        m.multiplyMatrices(car.body.matrixWorld, local)
        mesh.setMatrixAt(i, m)
      }
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}
