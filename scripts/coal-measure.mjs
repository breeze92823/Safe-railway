// Coal shovelled per km by a steady bot (measures the Phase 2 steam sim; sets the Route 1 tender and price).
import { createEngineSim } from '../src/train/engine.js'
for (const [cruise, fireMin] of [[14, 0.2], [14, 0.25], [14, 0.3], [18, 0.25]]) {
  const e = createEngineSim(), s = e.sim
  s.coal = 10000; s.brakeTarget = 0; s.brake = 0; s.brakeForce = 0
  let v = 0, x = 0, shovels = 0, last = -9, t = 0
  const dt = 1 / 30
  while (x < 4000 && t < 900) {
    s.throttleTarget = v < cruise ? 0.8 : 0.3
    if (s.fire < fireMin && t - last > 1.5) { s.doorOpen = true; e.shovel(true); s.doorOpen = false; shovels++; last = t }
    const a = e.tick(dt, v, 0)
    v = Math.max(0, v + a * dt); x += v * dt; t += dt
  }
  console.log(`cruise ${cruise} m/s: ${x.toFixed(0)} m in ${t.toFixed(0)} s, ${shovels} shovels = ${(shovels / x * 1000).toFixed(1)} per km, pressure ${s.pressure.toFixed(2)}, speed ${v.toFixed(1)}`)
}
