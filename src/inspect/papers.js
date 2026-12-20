import { CHARACTER, INSPECTION, WANTED } from '../config.js'
import { mulberry32 } from '../textures.js'

// Paper painters (canvas 2D, painted once each: a passenger's papers when they are
// first looked at, the railway notice when a station is placed).
//   paintTicket - the ticket: name, from, to, number
//   paintId     - the ID paper: name, age, home town, a signature
//   paintNotice - the platform notice: the next stops and the rules of the check
// Oddities (torn, coffee, crease, faded) are drawn on top and never change what the
// paper says; a forged ticket carries another name than the ID.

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
    fit(g, value, 400, 38, w - 220, HAND)
    g.fillStyle = '#1c1430'
    g.fillText(value, 160, y + 4)
    g.strokeStyle = 'rgba(42, 28, 16, 0.4)'
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(156, y + 10)
    g.lineTo(w - 200, y + 10)
    g.stroke()
  })
  // A punch hole and the conductor's clip mark (decoration; the check is the name).
  g.fillStyle = 'rgba(42, 28, 16, 0.85)'
  g.beginPath()
  g.arc(w - 70, 70, 12, 0, Math.PI * 2)
  g.fill()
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
export function paintNotice(canvas, here, stops) {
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
  g.font = `400 18px ${SERIF}`
  g.fillText('Ask where they are headed:', w / 2, 122)
  g.fillText('honest folk name a stop on this line.', w / 2, 146)
  g.fillText('Ticket and ID must bear the same name.', w / 2, 186)
  g.font = `700 20px ${SERIF}`
  g.fillText(`NEXT STOPS FROM ${here.toUpperCase()}`, w / 2, 250)
  g.textAlign = 'left'
  stops.forEach((s, i) => {
    const y = 292 + i * 34
    g.font = `600 26px ${SERIF}`
    g.fillText(`${i + 1}.`, w / 2 - 120, y)
    g.fillText(s, w / 2 - 86, y)
  })
}
