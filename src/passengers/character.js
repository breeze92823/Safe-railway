import { CHARACTER, DISGUISE, OUTLAWS, PASSENGERS } from '../config.js'

// Characters from parts. A character record is:
//   - the body and clothes (the Phase 4 look fields: build, scale, colours, hat, bag...)
//   - `face`: the TRUE face, built from part variants (shape, eyes, brows, nose,
//     mouth, ears), hair (colour + style), facial hair and marks (scar, gold tooth,
//     tattoo, missing finger, age, freckles, limp). Posters are drawn from this.
//   - `disguise`: null or { kind, ... } for an outlaw in disguise.
//   - visible fields (hair, browColor, roots, facial, facialColor, bald, items...)
//     which say what is DRAWN: the true face with honest items or the disguise on top.
//   - `outlaw`: null or { name, crime, traits[], atoms[] } for someone on a poster.
// Sides are the character's own (L = their left).

const pick = (rand, list) => list[Math.floor(rand() * list.length)]
const side = (rand) => (rand() < 0.5 ? 'L' : 'R')
const other = (s) => (s === 'L' ? 'R' : 'L')
const WORD = { L: 'left', R: 'right' }
const art = (w) => (/^[aeiou]/.test(w) ? `an ${w}` : `a ${w}`)
const C = CHARACTER
const K = C.colors

function trueFace(rand, female, old) {
  const P = C.parts
  const O = C.odds
  const [hair, hairName] = old ? pick(rand, C.grey) : pick(rand, C.hair)
  const bald = !female && old && rand() < O.bald
  const marks = rand
  return {
    shape: Math.floor(rand() * P.shapes),
    eyes: Math.floor(rand() * P.eyes),
    brows: Math.floor(rand() * P.brows),
    nose: Math.floor(rand() * P.noses),
    mouth: Math.floor(rand() * P.mouths),
    ears: Math.floor(rand() * P.ears),
    hair,
    hairName,
    style: female ? 'bun' : bald ? 'bald' : !old && rand() < O.receding ? 'receding' : 'short',
    facial: female ? 'none' : pick(rand, ['none', 'none', 'moustache', 'moustache', 'beard', 'chops', rand() < O.stubble * 4 ? 'stubble' : 'none']),
    scar: marks() < O.scar ? pick(rand, ['eyeL', 'eyeR', 'cheekL', 'cheekR', 'chin']) : null,
    goldTooth: marks() < O.goldTooth,
    tattoo: marks() < O.tattoo ? { at: pick(rand, ['wristL', 'wristR', 'neck']), motif: pick(rand, ['snake', 'anchor', 'heart', 'skull']) } : null,
    missingFinger: marks() < O.missingFinger ? side(rand) : null,
    limp: marks() < O.limp ? side(rand) : null,
    age: old ? 0.6 + rand() * 0.4 : rand() * 0.35,
    freckles: rand() < O.freckles,
  }
}

