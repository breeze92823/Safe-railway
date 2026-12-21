# Overview

Part of the game design document for Iron Frontier Railway (working title). Index: [README.md](README.md).

Iron Frontier Railway is a 1–3 player co-op game where a crew runs a Wild West steam train across the desert: they keep the engine alive, vet passengers for wanted outlaws at each station, and fight off mounted bandits between stops. Every successful run earns money that buys upgrades and unlocks longer, more dangerous routes.

| Item | Decision |
| --- | --- |
| Genre | Co-op action and management, with a detective element |
| Platform | Web and mobile, both required: desktop browsers, phones and tablets (portrait and landscape); touch, keyboard and mouse, and gamepad. Extremely optimised, see [00-quality-bar.md](00-quality-bar.md) |
| Players | 1–3 per crew; no AI crew (danger and pay scale with the players riding) |
| Camera | Third person, with first person for aiming and inspection |
| Session length | 8–15 minutes per run early on, 25–40 minutes for late routes |
| Setting | American frontier, 1880s: desert, canyons, mountains, tunnels, high trestle bridges |
| Currency | Dollars only, earned in play. Nothing is sold for premium currency. |

## Design pillars

1. **Three jobs, one train.** Running the engine, inspecting passengers and fighting bandits each need a different skill, and the crew must cover all three at once.
2. **Read the face.** The station inspection is the signature mechanic: careful observation beats fast reflexes.
3. **Every mistake is a story.** Falling off the train, letting an outlaw through or overheating the boiler leads to a funny, recoverable scramble, not a game over.
4. **The line keeps growing.** Each run pushes the map further, and players always see the next destination ahead.

## Core loop

A run is a chain of travel legs and station stops; bandits strike during travel, and the final stop pays out and unlocks a longer route.

1. **Depart:** fire up the boiler.
2. **Travel:** keep pressure in the green band.
    - **Bandit attack** (during travel): defend the train, then return to travel.
3. **Station stop:** inspect passengers.
4. **Last stop?**
    - No: next leg, back to step 2.
    - Yes: continue to step 5.
5. **Payout:** team pool plus personal bonuses.
6. **Upgrade:** shop and unlocks.
7. **Longer route:** a new mechanic is added; the next run starts at step 1.

The phases switch every 2–4 minutes between management (travel), action (bandits) and detective work (stations), so no single activity runs long enough to get stale.
