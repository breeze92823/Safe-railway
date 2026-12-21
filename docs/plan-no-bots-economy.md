# Plan: remove the AI crew, rebalance and extend the economy

Status: Parts A-D built 2026-12-21 (see docs/PROGRESS.md); Part E measured with scripts/crew-pay.mjs. Was: plan only. All numbers are proposals; the payout figures come from Phase 16's headless runs with the steady AI crew and must be measured again once the bots are gone.

Rule that applies to every item below: everything is bought with money (dollars) earned in play. Nothing is sold for Gems, Robux or real money.

## Why

- Today solo has two AI crew members and duo has one. AI seats are paid, and half of their share is lost as wages (`AI.pay.returnShare: 0.5`).
- Without bots, solo keeps 100% of the payout but earns less per run, because one person cannot drive and fight at the same moment.
- The whole shop costs about $5,500. At the measured rates ($64/min on Route 1, about $105/min on Routes 5-6) a player can buy everything in 1-1.5 hours, and then money has no use.
- Route 6 pays only about 1.7x more per minute than Route 1, so progress does not feel like growth.
- The Shotgun, Spyglass and Armoured plates are shown greyed out but can never be bought.
- The game posts nothing to the platform leaderboard, and there is nothing to aim for after Route 6 and the Ledger.

## Part A: remove the bots

1. Delete the solo AI (`crewai/soloAi.js`, `aiWorld.js`, `jobChip.js`, `ai.css`), the shared brain (`shared/crewAi.js`, `aiBody.js`), the `AI` config block and the personas.
2. In `CrewRoom.ts`, remove the AI seat modes (`ai`, `standin`, `handoff`) and `tickAi`. An empty seat stays empty.
3. A player who leaves forfeits their share and the seat stays empty. A dropped player keeps the seat for `CREW.hold` (60 s); the train keeps going with that job empty.
4. A friend joins at the next station into an empty seat.
5. Remove `test/CrewAi.test.ts` and `scripts/ai-test.mjs`. The balance scripts that relied on the AI get a scripted autopilot (Part D).

## Part B: make solo playable alone

1. **Hold the throttle and fire**: a set throttle holds, and the fire keeps burning for about 40-60 s without shovelling, so the player can leave the cab for a fight. The train coasts and slows rather than stopping.
2. **Scale danger by crew size**:

   | Setting | Solo | Duo | Trio |
   |---|---|---|---|
   | Riders at once (`BANDITS.max`) | 3 | 4 | 6 |
   | Outlaws per stop (`OUTLAWS.perStation`) | 1-2 | 2-3 | 2-4 |
   | Boss health | 50% | 75% | 100% |
   | Accomplice chance | lower | lower | as today |

3. **Never overlap danger with stations**: no bandit attack starts while the train pulls into a station, the same way attacks already avoid the canyon bridge (`attackExclude`).

## Part C: economy

1. **No bot wages.** Solo keeps 100% of the payout. Duo and trio split it. The 70% team / 30% personal split stays.
2. **Crew multiplier on the shared pot.** Fares and the completion bonus are multiplied by crew size; coal, water, bounties and bandit drops are not.

   | Crew | Pot multiplier | Pay per person vs solo |
   |---|---|---|
   | Solo | x1.0 | 100% |
   | Duo | x2.1 | about 105% |
   | Trio | x3.3 | about 110% |

   The payout screen shows it as "Crew bonus +10%" so players see a reason to invite friends.
3. **Gentler failure in solo**: about +50% starting cash box (`float`), robbery cap about 60% of today, a slightly lower tow share.
4. **Steeper pay by route**: Routes 4-6 pay about 2.5-3x Route 1 per minute, mostly through bounties and completion bonuses.
5. **Pace targets**: Route 1 solo pays about $200-260 per 4-minute run. The current train upgrades ($900-1,100) stay at about 4-5 Route 1 runs, the Rifle ($450) at about 2.
6. **Money sink for groups (only if needed)**: if duo/trio earn too fast once wages are gone, add an end-of-run repair bill that scales with crew size.

## Part D: long-term goals

1. **Upgrade levels**: each train upgrade and weapon gets levels 1-5, about 1.8x per level (example: Faster brake $900 -> $1,600 -> $2,900 -> $5,200 -> $9,400).
2. **Make the greyed items real**: Shotgun and Spyglass (about $2,500 each, from Route 3), Armoured plates (about $6,000, from Route 5).
3. **A cosmetic set per route**: one paint, coat and whistle per route, unlocked by finishing that route, priced at about two runs there ($1,500-6,000).
4. **Leaderboards** through the platform: best payout per route, and outlaws caught each week.
5. **Ranks** from reputation (Deputy -> Marshal -> Legend): a badge and a title, earned only by playing.

Prices live in two places (`src/config.js` SHOP and the backend `src/railway/catalog.ts`): change both together.

## Part E: measure and document

1. Build a scripted autopilot (drive, stop, shovel, shoot) and measure solo, duo and trio pay per run on Routes 1-6.
2. Tune Parts B and C until per-person pay meets the targets: groups about 10% more per person than solo, Route 1 solo $200-260 per run, Routes 4-6 about 2.5-3x Route 1 per minute.
3. Check that buying the whole shop (with levels and route sets) takes many hours of play, not 1-1.5.
4. Update `docs/gdd/05-roles.md` (crew size), `docs/gdd/06-economy.md`, the config comments and `docs/PROGRESS.md`.

## Suggested order

1. Part A with Part B (solo must stay playable the moment the bots go).
2. Part C, measured with the Part E autopilot.
3. Part D, priced against the new measured pay.
4. The rest of Part E.