// A random character (honest unless made into an outlaw below).
export function makeCharacter(rand, opts = {}) {
  const P = PASSENGERS.palette
  const female = opts.female ?? rand() < 0.4
  const old = opts.old ?? rand() < C.odds.old
  const c = {
    seed: Math.floor(rand() * 1e9), // the painters' own random strokes (stubble, freckles, pencil wobble)
    female,
    scale: PASSENGERS.height[0] + rand() * (PASSENGERS.height[1] - PASSENGERS.height[0]) - (female ? 0.04 : 0),
    build: 0.85 + rand() * 0.4,
    headScale: 0.95 + rand() * 0.14,
    skin: pick(rand, P.skin),
    coat: pick(rand, P.coat),
    shirt: pick(rand, rand() < 0.75 ? P.shirtPlaid : P.shirt),
    trousers: pick(rand, P.trousers),
    dress: pick(rand, P.dress),
    hatColor: pick(rand, P.hat),
    tie: pick(rand, P.tie),
    bagColor: pick(rand, P.bag),
    boot: pick(rand, P.boot),
    hat: female ? pick(rand, ['bonnet', 'bonnet', 'none', 'cowboy']) : pick(rand, ['bowler', 'cowboy', 'cowboy', 'cowboy', 'wide', 'top', 'cap', 'none']),
    tails: !female && rand() < 0.18, // long frock coat (most wear a shirt and vest)
    shirtPattern: rand() < 0.5 ? 1 : rand() < 0.45 ? 2 : 0, // plaid, gingham or plain
    dressPattern: rand() < 0.35 ? 2 : 0,
    vest: !female && rand() < 0.7,
    vestColor: pick(rand, P.vest),
    buckle: !female && rand() < 0.8,
    neckerchief: !female && rand() < 0.45 ? pick(rand, P.neckerchief) : null,
    bag: pick(rand, ['none', 'case', 'case', 'carpet']),
    watch: !female && rand() < 0.5,
    pace: 0.9 + rand() * 0.25,
    face: trueFace(rand, female, old),
    disguise: null,
    outlaw: null,
    items: {}, // what is worn: specs, patch (side), gloves (colour), cane (hand side), bandana ('up'|'neck'), costume, heavyBoots
  }
  // Honest items, worn for real.
  const I = C.items
  const it = c.items
  if (rand() < I.spectacles) it.specs = true
  if (rand() < I.gloves) it.gloves = pick(rand, K.glove)
  if (c.face.limp || rand() < I.cane) {
    it.cane = c.face.limp ? other(c.face.limp) : side(rand)
    if (!c.face.limp && rand() < 0.7) c.face.limp = other(it.cane) // most who carry a cane limp a little
  }
  if (rand() < I.eyepatch) it.patch = c.face.scar === 'eyeL' ? 'L' : c.face.scar === 'eyeR' ? 'R' : side(rand) // honest: over the hurt eye
  if (!female) {
    const r = rand()
    if (r < I.bandanaUp) it.bandana = 'up'
    else if (r < I.bandanaUp + I.bandanaNeck) it.bandana = 'neck'
    if (rand() < I.heavyBoots) it.heavyBoots = true
    const cr = rand()
    if (cr < I.preacher) costume(c, 'preacher')
    else if (cr < I.preacher + I.doctor) costume(c, 'doctor')
  }
  if (it.cane && c.bag !== 'none' && it.cane === 'R') c.bag = 'none' // one hand for the cane, the bag in the other is fine
  return finish(c)
}

function costume(c, kind) {
  c.items.costume = kind
  if (kind === 'preacher') {
    c.coat = K.preacher
    c.shirt = K.preacher
    c.tie = K.preacher
    c.hat = 'preacher'
    c.hatColor = K.preacher
    c.tails = true
    c.bag = 'book'
    c.bagColor = '#1a1414'
    c.watch = false
  } else if (kind === 'doctor') {
    c.coat = K.doctor
    c.hat = 'top'
    c.hatColor = '#1c1a1a'
    c.bag = 'doctor'
    c.bagColor = '#141212'
    c.tails = true
  }
}

// Visible fields from the true face, the items and the disguise.
function finish(c) {
  const f = c.face
  const d = c.disguise
  c.hair = f.hair
  c.browColor = f.hair
  c.roots = null
  c.bald = f.style === 'bald'
  c.receding = f.style === 'receding'
  c.facial = f.facial
  c.facialColor = f.hair
  c.facialTilt = 0
  c.facialShift = 0
  c.limpSwitch = false
  if (d) {
    if (d.kind === 'beard') {
      c.facial = 'beard'
      c.facialColor = d.color
      c.facialTilt = d.tilt
      c.facialShift = d.shift
    } else if (d.kind === 'dye') {
      c.hair = d.color
      c.browColor = d.color
      c.facialColor = d.color // whiskers dyed too: only the roots give it away
      c.roots = f.hair // grey or red roots at the hairline
    } else if (d.kind === 'cane') {
      c.limpSwitch = true
    }
  }
  return c
}

