import { BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry, Euler, ExtrudeGeometry, Matrix4, Quaternion, Shape, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Geometry kit for stations: parts are built in station space (X = v across the
// line, + left; Y = up from the rail bed; Z = u along it, + ahead), each with a
// vertex colour, then merged into one geometry. bend() wraps a merged geometry
// onto the curved line through a Frames table, so a 50 m platform follows the
// rails exactly. (X, Y, Z) = (left, up, forward) is a right-handed frame, so
// winding and normals survive the bend.

const m = new Matrix4()
const q = new Quaternion()
const e = new Euler()
const p = new Vector3()
const sc = new Vector3()
const col = new Color()

function colored(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo
  if (g !== geo) geo.dispose()
  const n = g.attributes.position.count
  const c = new Float32Array(n * 3)
  col.set(color)
  for (let i = 0; i < n; i++) {
    c[i * 3] = col.r
    c[i * 3 + 1] = col.g
    c[i * 3 + 2] = col.b
  }
  g.setAttribute('color', new BufferAttribute(c, 3))
  if (!g.attributes.uv) g.setAttribute('uv', new BufferAttribute(new Float32Array(n * 2), 2))
  return g
}

export class Kit {
  constructor() {
    this.parts = []
  }

  // Applies centre (x, y, z), rotation (rx, ry, rz) and pushes.
  add(geo, color, x, y, z, rx = 0, ry = 0, rz = 0) {
    q.setFromEuler(e.set(rx, ry, rz, 'YXZ'))
    m.compose(p.set(x, y, z), q, sc.set(1, 1, 1))
    geo.applyMatrix4(m)
    this.parts.push(colored(geo, color))
    return this
  }
  // Box by centre and size.
  box(x, y, z, w, h, d, color, rx = 0, ry = 0, rz = 0) {
    return this.add(new BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz)
  }
  // Box by extents.
  span(x0, x1, y0, y1, z0, z1, color) {
    return this.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), color)
  }
  // Vertical cylinder (or rotated) centred at (x, y, z).
  cyl(x, y, z, r, h, color, seg = 10, rx = 0, rz = 0, rTop = r) {
    return this.add(new CylinderGeometry(rTop, r, h, seg), color, x, y, z, rx, 0, rz)
  }
  cone(x, y, z, r, h, color, seg = 10) {
    return this.add(new ConeGeometry(r, h, seg), color, x, y, z)
  }
  // A prism: a polygon in the (x, y) plane [[x, y], ...] extruded along z from z0 to z1.
  prism(points, z0, z1, color) {
    const shape = new Shape()
    points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)))
    const g = new ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false })
    g.translate(0, 0, z0)
    this.parts.push(colored(g, color))
    return this
  }
  // A beam between two points with a square section.
  beam(ax, ay, az, bx, by, bz, t, color) {
    const dx = bx - ax
    const dy = by - ay
    const dz = bz - az
    const len = Math.hypot(dx, dy, dz)
    const g = new BoxGeometry(t, len, t)
    // Point the box's Y along the beam.
    q.setFromUnitVectors(p.set(0, 1, 0), sc.set(dx / len, dy / len, dz / len))
    m.compose(p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), q, sc.set(1, 1, 1))
    g.applyMatrix4(m)
    this.parts.push(colored(g, color))
    return this
  }
  merge() {
    if (!this.parts.length) return null
    const g = mergeGeometries(this.parts)
    for (const part of this.parts) part.dispose()
    this.parts.length = 0
    return g
  }
}

// Track frames along a station: every metre of u, the line's point (absolute x, z)
// and heading. left = (-cos h, -sin h), forward = (sin h, -cos h).
export class Frames {
  constructor(u0, u1) {
    this.u0 = u0
    this.n = u1 - u0 + 1
    this.x = new Float64Array(this.n)
    this.z = new Float64Array(this.n)
    this.h = new Float64Array(this.n)
    this.y = 0
  }
  fill(s0, y, sampleAt) {
    const t = { x: 0, z: 0, heading: 0 }
    for (let i = 0; i < this.n; i++) {
      sampleAt(s0 + this.u0 + i, t)
      this.x[i] = t.x
      this.z[i] = t.z
      this.h[i] = t.heading
    }
    this.y = y
  }
  // Absolute point and heading at (u, v): out = { x, z, h }.
  at(u, v, out) {
    let f = u - this.u0
    if (f < 0) f = 0
    if (f > this.n - 1.0001) f = this.n - 1.0001
    const i = Math.floor(f)
    const t = f - i
    const h = this.h[i] + (this.h[i + 1] - this.h[i]) * t
    out.h = h
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * t - Math.cos(h) * v
    out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * t - Math.sin(h) * v
    return out
  }
  // Absolute (x, z) -> station (u, v): nearest along the polyline. out = { u, v }.
  local(x, z, out) {
    let best = 0
    let bd = Infinity
    for (let i = 0; i < this.n; i += 2) {
      const dx = this.x[i] - x
      const dz = this.z[i] - z
      const d = dx * dx + dz * dz
      if (d < bd) {
        bd = d
        best = i
      }
    }
    const i = Math.max(0, Math.min(this.n - 1, best))
    const h = this.h[i]
    const dx = x - this.x[i]
    const dz = z - this.z[i]
    out.u = this.u0 + i + dx * Math.sin(h) - dz * Math.cos(h)
    out.v = -dx * Math.cos(h) - dz * Math.sin(h)
    return out
  }
}

// Wraps a station-space geometry onto the line: positions to absolute minus
// (ax, az) (the mesh sits at the anchor), normals turned with the local heading.
export function bend(geo, frames, ax, az) {
  const pos = geo.attributes.position
  const nor = geo.attributes.normal
  const a = pos.array
  const nn = nor.array
  const f = { x: 0, z: 0, h: 0 }
  for (let i = 0; i < pos.count; i++) {
    const o = i * 3
    const v = a[o]
    const y = a[o + 1]
    const u = a[o + 2]
    frames.at(u, v, f)
    a[o] = f.x - ax
    a[o + 1] = y + frames.y
    a[o + 2] = f.z - az
    const lx = -Math.cos(f.h)
    const lz = -Math.sin(f.h)
    const fx = Math.sin(f.h)
    const fz = -Math.cos(f.h)
    const nx = nn[o]
    const nz = nn[o + 2]
    nn[o] = lx * nx + fx * nz
    nn[o + 2] = lz * nx + fz * nz
  }
  pos.needsUpdate = true
  nor.needsUpdate = true
  geo.computeBoundingSphere()
  geo.computeBoundingBox()
  return geo
}
