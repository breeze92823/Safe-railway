// Procedural locomotion animator, ported from Clean Leaves for Loot (itself from
// +1 Cut Grass Adventure's PlayerAnimator + LocomotionCycle). States idle / run /
// airborne / landing are blended through pose buffers; the walk and run are ONE
// cycle at two depths, its phase advancing with distance travelled so the feet
// stay planted at any speed. Writes only to bones and the avatar root's
// rotation / position.y (the player group owns world placement).
import { ANIM } from '../config.js'
import { PlayerRig, PoseBuffer } from './rig.js'

const TAU = Math.PI * 2
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const lerp = (a, b, t) => a + (b - a) * t
const ease = (t) => t * t * (3 - 2 * t)
const smoothstep = (e0, e1, v) => ease(clamp((v - e0) / (e1 - e0 || 1), 0, 1))
const kneeCurve = (phase) => {
  const raw = Math.sin(phase - Math.PI / 2.6)
  return raw > 0 ? raw * raw : 0
}

const L = ANIM.locomotion
const DEG = Math.PI / 180

// Boxity clips (emotes, walks) name the standard 22-bone rig; this rig poses 12. The shoulder bones are the arms' lift, the
// upper-arm twist and the other offsets have no counterpart here and are ignored (an unknown bone is never an error).
const CLIP_BONES = { ArmL_Offset: 'ArmL1', ArmR_Offset: 'ArmR1', ArmL2: 'ArmL2', ArmR2: 'ArmR2', Spine1: 'Spine1', Spine2: 'Spine2', Neck1: 'Neck1', LegL1: 'LegL1', LegR1: 'LegR1', LegL2: 'LegL2', LegR2: 'LegR2' }
const sample = [0, 0, 0]
// Smoothstep between keys [[t, xDeg, yDeg, zDeg], ...]; clamped outside. Writes into `sample`.
function sampleTrack(keys, t) {
  const last = keys[keys.length - 1]
  if (t <= keys[0][0]) {
    sample[0] = keys[0][1]; sample[1] = keys[0][2]; sample[2] = keys[0][3]
    return
  }
  if (t >= last[0]) {
    sample[0] = last[1]; sample[1] = last[2]; sample[2] = last[3]
    return
  }
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]
    const b = keys[i + 1]
    if (t >= a[0] && t <= b[0]) {
      let u = (t - a[0]) / (b[0] - a[0] || 1)
      u = u * u * (3 - 2 * u)
      for (let j = 0; j < 3; j++) sample[j] = a[j + 1] + (b[j + 1] - a[j + 1]) * u
      return
    }
  }
}
// Adds (or sets, with `replace`) a clip's bones at time t, scaled by weight.
function writeClip(pose, clip, t, weight, replace) {
  const len = clip.len || 1
  const tt = clip.loop === false ? Math.min(t, len) : t % len
  for (const name in clip.tracks) {
    const bone = CLIP_BONES[name]
    const keys = clip.tracks[name]
    if (!bone || !keys?.length) continue
    sampleTrack(keys, tt)
    if (replace) pose.set(bone, sample[0] * DEG * weight, sample[1] * DEG * weight, sample[2] * DEG * weight)
    else pose.add(bone, sample[0] * DEG * weight, sample[1] * DEG * weight, sample[2] * DEG * weight)
  }
}

export function makeAnimator(root) {
  if (!root) return null
  return new PlayerAnimator(root)
}

export function disposeAnimator(animator) {
  animator?.dispose()
}

class PlayerAnimator {
  constructor(root) {
    this.root = root
    this.rig = new PlayerRig(root)
    this.target = new PoseBuffer()
    this.from = new PoseBuffer()
    this.output = new PoseBuffer()
    this.scratch = new PoseBuffer()
    this.state = 'idle'
    this.stateTime = 0
    this.blendTime = 0
    this.blendDuration = 0
    this.phase = 0
    this.idleTime = 0
    this.airTime = 0
    this.bank = 0
    this.actTime = 0
    this.actBlend = 0
    this.emote = null // a Boxity emote clip playing (stops on movement)
    this.emoteTime = 0
    this.emoteBlend = 0
    this.walk = null // the player's chosen Boxity walk clip (replaces the walk, not the run)
    this.walkTime = 0
  }

  // A Boxity emote (clip or null to stop). Replaces the arms/torso pose while it plays; any movement ends it.
  setEmote(clip) {
    this.emote = clip && clip.tracks ? clip : null
    this.emoteTime = 0
  }
  setWalk(clip) {
    this.walk = clip && clip.tracks ? clip : null
  }