// --- Outlaws -------------------------------------------------------------------------

// The outlaw under the disguise (Phase 7: one let through throws it off aboard): the
// true face, plain trail clothes, a cowboy hat (unless the bald head was the secret).
export function unmask(look) {
  const c = { ...look, face: { ...look.face }, items: {}, disguise: null }
  const kind = look.disguise?.kind
  if (kind === 'lady') {
    c.female = false
    c.hat = 'cowboy'
    c.scale = Math.min(c.scale, PASSENGERS.height[1])
  }
  if (kind === 'preacher' || kind === 'doctor') {
    c.tails = false
    c.coat = K.doctor
    c.hat = 'cowboy'
    c.hatColor = '#3a2c20'
  }
  if (kind === 'hat') c.hat = 'none'
  if (c.hat === 'bonnet') c.hat = 'cowboy'
  c.bag = 'none'
  c.watch = false
  c.vest = true
  c.items.heavyBoots = look.items.heavyBoots
  if (kind === 'bandana') c.items.bandana = 'up' // the bandana stays up: a bandit's habit
  return finish(c)
}

// The true-face setup each disguise needs, then the disguise itself.
const SETUP = {
  beard(c, rand) {
    c.face.facial = rand() < 0.6 ? 'none' : 'stubble'
    const [h, n] = pick(rand, [C.hair[4], C.hair[5], C.hair[6], C.grey[0], C.grey[2]]) // fair, sandy, red or grey: a dark beard shows up against the brows
    c.face.hair = h
    c.face.hairName = n
    return { kind: 'beard', color: pick(rand, DISGUISE.fakeBeard), tilt: DISGUISE.beardTilt * (rand() < 0.5 ? -1 : 1), shift: DISGUISE.beardShift * (rand() < 0.5 ? -1 : 1) }
  },
  hat(c, rand) {
    c.face.style = 'bald'
    if (c.face.facial === 'none') c.face.facial = pick(rand, ['moustache', 'chops', 'none'])
    c.hat = pick(rand, ['bowler', 'cowboy', 'top'])
    return { kind: 'hat' }
  },
  dye(c, rand) {
    const [h, n] = rand() < 0.65 ? pick(rand, C.grey) : C.hair[6]
    c.face.hair = h
    c.face.hairName = n
    if (c.face.style === 'bald') c.face.style = 'short'
    if (c.hat === 'bonnet' || c.hat === 'cap') c.hat = 'none' // keep the hairline (and its roots) in view
    return { kind: 'dye', color: pick(rand, DISGUISE.dye) }
  },
  patch(c, rand) {
    const s = side(rand)
    c.face.scar = `eye${s}`
    c.items.patch = other(s) // over the wrong eye
    return { kind: 'patch', side: other(s) }
  },
  specs(c, rand) {
    c.face.scar = `cheek${side(rand)}`
    c.items.specs = true
    return { kind: 'specs' }
  },
  gloves(c, rand) {
    if (rand() < 0.5) c.face.missingFinger = side(rand)
    else c.face.tattoo = { at: `wrist${side(rand)}`, motif: pick(rand, ['snake', 'anchor', 'skull', 'heart']) }
    c.items.gloves = pick(rand, K.gloveLight) // pale kid gloves: the ink and the empty finger show against them
    return { kind: 'gloves' }
  },
  preacher(c, rand) {
    c.face.goldTooth = true
    costume(c, 'preacher')
    c.items.heavyBoots = true
    return { kind: 'preacher' }
  },
  doctor(c, rand) {
    c.face.goldTooth = true
    costume(c, 'doctor')
    c.items.heavyBoots = true
    return { kind: 'doctor' }
  },
  lady(c, rand) {
    c.face.goldTooth = true
    c.face.facial = rand() < 0.5 ? 'stubble' : 'none'
    c.face.style = 'short'
    c.female = true // dressed as one
    c.scale = PASSENGERS.height[1] * DISGUISE.ladyHeight
    c.build = Math.max(c.build, 1.08)
    c.hat = 'bonnet'
    c.tails = false
    c.watch = false
    c.bag = pick(rand, ['carpet', 'none'])
    c.items.heavyBoots = true
    c.items.bandana = undefined
    return { kind: 'lady' }
  },
  bandana(c, rand) {
    c.face.tattoo = { at: 'neck', motif: pick(rand, ['snake', 'skull', 'anchor']) }
    c.items.bandana = 'up'
    c.bandanaColor = pick(rand, K.bandana.slice(0, 2)) // red or blue: never mistaken for a beard
    return { kind: 'bandana', accent: pick(rand, OUTLAWS.accents) }
  },
  cane(c, rand) {
    const s = side(rand)
    c.face.limp = s
    c.items.cane = other(s)
    if (c.bag !== 'none' && c.items.cane === 'R') c.bag = 'none'
    return { kind: 'cane' }
  },
}

