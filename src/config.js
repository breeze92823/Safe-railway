// Every tunable constant lives here; the rest of src/ holds no theme values.

// --- Identity -------------------------------------------------------------
export const GAME_SLUG = 'totally-safe-railway-co' // slug registered on bloxity.io (the backend's GAME_SLUG in src/boxity.ts must match)
export const GAME_TITLE = 'Iron Frontier Railway'

// Forces the Bloxity SDK and avatar CDN to be treated as unavailable (see .env.example).
export const DEV_MODE = import.meta.env.VITE_DEV_MODE === 'true'

// --- World (metres: +X east, +Z south, +Y up) -------------------------------
export const GROUND_Y = 0
// Fallback spawn only; the real spawn is beside the train (TRAIN.spawn).
export const SPAWN = { x: 0, y: 0.05, z: 8 }
export const SPAWN_FACING = Math.PI // yaw the character faces on spawn (PI = toward -Z)

// Floating origin (origin.js): once the train is this far from the render origin,
// everything shifts back so coordinates stay small (float32 precision).
export const ORIGIN = { rebaseDistance: 900 }

// --- Track (track.js) ------------------------------------------------------------
// The line is an endless curve by arc length s. Its heading is a sum of sines, so it
// wanders gently but always makes progress (|heading| < 90 deg from -Z).
export const TRACK = {
  seed: 1881,
  sampleSpacing: 2, // m between path samples
  ahead: 1800, // m of path generated ahead of the train
  keep: 16384, // samples kept in the ring buffer (x spacing = 32 km)
  // heading(s) = sum amp * sin(s / length + phase): radius never below ~350 m
  curves: [
    { amp: 0.55, length: 520, phase: 0.3 },
    { amp: 0.22, length: 190, phase: 1.7 },
    { amp: 0.08, length: 75, phase: 4.1 },
  ],
  gauge: 1.5, // m between rail centres
  railTop: 0.62, // m above the bed: wheels roll here
  ballastTop: 0.42,
  ballastTopWidth: 3.2,
  ballastBaseWidth: 5.2,
  sleeperSpacing: 0.7,
  sleeper: { length: 2.6, width: 0.24, height: 0.12 },
  rail: { head: 0.08, height: 0.1 },
  jointSpacing: 12, // m between rail joints (the clickety-clack)
  pieceLength: 160, // m per streamed track mesh
  viewAhead: 900, // m of track meshes kept ahead of the train / around the player
  colliderRange: 120, // m from the player that the ballast gets colliders
  pole: { spacing: 48, offset: 5.2, height: 6.2 }, // telegraph poles beside the line
  colors: { ballast: '#7a6656', ballastDark: '#5a4a3e', sleeper: '#5a3d26', rail: '#8d939b', pole: '#6b4a2c', wire: '#2a2420' },
  // Gentle grades: raw(s) = sum amp * sin(s / length + phase), then terraced in
  // steps of `step` m so climbs alternate with long level stretches. Max grade
  // about 1.6 %, height within about +-9 m. The first `ramp` m from the start are eased in.
  grades: {
    waves: [
      { amp: 6, length: 1500, phase: 0.6 },
      { amp: 2.6, length: 640, phase: 2.2 },
    ],
    step: 3.2,
    ramp: 1500,
  },
}

// --- Desert terrain (terrain.js) ----------------------------------------------------
export const TERRAIN = {
  seed: 77,
  chunkSize: 192, // m per square chunk
  segments: 32, // grid cells per chunk side (6 m)
  lod: [110, 300], // m from the player to a chunk's edge: full grid inside, half beyond, quarter past the second
  dunes: [
    // heights in m: broad swells, then dunes, then ripples
    { scale: 520, amp: 9 },
    { scale: 160, amp: 3.2 },
    { scale: 46, amp: 0.7 },
  ],
  bedFlat: 6, // m either side of the track that stays flat
  bedBlend: 34, // m over which the dunes rise back
  colliderChunks: 1, // chunk rings around the player with heightfield colliders
  tile: 14, // m per sand texture tile
  colors: { low: '#c98d55', high: '#e3b47c', rock: '#a8613c', bed: '#b98a5e' },
}

// Scenery scattered per chunk (instanced); counts are per chunk at density 1.
export const SCENERY = {
  saguaro: { count: 7, collider: 0.4 },
  barrel: { count: 10 },
  rock: { count: 9, collider: true },
  scrub: { count: 26 },
  clearTrack: 9, // m from the track kept clear of scenery
  nearFraction: 0.45, // barrel cacti and scrub only within this share of the view distance
  mesas: { count: 16, radius: 820, height: [55, 120], width: [140, 320], tint: '#f0d2c0', nightTint: '#120e1c' },
  colors: { cactus: '#4d7a3a', cactusDark: '#36592a', rock: '#9c5a3a', rockLight: '#c07a4e', scrub: '#8a7a45', mesaNear: '#b8673f', mesaFar: '#d19a77' },
}

// --- Route 2: Red Rock Canyon (world/) -------------------------------------------------------
// The world is one endless track; a route is a *zone* that starts at an arc length (world/zones.js).
// Inside a canyon zone the terrain grows narrow rock walls beside the track and a river runs
// beside it, crossing under the line once at the bridge. Everything is a function of the track's
// arc length, so chunks rebuild the same way every time.
export const CANYON = {
  start: 150, // m ahead of the train where the new route's zone begins
  ramp: 380, // m over which the walls rise (from flat desert) at the start of the zone
  reach: 150, // m from the track searched for walls (the desert only looks BLEND_END)
  halfWidth: 44, // m from the track to the foot of the walls
  wobble: 0.32, // share the corridor breathes in and out along the line
  wallRise: 17, // m over which a wall steepens
  height: [52, 82], // m of wall above the ledge
  terrace: 3.6, // m: strata steps on the cliffs
  floorDune: 0.3, // the desert dunes' strength on the canyon floor
  river: {
    offset: 26, // m to the side of the track before and after the bridge
    swing: 72, // m of track the river takes to cross from one side to the other
    meander: 3.5, // m of wander
    meanderLen: 64,
    depth: 6.8, // m the channel is cut below the ledge
    floor: 4, // m half-width of the flat channel bed
    bank: 10, // m the banks slope over
    waterDrop: 5.3, // m the water sits below the track
    halfWidth: 7.5, // m half-width of the water ribbon
    bridgeAt: 3650, // m from the zone start to the crossing (between the stations)
    window: 560, // m of river drawn either side of the train
    step: 8,
  },
  bridge: { half: 40, deck: 4.6, girder: 1.5, pier: 10, piers: 7 },
  colors: {
    floor: '#c98a5a',
    floorHigh: '#dba274',
    wet: '#8a6247',
    strata: ['#a8472a', '#c4623a', '#d98452', '#e4a870', '#b5532f', '#cf7a48', '#8f3b24'],
    shade: '#5a2a1e', // the wall's foot (ambient occlusion by colour)
  },
  sky: { zenith: '#3b78b8', horizon: '#eab68a', sunColor: '#ffe2bd', hemiGround: '#b8643e', sunElevation: 52 },
  night: { horizon: '#46304e' },
}

// --- Routes 3-6: themed worlds (Phase 16a, world/themePack.js + terrain.js + zones.js) ----------------
// One pack module serves all four themes; each theme is data: how the ground is shaped and coloured
// (terrain.js `shapeTheme`), the sky, the scenery kinds (instanced, one draw each) and a ring of far
// silhouettes (one draw). A zone starts `start` m ahead and eases in over `ramp` m, like the canyon.
// Bridge speed limits and tunnels (Phase 16b, shared/features.js: the room and the solo game run the SAME rules).
// The gang boss (Phase 16c, shared/boss.js: the room and the solo game run the SAME rules). A named gang, an armoured horse and
// three phases: escorts (the boss stays behind them), the duel (only the rider takes damage: the horse is armoured), the finish
// (a rope or a shove from a HUMAN lands the last point). The room owns hp, phase and every dollar; clients own who and where.
export const BOSS = {
  chance: { 5: 0.3, 6: 0.4 }, // per run, rolled once; Routes 3-4 never have one
  minRun: 90, // s of running before it may begin
  hp: { 5: 30, 6: 40 }, // points (a revolver hit 1, a rifle hit 2)
  escorts: { 5: 4, 6: 5 },
  length: 120, // s: the gang rides off after this long
  hitRate: 6, // hits a second one seat can land (the weapons' own rates are lower: this is only a cap)
  phases: [1, 0.66, 0.33], // hp share at which phase 1, 2, 3 begin
  bounty: { 5: 700, 6: 1100 }, // $ for the crew when he goes down (money only)
  robCap: 150, // $: what an escape can take from the cash box at most
  robShare: [0.12, 0.2],
  names: ['The Cinder Kings', 'The Black Hollow Gang', 'The Ash Creek Riders', 'The Widowmakers'],
  bosses: ['Big Jack Calloway', 'Red Hannah Vane', 'Tom Ironside', 'Silas "Hush" Boone'],
}
// Run modifiers rolled from the run's serial (the SAME roll on every screen and in the room, shared/features.js applyRun):
// a damaged bridge (Route 4, 6: the limit drops for the crossing) and a gold shipment (Routes 5-6: attacks come twice as often and a
// cargo payment is made at the end of the line if the last car is still attached). Money only.
export const RUNMODS = {
  damaged: { chance: { 4: 0.3, 6: 0.2 }, speed: 5.5 }, // m/s on the limited span
  gold: { chance: { 5: 0.25, 6: 0.3 }, pay: { 5: 600, 6: 900 }, attacksX: 2, attacksMax: 6 },
}
// The rival train (Phase 16d, a hazard kind in shared/hazards.js): a race on a parallel track to a line 150 m before the stop mark.
// The rival runs at a fixed pace whatever the crew size, so the race is the engineer's.
export const RIVAL = {
  pace: [13.2, 14.8], // m/s: its cruise speed, rolled per race
  ramp: 4, // s to reach it
  gap: 40, // m ahead of the train's front when it appears
  line: 150, // m before the stop mark
  side: 7, // m beside the line
  win: { 5: 120, 6: 200 }, // $ for the crew
  lose: { 5: 40, 6: 70 }, // $ from the cash box
  maxStart: 1500, // m to the stop mark: a longer race would drag on
  endAfter: 7, // s after the line before it is gone
}
export const FEATURES = {
  warn: 3, // s of warning bell before a portal (the player's speed decides the distance)
  portalMin: 24, // m: the bell never rings closer than this
  lintel: 5.0, // m above the rail: the portal beam. A standing player on a roof is 5.4 m tall at the head, ducking 4.75
  avoid: 130, // m of clear line either side of a tunnel or limit zone: no station, no attack start, no hazard start
  roofTop: 3.6, // m: the roof walk surface above the rail tops
  limit: { sign: 420, over: 0.6, perSec: 3, cap: 45, grace: 1.2 }, // sign distance (m); m/s over before it counts; $ per second over; the most one crossing costs; s of grace after entering
  mound: { height: 7.5, width: 40, taper: 30 }, // the hill over a tunnel (terrain.js)
}
export const THEMES = {
  start: 150,
  ramp: 380,
  reach: 210, // m from the track the terrain looks for the line (relief grows with the distance up to here)
  hills: {
    // Silver Hills: rolling green-grey hills, pines, spoil heaps and headframes of old mines.
    relief: { amp: 20, scale: 120, clear: 34, rise: 90 },
    ground: { low: '#62894a', high: '#a2a35e', rock: '#7a7468', bed: '#7a6b58', tint: '#8aa352' }, // Phase 17c: greener meadow with lighter patches (it read tan)
    sky: { zenith: '#4a82b8', horizon: '#d8c8a8', sunColor: '#fff0d4', hemiGround: '#8a7a5a', sunElevation: 50 },
    night: { horizon: '#2c3248' },
    kinds: { pine: 10, rock: 6, scrub: 14, spoil: 2, headframe: 1 },
    colors: { pine: ['#2f5a3a', '#3a6a40', '#27503a'], rock: ['#8a8a86', '#a09a90', '#76726c'], scrub: ['#7a8248', '#8f9456', '#6b7240'], spoil: ['#8c8a86', '#a8a49c'], headframe: ['#6b4a30'] },
    ring: { count: 16, radius: 780, height: [70, 170], width: [200, 420], color: '#6f8070', tint: '#c9d2d6', nightTint: '#10141f' },
    tunnels: [{ at: 700, len: 160 }, { at: 2500, len: 260 }, { at: 4300, len: 200 }, { at: 5600, len: 140 }], // m from the zone start
  },
  trestle: {
    // High Trestle Line: pine ridges and a gorge the line crosses on a 60 m trestle.
    relief: { amp: 16, scale: 150, clear: 30, rise: 80 },
    ground: { low: '#5f8048', high: '#98905e', rock: '#7d7468', bed: '#7a6b58', tint: '#7d9a50' },
    sky: { zenith: '#3f7cc0', horizon: '#c9d6d0', sunColor: '#fff4dc', hemiGround: '#6c7a58', sunElevation: 56 },
    night: { horizon: '#27304a' },
    kinds: { pine: 14, rock: 5, scrub: 12 },
    colors: { pine: ['#2a5236', '#356440', '#234a30'], rock: ['#85807a', '#a09a8c', '#6e6a62'], scrub: ['#74804a', '#8a9458', '#646e3c'] },
    ring: { count: 16, radius: 800, height: [90, 200], width: [220, 460], color: '#62786e', tint: '#cbd8dc', nightTint: '#0f1520' },
    limit: { at: 3300, half: 74, speed: 9 }, // the trestle: the bridge speed limit (m/s) holds between at-half and at+half
    gorge: { at: 3300, half: 74, depth: 60, reach: 150, trestle: { half: 74, bents: 9, deck: 4.4 } }, // m from the zone start; trestle half-length; depth below the rail
  },
  pass: {
    // Thunder Pass: high ridges, snow above the tree line, a cold sky.
    relief: { amp: 46, scale: 170, clear: 30, rise: 70 },
    ground: { low: '#c9d2d8', high: '#f1f5f8', rock: '#6c7078', bed: '#8e8a86', tint: '#a9b8c4' },
    sky: { zenith: '#5a7fa8', horizon: '#d6dde6', sunColor: '#fff6ea', hemiGround: '#9aa4b0', sunElevation: 38 },
    night: { horizon: '#2a3250' },
    kinds: { pine: 10, rock: 8, scrub: 6 },
    colors: { pine: ['#2b4e45', '#37604f', '#d8e4e6'], rock: ['#7a7e86', '#9aa0a8', '#eaf0f4'], scrub: ['#8a9a9a', '#b9c6c8', '#d6e0e2'] },
    ring: { count: 18, radius: 820, height: [130, 280], width: [260, 520], color: '#aebdca', tint: '#e8eef4', nightTint: '#141a2a' },
    tunnels: [{ at: 900, len: 200 }, { at: 3400, len: 320 }, { at: 6200, len: 240 }, { at: 8400, len: 180 }],
  },
  coast: {
    // Gold Coast Express: orchards and palms, then the sea on the right-hand side.
    relief: { amp: 8, scale: 150, clear: 30, rise: 80 },
    ground: { low: '#86a64a', high: '#c8b878', rock: '#9a9078', bed: '#8a7a60', tint: '#6f9a3e' },
    sky: { zenith: '#2f86d0', horizon: '#f2d8a8', sunColor: '#fff0cc', hemiGround: '#a89868', sunElevation: 54 },
    night: { horizon: '#3a2c4e' },
    kinds: { palm: 8, rock: 4, scrub: 16, orchard: 5 },
    colors: { palm: ['#3f7f3a', '#4f9444', '#357034'], rock: ['#b0a48c', '#c8bc9c', '#968a74'], scrub: ['#7a9448', '#8fa856', '#6c8440'], orchard: ['#4a7f3a', '#5f9444', '#3d6c30'] },
    ring: { count: 14, radius: 840, height: [50, 120], width: [260, 520], color: '#7da0a0', tint: '#d4e2e4', nightTint: '#141828' },
    tunnels: [{ at: 4600, len: 180 }, { at: 9800, len: 220 }],
    limit: { at: 7400, half: 60, speed: 11 }, // the harbour causeway
    sea: { edge: 46, shelf: 34, drop: 7, level: 5, color: '#2b86b8', colorNight: '#101c34' }, // m: lat the shore starts, its slope, depth below the bed, water below the bed, colours
  },
}
export const SCENERY_CANYON = {
  spire: { count: 6 }, // hoodoos at the foot of the walls
  boulder: { count: 8, collider: true },
  juniper: { count: 10 }, // dark little trees on the ledge
  scrub: { count: 20 },
  clearTrack: 8,
  nearFraction: 0.45,
  ring: { count: 14, radius: 760, height: [90, 190], width: [160, 380], tint: '#e8b9a0', nightTint: '#140e1e' },
  colors: { spire: ['#b5532f', '#c9693a', '#a84a2c'], boulder: ['#a8523a', '#c07a4e', '#8f4630'], juniper: ['#3d5a3a', '#2f4a2f', '#506a3e'], scrub: ['#8a7a45', '#a08f58', '#7a6a3c'] },
}