  dispose() {
    this.rig.resetToBindPose()
    this.root.rotation.set(0, 0, 0)
    this.root.position.y = 0
  }

  // input: { grounded, speed, verticalVelocity, turn (-1..1) }
  update(dt, input) {
    if (!(dt > 0)) return
    this.stateTime += dt
    this.resolveState(dt, input)
    this.writePose(dt, input)
    this.blend(dt)
    if (input.act !== undefined) this.actOverlay(dt, input.act)
    this.emoteOverlay(dt, input)
    this.rig.applyPose(this.output)
    this.applyVisual(dt, input)
  }

  resolveState(dt, input) {
    if (!input.grounded) {
      // Ignore the few frames of a step down a ledge; only a real drop is airborne.
      this.airTime += dt
      if (this.airTime > ANIM.airborneDelay) this.setState('airborne', ANIM.transitions.toAirborne)
      return
    }
    this.airTime = 0
    if (this.state === 'airborne') {
      this.setState('landing', ANIM.transitions.toLanding)
      return
    }
    if (this.state === 'landing' && this.stateTime < ANIM.landing.duration) return
    this.setState(input.speed < L.idleSpeed ? 'idle' : 'run', ANIM.transitions.toLocomotion)
  }

  setState(next, duration) {
    if (next === this.state) return
    this.from.copyFrom(this.output)
    this.state = next
    this.stateTime = 0
    this.blendTime = 0
    this.blendDuration = duration
  }

  writePose(dt, input) {
    const t = this.target
    switch (this.state) {
      case 'idle': {
        // Ease the stride back to a neutral standing phase.
        const goal = this.phase > Math.PI ? TAU : 0
        this.phase += (goal - this.phase) * (1 - Math.exp(-8 * dt))
        if (this.phase >= TAU - 1e-4) this.phase = 0
        this.idleTime += dt
        const breath = Math.sin(this.idleTime * ANIM.idle.breathFrequency * TAU)
        t.applyDefinition(ANIM.idle.basePose)
        t.add('Spine1', breath * ANIM.idle.breathAmount)
        t.add('Neck1', -breath * ANIM.idle.breathAmount * 0.6)
        t.bobY = breath * ANIM.idle.breathBob
        break
      }
      case 'run': {
        const frequency = clamp(input.speed / L.strideDistance, L.minFrequency, L.maxFrequency)
        this.phase = (this.phase + frequency * TAU * dt) % TAU
        this.writeLocomotion(t, input.speed)
        // The player's own Boxity walk replaces the stride while walking (the run stays the game's).
        if (this.walk && input.speed < L.runSpeed) {
          this.walkTime += dt * (input.speed / (L.walkSpeed || 1))
          writeClip(t, this.walk, this.walkTime, 1, true)
        }
        break
      }
      case 'airborne': {
        const rising = clamp(input.verticalVelocity / ANIM.airborne.velocityReference, -1, 1)
        t.applyDefinition(ANIM.airborne.fall)
        this.scratch.applyDefinition(ANIM.airborne.rise)
        t.lerpBetween(t, this.scratch, clamp(0.5 + rising * 0.5, 0, 1))
        t.bobY = 0
        break
      }
      case 'landing': {
        const depth = 1 - ease(clamp(this.stateTime / ANIM.landing.duration, 0, 1))
        t.applyDefinition(ANIM.landing.pose, depth)
        t.bobY = ANIM.landing.bobY * depth
        break
      }
    }
  }

  emoteOverlay(dt, input) {
    if (this.emote && (input.speed > L.idleSpeed || !input.grounded)) this.emote = null
    this.emoteBlend += ((this.emote ? 1 : 0) - this.emoteBlend) * (1 - Math.exp(-10 * dt))
    if (this.emoteBlend < 0.01 || !this.emote) return
    this.emoteTime += dt
    writeClip(this.output, this.emote, this.emoteTime, this.emoteBlend, true)
  }

