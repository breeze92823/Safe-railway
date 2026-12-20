import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Points, PointsMaterial, RepeatWrapping, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector3,
} from 'three'
import { bake } from '../bake.js'
import { ECONOMY } from '../config.js'
import { mulberry32, paintDesertSand, paintMesas, paintPlanks, paintSoftDot, toTexture } from '../textures.js'

// Junction Town: a Wild West railway junction at golden hour. Everything is procedural and merged per
// material (a handful of draw calls): the plaza, four boarding platforms each with a parked train and a
// sign that shows the slot's state, the saloon, water tower, telegraph line, cacti, and a mesa skyline.

export const routeName = (id) => ECONOMY.routes.find((r) => r.id === id)?.name ?? `Route ${id}`
export const SIZE_NAME = ['', 'SOLO', 'DUO', 'TRIO']

// Slot colours: free sand, choosing yellow, open GREEN, full gold, leaving white-blue, clearing red.
export const SLOT_COLOR = { free: '#c9b99a', choosing: '#f2c230', open: '#38d15c', full: '#ffb02e', departing: '#9fd8ff', cooldown: '#d8453a' }
const slotLook = (s) => (s.s === 'open' && s.m.length >= s.n ? 'full' : s.s)

const mat = (color, extra) => new MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra })
const box = (g, w, h, d, m, x, y, z) => {
  const o = new Mesh(new BoxGeometry(w, h, d), m)
  o.position.set(x, y, z)
  g.add(o)
  return o
}
const cyl = (g, rt, rb, h, m, x, y, z, seg = 14) => {
  const o = new Mesh(new CylinderGeometry(rt, rb, h, seg), m)
  o.position.set(x, y, z)
  g.add(o)
  return o
}

// --- the sign over each platform ------------------------------------------------
function makeSign(index) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  const m = new MeshBasicMaterial({ map: tex, toneMapped: false })
  const mesh = new Mesh(new PlaneGeometry(6, 3), m)
  const ctx = canvas.getContext('2d')
  let key = ''
  function draw(look, big, small, color) {
    const k = `${look}|${big}|${small}`
    if (k === key) return
    key = k
    ctx.clearRect(0, 0, 512, 256)
    ctx.fillStyle = '#2a1b12'
    ctx.beginPath()
    ctx.roundRect(4, 4, 504, 248, 26)
    ctx.fill()
    ctx.lineWidth = 12
    ctx.strokeStyle = color
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.fillStyle = '#d9a441'
    ctx.font = '600 34px Fredoka, "Arial Black", sans-serif'
    ctx.fillText(`PLATFORM ${index + 1}`, 256, 56)
    ctx.fillStyle = color
    ctx.font = '700 78px Fredoka, "Arial Black", sans-serif'
    ctx.fillText(big, 256, 140)
    ctx.fillStyle = '#f1e2b8'
    ctx.font = '500 36px Fredoka, Arial, sans-serif'
    ctx.fillText(small, 256, 210)
    tex.needsUpdate = true
  }
  return { mesh, draw, redraw: () => ((key = ''), 0) }
}