// --- Train (train/) -----------------------------------------------------------------
export const TRAIN = {
  maxSpeed: 26, // m/s hard cap (sound and music scale to it)
  startS: 0, // arc length of the engine at boot
  coupling: 1.0, // m gap between car ends
  slack: 0.18, // m each coupler stretches or bunches under acceleration
  slackEase: 3, // 1/s
  driverRadius: 0.86,
  truckWheelRadius: 0.46,
  chuffsPerTurn: 4,
  sway: { curve: 0.035, joint: 0.006, wobble: 0.004, ease: 4 }, // radians
  bounce: 0.025, // m the body dips at a rail joint
  spawn: { ahead: 30, side: 9 }, // the player appears this far ahead of the engine, beside the line
  shove: { speed: 9, lift: 5 }, // m/s a car flings the player it runs into
  // Cab layout in engine car space (origin on the rail tops at the car centre, -Z = forward).
  cab: {
    z: 3.55, // cab centre
    depth: 2.5,
    floor: 1.65, // floor top
    backhead: 2.45, // z of the boiler back plate (the controls are on it)
    step: { z: 4.45 }, // cab steps either side
    zone: { x: 1.4, zMin: 2.3, zMax: 4.95 }, // standing here (on the floor) puts the player at the controls
    door: { y: 0.57, width: 0.6, height: 0.5 },
    gauge: { x: 0.24, y: 1.56, radius: 0.15 }, // twin gauges on the backhead: steam at +x, brake at -x
    interiorLod: { show: 30, hide: 34 }, // m from the cab: the detailed interior is drawn only this close (hysteresis)
    throttle: { x: 0.62, y: 0.98, length: 0.5, closed: 0.15, open: 1.25, reverse: -0.25 }, // lever angle about X (radians)
    brake: { x: 0.98, z: 3.15, length: 1.05, released: -0.4, applied: 0.45 },
    whistle: { x: 0.32, z: 2.95 },
    valve: { x: -0.62, y: 0.95, radius: 0.13 },
    coalGate: { x: -0.3, y: 0.6, z: 6.0 }, // where the shovel scoops (tender coal, above the floor)
    walkSpeed: 2.2, // m/s walking in the cab (3.2 with sprint); the rest of the train uses RIDE
    needle: { stiffness: 70, damping: 7, chuff: 0.12, clack: 0.06, rattleHot: 0.02, rattleRed: 0.05 },
  },
  colors: {
    iron: '#2e3740',
    black: '#17181a',
    red: '#a3261c',
    brass: '#d6a33c',
    wood: '#7a3d22',
    coach: '#2f5a3c',
    trim: '#e0b04a',
    roof: '#3b3532',
    coal: '#1b1a1a',
    glass: '#1f2a33',
    lamp: '#fff0b0',
  },
}

// Steam engine physics (train/engine.js). Pressure p is 0..1 (gauge fraction).
export const BOILER = {
  // Zones: [name, upper bound]; burst at 1.0.
  zones: { cold: 0.2, low: 0.45, green: 0.75, hot: 0.9 },
  start: { pressure: 0.5, fire: 0.45, heat: 0.7, water: 0.85, tank: 1, coal: 16 }, // coal = the tender, in shovels: Phase 9 sizes it to ~1.3 Route 1 legs (steady cruising burns ~10 shovels/km, scripts/coal-measure.mjs)
  // Fire: coal in the box (0..1) heats the boiler; heat (0..1) eases toward it.
  shovel: { coal: 0.11, cleanCoal: 0.15, delay: 1.5, catchTime: 1.2, windUp: 0.25, window: [0.55, 0.85], maxHold: 1.6, tenderUse: 1 },
  fireToHeat: 1.6, // heat target = fire * this, capped at 1
  heatEase: 3.5, // s
  burn: 0.01, // fire used per s at heat 1 (x2 when hot)
  hotBurn: 2,
  heatGain: 0.034, // pressure per s at full heat
  idleLoss: 0.004, // pressure per s always lost
  steamUse: 0.024, // pressure per s at full throttle at speed
  doorLoss: 0.016, // pressure per s while the firebox door is open (scaled by heat)
  doorCool: 0.5, // heat target multiplier while the door is open
  // Feeding the fire is free: the open door only costs pressure (doorLoss) and heat (doorCool) when the needle is above the
  // green (venting the red still works) or when it is left open doorGrace s with no shovel landing.
  doorGrace: 6,
  safetyVent: 0.006, // pressure per s the safety valve lets off in the red
  // Water: boiler level 0..1 falls with steam use; the injector (water valve) refills it from the tank.
  waterUse: 0.007, // boiler level per s at full steam use
  injectorRate: 0.045, // boiler level per s with the valve open
  injectorCool: 0.01, // pressure per s the cold feed water costs
  tankPerBoiler: 0.16, // tank fraction used per boiler level injected
  lowWater: 0.3, // below this the boiler overheats faster
  lowWaterGain: 1.6, // heat gain multiplier when low
  warning: 5, // s in the red before the boiler bursts
  greenBonus: 0.1, // bonus distance per m run in the green
  // Burst and the patch minigame.
  patch: { time: 20, seams: 5, hits: 3, recoverPressure: 0.3, recoverFire: 0.25 },
  // Nobody in the cab (a lone player off fighting or checking papers): the levers stay where they were, the fire burns slower and the
  // safety valve holds the pressure under the red, so an empty cab coasts and slows but never bursts. Back in the cab, it is all yours.
  hold: { burn: 0.5, cap: 0.86, vent: 0.08 }, // x fire burn; pressure the valve holds it under; pressure/s it lets off above that
  // A crew run where nobody is connected (the lone player dropped): throttle shut, the brake eased on to this, the train waits stopped.
  unmanned: { brake: 0.45 },
}
export const ENGINE = {
  // Pulling: accel = throttle * pull(pressure) * min(maxAccel, power / speed).
  maxAccel: 0.6, // m/s^2
  power: 8.4, // m/s^3
  // pull(p) through these points (zones: cold crawls, green full, hot faster).
  pull: [[0, 0], [0.2, 0.08], [0.45, 0.55], [0.6, 0.9], [0.75, 1.0], [0.9, 1.25], [1, 1.3]],
  reverseSpeed: 5, // m/s cap backing up
  reversePull: 0.8, // share of forward pull in the reverse notch
  rolling: 0.02, // m/s^2 rolling resistance
  drag: 0.00082, // m/s^2 per (m/s)^2
  gravity: 9.8, // grade term: g * grade
  brake: 1.7, // m/s^2 at full brake force
  brakeLag: 1.1, // s the brake force takes to follow the lever
  leverRate: { throttle: 0.9, brake: 0.75 }, // lever travel per s while a key is held
  leverEase: 6, // 1/s the visible lever follows its target (weight)
  stopSpeed: 0.05, // m/s counted as stopped
}

// --- Stations (station/) ------------------------------------------------------------
// Station space: u = m along the line from the stop mark (+ = ahead, the way the
// train runs), v = m across it (+ = left, the platform side; the water tower and
// the telegraph poles are on the right, v < 0), y = m above the rail bed.
// The stop mark is where the cab centre should come to rest: then the tender's
// water hatch is under the tower spout and both coaches face the platform.
export const STATION = {
  first: 650, // m ahead of the start to the first stop mark
  spacing: 1200, // m between stations; the current route's `spacing` overrides it (routes.js)
  flatSearch: 1500, // m searched forward for level track
  devAhead: 320, // m ahead the dev key (L) puts the next station
  drawRange: 700, // m from the train within which a station is drawn
  window: 4, // m either side of the stop mark: stopping the cab in here is a Smooth Stop
  stopSpeed: 0.05, // m/s counted as standing still
  boardWindow: 7, // m: stopped this close to the mark, every coach step is at the platform
  platform: { u0: -47, u1: -3, v0: 1.8, v1: 5.4, top: 0.45 },
  building: { u0: -30, u1: -19, v0: 5.4, v1: 9.2, wall: 3.3, door: -24.5, roof: 4.7 },
  porch: { v: 3.1, height: 2.9 }, // porch roof over the platform in front of the building
  benches: [-41, -36.5, -28.2, -20.8, -13, -8.5], // u of each bench (backs to the building side)
  benchV: 4.85,
  lamps: [-45, -33, -16, -5], // u of the lamp posts (at benchV + 0.3)
  posts: { v: -2.2 }, // striped Smooth Stop posts at u = +-window, right of the line
  // Water tower, right of the line beside the tender's hatch.
  tower: { v: -4.4, legs: 4.4, tankR: 1.75, tankH: 2.7, pivot: { v: -2.75, y: 6.1 }, arm: 3.45, reach: 1.8 },
  hatch: { x: 0.6, y: 3.04, z: 2.3 }, // the tender's water hatch in tender car space (models.js)
  music: { approach: 170, leave: 30, slow: 14 }, // station layer: within approach m and under slow m/s; off once the cab is leave m past the mark
  murmur: { range: 45 }, // m the crowd murmur carries
  names: ['Dry Creek', 'Coyote Wells', 'Red Mesa', 'Tumbleweed', 'Gila Bend', 'Sundown', 'Copper Flats', 'Rattlesnake Gap', 'Dusty Fork', 'Lone Pine'],
  colors: {
    plank: '#8c6643',
    plankDark: '#6e4e33',
    edge: '#d8b66e',
    wall: '#a87e4e',
    wallDark: '#8f6a40',
    trim: '#efe2c4',
    roof: '#5c3a2a',
    roofDark: '#46291d',
    door: '#2a1a12',
    window: '#2b3540',
    bench: '#7a4a2a',
    iron: '#2f2a26',
    lampGlass: '#ffd796',
    sign: '#3a2415',
    signText: '#f3e2b8',
    crate: '#a87b4a',
    barrel: '#6d4428',
    hoop: '#3a3430',
    tank: '#7b5638',
    tankBand: '#33302c',
    leg: '#6b4c33',
    postA: '#c8322a',
    postB: '#f2ece0',
    can: '#9aa3a8',
  },
}

// Water tower (station/tower.js): pull the spout chain to fill the tender.
export const WATER = {
  reach: 1.9, // m (horizontal) from the player to the chain that can grab it
  pullTime: 0.55, // s the spout takes to swing down (and up again when let go)
  fillRate: 0.11, // tank fraction per s while water runs into the hatch
  hitWindow: 9, // m along the line the hatch may be off the tower and still take water (a bit past STATION.boardWindow: no exact stop needed)
  armReach: 2.6, // m along the line the arm itself swings; further off it hangs at its limit and the water still goes in
  stream: { radius: 0.13, scroll: 3.2 }, // falling water look
  spray: { high: 34, low: 9 }, // splash droplets per s by preset (High / Low)
  wet: { dry: 9 }, // s the wet patch on the tender takes to dry (High and Medium)
  // Water by hand: when the train is not under the spout, hold E at the tower's chain to fill a bucket, carry it to the tender hatch and hold E to pour.
  bucket: { fillTime: 1.3, pourTime: 1.5, tank: 0.25, hatchReach: 2.6 }, // s to fill, s to pour, tank fraction one bucket gives, m from the hatch you can pour
}

// Passengers (passengers/): a pooled crowd drawn with five instanced meshes.
export const PASSENGERS = {
  max: 48, // pooled passengers in the whole game
  startSeated: 6,
  waiting: [4, 8], // honest passengers per station (its outlaws come on top)
  alight: [1, 4], // leaving at each stop (when that many are aboard)
  walkSpeed: [1.15, 1.45], // m/s
  turnRate: 7, // 1/s heading eases toward the way they walk
  queueGap: 0.8, // m between people queueing at a door
  climbTime: 1.6, // s from the platform up the step to the coach end platform
  sitTime: 0.9, // s to sit down or stand up
  boardGap: 0.4, // s between two passengers at the same door
  yield: { pause: 1.25, aside: 1.45, back: 1.8, hideCam: 0.34, squeeze: 2.5 }, // m: wait for the player, step aside in the aisle, step back in once clear, vanish if the camera is inside them; s waiting aside before squeezing past
  watchdog: 3.5, // s stuck on one waypoint before they are moved on to it
  lod: { full: 6, near: 13, mid: 38, band: 3 }, // full rigs: the closest `full` within `near` m; mid detail to `mid` m; fades over `band` m
  step: { range: 16 }, // m: footsteps play only for full-rig passengers this close
  look: { range: 4.5, max: 1.1 }, // m: full rigs turn their head to the player; max yaw (rad)
  height: [0.9, 1.1], // body scale
  palette: {
    // Warm cartoon frontier: plaid shirts, leather vests, denim, big hats.
    shirtPlaid: ['#b8322a', '#2f5fa8', '#3f8a3a', '#c98a2a', '#7a3a8a', '#2a6a7a', '#a83a5a'],
    vest: ['#6a4428', '#3a2a22', '#8a5a32', '#4a3a2a', '#2a2a2a', '#7a5a3a'],
    neckerchief: ['#b8322a', '#2f5fa8', '#d8c8a0', '#3a3a3a', '#c98a2a'],
    skin: ['#f3d0aa', '#e8b48a', '#c98e62', '#a8714a', '#7d5232', '#f0c8a0'],
    hair: ['#2a1d14', '#4a2f1c', '#7a4a26', '#a8733e', '#c9a46a', '#8a8580', '#d8d2c8', '#1a1614'],
    coat: ['#4a3426', '#2f3a4a', '#5a4a35', '#3d4a35', '#6b3a2a', '#2c2a2e', '#7a6648', '#46505a', '#58402e'],
    shirt: ['#efe6d2', '#d8cfb8', '#c9d4dc', '#e8dcc0', '#b8a888'],
    trousers: ['#2e4a7a', '#3a5a8a', '#264064', '#5a4c3c', '#6a5a48', '#3a3430'], // denim first
    dress: ['#6a2f3a', '#2f4a6a', '#5a6a3a', '#7a5a3a', '#4a3a5a', '#8a6a5a', '#3a5a5a'],
    hat: ['#5a3a24', '#7a5232', '#a8824a', '#c9a46a', '#3a2a20', '#2a2420', '#d8b878'],
    tie: ['#8a2a22', '#2a3a6a', '#1c1a1a', '#6a5a2a', '#d8c8a8'],
    bag: ['#6a4428', '#4a3020', '#7a5a3a', '#5a2a22', '#3a4a5a'],
    boot: ['#7a4a26', '#5a3418', '#3a2618', '#8a5a32'],
  },
  talk: { every: [5, 14], time: [1.1, 2.6], greet: 2.6, greetGap: 9 }, // s: idle chatter now and then; full rigs greet a player who comes within greet m (then wait greetGap s)
}

