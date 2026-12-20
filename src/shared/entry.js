// The server bundle's entry (scripts/sync-shared.mjs): what the crew room needs from the game.
export { createCrewSim } from './crewSim.js'
export { ECONOMY, UPGRADES, SHOP } from '../config.js'
export { ROUTES, routeById, tenderShovels } from '../routes.js'
export { encodeSnap, decodeSnap, newSnap, writePose, readPose, poseSize, POSE_MAX, decodePoseBytes } from './wire.js'
export { createCrewAi, settleAi, newView, JOB, ACT } from './crewAi.js'
export { createAiBody, AI_NODES } from './aiBody.js'
export { AI, CREW, WEAPONS } from '../config.js'
