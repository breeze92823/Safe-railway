# Progress

Read this first in every chat. Keep it under ~40 lines: update it and commit at the end of each phase.

## Game
Iron Frontier Railway (working title): 1–3 player co-op Wild West train game. Design: `docs/gdd/README.md` (section files + the phase list).

## Starting point
- Client (this repo) began as the previous game's base (player, physics, sky, camera, touch, Bloxity wrapper). `CLAUDE.md` still names the old project (Bowling Roll); its notes on Bloxity and mobile still apply.
- Backend: `../Safe-railway-backend` (Colyseus + MongoDB), left from the previous game; its save shape and messages need replacing. No networking or saves yet.
- Every phase meets `docs/gdd/00-quality-bar.md`. Dev keys: K refill coal + water, O pressure to green, L next station ahead, N day/night, R or T = respawn beside the train. Dev console: `__game.stationView(u, v, y, tu, tv, ty)`, `__game.passengers.fill(n)`, `__game.tower.force(on)`. FPS overlay: `show_fps` setting (always on in dev).

## Phases done
- Phase 1, train on a track: 4-4-0 engine, tender, 2 coaches rolling endlessly through streamed desert; audio manager; travel music.
- Phase 2, engine cab: steam physics, cab controls, burst + 20 s patch, placeholder platform + Smooth Stop, gentle grades.
- Phase 3, walking on the moving train: first person only; coach interiors (benches, swinging end doors), platforms, bridge plates, ladders, every roof, gap leaps, tender and cab; ducking; roof sway/balance; footsteps by surface; roof wind.
- Phase 4, station stop: stations (platform, building, porch, benches, lamps, name boards, water tower) bent onto the curve; passengers wait, queue at the coach steps, climb, walk in through the end doors and sit; leavers get off first; left-behind wave; tender fills from the tower chain (E / PULL CHAIN); station music layer, murmur, bell, water sounds.

## Current phase
- Next: Phase 5 (see `docs/gdd/README.md`): characters from parts and disguises; build on `passengers/look.js` (the look record and part list).

## Key systems and files
- `origin.js` floating origin: `rebase` shifts everything when the train is `ORIGIN.rebaseDistance` from zero; modules listen with `onRebase`.
- `track.js` endless path by arc length (`TRACK`: sum-of-sines heading, seeded), `sampleAt`/`nearestS`; pooled 160 m piece meshes (ballast, sleepers, poles, wires, rails) and ballast colliders near the player.
- `terrain.js` 192 m chunks around train + player (`TERRAIN`, view distance per preset), dunes flattened along the bed, pooled meshes, heightfield colliders near the player; instanced scenery (`SCENERY`), mesa impostor ring.
- `train/models.js` procedural cars merged per material; `train/train.js` motion (cruise driver `TRAIN.cruise`, coupler slack, sway, joint kicks), instanced wheels and rods, kinematic colliders that fling the player, chuff/clack events.
- `track.js` also has `heightAt`/`gradeAt` (`TRACK.grades`: terraced sines, max ~1.6 %); terrain bed, ballast colliders and cars follow it.
- `train/engine.js` steam sim (`BOILER`, `ENGINE`): fire -> heat -> pressure zones, throttle pull, lagging brake, water/injector, coal, red warning -> burst -> patch; replaces the cruise driver.
- `train/riding.js` per-car riding: the rider lives in the frame of the car underfoot (walk/run/jump/duck, ladders, scripted climbs aboard/down), placed by the car's tick pose and drawn on its swaying body; hands over to the next car at mid-coupling (position, previous position, velocity), falls back to `player.js` beside the track keeping `RIDE.fallKeep` of the speed. `train/deck.js` walkable boxes / ladders / steps / doors per car, built beside the meshes in `models.js`; `train/doors.js` instanced coach doors. Tunables: `RIDE`. `audio/riderAudio.js` footsteps (wood/metal/coal/sand), landings (sound, squash, dust, vibrate), head bob, roof wind. `__game.riding.placeOnCar(i, x, y, z)` for testing.
- `train/cab.js` cab parts on the engine body, controls active while `riding.inCab` (keys, crosshair/mouse drag, touch taps), needle spring, fake firebox glow, in-cab steam/sparks, cab sounds. `hud.js` + `hud.css`: echo, readout, banners, shovel ring, patch seams, touch cab panel. `platform.js` markers + Smooth Stop. `audio/engineAudio.js` cab one-shots + loops, `vibrate`; `music.js` tension layer (red zone).
- `station/station.js` 2 pooled stations in station space (u along the line from the stop mark, v across, + = platform side), bent onto the rails (`kit.js` Frames/bend); stop detection (Smooth Stop vs the stop mark), `stopped` within `boardWindow`, onArrive/onDepart/onPlace, `groundAt` (platform top for stepping off), lamp glass glows via a `glow` vertex attribute in the same mesh. `station/model.js` the layout (`STATION`); `station/tower.js` spout arm + chain as one skinned mesh, pull (E / touch hold), aim at the hatch, fill (`WATER`), stream, splash particles (`water` kind), wet patch, miss hint.
- `passengers/` pooled crowd (`PASSENGERS`): `look.js` look record + rigid parts on 20 bones; `rig.js` procedural pose (walk, idle shift, watch, climb, sit, wave, head look, blink, tail/hat springs); `crowd.js` everyone in 5 instanced meshes (box, head, ball, cyl, cone; Low swaps coarser shapes); `passengers.js` behaviour in station or car space, queues at 2 boarding doors, seats (20 per coach), yielding (wait, bench-gap aside, squeeze past), watchdog, LOD (6 full rigs, mid, far), camera-inside hide. `audio/stationAudio.js` station one-shots and the murmur/gush loops.
- `particles.js` pooled point sprites (`PARTICLES`: smoke, steam, dust, spark) with per-puff tint (smoke shows the boiler zone); pool shrinks with the preset.
- `audio/audio.js` mixer buses + limiter + ducking, 24-voice pool with caps/cooldowns/variation, 3D or stereo (Low), first-tap unlock, tab suspend; `audio/synth.js` all sounds made in code; `audio/trainAudio.js` chuffs, clatter, rumble, wind; `audio/music.js` bar-synced layers (`MUSIC`), travel layer tempo follows speed.
- `perf.js` FPS overlay + adaptive quality (`ADAPTIVE`). Volume settings `*_volume` in `SETTINGS`.

## Open problems
- `GAME_SLUG` is still `bowling-roll` (Bloxity registration); rename when the new game is registered.
- Re-boarding at speed, shoving and the slow-mo tip-over are Phase 8 (boarding works at the steps; falling off just lands beside the track). The cars' kinematic boxes still fling a player on the ground who runs into them.
- Every station uses the same layout and only boarding doors coach 1 front / coach 2 back; per-station looks are Phase 11. The crowd counts unused instance slots in the triangle figure (zero-size, not drawn).
- Low bridges are not built yet: `player.ducking` / `player.dims.height` are ready for them.
- Phase 4 measured with the pane visible at 375x812 (desktop GPU): platform during boarding Medium 60 fps 131 draws / 197k tris, Low 84 / 103k; inside a coach with 44 passengers Medium 96 / 252k; roof at 18 m/s with 44 passengers Medium 122-127 / 251-262k, Low 78-83 / 123k; crowd update 0.5 ms/frame average (44 passengers, desktop CPU). Desktop High 60 fps. Still needs a real mid-range and low-end phone: thermal throttling, iOS Safari memory, touch latency, speaker mix.
- Sounds and music are made in code (no recordings; swap through `audio.register`) and the Phase 3-4 ones were checked to play, not listened to.
