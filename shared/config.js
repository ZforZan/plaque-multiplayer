/* ------------------------------------------------------------------
   config.js
   Every number that controls how the game feels is in this file.
   To make the game easier, harder, longer or shorter, change it here.
------------------------------------------------------------------- */

export const CONFIG = {
  /* How long each phase lasts, in real seconds. */
  phase1Seconds: 180,
  phase2Seconds: 300,

  /* The story clock, counted in minutes since midnight:
     22 * 60 is 10:00 PM and 23 * 60 + 59 is 11:59 PM. */
  clockStart: 22 * 60,
  clockPhase2: 22 * 60 + 45,
  clockEnd: 23 * 60 + 59,

  /* Blockage rules. */
  loseAt: 90,        // the game ends the moment blockage reaches this
  dangerAt: 85,      // screen dims, sound fades and movement slows from here

  /* Cap Strength left after Phase 1 decides how Phase 2 begins. */
  carryOver: [
    { min: 75, blockage: 30, upgrades: 4 },
    { min: 50, blockage: 40, upgrades: 3 },
    { min: 25, blockage: 50, upgrades: 2 },
    { min: 0,  blockage: 60, upgrades: 2 }
  ],

  /* Every player, Angel or Devil. */
  player: {
    health: 100,
    radius: 0.9,
    speed: 14,
    response: 6,          // how quickly swimming reaches full speed
    dashSpeed: 44,
    dashTime: 0.2,
    dashCooldown: 1.1,
    dashWithSurge: 1.5,   // dashing with the heartbeat surge goes farther
    dashAgainstSurge: 0.65,
    respawnSeconds: 5,
    regenDelay: 4,
    regenPerSecond: 5
  },

  attacks: {
    shot:  { damage: 1, perSecond: 6, speed: 70, range: 27, aimHelp: 0.5 },
    close: { damage: 3, cooldown: 0.42, range: 5.6, cone: 0.55 },
    slash: { damage: 7, cooldown: 7, range: 30, width: 4.2, speed: 46 },
    burst: { damage: 2, cooldown: 12, radius: 14, push: 30, stun: 1.1, widen: 4 },
    halo:  { cooldown: 28, seconds: 6 }
  },

  /* What a Devil player can do. */
  devil: {
    radius: 1.0,
    armor: 1.25,          // an Angel attack takes this many times its damage from a Devil player
    bite:   { damage: 11, cap: 0.7, cooldown: 0.45, range: 4.6, cone: 0.5 },
    spike:  { damage: 8, cooldown: 1.4, speed: 42, range: 32, slow: 0.55, slowSeconds: 1.6 },
    drill:  { cap: 2.2, seconds: 4, reach: 4.5, cooldown: 11 },
    strand: { seconds: 1.3, cooldown: 9 },
    call:   { rushers: 3, clumpers: 2, cooldown: 14 },
    pulse:  { seconds: 6, cooldown: 26 }
  },

  /* One of these is chosen between the two phases. */
  upgrades: [
    { id: "slash", key: "Q", name: "Plasmin Slash",
      text: "Ready again in 4.5 seconds instead of 7, and cuts a wider path." },
    { id: "burst", key: "E", name: "Nitric Burst",
      text: "Reaches farther, hits harder and keeps the artery wide for 7 seconds." },
    { id: "halo", key: "R", name: "Halo Guard",
      text: "Lasts 10 seconds instead of 6." },
    { id: "shot", key: "Left click", name: "Basic shot",
      text: "Fires two bolts at a time." }
  ],

  /* The same choice for a Devil player. */
  devilUpgrades: [
    { id: "drill", key: "Q", name: "Strand", text: "Ready again in 6 seconds instead of 9." },
    { id: "call", key: "E", name: "Call", text: "Brings four Clumpers instead of two." },
    { id: "bite", key: "Left click", name: "Bite", text: "Bites half as hard again." },
    { id: "pulse", key: "R", name: "Dark Pulse", text: "Lasts 10 seconds instead of 6." }
  ],

  enemies: {
    rusher:  { hp: 2,  radius: 0.85, speed: 9.5, turn: 2.6, bite: 1.0, gnaw: 0.26, touch: 9 },
    borer:   { hp: 14, radius: 1.7,  speed: 4.6, turn: 1.4, bite: 2.5, gnaw: 1.15, touch: 10 },
    weaver:  { hp: 6,  radius: 1.15, speed: 7.6, turn: 2.0, touch: 6 },
    clumper: { hp: 3,  radius: 1.0,  speed: 7.0, turn: 1.8, touch: 5, mergeSeconds: 3.6 }
  },

  strand: { hp: 3, cutReward: 0.6, spinSpeed: 7.5, max: 16 },

  /* Phase 1 waves: seconds after the start, and who comes.
     "back" waves arrive from the dark end, so the player has to turn. */
  waves: [
    { at: 4,   rushers: 4 },
    { at: 15,  rushers: 5 },
    { at: 27,  rushers: 7 },
    { at: 41,  rushers: 5,  borers: 1 },
    { at: 56,  rushers: 8 },
    { at: 70,  rushers: 7,  borers: 1 },
    { at: 84,  rushers: 8,  back: 2 },
    { at: 98,  rushers: 5,  borers: 2 },
    { at: 113, rushers: 8,  back: 3 },
    { at: 128, rushers: 7,  borers: 2 },
    { at: 142, rushers: 9,  back: 3 },
    { at: 156, rushers: 8,  borers: 2, back: 3 },
    { at: 168, rushers: 8,  back: 4 }
  ],

  /* What the family says outside. The player hears it through the chest. */
  voices1: [
    { at: 9,   who: "Zandrew's daughter", text: "A little higher on the left. Perfect." },
    { at: 46,  who: "Grandchild", text: "Grandpa, why are you holding your chest?" },
    { at: 90,  who: "Zandrew", text: "Just tired. Give me a minute." },
    { at: 132, who: "Grandchild", text: "You're sweating. I'm getting Mom." },
    { at: 164, who: "Zandrew", text: "It hurts. It really hurts." }
  ],
  voices2: [
    { at: 3,   who: "Grandchild", text: "Help! Please, my grandpa needs an ambulance!" },
    { at: 96,  who: "Paramedic", text: "We have him. Stay with us, sir." },
    { at: 172, who: "Paramedic", text: "Ninety-nine years old. Tell them we are close." },
    { at: 214, who: "Nurse", text: "Straight to the operating room." },
    { at: 262, who: "Doctor", text: "I can see the blockage. Get me the balloon." },
    { at: 286, who: "Doctor", text: "Almost there. Hold on, Zandrew." }
  ],

  /* Help from outside, used in Phase 2. */
  help: {
    aspirin: { who: "Emergency operator", text: "Have him chew an aspirin.",
               note: "Aspirin: Clumpers slow down for 10 seconds", seconds: 10 },
    thinner: { who: "Paramedic", text: "Starting the blood thinner now.",
               note: "Blood thinner: Weavers slow down for 10 seconds", seconds: 10 },
    oxygen:  { who: "Paramedic", text: "Oxygen on. Breathe slowly for me.",
               note: "Oxygen: full health and every skill is ready", seconds: 0 }
  }
};

