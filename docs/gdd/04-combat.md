# Combat

Part of the game design document for Iron Frontier Railway (working title). Index: [README.md](README.md).

Bandit attacks are short, loud action set pieces of 45–90 seconds that hit 1–4 times per run. The crew can fight from anywhere: inside coaches, on the roofs, between cars, or on the ground.

## Movement on the train

- Walk and run through coaches; climb ladders at each car end to reach the roof.
- Roofs sway with speed and curves. Jumping between cars is a timed leap with a satisfying landing crouch.
- Crouch under low tunnel entrances and bridge beams. A warning bell rings 3 s before one; failing to duck knocks the player off.

## Bandit types

| Bandit | Behaviour | Counter |
| --- | --- | --- |
| Rider | Gallops alongside and shoots at windows and roofs | Pistol or rifle; shoot the rider, not the horse |
| Jumper | Leaps from the horse onto a roof or platform | Shove or punch them off before they get inside |
| Uncoupler | Rides to the last car and tries to pull the coupling pin | Stop them within 10 s or the last car and its cargo are lost |
| Dynamiter | Rides ahead and plants dynamite on the tracks | Whistle warning; shoot the bundle or brake in time |
| Gang boss | Appears every few runs with a named gang and armoured horse | Multi-phase fight; large bounty |

## Weapons

| Weapon | Role | How to get it |
| --- | --- | --- |
| Six-shooter | Fast, short range, 6 rounds, slow reload | Starting weapon |
| Lever-action rifle | Long range, precise | Shop |
| Double-barrel shotgun | Close range, knockback that throws bandits off the roof | Shop |
| Lasso | Ropes riders off horses; pulls the player back onto the train | Starting tool |
| Mounted Gatling gun | Fixed on a roof or a window mount; heavy damage, overheats after 6 s of fire, limited ammo | Shop, late game |
| Dynamite (crew) | Thrown at groups of riders | Shop, limited per run |

All weapons and mounts are bought with dollars earned in play. Prices are in [06-economy.md](06-economy.md); Gatling ammo and dynamite are restocked from the run's cash box ([07-coal-economy.md](07-coal-economy.md)).

## Lasso and falling off

The lasso is the signature move and gets the most animation polish:

- **Throw:** hold to swing (the loop grows overhead), release to throw along an aim arc.
- **Catch a rider:** a tug yanks them out of the saddle into a ragdoll tumble; the riderless horse keeps galloping.
- **Self-rescue:** a player on the ground can lasso the train's rear rail or a coach handle and get dragged along, then mash to climb aboard.
- **Riderless horses:** a fallen player can mount one and gallop back to the train.

Falling off is never a game over. A knocked-off player rolls to a stop, then has three ways back: lasso the train, catch a horse, or wait for a teammate to throw a rope. Players caught too far behind respawn at the next station minus a small fine.

## Shoving

Players and bandits can shove each other. Knockback is exaggerated and comic, with a short slow-motion moment when someone tips over the roof edge. Friendly shoving is allowed but costs the shover a small amount of their personal bonus.
