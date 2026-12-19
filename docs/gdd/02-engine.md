# Train and engine

Part of the game design document for Iron Frontier Railway (working title). Index: [README.md](README.md). Coal costs and the cash box are in [07-coal-economy.md](07-coal-economy.md).

The engine is a skill toy, not a chore: steam pressure must sit in a green band, and both too little and too much cost the crew.

## Steam pressure gauge

| Zone | Range | Effect |
| --- | --- | --- |
| Cold | 0–20% | Train crawls; stalls on any uphill grade |
| Low | 20–45% | Slow; bandits catch up easily |
| Green (sweet spot) | 45–75% | Full speed, plus a small distance bonus for time spent here |
| Hot | 75–90% | Faster, but coal burns twice as fast and the gauge glass rattles |
| Red | 90–100% | Safety valve screams; 5-second warning before the boiler bursts |
| Burst | 100% | Engine stops, scalding steam fills the cab, crew must patch the boiler (20 s repair minigame) |

The gauge is a physical brass dial inside the cab, so the engineer must look at it. A small HUD echo appears only for crew members outside the cab, and only when pressure leaves the green band.

## Controls in the cab

- **Coal shovel.** Each shovel adds pressure with a short delay, so players must plan ahead. A perfectly timed swing into the open firebox door gives a "clean shovel" bonus.
- **Firebox door.** Open to shovel; left open, heat escapes and pressure drops.
- **Throttle (regulator).** Converts pressure into speed.
- **Brake lever.** A long lever with real momentum: the train takes time to slow. Stopping with the cab inside the platform marker earns a Smooth Stop bonus; overshooting means a slow reverse and lost time.
- **Whistle cord.** Warns cattle off the tracks and signals the crew. It also scares horses within range and briefly slows nearby bandits.
- **Water valve.** The tank drains over distance; refill at water towers, or the boiler overheats faster.

## Resources and terrain

- **Coal** lives in the tender. When the tender runs low, someone must carry coal forward from the coal car, or buy more at a station.
- **Grades:** uphill burns pressure fast, downhill needs braking, and flat desert is the time to rest.
- **Tunnels** are dark; the cab lantern lights the gauge, and bandits can ambush at the exit.
- **Bridges** have a speed limit sign. Crossing too fast shakes the train and can knock roof players off.
- **Damage:** bandit gunfire can hole the water tank or the coal car. Holes leak until someone hammers a plate over them.