// --- Characters from parts (passengers/character.js, faces.js, look.js) ---------------
// A character is a true face (parts + marks) plus clothes; a disguise is a layer on
// top that changes what is drawn but never the true face, which the posters show.
// Sides are the character's own: L = their left.
export const CHARACTER = {
  atlas: { cols: 8, cell: 128 }, // face atlas: one cell per pooled passenger (rows = PASSENGERS.max / cols)
  // Body proportions (rig.js bone lengths, m at scale 1): short and sturdy under a big head.
  body: { hipY: 0.62, seat: 0.55, neck: 0.4, headY: 0.05, shoulderY: 0.39, shoulderX: 0.27, upper: 0.23, fore: 0.2, hipX: 0.11, thigh: 0.3, shin: 0.29, hatUp: 0.5, stride: 0.44 },
  headBig: 1.85, // head size over the old proportions (cartoon puppets)
  hair: [['#1a1614', 'black'], ['#2a1d14', 'dark'], ['#4a2f1c', 'brown'], ['#7a4a26', 'chestnut'], ['#a8733e', 'sandy'], ['#c9a46a', 'fair'], ['#9c4422', 'red']],
  grey: [['#8a8580', 'grey'], ['#b0aaa2', 'grey'], ['#dcd6cc', 'white']],
  parts: { shapes: 4, eyes: 4, brows: 5, noses: 4, mouths: 5, ears: 3 }, // variants of each face part
  odds: { old: 0.2, bald: 0.5, receding: 0.15, scar: 0.12, goldTooth: 0.06, tattoo: 0.1, missingFinger: 0.04, limp: 0.05, stubble: 0.15, freckles: 0.12 },
  // Real items honest passengers wear, so no item alone marks an outlaw.
  items: { spectacles: 0.1, gloves: 0.08, cane: 0.05, eyepatch: 0.025, bandanaUp: 0.04, bandanaNeck: 0.08, preacher: 0.03, doctor: 0.03, heavyBoots: 0.08 },
  colors: {
    ink: '#24323e', // tattoos
    scar: '#c0786a',
    scarDark: '#7a3a32',
    lips: '#9a4a40',
    gold: '#f0c040',
    mouth: '#3a1612',
    glove: ['#2a221c', '#5a4430', '#d8ccb4', '#3a3434'],
    gloveLight: ['#d8ccb4', '#c4a678', '#e8e2d4'], // an outlaw's gloves
    frame: '#a0a4a8', // spectacles
    patch: '#141010',
    bandana: ['#9a2a22', '#2a4a7a', '#c8b890', '#3a3a3a'],
    cane: '#4a2e1c',
    preacher: '#1c1a1a',
    collar: '#f4f0e8',
    doctor: '#2e2e34',
    heavyBoot: '#3a2a1a',
    sole: '#141010',
    paper: '#efe2c0',
    belt: '#2a1c14',
    hatBand: '#3a2416',
  },
}

// Disguises (look.js draws them; rig.js fakes the limp). Each keeps a tell that is
// subtle from a few metres and readable close up.
export const DISGUISE = {
  kinds: ['beard', 'hat', 'dye', 'patch', 'specs', 'gloves', 'preacher', 'doctor', 'lady', 'bandana', 'cane'],
  femaleKinds: ['dye', 'patch', 'specs', 'gloves', 'bandana', 'cane'],
  fakeBeard: ['#1a1614', '#2a1d14', '#5a3a22'], // dark beards on fair, red or grey outlaws
  dye: ['#1a1614', '#2a1d14', '#3a2616'], // boot-black dye over grey or red
  beardTilt: 0.085, // rad: a fake beard sits crooked
  beardShift: 0.012, // m off centre
  roots: 5, // px of grey roots at the hairline (face cell of CHARACTER.atlas.cell)
  limpSwitch: [4, 8], // strides before a faked limp switches legs
  ladyHeight: 1.1, // a man in a dress stands this much taller
  bootScale: 1.28, // heavy boots under a costume
}

// Outlaws (passengers.js places them; station/wanted.js draws their posters).
export const OUTLAWS = {
  perStation: [2, 4],
  plain: 0.5, // chance one of them waits undisguised
  female: 0.2,
  lookalike: 0.45, // chance an honest passenger shares 1-2 traits with a poster
  traits: [2, 3], // written on each poster
  first: ['Jesse', 'Clay', 'Wade', 'Silas', 'Amos', 'Eli', 'Rufus', 'Virgil', 'Cole', 'Jeb', 'Otis', 'Hank', 'Zeke', 'Luther'],
  firstF: ['Belle', 'Mae', 'Etta', 'Pearl', 'Josie', 'Calamity'],
  last: ['Calhoun', 'Dawes', 'McCready', 'Slade', 'Pike', 'Thorne', 'Varner', 'Boone', 'Hatch', 'Kincaid', 'Raines', 'Tolliver', 'Crowe', 'Bassett'],
  nick: ['Two-Bit', 'Snake-Eye', 'Doc', 'the Kid', 'Lucky', 'Mad Dog', 'Whiskey', 'Dutch', 'Rattler'],
  nickChance: 0.4,
  accents: ['a Texas drawl', 'an Irish brogue', 'a Missouri twang', 'a soft Southern voice'],
  accomplice: { 3: 0.35, 4: 0.4, 5: 0.45, 6: 0.5 }, // chance a stop (Routes 3-6, not the lesson) hides an accomplice among its outlaws: a disguised helper who sits quiet until the next bandit attack, then turns on the coach
  helperCrime: 'Helping the gang',
  crimes: ['Train robbery', 'Bank robbery', 'Cattle rustling', 'Stagecoach hold-up', 'Horse theft', 'Safe cracking'],
}

// The Wanted board on the platform and its full-screen view (station/wanted.js).
export const WANTED = {
  u: -10.75, // station space: between the benches at -13 and -8.5, facing the track
  v: 5.0,
  width: 2.3, // m board face
  height: 1.15,
  y: 1.05, // m above the platform to the bottom of the face
  range: 2.6, // m from the board face the player can read it
  texture: { w: 1024, h: 512 },
  poster: { w: 540, h: 756 }, // px of each cached poster canvas (the full-screen view shows these)
  colors: { board: '#5a3c26', boardDark: '#3e2818', paper: '#ecdcb2', paperEdge: '#c9b07a', ink: '#2a1c10', pencil: 'rgba(52, 38, 26, 0.85)', red: '#8a2216' },
}

// --- Inspection (inspect/) ---------------------------------------------------------------
// One inspection post per station (station space, see STATION): the passenger steps
// up to `spot` facing the track, the inspector stands on the track side of them, the
// table is beside them and the sheriff waits by it. The queue forms behind the spot.
// Prices and rewards (Phase 9) are always Wins/money, never premium currency.
export const INSPECTION = {
  spot: { u: -15.6, v: 3.15 }, // where the passenger under inspection stands
  queue: { v: 4.05, gap: 0.8 }, // slots behind the spot: first one step back, then along -u
  reach: 2.6, // m from the spot the inspector can start an inspection
  table: { u: -17.5, v: 3.3, w: 1.5, d: 0.66, h: 0.82 },
  sheriff: { u: -14.0, v: 3.7 },
  notice: { u: -6.7, v: 5.0, width: 1.3, height: 1.15, y: 1.05, texture: { w: 512, h: 456 } }, // the railway notice (stamp + next stops)
  timer: { base: 60, per: 6, max: 120, warn: 10 }, // s: departure timer = base + per x passenger, capped
  stops: 4, // next stops listed on the notice
  // Honest travellers' names (outlaws travel under these too) and home towns on their ID.
  names: {
    first: ['William', 'Thomas', 'Henry', 'George', 'Samuel', 'Walter', 'Arthur', 'Frank', 'Edward', 'Albert', 'Charles', 'Josiah', 'Lyman', 'Ezra', 'Abner', 'Isaac'],
    firstF: ['Mary', 'Martha', 'Clara', 'Ada', 'Lucy', 'Harriet', 'Ida', 'Nellie', 'Cora', 'Florence', 'Edith', 'Lottie'],
    last: ['Hart', 'Whitaker', 'Morrow', 'Lindqvist', 'Ashby', 'Pruitt', 'Gaines', 'Holloway', 'Fenwick', 'Tate', 'Merriweather', 'Coburn', 'Dalton', 'Ellery', 'Brandt', 'Sutter'],
  },
  homes: ['Saint Agnes', 'Briar Creek', 'Fort Dunmore', 'Marlow', 'New Hope', 'Pine Ridge', 'Cedar Hollow', 'Bramble Ford'],
  offLine: ['Silver Falls', 'Bitter Springs', 'Eagle Pass', 'Hangman Bluff', 'Cold Water', 'Painted Rock', 'Buzzard Roost', 'Frenchman Flat'],
  // Outlaw evidence beyond the disguise tell (each rolled on its own).
  outlaw: { forged: 0.4, realName: 0.1, badAnswer: 0.4, bagFlag: 0.55, bag: 0.55, maxExtra: 2, nerves: [0.55, 1] },
  // Honest passengers: harmless oddities on the papers, jittery nerves, a lawful pistol.
  honest: { oddity: 0.4, jittery: 0.15, nerves: [0, 0.35], pistol: 0.18 },
  camera: { nightBoost: 0.5 }, // extra exposure while inspecting at night (x 1 + this), with LIGHT_FILL: the inspector's lantern
  hiFace: 512, // px of the inspected passenger's own face texture
  arrestConfirm: 2, // s: Arrest needs a second tap within this
  nerves: { glance: [2.5, 5], glanceFor: 0.7, avert: 0.35, sweat: 0.62, sweatEvery: [0.6, 1.4] },
  report: { seconds: 14 }, // the station report card closes itself after this
}

// The inspector's revolver (inspect/aim.js): held in first person at the inspection spot.
export const GUN = {
  rounds: 6,
  hip: [0.17, -0.2, -0.42], // camera space: held low and right
  aim: [0.0, -0.15, -0.36], // aimed: centred under the crosshair, low enough to keep the chin in view
  zoom: 1.6, // view narrows this much aiming in
  drawTime: 0.25, // s
  reloadTime: 1.25, // s (a spin and six clicks)
  flash: 0.055, // s of muzzle flash
  hand: { skin: '#f0c49a', sleeve: '#8a3a2a' },
}

// The arrest: cuffs, a short struggle, then the sheriff drags them off into the station.
export const ARREST = {
  approach: 0.7, // s for the sheriff to step in
  cuff: 0.9, // s pulling the wrists behind and cuffing
  struggle: 1.3, // s of struggle
  dragSpeed: 1.05, // m/s
  // Station (v, u) points: along the open platform to its head end, down the steps, away.
  route: [3.4, -13.2, 3.7, -9.6, 3.7, -4.2, 3.6, -1.6, 5.5, 3.5, 9, 9],
  cuffColor: '#b8bcc0',
}

// --- Bandits (Phase 7: bandits/, combat/) -----------------------------------------------
// No money, bounties or ammo shop yet (Phases 9-10): any price or reward is Wins/money only.

// Riders: bandits on horseback (bandits/riders.js). Track space: s along the line, d across
// (+ = the right of the line, where the telegraph poles stand).
export const BANDITS = {
  max: 6, // riders at once
  health: 3, // hits to bring a rider down (a head shot counts double)
  headShot: 2,
  hurt: 2, // at or under this health a rider peels off to regroup
  // Lanes: clear of the cars (half width ~1.6 m) and of the poles on the right (5.2 m).
  lane: { left: [-4.6, -9], right: [7.2, 11] }, // m from the track centre (min, max)
  spread: 4.5, // m kept between riders along the train
  peel: 24, // m out from the line while regrouping
  regroup: [4, 7], // s away before riding back in
  swapEvery: [9, 18], // s between a rider's side swaps (behind the last car, never ahead of the engine)
  spawn: { ahead: [-20, 100], out: [60, 110] }, // m along (vs the engine) and out from the line on arrival
  fire: { every: [2.2, 4], burst: [1, 3], gap: 0.32, range: 34, aimTime: 0.45 }, // s between bursts, shots a burst
  accuracy: { exposed: 0.18, window: 0.1, ducked: 0.03, inside: 0.01, roofDucked: 0.06, far: 30 }, // hit odds by your cover; halves by `far` m (standing on a roof against 6 riders: down in ~15 s)
  damage: [11, 17], // player HP a hit
  hitFlash: 0.14, // s a hit rider flashes white
  tumble: { time: 1.6, rolls: [2, 3], dazed: 5, despawn: 160 }, // s in the air and rolling, rolls, s seeing stars, m behind = recycled
  colors: {
    duster: ['#4a3b2c', '#5a4632', '#3a332c', '#6b5a44', '#2e2a26'],
    bandana: ['#9a1f1a', '#7a1414', '#1f2f5a', '#2a2a2a', '#5a3a1a'],
    hat: ['#2a2018', '#3a2c20', '#1e1a16', '#4a3a28'],
    shirt: ['#6a3a2a', '#4a4a3a', '#7a6a4a', '#3a4a5a'],
    bandolier: '#5a3a20',
    shell: '#d6a33c',
    gun: '#2a2a2e',
    grip: '#6a3a1c',
  },
}

// Horses (bandits/horse.js): gaits by speed, LODs by distance, springs on mane and tail.
export const HORSE = {
  top: 17, // m/s full gallop
  burst: 19.5, // m/s for a few seconds when catching up
  burstTime: 4,
  accel: 4.5, // m/s^2
  gaits: { trot: 4, canter: 8, gallop: 12 }, // m/s where each gait is fully in
  stride: { trot: 2.2, canter: 3.6, gallop: 5.6 }, // m per cycle
  maxHz: 2.6, // the legs never cycle faster than this
  lod: { full: 34, mid: 90, impostor: 95 }, // m: full rig under, simpler rig under, flat sprite beyond
  loose: { run: [4, 8], veer: 0.35, fade: 220 }, // a riderless horse: s galloping on, rad/s turning away, m out = gone
  coats: ['#6b3f22', '#4a2a18', '#8a5a32', '#2a1e18', '#b08050', '#d8d0c4', '#5a4a40'],
  manes: ['#1e1612', '#2a1e16', '#e8e0d0', '#3a2a1c'],
  saddle: '#5a3418',
  blanket: ['#9a3a2a', '#2a4a6a', '#c8a050', '#4a6a3a'],
  hoof: '#2a2420',
  dust: { every: 1, low: 2 }, // hoof dust: footfalls per puff (Low: every other, nearest 2 horses only)
}

// The attack director (bandits/director.js): 1-4 attacks per run, between stations.
export const ATTACKS = {
  perRun: [1, 4],
  length: [45, 90], // s
  riders: [2, 6],
  warn: [4, 6], // s of warning (dust on the horizon, a shout, the bugle)
  firstAfter: [40, 90], // s after a departure before one may start (the 1-4 count is per run: RUN, run/run.js)
  stationClear: 400, // m from any station
  minSpeed: 4, // m/s: the train must be rolling
  gap: [70, 150], // s between attacks
  banner: 2.6, // s of "Bandits beaten!"
}