/* The four levels. "scale" changes wave size, "speed" changes how fast
   Devil cells swim, "growth" is the blockage added every second. */
export const DIFFICULTIES = [
  {
    id: "unstable", level: "Easy", name: "Unstable Angina", label: "",
    fact: "Blood flow to the heart is reduced, but no heart muscle has died yet.",
    play: "Small waves. The blockage grows slowly, and you get the most outside help.",
    scale: 0.62, speed: 0.86, bite: 0.7, growth: 0.036, strandGrowth: 0.028, clump: 0.85,
    weaverEvery: 8.5, clumperEvery: 4.2, hunterEvery: 13, hunters: 2, touch: 0.7,
    help: [ { at: 34, type: "aspirin" }, { at: 112, type: "oxygen" },
            { at: 184, type: "thinner" }, { at: 240, type: "aspirin" } ]
  },
  {
    id: "nstemi", level: "Medium", name: "NSTEMI", label: "Partial heart attack",
    fact: "A heart attack, usually from an artery that is partly blocked.",
    play: "Mixed waves. The blockage grows at a normal pace, with some outside help.",
    scale: 0.92, speed: 1.0, bite: 1.0, growth: 0.050, strandGrowth: 0.050, clump: 1.2,
    weaverEvery: 5.8, clumperEvery: 2.8, hunterEvery: 10.5, hunters: 3, touch: 1,
    help: [ { at: 34, type: "aspirin" }, { at: 130, type: "oxygen" }, { at: 226, type: "thinner" } ]
  },
  {
    id: "widowmaker", level: "Hard", name: "Widowmaker", label: "",
    fact: "A full blockage at the start of the LAD, which feeds about half of the heart muscle.",
    play: "Large waves. The blockage grows fast, and help comes only once.",
    scale: 1.4, speed: 1.12, bite: 1.05, growth: 0.060, strandGrowth: 0.060, clump: 1.35,
    weaverEvery: 4.4, clumperEvery: 2.05, hunterEvery: 8.5, hunters: 4, touch: 1.15,
    help: [ { at: 60, type: "aspirin" } ]
  },
  {
    id: "leftmain", level: "Hardest", name: "Left Main", label: "",
    fact: "The trunk that feeds the LAD and its neighbor is blocked. Few patients reach a hospital.",
    play: "Everything at once, with no outside help.",
    scale: 1.75, speed: 1.22, bite: 1.1, growth: 0.070, strandGrowth: 0.070, clump: 1.45,
    weaverEvery: 3.7, clumperEvery: 1.7, hunterEvery: 7.5, hunters: 5, touch: 1.3,
    help: [], locked: true
  }
];

