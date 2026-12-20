import { CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, SphereGeometry, SRGBColorSpace } from 'three'
import { INSPECTION } from '../config.js'
import { paintFace } from '../passengers/faces.js'

// The passenger on the inspection spot gets a sharp face: one extra head mesh with its
// own INSPECTION.hiFace px face texture (painted and uploaded once when they step up),
// drawn over their hidden instanced head (passengers.js hiHead). The crowd's 128 px
// atlas cell would be soft when the player zooms in on a phone.

export function createSharpFace({ scene, renderer }) {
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
  head.castShadow = true
  scene.add(head)
  let painted = null
  let who = null
  const skin = new Color()

  function prepare(p) {
    if (painted === p.look) return
    painted = p.look
    paintFace(g, 0, 0, S, p.look)
    tex.needsUpdate = true
    renderer.initTexture(tex) // upload now, not on a frame the player is aiming
  }

  return {
    prepare,
    // Give p the sharp face (null: nobody).
    set(p) {
      if (who === p) return
      if (who) who.hiHead = false
      who = p
      if (p) {
        prepare(p)
        p.hiHead = true
      }
    },
    get who() {
      return who
    },
    // After passengers.update: place the sharp head over the hidden instance.
    sync() {
      const on = !!who && who.alive && who.hiHead
      head.visible = on
      if (!on) return
      head.matrix.fromArray(who.headM)
      head.matrixWorld.copy(head.matrix)
      mat.color.copy(skin.set(who.look.skin))
    },
  }
}