// --- Special bandits and random events (Phase 15: shared/hazards.js) ------------------------
// ONE hazard at a time, shared with the attacks: an uncoupler, a dynamiter, a herd or a sandstorm never
// overlaps a bandit attack or another hazard (`quiet` s clear around each). Night and rain are weather
// for the whole run, not hazards. The room (or the solo director) owns when, how many and every dollar;
// each event carries a `seed` so every screen draws the same thing. Money is Wins/money only.
export const HAZARDS = {
  on: true,
  quiet: 25, // s clear before and after any hazard or attack
  firstAfter: [50, 100], // s of running before the first hazard of a run
  gap: [35, 80], // s between two hazards
  minRolled: 250, // m rolled since the last departure
  bridgeClear: 140, // m either side of the canyon bridge where none starts
  speedMin: 4, // m/s: the train must be rolling
  caps: { 1: 1, 2: 3, 3: 3, 4: 3, 5: 4, 6: 4 }, // hazards per run by route (each kind at most once)
  chance: { 1: { herd: 0.5 }, 2: { uncoupler: 0.6, dynamite: 0.6, herd: 0.35, sand: 0.3 }, 3: { uncoupler: 0.6, dynamite: 0.6, herd: 0.3 }, 4: { uncoupler: 0.6, dynamite: 0.6, herd: 0.25 }, 5: { uncoupler: 0.6, dynamite: 0.6, herd: 0.2, rival: 0.3 }, 6: { uncoupler: 0.7, dynamite: 0.6, herd: 0.2, sand: 0.2, rival: 0.55 } }, // per run
  weather: { 1: { night: 0.25 }, 2: { night: 0.2, rain: 0.25 }, 3: { night: 0.2, rain: 0.2 }, 4: { night: 0.2, rain: 0.25 }, 5: { night: 0.15, rain: 0.1, snow: 0.35 }, 6: { night: 0.2, rain: 0.25, snow: 0.1 } }, // exclusive, rolled once per run (0 none, 1 night, 2 rain)
  need: { uncoupler: 360, dynamite: 420, herd: 330, sand: 800, rival: 900 }, // m of line to the next stop a hazard needs to start
  rain: { brake: 0.85 }, // the brake bites 15% less (the warning distances allow for it)
  snow: { brake: 0.88 }, // snow (weather 3, Phase 16c): the brake bites 12% less, roofs are icy (ICE)
  ice: { traction: 0.3, shove: 1.3 }, // roof walking traction x, shove knock x
  uncoupler: { ride: 7, pull: 10, grace: 0.6, share: 0.5, refundCap: 60, fine: 30, total: 90, reward: 5, hows: ['shot', 'roped', 'shoved'] },
  dynamite: { ride: 6, radius: 35, trigger: 12, brakeDecel: 1.0, margin: 1.4, near: 60, min: 220, max: 480, fuseMin: 9, fuseMax: 30, finePct: 0.08, fineCap: 45, stop: 3, pressure: 0.12, reward: 5, shootRange: 230, spook: 0.5, hows: ['bundle', 'down'] },
  herd: { cows: [4, 8], min: 180, max: 420, whistle: [100, 320], scatter: 3, wait: 4, finePct: 0.05, fineCap: 20, stop: 2.5, pressure: 0.04, hitSpeed: 2, timeout: 60 },
  sand: { len: [30, 45], endBefore: 300 }, // s; m before a stop it must be over
}

// --- Economy and runs (Phase 9: run/) -----------------------------------------------------
// One currency: dollars, earned and spent in play. Nothing is priced in Gems/Robux or real money.
// The cash box belongs to the train for one run (never a player's own money); money resets each
// session until Phase 10 saves run results (run/economy.js builds the result object).
export const ECONOMY = {
  // Phase 11: routes are data. Nothing in src/ reads routes[0]: ask routes.js (routeById / current).
  // legs: stops to reach (depot -> ... , the last is the end of the line, so legs - 1 boarding stops).
  // The tender is sized per route in legs (UPGRADES.startLegs / tender.legs x shovelsPerLeg), so a
  // short leg never lets a crew skip a station. repAboard: passengers aboard at the end that count
  // as a good run (+reputation). unlock: what finishing the previous route must show.
  routes: [
    {
      id: 1,
      name: 'Dust Flats',
      theme: 'desert',
      fare: 15, // per passenger, paid into the cash box as they board
      float: 20, // the cash box at the depot
      legs: 2, // depot -> Dry Creek (boarding stop) -> end of the line
      spacing: 1100, // m between stations on this route (STATION.spacing)
      banditDrop: 10, // $ per bandit dropped (the autopilot drops ~8 a run: Route 1 stays near the docs' $255)
      coalPerLeg: 20, // $ for one leg's coal (shovelsPerLeg shovels)
      shovelsPerLeg: 11, // a 1100 m leg at steady cruising (~10 shovels/km)
      bonus: 50, // completion bonus at full coaches
      fullAt: 9, // passengers aboard that count as full
      repAboard: 6, // aboard at the end for a good run (+rep) and for the next route's unlock
      bountyTiers: [100, 125], // $ by poster tier on this route
      stations: ['Dry Creek', 'Coyote Wells'],
      unlock: null,
      minutes: 4,
    },
    {
      id: 2,
      name: 'Red Rock Canyon',
      theme: 'canyon',
      fare: 20,
      float: 30,
      legs: 3, // depot -> Red Mesa -> Echo Bluff -> end of the line
      spacing: 1800,
      coalPerLeg: 40,
      shovelsPerLeg: 18,
      bonus: 90,
      banditDrop: 15,
      fullAt: 16,
      repAboard: 8,
      bountyTiers: [150, 200],
      stations: ['Red Mesa', 'Echo Bluff', 'Canyon Rim'],
      unlock: { after: 1, aboard: 6, rep: 5 }, // finish Route 1 with >= 6 aboard and reputation >= 5
      minutes: 8,
    },
    {
      id: 3,
      name: 'Silver Hills',
      theme: 'hills',
      fare: 25,
      float: 40,
      legs: 4, // depot -> 3 boarding stops -> end of the line
      spacing: 1600,
      coalPerLeg: 60,
      shovelsPerLeg: 16,
      bonus: 160,
      banditDrop: 20,
      fullAt: 22,
      repAboard: 11,
      bountyTiers: [200, 275],
      stations: ['Lode Creek', 'Tin Cup', 'Cliffside', 'Silver Gap'],
      unlock: { after: 2, aboard: 8, rep: 10 }, // finish Route 2 with >= 8 aboard; reputation 10 = two good runs
      minutes: 10,
    },
    {
      id: 4,
      name: 'High Trestle Line',
      theme: 'trestle',
      fare: 30,
      float: 50,
      legs: 4,
      spacing: 2000,
      coalPerLeg: 85,
      shovelsPerLeg: 20,
      bonus: 230,
      banditDrop: 25,
      fullAt: 22,
      repAboard: 12,
      bountyTiers: [275, 375],
      stations: ['Pine Landing', 'Windy Fork', 'Gorge Head', 'Trestle End'],
      unlock: { after: 3, aboard: 11, rep: 15 },
      minutes: 14,
    },
    {
      id: 5,
      name: 'Thunder Pass',
      theme: 'pass',
      fare: 35,
      float: 60,
      legs: 5,
      spacing: 2200,
      coalPerLeg: 125,
      shovelsPerLeg: 22,
      bonus: 450,
      banditDrop: 30,
      fullAt: 30,
      repAboard: 14,
      bountyTiers: [375, 500],
      stations: ['Frost Hollow', 'Sleet Camp', 'Eagle Rest', 'Cold Spring', 'Summit'],
      unlock: { after: 4, aboard: 12, rep: 20 },
      minutes: 20,
    },
    {
      id: 6,
      name: 'Gold Coast Express',
      theme: 'coast',
      fare: 40,
      float: 80,
      legs: 6,
      spacing: 2600,
      coalPerLeg: 175,
      shovelsPerLeg: 26,
      bonus: 800,
      banditDrop: 40,
      fullAt: 36,
      repAboard: 17,
      bountyTiers: [600, 800],
      stations: ['Orchard Junction', 'Sunstone', 'Lantern Bay', 'Palm Cross', 'Harbour Gate', 'Gold Coast'],
      unlock: { after: 5, aboard: 14, rep: 25 },
      minutes: 30,
    },
  ],
  // The route map lists every route (ROUTE_MAP below).
  repGain: 5, // reputation for a finished run with repAboard or more aboard and no tow
  banditDrop: 15, // per bandit dropped (shot, roped or shoved off; jumpers too)
  waterPrice: 0, // $ per full tank. The docs name no water price: free (the stop and the aim are its cost)
  penalty: {
    wrongArrest: 75,
    robbery: [0.08, 0.2], // an outlaw who slips through takes this share of the cash box
    leftBehind: 25, // small fine at the respawn, dollars only (never more than the cash box)
  },
  loan: { interest: 0.25, legs: 2 }, // coal on credit when the cash box is short: it goes NEGATIVE, down to `legs` legs' worth of coal; the borrowed part costs +25% at the payout
  tow: { stall: 90, share: 0.3, min: 50, rep: -10, warnAt: 30, speed: 13, accel: 2.2, brake: 1.9, ahead: 260 }, // s stalled; share of the cash box; reputation hit
  reputation: 0, // a run's reputation change starts at 0 (the save keeps the running total)
  split: { team: 0.7, personal: 0.3 },
}
// Crew size (no AI crew: an empty seat stays empty). Each table is indexed by the players riding: [_, solo, duo, trio].
// Danger scales with the hands aboard, and the shared pot (fares + completion bonus) grows with the crew so a player in a
// group earns a little more than alone (about +5% duo, +10% trio per head, measured: scripts/crew-pay.mjs). Bounties, bandit
// drops and rewards grow too (a crew splits them, and meets only a few more outlaws than one player). Coal and water are not
// scaled. Solo is gentler on failure (it has nobody to cover a mistake). Money only.
export const CREW_SIZE = {
  pot: [1, 1, 2.3, 3.9], // x fares and completion bonus
  bounty: [1, 1, 1.5, 1.9], // x bounties, bandit drops and rewards (boss, gold cargo, a foiled special bandit)
  riders: [null, [2, 3], [2, 4], [2, 6]], // riders per bandit attack (ATTACKS.riders for a full crew)
  outlaws: [null, [1, 2], [2, 3], [2, 4]], // outlaws waiting at a stop (OUTLAWS.perStation for a full crew)
  accomplice: [1, 0.5, 0.75, 1], // x OUTLAWS.accomplice
  bossHp: [1, 0.5, 0.75, 1], // x BOSS.hp
  solo: { float: 1.5, robbery: 0.6, tow: 0.8 }, // x the route's float, the robbery share, the tow share
}
export const crewOf = (n) => Math.max(1, Math.min(3, n | 0 || 1))
export const RUN = {
  startDelay: 0, // s
  arriveDelay: 2.4, // s from stopping at the last station to the payout screen
  departMin: 1.5, // m/s: the run counts as under way (and stalls count) after the first roll
  stallSpeed: 0.3, // m/s counted as stalled
  popCap: 8, // floating "+$15" pops at once (4 on Low)
  tick: { min: 0.04, max: 0.12 }, // s between coin ticks as a count speeds up
  count: { cash: 0.5, row: 0.8 }, // s a cash readout move / a payout row takes to count
  burst: { high: 26, medium: 16, low: 8 }, // payout coins
  vibrate: [30, 50, 30, 50, 90],
}

// The route map's cards (routes/routeMap.js): name and landmark; the numbers come from ECONOMY.routes.
export const ROUTE_MAP = [
  { id: 1, name: 'Dust Flats', landmark: 'Mesas at sunrise' },
  { id: 2, name: 'Red Rock Canyon', landmark: 'Narrow canyon walls, a river below' },
  { id: 3, name: 'Silver Hills', landmark: 'A mining town on a cliff' },
  { id: 4, name: 'High Trestle Line', landmark: 'A wooden trestle 60 m above a gorge' },
  { id: 5, name: 'Thunder Pass', landmark: 'A mountain summit station' },
  { id: 6, name: 'Gold Coast Express', landmark: 'The ocean at the end of the line' },
]

