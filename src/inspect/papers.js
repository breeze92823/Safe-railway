import { CHARACTER, INSPECTION, WANTED } from '../config.js'
import { mulberry32 } from '../textures.js'

// Paper painters (canvas 2D, painted once each: a passenger's papers when they are
// first looked at, the railway notice when a station is placed).
//   paintStamp  - the railway's rubber stamp: colour, border and emblem
//   paintTicket - the ticket: name, from, to, number, stamp
//   paintId     - the ID paper: name, age, home town, a signature
//   paintNotice - the platform notice: the line's stamp and its next stops
// Oddities (torn, coffee, crease, faded, crooked, smudge) are drawn on top and never
// change what the paper says; forgeries change the words or the stamp.

const SERIF = '"Rockwell", "Georgia", "Times New Roman", serif'
const HAND = '"Segoe Script", "Brush Script MT", "Snell Roundhand", cursive'
const INK = '#2a1c10'
const PAPER = CHARACTER.colors.paper

function fit(g, text, weight, size, maxW, family = SERIF) {
  let s = size
  g.font = `${weight} ${s}px ${family}`
  while (g.measureText(text).width > maxW && s > 9) {
    s -= 1
    g.font = `${weight} ${s}px ${family}`
  }
}

function paperBase(g, w, h, rand, tint = PAPER) {
  g.fillStyle = tint
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < (w * h) / 260; i++) {
    g.fillStyle = `rgba(90, 60, 30, ${0.03 + rand() * 0.06})`
    g.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2)
  }
  const grd = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7)
  grd.addColorStop(0, 'rgba(120, 80, 30, 0)')
  grd.addColorStop(1, 'rgba(120, 80, 30, 0.22)')
  g.fillStyle = grd
  g.fillRect(0, 0, w, h)
}

// --- The stamp ---------------------------------------------------------------------------
function emblem(g, kind, r) {
  g.beginPath()
  if (kind === 'star') {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      const rr = i % 2 ? r * 0.42 : r
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
    }
    g.closePath()
    g.fill()
  } else if (kind === 'horseshoe') {
    g.lineWidth = r * 0.32
    g.arc(0, -r * 0.05, r * 0.62, Math.PI * 0.78, Math.PI * 2.22, false)
    g.stroke()
    g.fillStyle = PAPER
    for (const a of [0.95, 1.25, 1.75, 2.05]) {
      g.beginPath()
      g.arc(Math.cos(Math.PI * a) * r * 0.62, -r * 0.05 + Math.sin(Math.PI * a) * r * 0.62, r * 0.06, 0, Math.PI * 2)
      g.fill()
    }
  } else if (kind === 'cactus') {
    const w = r * 0.26
    g.roundRect(-w / 2, -r * 0.85, w, r * 1.65, w / 2)
    g.roundRect(-r * 0.62, -r * 0.35, w * 0.9, r * 0.6, w / 2)
    g.roundRect(r * 0.62 - w * 0.9, -r * 0.6, w * 0.9, r * 0.6, w / 2)
    g.rect(-r * 0.62, r * 0.05, r * 0.62, w * 0.6)
    g.rect(0, -r * 0.2, r * 0.62, w * 0.6)
    g.fill()
  } else {
    // locomotive: boiler, cab, stack, cowcatcher, wheels
    g.rect(-r * 0.75, -r * 0.2, r * 0.95, r * 0.42)
    g.rect(r * 0.2, -r * 0.55, r * 0.5, r * 0.77)
    g.rect(-r * 0.6, -r * 0.6, r * 0.2, r * 0.4)
    g.moveTo(-r * 0.75, -r * 0.2)
    g.lineTo(-r * 0.98, r * 0.32)
    g.lineTo(-r * 0.75, r * 0.32)
    g.fill()
    for (const [x, rr] of [[-r * 0.45, 0.2], [0, 0.2], [r * 0.45, 0.26]]) {
      g.beginPath()
      g.arc(x, r * 0.42, r * rr, 0, Math.PI * 2)
      g.fill()
    }
  }
}

