# Progress

Read this first in every chat. Keep it under ~40 lines: update it and commit at the end of each phase.

## Game
Iron Frontier Railway (working title): 1–3 player co-op Wild West train game. Design: `docs/gdd/README.md` (section files + the phase list).

## Starting point
- Client (this repo) began as the previous game's base (player, physics, sky, camera, touch, Bloxity wrapper). `CLAUDE.md` still names the old project (Bowling Roll); its notes on Bloxity and mobile still apply.
- Backend: `../Safe-railway-backend` (Colyseus + MongoDB), left from the previous game; its save shape and messages need replacing. No networking or saves yet.
- Every phase meets `docs/gdd/00-quality-bar.md`. Dev keys: `[` / `]` train target speed, N day/night, R or T = respawn beside the train. FPS overlay: `show_fps` setting (always on in dev).

## Phases done
- Phase 1, train on a track: 4-4-0 engine, tender, 2 coaches rolling endlessly through streamed desert; audio manager; travel music.

## Current phase
- Next: Phase 2, cab controls.

## Key systems and files
- `origin.js` floating origin: `rebase` shifts everything when the train is `ORIGIN.rebaseDistance` from zero; modules listen with `onRebase`.
- `track.js` endless path by arc length (`TRACK`: sum-of-sines heading, seeded), `sampleAt`/`nearestS`; pooled 160 m piece meshes (ballast, sleepers, poles, wires, rails) and ballast colliders near the player.
- `terrain.js` 192 m chunks around train + player (`TERRAIN`, view distance per preset), dunes flattened along the bed, pooled meshes, heightfield colliders near the player; instanced scenery (`SCENERY`), mesa impostor ring.
- `train/models.js` procedural cars merged per material; `train/train.js` motion (cruise driver `TRAIN.cruise`, coupler slack, sway, joint kicks), instanced wheels and rods, kinematic colliders that fling the player, chuff/clack events.
- `particles.js` pooled point sprites (`PARTICLES`: smoke, steam, dust); pool shrinks with the preset.
- `audio/audio.js` mixer buses + limiter + ducking, 24-voice pool with caps/cooldowns/variation, 3D or stereo (Low), first-tap unlock, tab suspend; `audio/synth.js` all sounds made in code; `audio/trainAudio.js` chuffs, clatter, rumble, wind; `audio/music.js` bar-synced layers (`MUSIC`), travel layer tempo follows speed.
- `perf.js` FPS overlay + adaptive quality (`ADAPTIVE`). Volume settings `*_volume` in `SETTINGS`.

## Open problems
- `GAME_SLUG` is still `bowling-roll` (Bloxity registration); rename when the new game is registered.
- Riding the moving train isn't supported yet: the player slides off the car roofs (needs moving-platform support, Phase 2+).
- Sounds and music are made in code (no recordings yet); swap in recorded sounds through `audio.register` if wanted.
- Measured only in the desktop browser pane, including phone-sized viewports: 60 fps on High, Medium and Low; Medium about 100 draws and 145k triangles, Low about 55 draws and 65k. Still needs a check on real phones.