// --- Phase 10: the shop, owned items, saved progress (shop/, save/) -------------------------
// One currency: dollars, earned in play, kept in each player's own wallet (never the cash box,
// which stays with the train for one run). Nothing is sold for Gems/Robux or real money. Prices
// sit slightly high (docs 06 price bands): a personal Route 1-2 item takes 2-4 good runs for a
// player in a crew (a solo player, who keeps the whole payout, gets there faster); train upgrades
// cost 2-3x a personal item; a cosmetic about one good run. The backend keeps its own copy of
// these prices (Safe-railway-backend/src/railway/catalog.ts): change both together.
export const SHOP = {
  tabs: [
    ['weapons', 'Weapons'],
    ['train', 'Train'],
    ['cosmetics', 'Cosmetics'],
  ],
  // slot: what equipping it replaces (null = a passive upgrade, in use once owned).
  // train: owned by the train (saved with the player for now; co-op chip-in later splits `paid`).
  items: [
    { id: 'revolver', tab: 'weapons', slot: 'gun', price: 0, name: 'Revolver', desc: 'Six shots, quick to fire', icon: 'revolver' },
    { id: 'rifle', tab: 'weapons', slot: 'gun', price: 450, levels: 5, name: 'Rifle', desc: 'Reaches far and hits hard, but slow to cycle. Swap with 1 (or 3) / \u21c4', icon: 'rifle' },
    // Part D: from Route 3 (minRoute: the route must be open). Close range, a spread of pellets, knocks a bandit off the roof. Key 4.
    { id: 'shotgun', tab: 'weapons', slot: 'gun', price: 2500, levels: 5, minRoute: 3, name: 'Double-barrel shotgun', desc: 'A spread of pellets up close: throws a bandit off the roof. Swap with 1 (or 4) / \u21c4', icon: 'shotgun' },
    { id: 'lasso2', tab: 'weapons', slot: null, price: 600, levels: 5, name: 'Braided lasso', desc: 'Longer throw, faster pull', icon: 'lasso' },
    { id: 'spyglass', tab: 'weapons', slot: null, price: 2500, minRoute: 3, name: 'Spyglass', desc: 'Spot a gang early: more warning, and how many ride on which side', icon: 'spyglass' },
    { id: 'tender', tab: 'train', slot: null, train: true, price: 1100, name: 'Bigger tender', desc: 'More coal between stops (never enough to skip one)', icon: 'tender' },
    { id: 'boiler', tab: 'train', slot: null, train: true, price: 1000, levels: 5, name: 'Reinforced boiler', desc: 'Longer warning in the red before a burst', icon: 'boiler' },
    { id: 'brake', tab: 'train', slot: null, train: true, price: 900, levels: 5, name: 'Faster brake', desc: 'The brake bites sooner', icon: 'brake' },
    { id: 'plates', tab: 'train', slot: null, train: true, price: 6000, levels: 5, minRoute: 5, name: 'Armoured plates', desc: 'Iron on the coach sides: bandit shots find you less inside and on the roofs', icon: 'plates' },
    { id: 'paint-red', tab: 'cosmetics', slot: 'paint', price: 0, name: 'Company red', desc: 'Paint for the engine and coach trim', icon: 'paint', color: '#a3261c' },
    { id: 'paint-crimson', tab: 'cosmetics', slot: 'paint', price: 225, name: 'Crimson & gold', desc: 'Paint for the engine and coach trim', icon: 'paint', color: '#7e0f22' },
    { id: 'paint-forest', tab: 'cosmetics', slot: 'paint', price: 225, name: 'Forest green', desc: 'Paint for the engine and coach trim', icon: 'paint', color: '#1f5a34' },
    { id: 'paint-navy', tab: 'cosmetics', slot: 'paint', price: 225, name: 'Navy blue', desc: 'Paint for the engine and coach trim', icon: 'paint', color: '#1d3566' },
    { id: 'coat-rust', tab: 'cosmetics', slot: 'coat', price: 0, name: 'Rust jacket', desc: 'Your sleeves on the gun hand', icon: 'coat', color: '#8a3a2a' },
    { id: 'coat-duster', tab: 'cosmetics', slot: 'coat', price: 200, name: 'Tan duster', desc: 'Your sleeves on the gun hand', icon: 'coat', color: '#b08a58' },
    { id: 'coat-indigo', tab: 'cosmetics', slot: 'coat', price: 200, name: 'Indigo frock coat', desc: 'Your sleeves on the gun hand', icon: 'coat', color: '#2c2f63' },
    { id: 'whistle-std', tab: 'cosmetics', slot: 'whistle', price: 0, name: 'Standard whistle', desc: 'Three pipes', icon: 'whistle' },
    { id: 'whistle-chime', tab: 'cosmetics', slot: 'whistle', price: 175, name: 'Deep chime', desc: 'Five low pipes', icon: 'whistle' },
    { id: 'whistle-shriek', tab: 'cosmetics', slot: 'whistle', price: 175, name: 'High shriek', desc: 'A sharp two-note scream', icon: 'whistle' },
    // Phase 17a: earned by completing an Outlaw Ledger page (LEDGER.pages), never for sale (price 0 + `page`: not a starting item either).
    { id: 'paint-gilt', tab: 'cosmetics', slot: 'paint', price: 0, page: 0, name: 'Gold leaf', desc: 'Ledger page 1: Faces and fakes', icon: 'paint', color: '#b8921f' },
    { id: 'coat-marshal', tab: 'cosmetics', slot: 'coat', price: 0, page: 1, name: "Marshal's frock", desc: 'Ledger page 2: Costumes', icon: 'coat', color: '#2b2f3a' },
    { id: 'paint-outlaw', tab: 'cosmetics', slot: 'paint', price: 0, page: 2, name: 'Outlaw black', desc: 'Ledger page 3: The gang', icon: 'paint', color: '#17161a' },
    // Part D: one set per route (paint, coat, whistle), on sale once that route has been finished (`finish`), priced at about two runs
    // there for one player (scripts/crew-pay.mjs: R1 ~$280, R2 ~$730, R3 ~$1,240, R4 ~$1,770, R5 ~$2,750, R6 ~$5,200 a run solo).
    { id: 'paint-dust', tab: 'cosmetics', slot: 'paint', price: 550, finish: 1, name: 'Dust Flats ochre', desc: 'Route 1 set: paint', icon: 'paint', color: '#b9853a' },
    { id: 'coat-dust', tab: 'cosmetics', slot: 'coat', price: 550, finish: 1, name: 'Prairie canvas coat', desc: 'Route 1 set: sleeves', icon: 'coat', color: '#9c8a62' },
    { id: 'whistle-dust', tab: 'cosmetics', slot: 'whistle', price: 550, finish: 1, name: 'Coyote howl', desc: 'Route 1 set: two pipes that waver like a howl', icon: 'whistle' },
    { id: 'paint-canyon', tab: 'cosmetics', slot: 'paint', price: 1450, finish: 2, name: 'Red rock rust', desc: 'Route 2 set: paint', icon: 'paint', color: '#8e3b22' },
    { id: 'coat-canyon', tab: 'cosmetics', slot: 'coat', price: 1450, finish: 2, name: 'Canyon leather', desc: 'Route 2 set: sleeves', icon: 'coat', color: '#6e3b24' },
    { id: 'whistle-canyon', tab: 'cosmetics', slot: 'whistle', price: 1450, finish: 2, name: 'Echo horn', desc: 'Route 2 set: three deep pipes', icon: 'whistle' },
    { id: 'paint-silver', tab: 'cosmetics', slot: 'paint', price: 2500, finish: 3, name: 'Silver vein', desc: 'Route 3 set: paint', icon: 'paint', color: '#8c96a0' },
    { id: 'coat-silver', tab: 'cosmetics', slot: 'coat', price: 2500, finish: 3, name: "Miner's grey", desc: 'Route 3 set: sleeves', icon: 'coat', color: '#5d6166' },
    { id: 'whistle-silver', tab: 'cosmetics', slot: 'whistle', price: 2500, finish: 3, name: 'Silver bell', desc: 'Route 3 set: a bright four-pipe chord', icon: 'whistle' },
    { id: 'paint-trestle', tab: 'cosmetics', slot: 'paint', price: 3500, finish: 4, name: 'Timber brown', desc: 'Route 4 set: paint', icon: 'paint', color: '#5a3d22' },
    { id: 'coat-trestle', tab: 'cosmetics', slot: 'coat', price: 3500, finish: 4, name: 'Gorge green', desc: 'Route 4 set: sleeves', icon: 'coat', color: '#3d5a3a' },
    { id: 'whistle-trestle', tab: 'cosmetics', slot: 'whistle', price: 3500, finish: 4, name: 'Gorge call', desc: 'Route 4 set: a long low moan', icon: 'whistle' },
    { id: 'paint-thunder', tab: 'cosmetics', slot: 'paint', price: 5500, finish: 5, name: 'Storm slate', desc: 'Route 5 set: paint', icon: 'paint', color: '#3b4656' },
    { id: 'coat-thunder', tab: 'cosmetics', slot: 'coat', price: 5500, finish: 5, name: 'Snowline white', desc: 'Route 5 set: sleeves', icon: 'coat', color: '#d8dde2' },
    { id: 'whistle-thunder', tab: 'cosmetics', slot: 'whistle', price: 5500, finish: 5, name: 'Thunderclap', desc: 'Route 5 set: a hard, wide blast', icon: 'whistle' },
    { id: 'paint-gold', tab: 'cosmetics', slot: 'paint', price: 10000, finish: 6, name: 'Gold Coast cream', desc: 'Route 6 set: paint', icon: 'paint', color: '#e6d3a3' },
    { id: 'coat-gold', tab: 'cosmetics', slot: 'coat', price: 10000, finish: 6, name: 'Harbour navy', desc: 'Route 6 set: sleeves', icon: 'coat', color: '#1e2a4a' },
    { id: 'whistle-gold', tab: 'cosmetics', slot: 'whistle', price: 10000, finish: 6, name: 'Sea fog chime', desc: 'Route 6 set: six soft pipes', icon: 'whistle' },
  ],
  later: [], // (Part D made the greyed rows real: the shotgun, the spyglass and the armoured plates)
  defaults: { gun: 'revolver', paint: 'paint-red', coat: 'coat-rust', whistle: 'whistle-std' },
  confirmFor: 4, // s the "tap again to buy" confirmation stays armed
  burst: { high: 18, medium: 12, low: 6 }, // coins flying off a purchase
  vibrate: [20, 30, 40],
  previewSpin: false, // a rotating 3D preview costs a render target: canvas icons instead (same on Low)
}

// What each upgrade changes (applied by shop/loadout.js). Before -> after numbers in the shop
// read from here and the base tunables, so the shop never shows stale values.
export const UPGRADES = {
  startLegs: 1.33, // the stock tender holds this many legs of the current route (never enough to skip a station)
  tender: { legs: 1.78 }, // the bigger tender (Phase 11: in legs, so it fits every route)
  tenderMaxLegs: 1.8,
  boiler: { warning: 8 }, // s in the red before a burst (BOILER.warning = 5)
  brake: { brakeLag: 0.55 }, // s (ENGINE.brakeLag = 1.1)
  lasso2: { range: 32, railRange: 64, closing: 21, pull: 9 }, // LASSO.range 24, railRange 54, drag.closing 15, tug.rider.pull 7
}

// Part D: upgrade levels. An item with `levels` (SHOP.items) is bought at level 1 for its price, then each next level costs
// price x mult^(level - 1), rounded to $50 (Faster brake: $900 -> $1,600 -> $2,900 -> $5,250 -> $9,450). Level n uses the n-th value
// of each stat below (level 1 = the item's Phase 10 numbers). Money only; the backend mirrors the prices (catalog.ts LEVELS).
// The tender has no levels: it must never carry enough coal to skip a station (UPGRADES.tenderMaxLegs).
export const LEVELS = {
  max: 5,
  mult: 1.8,
  round: 50,
  stats: {
    rifle: { reloadTime: [2.1, 1.9, 1.7, 1.5, 1.3], range: [220, 235, 250, 265, 280] },
    shotgun: { pellets: [7, 8, 9, 10, 11], range: [36, 39, 42, 45, 48] },
    lasso2: { range: [32, 34, 36, 38, 40], railRange: [64, 66, 68, 70, 72], closing: [21, 22, 23, 24, 25], pull: [9, 9.5, 10, 10.5, 11] },
    boiler: { warning: [8, 9.5, 11, 12.5, 14] },
    brake: { brakeLag: [0.55, 0.48, 0.42, 0.36, 0.3] },
    plates: { block: [0.25, 0.3, 0.35, 0.4, 0.45] },
  },
}
export const levelPrice = (it, level) => (level <= 1 ? it.price : Math.round((it.price * Math.pow(LEVELS.mult, level - 1)) / LEVELS.round) * LEVELS.round)
export const levelStat = (id, key, level) => {
  const v = LEVELS.stats[id]?.[key]
  return v ? v[Math.max(1, Math.min(v.length, level)) - 1] : undefined
}

// Part D: the spyglass (owned = in use). A gang is seen further out: the warning before an attack lasts `extra` s longer (solo; a
// crew's attacks are timed by the room, so there it only names the count and the side) and the banner says how many ride where.
export const SPYGLASS = { extra: 5, banner: 3.2 }
// Part D: armoured plates on the coach sides (a train upgrade). `block` (LEVELS.stats.plates) of the bandit shots that would hit you
// inside a coach or on a coach roof clang off the iron instead. One instanced draw for every plate on the train.
export const PLATES = { color: '#4a4f55', rivet: '#8a8f96', x: 1.52, rows: [1.55, 2.0], height: 0.36, span: 5.3, perRow: 4, coaches: [2, 3] } // car space: x outside the wall, rows y, z within +-span

// Part D: crew rank from the saved reputation (+5 a good run, -10 a tow). A title and a badge only: earned by playing, never bought.
export const RANKS = [
  { rep: 0, name: 'Stoker', badge: '#8a6a4a' },
  { rep: 15, name: 'Brakeman', badge: '#7a8a96' },
  { rep: 40, name: 'Conductor', badge: '#3f6fa0' },
  { rep: 80, name: 'Engineer', badge: '#b8861f' },
  { rep: 150, name: 'Railroad Baron', badge: '#9a2a2a' },
]
export const rankOf = (rep) => {
  let i = 0
  for (let k = 0; k < RANKS.length; k++) if ((rep ?? 0) >= RANKS[k].rep) i = k
  return i
}

// Part D: the platform's leaderboards (Boxity draws the trophy button and the panel; the game never draws its own). The client
// declares the boards (bloxity.js leaderboard.define, so the trophy shows); scores are reported by the save server from the runs it
// accepted (backend src/railway/leaderboard.ts, BLOXITY_REPORT_TOKEN), never by the client. The backend keeps the same list.
export const LEADERBOARDS = [
  { id: 'best-r1', label: 'Best payout: Dust Flats', format: 'compact', reset: 'none' },
  { id: 'best-r2', label: 'Best payout: Red Rock Canyon', format: 'compact', reset: 'none' },
  { id: 'best-r3', label: 'Best payout: Silver Hills', format: 'compact', reset: 'none' },
  { id: 'best-r4', label: 'Best payout: High Trestle Line', format: 'compact', reset: 'none' },
  { id: 'best-r5', label: 'Best payout: Thunder Pass', format: 'compact', reset: 'none' },
  { id: 'best-r6', label: 'Best payout: Gold Coast Express', format: 'compact', reset: 'none' },
  { id: 'outlaws-week', label: 'Outlaws caught this week', mode: 'sum', reset: 'weekly' },
]

// The guns (combat/gun.js, inspect/aim.js). The revolver keeps the Phase 6/7 GUN numbers.
export const WEAPONS = {
  revolver: { rounds: 6, damage: 1, range: 120, interval: 0.12, zoom: 1.6, reloadTime: 1.25, kick: 46, sound: 'gunshot' },
  rifle: { rounds: 5, damage: 2, range: 220, interval: 0.9, zoom: 2.4, reloadTime: 2.1, kick: 75, sound: 'rifle', hip: [0.15, -0.2, -0.52], aim: [0.0, -0.125, -0.46], swap: 0.35 },
  // Part D: pellets x damage each along a cone (`spread` rad); a hit on a bandit on the roof throws him back (jumpers.blasted).
  shotgun: { rounds: 2, damage: 1, pellets: 7, spread: 0.025, range: 36, interval: 0.32, zoom: 1.3, reloadTime: 1.9, kick: 120, sound: 'shotgun', hip: [0.15, -0.21, -0.5], aim: [0.0, -0.13, -0.44] },
  keys: { cycle: 'Digit1', rifle: 'Digit3', shotgun: 'Digit4' },
}

// Saving (save/). Schema v1; save/progress.js migrate() upgrades older saves.
// Onboarding (Phase 12: onboarding/): the saved lessons, Old Gus's tip, the scripted first run.
// The backend mirrors `tip` and `mask` (Safe-railway-backend/src/railway/catalog.ts ONBOARD).
export const ONBOARD = {
  tip: 100, // $ (Wins/money only): paid once, with the first run's payout
  bits: { coal: 1, throttle: 2, brake: 4, stop: 8, arrest: 16, lasso: 32 }, // lessons seen (saved as a bitmask)
  mask: 63,
  // The later lessons (gradual difficulty): each a short tutorial the first time its mechanic comes up, saved in
  // `onboarding.lessons` (op `lesson`). The first payout does NOT mark these. The backend mirrors `lessonsMask`.
  lessons: { inspect: 1, bandits: 2, supplies: 4 }, // run 2: supplies; run 3: inspect, then bandits
  lessonsMask: 255,
}

// The scripted first run (onboarding/tutorial.js). Route 1's own numbers (ECONOMY.routes[0]) are not
// touched: only the second leg's length, the attack and the poster are scripted, and only while the
// tutorial is active.
export const TUTORIAL = {
  spacing: 800, // m of the second leg (Route 1 proper: 1100); the first leg is STATION.first (650)
  start: { pressure: 0.38, fire: 0.06, heat: 0.15 }, // the needle starts low and stays low until the player shovels: the gauge glows, Gus says so at once
  waiting: 6, // honest passengers at the first stop (they board by themselves, no papers; the first lesson has no outlaw)
  attack: { after: 230, riders: 3, give: 40 }, // (unused since stage 1: kept for the bandit lesson, stage 4) m after the stop the riders come; s before Gus helps
  damage: 0.4, // (stage 4) rider damage scale during the bandit lesson
  // Stage 4, the bandit lesson (onboarding/tutorial.js program 'bandits'): one easy attack of `riders`, `after` m of running once
  // armed (right after the inspection lesson, or from the depot of the next run); Gus drops a rider after `give` s, or sooner
  // after three misses; shots hit at `damage` (above).
  bandits: { riders: 2, after: 160, give: 30, length: 75 },
  // Stage 2, the supplies lesson (program 'supplies', run 2): the tender starts part-empty so water and coal are both needed;
  // the whole run stays easy (no outlaws, no bandits, the tutorial's top speed); every stop has `waiting` honest passengers.
  supplies: { tank: 0.45, coal: 7, waiting: 4 },
  caption: { char: 0.05, min: 2.6, gap: 0.3, linger: 1.2, maxQueue: 4 }, // s per character, shortest line, gap between lines, how long a caption stays after it is read (captions only: Gus has no voice)
  nag: { first: 14, again: 28, max: 2 }, // s a hint waits before a reminder; s between; most reminders
  // Pace of the engine lessons (tutorial.js): a top speed while learning to drive (Route 1 runs at up to ~17 m/s), a
  // check mark that stays up, the least time a step is shown, the least time a control badge stays before another
  // replaces it, and the tender kept topped up (the tutorial is no place to run dry).
  pace: { speedCap: 9, flash: 1.6, minStep: 2.2, badgeHold: 1.4, coalFloor: 6 },
}

