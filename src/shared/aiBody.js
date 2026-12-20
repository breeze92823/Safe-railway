import { AI, HAZARDS } from '../config.js'
import { ACT, JOB } from './crewAi.js'

// The AI crew's bodies (Phase 14): where an AI stands and how it gets there, in CAR SPACE, the same
// space and the same pose format as a human's avatar (shared/wire.js POSE), so the existing remote
// avatars draw it with no new draw calls. A fixed graph of spots (cab, tender over the coal, coach
// aisle, coach roof by the ladder, idle corners) with a precomputed next-hop table: walking is
// "move toward the next spot at the walking speed", no search at run time, no allocation. A hop edge
// is a car-to-car crossing (the poses are per car, so the avatar steps across the coupling).
// Pure numbers: the room steps it per sim tick, the solo game per frame.

//            car    x     y      z
const NODES = [
  [0, 0.3, 1.65, 3.2], // 0  cab at the controls (engine job)
  [0, 0, 1.65, 5.3], // 1  engine rear plate
  [1, 0, 1.31, -4.0], // 2  tender front plate
  [1, 0, 2.65, -2.9], // 3  over the coal
  [1, 0, 2.95, 0.5], // 4  tank lid
  [1, 0, 2.95, 3.2], // 5  tank lid, rear
  [1, 0, 1.31, 4.0], // 6  tender rear plate
  [2, 0, 1.41, -7.7], // 7  coach 2 front platform
  [2, 0, 1.41, -6.2], // 8  coach 2 door
  [2, 0, 1.41, -4.8], // 9  coach 2 aisle (station job)
  [2, 0, 1.41, 0.0], // 10 coach 2 middle
  [2, 1.0, 1.41, -6.75], // 11 ladder foot
  [2, 1.0, 3.72, -6.45], // 12 ladder top
  [2, 0, 3.72, -5.4], // 13 roof
  [2, 0, 4.16, -2.0], // 14 roof ridge (defence job)
  [2, 0, 1.41, 7.5], // 15 coach 2 rear platform
  [3, 0, 1.41, -7.6], // 16 coach 3 front platform
  [3, 0, 1.41, -2.0], // 17 coach 3 aisle (idle)
  [3, 0, 1.41, 2.5], // 18 coach 3 rear (idle)
]
// [a, b, hop]: a hop crosses to another car (instant), the rest are walked.
const EDGES = [
  [0, 1, 0], [1, 2, 1], [2, 3, 0], [3, 4, 0], [4, 5, 0], [5, 6, 0], [6, 7, 1], [7, 8, 0], [8, 9, 0], [9, 10, 0],
  [8, 11, 0], [11, 12, 2], [12, 13, 0], [13, 14, 0], [10, 15, 0], [15, 16, 1], [16, 17, 0], [17, 18, 0],
]
const N = NODES.length
const ANCHOR = { [JOB.engine]: 0, [JOB.station]: 9, [JOB.defence]: 14 }
const IDLE = [18, 10, 17] // a corner per seat
const FACE = { 0: Math.PI, 9: -Math.PI / 2, 14: Math.PI / 2 } // yaw (about Y, car space) at the work spot: the controls, the seats, the outside

// Next-hop table over the graph, once.
const edgeOf = new Int8Array(N * N).fill(-1) // edge index between two nodes, or -1
const adj = Array.from({ length: N }, () => [])
EDGES.forEach(([a, b], i) => {
  edgeOf[a * N + b] = edgeOf[b * N + a] = i
  adj[a].push(b)
  adj[b].push(a)
})
const HOP = new Int8Array(N * N).fill(-1) // HOP[from * N + to] = the next node on the way
for (let to = 0; to < N; to++) {
  const prev = new Int8Array(N).fill(-2)
  const q = [to]
  prev[to] = -1
  for (let h = 0; h < q.length; h++) for (const n of adj[q[h]]) if (prev[n] === -2) ((prev[n] = q[h]), q.push(n))
  for (let from = 0; from < N; from++) if (prev[from] >= 0) HOP[from * N + to] = prev[from]
}

export function createAiBody(seat) {
  const b = {
    seat, on: false, at: IDLE[seat % 3], car: 0, x: 0, y: 0, z: 0, yaw: 0, speed: 0, climbing: false,
    dest: IDLE[seat % 3], hopTo: -1,
  }
  function place(n) {
    const p = NODES[n]
    b.at = n
    b.car = p[0]
    b.x = p[1]
    b.y = p[2]
    b.z = p[3]
  }
  place(b.at)
  // Appears at a node (the AI boards at the front platform of coach 2 when it joins mid-run; at the depot it is simply there).
  b.show = (node = IDLE[seat % 3]) => {
    place(node)
    b.on = true
    b.speed = 0
  }
  b.hide = () => {
    b.on = false
    b.speed = 0
  }
  // Walks toward where the job is (or the idle corner), one step.
  b.update = (dt, job, doing, ice = 0) => {
    b.ice = ice
    if (!b.on) return
    const want = job ? ANCHOR[job] : IDLE[seat % 3]
    b.dest = want
    b.speed = 0
    b.climbing = false
    let budget = dt
    // A crossing takes no time; a walked edge takes distance / speed. At most a few edges per step.
    for (let guard = 0; guard < 4 && b.at !== b.dest; guard++) {
      const next = HOP[b.at * N + b.dest]
      if (next < 0) break
      const e = EDGES[edgeOf[b.at * N + next]]
      const q = NODES[next]
      if (e[2] === 1) {
        place(next)
        continue
      }
      const dx = q[1] - b.x
      const dy = q[2] - b.y
      const dz = q[3] - b.z
      const dist = Math.hypot(dx, dy, dz)
      const sp = (e[2] === 2 ? AI.body.ladder : AI.body.speed) * (b.ice && q[2] > 3 ? HAZARDS.ice.ai : 1) // icy roofs slow the walk (Phase 16c)
      const step = sp * budget
      if (dist > 1e-4) {
        const flat = Math.hypot(dx, dz)
        if (flat > 0.05) {
          const want = Math.atan2(dx, dz)
          let d = want - b.yaw
          d = Math.atan2(Math.sin(d), Math.cos(d))
          b.yaw += d * Math.min(1, dt * 10)
        }
      }
      b.speed = sp
      b.climbing = e[2] === 2
      if (step >= dist) {
        budget -= dist / sp
        place(next)
        b.speed = budget > 0 ? sp : 0
        if (budget <= 0) break
      } else {
        b.x += (dx / dist) * step
        b.y += (dy / dist) * step
        b.z += (dz / dist) * step
        break
      }
    }
    if (b.at === b.dest) {
      b.speed = 0
      // At the work spot: face the work; at an idle corner: a slow turn toward the aisle.
      const f = FACE[b.dest]
      const face = f === undefined ? 0 : f
      let d = face - b.yaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      b.yaw += d * Math.min(1, dt * 6)
    }
    void doing
  }
  b.arrived = () => b.at === b.dest
  // The wire pose (flags: grounded 8, ladder 4, action in bits 5..7), into a reusable object.
  b.pose = (out, act = ACT.idle) => {
    out.flags = (b.climbing ? 4 : 8) | ((act & 7) << 5)
    out.car = b.car
    out.x = b.x
    out.y = b.y
    out.z = b.z
    out.yaw = b.yaw
    out.speed = b.speed
    return out
  }
  return b
}

export const AI_NODES = NODES
