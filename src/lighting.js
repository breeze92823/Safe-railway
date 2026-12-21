import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  HemisphereLight,
  Mesh,
  PMREMGenerator,
  PointLight,
  Points,
  PointsMaterial,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import { FOG, LIGHT, LIGHT_FILL, TIME_OF_DAY } from './config.js'
import { mulberry32 } from './textures.js'
import { SHADOW_LAYER, stableDepth } from './shadowProxy.js'

// All scene lighting, blended between two moods (TIME_OF_DAY.day / .night):
//  - a gradient sky shader with a sun/moon disc and glow
//  - image-based lighting: the sky is baked into a PMREM environment map, so
//    every PBR material picks up matching ambient light and reflections
//    (re-baked as the mood changes)
//  - a hemisphere fill + one shadow-casting directional sun whose shadow box
//    follows the player (full shadow resolution over a small area)
//  - warm point-light lamps that switch on at night, with emissive bulbs
//  - distance fog in the horizon colour, stars at night, and tone-mapping
//    exposure, all following the same blend.
const SKY_RADIUS = 500

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`
const skyFragment = /* glsl */ `
  uniform vec3 top;
  uniform vec3 bottom;
  uniform vec3 sunDir;
  uniform vec3 sunColor;
  varying vec3 vDir;
  void main() {
    float h = vDir.y;
    vec3 col = mix(bottom, top, smoothstep(-0.05, 0.55, h));
    float d = max(dot(normalize(vDir), sunDir), 0.0);
    col += sunColor * (pow(d, 900.0) * 6.0 + pow(d, 24.0) * 0.25); // disc + halo
    col = mix(col, bottom * 0.85, smoothstep(0.0, -0.25, h));      // darker below the horizon
    gl_FragColor = vec4(col, 1.0);
  }`

function sunDirection(elevationDeg, azimuthDeg, out) {
  const el = (elevationDeg * Math.PI) / 180
  const az = (azimuthDeg * Math.PI) / 180
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize()
}

function makeStars(count = 1400) {
  const rand = mulberry32(7)
  const pos = []
  for (let i = 0; i < count; i++) {
    const u = rand() * Math.PI * 2
    const v = Math.acos(rand() * 0.95) // upper hemisphere only
    const r = SKY_RADIUS * 0.9
    pos.push(Math.sin(v) * Math.cos(u) * r, Math.cos(v) * r, Math.sin(v) * Math.sin(u) * r)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  const mat = new PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false, blending: AdditiveBlending })
  const stars = new Points(geo, mat)
  stars.renderOrder = -1
  return stars
}

export function createLighting(scene, renderer, preset) {
  let depthTimer = 0
  // The two moods in use: TIME_OF_DAY, or a world's own sky (setMoods).
  let D = TIME_OF_DAY.day
  let N = TIME_OF_DAY.night

  // --- Sky + stars ---
  const skyMaterial = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new Color(D.zenith) },
      bottom: { value: new Color(D.horizon) },
      sunDir: { value: new Vector3(0, 1, 0) },
      sunColor: { value: new Color(D.sunColor) },
    },
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
  })
  const sky = new Mesh(new SphereGeometry(SKY_RADIUS, 48, 24), skyMaterial)
  sky.renderOrder = -2
  sky.frustumCulled = false
  const stars = makeStars()
  scene.add(sky, stars)

  scene.fog = new Fog(D.horizon, FOG.near, FOG.far)

  // --- Lights ---
  const hemi = new HemisphereLight(D.hemiSky, D.hemiGround, D.hemiIntensity)
  const sun = new DirectionalLight(D.sunColor, D.sunIntensity)
  sun.castShadow = preset.shadows
  sun.shadow.mapSize.set(preset.shadowMap, preset.shadowMap)
  const r = LIGHT.shadowRange
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 220 })
  sun.shadow.camera.layers.enable(SHADOW_LAYER) // merged shadow-only proxies (shadowProxy.js): the view camera never draws them
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  scene.add(hemi, sun, sun.target)

  // --- Image-based lighting: bake the sky into an environment map ---
  const pmrem = new PMREMGenerator(renderer)
  const envScene = new Scene()
  envScene.add(new Mesh(sky.geometry, skyMaterial))
  let envTarget = null
  let bakedAt = -1
  function bakeEnvironment(night) {
    const next = pmrem.fromScene(envScene, 0, 1, SKY_RADIUS * 2)
    envTarget?.dispose()
    envTarget = next
    scene.environment = next.texture
    bakedAt = night
  }

  // --- Lamps (none placed right now) ---
  const lamps = [] // { light, bulb }
  function addLamp(x, y, z, bulbMaterial) {
    const light = new PointLight(LIGHT.lampColor, 0, LIGHT.lampDistance, 2)
    light.position.set(x, y, z)
    scene.add(light)
    lamps.push({ light, bulb: bulbMaterial })
    apply()
    return light
  }

  // --- Day/night blend ---
  let night = 0 // 0 = day, 1 = night
  let target = 0
  const dir = new Vector3()
  const tmpA = new Vector3()
  const tmpB = new Vector3()
  const c = new Color()
  const lerp = (a, b, t) => a + (b - a) * t
  const mix = (key, out) => out.set(D[key]).lerp(c.set(N[key]), night)

  // A warm fill (0..1) over the hemisphere and environment light: the inspector's lantern on a
  // night close-up (inspect/). No new light, so no shader recompiles.
  let fill = 0
  const warm = new Color('#ffcf8a')
  function applyFill() {
    if (fill <= 0) return
    hemi.intensity = lerp(D.hemiIntensity, N.hemiIntensity, night) * (1 + fill * LIGHT_FILL.hemi)
    hemi.color.lerp(warm, fill * 0.6)
    hemi.groundColor.lerp(warm, fill * 0.45)
    scene.environmentIntensity = lerp(D.envIntensity, N.envIntensity, night) * (1 + fill * LIGHT_FILL.env)
  }

  // --- Weather (Phase 15): rain and sandstorm thicken and tint the fog and sky, dim the exposure. No lights, no draws. ---
  const wx = { rain: 0, sand: 0, tRain: 0, tSand: 0, on: false }
  let tunnel = 0 // 0..1: inside a tunnel (Phase 16b): the exposure dips, one multiply
  let onTunnel = null
  const fogBase = { near: FOG.near, far: FOG.far }
  const rainTint = new Color('#7d8a98')
  const sandTint = new Color('#b98a58')
  function applyWeather() {
    const k = Math.max(wx.rain, wx.sand)
    if (k <= 0.001) {
      if (!wx.on) return
      wx.on = false
      scene.fog.near = fogBase.near
      scene.fog.far = fogBase.far
      return
    }
    wx.on = true
    // (rain and a sandstorm together never close in past a quarter of the view: the dials stay readable, the platform does not)
    scene.fog.near = fogBase.near * Math.max(0.3, 1 - 0.55 * wx.sand - 0.2 * wx.rain)
    scene.fog.far = fogBase.far * Math.max(0.25, 1 - 0.6 * wx.sand - 0.25 * wx.rain)
    for (const col of [scene.fog.color, skyMaterial.uniforms.bottom.value]) col.lerp(rainTint, wx.rain * 0.6).lerp(sandTint, wx.sand * 0.78)
    skyMaterial.uniforms.top.value.lerp(rainTint, wx.rain * 0.45).lerp(sandTint, wx.sand * 0.6)
    renderer.toneMappingExposure *= 1 - 0.12 * wx.rain - 0.1 * wx.sand
  }

  function apply() {
    const t = night
    mix('zenith', skyMaterial.uniforms.top.value)
    mix('horizon', skyMaterial.uniforms.bottom.value)
    mix('sunColor', skyMaterial.uniforms.sunColor.value)
    mix('horizon', scene.fog.color)
    mix('sunColor', sun.color)
    mix('hemiSky', hemi.color)
    mix('hemiGround', hemi.groundColor)
    sun.intensity = lerp(D.sunIntensity, N.sunIntensity, t)
    hemi.intensity = lerp(D.hemiIntensity, N.hemiIntensity, t)
    scene.environmentIntensity = lerp(D.envIntensity, N.envIntensity, t)
    applyFill()
    renderer.toneMappingExposure = lerp(D.exposure, N.exposure, t)
    stars.material.opacity = lerp(D.stars, N.stars, t)
    // Sun and moon are different directions: slerp-ish via normalised lerp of the two.
    sunDirection(D.sunElevation, D.sunAzimuth, tmpA)
    sunDirection(N.sunElevation, N.sunAzimuth, tmpB)
    dir.lerpVectors(tmpA, tmpB, t).normalize()
    skyMaterial.uniforms.sunDir.value.copy(dir)
    const lampLevel = lerp(D.lampIntensity, N.lampIntensity, t)
    for (const lamp of lamps) {
      lamp.light.intensity = lampLevel
      lamp.bulb.emissiveIntensity = 0.3 + (lampLevel / N.lampIntensity) * 3
    }
    applyWeather()
    if (tunnel > 0) renderer.toneMappingExposure *= 1 - 0.55 * tunnel
  }

  apply()
  bakeEnvironment(0)

  return {
    sun,
    addLamp,
    isNight: () => target === 1,
    // Phase 16b: how far inside a tunnel the camera is (0 outside, 1 deep inside); re-applies the exposure only when it changes.
    setTunnel(k) {
      if (Math.abs(k - tunnel) < 0.004) return
      tunnel = k
      apply()
      onTunnel?.(k)
    },
    // Phase 17b: the music hears the tunnel (a low pedal under the travel line).
    onTunnel(fn) {
      onTunnel = fn
    },
    // Phase 15: a night run (a fade to night / back to day), rain and a sandstorm (0..1 targets, eased in a few seconds), and the
    // preset's fog range (main.js sets it here, so weather can thicken it and give it back).
    setNight(on) {
      target = on && TIME_OF_DAY.allowNight ? 1 : 0
    },
    setWeather(rain, sand) {
      wx.tRain = rain
      wx.tSand = sand
    },
    setFogRange(near, far) {
      fogBase.near = near
      fogBase.far = far
      applyWeather()
      if (!wx.on) {
        scene.fog.near = near
        scene.fog.far = far
      }
    },
    get weather() {
      return wx
    },
    // A world's sky { day, night } (WORLDS): swapped at once, keeping day or night as it is.
    setMoods(sky) {
      if (sky.day === D && sky.night === N) return
      D = sky.day
      N = sky.night
      apply()
      bakeEnvironment(night)
    },
    setFill(k) {
      if (Math.abs(k - fill) < 0.002) return
      const was = fill
      fill = k
      if (was > 0) {
        // Back to the plain sky light, then the new amount on top.
        const f = fill
        fill = 0
        apply()
        fill = f
      }
      applyFill()
    },
    toggleDayNight() {
      target = target === 1 || !TIME_OF_DAY.allowNight ? 0 : 1
    },
    setShadows(next) {
      sun.castShadow = next.shadows
      if (sun.shadow.mapSize.x !== next.shadowMap) {
        sun.shadow.mapSize.set(next.shadowMap, next.shadowMap)
        sun.shadow.map?.dispose()
        sun.shadow.map = null
      }
    },
    // Called every frame with the player's position so the sun's shadow box and the sky follow them.
    update(dt, focus) {
      // New shadow casters (spawned riders, crowds) get a fixed depth material (shadowProxy.js): no shader switching in the shadow pass.
      depthTimer -= dt
      if (depthTimer <= 0) {
        depthTimer = 1
        stableDepth(scene)
      }
      if (wx.rain !== wx.tRain || wx.sand !== wx.tSand) {
        const k = Math.min(1, dt / 3)
        wx.rain += (wx.tRain - wx.rain) * k
        wx.sand += (wx.tSand - wx.sand) * k
        if (Math.abs(wx.tRain - wx.rain) < 0.004) wx.rain = wx.tRain
        if (Math.abs(wx.tSand - wx.sand) < 0.004) wx.sand = wx.tSand
        apply()
      }
      if (night !== target) {
        const stepAmount = dt / TIME_OF_DAY.transition
        night = target > night ? Math.min(target, night + stepAmount) : Math.max(target, night - stepAmount)
        apply()
        if (Math.abs(night - bakedAt) > 0.08 || night === target) bakeEnvironment(night)
      }
      sky.position.set(focus.x, 0, focus.z)
      stars.position.copy(sky.position)
      sun.position.set(focus.x + dir.x * 90, focus.y + dir.y * 90, focus.z + dir.z * 90)
      sun.target.position.set(focus.x, focus.y, focus.z)
      sun.target.updateMatrixWorld()
    },
  }
}