// The Outlaw Ledger, the daily wanted poster and contracts (Phase 17a; shared/daily.js, save/progress.js, backend catalog.ts
// mirrors the money). Pages are bitmasks of shared/daily.js KINDS; a finished page pays its cosmetic (a SHOP item with that
// `page`) and a little money. Everything is Wins/money or a cosmetic earned in play.
export const LEDGER = {
  pages: [
    { name: 'Faces and fakes', bits: [0, 1, 2, 3, 4, 5], item: 'paint-gilt', bonus: 100 }, // plain, beard, hat, dye, patch, specs
    { name: 'Costumes', bits: [6, 7, 8, 9, 10, 11], item: 'coat-marshal', bonus: 150 }, // gloves, preacher, doctor, lady, bandana, cane
    { name: 'The gang', bits: [12, 13, 14], item: 'paint-outlaw', bonus: 250 }, // accomplice, gang boss, the daily poster
  ],
  daily: {
    pay: { 1: 150, 2: 200, 3: 260, 4: 340, 5: 440, 6: 600 }, // $ the server adds the first time the day's poster is arrested
    names: ['Black Jack Hollis', 'Lucky Mabel Crane', 'Dutch Ezekiel Marsh', 'Silent Rufus Vane', 'Calamity Etta Wray', 'Doc Virgil Shaw', 'Mad Hattie Bloom', 'Two-Gun Amos Teague'],
    crime: 'Train robbery, murder and worse',
    tier: 99, // the top bounty tier of the route (clamped by economy.bounty and the room)
  },
  contracts: 3,
  kindNames: ['No disguise', 'Fake beard', 'Hat on a bald head', 'Dyed hair', 'Eyepatch', 'Spectacles', 'Gloves', 'Preacher', 'Doctor', 'Lady', 'Bandana', 'Cane', 'Accomplice', 'Gang boss', "Today's poster"],
  hint: ['Waits in plain sight', 'Check the eyebrows', 'Ask for the hat', 'Grey roots', 'Wrong eye', 'Scar under the frame', 'A finger or a tattoo', 'Heavy boots, gold tooth', 'Heavy boots, gold tooth', 'Too tall, gold tooth', 'The voice gives it away', 'The limp switches legs', 'Arrive in twos', 'Routes 5 and 6', 'A new one each day'],
}

export const SAVE = {
  version: 5, // Part D: `levels { id: n }` (upgrade levels 2-5)
  url: import.meta.env.VITE_SAVE_URL || (import.meta.env.DEV ? 'http://localhost:2567' : ''), // '' = the Bloxity server endpoint
  key: 'ifr-save-v1', // localStorage prefix
  history: 10, // run results kept
  debounce: 1.2, // s after a payout / purchase before the save goes out
  backoff: [2, 4, 8, 16, 30, 60], // s between retries while offline
  loadTimeout: 4, // s the first load may take before the game starts on the local copy
  markFor: 2.2, // s the "Saved" mark stays
}

// An outlaw let through at a station (bandits/reveal.js).
export const REVEAL = {
  after: [60, 180], // s after departure
  health: 3,
  fire: { every: [1.6, 2.8], burst: [1, 2], gap: 0.4 },
  accuracy: 0.35, // hit odds standing in the same coach (halved ducking)
  attackAfter: [30, 60], // s: the gang he signals rides in
  throwSpeed: 3.2, // m/s the disguise parts fly
}

// The player in a fight (combat/): the sidearm, health, getting knocked down.
export const COMBAT = {
  health: 100,
  regenAfter: 5, // s out of fire before healing
  regen: 12, // HP/s
  getUp: 3.2, // s knocked down
  getUpHealth: 60,
  kick: 9, // view kick on a hit (look units)
  vibrate: { hit: 40, down: [80, 60, 140] },
  range: 120, // m the revolver reaches
  hitFlash: 0.35, // s of red at the screen edge
  showFor: 6, // s the health bar stays after the last hit (in a fight it always shows)
  calm: 4, // s after an attack before passengers sit up
}

// --- Phase 8: lasso, falling off and getting back on, shoving, jumpers -----------------
// The lasso (combat/lasso.js). Hold to swing (the loop grows and speeds up), release to throw.
export const LASSO = {
  swap: { keys: ['Digit2', 'Tab'], gunKey: 'Digit1' }, // 2 / Tab: lasso (Tab swaps back); 1: revolver
  swing: { grow: 0.8, rpsMin: 1.4, rpsMax: 4.4, accel: 3.2, radiusMin: 0.22, radiusMax: 1.05, ready: 0.3, height: 0.62 }, // s to full size; laps per second; loop radius (m); min hold to throw
  range: 24, // m a rider or horse can be roped from
  railRange: 54, // m the rear rail / a coach handle can be roped from (the train pulls away fast)
  speed: 44, // m/s the loop flies
  arc: 0.12, // arc height as a share of the distance
  assist: { deg: 11, railDeg: 16 }, // aim-assist half angles (riders and horses; the train's grab points)
  miss: { fall: 0.5, reel: 0.55 }, // s a missed loop falls before it is reeled in; s the reel takes
  rope: { points: 14, lowPoints: 9, width: 0.035, slack: 1.08, gravity: -16, iterations: 4, follow: 0.85, colors: ['#b9915a', '#8f6c3c'], dot: '#ffe9a8', maxRopes: 1 }, // verlet chain (capped), tan twist
  ring: { segments: 12, lowSegments: 8 }, // loop segments overhead
  arcDots: 12, // dots on the aim arc while swinging
  tug: { hitStop: 0.09, vibrate: [30, 20, 55], kick: 7, rider: { pull: 7, up: 3.4 }, horse: 0.35 }, // a catch: freeze s, buzz, view kick; yank speeds
  hold: { horse: 4.5, lane: 5.6, slow: 16 }, // s a roped loose horse is kept beside the train; its lane (m from the line); decel when it is roped from the ground
  drag: { closing: 15, scrape: 0.6, shake: 0.035, standoff: 2.6 }, // m/s the rope reels you in; dust; view shake; where you end up behind the platform
  mash: { start: 0.12, gain: 0.15, decay: 0.3, time: 7, climb: 0.5 }, // fill per press, per second drain; s you hold on
}

// Falling off and getting back on (combat/recover.js).
export const FALL = {
  friction: 4.5, // m/s^2 a rolling player slows by
  roll: { time: 1.7, spins: 1, drop: 0.95 }, // s the tumble view lasts, full turns, m the eye falls
  rise: 0.7, // s getting up
  lost: { dist: 230, time: 70, fade: 0.9 }, // m behind the train, or s since falling: left behind -> fade out, respawn at the next station
  shake: [90, 60, 140], // vibrate
  roofHeight: 2.6, // m: a knock-down at zero health this high on the car throws you off
  ride: { top: 15.5, burst: 18.5, accel: 8, turn: 1.5, brake: 14, eye: 1.55, jumpRange: 4.2, jumpSpeed: 9, mount: 2.8, dismountStop: 1 }, // your horse: top speed (m/s), burst with RUN, accel, steering (rad/s), brake, eye above the saddle, jump to the steps, mount reach
}

// Ragdolls (bandits/ragdoll.js): a verlet body of 7 points, capped and simulated only near the camera.
export const RAGDOLL = {
  max: 2, // at once on High / Medium
  lowMax: 1,
  range: 70, // m from the camera: farther falls use the scripted tumble
  gravity: -20,
  iterations: 4,
  damping: 0.995,
  bounce: 0.28,
  friction: 0.82, // ground speed kept per bounce
  rest: 0.55, // s of stillness (speed under `still`) before it settles
  still: 0.9, // m/s
  max_time: 5, // s hard cap before it is forced to settle
}

// Shoving (combat/shove.js).
export const SHOVE = {
  key: 'KeyG',
  reach: 1.9, // m
  cone: 0.55, // dot product with the view
  cooldown: 0.65, // s
  knock: { player: 9.5, rider: 7.5, up: 2.2, time: 0.55 }, // m/s impulse; s the footing stays loose after
  edge: 1.15, // m from a roof edge: a shove toward it tips them over
  slowmo: { scale: 0.22, hold: 0.7, ease: 0.12 }, // the roof-edge moment
  hitStop: 0.08,
  vibrate: [28, 18, 40],
}

// Jumpers (bandits/jumpers.js): riders that leap onto a roof and head for a door.
export const JUMPERS = {
  chance: 0.34, // share of a rider pack that are jumpers (at least one in a pack of 4+)
  max: 2, // at once
  wait: [5, 11], // s flanking before the leap
  leap: { time: 0.85, height: 2.6 },
  walk: 2.7, // m/s along the roof
  ladder: 1.5, // s down the ladder
  door: 1.6, // s from the platform to inside
  shove: { reach: 1.7, every: [2.2, 3.4], knock: 8.5 }, // a jumper shoves you
  health: 2, // punches / shoves... one roof shove is enough near an edge; two elsewhere
  stagger: 0.8, // s a shoved jumper lets you at him
  speedLimit: 12, // m/s: no leaps above this train speed difference
}

// Bandit-side effects (combat/effects.js): pooled, with Low and High versions.
export const EFFECTS = {
  flashes: 8, // bandit muzzle flash sprites
  flashTime: 0.06,
  cracks: 24, // window crack decals (cleared at the next stop)
  tracers: 6, // High only
  tracerTime: 0.09,
  hats: 6, // flying bandit hats
}

// --- Walking on the moving train (train/riding.js, train/deck.js) ------------------
// The rider lives in the frame of the car under their feet (car space), so the
// train's motion never makes them slide or jitter; jumps hand over between cars.
export const RIDE = {
  radius: 0.28, // m: the rider's footprint against walls (a square of this half-size)
  height: 1.8, // m standing
  duckHeight: 1.15, // m ducking (low bridges will test this)
  walkSpeed: 3.6, // m/s relative to the car
  runSpeed: 6.2, // with Shift / RUN
  duckSpeed: 1.7,
  traction: 14, // 1/s the walk eases toward the stick on floors
  roofTraction: 7, // on roofs (footing is looser, so the sway can drift you)
  airAccel: 9, // m/s^2 steering in the air
  jumpSpeed: 7.6, // m/s (about 1.3 m high: tender coal to the cab roof)
  gravity: -22,
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  stepUp: 0.5, // m walked straight up (seats, the clerestory)
  snapDown: 0.35, // m stepped straight down without leaving the ground
  duckEase: 12, // 1/s
  doorAssist: 7, // 1/s pull toward the middle of a coach door while walking through
  fallKeep: 0.35, // share of the train's speed kept when falling off (then you skid to a stop)
  fallY: 0.7, // m above the rails: below every floor, so the rider has fallen off
  boardRange: 2.3, // m from a step the player can climb aboard
  boardTime: 0.45, // s the climb aboard or down takes
  leaveSafeSpeed: 3, // m/s: faster than this, stepping off is a jump with the train's speed
  ladder: { reach: 0.6, speed: 1.7, rung: 0.3, grabTime: 0.16, topTime: 0.42, autoGrab: 0.15 },
  // Balance on roofs: the body's sway pulls the rider sideways (g * sin(roll) * gain),
  // fading to nothing at the roof edge, so it drifts you but never throws you off.
  balance: { gain: 2.4, coach: 1, other: 0.6, edge: 0.5 },
  door: { range: 1.9, ease: 8, swing: 1.7 },
  feel: {
    roll: 1.3, // camera roll per radian of body sway, inside
    roofRoll: 2.6, // on a roof
    buffet: 0.007, // rad of wind buffeting on roofs at full speed
    stride: { base: 0.55, perSpeed: 0.25 }, // m per footstep = base + perSpeed * speed (m/s)
    bob: 0.032, // m eye dip per footfall walking
    runBob: 0.05, // at a run (8 m/s and up)
    bobSide: 0.016, // m side sway per step
    ladderBob: 0.035,
    stepEase: 16, // 1/s the eye catches up after stepping up or down (seats, roofs, landings)
  },
}

// Particles (particles.js). Pool size scales with the preset's `particles`.
export const PARTICLES = {
  capacity: 320,
  smoke: { life: 3.6, size: [1.4, 7.5], rise: 3.2, colorA: '#3b3631', colorB: '#a8a29a', alpha: 0.72 },
  steam: { life: 0.9, size: [0.6, 2.6], colorA: '#ffffff', colorB: '#e8eef2', alpha: 0.6 },
  dust: { life: 1.6, size: [0.8, 3.2], colorA: '#c99a68', colorB: '#d9b48a', alpha: 0.35 },
  spark: { life: 0.55, size: [0.22, 0.06], rise: -14, colorA: '#ffd890', colorB: '#ff5a1a', alpha: 1 },
  water: { life: 0.75, size: [0.16, 0.4], rise: -20, colorA: '#e6f4fa', colorB: '#9cc8de', alpha: 0.8 }, // tower splash droplets (rise < 0 = they fall)
  chip: { life: 0.7, size: [0.14, 0.1], rise: -16, colorA: '#c89a60', colorB: '#7a5432', alpha: 1 }, // wood splinters off a bullet hit
  glint: { life: 0.5, size: [0.12, 0.05], rise: -12, colorA: '#f2fbff', colorB: '#a8d0e0', alpha: 0.9 }, // glass bits
  // Smoke colour by boiler zone: tint mixed into the smoke, density (alpha x) and size x.
  smokeByZone: {
    cold: { tint: '#d8d4ce', mix: 0.85, alpha: 0.45, size: 0.6 },
    low: { tint: '#bdb8b0', mix: 0.55, alpha: 0.7, size: 0.85 },
    green: { tint: '#8f8a84', mix: 0, alpha: 1, size: 1 },
    hot: { tint: '#2a211b', mix: 0.65, alpha: 1.2, size: 1.2 },
    red: { tint: '#0d0b0a', mix: 0.85, alpha: 1.35, size: 1.35 },
    burst: { tint: '#f4f4f2', mix: 0.9, alpha: 0.9, size: 1.1 },
  },
  drag: 1.4, // 1/s
  wind: { x: 1.6, z: 0.6 }, // m/s drift
}

