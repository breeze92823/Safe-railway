// Old Gus's lines (Phase 12). Text only: the voice is a synthesized mumble (gus.js) and every line
// is also a caption, so the lesson works with the sound off. Tokens in {braces} become the key on a
// keyboard or the button's name on touch (gus.js `control`). Lines that can repeat have 3-5 variants.
//   prio 1 = urgent (jumps the queue); once = never said twice in a session; cool = min seconds
//   between two of the same line.

export const LINES = {
  // --- The depot ---
  intro: { once: true, v: ["Mornin', Engineer! Old Gus, your fireman. Eyes on that gauge: it's your boiler."] },
  resume: { once: true, v: ["Back again? Same drill. I'll keep it short this time."] },
  gaugeLook: { once: true, v: ['Needle in the green, she pulls. Too low, she crawls. Too high, she bursts.'] },
  // --- Coal ---
  needle: {
    prio: 1, cool: 18,
    v: ["Needle's dropping, shovel!", "She's cooling off, feed her coal!", "Steam's falling! Coal in the firebox!", "Needle's sinking, get some coal on!", 'Gauge is low, shovel some coal, friend!'],
  },
  door: { once: true, v: ['First, open the firebox door: {door}. Then shovel: {shovel}.'] },
  shovelNow: { cool: 20, v: ['Door is open. Now {shovel} to shovel it in.', 'Shovel it! {shovel} throws a scoop.', 'Coal now: {shovel}. Release when the ring is bright.'] },
  doorShut: { once: true, v: ['Shut the door ({door}) or the heat all runs out of her.'] },
  needleOk: { cool: 25, v: ["That's the stuff. Green's where she likes it.", 'Good scoop! She is warming up.', 'There she goes, back in the green.', 'Nice. Keep her happy.'] },
  // --- Throttle and brake ---
  brakeOff: { once: true, v: ['Brake is on. Ease it off: {brake}.'] },
  throttle: { once: true, v: ['Now open the throttle: {throttle}. Gently, now.'] },
  rolling: { once: true, v: ["That's it, we're rolling! Dry Creek is just ahead."] },
  // --- The red ---
  red: {
    prio: 1, cool: 16,
    v: ["She's in the red! Throttle back, crack the door!", 'Too hot! Ease off the throttle!', 'Pressure is way up, back it off before she bursts!', "Easy, easy! She'll blow if you keep that up!"],
  },
  redOk: { cool: 30, v: ['Easy does it. Back in the green.', 'Whew. That was close.', 'Good. She settled down.'] },
  // --- Stopping ---
  approach: { once: true, v: ['Station ahead. Close the throttle and brake easy: {brake}.'] },
  brakeMore: { cool: 12, v: ['Brake a little more, we are coming in fast.', 'Too quick! Squeeze the brake.', 'Slow her down, the platform is right there.'] },
  stopSmooth: { cool: 30, v: ['Smooth Stop! Right between the posts.', 'Smooth as butter. The passengers like that.', "Pretty as a picture. That's a Smooth Stop."] },
  overshoot: { prio: 1, cool: 20, v: ['Overshot! Pull the throttle back into REV to back up.', 'Too far! Reverse her, nice and slow.', 'Went past the posts. Back her up a touch.'] },
  short: { cool: 20, v: ['Short of the posts. Creep forward a hair.', 'A little further, between the striped posts.', 'Nudge her ahead, just to the marks.'] },
  // --- The poster and the arrest ---
  climbDown: { once: true, v: ['Hop down: {board}. Then to the Wanted board: {read}.'] },
  poster: { once: true, v: ['One poster today. See that big scar? That is our man.'] },
  walkUp: { once: true, v: ['He is in the line. Walk up to the table and have a look at him.'] },
  arrest: { once: true, v: ["That's him, the scar! Arrest: {arrest}. Tap again to confirm."] },
  arrested: { once: true, v: ['Got him! Bounty is in the cash box. Good eye.'] },
  boardingDone: { once: true, v: ['The rest are aboard. Back up to the cab: {board}.'] },
  backToCab: { cool: 25, v: ['Back in the cab, Engineer, we have a schedule.', 'Up you go. The train will not drive itself.'] },
  goAgain: { cool: 30, v: ['All aboard! Brake off, throttle up, and we are rolling.', 'Everyone is on. Release the brake and open her up.'] },
  // --- The attack ---
  bandits: { prio: 1, once: true, v: ["Riders! Three of 'em! Out of the cab, I'll throw you the lasso!"] },
  outCab: { cool: 15, v: ['Step out of the cab: {board}. You cannot rope from the controls.'] },
  lassoGive: { prio: 1, once: true, v: ['Here, catch! Hold {lasso} for the lasso, swing it, let go to throw.'] },
  lassoSwing: { cool: 14, v: ['Swing it round: {swing}. Let go to throw it at a rider.', 'Throw it at a rider. The aim assist will help you.', 'Rope him! Release to throw.'] },
  lassoGood: { once: true, v: ['Yeehaw! That one is off his horse!'] },
  gusHelp: { prio: 1, cool: 12, v: ["I'll get that one, Engineer!", 'Hold on, I have got him!', 'Stay down, I have this one!'] },
  beaten: { once: true, v: ['Bandits beaten! Fine rope work.'] },
  // --- Arrival ---
  arrive: { once: true, v: ['End of the line! You are a natural. Let us see what the box holds.'] },
  tip: { once: true, v: ['A little something from old Gus for the road: ${tip}. Buy yourself something nice.'] },
  skipped: { once: true, v: ["Know your trade, then. I'll be in the cab if you need me."] },
}
