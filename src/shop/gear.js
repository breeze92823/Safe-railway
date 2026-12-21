// What the player's gear does right now (Part D), set by shop/loadout.js from the save and read where it acts: the spyglass by the
// bandit director (bandits/director.js), the armoured plates by the incoming fire (combat/combat.js). Plain numbers, no allocation.
export const GEAR = {
  spyglass: false, // owned: earlier warning (solo) and a count + side banner at every attack
  plates: 0, // share of the bandit shots that would hit you in a coach or on its roof that the plates stop (0 = none)
}
