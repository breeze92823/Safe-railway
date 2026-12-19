# Coal economy

Part of the game design document for Iron Frontier Railway (working title). Index: [README.md](README.md). Income, payouts and prices are in [06-economy.md](06-economy.md).

Fares pay for the coal to reach the next station, so a crew that skips passengers runs dry; the route can't be rushed with an empty train.

## The cash box

- Every run has a **cash box** on the train. Fares, bounties, bandit rewards and cargo pay go into it during the run.
- Coal and water are bought **only from the cash box**, never from players' personal dollars. Rich players can't buy their way past the passenger loop.
- The run starts with a full tender from the depot and a $20 float in the cash box.
- What's left in the cash box at the end of the run is the crew payout (70% team pool, 30% personal bonuses).
- An outlaw who slips through robs the cash box (up to 20% of it).

## Why the crew must stop

1. **Tender size:** the tender holds about 1.3 legs of coal. Even fully upgraded it holds 1.8 legs, so a crew can never skip a whole station.
2. **Water:** the tank holds about 1.2 legs and refills only at station water towers. Skipping a station means the boiler overheats.
3. **Fares at boarding:** passengers pay their ticket into the cash box when they board. A good stop pays for the next leg's coal with profit left over; an empty stop does not.
4. **Unlocks:** the next route unlocks from passengers delivered and reputation, never from distance reached.
5. **Completion bonus** scales with how full the coaches are on arrival: 0% at under half full, rising to 100% at full.

## Coal cost against fares (tuning targets)

| Route | Fare per passenger | Passengers at a good stop | Fares from a good stop | Coal for one leg | Coal as share of good-stop fares |
| --- | --- | --- | --- | --- | --- |
| 1. Dust Flats | $15 | 4 | $60 | $20 | 33% |
| 2. Red Rock Canyon | $20 | 6 | $120 | $40 | 33% |
| 3. Silver Hills | $25 | 7 | $175 | $60 | 34% |
| 4. High Trestle Line | $30 | 8 | $240 | $85 | 35% |
| 5. Thunder Pass | $35 | 10 | $350 | $125 | 36% |
| 6. Gold Coast Express | $40 | 12 | $480 | $175 | 36% |

A lazy stop of 2 passengers just covers the coal on Route 2 and falls short from Route 4 on, so skipping passengers stalls the train on the harder routes.

## Recovery when the coal runs out

Running dry is never a dead end, but every way out costs time or money:

| Option | How it works | Cost |
| --- | --- | --- |
| Scavenge | Stop and break up fence posts or old wagons for wood | 30–60 s per load; wood gives half the pressure of coal |
| Company loan | Coal on credit for one leg at the next station | Repaid from the payout plus 25% |
| Rescue tow | After 90 s stalled, a company engine tows the train to the next station | 30% of the cash box (at least $50) and a reputation hit |

## Other pushes to carry passengers

- First-class passengers pay double fares but bring more bandit attention.
- Mail and cargo contracts are offered only to crews who stop at the station.
- An empty train draws fewer bandits but earns almost nothing, so there's no safe shortcut.