export function createHubWorld({ scene, layout, quality = 'high' }) {
  const low = quality === 'low'
  const root = new Group()
  scene.add(root)

  // --- light and sky -----------------------------------------------------------
  scene.background = new Color('#f0b684')
  scene.fog = new Fog('#efb98a', 70, low ? 230 : 300)
  const hemi = new HemisphereLight('#ffd9a8', '#8a5b3c', 1.35)
  scene.add(hemi)
  const sun = new DirectionalLight('#ffb36b', 2.6)
  sun.position.set(-40, 26, 30)
  sun.target.position.set(0, 0, -6)
  if (!low) {
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    const c = sun.shadow.camera
    c.left = -46
    c.right = 46
    c.top = 40
    c.bottom = -40
    c.near = 5
    c.far = 140
    sun.shadow.bias = -0.0006
  }
  scene.add(sun, sun.target)

  const sky = new Mesh(
    new SphereGeometry(420, 24, 12),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { sunDir: { value: sun.position.clone().normalize() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vP; uniform vec3 sunDir;
        void main(){
          float h = clamp(vP.y, -0.1, 1.0);
          vec3 horizon = vec3(1.0, 0.72, 0.46);
          vec3 mid = vec3(0.98, 0.55, 0.38);
          vec3 top = vec3(0.30, 0.42, 0.72);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.18, h));
          c = mix(c, top, smoothstep(0.12, 0.85, h));
          float s = max(dot(normalize(vP), normalize(sunDir)), 0.0);
          c += vec3(1.0, 0.7, 0.35) * pow(s, 8.0) * 0.55 + vec3(1.0, 0.95, 0.8) * pow(s, 220.0) * 2.0;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  )
  sky.renderOrder = -10
  scene.add(sky)

  // Mesa skyline: one transparent ring card.
  const mesas = paintMesas(6, 512, 192)
  const mesaTex = new CanvasTexture(mesas.canvas)
  mesaTex.colorSpace = SRGBColorSpace
  mesaTex.wrapS = RepeatWrapping
  mesaTex.repeat.set(2, 1)
  const ring = new Mesh(
    new CylinderGeometry(300, 300, 70, 48, 1, true),
    new MeshBasicMaterial({ map: mesaTex, transparent: true, side: BackSide, fog: false, color: '#b5603f', depthWrite: false }),
  )
  ring.position.y = 28
  ring.renderOrder = -9
  scene.add(ring)

  // --- ground ------------------------------------------------------------------
  const sand = paintDesertSand(256)
  const sandTex = toTexture(sand.color, { repeat: 70, srgb: true })
  const ground = new Mesh(new PlaneGeometry(800, 800), new MeshStandardMaterial({ map: sandTex, color: '#f2d8b4', roughness: 1 }))
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  root.add(ground)
  const dirtTex = toTexture(sand.color, { repeat: 9, srgb: true })
  const plaza = new Mesh(new CircleGeometry(50, 40), new MeshStandardMaterial({ map: dirtTex, color: '#e0bd8e', roughness: 1 }))
  plaza.rotation.x = -Math.PI / 2
  plaza.position.y = 0.02
  plaza.receiveShadow = true
  root.add(plaza)

  // --- materials ---------------------------------------------------------------
  const wood = mat('#8a5a36')
  const darkWood = mat('#5a3a22')
  const iron = mat('#2b2a2c', { roughness: 0.6, metalness: 0.5 })
  const redPaint = mat('#a8322a')
  const brass = mat('#c9993a', { metalness: 0.6, roughness: 0.4 })
  const cream = mat('#e8d3a0')
  const cactusM = mat('#4d8a4a')

  // --- platforms, tracks, trains, signs ----------------------------------------
  const plankTex = toTexture(paintPlanks(256, 6).color, { repeat: 2, srgb: true })
  const platforms = layout.platforms.map((p, i) => {
    const g = new Group()
    g.position.set(p.x, 0, p.z)
    const surface = new MeshStandardMaterial({ map: plankTex, color: '#dcae7a', roughness: 0.9, emissive: '#000000' })
    const deck = new Mesh(new BoxGeometry(p.hx * 2, 0.35, p.hz * 2), surface)
    deck.position.y = 0.175
    deck.receiveShadow = true
    g.add(deck)
    // Edge trim in the slot colour (tinted by state), a glowing beam column when it is open.
    const trimM = new MeshBasicMaterial({ color: SLOT_COLOR.free })
    for (const sz of [-1, 1]) box(g, p.hx * 2 + 0.3, 0.12, 0.2, trimM, 0, 0.4, sz * (p.hz + 0.05))
    for (const sx of [-1, 1]) box(g, 0.2, 0.12, p.hz * 2 + 0.3, trimM, sx * (p.hx + 0.05), 0.4, 0)
    const beamM = new MeshBasicMaterial({ color: SLOT_COLOR.open, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false })
    const beam = new Mesh(new CylinderGeometry(p.hx * 0.85, p.hx * 0.85, 9, 24, 1, true), beamM)
    beam.position.y = 4.8
    beam.scale.z = p.hz / p.hx
    g.add(beam)
    // Sign on two posts at the back of the platform, facing the plaza.
    box(g, 0.25, 5.6, 0.25, darkWood, -2.7, 2.8, -p.hz + 0.6)
    box(g, 0.25, 5.6, 0.25, darkWood, 2.7, 2.8, -p.hz + 0.6)
    const sign = makeSign(i)
    sign.mesh.position.set(0, 5.1, -p.hz + 0.75)
    g.add(sign.mesh)
    // Benches
    box(g, 2.4, 0.12, 0.6, wood, -2.6, 0.75, p.hz - 1.2)
    box(g, 2.4, 0.12, 0.6, wood, 2.6, 0.75, p.hz - 1.2)
    for (const bx of [-3.6, -1.6, 1.6, 3.6]) box(g, 0.12, 0.45, 0.5, darkWood, bx, 0.55, p.hz - 1.2)
    root.add(g)
    return { g, surface, trimM, beamM, beam, sign, look: 'free', train: null }
  })

  // The track runs along x behind each platform; a parked train per platform.
  const trackZ = layout.platforms[0].z - layout.platforms[0].hz - 3.5
  const rails = new Group()
  for (const dz of [-0.75, 0.75]) box(rails, 120, 0.12, 0.14, iron, 0, 0.4, trackZ + dz)
  const sleepers = new InstancedMesh(new BoxGeometry(0.3, 0.1, 2.4), darkWood, 160)
  const tm = new Matrix4()
  for (let i = 0; i < 160; i++) sleepers.setMatrixAt(i, tm.makeTranslation(-60 + i * 0.75, 0.3, trackZ))
  rails.add(sleepers)
  root.add(rails)
  const ballast = new Mesh(new BoxGeometry(122, 0.25, 3.6), mat('#7d6a58'))
  ballast.position.set(0, 0.12, trackZ)
  root.add(ballast)

  function makeTrain(hue) {
    const g = new Group()
    const body = mat(hue)
    // locomotive facing +x
    cyl(g, 0.95, 0.95, 4.6, iron, 0, 2.2, 0, 14).rotation.z = Math.PI / 2
    cyl(g, 0.28, 0.4, 1.0, iron, 1.7, 3.5, 0, 10)
    cyl(g, 0.75, 0.75, 0.3, brass, -0.2, 3.3, 0, 10)
    box(g, 2.0, 2.8, 2.3, body, -3.0, 2.6, 0)
    box(g, 2.3, 0.25, 2.6, darkWood, -3.0, 4.1, 0)
    box(g, 4.6, 0.35, 2.4, iron, 0.2, 0.75, 0)
    box(g, 0.2, 0.9, 1.9, brass, 2.5, 0.9, 0)
    for (const wx of [-1.6, 0, 1.6]) for (const wz of [-1.1, 1.1]) cyl(g, 0.62, 0.62, 0.22, iron, wx, 0.62, wz, 14).rotation.x = Math.PI / 2
    for (const wz of [-1.1, 1.1]) cyl(g, 0.4, 0.4, 0.22, iron, 2.1, 0.45, wz, 12).rotation.x = Math.PI / 2
    // one coach behind
    box(g, 5.4, 2.9, 2.5, body, -7.8, 2.2, 0)
    box(g, 5.8, 0.3, 2.7, darkWood, -7.8, 3.75, 0)
    box(g, 5.4, 0.35, 2.4, iron, -7.8, 0.65, 0)
    for (let w = 0; w < 4; w++) box(g, 0.8, 0.8, 2.56, cream, -9.3 + w * 1.25, 2.5, 0)
    for (const wx of [-9.4, -6.2]) for (const wz of [-1.1, 1.1]) cyl(g, 0.55, 0.55, 0.2, iron, wx, 0.55, wz, 12).rotation.x = Math.PI / 2
    const baked = bake(g, !low)
    const out = new Group()
    out.add(baked)
    return out
  }
  const trainHues = ['#a8322a', '#2e5f87', '#3b7a46', '#8a5a1f']
  platforms.forEach((p, i) => {
    const t = makeTrain(trainHues[i % 4])
    const home = layout.platforms[i].x + 3.4
    t.position.set(home, 0, trackZ)
    root.add(t)
    p.train = { obj: t, home, x: home, hidden: false, arrive: 0, chimney: new Vector3(home + 1.7, 4.2, trackZ) }
  })

  // --- town props ----------------------------------------------------------------
  const town = new Group()
  // saloon (west side of the plaza, front toward the centre)
  {
    const g = new Group()
    box(g, 14, 7, 9, mat('#9c6a3e'), 0, 3.5, 0)
    box(g, 14.6, 3, 9.6, mat('#7c4e2c'), 0, 8.4, 0.1) // false front
    box(g, 14, 0.4, 3.2, darkWood, 0, 3.4, 6) // porch roof
    for (const px of [-6.4, 6.4]) box(g, 0.3, 3.4, 0.3, darkWood, px, 1.7, 7.4)
    box(g, 14, 0.25, 3.2, wood, 0, 0.12, 6)
    box(g, 2.2, 3.4, 0.2, darkWood, 0, 1.7, 4.55)
    for (const wx of [-4.5, 4.5]) box(g, 2.2, 2.2, 0.2, mat('#ffd87a', { emissive: '#e8a640', emissiveIntensity: 0.9 }), wx, 2.6, 4.55)
    box(g, 9, 1.6, 0.25, cream, 0, 8.6, 4.85)
    g.position.set(-38, 0, 8)
    g.rotation.y = Math.PI / 2 - 0.15
    town.add(g)
  }
  // telegraph office (east side)
  {
    const g = new Group()
    box(g, 9, 5, 7, mat('#a77b4a'), 0, 2.5, 0)
    box(g, 9.8, 0.5, 7.8, redPaint, 0, 5.2, 0)
    box(g, 1.8, 3, 0.2, darkWood, -2.5, 1.5, 3.55)
    box(g, 2.6, 1.8, 0.2, mat('#ffd87a', { emissive: '#e8a640', emissiveIntensity: 0.8 }), 2.2, 2.6, 3.55)
    g.position.set(40, 0, 6)
    g.rotation.y = -Math.PI / 2 + 0.2
    town.add(g)
  }
  // water tower (behind the east end of the platforms)
  {
    const g = new Group()
    for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) box(g, 0.35, 9, 0.35, darkWood, lx, 4.5, lz)
    box(g, 4, 0.3, 4, darkWood, 0, 4.5, 0)
    cyl(g, 2.6, 2.6, 4.2, wood, 0, 7, 0, 18)
    cyl(g, 0.01, 2.8, 1.4, redPaint, 0, 9.8, 0, 18)
    cyl(g, 0.2, 0.2, 5, iron, 3.4, 4, 0, 8)
    g.position.set(45, 0, -33)
    town.add(g)
  }
  // Wanted board
  {
    const g = new Group()
    box(g, 4, 3, 0.25, darkWood, 0, 2.4, 0)
    for (const sx of [-1.8, 1.8]) box(g, 0.25, 2.2, 0.25, darkWood, sx, 1.1, 0)
    for (let i = 0; i < 4; i++) box(g, 0.75, 1.05, 0.05, cream, -1.4 + i * 0.93, 2.4, 0.16).rotation.z = (i - 1.5) * 0.04
    g.position.set(-10, 0, 3)
    g.rotation.y = 0.35
    town.add(g)
  }
  // barrels + crates + hay
  {
    const rand = mulberry32(77)
    for (let i = 0; i < 9; i++) {
      const a = rand() * Math.PI * 2
      const r = 14 + rand() * 24
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r * 0.7 + 4
      if (Math.abs(z + 16) < 8) continue
      if (i % 2) cyl(town, 0.55, 0.55, 1.1, wood, x, 0.55, z, 12)
      else box(town, 1.2, 1.2, 1.2, mat('#a47a45'), x, 0.6, z).rotation.y = rand() * 3
    }
  }
  // telegraph poles + cacti
  {
    const rand = mulberry32(1234)
    for (let i = 0; i < 9; i++) {
      box(town, 0.3, 9, 0.3, darkWood, -64 + i * 16, 4.5, -44)
      box(town, 2.4, 0.2, 0.2, darkWood, -64 + i * 16, 8.5, -44)
    }
    for (let i = 0; i < 26; i++) {
      const a = rand() * Math.PI * 2
      const r = 55 + rand() * 90
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      if (z < -30 && z > -50) continue
      const h = 2.5 + rand() * 3
      cyl(town, 0.35, 0.42, h, cactusM, x, h / 2, z, 8)
      cyl(town, 0.22, 0.22, 1.4, cactusM, x + 0.7, h * 0.55, z, 8)
    }
  }
  root.add(bake(town, !low))

  // Colliders the player walks around (circles): the buildings and the water tower.
  const colliders = [
    { x: -38, z: 8, r: 8 },
    { x: -38, z: 14, r: 6 },
    { x: -38, z: 2, r: 6 },
    { x: 40, z: 6, r: 6 },
    { x: 40, z: 10, r: 4 },
    { x: 40, z: 2, r: 4 },
    { x: 45, z: -33, r: 3.5 },
  ]

  // --- steam + tumbleweeds -----------------------------------------------------
  const PUFFS = low ? 24 : 48
  const puffGeo = new BufferGeometry()
  const puffPos = new Float32Array(PUFFS * 3)
  puffGeo.setAttribute('position', new BufferAttribute(puffPos, 3))
  const puffMat = new PointsMaterial({ map: toTexture(paintSoftDot(64), { srgb: true }), size: 2.4, transparent: true, opacity: 0.55, depthWrite: false, color: '#fff3e0', sizeAttenuation: true })
  const puffs = new Points(puffGeo, puffMat)
  puffs.frustumCulled = false
  scene.add(puffs)
  const puffAge = new Float32Array(PUFFS).map((_, i) => (i / PUFFS) * 3)
  const puffSrc = new Uint8Array(PUFFS).map((_, i) => i % 4)

  const weeds = []
  for (let i = 0; i < 3; i++) {
    const w = new Mesh(new SphereGeometry(0.6, 7, 5), mat('#8d7448'))
    w.userData = { x: -50 + i * 40, z: 20 + i * 4, speed: 2.5 + i }
    scene.add(w)
    weeds.push(w)
  }

  // --- per-frame ---------------------------------------------------------------
  function remaining(s, slotsAt, now) {
    return Math.max(0, s.d - (now - slotsAt))
  }
  const mmss = (ms) => {
    const t = Math.ceil(ms / 1000)
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
  }
  const tmpC = new Color()
  const names = { get: (i) => '' }

  function setSlots(slots, slotsAt, nameOf, now = performance.now()) {
    slots.forEach((s, i) => {
      const P = platforms[i]
      const look = slotLook(s)
      const color = SLOT_COLOR[look]
      let big = 'FREE'
      let small = 'Step on to start a crew'
      const left = remaining(s, slotsAt, now)
      if (look === 'choosing') (big = 'CHOOSING'), (small = nameOf(s.l) === 'You' ? 'You are picking...' : `${nameOf(s.l)} is picking...`)
      else if (look === 'open') (big = `${SIZE_NAME[s.n]} ${s.m.length}/${s.n}`), (small = `${routeName(s.r)}  ${mmss(left)}`)
      else if (look === 'full') (big = 'ALL ABOARD'), (small = `${routeName(s.r)}  ${mmss(left)}`)
      else if (look === 'departing') (big = 'DEPARTING'), (small = 'Whistle blowing!')
      else if (look === 'cooldown') (big = 'CLEARING'), (small = 'Next crew soon')
      P.sign.draw(look, big, small, color)
      if (P.look !== look) {
        P.look = look
        tmpC.set(color)
        P.trimM.color.copy(tmpC)
        P.surface.emissive.copy(tmpC).multiplyScalar(look === 'free' ? 0 : look === 'open' || look === 'full' ? 0.32 : 0.16)
        P.beamM.color.copy(tmpC)
      }
      P.beamTarget = look === 'open' || look === 'full' ? 0.22 : look === 'choosing' ? 0.1 : 0
      P.leaving = look === 'departing'
      P.gone = look === 'cooldown'
    })
  }

  const rand = Math.random
  function update(dt, t, camPos) {
    // trains: depart on 'departing', vanish while clearing, roll back in when free
    platforms.forEach((P) => {
      const T = P.train
      P.beamM.opacity += ((P.beamTarget ?? 0) * (0.85 + 0.15 * Math.sin(t * 3)) - P.beamM.opacity) * Math.min(1, dt * 6)
      P.beam.visible = P.beamM.opacity > 0.01
      if (P.leaving) {
        T.depart = (T.depart || 0) + dt
        T.x = T.home + 3 * T.depart * T.depart * 3
        T.obj.position.y = Math.sin(t * 40) * 0.015
      } else if (P.gone) {
        T.depart = 0
        T.x = T.home + 200
        T.arrive = 3
      } else if (T.arrive > 0) {
        T.arrive = Math.max(0, T.arrive - dt)
        const k = T.arrive / 3
        T.x = T.home - 70 * k * k
        T.obj.position.y = 0
      } else {
        T.x = T.home
        T.obj.position.y = 0
      }
      T.obj.position.x = T.x
      T.obj.visible = Math.abs(T.x - T.home) < 110 && !(camPos && Math.abs(camPos.x - T.x) > 320)
      T.chimney.x = T.x + 1.7
    })
    // steam
    for (let i = 0; i < PUFFS; i++) {
      puffAge[i] += dt
      const T = platforms[puffSrc[i]].train
      if (puffAge[i] > 3 || !T.obj.visible) {
        puffAge[i] = rand() * 0.2
        puffPos[i * 3] = T.chimney.x + (rand() - 0.5) * 0.3
        puffPos[i * 3 + 1] = T.obj.visible ? 4.3 : -50
        puffPos[i * 3 + 2] = T.chimney.z
      } else {
        puffPos[i * 3] += dt * 0.5
        puffPos[i * 3 + 1] += dt * 1.6
      }
    }
    puffGeo.attributes.position.needsUpdate = true
    // tumbleweeds
    for (const w of weeds) {
      const u = w.userData
      u.x += u.speed * dt
      if (u.x > 70) u.x = -70
      w.position.set(u.x, 0.6 + Math.abs(Math.sin(t * 3 + u.z)) * 0.4, u.z)
      w.rotation.z -= dt * u.speed * 1.6
    }
  }

  return { root, platforms, colliders, setSlots, update, sun, trackZ }
}