// Trait atoms: what a poster can say, and what a look-alike can share.
function atomsOf(c) {
  const f = c.face
  const a = []
  if (f.scar) a.push({ k: 'scar', at: f.scar })
  if (f.goldTooth) a.push({ k: 'goldTooth' })
  if (f.tattoo) a.push({ k: 'tattoo', at: f.tattoo.at, motif: f.tattoo.motif })
  if (f.missingFinger) a.push({ k: 'finger', side: f.missingFinger })
  if (f.limp) a.push({ k: 'limp', side: f.limp })
  if (f.style === 'bald') a.push({ k: 'bald' })
  a.push({ k: 'hair', name: f.hairName, color: f.hair })
  if (f.facial === 'moustache' || f.facial === 'chops' || f.facial === 'beard') a.push({ k: 'facial', facial: f.facial })
  if (f.facial === 'none' && !c.female) a.push({ k: 'shaven' })
  if (f.ears === 2) a.push({ k: 'ears' })
  if (f.nose === 3) a.push({ k: 'nose' })
  if (f.freckles) a.push({ k: 'freckles' })
  if (c.scale > PASSENGERS.height[1] - 0.02) a.push({ k: 'tall' })
  if (c.build > 1.15) a.push({ k: 'heavy' })
  return a
}

const SCAR_TEXT = { eyeL: 'Scar across the left eye', eyeR: 'Scar across the right eye', cheekL: 'Scar on the left cheek', cheekR: 'Scar on the right cheek', chin: 'Scar on the chin' }
function traitText(a, c) {
  switch (a.k) {
    case 'scar':
      return SCAR_TEXT[a.at]
    case 'goldTooth':
      return 'A gold tooth'
    case 'tattoo':
      return a.at === 'neck' ? `Tattoo of ${art(a.motif)} on the neck` : `Tattoo of ${art(a.motif)}, ${WORD[a.at.slice(5)]} wrist`
    case 'finger':
      return `Missing a finger, ${WORD[a.side]} hand`
    case 'limp':
      return `Walks with a limp (${WORD[a.side]} leg)`
    case 'bald':
      return 'Bald as an egg'
    case 'hair':
      return a.name === 'grey' || a.name === 'white' ? `${a.name === 'white' ? 'White' : 'Grey'} haired` : a.name === 'red' ? 'Red haired' : `${a.name[0].toUpperCase()}${a.name.slice(1)} hair`
    case 'facial':
      return a.facial === 'moustache' ? 'Wears a moustache' : a.facial === 'chops' ? 'Mutton-chop whiskers' : 'Full beard'
    case 'shaven':
      return 'Clean-shaven'
    case 'ears':
      return 'Big ears'
    case 'nose':
      return 'Hooked nose'
    case 'freckles':
      return 'Freckled face'
    case 'tall':
      return c.female && !c.disguise ? 'Tall woman' : 'Tall, over six foot'
    case 'heavy':
      return 'Heavy-set'
    case 'accent':
      return `Talks with ${a.accent}`
  }
  return ''
}

