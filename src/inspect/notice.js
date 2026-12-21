import { CanvasTexture, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import { INSPECTION, STATION } from '../config.js'
import { onRebase } from '../origin.js'
import { fontReady } from '../propkit.js'
import { lineStops } from './dossier.js'
import { paintNotice } from './papers.js'

// The railway notice on each platform: the next stops from here (honest passengers
// name one of them when asked where they are headed) and the two rules of the check. One textured
// plane per pooled station, painted once when the station is placed; its frame is
// part of the station kit (station/model.js).

export function createNotice({ scene, stations }) {
  const N = INSPECTION.notice
  const geometry = new PlaneGeometry(N.width, N.height)
  const boards = stations.pool.map(() => {
    const canvas = document.createElement('canvas')
    canvas.width = N.texture.w
    canvas.height = N.texture.h
    const tex = new CanvasTexture(canvas)
    tex.colorSpace = SRGBColorSpace
    tex.anisotropy = 4
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ map: tex, roughness: 0.9 }))
    mesh.matrixAutoUpdate = false
    mesh.receiveShadow = true
    mesh.visible = false
    scene.add(mesh)
    return { canvas, tex, mesh, st: null, serial: -1 }
  })
  const at = { x: 0, y: 0, z: 0, yaw: 0 }
  function position(b) {
    if (!b.st) return
    stations.toRender(b.st, N.u, N.v - 0.05, STATION.platform.top + N.y + N.height / 2, at)
    b.mesh.position.set(at.x, at.y, at.z)
    b.mesh.rotation.set(0, at.yaw - Math.PI / 2, 0)
    b.mesh.updateMatrix()
    b.mesh.updateMatrixWorld()
  }
  function paint(b) {
    b.due = 0
    paintNotice(b.canvas, b.st.name, lineStops(b.st))
    b.tex.needsUpdate = true
  }
  function place(st) {
    const b = boards[st.id]
    b.st = st
    b.serial = st.serial
    position(b)
    b.due = 2 // painted next frame (update), not in the frame the station is placed far ahead
    fontReady.then(() => b.serial === st.serial && paint(b))
  }
  stations.onPlace(place)
  for (const st of stations.pool) if (st.active) place(st)
  onRebase(() => boards.forEach(position))
  return {
    update() {
      for (const b of boards) {
        const vis = !!b.st && !!b.st.mesh?.visible && b.serial === b.st.serial
        if (b.due && (vis || --b.due === 0)) paint(b) // never shown unpainted
        if (b.mesh.visible !== vis) b.mesh.visible = vis
      }
    },
  }
}
