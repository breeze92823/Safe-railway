# Quality bar: performance and polish

Part of the game design document for Iron Frontier Railway (working title). Index: [README.md](README.md). **Every phase reads this file and meets it.**

The game must run smoothly on mid-range phones and in any desktop browser while still feeling rich: detailed animation, effects, physics, satisfying sound and music that fits each moment. Neither side is traded away: richness comes from smart techniques, not raw cost, and no feature ships if it stutters, crackles or overlaps on a phone.

## Performance targets

| Device | Preset | Target |
| --- | --- | --- |
| Desktop or laptop browser, mid-range | High | Locked 60 fps |
| Mid-range phone (about 3 years old) | Medium | 60 fps, never below 45 |
| Low-end phone | Low | Stable 30 fps, no hitches |
| Any device | All | First playable in under 10 s on 4G; initial download under ~10 MB, the rest streamed per route |

## Frame budgets (mobile, Medium preset)

- Draw calls under 150 and on-screen triangles under ~300k.
- Texture memory under ~128 MB; total memory low enough that iOS Safari never reloads the tab.
- Physics step under 4 ms. Ragdolls, ropes and active bodies are capped and only simulated near the camera.
- No per-frame allocations (no garbage-collection hitches). Objects, particles and sounds come from pools.
- One shadow-casting light; shadow size follows the preset.

## Rich but cheap

- **Detail through motion, not polygons:** procedural animation, squash and stretch, secondary motion (coat tails, hat bob, swaying coaches), camera feel and hit-stop.
- **Scenery:** instancing, merged static meshes, texture atlases, LODs, and flat impostors for distant mesas and towns.
- **Effects:** pooled, capped particles (steam, smoke, dust, sparks, muzzle flash). Every effect has Low, Medium and High versions. An effect that carries gameplay information, such as steam colour showing boiler pressure, keeps a cheap version on Low and is never removed.
- **Adaptive quality:** if the frame rate stays under target for a few seconds, step down one preset (particles, shadows, draw distance) and say nothing to the player.
- **Characters:** shared materials and an atlas of face and disguise parts. Faces must stay readable on a 360 px wide screen, since inspection depends on them.

## Sound effects

- **One audio manager.** Every sound goes through it, on mixer buses: music, effects, ambience, interface and voice, each with its own volume setting.
- **No overlap mess:** a global cap on simultaneous sounds (about 24), per-sound caps (for example at most 4 gunshots and 1 whistle at once) and a short cooldown so the same sound never stacks into noise.
- **Priority:** gameplay cues (boiler warning, bandits incoming, Old Gus's voice) always play and briefly duck everything else.
- **Variation:** 3–5 recordings plus small random pitch changes for repeated sounds (shots, footsteps, shovel, hooves), so they never get annoying.
- **Space:** gunfire, hooves and the whistle are positioned in 3D, with a cheaper stereo version on Low.
- **No clipping:** a master limiter keeps loud moments clean.
- **Browser and mobile safety:** audio unlocks on the first tap; it pauses when the tab is hidden and resumes cleanly; short effects are decoded once and reused; music is streamed; formats play on iOS Safari and Android Chrome.

## Music for each moment

Music is built as **layers in the same tempo and key** that fade in and out, rather than hard track switches. Layers change on bar boundaries, two tracks never play out of sync, and the music never restarts on every event.

| Moment | Music |
| --- | --- |
| Station and hub | Relaxed acoustic guitar and harmonica |
| Calm travel | Rhythmic guitar whose tempo follows the train's speed |
| Suspect at inspection, pressure in the red | A low strings tension layer added on top |
| Bandit attack | Drums and brass layers added, beat-synced |
| Gang boss | Its own theme |
| Arrival and payout | A short fanfare |
| Night, tunnel, snow | Variants of the travel layer |

Music ducks under voice lines and alarms.

## Feel

- Every player action gets an animation, an effect and a sound, all within 100 ms.
- Physics has weight: the train sways, landings compress, knockbacks fling, ragdolls tumble comically.
- Phones vibrate briefly on hits, landings and the boiler warning where the browser supports it.

## Done checklist (every phase)

- [ ] Meets the frame-rate targets on desktop and at a phone viewport on the Medium and Low presets (check with the FPS counter).
- [ ] Touch controls work in portrait and landscape.
- [ ] No new per-frame allocations; draw calls and particles within budget; new objects pooled.
- [ ] Every new action has animation, effect and sound; new sounds respect the caps, priority and variation rules.
- [ ] Music for the phase's moments uses the layer system.
- [ ] Every new effect has Low and High versions.
- [ ] Audio survives the first-tap unlock and a tab switch.