// The atom a disguise's tell points at: always on the poster.
const KEY = { beard: 'hair', hat: 'bald', dye: 'hair', patch: 'scar', specs: 'scar', gloves: ['finger', 'tattoo'], preacher: 'goldTooth', doctor: 'goldTooth', lady: 'goldTooth', bandana: 'tattoo', cane: 'limp' }

// An outlaw with this disguise kind ('plain' = none). Its poster traits come from the true face.
export function makeOutlaw(rand, kind) {
  const female = kind !== 'plain' && !DISGUISE.femaleKinds.includes(kind) ? false : rand() < OUTLAWS.female
  const c = makeCharacter(rand, { female, old: kind === 'hat' ? true : undefined })
  c.items = {} // outlaws wear only what the disguise needs
  if (kind === 'plain') {
    // Undisguised: make sure the face has something to recognise.
    if (!c.face.scar && !c.face.tattoo && !c.face.goldTooth) {
      const r = rand()
      if (r < 0.4) c.face.scar = pick(rand, ['eyeL', 'eyeR', 'cheekL', 'cheekR', 'chin'])
      else if (r < 0.7) c.face.goldTooth = true
      else c.face.tattoo = { at: pick(rand, ['wristL', 'wristR', 'neck']), motif: pick(rand, ['snake', 'anchor', 'skull', 'heart']) }
    }
    if (c.face.limp) c.items.cane = other(c.face.limp)
  } else {
    c.disguise = SETUP[kind](c, rand)
  }
  const atoms = atomsOf(c)
  if (c.disguise?.accent) atoms.push({ k: 'accent', accent: c.disguise.accent })
  // Pick traits: the disguise's key atom first, then marks, then the rest.
  const n = OUTLAWS.traits[0] + Math.floor(rand() * (OUTLAWS.traits[1] - OUTLAWS.traits[0] + 1))
  const key = KEY[kind]
  const keys = Array.isArray(key) ? key : key ? [key] : []
  const chosen = []
  for (const a of atoms) if (keys.includes(a.k) && chosen.length < n) chosen.push(a)
  if (kind === 'lady') {
    const t = atoms.find((a) => a.k === 'tall')
    if (t && !chosen.includes(t)) chosen.push(t)
  }
  if (kind === 'bandana') chosen.push(atoms.find((a) => a.k === 'accent'))
  const rank = (a) => (['scar', 'goldTooth', 'tattoo', 'finger', 'limp', 'bald'].includes(a.k) ? 0 : a.k === 'hair' ? 1 : 2) + rand() * 0.9
  const rest = atoms.filter((a) => !chosen.includes(a) && !(kind === 'beard' && (a.k === 'shaven' || a.k === 'facial')) && !(kind === 'lady' && (a.k === 'shaven' || a.k === 'facial')))
  rest.sort((a, b) => rank(a) - rank(b))
  while (chosen.length < n && rest.length) chosen.push(rest.shift())
  const first = pick(rand, c.female && kind !== 'lady' ? OUTLAWS.firstF : OUTLAWS.first)
  const nick = rand() < OUTLAWS.nickChance ? ` "${pick(rand, OUTLAWS.nick)}"` : ''
  c.outlaw = {
    name: `${first}${nick} ${pick(rand, OUTLAWS.last)}`,
    crime: pick(rand, OUTLAWS.crimes),
    kind,
    atoms: chosen,
    traits: chosen.map((a) => traitText(a, c)),
  }
  return finish(c)
}

