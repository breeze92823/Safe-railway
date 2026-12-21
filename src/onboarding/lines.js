// Old Gus's lines (Phase 12, reworked: captions only, no voice). Tokens in {braces} become the key on a
// keyboard or the button's name on touch (gus.js KEYS). Lines that can repeat have a few variants.
//   prio 1 = urgent (jumps the queue); once = never said twice in a session; cool = min seconds between two
//   of the same line; keep = still shown on a phone (gus.setQuiet: there only corrections and keep lines show);
//   fix = a correction (the player did something wrong): red, urgent, cuts a normal line short.
//
// The first tutorial is a strict step list of driving lessons (tutorial.js); the inspection (stage 3) and bandit (stage 4)
// lessons use the s_poster ... s_end1 and fixWrongArrest ... fixCover lines.
// The tutorial is a strict step list (tutorial.js). Each step has a `s_<step>` line said when it starts (and
// again when the player is stuck); `fix*` lines correct a mistake and say how to put it right.

export const LINES = {
  // --- The depot ---
  intro: { keep: true, once: true, v: ["Mornin', Engineer! Old Gus, your fireman. Let's take her out one step at a time."] },
  resume: { keep: true, once: true, v: ['Back again? Same drill, one step at a time.'] },

  // --- One line per step (tutorial.js STEPS) ---
  s_gauge: { cool: 8, v: ['See that dial? That needle is your steam. Keep it in the GREEN: low she crawls, red she bursts.'] },
  s_door: { cool: 8, v: ['Needle is low. To feed the fire, first open the firebox door: {door}.'] },
  s_shovel: { cool: 8, v: ['Door is open. Now {shovel}, and let go when the ring turns GREEN. Two scoops.'] },
  s_doorClose: { cool: 8, v: ['Good fire! Now shut the door again: {door}. An open door lets the heat out.'] },
  s_brakeOff: { cool: 8, v: ['The brake is on. Take it off: {brakeOff}.'] },
  s_throttle: { cool: 8, v: ['Now open the throttle: {throttleUp}. A little at a time.'] },
  s_cruise: { cool: 12, v: ["We're rolling! Keep an eye on the needle. Low? Door, shovel, door. Red? Ease the throttle: {throttleDown}."] },
  s_thrClose: { cool: 8, v: ['Station ahead! First close the throttle: {throttleDown}, all the way to 0.'] },
  s_brakeIn: { cool: 10, v: ['Now brake: {brakeOn}. Watch the bar, start when it says BRAKE, stop between the striped posts.'] },
  // --- Stage 2: the supplies lesson ---
  s_sIntro: { keep: true, once: true, v: ["Look at the tender, Engineer: half empty. Out on the line you fill her up at the stations. Water's free, coal costs."] },
  s_sOff: { cool: 10, v: ['Good stop. Climb down: {board}. The water tower is right by the tender.'] },
  s_sWater: { cool: 14, v: ['Walk up to the chain hanging from the tower and pull it: hold {pull}. Let go when the tank is full.'] },
  s_sCoal: { cool: 14, v: ['Now coal. Buy it here, it comes out of the cash box: {buyCoal}.'] },
  s_sEnd: { keep: true, once: true, v: ["That's how you keep her fed. Now take her to the end of the line."] },
  sSkipped: { keep: true, once: true, v: ['Right. Water at the tower, coal from the cash box, whenever she runs low.'] },
  // --- Stage 3: the inspection lesson ---
  s_iIntro: { keep: true, once: true, v: ["New today, Engineer: the sheriff wants a hand. At the next stop we check the passengers. One of 'em is a wanted man."] },
  s_iDrive: { cool: 20, v: ['Drive to the station like before, and stop between the posts.'] },
  iDone: { keep: true, once: true, v: ['Fine work! From now on every stop can hide an outlaw, so read the posters. And keep your eyes open on the line: bandits ride out here.'] },
  lessonSkipped: { keep: true, once: true, v: ["You know how it's done, then. Read the posters at every stop."] },
  // --- Stage 4: the bandit lesson ---
  s_bIntro: { keep: true, once: true, v: ["One more thing, Engineer: bandits ride this stretch. When they come, step out and I'll toss you the lasso."] },
  bDone: { keep: true, once: true, v: ["That's how it's done! Bandits can come on any leg from here on. Keep the lasso and the revolver handy."] },
  bSkipped: { keep: true, once: true, v: ['Suit yourself. Lasso is 2, revolver is 1, if they come.'] },
  s_stepOff: { cool: 10, v: ['Nice stop! Climb down to the platform: {board}.'] },
  s_poster: { cool: 12, v: ['Find the Wanted board on the platform and read it: {read}. Remember his face.'] },
  s_posterOpen: { keep: true, once: true, v: ['One poster today. See that big scar? That is our man. Close it when you have a good look.'] },
  s_table: { cool: 12, v: ['Now walk up to the table by the train. The passengers come to you one by one.'] },
  s_arrest: { cool: 12, v: ['Look at each face. Honest folk: {boardP}. The scarred man: {arrest}, then press it again to confirm.'] },
  s_backCab: { cool: 12, v: ['Everyone is sorted. Back to the engine, climb into the cab: {board}.'] },
  s_board: { cool: 14, v: ['Nice stop! Stay at the controls. The passengers climb aboard by themselves, and every one pays a fare.'] },
  boardDone: { keep: true, once: true, v: ['All aboard! Each fare went into the cash box. Now take her out again.'] },
  fixLeaveEarly: { fix: true, cool: 6, v: ["Hold her still! Folks are still climbing aboard. Brake on: {brakeOn}."] },
  s_goAgain: { cool: 10, v: ['Same as before: brake off ({brakeOff}), then throttle ({throttleUp}).'] },
  s_watch: { cool: 20, v: ['Keep her in the green, Engineer. Bandits ride this stretch, keep your eyes open.'] },
  s_outCab: { keep: true, prio: 1, cool: 8, v: ["Riders! Here they come! Step out of the cab: {board}. You can't fight from the controls."] },
  s_lassoPick: { prio: 1, cool: 8, v: ['Here, catch! Take the lasso: {lasso}.'] },
  s_swing: { cool: 8, v: ['Now {swing} to swing the loop over your head. Hold it until the loop is big.'] },
  s_throw: { cool: 8, v: ['Point at a rider, he gets a red outline. Then let go to throw!'] },
  s_rest: { cool: 14, v: ['Get the rest! Rope them, or take the revolver: {gun}. {aim} to aim, {fire} to shoot, {reload} reloads. A headshot counts double.'] },
  s_end1: { cool: 12, v: ["That's the last of 'em! Back to the cab: {board}."] },
  s_cruise2: { cool: 20, v: ['Last stretch. Keep her in the green and watch for the end of the line.'] },

  // --- Good news ---
  scoopGood: { cool: 3, v: ['Clean scoop! Right in the green.', 'Beauty! That is how it is done.'] },
  scoopOk: { cool: 3, v: ['That one went in. Try letting go in the green for a better scoop.'] },
  needleOk: { cool: 25, v: ["That's the stuff. Green's where she likes it.", 'There she goes, back in the green.'] },
  rolling: { once: true, v: ["That's it, we're rolling! the first station is just ahead."] },
  stopSmooth: { cool: 30, v: ['Smooth Stop! Right between the posts.', "Pretty as a picture. That's a Smooth Stop."] },
  arrested: { keep: true, once: true, v: ['Got him! Bounty is in the cash box. Good eye.'] },
  lassoGood: { cool: 4, v: ['Yeehaw! That one is off his horse!', 'Roped him! Next one!'] },
  gusHelp: { keep: true, prio: 1, cool: 10, v: ["I'll take this one, you try the next!", "I've got this one, Engineer. Go for another!"] },
  beaten: { keep: true, once: true, v: ['Bandits beaten! Fine work.'] },
  arrive: { keep: true, once: true, v: ['End of the line! You are a natural. Let us see what the box holds.'] },
  tip: { keep: true, once: true, v: ['A little something from old Gus for the road: ${tip}. Buy yourself something nice.'] },
  skipped: { keep: true, once: true, v: ["Know your trade, then. I'll be in the cab if you need me."] },
  showMe: { keep: true, prio: 1, cool: 2, v: ['Watch me, like this. Your turn next!'] },
  stuck: { cool: 15, v: ['Take your time. The glowing badge shows what to press.'] },

  // --- Corrections: what went wrong, and how to fix it ---
  fixDoorShut: { fix: true, cool: 4, v: ['The door is shut, the coal bounced off! Open it first: {door}.'] },
  fixEarly: { fix: true, cool: 3, v: ['Too early! Keep holding until the ring turns GREEN, then let go.'] },
  fixLate: { fix: true, cool: 3, v: ['Too late, the ring went past the green! Let go as soon as it turns GREEN.'] },
  fixNoCoal: { fix: true, cool: 10, v: ['The tender is empty! Buy coal at the next station.'] },
  fixWrongBrakeKey: { fix: true, cool: 4, v: ['That puts the brake ON! To take it off: {brakeOff}.'] },
  fixBrakeOn: { fix: true, cool: 5, v: ["She won't move, the brake is still on! {brakeOff} first."] },
  fixReverse: { fix: true, cool: 5, v: ["That's reverse! To go forward: {throttleUp}."] },
  fixTooMuch: { fix: true, cool: 12, v: ['Easy! Too much throttle drains the steam. Ease off a bit: {throttleDown}.'] },
  fixLow: { fix: true, cool: 14, v: ['Needle is dropping! Open the door ({door}), shovel ({shovel}), shut the door.'] },
  fixRed: { fix: true, cool: 10, v: ["She's in the red! Ease the throttle ({throttleDown}) or crack the door ({door}) a moment."] },
  fixDoorOpen: { fix: true, cool: 12, v: ['The door is still open, the heat is running out! Shut it: {door}.'] },
  fixBurst: { fix: true, cool: 8, v: ['She burst! {hammer} every glowing leak on the boiler before the timer runs out!'] },
  fixWater: { fix: true, cool: 20, v: ['Boiler water is low! Open the water valve: {valve}. Shut it again when it is full.'] },
  coalTopUp: { keep: true, cool: 90, v: ["Tender's getting low, I've topped her up for you. Out on the line you buy coal at the stations."] },
  fixLeftCab: { fix: true, cool: 8, v: ['Not yet! Nobody is driving. Back in the cab: {board}.'] },
  fixThrottleOpen: { fix: true, cool: 5, v: ['The throttle is still open! Close it first: {throttleDown}.'] },
  fixTooFast: { fix: true, cool: 6, v: ['Too fast for the platform! Brake harder: {brakeOn}.'] },
  fixOvershoot: { fix: true, cool: 6, v: ['Went past the posts! Hold {throttleDown} past 0 into REV to back up, then {brakeOn} between the posts.'] },
  fixShort: { fix: true, cool: 6, v: ['A little short! Take the brake off ({brakeOff}), creep forward ({throttleUp}), then brake between the posts.'] },
  fixWrongArrest: { fix: true, cool: 4, v: ['Wrong man! He was honest. Check the poster again ({posters}) and look for the big scar.'] },
  fixLetThrough: { fix: true, cool: 4, v: ['That was our man, the scar! He slipped aboard. Watch the faces closely next time.'] },
  fixPoint: { fix: true, cool: 6, v: ["Look close, Engineer: this one has the big scar. That's him! {arrest}."] },
  fixShort_lasso: { fix: true, cool: 3, v: ['Let go too soon! Hold it until the loop is big, then let go.'] },
  fixNothing: { fix: true, cool: 3, v: ['Nothing to catch there! Point at a rider first, wait for the red outline.'] },
  fixMiss: { fix: true, cool: 3, v: ['Missed! Wait until he is close and outlined in red, then let go.'] },
  fixInCab: { fix: true, cool: 6, v: ['You cannot rope from the controls! Step out: {board}.'] },
  fixNoLasso: { fix: true, cool: 6, v: ['Your lasso is put away. Take it again: {lasso}.'] },
  fixCover: { fix: true, cool: 12, v: ['You are hurt! Get behind the cab for cover, your health comes back in a few seconds.'] },
  lassoEasy: { keep: true, prio: 1, once: true, v: ["Tricky, eh? I'll slow things down for you while you swing."] },
  shovelEasy: { keep: true, prio: 1, cool: 30, v: ["Here, I'll throw one in for you. Watch the ring and try again."] },
}