  // A job gesture over the locomotion pose (the AI crew's shovelling, hammering, aiming, pointing, roping): arms and a lean, added to
  // the output after the blend so a walk or an idle underneath is untouched. Eased in and out; nothing is allocated.
  actOverlay(dt, act) {
    this.actTime += dt
    this.actBlend += ((act ? 1 : 0) - this.actBlend) * (1 - Math.exp(-12 * dt))
    const k = this.actBlend
    if (k < 0.01) return
    const o = this.output
    const w = this.actTime
    switch (act) {
      case 1: // shovel: both arms forward and down, a rhythmic lean
        o.add('ArmL1', -0.9 * k, 0, 0)
        o.add('ArmR1', -0.9 * k, 0, 0)
        o.add('ArmL2', -0.5 * k, 0, 0)
        o.add('ArmR2', -0.5 * k, 0, 0)
        o.add('Spine1', (0.25 + 0.2 * Math.sin(w * 7)) * k, 0, 0)
        break
      case 2: // a lever or valve: the right arm reaches out
        o.add('ArmR1', -1.25 * k, 0, 0)
        o.add('ArmR2', -0.3 * k, 0, 0)
        break
      case 3: // hammer: the right arm up and down
        o.add('ArmR1', (-1.5 + 0.5 * Math.sin(w * 15)) * k, 0, 0)
        o.add('ArmR2', -0.5 * k, 0, 0)
        o.add('Spine1', 0.2 * k, 0, 0)
        break
      case 4: // aim: one arm out straight, a little recoil
        o.add('ArmR1', (-1.5 + 0.08 * Math.sin(w * 20)) * k, 0, 0)
        o.add('ArmL1', -0.35 * k, 0, 0)
        break
      case 5: // point: the right arm out to the side
        o.add('ArmR1', -1.2 * k, 0, 0.35 * k)
        break
      case 6: // rope: an arm swinging overhead
        o.add('ArmR1', (-2.4 + 0.5 * Math.sin(w * 6)) * k, 0, 0)
        o.add('ArmR2', -0.4 * k, 0, 0)
        break
    }
  }

  // One cycle at two depths (walk -> run), derived from actual speed.
  writeLocomotion(out, speed) {
    const run = smoothstep(L.walkSpeed, L.runSpeed, speed)
    const sprint = smoothstep(L.runSpeed, L.sprintSpeed, speed) * 0.4
    const depth = (d) => lerp(lerp(d.walk, d.run, run), d.sprint, sprint)
    const phase = this.phase
    const swing = Math.sin(phase)
    const opposite = -swing
    const hip = depth(L.hipSwing)
    const knee = depth(L.kneeBend)
    const arm = depth(L.armSwing)
    const elbow = depth(L.elbowBend)
    const twist = depth(L.torsoTwist)
    const lean = depth(L.torsoLean)
    const headTwist = depth(L.headCounterTwist)
    const roll = depth(L.torsoRoll)
    const bob = depth(L.bob)

    out.reset()
    // Thighs half a cycle apart; the stride is pushed back more than forward at speed.
    const back = 1 + sprint * 0.35
    out.set('LegL1', hip * (swing > 0 ? swing : swing * back))
    out.set('LegR1', hip * (opposite > 0 ? opposite : opposite * back))
    out.set('LegL2', knee * kneeCurve(phase))
    out.set('LegR2', knee * kneeCurve(phase + Math.PI))
    // Arms counter-swing against the leg on the same side.
    out.set('ArmL1', arm * opposite - sprint * 0.25, 0, sprint * 0.12)
    out.set('ArmR1', arm * swing - sprint * 0.25, 0, -sprint * 0.12)
    out.set('ArmL2', elbow + elbow * 0.35 * Math.max(0, opposite))
    out.set('ArmR2', elbow + elbow * 0.35 * Math.max(0, swing))
    // Torso leans in, twists with the stride and rolls on the footfall.
    out.set('Spine1', lean, twist * opposite, roll * Math.sin(phase * 2))
    out.set('Spine2', lean * 0.4, twist * 0.5 * opposite, 0)
    out.set('Neck1', -lean * 0.7, headTwist * swing, 0)
    out.bobY = -bob * Math.cos(phase * 2)
  }

  blend(dt) {
    if (this.blendDuration > 0) {
      this.blendTime += dt
      const t = clamp(this.blendTime / this.blendDuration, 0, 1)
      this.output.lerpBetween(this.from, this.target, ease(t))
      if (t >= 1) this.blendDuration = 0
    } else {
      this.output.copyFrom(this.target)
    }
  }

  applyVisual(dt, input) {
    const wantBank = this.state === 'run' ? -input.turn * L.bankAngle * 0.6 : 0
    this.bank += (wantBank - this.bank) * (1 - Math.exp(-L.bankRate * dt))
    this.root.rotation.set(0, 0, this.bank)
    this.root.position.y = this.output.bobY
  }
}
