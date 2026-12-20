import { INSPECTION, OUTLAWS, STATION } from '../config.js'

// What a passenger carries and says, made once from the same seeded random as their
// look (populate in passengers.js, before they are dressed, since it may hand an
// outlaw a bag): ticket and ID papers, the answer to "Where are you headed?" and the
// voice it is said in, the bag's contents, how hard they sweat, whether they will
// take their hat off. Honest passengers carry harmless oddities (a torn corner, a
// coffee ring, a crooked but true stamp); outlaws may carry forged papers, name a
// town off the line, or pack a red flag. None of it is ever all there at once.

const I = INSPECTION
const pick = (rand, list) => list[Math.floor(rand() * list.length)]

// The railway's stamp: one colour, emblem and border for the whole line.
export function makeLineStamp(rand) {
  const [color, colorName] = pick(rand, I.stamp.colors)
  return { color, colorName, emblem: pick(rand, I.stamp.emblems), border: pick(rand, I.stamp.borders) }
}

// A forged stamp: exactly one thing wrong.
function forgeStamp(rand, s) {
  const out = { ...s }
  const r = rand()
  if (r < 0.34) {
    const [c, n] = pick(rand, I.stamp.colors.filter(([c]) => c !== s.color))
    out.color = c
    out.colorName = n
  } else if (r < 0.67) out.emblem = pick(rand, I.stamp.emblems.filter((e) => e !== s.emblem))
  else out.border = pick(rand, I.stamp.borders.filter((b) => b !== s.border))
  return out
}

// The next stops after station st (the notice board lists these).
export function lineStops(st) {
  const N = STATION.names
  const out = []
  for (let k = 1; k <= I.stops; k++) out.push(N[(st.nameIndex + k) % N.length])
  return out
}

// What each voice adds to a line (the bandana outlaw's accent is on the poster).
const DIALECT = {
  'a Texas drawl': { pre: ['Well, ', "Why, y'all, ", ''], post: [", partner.", '', ", y'hear."] },
  'an Irish brogue': { pre: ['Ah, ', 'Sure, ', ''], post: [', so it is.', ', to be sure.', ''] },
  'a Missouri twang': { pre: ['Reckon ', 'Shucks, ', ''], post: [', I reckon.', '', ', mister.'] },
  'a soft Southern voice': { pre: ['Why, ', 'Oh, ', ''], post: [', sugar.', ', if you please.', ''] },
}
function say(rand, voice, text) {
  const d = DIALECT[voice]
  if (!d) return text
  const pre = pick(rand, d.pre)
  if (pre && /^(Going|Just|Headed)\b/.test(text)) text = text[0].toLowerCase() + text.slice(1) // "Reckon going home..."
  let t = pre + text
  const post = pick(rand, d.post)
  if (post) t = t.replace(/[.!?]$/, '') + post
  return t[0].toUpperCase() + t.slice(1)
}

const NTH = ['', 'one stop', 'two stops', 'three stops', 'four stops']
function honestLine(rand, town, k) {
  if (k === 1) return pick(rand, [`${town}. That's the next stop.`, `Just to ${town}, next stop.`, `${town}, sir. Only the one stop.`])
  return pick(rand, [`${town}, sir. ${NTH[k][0].toUpperCase()}${NTH[k].slice(1)} on.`, `Going home to ${town}.`, `${town}. Got kin there.`, `${town}, on business.`])
}

function personName(rand, female) {
  const N = I.names
  return `${pick(rand, female ? N.firstF : N.first)} ${pick(rand, N.last)}`
}
// A name that does not match: another surname, or one letter off.
function misName(rand, name) {
  const [first, last] = name.split(' ')
  if (rand() < 0.5) return `${first} ${pick(rand, I.names.last.filter((l) => l !== last))}`
  const swaps = { a: 'e', e: 'a', o: 'u', i: 'y', t: 'tt', r: 'rr', l: 'll', n: 'nn' }
  for (let i = last.length - 1; i > 0; i--) {
    const c = last[i]
    if (swaps[c]) return `${first} ${last.slice(0, i)}${swaps[c]}${last.slice(i + 1)}`
  }
  return `${first} ${last}e`
}

const ODDITIES = ['torn', 'coffee', 'crease', 'faded', 'crooked', 'smudge']
function oddities(rand, chance) {
  const out = []
  if (rand() < chance) out.push(pick(rand, ODDITIES))
  if (rand() < chance * 0.35) out.push(pick(rand, ODDITIES))
  return out
}