// --- Audio (audio/) ----------------------------------------------------------------
export const AUDIO = {
  buses: { music: 0.55, effects: 0.9, ambience: 0.6, interface: 0.8, voice: 1 },
  master: 0.9,
  maxVoices: 24,
  duck: { amount: 0.35, attack: 0.05, release: 0.6 },
  limiter: { threshold: -6, knee: 2, ratio: 20, attack: 0.003, release: 0.25 },
  // Phase 11, the canyon: one shared echo send (a delay with feedback, not a reverb per sound; the
  // whistle and gunshots feed it) and two ambience loops (outside the 24 voices, like the other loops).
  events: { rain: 0.5, sand: 0.42, fuse: 0.55, fuseRange: 140 }, // loop levels for the weather and the burning fuse (Phase 15)
  canyon: { echo: { delay: 0.27, feedback: 0.36, lowpass: 2400, level: 0.55 }, river: 0.55, wind: 0.34, riverRange: 80 },
  // Routes 3-6 ambience (Phase 16a): wind and surf levels (0..1 of AUDIO.canyon.wind / river) and the echo send, per theme.
  themes: { hills: { wind: 0.4, surf: 0, echo: 0.25 }, trestle: { wind: 0.7, surf: 0, echo: 0.45 }, pass: { wind: 1.1, surf: 0, echo: 0.5 }, coast: { wind: 0.35, surf: 0.8, echo: 0.1 } },
  panner: { refDistance: 10, rolloff: 1.1, maxDistance: 700 },
  sounds: {
    // max = simultaneous voices of that sound, cooldown = s before it may play again
    chuff: { max: 4, cooldown: 0.03, gain: 0.85, pitch: 0.06 },
    clack: { max: 8, cooldown: 0.012, gain: 0.5, pitch: 0.08 },
    shovel: { max: 2, cooldown: 0.15, gain: 0.8, pitch: 0.07 },
    coalHit: { max: 2, cooldown: 0.1, gain: 0.7, pitch: 0.06 },
    door: { max: 1, cooldown: 0.12, gain: 0.75, pitch: 0.05 },
    lever: { max: 2, cooldown: 0.06, gain: 0.45, pitch: 0.08 },
    valve: { max: 1, cooldown: 0.25, gain: 0.6, pitch: 0.05 },
    hammer: { max: 2, cooldown: 0.08, gain: 0.85, pitch: 0.06 },
    burst: { max: 1, cooldown: 1, gain: 1, pitch: 0.03, priority: 2 },
    alarm: { max: 1, cooldown: 0.9, gain: 0.8, pitch: 0, priority: 2, bus: 'interface' },
    chime: { max: 1, cooldown: 0.5, gain: 0.7, pitch: 0, bus: 'interface' },
    // Money (audio/cashAudio.js, interface bus): the count-up tick, a bounty jingle, a loss, the payout bell.
    coin: { max: 2, cooldown: 0.035, gain: 0.5, pitch: 0.03, bus: 'interface' },
    coins: { max: 1, cooldown: 0.25, gain: 0.6, pitch: 0.03, bus: 'interface' },
    cashLoss: { max: 1, cooldown: 0.2, gain: 0.7, pitch: 0.04, bus: 'interface' },
    kaching: { max: 1, cooldown: 0.6, gain: 0.75, pitch: 0, bus: 'interface' },
    // Phase 10 shop (interface bus): the till on a purchase (3 variants), tab / equip taps, a refusal.
    till: { max: 2, cooldown: 0.12, gain: 0.7, pitch: 0.04, bus: 'interface' },
    shopTap: { max: 2, cooldown: 0.04, gain: 0.4, pitch: 0.06, bus: 'interface' },
    shopNo: { max: 1, cooldown: 0.2, gain: 0.5, pitch: 0.03, bus: 'interface' },
    whistlePreview: { max: 1, cooldown: 0.4, gain: 0.6, pitch: 0, bus: 'interface' },
    rifle: { max: 2, cooldown: 0.12, gain: 1, pitch: 0.04, group: 'gun', rank: 1, echo: 1 }, // shares the 4-gun cap
    shotgun: { max: 2, cooldown: 0.12, gain: 1, pitch: 0.05, group: 'gun', rank: 1, echo: 1 }, // Part D: shares the 4-gun cap
    spyglass: { max: 1, cooldown: 0.5, gain: 0.6, pitch: 0.03, bus: 'interface' }, // Part D: the brass tube snapping open
    bolt: { max: 1, cooldown: 0.3, gain: 0.6, pitch: 0.05 },
    click: { max: 2, cooldown: 0.04, gain: 0.4, pitch: 0.05, bus: 'interface' },
    // Moving about (audio/riderAudio.js): one sound per surface, 3-5 variants each.
    step: { max: 3, cooldown: 0.07, gain: 0.42, pitch: 0.09 },
    land: { max: 2, cooldown: 0.12, gain: 0.75, pitch: 0.06 },
    rung: { max: 2, cooldown: 0.06, gain: 0.45, pitch: 0.1 },
    creak: { max: 2, cooldown: 0.3, gain: 0.45, pitch: 0.1 },
    latch: { max: 2, cooldown: 0.15, gain: 0.4, pitch: 0.08 },
    rustle: { max: 1, cooldown: 0.12, gain: 0.3, pitch: 0.1 },
    // Stations (station/, passengers/): passengers' steps never take the player's own step voices.
    pstep: { max: 2, cooldown: 0.09, gain: 0.3, pitch: 0.1 },
    bell: { max: 1, cooldown: 2.5, gain: 0.7, pitch: 0.01, priority: 1 }, // the tunnel warning: a gameplay cue, never dropped, briefly ducks the music (Phase 17b)
    chain: { max: 1, cooldown: 0.35, gain: 0.55, pitch: 0.08 },
    spout: { max: 1, cooldown: 0.3, gain: 0.7, pitch: 0.06 },
    splash: { max: 2, cooldown: 0.18, gain: 0.45, pitch: 0.12 },
    seat: { max: 1, cooldown: 0.35, gain: 0.35, pitch: 0.1 },
    paper: { max: 1, cooldown: 0.12, gain: 0.5, pitch: 0.08, bus: 'interface' }, // Wanted posters open, close, turn
    // Inspection (inspect/, audio/inspectAudio.js). Voice lines duck the music (priority 1).
    cuffs: { max: 1, cooldown: 0.25, gain: 0.8, pitch: 0.06 },
    clasp: { max: 1, cooldown: 0.2, gain: 0.7, pitch: 0.07 },
    rummage: { max: 1, cooldown: 0.2, gain: 0.45, pitch: 0.12 },
    rip: { max: 1, cooldown: 0.4, gain: 0.7, pitch: 0.08 },
    whoosh: { max: 1, cooldown: 0.25, gain: 0.45, pitch: 0.1 },
    stamp: { max: 1, cooldown: 0.25, gain: 0.85, pitch: 0.05, bus: 'interface' },
    tick: { max: 1, cooldown: 0.5, gain: 0.35, pitch: 0.02, bus: 'interface' },
    scuffle: { max: 2, cooldown: 0.12, gain: 0.55, pitch: 0.12 },
    voice: { max: 1, cooldown: 0.15, gain: 0.7, pitch: 0.06, bus: 'voice', priority: 1 }, // answers: syllable babble
    gunshot: { max: 4, cooldown: 0.08, gain: 0.95, pitch: 0.05, group: 'gun', rank: 1, echo: 1 }, // at most 4 at once (quality bar); yours outrank the bandits' in the group
    ricochet: { max: 2, cooldown: 0.1, gain: 0.5, pitch: 0.12 },
    thwack: { max: 2, cooldown: 0.1, gain: 0.7, pitch: 0.1 },
    spin: { max: 1, cooldown: 0.5, gain: 0.5, pitch: 0.04 },
    dryfire: { max: 1, cooldown: 0.12, gain: 0.6, pitch: 0.05 },
    grunt: { max: 2, cooldown: 0.18, gain: 0.75, pitch: 0.08, bus: 'voice', priority: 1 }, // struggle, protest, ow, huff
    // Bandits (Phase 7). Every gun shares the 'gun' group: 4 shots at once at most.
    bshot: { max: 4, cooldown: 0.06, gain: 0.85, pitch: 0.07, group: 'gun' }, // a bandit's six-gun (rougher, more crack)
    hoof: { max: 6, cooldown: 0.02, gain: 0.55, pitch: 0.1 },
    snort: { max: 1, cooldown: 0.8, gain: 0.5, pitch: 0.1 },
    whinny: { max: 1, cooldown: 2, gain: 0.6, pitch: 0.08 },
    yell: { max: 2, cooldown: 0.5, gain: 0.7, pitch: 0.1, bus: 'voice' }, // bandit yee-haws (no ducking: they are many)
    bgrunt: { max: 2, cooldown: 0.15, gain: 0.8, pitch: 0.1, bus: 'voice' }, // bandits hit
    thud: { max: 2, cooldown: 0.1, gain: 0.7, pitch: 0.1 }, // a body in the dust, a shot into a horse's saddle
    glass: { max: 2, cooldown: 0.08, gain: 0.55, pitch: 0.1 },
    wood: { max: 3, cooldown: 0.05, gain: 0.6, pitch: 0.12 },
    whiz: { max: 2, cooldown: 0.1, gain: 0.4, pitch: 0.15 }, // a near miss past your ear
    hurt: { max: 1, cooldown: 0.25, gain: 0.8, pitch: 0.06, bus: 'voice', priority: 1 }, // you, hit
    cower: { max: 2, cooldown: 0.6, gain: 0.5, pitch: 0.12, bus: 'voice' }, // passengers yelling
    bugle: { max: 1, cooldown: 3, gain: 0.75, pitch: 0, bus: 'interface', priority: 2 }, // bandits incoming
    // Special bandits and events (Phase 15, audio/eventAudio.js). Only `signal` (and the existing bugle) are alarms that duck; the rest are effects.
    signal: { max: 1, cooldown: 4, gain: 0.8, pitch: 0.01, bus: 'interface', priority: 2 }, // the dynamiter's whistle
    blast: { max: 1, cooldown: 1.5, gain: 0.85, pitch: 0.04, priority: 1 }, // a danger cue: ducks the music, a touch under full so the limiter is not slammed (Phase 17b)
    pin: { max: 1, cooldown: 1, gain: 0.8, pitch: 0.05 },
    shed: { max: 1, cooldown: 3, gain: 0.9, pitch: 0.03 },
    lowing: { max: 2, cooldown: 0.6, gain: 0.7, pitch: 0.08 },
    thunder: { max: 1, cooldown: 8, gain: 0.7, pitch: 0.06, bus: 'ambience' },
    shout: { max: 1, cooldown: 2, gain: 0.8, pitch: 0.05, bus: 'voice', priority: 1 }, // "Bandits!"
    // Lasso, falling, shoving (Phase 8, audio/lassoAudio.js). 3D, stereo on Low.
    whirl: { max: 1, cooldown: 0.1, gain: 0.5, pitch: 0.04 }, // one lap of the loop overhead (pitch follows the swing rate)
    throw: { max: 1, cooldown: 0.15, gain: 0.7, pitch: 0.06 }, // the loop let go
    ropeCreak: { max: 2, cooldown: 0.25, gain: 0.55, pitch: 0.1 }, // rope taking weight
    ropeSnap: { max: 1, cooldown: 0.3, gain: 0.8, pitch: 0.06, priority: 1 }, // a catch: the rope goes taut
    ropeSlap: { max: 1, cooldown: 0.2, gain: 0.5, pitch: 0.08 }, // a miss landing slack
    scrape: { max: 1, cooldown: 0.12, gain: 0.55, pitch: 0.08 }, // dragged through the dust (one-shots on top of the loop)
    shove: { max: 2, cooldown: 0.12, gain: 0.8, pitch: 0.08 }, // a shove landing
    ragThud: { max: 3, cooldown: 0.06, gain: 0.6, pitch: 0.12 }, // a ragdoll hitting the ground
    mash: { max: 1, cooldown: 0.05, gain: 0.45, pitch: 0.1, bus: 'interface' }, // a rope-climb press
  },
  drag: { gain: 0.6 }, // dust-scrape loop while you are towed
  ride: { gain: 0.55 }, // wind rush loop at a gallop on your own horse
  gallop: { gain: 0.5, range: 160 }, // far-off gallop rumble loop (the 3 nearest horses get real hoofbeats)
  hoofRange: 45, // m: hoofbeats only from horses this near
  hoofVoices: 3, // horses at once that play hoofbeats
  // Cab loops (gain 0 when idle): positioned at the engine.
  loops: { whistle: 0.75, safety: 0.55, squeal: 0.4, hiss: 0.35, roar: 0.45 },
  vibrate: { warning: [120, 70, 120], burst: [300, 100, 300], hammer: 18, clean: 12, land: 22 },
  roll: { gain: 0.35, refSpeed: 20 }, // rolling rumble loop at the engine
  wind: { gain: 0.22 },
  roofWind: { gain: 0.5, refSpeed: 22, ease: 0.4 },
  murmur: { gain: 0.32, perPerson: 0.14 }, // crowd murmur loop at the platform: level per waiting passenger (max 1)
  gush: { gain: 0.6 }, // water tower loop while it runs // extra gusty wind while on a roof, by train speed
  clatterRange: 90, // m: axles farther than this from the listener stay quiet
}

// Music (audio/music.js): layers share key and tempo; they change on bar lines.
export const MUSIC = {
  bpm: { min: 72, max: 116 }, // calm travel tempo follows the train speed
  speedForMax: 20, // m/s that plays at max bpm
  beatsPerBar: 4,
  lookahead: 0.15, // s scheduled ahead
  fade: 1.5, // beats a layer fades over
  travel: { gain: 0.5 },
  canyon: { pick: 0.3, echo: 0.13, bass: 0.7 }, // the canyon's travel variant: same tempo and key, sparser, picked, with an echoing answer
  // Routes 3-6 reuse that picked-line variant with their own colour (same tempo, key, progression): the octave of
  // the line, how loud the answer is, the bass and a thin high sparkle (snow, sea) on the off-beat.
  themes: {
    hills: { pick: 0.3, echo: 0.1, bass: 0.8, oct: 12, spark: 0 },
    trestle: { pick: 0.28, echo: 0.2, bass: 0.6, oct: 12, spark: 0 },
    pass: { pick: 0.26, echo: 0.16, bass: 0.55, oct: 24, spark: 0.1 },
    coast: { pick: 0.32, echo: 0.08, bass: 0.75, oct: 12, spark: 0.08 },
  },
  tension: { gain: 0.42 }, // low strings while boiler pressure is in the red
  station: { gain: 0.5, guitar: 0.55, harmonica: 0.32 }, // fingerpicked guitar and harmonica at a station (replaces the travel layer)
  drums: { gain: 0.55 }, // bandit attack: kick, snare and toms on the beat clock
  brass: { gain: 0.4 }, // bandit attack: brass stabs on the chord tones
  boss: { gain: 0.5 }, // the gang boss theme (Phase 17b): toms, a low brass pedal and a rising motif, same key and tempo
  fanfare: { gain: 0.7, bars: 2 }, // arrival: brass stabs and a rising line on the next bar line, two bars (Phase 9)
  fightBpm: 112, // attack tempo floor: the fight drives the beat even if the train is slow
  // Chord progression (one chord per bar): root note (MIDI) + chord tones.
  progression: [
    { root: 43, tones: [55, 59, 62, 67, 71] }, // G
    { root: 48, tones: [52, 55, 60, 64, 67] }, // C
    { root: 50, tones: [54, 57, 62, 66, 69] }, // D
    { root: 43, tones: [55, 59, 62, 67, 71] }, // G
    { root: 40, tones: [52, 55, 59, 64, 67] }, // Em
    { root: 48, tones: [52, 55, 60, 64, 67] }, // C
    { root: 50, tones: [54, 57, 62, 66, 69] }, // D
    { root: 50, tones: [54, 57, 60, 66, 69] }, // D7
  ],
}

// Adaptive quality (perf.js): sustained low frame rate steps the preset down.
export const ADAPTIVE = { targetFps: 50, coarseTargetFps: 42, window: 4, warmup: 8, up: { margin: 1.3, window: 30, cooldown: 45 } } // up (Phase 17d): after a step down, a preset is given back only when the rate holds 1.3x the target for 30 s, 45 s after the last change

