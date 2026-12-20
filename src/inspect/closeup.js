import { CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, SRGBColorSpace, Vector3 } from 'three'
import { INSPECTION, STATION } from '../config.js'
import { paintFace } from '../passengers/faces.js'
import { BONE } from '../passengers/look.js'

// The inspection close-up. The first-person camera eases into a framed shot of the
// passenger (face, hands, boots, the bag on the table, or a wide shot for an
// arrest) and back out. The framing distance comes from the shot's subject size and
// the screen's aspect, so a portrait phone sees the whole face across its width.
// The inspected passenger's head is drawn by one extra mesh with its own sharp face
// texture (INSPECTION.hiFace px, painted once when they step up), since the crowd's
// 128 px atlas cell would be soft this close; their instanced head is hidden
// meanwhile (passengers.js hiHead). A little free look by dragging.

const C = INSPECTION.camera
const WIDE = [1.9, 2.2] // m of the arrest shot: [height, width]
const WIDE_TURN = 2.3 // rad round from their front (the arrest shot)
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

export function createCloseup({ scene, camera, renderer, passengers, stations }) {
  // --- The sharp head ---
  const S = INSPECTION.hiFace
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const g = canvas.getContext('2d')
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.premultiplyAlpha = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.anisotropy = 4
  const mat = new MeshStandardMaterial({ roughness: 0.78, metalness: 0 })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.faceMap = { value: tex }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'varying vec2 vFaceUv;\nvarying float vFront;\n#include <common>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceUv = position.xy * 0.9 + 0.5;\nvFront = normal.z;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'uniform sampler2D faceMap;\nvarying vec2 vFaceUv;\nvarying float vFront;\n#include <common>')
      .replace('#include <color_fragment>', '#include <color_fragment>\n{\n  vec4 face = texture2D(faceMap, vFaceUv);\n  float m = smoothstep(0.02, 0.3, vFront);\n  diffuseColor.rgb = diffuseColor.rgb * (1.0 - face.a * m) + face.rgb * m;\n}')
  }
  const head = new Mesh(new SphereGeometry(0.5, 30, 20), mat)
  head.matrixAutoUpdate = false
  head.frustumCulled = false
  head.visible = false
  scene.add(head)
  let painted = null
  const skin = new Color()

  // Paint p's face into the sharp texture (once per passenger; call when they step up).
  function prepare(p) {
    if (painted === p.look) return
    painted = p.look
    paintFace(g, 0, 0, S, p.look)
    tex.needsUpdate = true
    renderer?.initTexture(tex) // upload now (the passenger just stepped up), not on the first close-up frame
  }

  // --- Camera ---
  const shot = { p: null, view: 'face', t: 0, want: 0, yaw: 0, pitch: 0, sheriff: null }
  const eye = new Vector3()
  const at = new Vector3()
  const fwd = new Vector3()
  const a = new Vector3()
  const b = new Vector3()
  const up = new Vector3(0, 1, 0)
  const m4 = new Matrix4()
  const q1 = new Quaternion()
  const q0 = new Quaternion()
  const p0 = new Vector3()
  const T = { x: 0, y: 0, z: 0, yaw: 0 }
  const la = { u: 0, v: 0 }
  const lb = { u: 0, v: 0 }
  const EDGE = STATION.platform.v0 + 0.3 // the camera stays on the platform side of this

  // Subject centre (at), facing (fwd: from the subject toward the camera) and size.
  function subject(view) {
    const p = shot.p
    const sc = p.look.scale
    if (view === 'bag') {
      const t = INSPECTION.table
      const st = p.st ?? stations.current
      stations.toRender(st, t.u, t.v, STATION.platform.top + t.h + 0.12, T)
      at.set(T.x, T.y, T.z)
      // Toward the track (-v) in render space.
      stations.toRender(st, t.u, t.v - 1, STATION.platform.top + t.h, T)
      fwd.set(T.x - at.x, 0, T.z - at.z).normalize()
      return C.frame.bag
    }
    // Body forward from the spine (stable while the head looks about).
    const sp = p.bones[BONE.spine].elements
    fwd.set(sp[8], 0, sp[10]).normalize()
    if (view === 'face') {
      passengers.bonePos(p, BONE.head, 0, 0.13, 0.02, at)
      return C.frame.face
    }
    if (view === 'hands') {
      passengers.bonePos(p, BONE.handL, 0, -0.07, 0, a)
      passengers.bonePos(p, BONE.handR, 0, -0.07, 0, b)
      at.addVectors(a, b).multiplyScalar(0.5)
      return C.frame.hands
    }
    if (view === 'boots') {
      passengers.bonePos(p, BONE.footL, 0, 0.05, 0.08, a)
      passengers.bonePos(p, BONE.footR, 0, 0.05, 0.08, b)
      at.addVectors(a, b).multiplyScalar(0.5)
      at.y += 0.12 * sc
      return C.frame.boots
    }
    // wide: the passenger and the sheriff, from the side.
    passengers.bonePos(p, BONE.spine, 0, 0.3, 0, at)
    if (shot.sheriff?.alive) {
      passengers.bonePos(shot.sheriff, BONE.spine, 0, 0.3, 0, a)
      at.add(a).multiplyScalar(0.5)
    }
    // From behind their shoulder: the cuffs close at their back.
    const c = Math.cos(WIDE_TURN)
    const s = Math.sin(WIDE_TURN)
    fwd.set(fwd.x * c - fwd.z * s, 0, fwd.z * c + fwd.x * s).normalize()
    return WIDE
  }

  function fovFor(aspect) {
    const base = C.fov
    if (aspect >= 1) return base
    // Portrait: keep at least the width a square screen would see.
    return Math.min(70, (2 * Math.atan(Math.tan((base * Math.PI) / 360) / aspect) * 180) / Math.PI)
  }

  let offset = false
  function clearOffset() {
    if (!offset) return
    offset = false
    camera.clearViewOffset()
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
  }

  // inset: { bottom, right } css px of screen the panel covers; the subject is framed
  // in the rest (a view offset shifts the projection centre there).
  function update(dt, inset) {
    const target = shot.want
    if (shot.t !== target) shot.t = target > shot.t ? Math.min(target, shot.t + dt / C.ease) : Math.max(target, shot.t - dt / C.ease)
    if (shot.t <= 0 || !shot.p?.alive) {
      if (shot.t <= 0) shot.p = null
      clearOffset()
      return
    }
    const k = smooth(shot.t)
    const W = window.innerWidth
    const H = window.innerHeight
    const P = (inset?.bottom ?? 0) * k
    const R = (inset?.right ?? 0) * k
    const Wv = W + R
    const Hv = H + P
    camera.aspect = Wv / Hv
    camera.setViewOffset(Wv, Hv, R, P, W, H)
    offset = true
    const [h, w] = subject(shot.view)
    let fov = fovFor((W - R) / (H - P))
    // Fit the subject in the visible part (H - P tall, W - R wide) of the virtual frame:
    // need = d x tan(fov / 2).
    const need = Math.max((h / 2) * (Hv / (H - P)), (w / 2) * (Hv / (W - R)))
    let d = need / Math.tan((fov * Math.PI) / 360)
    // Free look: orbit the subject a little.
    const yaw = shot.yaw
    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    const fx = fwd.x * cy - fwd.z * sy
    const fz = fwd.z * cy + fwd.x * sy
    const lift = (shot.view === 'wide' ? 0.35 : C.lift[shot.view] ?? 0) + shot.pitch
    eye.set(at.x + fx * d, at.y + lift * d, at.z + fz * d)
    // Never back into the train beside the platform: come closer and widen the view instead.
    const st = shot.p.st ?? stations.current
    stations.toLocal(st, at.x, at.z, la)
    stations.toLocal(st, eye.x, eye.z, lb)
    if (lb.v < EDGE && la.v > EDGE) {
      d *= (la.v - EDGE) / (la.v - lb.v)
      fov = Math.min(80, (2 * Math.atan(need / d) * 180) / Math.PI)
      eye.set(at.x + fx * d, at.y + lift * d, at.z + fz * d)
    }
    m4.lookAt(eye, at, up)
    q1.setFromRotationMatrix(m4)
    // Blend from where the first-person camera is.
    p0.copy(camera.position)
    q0.copy(camera.quaternion)
    camera.position.lerpVectors(p0, eye, k)
    camera.quaternion.slerpQuaternions(q0, q1, k)
    camera.fov = camera.fov + (fov - camera.fov) * k
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  // After passengers.update: place the sharp head over the hidden instance.
  function sync() {
    const p = shot.p
    const on = !!p && p.alive && p.hiHead && shot.t > 0
    head.visible = on
    if (!on) return
    head.matrix.fromArray(p.headM)
    head.matrixWorld.copy(head.matrix)
    mat.color.copy(skin.set(p.look.skin))
  }

  return {
    prepare,
    update,
    sync,
    // Start (or switch) a shot of passenger p.
    open(p, view = 'face') {
      if (shot.p && shot.p !== p) shot.p.hiHead = false
      shot.p = p
      shot.view = view
      shot.want = 1
      prepare(p)
      p.hiHead = true
    },
    view(v) {
      shot.view = v
      shot.yaw = 0
      shot.pitch = 0
    },
    get viewName() {
      return shot.view
    },
    setSheriff(s) {
      shot.sheriff = s
    },
    close() {
      shot.want = 0
      if (shot.p) shot.p.hiHead = false
    },
    // Drag look (radians), clamped.
    look(dyaw, dpitch) {
      shot.yaw = Math.max(-C.drag, Math.min(C.drag, shot.yaw + dyaw))
      shot.pitch = Math.max(-C.drag, Math.min(C.drag, shot.pitch + dpitch))
    },
    get active() {
      return shot.t > 0
    },
    get blend() {
      return shot.t
    },
  }
}
