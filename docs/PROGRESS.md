# Progress

Read this first in every chat. Keep it under ~40 lines: update it and commit at the end of each phase.

## Game
Iron Frontier Railway (working title): 1–3 player co-op Wild West train game. Design: `docs/gdd/README.md` (section files + the phase list).

## Starting point
- Client (this repo) is the empty base left from the previous game: player, ground, physics, sky, materials, camera, touch controls, Bloxity SDK wrapper. No game rules, HUD, audio, networking or saves yet. `CLAUDE.md` still names the old project (Bowling Roll); its technical notes on files, Bloxity and mobile still apply.
- Backend: `../Safe-railway-backend` (Colyseus + MongoDB), also left from the previous game. Its saved-progress shape and messages are the old game's and will need replacing.
- Web and mobile are both required. Every phase meets `docs/gdd/00-quality-bar.md` (performance budgets, effects, sound and music rules, done checklist).

## Phases done
- (none yet)

## Current phase
- Next: Phase 1, train on a track.

## Key systems and files
- (fill in as systems are built: file, what it does, its config keys)

## Open problems
- (none yet)