// --- Physics (physics.js, player.js) ------------------------------------------
export const PHYSICS = {
  gravity: -22, // m/s^2 for dynamic bodies and the player
  fixedStep: 1 / 60, // s per physics tick; rendering interpolates between ticks
  maxSubSteps: 5, // a long frame never runs more ticks than this
  walkSpeed: 8, // m/s
  sprintSpeed: 14, // m/s with Shift held
  accel: 70, // m/s^2 toward the target velocity on the ground
  airAccel: 22, // m/s^2 steering while airborne
  decel: 60, // m/s^2 when no key is held
  turnSpeed: 12, // rad/s the body turns toward its heading
  jumpSpeed: 8.5, // m/s
  coyoteTime: 0.1, // s after leaving a ledge a jump still counts
  jumpBuffer: 0.12, // s a jump pressed before landing is remembered
  stepHeight: 0.45, // m autostep
  maxSlope: 50, // degrees the player can walk up
  snapToGround: 0.4, // m the controller stays glued to downward steps and slopes
  pushMass: 80, // kg the character weighs when shoving crates
  killY: -6, // sank this far: respawn
  duckSpeed: 3.5, // m/s on the ground while ducking
}
export const PLAYER_DIMS = { radius: 0.75, height: 1.8 } // capsule the character controller moves

// --- Look ------------------------------------------------------------------
export const RENDER = { exposure: 1.0 }
// The inspector's lantern (lighting.setFill, Phase 6): night close-ups get this much more hemisphere / environment light.
export const LIGHT_FILL = { hemi: 5, env: 3 }
export const FOG = { near: 140, far: 640 } // far follows the preset's view distance
// The two lighting moods lighting.js blends between (key N toggles).
export const TIME_OF_DAY = {
  allowNight: false, // daylight only for now: N, the touch day/night button and the "Night run" weather do nothing. true brings night back.
  transition: 2.5, // s to blend day <-> night
  day: {
    zenith: '#2f7fd6',
    horizon: '#f1d2a6',
    sunColor: '#fff0d4',
    // Sun + hemi + env together keep the pale sand (#eed39c) near its own tan;
    // much more and ACES washes it (and the props) out to grey-white.
    sunIntensity: 2.5,
    sunElevation: 42, // degrees above the horizon
    sunAzimuth: 60, // degrees, 0 = from +Z
    hemiSky: '#dcecff',
    hemiGround: '#c98f5c',
    hemiIntensity: 0.8,
    envIntensity: 0.45,
    lampIntensity: 0,
    stars: 0,
    exposure: 0.95,
  },
  night: {
    zenith: '#060a24',
    horizon: '#3a3354',
    sunColor: '#9fb4ff', // the moon
    sunIntensity: 0.55,
    sunElevation: 38,
    sunAzimuth: -60,
    hemiSky: '#3a4c80',
    hemiGround: '#2a1d1a',
    hemiIntensity: 0.35,
    envIntensity: 0.25,
    lampIntensity: 30,
    stars: 1,
    exposure: 1.15,
  },
}
export const LIGHT = {
  shadowRange: 45, // half-width of the sun's shadow box around the player
  lampColor: '#ffb35c',
  lampDistance: 22,
  // Train interior lights: switched on with the night fade so the cab and coaches stay lit like daytime inside.
  // A fixed set of point lights (never added or removed, so no shader recompiles); decay 0 = an even, day-like fill
  // that fades only near `distance`. Positions are car space (x, y, z).
  train: {
    color: '#fff0d4', // the day sun's colour
    cab: { intensity: 2.2, distance: 4.5, at: [0, 3.55, 3.55] },
    coach: { intensity: 1.7, distance: 6.5, at: [[0, 3.25, -3.2], [0, 3.25, 3.2]] },
    // The engine's headlight at night, faked (no real light): a soft additive beam cone from the lamp's lens toward `aim` and a
    // light pool on the track ahead (engine car space, front = -z). Opacities follow the night fade.
    head: { color: '#ffe2a8', lens: [0, 3.45, -5.52], aim: [0, 1.0, -40], beamLength: 18, beamRadius: 2.8, beamOpacity: 0.45, pool: { width: 6, length: 24, y: 0.32, z: -19, opacity: 1.1 } },
    // Low preset: no interior point lights; the train's materials glow faintly warm at night and the ambient fill lifts while
    // the player is inside a car (lowFill, lighting.setFill units).
    lowGlow: 0.18,
    lowGlowColor: '#ffd9a0',
    lowFill: 0.45,
    // Window glass at night: a faint warm tint only, so the outside stays visible from inside (the interior lights do the glow).
    glassGlow: 0.3,
    glassOpacity: 0.06,
  },
}

// Default (fallback) character look, used only when player.glb cannot load.
export const CHARACTER_COLORS = { skin: '#f2c79a', suit: '#2f6fd0', hair: '#4a2f1c' }

export const MATERIAL_PBR = {
  PLAYER: { roughness: 0.7, metalness: 0 },
  GROUND: { roughness: 0.95, metalness: 0 },
}

// --- Graphics presets, picked by the Bloxity graphics_quality setting ----------
export const GRAPHICS_PRESETS = {
  // view = m of terrain drawn around the train/player, scenery = density 0..1
  Low: { trainLights: false, shadows: false, shadowMap: 512, antialias: false, dpr: 1, bloom: false, particles: 0.35, view: 330, scenery: 0.4, spatialAudio: false },
  Medium: { shadows: true, shadowMap: 1024, antialias: false, dpr: 1.25, bloom: false, particles: 0.6, view: 450, scenery: 0.7, spatialAudio: true },
  High: { shadows: true, shadowMap: 2048, antialias: true, dpr: 2, bloom: true, particles: 1, view: 600, scenery: 1, spatialAudio: true },
  Ultra: { shadows: true, shadowMap: 4096, antialias: true, dpr: 2, bloom: true, particles: 1, view: 720, scenery: 1, spatialAudio: true },
}

// Bloom (postfx.js): only HDR-bright pixels (above threshold, linear, before
// tone mapping) glow: neon rails, waterfall, VIP gate, particles. Sunlit sand
// stays under the threshold.
export const BLOOM = { strength: 0.6, radius: 0.35, threshold: 2.0 }
// Neon materials (propkit.js): k = HDR colour multiplier with bloom on; with
// bloom off they are capped at plainMax so they stay coloured, not white.
export const NEON = { k: 3.5, plainMax: 1.2 }

// Phones and tablets default to a lighter preset when the portal sends no value,
// and any preset is capped there (a phone at DPR 3 renders 9x the pixels; bloom
// is a full-screen multi-pass blur, so it stays off on phones).
export const COARSE_POINTER = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
export const DEFAULT_GRAPHICS = COARSE_POINTER ? 'Medium' : 'High'
export const MOBILE_GRAPHICS_CAP = { dpr: 1.5, shadowMap: 1024, particles: 0.6, view: 480 }

// The preset to render with on this device.
export function graphicsPreset(name) {
  const p = GRAPHICS_PRESETS[name] ?? GRAPHICS_PRESETS[DEFAULT_GRAPHICS]
  if (!COARSE_POINTER) return p
  const cap = MOBILE_GRAPHICS_CAP
  return { ...p, dpr: Math.min(p.dpr, cap.dpr), shadowMap: Math.min(p.shadowMap, cap.shadowMap), bloom: false, particles: Math.min(p.particles, cap.particles), view: Math.min(p.view, cap.view) }
}

// --- Touch controls (touch.js) --------------------------------------------------
export const TOUCH = {
  deadZone: 0.12, // fraction of the joystick radius that does nothing
  lookScale: 1.5, // touch drag pixels -> look, relative to a mouse pixel
  pinchPixelsPerNotch: 30, // finger spread change that equals one wheel notch
}

// --- Camera (camera.js) -------------------------------------------------------
export const CAMERA = {
  fov: 70,
  maxPortraitFov: 100, // vertical FOV cap when the screen is taller than wide
  near: 0.08,
  far: 1200,
  pitchLimit: 1.45, // |pitch| limit looking up/down
  eyeHeight: 0.92, // eye height as a fraction of the player's (ducking) height
  stepEase: 25, // 1/s the eye eases over steps on the ground (riding is exact)
  lookSensitivity: 0.0026, // rad per pixel of mouse movement
  speedFov: 5, // degrees the FOV widens at a run
  speedEase: 3, // 1/s the speed framing eases in and out
  rollEase: 6, // 1/s the camera roll follows the car's sway
  // Landing squash: a spring on the eye height kicked by the landing speed.
  dip: { stiffness: 170, damping: 15, perSpeed: 0.2, maxKick: 3, max: 0.24 }, // kick m/s per m/s of landing speed
}

// --- Bloxity (bloxity.js, avatar/) -------------------------------------------------
// SDK setting keys this game listens for; registering a listener makes the control
// appear in the portal's settings menu.
export const SETTINGS = {
  graphics_quality: { def: DEFAULT_GRAPHICS, type: 'enum', values: ['Low', 'Medium', 'High', 'Ultra'] },
  camera_sensitivity: { def: '1', type: 'number', min: 0.1, max: 5 },
  show_fps: { def: 'false', type: 'bool' },
  // Mixer bus volumes (audio/audio.js), 0..1
  master_volume: { def: '1', type: 'number', min: 0, max: 1 },
  music_volume: { def: '1', type: 'number', min: 0, max: 1 },
  effects_volume: { def: '1', type: 'number', min: 0, max: 1 },
  ambience_volume: { def: '1', type: 'number', min: 0, max: 1 },
  interface_volume: { def: '1', type: 'number', min: 0, max: 1 },
  voice_volume: { def: '1', type: 'number', min: 0, max: 1 },
  fullscreen: { def: 'false', type: 'bool' },
}

// The base rig, measured from player.glb: origin at the feet, 6.4 units tall at bind pose.
export const RIG_HEIGHT = 6.4
// Bind-pose values of the rig nodes the SDK proportions drive.
export const RIG = { armOffsetX: 2, legOffsetX: 0.6, neckOffsetY: 0.6 }
// getProportions() ranges, straight from the SDK spec; clamped before they reach the scene graph.
export const PROPORTIONS = {
  height: { def: 1, min: 0.5, max: 1.6 },
  shoulderWidth: { def: 1, min: 0.5, max: 1.5 },
  armLength: { def: 1, min: 0.05, max: 3 },
  legOffsetX: { def: 1, min: -0.7, max: 5 },
  torsoScaleX: { def: 1, min: 0.3, max: 2 },
  neckHeight: { def: 1, min: 0.94, max: 1.2 },
  headScale: { def: 1, min: 0.3, max: 2.6 },
}

// Procedural animation (avatar/animator.js), ported from Clean Leaves for Loot.
// Rotations are radians in CHARACTER space: +X swings a limb backward, +Y yaws, +Z rolls.
const deg = (d) => (d * Math.PI) / 180
export const ANIM = {
  airborneDelay: 0.07, // s off the ground before the air pose (ignores a step down a ledge)
  // Walk -> run is one cycle at two depths; phase advances with distance travelled.
  locomotion: {
    minFrequency: 0.7,
    maxFrequency: 3.6,
    strideDistance: 3.8, // m per cycle
    idleSpeed: 0.6,
    walkSpeed: 2.5,
    runSpeed: 8,
    sprintSpeed: 13,
    hipSwing: { walk: deg(22), run: deg(42), sprint: deg(56) },
    kneeBend: { walk: deg(30), run: deg(58), sprint: deg(72) },
    armSwing: { walk: deg(18), run: deg(36), sprint: deg(52) },
    elbowBend: { walk: deg(14), run: deg(44), sprint: deg(70) },
    torsoTwist: { walk: deg(4), run: deg(7), sprint: deg(9) },
    torsoLean: { walk: deg(3), run: deg(10), sprint: deg(18) },
    headCounterTwist: { walk: deg(2), run: deg(4), sprint: deg(5) },
    torsoRoll: { walk: deg(2), run: deg(3), sprint: deg(3) },
    bob: { walk: 0.03, run: 0.07, sprint: 0.09 }, // m, on the avatar root
    bankAngle: deg(9),
    bankRate: 8,
  },
  idle: {
    breathFrequency: 0.35,
    breathAmount: deg(1.8),
    breathBob: 0.007,
    basePose: {
      ArmL1: { x: deg(-4), z: deg(8) },
      ArmL2: { x: deg(12) },
      ArmR1: { x: deg(-4), z: deg(-8) },
      ArmR2: { x: deg(12) },
      LegL1: { x: deg(-4) },
      LegR1: { x: deg(4) },
    },
  },
  airborne: {
    rise: {
      LegL1: { x: deg(-38) }, LegR1: { x: deg(8) }, LegL2: { x: deg(62) }, LegR2: { x: deg(40) },
      ArmL1: { x: deg(-40), z: deg(34) }, ArmR1: { x: deg(-30), z: deg(-34) },
      ArmL2: { x: deg(30) }, ArmR2: { x: deg(30) }, Spine1: { x: deg(6) },
    },
    fall: {
      LegL1: { x: deg(-14) }, LegR1: { x: deg(10) }, LegL2: { x: deg(22) }, LegR2: { x: deg(18) },
      ArmL1: { x: deg(-70), z: deg(40) }, ArmR1: { x: deg(-60), z: deg(-40) },
      ArmL2: { x: deg(20) }, ArmR2: { x: deg(20) }, Spine1: { x: deg(-4) },
    },
    velocityReference: 8, // m/s vertical speed that reads as fully rising / falling
  },
  landing: {
    duration: 0.16,
    pose: {
      LegL1: { x: deg(-34) }, LegR1: { x: deg(-34) }, LegL2: { x: deg(58) }, LegR2: { x: deg(58) },
      ArmL1: { x: deg(-18), z: deg(20) }, ArmR1: { x: deg(-18), z: deg(-20) }, Spine1: { x: deg(14) },
    },
    bobY: -0.2,
  },
  transitions: { toLocomotion: 0.14, toAirborne: 0.12, toLanding: 0.06 }, // s to blend a pose change
}

export const FONT_FAMILY = 'Fredoka'

export function clamp(n, min, max) {
  return n < min ? min : n > max ? max : n
}

// Coerce one raw SDK string against its SETTINGS entry.
export function coerceSetting(key, raw) {
  const spec = SETTINGS[key]
  if (!spec) return raw
  const value = raw === '' || raw == null ? spec.def : raw
  if (spec.type === 'bool') return value === 'true' || value === true
  if (spec.type === 'enum') return spec.values.includes(value) ? value : spec.def
  const n = Number(value)
  return clamp(Number.isFinite(n) ? n : Number(spec.def), spec.min, spec.max)
}

// --- Phase 13d: the crew (co-op) rules the server applies (shared/crewSim.js) --------------------------
export const CREW = {
  // Soft claims on a shared job (nobody is locked out for good: a claim lapses `ttl` s after its last use).
  claims: { patch: 3, inspect: 20, rider: 1 },
  // Personal-bonus points (they only split the 30% personal pool, they are not extra money). Outlaws
  // caught and bandits dropped already count their bounty / drop value (economy.js).
  tally: { smooth: 30, greenEvery: 10, green: 6, cleanShovel: 4, rescue: 40 },
  controlWindow: 8, // s after touching an engine control that a seat counts as the one driving
  outlawsMax: 4, // the most outlaws a stop can hold (OUTLAWS.perStation): a manifest above this is refused
  wrongMax: 3, // wrong arrests the room accepts per stop
  robbedMax: 2, // escaped outlaws that rob the cash box per stop
  attackExclude: 140, // m either side of the canyon bridge where the room starts no attack
  hold: 60, // s a dropped player's seat is kept
  recall: { cost: 20, after: 4, gap: 5 }, // team recall: $ from the cash box, s a seat must have been off the train, s between two recalls
  rescue: { after: 1.5, again: 20, gap: 4 }, // s a faller must lie before a rope counts; s before the same seat can be 'rescued' again; s between one rescuer's ropes
}

