import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, ConeGeometry, CylinderGeometry, RingGeometry, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight,
  IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, PMREMGenerator, Points, PointsMaterial, RepeatWrapping, Scene, ShaderMaterial,
  SphereGeometry, SRGBColorSpace, Vector2, Vector3,
} from 'three'
import { bake } from '../bake.js'
import { ECONOMY } from '../config.js'
import { mulberry32, paintDesertSand, paintFade, paintMesas, paintSoftDot, toTexture } from '../textures.js'
import {
  MAT, barrel, makeArch, makeCactus, makeCanopy, makeCoach, makeDepot, makeLamp, makeLoco, makeMesa, makeSaloon, makeStore, makeTelegraph, makeTender, makeWagon, makeWaterTower, makeWindmill, rockGeo,
} from './hubProps.js'

// Junction Town: a Wild West railway junction at golden hour. Detailed procedural models (hubProps.js)
// baked to one mesh per material: four boarding platforms under canopies, each with a 4-4-0 locomotive,
// tender and coach and a sign that shows the slot's state; the depot with its clock tower behind the
// tracks; saloon, general store, telegraph office, water tower, windmill, wagon, gas lamps, cacti,
// rocks, near buttes and a mesa skyline.

export const routeName = (id) => ECONOMY.routes.find((r) => r.id === id)?.name ?? `Route ${id}`
export const SIZE_NAME = ['', 'SOLO', 'DUO', 'TRIO']

// Slot colours: free sand, choosing yellow, open GREEN, full gold, leaving white-blue, clearing red.
export const SLOT_COLOR = { free: '#4de3ff', choosing: '#f2c230', open: '#38d15c', full: '#ffb02e', departing: '#9fd8ff', cooldown: '#d8453a' }
// Place a mesh: position [x,y,z], rotation [x,y,z], scale [x,y,z].
function at(m, p, r, s) {
  m.position.set(p[0], p[1], p[2])
  if (r) m.rotation.set(r[0], r[1], r[2])
  if (s) m.scale.set(s[0], s[1], s[2])
  return m
}
const slotLook = (s) => (s.s === 'open' && s.m.length >= s.n ? 'full' : s.s)
const TRAIN_HUES = ['#9e2a22', '#235a85', '#2f6e3c', '#7a4c1a']

// --- the sign over each platform ------------------------------------------------
function makeSign(index) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  const mesh = new Mesh(new PlaneGeometry(6, 3), new MeshBasicMaterial({ map: tex, toneMapped: false }))
  const ctx = canvas.getContext('2d')
  let key = ''
  function draw(look, big, small, color) {
    const k = `${look}|${big}|${small}`
    if (k === key) return
    key = k
    ctx.fillStyle = '#2a1b12'
    ctx.fillRect(0, 0, 512, 256)
    // wood grain
    ctx.globalAlpha = 0.18
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = i % 2 ? '#5a3a22' : '#1a100a'
      ctx.fillRect(0, i * 29, 512, 14)
    }
    ctx.globalAlpha = 1
    ctx.lineWidth = 14
    ctx.strokeStyle = color
    ctx.strokeRect(7, 7, 498, 242)
    for (const [x, y] of [[22, 22], [490, 22], [22, 234], [490, 234]]) {
      ctx.fillStyle = '#d9a441'
      ctx.beginPath()
      ctx.arc(x, y, 6, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.textAlign = 'center'
    ctx.fillStyle = '#d9a441'
    ctx.font = '600 34px Fredoka, "Arial Black", sans-serif'
    ctx.fillText(`PLATFORM ${index + 1}`, 256, 60)
    ctx.fillStyle = color
    ctx.font = '700 76px Fredoka, "Arial Black", sans-serif'
    ctx.fillText(big, 256, 142, 470)
    ctx.fillStyle = '#f1e2b8'
    ctx.font = '500 36px Fredoka, Arial, sans-serif'
    ctx.fillText(small, 256, 208, 470)
    tex.needsUpdate = true
  }
  return { mesh, draw, redraw: () => (key = '') }
}

