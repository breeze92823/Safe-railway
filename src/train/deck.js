// Walkable shape of each car, in car space (origin on the rail tops at the
// car's centre, -Z = front, +X = right), built next to the car's mesh in
// models.js so the two never drift apart. The rider (riding.js) moves against
// these boxes only: no physics engine is involved on the train, which is what
// keeps walking on it exact at any speed.
//
//   boxes   - axis-aligned solids { x0, x1, y0, y1, z0, z1, walk, mat, roof }.
//             walk: the top can be stood on (floors, seats, roofs); a box whose
//             top is within RIDE.stepUp of the feet is stepped onto, anything
//             taller blocks. mat: the footstep sound (wood | metal | coal).
//             roof: standing here is "on the roof" (sway, balance, wind).
//   ladders - { x, face, e, y0, y1, exitX, exitZ }: rungs on a wall whose outer
//             face is at z = face, climbed by a rider standing on the +e side of
//             it, from the floor at y0 to the roof at y1, stepping off at exitX/Z.
//   steps   - boarding points from the ground { x, y, z, side, to, out, cab }:
//             `to` is where the climb lands aboard, `out` where stepping off lands.
//   doors   - { z, e }: a coach end door in the wall at z, opening toward -e.

export class Deck {
  constructor() {
    this.boxes = []
    this.ladders = []
    this.steps = []
    this.doors = []
  }

  // A box by its extents. Returns this for chaining.
  box(x0, x1, y0, y1, z0, z1, { walk = false, mat = 'wood', roof = false } = {}) {
    this.boxes.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1), walk, mat, roof })
    return this
  }
  // A walkable slab whose top is at y.
  floor(x0, x1, z0, z1, y, mat = 'wood', roof = false, thick = 0.12) {
    return this.box(x0, x1, y - thick, y, z0, z1, { walk: true, mat, roof })
  }
  // A solid that blocks (its top is not a floor).
  wall(x0, x1, y0, y1, z0, z1) {
    return this.box(x0, x1, y0, y1, z0, z1)
  }
  // fn(side, deck) for side = +1 and -1 (mirrored left and right parts).
  both(fn) {
    fn(1, this)
    fn(-1, this)
    return this
  }
  ladder(x, face, e, y0, y1, exitX, exitZ) {
    this.ladders.push({ x, face, e, y0, y1, exitX, exitZ })
    return this
  }
  step(x, y, z, side, to, out, cab = false) {
    this.steps.push({ x, y, z, side, to, out, cab })
    return this
  }
  door(z, e) {
    this.doors.push({ z, e })
    return this
  }
}

const FAR = -1e9

// Highest walkable top under a footprint (square of half-size r around x, z)
// that is no higher than maxY; FAR when there is none. Also returns the box.
export function groundUnder(deck, x, z, r, maxY, out) {
  let best = FAR
  let hit = null
  const boxes = deck.boxes
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]
    if (!b.walk || b.y1 > maxY || b.y1 <= best) continue
    if (x + r <= b.x0 || x - r >= b.x1 || z + r <= b.z0 || z - r >= b.z1) continue
    best = b.y1
    hit = b
  }
  out.y = best
  out.box = hit
  return out
}

const HEAD_GRAZE = 0.25 // m

// Does a box block a rider with feet at y and the given height? A walkable top
// within `step` of the feet is stepped onto instead; anything else not below
// the feet blocks. A box that only grazes the top of the head (a ceiling, a
// door lintel) is not a wall: ceilings are handled by the vertical move.
export const blocks = (b, y, height, step) => b.y1 > y + (b.walk ? step : 0.02) && b.y0 < y + height - HEAD_GRAZE

export { FAR }
