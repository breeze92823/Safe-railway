# Game design document: Iron Frontier Railway (working title)

The GDD is split by section so each phase chat reads only what it needs. The live, editable version is the Claude doc this was exported from; these files are the copy the code follows. When they disagree, ask before changing either.

**Every phase reads [00-quality-bar.md](00-quality-bar.md)** as well as its own sections: the game must be extremely optimised for mobile and web while staying rich in animation, effects, physics, sound and music.

| File | Section |
| --- | --- |
| [00-quality-bar.md](00-quality-bar.md) | Performance targets, budgets, effects, sound rules, music per moment, done checklist |
| [01-overview.md](01-overview.md) | Pitch, pillars, core loop |
| [02-engine.md](02-engine.md) | Steam gauge, cab controls, coal, water, terrain |
| [03-inspection.md](03-inspection.md) | Stations, Wanted board, disguises, checks, outcomes |
| [04-combat.md](04-combat.md) | Movement on the train, bandits, weapons, lasso, falling off, shoving |
| [05-roles.md](05-roles.md) | Crew roles, crew size (max 3, no AI crew), pay split, pings |
| [06-economy.md](06-economy.md) | Income, shop, payouts per route, price bands, progression |
| [07-coal-economy.md](07-coal-economy.md) | Cash box, coal costs, why the crew must stop, recovery |
| [08-onboarding-retention.md](08-onboarding-retention.md) | First session, daily/weekly content, random events, motivation |
| [09-world-routes.md](09-world-routes.md) | The six routes, stations, scenery |
| [10-art-audio-feel.md](10-art-audio-feel.md) | Visual style, animation priorities, juice |
| [11-open-questions.md](11-open-questions.md) | Undecided design questions |

## Build phases (one chat each)

Every phase also reads 00 and passes its done checklist. The quality focus column says what that phase must get right on top of it.

| # | Phase | Read | Quality focus | Done when |
| --- | --- | --- | --- | --- |
| 1 | Train on a track: moving train, camera, desert terrain streaming ahead | 01, 09 | Terrain streaming with pooled chunks, instanced scenery, LODs and impostors; the audio manager, mixer buses and first-tap unlock; wheel clatter and chuff tied to speed; the calm travel music layer | The train rolls endlessly through the desert |
| 2 | Engine cab: gauge, shovel, firebox, throttle, brake lever, whistle | 02 | Needle with physical wobble; pooled steam and smoke whose colour shows pressure; firebox glow; shovel, valve, whistle and brake squeal sounds within caps; vibration on the boiler warning | You can drive, overheat and do a Smooth Stop |
| 3 | Walking on the moving train: coaches, ladders, roofs, car jumps, ducking | 04 (movement) | Jitter-free movement on the moving train; roof sway; landing squash; footsteps varied by wood and metal | A player can walk anywhere on the train at speed |
| 4 | Station stop: platform, water tower, passengers queue and board | 03 (flow) | Cheap crowds (few full rigs, the rest instanced or simplified); station ambience; the station music layer | The train stops and passengers board |
| 5 | Characters from parts and the disguise system; posters from the same data | 03 (disguises) | Part atlas and shared materials; faces readable at 360 px wide; posters drawn once and cached | Posters match the outlaws in the queue |
| 6 | Inspection actions: papers, question, baggage, Board / Refuse / Arrest, arrest animation | 03 (checks, outcomes) | Polished arrest animation; interface readable and tappable on phones; the tension music layer | A full station inspection works |
| 7 | Bandits: riders, chase AI, pistol | 04 (bandits, weapons) | Gallop animation with LODs; pooled muzzle flash and dust; gunshot caps and variation; drums and brass layers beat-synced | Riders attack and can be shot down |
| 8 | Lasso, falling off and getting back on, shoving | 04 (lasso, shoving) | Rope and ragdoll caps; hit-stop and slow motion; lasso whoosh and rope creak; vibration on catches and landings | Falling off, roping and climbing back all work |
| 9 | Cash box, coal costs, fares, payout screen | 06, 07 | Coin tick-up with sound; arrival fanfare; payout screen smooth on phones | A full run earns and spends money |
| 10 | Shop, upgrades, saved progress (backend) | 06 | Shop smooth and tappable on phones; saving never hitches the game | Purchases carry over between sessions |
| 11 | Routes 1–2, route map, unlocks | 09 | Route assets streamed per route; loading under 10 s; landmark views that still look good on Low | Route 2 unlocks after Route 1 |
| 12 | Onboarding run with Old Gus | 08 (first session) | Gus's voice lines with music ducking and priority | A new player finishes a run in about 5 minutes |
| 13 | 3-player co-op networking (backend) | 05 | Other players move smoothly with no jitter; small bandwidth for mobile data; sounds triggered by others obey the same caps | Three players share one train |
| 14 | ~~AI crew for empty slots~~ (removed: empty seats stay empty, danger and pay scale by crew size) | 05 | - | Solo works alone |
| 15 | Random events, uncouplers, dynamiters | 08 (events), 04 | Sandstorm, night and rain effects with Low versions; explosion effects pooled and capped | Runs feel different each time |
| 16 | Routes 3–6, gang bosses, Outlaw Ledger, daily posters | 09, 08 | Memory stays capped as routes grow; boss themes; snow and tunnel music variants | Full content |
| 17 | Polish: juice, audio, music layers | 10 | Profile on a real low-end phone; full audio mix pass; tune adaptive quality | It feels good |

Consider moving phase 13 (networking) up to right after phase 3: adding multiplayer to finished systems is harder than building them networked. Split big phases (5, 8, 13) into "a" and "b" chats.
