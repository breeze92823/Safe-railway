import { BufferAttribute, BufferGeometry, Color, NormalBlending, Points, ShaderMaterial } from 'three'
import { PARTICLES } from './config.js'
import { onRebase } from './origin.js'
import { paintSoftDot, toTexture } from './textures.js'

// One pooled point-sprite system for all puffs (stack smoke, cylinder steam,
// wheel dust): a fixed-size ring of particles in flat typed arrays, one draw
// call, no allocation after boot. Each kind (PARTICLES.smoke/steam/dust) sets
// life, start/end size, start/end colour and opacity. The preset's `particles`
// factor shrinks the ring (Low keeps a cheap version of every effect).

const vertex = /* glsl */ `
  attribute float aSize;
  attribute vec4 aColor;
  uniform float uScale;
  uniform float uMaxSize;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec4 vColor;
  varying float vFog;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = max(-mv.z, 0.1);
    gl_PointSize = min(aSize * uScale / dist, uMaxSize);
    vColor = aColor;
    vFog = smoothstep(uFogNear, uFogFar, dist);
  }`
const fragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uFogColor;
  uniform float uLight;
  varying vec4 vColor;
  varying float vFog;
  void main() {
    float a = texture2D(uMap, gl_PointCoord).a * vColor.a * (1.0 - vFog);
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(vColor.rgb * uLight, uFogColor, vFog), a);
    #include <colorspace_fragment>
  }`

const KINDS = ['smoke', 'steam', 'dust', 'spark', 'water', 'chip', 'glint']

export function createParticles(scene, renderer) {
  const cap = PARTICLES.capacity
  const pos = new Float32Array(cap * 3)
  const size = new Float32Array(cap)
  const color = new Float32Array(cap * 4)
  const vel = new Float32Array(cap * 3)
  const age = new Float32Array(cap)
  const life = new Float32Array(cap)
  const kindOf = new Uint8Array(cap)
  const grow = new Float32Array(cap) // per-particle size multiplier
  // Per-particle tint (mixed into the kind's colours) and opacity multiplier:
  // stack smoke shows boiler pressure through these. Set by tint() before emit().
  const tintRGB = new Float32Array(cap * 3)
  const tintMix = new Float32Array(cap)
  const alphaMul = new Float32Array(cap).fill(1)
  const next = { r: 1, g: 1, b: 1, mix: 0, alpha: 1 }

  const kinds = KINDS.map((k) => {
    const d = PARTICLES[k]
    return { ...d, a: new Color(d.colorA), b: new Color(d.colorB) }
  })

  const geo = new BufferGeometry()
  const posAttr = new BufferAttribute(pos, 3)
  const sizeAttr = new BufferAttribute(size, 1)
  const colorAttr = new BufferAttribute(color, 4)
  posAttr.setUsage(35048) // DynamicDrawUsage
  sizeAttr.setUsage(35048)
  colorAttr.setUsage(35048)
  geo.setAttribute('position', posAttr)
  geo.setAttribute('aSize', sizeAttr)
  geo.setAttribute('aColor', colorAttr)

  const gl = renderer.getContext()
  const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)
  const material = new ShaderMaterial({
    uniforms: {
      uMap: { value: toTexture(paintSoftDot(64)) },
      uScale: { value: 400 },
      uMaxSize: { value: range ? range[1] : 256 },
      uFogNear: { value: 100 },
      uFogFar: { value: 600 },
      uFogColor: { value: new Color() },
      uLight: { value: 1 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
  })
  const points = new Points(geo, material)
  points.frustumCulled = false
  points.renderOrder = 2
  scene.add(points)

  let active = cap
  let cursor = 0

  onRebase((dx, dz) => {
    for (let i = 0; i < cap; i++) {
      pos[i * 3] -= dx
      pos[i * 3 + 2] -= dz
    }
  })

  const c = new Color()
  return {
    points,
    setQuality(factor) {
      active = Math.max(32, Math.floor(cap * factor))
      geo.setDrawRange(0, active)
    },
    // Puffs are unlit: darken them at night (1 = day).
    setLight(v) {
      material.uniforms.uLight.value = v
    },
    get scale() {
      return active / cap
    },
    // Tint for the next emit() calls until clearTint(): colour, how much of it, opacity x.
    tint(color, mix, alpha = 1) {
      next.r = color.r
      next.g = color.g
      next.b = color.b
      next.mix = mix
      next.alpha = alpha
    },
    clearTint() {
      next.mix = 0
      next.alpha = 1
    },
    // kind: 'smoke' | 'steam' | 'dust' | 'spark' | 'water' | 'chip' | 'glint'
    emit(kind, x, y, z, vx, vy, vz, sizeMul = 1) {
      const k = KINDS.indexOf(kind)
      const i = cursor
      cursor = (cursor + 1) % active
      pos[i * 3] = x
      pos[i * 3 + 1] = y
      pos[i * 3 + 2] = z
      vel[i * 3] = vx
      vel[i * 3 + 1] = vy
      vel[i * 3 + 2] = vz
      age[i] = 0
      life[i] = kinds[k].life * (0.8 + Math.random() * 0.4)
      kindOf[i] = k
      grow[i] = sizeMul
      tintRGB[i * 3] = next.r
      tintRGB[i * 3 + 1] = next.g
      tintRGB[i * 3 + 2] = next.b
      tintMix[i] = next.mix
      alphaMul[i] = next.alpha
    },
    update(dt, camera, fog, viewHeight) {
      const drag = Math.exp(-PARTICLES.drag * dt)
      const wx = PARTICLES.wind.x
      const wz = PARTICLES.wind.z
      for (let i = 0; i < active; i++) {
        if (age[i] >= life[i]) {
          size[i] = 0
          color[i * 4 + 3] = 0
          continue
        }
        age[i] += dt
        const t = Math.min(1, age[i] / life[i])
        const K = kinds[kindOf[i]]
        const o = i * 3
        vel[o] = vel[o] * drag + wx * dt * 0.8
        vel[o + 1] = vel[o + 1] * drag + (K.rise ?? 0) * (1 - t) * dt
        vel[o + 2] = vel[o + 2] * drag + wz * dt * 0.8
        pos[o] += vel[o] * dt
        pos[o + 1] += vel[o + 1] * dt
        pos[o + 2] += vel[o + 2] * dt
        // Grows fast then slows; fades in quickly and out slowly.
        const g = 1 - (1 - t) * (1 - t)
        size[i] = (K.size[0] + (K.size[1] - K.size[0]) * g) * grow[i]
        c.copy(K.a).lerp(K.b, t)
        const m = tintMix[i]
        color[i * 4] = c.r + (tintRGB[o] - c.r) * m
        color[i * 4 + 1] = c.g + (tintRGB[o + 1] - c.g) * m
        color[i * 4 + 2] = c.b + (tintRGB[o + 2] - c.b) * m
        color[i * 4 + 3] = Math.min(1, K.alpha * alphaMul[i]) * Math.min(1, t * 8) * (1 - t)
      }
      posAttr.needsUpdate = true
      sizeAttr.needsUpdate = true
      colorAttr.needsUpdate = true
      const u = material.uniforms
      u.uScale.value = (viewHeight * 0.5) / Math.tan((camera.fov * Math.PI) / 360)
      if (fog) {
        u.uFogNear.value = fog.near
        u.uFogFar.value = fog.far
        u.uFogColor.value.copy(fog.color)
      }
    },
  }
}