// Bag contents. Each item: { kind, caption, flag (red flag), hidden (under clutter) }.
const CLUTTER = [
  ['shirt', 'A spare shirt, neatly folded.'],
  ['socks', 'Wool socks.'],
  ['novel', 'A dime novel, well thumbed.'],
  ['letters', 'Letters from home, tied with string.'],
  ['comb', 'A comb and a bar of soap.'],
  ['bread', 'Bread and cheese wrapped in a cloth.'],
  ['cup', 'A tin cup.'],
  ['harmonica', 'A harmonica.'],
  ['bible', 'A small Bible.'],
  ['tobacco', 'A tobacco tin.'],
  ['scarf', 'A wool scarf.'],
]
function packBag(rand, look, name, outlaw, flag) {
  const items = []
  const n = 5 + Math.floor(rand() * 3)
  const pool = CLUTTER.slice()
  for (let i = 0; i < n && pool.length; i++) {
    const [kind, caption] = pool.splice(Math.floor(rand() * pool.length), 1)[0]
    items.push({ kind, caption, flag: false, clutter: true })
  }
  if (look.items.costume === 'doctor' && !outlaw) items.push({ kind: 'medicine', caption: 'Medicine bottles and a stethoscope.', flag: false })
  if (rand() < 0.4) items.push({ kind: 'purse', caption: 'A coin purse: a few dollars for the trip.', flag: false })
  if (!outlaw && rand() < I.honest.pistol) items.push({ kind: 'pistol', caption: `A revolver, with a signed permit: "${name}, ranch hand."`, flag: false })
  if (!outlaw && rand() < 0.15) items.push({ kind: 'rope', caption: 'A coil of rope. A lasso, by the look of it.', flag: false })
  if (outlaw) {
    if (rand() < 0.5) items.push(rand() < 0.5 ? { kind: 'pistol', caption: 'A loaded revolver. No permit.', flag: false } : { kind: 'pistol', caption: `A revolver, with a signed permit: "${name}, cattle buyer."`, flag: false })
    if (flag === 'dynamite') items.push({ kind: 'dynamite', caption: 'Three sticks of dynamite, the fuses trimmed short.', flag: true })
    else if (flag === 'ropeMask') {
      items.push({ kind: 'rope', caption: 'A coil of rope.', flag: true })
      items.push({ kind: 'mask', caption: 'A black cloth mask with eye holes cut in it.', flag: true })
    } else if (flag === 'gold') items.push({ kind: 'gold', caption: 'A heavy sack of gold coins. Far more than any fare.', flag: true })
    else if (flag === 'poster') items.push({ kind: 'poster', caption: `A folded Wanted poster: ${look.outlaw.name}.`, flag: true, name: look.outlaw.name })
  }
  return items
}

// The dossier. line: { stamp, stops, here }.
export function makeDossier(rand, look, line) {
  const O = I.outlaw
  const outlaw = !!look.outlaw
  const female = look.female
  const d = {
    name: '',
    ticket: null,
    id: null,
    voice: null,
    answer: '',
    bad: null, // dev: why an outlaw's answer is wrong
    forged: null, // dev: 'name' | 'stamp' | 'realName'
    bag: null,
    flag: null,
    nerves: 0,
    hatRefuse: false,
    canHat: look.hat !== 'none',
    canBeard: look.items.bandana !== 'up' && (look.facial === 'beard' || look.facial === 'chops' || look.facial === 'moustache'),
  }
  // Outlaws carry at most O.maxExtra tells beyond their disguise, so no one check is always enough.
  let extra = 0
  const roll = (p) => outlaw && extra < O.maxExtra && rand() < p && ++extra > 0
  // Name: an alias for outlaws (sometimes, carelessly, their own).
  if (roll(O.realName)) {
    d.name = look.outlaw.name.replace(/ ".*" /, ' ')
    d.forged = 'realName'
  } else d.name = personName(rand, female)
  // Destination and the answer.
  const stops = line.stops
  const k = 1 + Math.floor(rand() * stops.length)
  const to = stops[k - 1]
  let line1 = honestLine(rand, to, k)
  let ticketTo = to
  if (roll(O.badAnswer)) {
    const r = rand()
    if (r < 0.4) {
      const town = pick(rand, I.offLine)
      line1 = pick(rand, [`${town}, sir.`, `Headed to ${town}.`, `${town}. Business there.`])
      d.bad = 'offLine'
    } else if (r < 0.7) {
      const later = stops[1 + Math.floor(rand() * (stops.length - 1))]
      line1 = pick(rand, [`${later}. That's the next stop, ain't it?`, `Just to ${later}, next stop.`])
      ticketTo = later
      d.bad = 'wrongNext'
    } else {
      const other = pick(rand, stops.filter((s) => s !== to))
      line1 = honestLine(rand, other, stops.indexOf(other) + 1)
      d.bad = 'ticket' // names another stop than the ticket says
    }
  }
  // Voice: the bandana outlaw has the poster's accent; others may have one of their own.
  if (look.disguise?.kind === 'bandana') d.voice = look.disguise.accent
  else if (rand() < 0.35) d.voice = pick(rand, OUTLAWS.accents)
  d.answer = say(rand, d.voice, line1)
  // Papers.
  let ticketName = d.name
  let stamp = line.stamp
  if (!d.forged && roll(O.forged)) {
    if (rand() < 0.5) {
      ticketName = misName(rand, d.name)
      d.forged = 'name'
    } else {
      stamp = forgeStamp(rand, line.stamp)
      d.forged = 'stamp'
    }
  }
  const chance = outlaw ? I.honest.oddity * 0.5 : I.honest.oddity
  d.ticket = { name: ticketName, from: line.here, to: ticketTo, stamp, odd: oddities(rand, chance), no: 1000 + Math.floor(rand() * 8999) }
  d.id = { name: d.name, age: Math.round(21 + look.face.age * 48 + rand() * 4), home: pick(rand, I.homes), odd: oddities(rand, chance * 0.7), female }
  // Bag: outlaws often carry one (dressed before this is read).
  if (outlaw && look.bag === 'none' && !(look.items.cane === 'R') && rand() < O.bag) look.bag = look.female ? 'carpet' : rand() < 0.5 ? 'case' : 'carpet'
  if (look.bag !== 'none' && look.bag !== 'book' && roll(O.bagFlag)) d.flag = pick(rand, ['dynamite', 'ropeMask', 'gold', 'poster'])
  if (look.bag !== 'none' && look.bag !== 'book') d.bag = packBag(rand, look, d.name, outlaw, d.flag)
  // Nerves and the hat.
  const [n0, n1] = outlaw ? O.nerves : rand() < I.honest.jittery ? [0.5, 0.8] : I.honest.nerves
  d.nerves = n0 + rand() * (n1 - n0)
  d.hatRefuse = outlaw && look.disguise?.kind === 'hat'
  return d
}
