import { Vector3 } from 'three'
import { ATTACKS, BOSS, COMBAT, CREW_SIZE, REVEAL, SPYGLASS } from '../config.js'
import { GEAR } from '../shop/gear.js'
import { crewSize } from '../crewSize.js'

// The attack director (Phase 7). 1-4 bandit attacks per run (a run is run/run.js
// seconds until runs exist), each at a random time between stations: the train must be
// rolling and well clear of any station. An attack is warned a few seconds ahead (dust
// rising on the horizon where they come from, a passenger's shout, the bugle sting, the
// tension strings), then rides in: 2-6 riders, 45-90 s, the drums and brass layers on the
// beat. It ends when the last rider falls ("Bandits beaten!") or the time runs out (the
// rest ride off). An outlaw revealing himself aboard signals one ahead of schedule.
//
// It also keeps the fight state that others follow: combat (the health bar, the gun
// allowed at a stop), the passengers' cowering, the music. Several sources may hold it
// (an attack, each revealed outlaw): on while any does.

const rr = (a, b) => a + Math.random() * (b - a)

export function createDirector({ riders, combat, passengers, stations, train, effects, sfx, hud, music, run }) {
  let enabled = true
  const st = {
    phase: 'idle', // idle | warn | attack
    t: 0,
    next: rr(...ATTACKS.firstAfter), // s until the next attack may start
    length: 0,
    planned: Math.round(rr(ATTACKS.perRun[0] - 0.49, ATTACKS.perRun[1] + 0.49)),
    done: 0,
    signalled: false,
    calmT: -1,
    riders: 0,
    downs: 0,
    sinceEnd: 1e9, // s since the last attack ended (Phase 15: special bandits and events keep clear of attacks)
  }
  let guard = null // Phase 15: () => true while an event or special bandit is on: no attack starts
  const sources = new Set()
  // Phase 12: the scripted first run swaps the random attacks for one fixed attack (see setScript).
  let script = null
  const listeners = { warn: [], end: [] }
  const v3 = new Vector3()

  function request(source, on) {
    const before = sources.size > 0
    if (on) sources.add(source)
    else sources.delete(source)
    const now = sources.size > 0
    if (now === before) return
    combat.fighting = now
    music.setFight(now)
    music.request('tension', 'fight', now)
    if (now) {
      passengers.setAlarm(true)
      st.calmT = -1
    } else st.calmT = COMBAT.calm // they sit up a little after it goes quiet
  }

  // The gang coming: dust on the horizon, the shout, the bugle, the gun out.
  let planScale = (n) => n // Phase 16d: a gold shipment doubles the attacks planned for a run
  let bossHook = null // Phase 16c: () => escorts (> 0 when this attack is the gang boss's)
  function warn(count = 0) {
    st.phase = 'warn'
    st.t = 0
    st.length = rr(...ATTACKS.warn)
    const bossN = bossHook ? bossHook() : 0
    const [r0, r1] = CREW_SIZE.riders[crewSize()] // riders scale with the crew (a full crew: ATTACKS.riders)
    st.riders = riders.spawn(bossN || count || Math.round(rr(r0 - 0.49, r1 + 0.49)))
    if (bossN) riders.spawnBoss()
    st.downs = 0
    if (riders.centre(v3)) {
      for (let i = 0; i < 4; i++) effects.cloud(v3.x + (Math.random() - 0.5) * 30, v3.y, v3.z + (Math.random() - 0.5) * 30, 16 + Math.random() * 10, st.length + 4, 0, 0)
    }
    for (const fn of listeners.warn) fn(st.riders)
    sfx.play('bugle', null)
    setTimeout(() => sfx.play('shout', null, { rate: 0.95 + Math.random() * 0.2 }), 600)
    if (GEAR.spyglass) {
      // Part D: the spyglass sees them further out: more warning (solo: a crew's attacks are timed by the room) and who rides where.
      if (!script) st.length += SPYGLASS.extra
      let left = 0
      let right = 0
      for (const r of riders.pool) if (r.alive && r.mount) r.side > 0 ? right++ : left++
      sfx.play('spyglass', null)
      hud.banner(`Spyglass: ${left + right} riders`, `${left} on the left, ${right} on the right${script ? '' : ` \u00b7 ${Math.round(st.length)} s out`}`, 'bad', SPYGLASS.banner)
    } else hud.banner('Bandits!', 'Riders coming in fast', 'bad', 2.4)
    combat.alarm()
    music.request('tension', 'warn', true)
    request('attack', true)
  }
  function start() {
    st.phase = 'attack'
    st.t = 0
    st.length = script?.fired ? script.length : riders.boss ? BOSS.length : rr(...ATTACKS.length)
    music.request('tension', 'warn', false)
  }
  function end(beaten) {
    if (st.phase === 'idle') return
    const was = st.phase
    st.phase = 'idle'
    st.t = 0
    st.sinceEnd = 0
    st.done++
    st.next = rr(...ATTACKS.gap)
    music.request('tension', 'warn', false)
    riders.retreat()
    for (const fn of listeners.end) fn(beaten)
    request('attack', false)
    if (was === 'attack' || beaten) hud.banner('Bandits beaten!', beaten ? 'Every last one in the dust' : 'They turned tail and rode off', 'good', ATTACKS.banner)
  }

  riders.onDown(() => {
    st.downs++
  })
  // A stop: an attack still going breaks off; the glazier sees to the windows.
  stations.onArrive(() => {
    if (st.phase !== 'idle') end(false)
    effects.clearCracks()
  })
  stations.onDepart(() => {
    if (st.phase === 'idle') st.next = Math.max(st.next, rr(...ATTACKS.firstAfter))
  })

  function canStart() {
    return (!run || run.active) && Math.abs(train.speed) > ATTACKS.minSpeed && Math.abs(stations.offset) > ATTACKS.stationClear && !stations.stopped
  }

  return {
    request,
    // An outlaw revealed aboard: his gang rides in a little later.
    signal() {
      st.signalled = true
      if (st.phase === 'idle') st.next = Math.min(st.next, rr(...REVEAL.attackAfter))
    },
    setEnabled(on) {
      enabled = on
    },
    setGuard(fn) {
      guard = fn
    },
    setPlanScale(fn) {
      planScale = fn
    },
    setBossHook(fn) {
      bossHook = fn
    },
    // Phase 15: an attack is on, an outlaw fight is on, or one is about to start.
    get busy() {
      return st.phase !== 'idle' || sources.size > 0 || (!script && st.done < st.planned && st.next < 8)
    },
    get sinceEnd() {
      return st.sinceEnd
    },
    update(dt) {
      if (!enabled) return // crew run: attacks come from the server
      // A new run (Phase 9: run/run.js) plans its own 1-4 attacks.
      if (run && st.runSerial !== run.serial) {
        st.runSerial = run.serial
        st.done = 0
        st.planned = script ? 0 : planScale(Math.round(rr(ATTACKS.perRun[0] - 0.49, ATTACKS.perRun[1] + 0.49)))
      }
      if (script && script.armed && !script.fired && st.phase === 'idle' && !stations.stopped) {
        // The one fixed attack: `after` m of running from the stop, then `riders` riders come.
        script.run += Math.max(0, train.speed) * dt
        if (script.run >= script.after && train.speed > ATTACKS.minSpeed) {
          script.fired = true
          warn(script.riders)
        }
      }
      if (st.calmT >= 0 && (st.calmT -= dt) < 0) passengers.setAlarm(sources.size > 0)
      st.t += dt
      st.sinceEnd += dt
      switch (st.phase) {
        case 'idle':
          st.next -= dt
          if (!script && st.next <= 0 && (st.done < st.planned || st.signalled)) {
            if (canStart() && !(guard && guard())) {
              st.signalled = false
              warn()
            } else st.next = 2
          }
          break
        case 'warn':
          if (st.t > st.length) start()
          break
        case 'attack':
          if (riders.active === 0) end(true)
          else if (st.t > st.length) end(false)
          break
      }
    },
    // Dev (Y): an attack now (with its warning).
    now() {
      if (st.phase !== 'idle') return st.phase
      warn()
      return `${st.riders} riders`
    },
    stop: () => end(false),
    // Phase 12: { riders, after (m of running), length (s) } -> random attacks off, one fixed attack
    // once armed; null restores the normal director. onWarn(fn(riders)) / onEnd(fn(beaten)).
    setScript(opts) {
      script = opts ? { riders: opts.riders, after: opts.after, length: opts.length ?? 70, run: 0, armed: false, fired: false } : null
      if (script) st.planned = 0
    },
    armScript(on = true) {
      if (!script) return
      script.armed = on
      if (on) script.run = 0
    },
    get scripted() {
      return script
    },
    onWarn: (fn) => listeners.warn.push(fn),
    onEnd: (fn) => listeners.end.push(fn),
    get state() {
      return { phase: st.phase, t: +st.t.toFixed(1), next: +st.next.toFixed(1), done: st.done, planned: st.planned, riders: riders.list, fight: [...sources] }
    },
  }
}