export function createHubWorld({ scene, layout, quality = 'high', renderer = null }) {
  const low = quality === 'low'
  const high = quality === 'high'
  const root = new Group()
  scene.add(root)
  const rand = mulberry32(2024)

  // --- light and sky -----------------------------------------------------------
  scene.background = new Color('#f0b684')
  scene.fog = new Fog('#f1bd8e', 90, low ? 260 : 360)
  const hemi = new HemisphereLight('#ffe0b8', '#8a5b3c', 1.1)
  scene.add(hemi)
  const sun = new DirectionalLight('#ffbe7a', 2.7)
  sun.position.set(-55, 38, 42)
  sun.target.position.set(0, 0, -8)
  if (!low) {
    sun.castShadow = true
    sun.shadow.mapSize.set(high ? 2048 : 1024, high ? 2048 : 1024)
    const c = sun.shadow.camera
    c.left = -62
    c.right = 62
    c.top = 52
    c.bottom = -52
    c.near = 5
    c.far = 200
    sun.shadow.bias = -0.0005
    sun.shadow.normalBias = 0.03
  }
  scene.add(sun, sun.target)

  const skyMat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sunDir: { value: sun.position.clone().normalize() } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 sunDir;
      void main(){
        float h = clamp(vP.y, -0.1, 1.0);
        vec3 horizon = vec3(1.0, 0.74, 0.5);
        vec3 mid = vec3(0.97, 0.56, 0.4);
        vec3 top = vec3(0.27, 0.4, 0.72);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.16, h));
        c = mix(c, top, smoothstep(0.1, 0.8, h));
        float s = max(dot(normalize(vP), normalize(sunDir)), 0.0);
        c += vec3(1.0, 0.68, 0.32) * pow(s, 7.0) * 0.6 + vec3(1.0, 0.95, 0.82) * pow(s, 260.0) * 2.4;
        // soft cloud streaks
        float band = sin(vP.x * 9.0 + vP.z * 4.0) * sin(vP.z * 7.0 - vP.x * 3.0);
        c = mix(c, vec3(1.0, 0.86, 0.72), smoothstep(0.55, 0.95, band) * smoothstep(0.08, 0.25, h) * (1.0 - smoothstep(0.35, 0.6, h)) * 0.35);
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
  const sky = new Mesh(new SphereGeometry(450, 32, 16), skyMat)
  sky.renderOrder = -10
  scene.add(sky)
  // Image-based light from the same sky, so brass, iron and glass catch the warm horizon.
  if (renderer && !low) {
    try {
      const envScene = new Scene()
      envScene.add(new Mesh(new SphereGeometry(10, 32, 16), skyMat))
      const pm = new PMREMGenerator(renderer)
      scene.environment = pm.fromScene(envScene, 0.02).texture
      scene.environmentIntensity = 0.55
      pm.dispose()
    } catch {
      // no environment light
    }
  }

  // Mesa skyline card far out, and real buttes closer in.
  const mesas = paintMesas(6, 512, 192)
  const mesaTex = new CanvasTexture(mesas.canvas)
  mesaTex.colorSpace = SRGBColorSpace
  mesaTex.wrapS = RepeatWrapping
  mesaTex.repeat.set(2, 1)
  const ring = new Mesh(new CylinderGeometry(380, 380, 80, 48, 1, true), new MeshBasicMaterial({ map: mesaTex, transparent: true, side: BackSide, fog: false, color: '#c27a58', depthWrite: false }))
  ring.position.y = 34
  ring.renderOrder = -9
  scene.add(ring)
  const buttes = new Group()
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + rand() * 0.3
    const r = 170 + rand() * 90
    const m = makeMesa(rand, 14 + rand() * 22, 18 + rand() * 30)
    m.position.x = Math.cos(a) * r
    m.position.z = Math.sin(a) * r
    buttes.add(m)
  }
  root.add(bake(buttes, false))

  // --- ground ------------------------------------------------------------------
  const sand = paintDesertSand(256)
  const sandTex = toTexture(sand.color, { repeat: 90, srgb: true })
  const sandN = toTexture(sand.normal, { repeat: 90 })
  const groundMat = new MeshStandardMaterial({ map: sandTex, normalMap: sandN, normalScale: new Vector2(0.6, 0.6), color: '#e6c49a', roughness: 1 })
  const ground = new Mesh(new PlaneGeometry(900, 900), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  root.add(ground)
  const dirtTex = toTexture(sand.color, { repeat: 12, srgb: true })
  const dirtN = toTexture(sand.normal, { repeat: 12 })
  const plaza = new Mesh(new CircleGeometry(56, 48), new MeshStandardMaterial({ map: dirtTex, normalMap: dirtN, color: '#dfbb8d', roughness: 1, transparent: true, opacity: 0.85 }))
  plaza.rotation.x = -Math.PI / 2
  plaza.position.y = 0.02
  plaza.receiveShadow = true
  root.add(plaza)
  // wagon ruts / footpath from the arch to the platforms
  const path = new Mesh(new PlaneGeometry(7, 38), new MeshStandardMaterial({ map: dirtTex, color: '#c9a274', roughness: 1, transparent: true, opacity: 0.8 }))
  path.rotation.x = -Math.PI / 2
  path.position.set(0, 0.04, 4)
  path.receiveShadow = true
  root.add(path)

  // --- platforms, canopies, tracks, trains, signs ----------------------------------
  const P0 = layout.platforms[0]
  const trackZ = P0.z - P0.hz - 3.5
  const town = new Group() // everything static goes in here, baked once at the end
  const beamFade = toTexture(paintFade('#ffffff', 128), { srgb: true }) // the light column fades out upward
  const platforms = layout.platforms.map((p, i) => {
    const g = new Group()
    g.position.set(p.x, 0, p.z)
    const surface = new MeshStandardMaterial({ map: MAT.deck.map, color: '#f0cfa0', roughness: 0.85, emissive: '#000000' })
    const deck = new Mesh(new BoxGeometry(p.hx * 2, 0.5, p.hz * 2), surface)
    deck.position.y = 0.25
    deck.receiveShadow = true
    deck.castShadow = !low
    g.add(deck)
    // edge trim in the slot colour (tinted by state) and a glowing beam when it is open
    const trimM = new MeshBasicMaterial({ color: SLOT_COLOR.free })
    const trim = new Group()
    for (const sz of [-1, 1]) trim.add(at(new Mesh(new BoxGeometry(p.hx * 2 + 0.3, 0.12, 0.22), trimM), [0, 0.56, sz * (p.hz + 0.05)]))
    for (const sx of [-1, 1]) trim.add(at(new Mesh(new BoxGeometry(0.22, 0.12, p.hz * 2 + 0.3), trimM), [sx * (p.hx + 0.05), 0.56, 0]))
    g.add(bake(trim, false))
    const beamM = new MeshBasicMaterial({ color: SLOT_COLOR.open, map: beamFade, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false })
    const beam = new Mesh(new CylinderGeometry(p.hx * 0.85, p.hx * 0.95, 10, 28, 1, true), beamM)
    beam.position.y = 5.3
    beam.scale.z = p.hz / p.hx
    g.add(beam)
    // "step here" marker for a free platform: a bobbing arrow plus a pulsing floor ring
    const markM = new MeshBasicMaterial({ color: SLOT_COLOR.free, transparent: true, opacity: 0.9, fog: false, depthWrite: false })
    const arrow = new Mesh(new ConeGeometry(0.9, 1.6, 4), markM)
    arrow.rotation.x = Math.PI
    arrow.position.set(0, 3.4, p.hz - 1.5)
    g.add(arrow)
    const ring = new Mesh(new RingGeometry(p.hx * 0.55, p.hx * 0.7, 40), new MeshBasicMaterial({ color: SLOT_COLOR.free, transparent: true, opacity: 0.6, fog: false, depthWrite: false, side: DoubleSide }))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.6
    ring.scale.y = p.hz / p.hx
    g.add(ring)
    // the sign, high on two posts above the canopy
    const sign = makeSign(i)
    sign.mesh.position.set(0, 6.6, -p.hz + 0.45)
    g.add(sign.mesh)
    root.add(g)

    // static dressing for this platform (baked with the town)
    const s = new Group()
    s.position.copy(g.position)
    for (const sx of [-2.7, 2.7]) {
      s.add(at(new Mesh(new BoxGeometry(0.28, 8.2, 0.28), MAT.darkWood), [sx, 4.1, -p.hz + 0.3]))
    }
    s.add(at(new Mesh(new BoxGeometry(6.4, 0.2, 0.3), MAT.darkWood), [0, 8.2, -p.hz + 0.3]))
    const canopy = makeCanopy(p.hx * 2 - 0.2, 4.4, 3.9)
    canopy.position.set(0, 0.5, -p.hz + 2.2)
    s.add(canopy)
    // front steps, safety line at the track edge, benches, luggage
    for (let k = 0; k < 2; k++) s.add(at(new Mesh(new BoxGeometry(3, 0.17, 0.45), MAT.deck), [0, 0.085 + k * 0.17, p.hz + 0.65 - k * 0.42]))
    s.add(at(new Mesh(new BoxGeometry(p.hx * 2 - 0.4, 0.02, 0.18), MAT.cream), [0, 0.51, -p.hz + 0.45]))
    for (const bx of [-2.8, 2.8]) {
      const bench = new Group()
      bench.add(at(new Mesh(new BoxGeometry(2.2, 0.1, 0.55), MAT.wood), [0, 0.95, 0]))
      bench.add(at(new Mesh(new BoxGeometry(2.2, 0.5, 0.08), MAT.wood), [0, 1.3, -0.3]))
      for (const lx of [-0.95, 0.95]) bench.add(at(new Mesh(new BoxGeometry(0.1, 0.45, 0.5), MAT.iron), [lx, 0.72, 0]))
      bench.position.set(bx, 0, -p.hz + 3.4)
      s.add(bench)
    }
    const lr = mulberry32(31 + i)
    for (let k = 0; k < 3; k++) {
      const trunk = new Mesh(new BoxGeometry(0.9, 0.55, 0.55), k % 2 ? MAT.red : MAT.wood)
      trunk.position.set(p.hx - 1 - lr() * 0.6, 0.78 + (k === 2 ? 0.55 : 0), -p.hz + 1.5 + (k === 1 ? 0.7 : 0))
      trunk.rotation.y = lr() * 0.4
      s.add(trunk)
    }
    barrel(s, -p.hx + 0.8, 0.5, -p.hz + 1.2, 0.8)
    town.add(s)
    return { g, surface, trimM, beamM, beam, arrow, ring, markM, sign, look: 'free', train: null }
  })

  // the track along x behind the platforms, with a second line further back
  for (const tz of [trackZ, trackZ - 6]) {
    town.add(at(new Mesh(new BoxGeometry(150, 0.3, 3.8), new MeshStandardMaterial({ color: '#7d6a58', roughness: 1 })), [0, 0.15, tz]))
    for (const dz of [-0.75, 0.75]) {
      town.add(at(new Mesh(new BoxGeometry(150, 0.14, 0.12), MAT.steel), [0, 0.44, tz + dz]))
      town.add(at(new Mesh(new BoxGeometry(150, 0.06, 0.24), MAT.iron), [0, 0.34, tz + dz]))
    }
  }
  const sleeperGeo = new BoxGeometry(0.32, 0.12, 2.5)
  const sleepers = new InstancedMesh(sleeperGeo, MAT.darkWood, 400)
  const tm = new Matrix4()
  let si = 0
  for (const tz of [trackZ, trackZ - 6]) for (let i = 0; i < 200; i++) sleepers.setMatrixAt(si++, tm.makeTranslation(-75 + i * 0.75, 0.32, tz))
  sleepers.receiveShadow = true
  root.add(sleepers)
  // buffer stops at both ends
  for (const ex of [-74, 74]) {
    const bs = new Group()
    bs.add(at(new Mesh(new BoxGeometry(0.6, 1.4, 2.6), MAT.red), [0, 1.0, 0]))
    for (const z of [-0.8, 0.8]) bs.add(at(new Mesh(new CylinderGeometry(0.2, 0.2, 0.5, 10), MAT.steel), [-Math.sign(ex) * 0.5, 1.2, z], [0, 0, Math.PI / 2]))
    bs.position.set(ex, 0, trackZ)
    town.add(bs)
  }

  // one train per platform: loco + tender + coach, baked into one group each (it moves)
  const LOCO_FRONT = 5.5
  platforms.forEach((P, i) => {
    const hue = TRAIN_HUES[i % 4]
    const t = new Group()
    const loco = makeLoco(hue, String(i + 1))
    t.add(loco)
    const tender = makeTender(hue)
    tender.position.x = -6.5
    t.add(tender)
    const coach = makeCoach(hue, 5.0)
    coach.position.x = -11.6
    t.add(coach)
    const baked = bake(t, !low)
    const obj = new Group()
    obj.add(baked)
    const home = layout.platforms[i].x + (LOCO_FRONT - 14.1) / -2 - 0.1 // centre the 19.6 m train on the platform
    obj.position.set(home, 0, trackZ)
    root.add(obj)
    P.train = { obj, home, x: home, arrive: 0, depart: 0, chimney: new Vector3(home + 3.2, 5.0, trackZ) }
  })

  // --- town -------------------------------------------------------------------
  const put = (o, x, z, ry = 0, y = 0) => {
    o.position.set(x, y, z)
    o.rotation.y = ry
    town.add(o)
    return o
  }
  put(makeDepot(), 0, trackZ - 15)
  put(makeWaterTower(), 50, trackZ - 7, Math.PI)
  put(makeSaloon(), -53, 4, Math.PI / 2)
  put(makeStore(), -51, 24, Math.PI / 2 + 0.25)
  put(makeTelegraph(), 52, 6, -Math.PI / 2)
  put(makeStore(), 51, 25, -Math.PI / 2 - 0.25)
  put(makeWagon(), -38, 21, 0.6)
  put(makeArch(), 0, 20)
  const mill = makeWindmill()
  put(mill.tower, -52, trackZ - 8)
  mill.fan.position.add(new Vector3(-52, 0, trackZ - 8))
  root.add(mill.fan)
  // gas lamps around the plaza
  const lampSpots = []
  for (let i = 0; i < 10; i++) {
    const a = Math.PI * (0.05 + (i / 9) * 0.9)
    const x = Math.cos(a) * 34
    const z = Math.sin(a) * 22 + 2
    put(makeLamp(), x, z)
    lampSpots.push({ x, z, r: 0.45 })
  }
  for (const x of [-20, 0, 20]) {
    put(makeLamp(), x, -10.5)
    lampSpots.push({ x, z: -10.5, r: 0.45 })
  }
  // a well in the plaza
  {
    const w = new Group()
    w.add(at(new Mesh(new CylinderGeometry(1.4, 1.5, 1.1, 14), MAT.rock), [0, 0.55, 0]))
    w.add(at(new Mesh(new CylinderGeometry(1.1, 1.1, 0.1, 14), new MeshStandardMaterial({ color: '#203040', roughness: 0.1, metalness: 0.3 })), [0, 0.9, 0]))
    for (const s of [-1, 1]) w.add(at(new Mesh(new BoxGeometry(0.2, 2.6, 0.2), MAT.log), [s * 1.3, 1.6, 0]))
    w.add(at(new Mesh(new CylinderGeometry(0.12, 0.12, 2.8, 8), MAT.log), [0, 2.4, 0], [0, 0, Math.PI / 2]))
    w.add(at(new Mesh(new CylinderGeometry(0.01, 2.2, 1.1, 4), MAT.shingle), [0, 3.4, 0], [0, Math.PI / 4, 0]))
    barrel(w, 0.4, 2.0, 0, 0.35)
    put(w, 16, 6)
  }
  // Wanted board
  {
    const g = new Group()
    g.add(at(new Mesh(new BoxGeometry(4, 2.8, 0.25), MAT.darkWood), [0, 2.4, 0]))
    for (const sx of [-1.8, 1.8]) g.add(at(new Mesh(new BoxGeometry(0.25, 2.2, 0.25), MAT.log), [sx, 1.1, 0]))
    g.add(at(new Mesh(new CylinderGeometry(0.01, 2.6, 0.6, 4), MAT.shingle), [0, 4.0, 0], [0, Math.PI / 4, 0], [1, 1, 0.25]))
    for (let i = 0; i < 4; i++) g.add(at(new Mesh(new BoxGeometry(0.75, 1.0, 0.04), MAT.cream), [-1.38 + i * 0.92, 2.4 + (i % 2) * 0.12, 0.15], [0, 0, (i - 1.5) * 0.05]))
    put(g, -16, 4, 0.3)
  }
  // fences along the plaza's south edge, hay, crates
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const x = side * (10 + i * 5.5)
      const f = new Group()
      for (const px of [-2.75, 2.75]) f.add(at(new Mesh(new BoxGeometry(0.2, 1.4, 0.2), MAT.log), [px, 0.7, 0]))
      for (const y of [0.5, 1.1]) f.add(at(new Mesh(new BoxGeometry(5.5, 0.14, 0.1), MAT.log), [0, y, 0], [0, 0, (rand() - 0.5) * 0.06]))
      put(f, x, 30.5)
    }
  }
  for (const [x, z] of [[-28, 14], [-27, 15.4], [26, 16], [30, 8], [-30, -2]]) {
    const hay = new Mesh(new CylinderGeometry(0.75, 0.75, 1.3, 14), MAT.hay)
    hay.rotation.z = Math.PI / 2
    put(hay, x, z, rand() * 3, 0.75)
  }
  // cacti and bushes around the outskirts
  for (let i = 0; i < 34; i++) {
    const a = rand() * Math.PI * 2
    const r = 62 + rand() * 90
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    if (z < -20 && z > -50 && Math.abs(x) < 80) continue
    put(makeCactus(rand), x, z)
  }
  root.add(bake(town, !low))

  // rocks and dry bushes (instanced: one draw each)
  const rocks = new InstancedMesh(rockGeo(3, 1), MAT.rock, 90)
  const bushes = new InstancedMesh(new IcosahedronGeometry(0.8, 0), MAT.bush, 80)
  const o = new Object3D()
  for (let i = 0; i < 90; i++) {
    const a = rand() * Math.PI * 2
    const r = 50 + rand() * 120
    o.position.set(Math.cos(a) * r, 0, Math.sin(a) * r)
    if (o.position.z < -18 && o.position.z > -48 && Math.abs(o.position.x) < 80) o.position.z -= 40
    const s = 0.4 + rand() * rand() * 3
    o.scale.set(s, s, s)
    o.rotation.set(0, rand() * 6, 0)
    o.updateMatrix()
    rocks.setMatrixAt(i, o.matrix)
  }
  for (let i = 0; i < 80; i++) {
    const a = rand() * Math.PI * 2
    const r = 38 + rand() * 100
    o.position.set(Math.cos(a) * r, 0.3, Math.sin(a) * r)
    if (o.position.z < -14 && o.position.z > -48 && Math.abs(o.position.x) < 80) o.position.z += 70
    const s = 0.5 + rand() * 0.7
    o.scale.set(s, s * 0.7, s)
    o.rotation.set(rand(), rand() * 6, 0)
    o.updateMatrix()
    bushes.setMatrixAt(i, o.matrix)
  }
  rocks.castShadow = bushes.castShadow = !low
  rocks.receiveShadow = true
  root.add(rocks, bushes)

  // Colliders the player walks around (circles): the wagon, the well, the board, lamps, arch posts.
  const colliders = [
    { x: -38, z: 21, r: 2.6 },
    { x: 16, z: 6, r: 1.8 },
    { x: -16, z: 4, r: 1.6 },
    { x: -5, z: 20, r: 0.6 },
    { x: 5, z: 20, r: 0.6 },
    ...lampSpots,
  ]

  // --- steam + tumbleweeds + dust ------------------------------------------------
  const PUFFS = low ? 28 : 64
  const puffGeo = new BufferGeometry()
  const puffPos = new Float32Array(PUFFS * 3)
  puffGeo.setAttribute('position', new BufferAttribute(puffPos, 3))
  const puffMat = new PointsMaterial({ map: toTexture(paintSoftDot(64), { srgb: true }), size: 2.6, transparent: true, opacity: 0.5, depthWrite: false, color: '#fff6e8', sizeAttenuation: true })
  const puffs = new Points(puffGeo, puffMat)
  puffs.frustumCulled = false
  scene.add(puffs)
  const puffAge = new Float32Array(PUFFS).map((_, i) => (i / PUFFS) * 3)
  const puffSrc = new Uint8Array(PUFFS).map((_, i) => i % 4)

  const weeds = []
  const weedGeo = new IcosahedronGeometry(0.6, 1)
  for (let i = 0; i < (low ? 0 : 4); i++) {
    const w = new Mesh(weedGeo, new MeshStandardMaterial({ color: '#9a7d4c', roughness: 1, wireframe: true }))
    w.userData = { x: -60 + i * 35, z: 10 + i * 6, speed: 2.5 + i * 0.8 }
    w.castShadow = !low
    scene.add(w)
    weeds.push(w)
  }

  // --- per-frame ---------------------------------------------------------------
  const mmss = (ms) => {
    const t = Math.ceil(ms / 1000)
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
  }
  const tmpC = new Color()

  function setSlots(slots, slotsAt, nameOf, now = performance.now()) {
    slots.forEach((s, i) => {
      const P = platforms[i]
      if (!P) return
      const look = slotLook(s)
      const color = SLOT_COLOR[look]
      let big = 'FREE'
      let small = 'Step on to start a crew'
      const left = Math.max(0, s.d - (now - slotsAt))
      if (look === 'choosing') (big = 'CHOOSING'), (small = nameOf(s.l) === 'You' ? 'You are picking...' : `${nameOf(s.l)} is picking...`)
      else if (look === 'open') (big = `${SIZE_NAME[s.n]} ${s.m.length}/${s.n}`), (small = `${routeName(s.r)}  ${mmss(left)}`)
      else if (look === 'full') (big = 'ALL ABOARD'), (small = `${routeName(s.r)}  ${mmss(left)}`)
      else if (look === 'departing') (big = 'DEPARTING'), (small = 'Whistle blowing!')
      else if (look === 'cooldown') (big = 'CLEARING'), (small = 'Next train soon')
      P.sign.draw(look, big, small, color)
      if (P.look !== look) {
        P.look = look
        tmpC.set(color)
        P.trimM.color.copy(tmpC)
        P.surface.emissive.copy(tmpC).multiplyScalar(look === 'free' ? 0.22 : look === 'open' || look === 'full' ? 0.3 : 0.15)
        P.beamM.color.copy(tmpC)
      }
      P.beamTarget = look === 'open' || look === 'full' ? 0.32 : look === 'free' ? 0.26 : look === 'choosing' ? 0.09 : 0
      P.leaving = look === 'departing'
      P.gone = look === 'cooldown'
    })
  }

  const rnd = Math.random
  function update(dt, t) {
    // trains: depart on 'departing', vanish while clearing, roll back in when free
    for (const P of platforms) {
      const T = P.train
      P.beamM.opacity += ((P.beamTarget ?? 0) * (0.85 + 0.15 * Math.sin(t * 3)) - P.beamM.opacity) * Math.min(1, dt * 6)
      P.beam.visible = P.beamM.opacity > 0.01
      const isFree = P.look === 'free'
      P.arrow.visible = P.ring.visible = isFree
      if (isFree) {
        P.arrow.position.y = 3.4 + Math.sin(t * 4) * 0.45
        const k = (t * 0.9 + P.g.position.x * 0.05) % 1
        P.ring.scale.set(0.7 + k * 0.5, (0.7 + k * 0.5) * (P.g.children[0].geometry.parameters.depth / P.g.children[0].geometry.parameters.width), 1)
        P.ring.material.opacity = 0.7 * (1 - k)
      }
      if (P.leaving) {
        T.depart += dt
        T.x = T.home + 4.5 * T.depart * T.depart
        T.obj.position.y = Math.sin(t * 40) * 0.012
      } else if (P.gone) {
        T.depart = 0
        T.x = T.home + 300
        T.arrive = 3.2
      } else if (T.arrive > 0) {
        T.arrive = Math.max(0, T.arrive - dt)
        const k = T.arrive / 3.2
        T.x = T.home - 80 * k * k
        T.obj.position.y = 0
      } else {
        T.x = T.home
        T.obj.position.y = 0
      }
      T.obj.position.x = T.x
      T.obj.visible = Math.abs(T.x - T.home) < 120
      T.chimney.x = T.x + 3.2
    }
    // steam: idle puffs, a lot more while leaving
    for (let i = 0; i < PUFFS; i++) {
      puffAge[i] += dt * (platforms[puffSrc[i]].leaving ? 2.2 : 1)
      const T = platforms[puffSrc[i]].train
      if (puffAge[i] > 3 || !T.obj.visible) {
        puffAge[i] = rnd() * 0.2
        puffPos[i * 3] = T.chimney.x + (rnd() - 0.5) * 0.3
        puffPos[i * 3 + 1] = T.obj.visible ? T.chimney.y : -50
        puffPos[i * 3 + 2] = T.chimney.z + (rnd() - 0.5) * 0.3
      } else {
        puffPos[i * 3] += dt * (0.4 + puffAge[i] * 0.3)
        puffPos[i * 3 + 1] += dt * (1.8 - puffAge[i] * 0.3)
        puffPos[i * 3 + 2] += dt * 0.2
      }
    }
    puffGeo.attributes.position.needsUpdate = true
    mill.fan.rotation.x += dt * 1.6
    for (const w of weeds) {
      const u = w.userData
      u.x += u.speed * dt
      if (u.x > 80) u.x = -80
      w.position.set(u.x, 0.6 + Math.abs(Math.sin(t * 3 + u.z)) * 0.45, u.z)
      w.rotation.z -= dt * u.speed * 1.6
    }
  }

  return { root, platforms, colliders, setSlots, update, sun, trackZ }
}