/* Online matches. A match has two rounds, and the teams swap sides after the
   first, so everyone plays both. Rounds are shorter than a solo game. */
export const ONLINE = {
  teamMost: 3,               // players on each side, at most
  phase1Seconds: 75,
  phase2Seconds: 120,
  countdownSeconds: 4,
  sceneSeconds: 7,           // the plaque tears
  upgradeSeconds: 12,        // then the first upgrade is chosen for you
  resultSeconds: 9,          // between the rounds
  returnSeconds: 30,         // a lost player can come back this long
  haloRest: 12               // seconds before any teammate can use Halo Guard again
};

/* A solo round in 95 seconds, for tests and demos. */
export const QUICK = { phase1Seconds: 45, phase2Seconds: 50 };

/* How the computer's Devil cells change with the length of a round and with
   the number of players on each side. */
export function pacing(seconds, angels, devils, online) {
  const short1 = CONFIG.phase1Seconds / seconds.phase1, short2 = CONFIG.phase2Seconds / seconds.phase2;
  /* More players on a side bring more work for the other side. */
  const crowd = online ? 0.55 + 0.45 * angels - 0.2 * (devils - angels) : 1, hard = online ? 1 + 0.3 * (angels - 1) : 1;
  return {
    waveTime: 1 / short1,                       // waves come at the same part of the phase
    waveSize: crowd,
    waveSkip: short1 > 1.5,                     // leave out every third wave in a short phase
    growth: (1 + (short2 - 1) * 0.4) * (online ? 1.45 * hard : 1),
    strandGrowth: (1 + (short2 - 1) * 0.28) * (online ? 1.5 * hard : 1),
    clump: online ? 1.35 * hard : 1,
    every: (1 / (1 + (short2 - 1) * 0.2)) / crowd
  };
}
