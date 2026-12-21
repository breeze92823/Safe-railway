import { crewOf } from './config.js'

// Players riding this train (1 solo, 2 duo, 3 trio; there is no AI crew). Solo is always 1; a crew run follows the room's roster
// (net/crewGame.js). The danger rolled on this screen (outlaws at a stop, riders in an attack, the gang boss) reads it through
// CREW_SIZE in config.js, the same tables the room uses.
let n = 1
export const crewSize = () => n
export const setCrewSize = (v) => {
  n = crewOf(v)
}
