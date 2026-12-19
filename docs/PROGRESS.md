# Progress

Read this first in every chat. Keep it under ~40 lines: update it and commit at the end of each phase.

## Game
Iron Frontier Railway (working title): 1–3 player co-op Wild West train game. Design: `docs/gdd/README.md` (section files + the phase list).

## Starting point
- Client (this repo) began as the previous game's base (player, physics, sky, camera, touch, Bloxity wrapper). `CLAUDE.md` still names the old project (Bowling Roll); its notes on Bloxity and mobile still apply.
- Backend: `../Safe-railway-backend` (Colyseus + MongoDB), left from the previous game; its save shape and messages need replacing. No networking or saves yet.
- Every phase meets `docs/gdd/00-quality-bar.md`. Dev keys: K refill coal + water, O pressure to green, L platform marker ahead, N day/night, R or T = respawn beside the train. FPS overlay: `show_fps` setting (always on in dev).

## Phases done
- Phase 1, train on a track: 4-4-0 engine, tender, 2 coaches rolling endlessly through streamed desert; audio manager; travel music.
- Phase 2, engine cab: steam physics, cab controls, burst + 20 s patch, placeholder platform + Smooth Stop, gentle grades.

## Current phase
- Next: Phase 3, walking on the moving train.

## Key systems and files
- `origin.js` floating origin: `rebase` shifts everything when the train is `ORIGIN.rebaseDistance` from zero; modules listen with `onRebase`.
- `track.js` endless path by arc length (`TRACK`: sum-of-sines heading, seeded), `sampleAt`/`nearestS`; pooled 160 m piece meshes (ballast, sleepers, poles, wires, rails) and ballast colliders near the player.
- `terrain.js` 192 m chunks around train + player (`TERRAIN`, view distance per preset), dunes flattened along the bed, pooled meshes, heightfield colliders near the player; instanced scenery (`SCENERY`), mesa impostor ring.
- `train/models.js` procedural cars merged per material; `train/train.js` motion (cruise driver `TRAIN.cruise`, coupler slack, sway, joint kicks), instanced wheels and rods, kinematic colliders that fling the player, chuff/clack events.
- `track.js` also has `heightAt`/`gradeAt` (`TRACK.grades`: terraced sines, max ~1.6 %); terrain bed, ballast colliders and cars follow it.
- `train/engine.js` steam sim (`BOILER`, `ENGINE`): fire -> heat -> pressure zones, throttle pull, lagging brake, water/injector, coal, red warning -> burst -> patch; replaces the cruise driver.
- `train/cab.js` cab parts on the engine body, riding in car space (`player.riding`, F board/leave), controls (keys, crosshair/mouse drag, touch taps), needle spring, fake firebox glow, in-cab steam/sparks, cab sounds. `hud.js` + `hud.css`: echo, readout, banners, shovel ring, patch seams, touch cab panel. `platform.js` markers + Smooth Stop. `audio/engineAudio.js` cab one-shots + loops, `vibrate`; `music.js` tension layer (red zone).
- `particles.js` pooled point sprites (`PARTICLES`: smoke, steam, dust, spark) with per-puff tint (smoke shows the boiler zone); pool shrinks with the preset.
- `audio/audio.js` mixer buses + limiter + ducking, 24-voice pool with caps/cooldowns/variation, 3D or stereo (Low), first-tap unlock, tab suspend; `audio/synth.js` all sounds made in code; `audio/trainAudio.js` chuffs, clatter, rumble, wind; `audio/music.js` bar-synced layers (`MUSIC`), travel layer tempo follows speed.
- `perf.js` FPS overlay + adaptive quality (`ADAPTIVE`). Volume settings `*_volume` in `SETTINGS`.

## Open problems
- `GAME_SLUG` is still `bowling-roll` (Bloxity registration); rename when the new game is registered.
- Only the cab is rideable; roofs and coaches still fling the player (moving-platform walking is Phase 3). Water refills only by dev key until water towers (Phase 4).
- Sounds and music are made in code (no recordings yet); swap in recorded sounds through `audio.register` if wanted.
- Phase 2 checked in the browser pane (desktop, 375x812, 812x375) but the pane was hidden (throttled to 30 fps), so frame rate wasn't measurable. In the cab: High ~125 draws / 265k tris, Medium ~100 / 170k, Low ~57 / 85k. Needs a real-phone fps check.