// Makes an honest character look a bit like an outlaw: shares 1-2 of the poster's
// atoms (never all of them), so a single matching trait is never proof.
export function shareTraits(c, outlaw, rand) {
  const atoms = outlaw.outlaw.atoms.filter((a) => a.k !== 'accent')
  const n = Math.min(atoms.length - 1, 1 + (rand() < 0.4 ? 1 : 0))
  const order = atoms.slice().sort(() => rand() - 0.5)
  const f = c.face
  let shared = 0
  for (const a of order) {
    if (shared >= n) break
    switch (a.k) {
      case 'scar':
        f.scar = rand() < 0.5 ? a.at : a.at.endsWith('L') ? a.at.slice(0, -1) + 'R' : a.at.endsWith('R') ? a.at.slice(0, -1) + 'L' : a.at
        break
      case 'goldTooth':
        f.goldTooth = true
        break
      case 'tattoo':
        f.tattoo = { at: a.at, motif: rand() < 0.5 ? a.motif : pick(rand, ['snake', 'anchor', 'heart', 'skull']) }
        break
      case 'finger':
        f.missingFinger = a.side
        break
      case 'limp':
        f.limp = a.side
        c.items.cane = other(a.side)
        if (c.bag !== 'none' && c.items.cane === 'R') c.bag = 'none'
        break
      case 'bald':
        if (c.female) continue
        f.style = 'bald'
        if (c.hat === 'none' || c.hat === 'cap') c.hat = 'bowler'
        break
      case 'hair':
        f.hair = a.color
        f.hairName = a.name
        break
      case 'facial':
        if (c.female) continue
        f.facial = a.facial
        break
      case 'tall':
        c.scale = Math.max(c.scale, PASSENGERS.height[1])
        break
      default:
        continue
    }
    shared++
  }
  return finish(c)
}

// The station's sheriff (Phase 6): tall, a dark duster, a cowboy hat, a moustache and the star.
export function makeSheriff(rand) {
  const c = makeCharacter(rand, { female: false, old: false })
  c.items = {}
  c.scale = PASSENGERS.height[1]
  c.build = 1.12
  c.coat = '#3a2c22'
  c.trousers = '#2e2620'
  c.hat = 'cowboy'
  c.hatColor = '#3a2a1e'
  c.tails = true
  c.bag = 'none'
  c.watch = false
  c.badge = true
  c.face.facial = 'moustache'
  c.face.scar = null
  c.face.tattoo = null
  c.face.goldTooth = false
  c.face.missingFinger = null
  c.face.limp = null
  c.sheriff = true
  return finish(c)
}

// Old Gus (Phase 12): the fireman. Fixed look (a made one, never random): grey beard, soot-dark cap,
// red shirt under a leather vest, stocky and short. One pooled passenger slot like the sheriff.
export function makeGus(rand) {
  const c = makeCharacter(rand, { female: false, old: true })
  c.items = {}
  c.scale = PASSENGERS.height[0]
  c.build = 1.18
  c.headScale = 1.06
  c.skin = '#d9a77c'
  c.shirt = '#b8322a'
  c.shirtPattern = 2
  c.vest = true
  c.vestColor = '#4a3326'
  c.neckerchief = '#d8c8a0'
  c.coat = '#4a3426'
  c.trousers = '#2c2a2e'
  c.boot = '#2a1f18'
  c.hat = 'cap'
  c.hatColor = '#34302c'
  c.tails = false
  c.bag = 'none'
  c.watch = false
  c.female = false
  c.face.facial = 'beard'
  c.face.hair = '#c9c4ba'
  c.face.scar = null
  c.face.tattoo = null
  c.face.goldTooth = false
  c.face.missingFinger = null
  c.face.limp = null
  c.gus = true
  return finish(c)
}

// Honest passenger look for the station (optionally sharing traits with one outlaw).
export const describe = (c) => (c.outlaw ? `${c.outlaw.name} (${c.outlaw.kind})` : 'honest')
