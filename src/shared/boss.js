import { BOSS as B, CREW_SIZE, crewOf } from '../config.js'

// The gang boss (Phase 16c), headless: the SAME rules run in the crew room (shared/crewSim.js) and in the solo game. Nobody draws
// anything here. The owner starts it in an attack slot (`start()` returns the number of escort riders), forwards what the clients
// claim and ticks `update(dt)`; the rules emit through `host.emit`:
//   boss      { id, gang, boss, hp, escorts }      the fight begins (names are picked by index from BOSS.names/bosses: same on every screen)
//   bossHp    { id, hp, max, phase }               hp changed (at most 5 a second)
//   bossPhase { id, phase }                         1 escorts, 2 duel, 3 finish (hp 1: only a rope or a shove from a human ends it)
//   bossEnd   { id, how, amount, seat }             how = down | escaped; amount = the bounty paid / the cash box robbed
// Phase 1 the boss rides behind his escorts: hits on him don't count until every escort is down. Phase 2 the duel: only hits on the
// RIDER count (the armoured horse takes nothing). Phase 3 below a third of his health: hits take him down to 1 point and no further;
// the last point is a rope or a shove from a HUMAN seat (the AI never finishes him and never collects). He rides off after
// BOSS.length seconds: the cash box is robbed a little (capped), the run goes on. A failed fight costs, it never fails a run.
//
// host: { emit(k, d), economy, payee(seat), isHuman(seat), onEnd(beaten), crew?() }  crew = players riding (CREW_SIZE scales hp and escorts)

export function createBoss({ route, rand = Math.random, host, enabled = true }) {
  const rid = route.id
  const rr = (a, b) => a + rand() * (b - a)
  const st = {
    planned: enabled && rand() < (B.chance[rid] || 0),
    done: false,
    on: false,
    id: 0,
    hp: 0,
    max: 0,
    phase: 0,
    t: 0,
    escorts: 0,
    escortsDown: 0,
    gang: 0,
    boss: 0,
    hpDirty: 0,
    hpSent: -1,
    waitFinish: 0,
  }
  const tokens = [B.hitRate, B.hitRate, B.hitRate, B.hitRate]
  let serial = 0

  function setPhase(p) {
    if (st.phase === p) return
    st.phase = p
    host.emit('bossPhase', { id: st.id, phase: p })
  }
  function finishFight(how, seat = -1) {
    if (!st.on) return
    st.on = false
    st.done = true
    let amount = 0
    if (how === 'down') {
      amount = B.bounty[rid] ?? 0
      host.economy.saved(amount, host.payee(seat))
      host.economy.counts.boss++
      host.economy.mark?.(host.payee(seat), 13) // the Outlaw Ledger's gang boss entry (Phase 17a)
    } else {
      amount = host.economy.fine('robbed', Math.min(B.robCap, Math.round(host.economy.cash * rr(...B.robShare))))
    }
    host.emit('bossEnd', { id: st.id, how, amount, seat })
    host.onEnd?.(how === 'down')
  }

  return {
    get planned() {
      return st.planned && !st.done
    },
    get on() {
      return st.on
    },
    get state() {
      return st
    },
    // May the boss take the next attack slot (run time in seconds)?
    want(runTime) {
      return st.planned && !st.done && !st.on && runTime >= B.minRun
    },
    // Begin: returns the escort count the attack must roll.
    start() {
      st.on = true
      st.id = ++serial
      const n = crewOf(host.crew?.() ?? 3)
      st.max = st.hp = Math.max(4, Math.round((B.hp[rid] ?? 30) * CREW_SIZE.bossHp[n]))
      st.phase = 0
      st.t = 0
      st.escorts = Math.min(B.escorts[rid] ?? 4, CREW_SIZE.riders[n][1])
      st.escortsDown = 0
      st.gang = Math.floor(rand() * B.names.length)
      st.boss = Math.floor(rand() * B.bosses.length)
      st.hpSent = -1
      st.waitFinish = 0
      for (let i = 0; i < tokens.length; i++) tokens[i] = B.hitRate
      host.emit('boss', { id: st.id, gang: st.gang, boss: st.boss, hp: st.hp, escorts: st.escorts })
      setPhase(1)
      return st.escorts
    },
    // An escort rider went down (the attack's own `down` claim, already counted by the owner).
    escortDown() {
      if (!st.on || st.phase !== 1) return
      if (++st.escortsDown >= st.escorts) setPhase(2)
    },
    // A claimed hit on the boss: { part: 'rider' | 'horse', w: 1 | 2 }. True when it counted.
    hit(seat, part, w) {
      if (!st.on || st.phase < 2 || !(seat >= 0 && seat < tokens.length) || tokens[seat] < 1) return false
      tokens[seat]--
      if (part !== 'rider') return false // the horse is armoured
      const dmg = w === 2 ? 2 : 1
      const floor = st.phase === 3 ? 1 : 0
      st.hp = Math.max(floor, st.hp - dmg)
      st.hpDirty = 1
      if (st.phase === 2 && st.hp <= st.max * B.phases[2]) setPhase(3)
      if (st.phase === 3 && st.hp <= 1) st.waitFinish = 1
      return true
    },
    // The last point: a rope or a shove from a human seat once he has been brought down to 1.
    finish(seat, how) {
      if (!st.on || st.phase !== 3 || st.hp > 1 || (how !== 'rope' && how !== 'shove') || !host.isHuman(seat)) return false
      st.hp = 0
      host.emit('bossHp', { id: st.id, hp: 0, max: st.max, phase: 3 })
      finishFight('down', seat)
      return true
    },
    update(dt) {
      if (!st.on) return
      st.t += dt
      for (let i = 0; i < tokens.length; i++) tokens[i] = Math.min(B.hitRate, tokens[i] + B.hitRate * dt)
      if (st.hpDirty && st.hp !== st.hpSent && (st.hpDirty -= dt * 5) <= 0) {
        st.hpDirty = 0
        st.hpSent = st.hp
        host.emit('bossHp', { id: st.id, hp: st.hp, max: st.max, phase: st.phase })
      }
      if (st.t >= B.length) finishFight('escaped')
    },
    // The attack ended some other way (a stop): the gang breaks off, the boss is gone.
    abort() {
      if (st.on) finishFight('escaped')
    },
  }
}
