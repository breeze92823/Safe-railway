# Station and passenger inspection

Part of the game design document for Iron Frontier Railway (working title). Index: [README.md](README.md).

At each station the crew lets passengers board one by one and must catch the outlaws on the Wanted board while letting honest travellers through. A good inspection takes 10–20 seconds per passenger; a station holds 4–12 passengers depending on route tier.

## Station flow

1. The engineer stops the train at the platform (Smooth Stop bonus applies).
2. The Wanted board on the platform shows 2–4 hand-drawn posters for this station, each with a sketch and 2–3 written traits.
3. Passengers queue at the coach door. The inspector can look closely, ask one question, check papers and open baggage.
4. The inspector chooses **Board**, **Refuse** or **Arrest** for each passenger.
5. A departure timer (60–120 s) runs; passengers still waiting when it ends are left behind and not paid for.

## Disguises and tells

| Disguise | Tell that gives it away |
| --- | --- |
| Fake beard | Colour doesn't match the eyebrows; it sits slightly crooked; a tug on interaction slips it |
| Hat hiding baldness | Ask them to remove the hat; outlaws stall or refuse |
| Dyed hair | Grey roots at the hairline |
| Eyepatch | Worn over the wrong eye compared with the poster's scar |
| Spectacles | Poster's cheek scar visible below the frame |
| Gloves | Missing finger, or a tattoo showing at the wrist |
| Dressed as a preacher, doctor or lady | Heavy boots, height, a gold tooth when they speak |
| Bandana or scarf | Distinctive voice line, or an accent noted on the poster |
| Walking cane | Poster says "walks with a limp"; the limp switches legs |

## Other checks

- **Papers:** the ticket name must match the ID papers, and the stamp must match this railway's stamp shown on the platform.
- **Question:** "Where are you headed?" An outlaw may name a town that isn't on this line, or the wrong next stop.
- **Baggage:** opened on a table with a short search minigame. Red flags are dynamite, a rope and mask, a large bag of gold, or a copy of their own wanted poster. Honest ranchers may carry a pistol with a permit, so a gun alone is not proof.
- **Nerves:** outlaws sweat, glance at the marshal and avoid eye contact. This is subtle and never conclusive on its own.
- **Accomplices:** unlisted passengers who arrive together, whisper, or hand each other a bag. Catching one reveals the other.

## Outcomes

| Decision | Passenger is honest | Passenger is an outlaw |
| --- | --- | --- |
| Board | Fare paid into the cash box | Robbery or sabotage mid-journey; signals bandits ahead |
| Refuse | Lost fare, small reputation hit | No bounty, but no danger |
| Arrest | Fine paid to the passenger, large reputation hit, newspaper headline | Full bounty, satisfying handcuff and sheriff drag-off animation |

An outlaw who slips through reveals themselves 1–3 minutes after departure, which starts a fight inside the coach. Caught outlaws fill in their portrait in the crew's Outlaw Ledger (a collection book).

Difficulty rises by route: more posters, better disguises, more accomplices and less time.
