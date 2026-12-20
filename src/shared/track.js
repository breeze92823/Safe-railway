import { TRACK } from '../config.js'

// The rail bed's height and slope by arc length: pure maths, no three.js, so the crew server
// (shared/crewSim.js) rolls the same hills as the browser's track.js.
// Height of the rail bed (m) at arc length s, and its slope dh/ds (+ = climbing).
const GR = TRACK.grades
const TAU_G = Math.PI * 2
export function heightAt(s) {
  if (s <= 0) return 0
  let raw = 0
  for (const w of GR.waves) raw += w.amp * Math.sin(s / w.length + w.phase)
  const t = s >= GR.ramp ? 1 : s / GR.ramp
  const u = (raw * t * t * (3 - 2 * t)) / GR.step
  return GR.step * (u - Math.sin(TAU_G * u) / TAU_G)
}
export function gradeAt(s) {
  return (heightAt(s + 1) - heightAt(s - 1)) / 2
}