// Draws stamp s centred at (x, y), radius r. o: { rot, faded, smudge, seed }.
export function paintStamp(g, x, y, r, s, o = {}) {
  const rand = mulberry32(o.seed ?? 3)
  g.save()
  g.translate(x, y)
  g.rotate(o.rot ?? (rand() - 0.5) * 0.25)
  g.globalAlpha = o.faded ? 0.42 : 0.86
  g.strokeStyle = s.color
  g.fillStyle = s.color
  g.lineWidth = r * 0.09
  g.beginPath()
  if (s.border === 'octagon') {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    g.closePath()
  } else g.arc(0, 0, r, 0, Math.PI * 2)
  g.stroke()
  if (s.border === 'double') {
    g.lineWidth = r * 0.045
    g.beginPath()
    g.arc(0, 0, r * 0.8, 0, Math.PI * 2)
    g.stroke()
  }
  // Lettering round the top.
  g.font = `700 ${Math.round(r * 0.2)}px ${SERIF}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const word = 'IRON FRONTIER RY.'
  const span = Math.PI * 0.95
  for (let i = 0; i < word.length; i++) {
    const a = -Math.PI / 2 - span / 2 + (span * (i + 0.5)) / word.length
    g.save()
    g.rotate(a + Math.PI / 2)
    g.fillText(word[i], 0, -r * (s.border === 'double' ? 0.64 : 0.76))
    g.restore()
  }
  g.save()
  g.translate(0, r * 0.12)
  emblem(g, s.emblem, r * 0.42)
  g.restore()
  // Ink texture: gaps where the stamp did not take.
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 60; i++) {
    g.globalAlpha = 0.25 + rand() * 0.5
    g.fillRect((rand() - 0.5) * r * 2, (rand() - 0.5) * r * 2, 1 + rand() * r * 0.08, 1 + rand() * r * 0.05)
  }
  g.restore()
  if (o.smudge) {
    g.save()
    g.globalAlpha = 0.25
    g.fillStyle = s.color
    g.filter = 'blur(3px)'
    g.beginPath()
    g.ellipse(x + r * 0.5, y + r * 0.25, r * 0.6, r * 0.3, 0.4, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }
}

function oddities(g, w, h, odd, rand) {
  for (const o of odd) {
    if (o === 'coffee') {
      const x = w * (0.55 + rand() * 0.35)
      const y = h * (0.2 + rand() * 0.6)
      const r = h * 0.18
      g.save()
      g.strokeStyle = 'rgba(110, 60, 20, 0.35)'
      g.lineWidth = r * 0.12
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 1.85)
      g.stroke()
      g.fillStyle = 'rgba(130, 80, 30, 0.08)'
      g.fill()
      g.restore()
    } else if (o === 'crease') {
      g.save()
      g.strokeStyle = 'rgba(80, 50, 20, 0.28)'
      g.lineWidth = 2
      const x = w * (0.35 + rand() * 0.3)
      g.beginPath()
      g.moveTo(x, 0)
      g.lineTo(x + (rand() - 0.5) * 30, h)
      g.stroke()
      g.strokeStyle = 'rgba(255, 250, 230, 0.4)'
      g.beginPath()
      g.moveTo(x + 2, 0)
      g.lineTo(x + 2 + (rand() - 0.5) * 30, h)
      g.stroke()
      g.restore()
    } else if (o === 'torn') {
      g.save()
      g.globalCompositeOperation = 'destination-out'
      g.beginPath()
      const s = h * 0.28
      g.moveTo(w, h - s)
      for (let i = 1; i < 8; i++) g.lineTo(w - (s * i) / 8 + (rand() - 0.5) * 8, h - s + (s * i) / 8 + (rand() - 0.5) * 8)
      g.lineTo(w, h)
      g.closePath()
      g.fill()
      g.restore()
    } else if (o === 'faded') {
      g.save()
      g.fillStyle = 'rgba(239, 226, 192, 0.35)'
      g.fillRect(0, 0, w, h)
      g.restore()
    }
  }
}

// --- Ticket and ID ------------------------------------------------------------------------
export const TICKET = { w: 640, h: 300 }
export const IDCARD = { w: 640, h: 380 }

export function paintTicket(canvas, t, seed) {
  const g = canvas.getContext('2d')
  const { w, h } = TICKET
  const rand = mulberry32(seed)
  g.clearRect(0, 0, w, h)
  paperBase(g, w, h, rand, '#f1e4bd')
  g.strokeStyle = INK
  g.lineWidth = 3
  g.strokeRect(10, 10, w - 20, h - 20)
  g.lineWidth = 1
  g.strokeRect(16, 16, w - 32, h - 32)
  g.fillStyle = INK
  g.textAlign = 'left'
  g.textBaseline = 'alphabetic'
  fit(g, 'IRON FRONTIER RAILWAY', 700, 34, w - 230)
  g.fillText('IRON FRONTIER RAILWAY', 34, 58)
  g.font = `600 18px ${SERIF}`
  g.fillText(`PASSENGER TICKET  ·  No. ${t.no}`, 34, 84)
  // Fields.
  const rows = [['PASSENGER', t.name], ['FROM', t.from], ['TO', t.to]]
  rows.forEach(([label, value], i) => {
    const y = 136 + i * 54
    g.font = `600 17px ${SERIF}`
    g.fillStyle = 'rgba(42, 28, 16, 0.7)'
    g.fillText(label, 34, y)
    fit(g, value, 400, 34, w - 370, HAND)
    g.fillStyle = '#1c1430'
    g.fillText(value, 160, y + 4)
    g.strokeStyle = 'rgba(42, 28, 16, 0.4)'
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(156, y + 10)
    g.lineTo(w - 200, y + 10)
    g.stroke()
  })
  const crooked = t.odd.includes('crooked')
  paintStamp(g, w - 112, h / 2 + 18, 78, t.stamp, { rot: crooked ? 0.55 : (rand() - 0.5) * 0.2, faded: t.odd.includes('faded'), smudge: t.odd.includes('smudge'), seed })
  oddities(g, w, h, t.odd, rand)
}

export function paintId(canvas, id, seed) {
  const g = canvas.getContext('2d')
  const { w, h } = IDCARD
  const rand = mulberry32(seed + 9)
  g.clearRect(0, 0, w, h)
  paperBase(g, w, h, rand, '#ece6d2')
  g.strokeStyle = '#3a2a1a'
  g.lineWidth = 2
  g.strokeRect(12, 12, w - 24, h - 24)
  g.fillStyle = INK
  g.textAlign = 'center'
  g.font = `700 16px ${SERIF}`
  g.fillText('TERRITORIAL OFFICE OF RECORDS', w / 2, 50)
  fit(g, 'CERTIFICATE OF IDENTITY', 700, 32, w - 80)
  g.fillText('CERTIFICATE OF IDENTITY', w / 2, 88)
  g.textAlign = 'left'
  const rows = [['NAME', id.name], ['AGE', `${id.age} years`], ['HOME', id.home]]
  rows.forEach(([label, value], i) => {
    const y = 148 + i * 56
    g.font = `600 17px ${SERIF}`
    g.fillStyle = 'rgba(42, 28, 16, 0.7)'
    g.fillText(label, 40, y)
    fit(g, value, 400, 34, w - 190, HAND)
    g.fillStyle = '#1c1430'
    g.fillText(value, 140, y + 4)
    g.strokeStyle = 'rgba(42, 28, 16, 0.4)'
    g.beginPath()
    g.moveTo(136, y + 10)
    g.lineTo(w - 40, y + 10)
    g.stroke()
  })
  // Signature and a clerk's seal (not the railway's).
  g.font = `400 26px ${HAND}`
  g.fillStyle = 'rgba(28, 20, 48, 0.85)'
  g.fillText(id.name.split(' ')[0][0] + '. ' + id.name.split(' ')[1], 140, h - 38)
  g.font = `600 13px ${SERIF}`
  g.fillStyle = 'rgba(42, 28, 16, 0.6)'
  g.fillText('SIGNATURE OF BEARER', 140, h - 20)
  g.save()
  g.translate(w - 80, h - 64)
  g.strokeStyle = 'rgba(90, 70, 50, 0.55)'
  g.lineWidth = 3
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2
    g.beginPath()
    g.moveTo(Math.cos(a) * 26, Math.sin(a) * 26)
    g.lineTo(Math.cos(a) * 38, Math.sin(a) * 38)
    g.stroke()
  }
  g.beginPath()
  g.arc(0, 0, 24, 0, Math.PI * 2)
  g.stroke()
  g.restore()
  oddities(g, w, h, id.odd, rand)
}

// --- The railway notice (platform prop) -----------------------------------------------------
export function paintNotice(canvas, stamp, here, stops) {
  const g = canvas.getContext('2d')
  const { w, h } = INSPECTION.notice.texture
  const rand = mulberry32(11)
  g.fillStyle = WANTED.colors.boardDark
  g.fillRect(0, 0, w, h)
  const pad = 14
  g.save()
  g.translate(pad, pad)
  paperBase(g, w - pad * 2, h - pad * 2, rand, '#efe4c4')
  g.restore()
  g.fillStyle = INK
  g.textAlign = 'center'
  fit(g, 'IRON FRONTIER RAILWAY', 700, 34, w - 60)
  g.fillText('IRON FRONTIER RAILWAY', w / 2, 56)
  g.font = `600 20px ${SERIF}`
  g.fillText('NOTICE TO PASSENGERS', w / 2, 84)
  g.font = `400 17px ${SERIF}`
  g.fillText('Tickets must bear this stamp:', w / 2, 116)
  paintStamp(g, w / 2, 196, 70, stamp, { rot: 0, seed: 5 })
  g.font = `700 20px ${SERIF}`
  g.fillText(`NEXT STOPS FROM ${here.toUpperCase()}`, w / 2, 300)
  g.textAlign = 'left'
  stops.forEach((s, i) => {
    const y = 334 + i * 28
    g.font = `400 22px ${SERIF}`
    g.fillText(`${i + 1}.`, w / 2 - 110, y)
    g.fillText(s, w / 2 - 80, y)
  })
}
