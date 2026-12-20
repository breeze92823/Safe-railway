// Run: npx esbuild scripts/adaptive-test.mjs --bundle --platform=node --format=esm --outfile=%TEMP%/adaptive.mjs && node %TEMP%/adaptive.mjs
// Adaptive quality's decisions (src/adaptive.js) on a fake clock: the step down, the hysteresis, the way back up.
import { createAdaptive } from '../src/adaptive.js'
let fails = 0
const eq = (a, b, m) => { if (a !== b) { fails++; console.log('FAIL', m, a, '!=', b) } else console.log('ok  ', m, a) }
const cfg = { target: 42, window: 4, warmup: 8, up: { margin: 1.3, window: 30, cooldown: 45 } }
const run = (a, fps, secs, canUp = false) => { const out = []; for (let i = 0; i < secs; i++) { const r = a.sample(1, typeof fps === 'function' ? fps(i) : fps, canUp); if (r) out.push([i, r]) } return out }

let a = createAdaptive(cfg)
eq(run(a, 20, 8).length, 0, 'nothing happens during the warm-up')
let r = run(a, 20, 4)
eq(JSON.stringify(r), '[[3,"down"]]', 'four seconds under target steps down once')
eq(run(a, 20, 8).length, 0, 'and the warm-up applies after every step: no cascade')
// A blip is not slowness.
a = createAdaptive(cfg); run(a, 60, 8)
eq(run(a, (i) => (i % 3 === 0 ? 10 : 60), 40).length, 0, 'single slow frames in a smooth second never step down')
// Hysteresis: after a step down, up needs 45 s since the change and 30 s of headroom.
a = createAdaptive(cfg); run(a, 20, 12) // stepped down at t=12
eq(run(a, 60, 40, true).length, 0, '40 s of headroom right after a step is not enough (cooldown 45 s, warm-up, then 30 s)')
r = run(a, 60, 40, true)
eq(r.length, 1, 'then it steps back up once'); eq(r[0][1], 'up', 'and says up')
// It never goes up when there is nothing to give back.
a = createAdaptive(cfg); run(a, 60, 8)
eq(run(a, 120, 200, false).length, 0, 'no step up above the player\'s own choice')
// Flapping at the edge: 43 fps is above target but below 1.3x target: it neither goes down nor up.
a = createAdaptive(cfg); run(a, 60, 8)
eq(run(a, 43, 300, true).length, 0, 'a device on the edge (43 fps, target 42) stays put')
// A dip while climbing resets the climb.
a = createAdaptive(cfg); run(a, 20, 12); run(a, 60, 53, true)
const dip = run(a, (i) => (i === 10 ? 30 : 60), 40, true)
eq(dip.some(([, k]) => k === 'up'), false, 'a slow second in the climb restarts the 30 s')
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0)
