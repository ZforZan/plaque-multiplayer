/* ------------------------------------------------------------------
   audio.js
   Every sound is made here with the Web Audio API. There are no sound
   files. tone() makes a note, hiss() makes filtered noise, and the
   other functions combine them.
------------------------------------------------------------------- */
import { clamp, lerp } from "/shared/numbers.js";
import { rand, pick, Save } from "./base.js";

export const Sound = {
  ctx: null,
  volume: Save.get("volume", 0.8),

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.volume;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -14; limiter.ratio.value = 6;
    this.master.connect(limiter).connect(c.destination);

    /* Everything in the world passes this filter. The danger zone closes it. */
    this.muffle = c.createBiquadFilter(); this.muffle.type = "lowpass"; this.muffle.frequency.value = 18000;
    this.muffle.connect(this.master);
    this.world = c.createGain(); this.world.connect(this.muffle);
    this.music = c.createGain(); this.music.gain.value = 1; this.music.connect(this.muffle);
    this.clean = c.createGain(); this.clean.connect(this.master);     // menus and story

    const n = Math.round(c.sampleRate * 1.3), buffer = c.createBuffer(1, n, c.sampleRate), d = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; brown = (brown + 0.02 * w) / 1.02; d[i] = w * 0.35 + brown * 2.2; }
    this.noise = buffer;

    /* The rush of blood, always there and louder with every surge. */
    const src = c.createBufferSource(); src.buffer = buffer; src.loop = true;
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 240;
    this.rushFilter = lp; this.rush = c.createGain(); this.rush.gain.value = 0;
    src.connect(lp).connect(this.rush).connect(this.world); src.start();
    document.addEventListener("visibilitychange", () => { document.hidden ? c.suspend() : c.resume(); });
  },

  setVolume(v) { this.volume = v; Save.set("volume", v); if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); },

  /* The pause screen: the blood goes quiet and the music drops. */
  hush(on) {
    if (!this.ctx) return;
    this.world.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.12);
    this.music.gain.setTargetAtTime(on ? 0.3 : 1, this.ctx.currentTime, 0.12);
  },

  /* Called every frame with the state of the world. */
  update(surge, flow, danger, inArtery) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.rush.gain.setTargetAtTime(inArtery ? (0.10 + surge * 0.34) * (0.35 + 0.65 * flow) : 0, t, 0.04);
    this.rushFilter.frequency.setTargetAtTime(190 + surge * 420, t, 0.05);
    this.muffle.frequency.setTargetAtTime(danger > 0 ? lerp(5200, 520, danger) : 18000, t, 0.2);
    this.playMusic(t);
  },

  tone(o) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + (o.at || 0), osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.from, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + (o.bend || o.time));
    const ramp = o.soft ? "linearRampToValueAtTime" : "exponentialRampToValueAtTime";   // soft: music fades evenly
    g.gain.setValueAtTime(0.0001, t);
    g.gain[ramp](Math.max(0.0002, (o.gain || 0.2) * this.loud), t + (o.attack || 0.005));
    g.gain[ramp](0.0001, t + o.time);
    let last = osc;
    if (o.cut) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = o.cut; osc.connect(f); last = f; }
    last.connect(g).connect(o.out || this.world);
    osc.start(t); osc.stop(t + o.time + 0.05);
  },

  hiss(o) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + (o.at || 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true;
    f.type = o.type || "bandpass"; f.Q.value = o.q || 1;
    f.frequency.setValueAtTime(o.from, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.to), t + o.time);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, (o.gain || 0.2) * this.loud), t + (o.attack || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.time);
    s.connect(f).connect(g).connect(o.out || this.world);
    s.start(t, Math.random()); s.stop(t + o.time + 0.05);
  },

  /* Play a sound that comes from some way off. Far sounds are quiet or not played at all. */
  loud: 1,
  away(distance, play) {
    const loud = 1 / (1 + (distance / 11) ** 2);
    if (loud < 0.05) return;
    this.loud = loud; play(); this.loud = 1;
  },

  /* ---- the heart ---- */
  beat(part, flow = 1, loud = 1) {
    const g = (part ? 0.42 : 0.62) * (0.55 + 0.45 * flow) * loud;
    this.tone({ from: part ? 74 : 58, to: part ? 44 : 34, time: part ? 0.16 : 0.24, gain: g });
    this.hiss({ type: "lowpass", from: part ? 170 : 120, time: 0.09, gain: g * 0.35 });
  },

  /* ---- fighting ---- */
  shoot()  { this.tone({ type: "triangle", from: rand(980, 1080), to: 420, time: 0.09, gain: 0.085 }); this.hiss({ from: 3800, to: 1800, time: 0.05, gain: 0.03 }); },
  close()  { this.hiss({ from: 700, to: 2600, time: 0.13, gain: 0.16, q: 0.8 }); this.tone({ type: "triangle", from: 210, to: 110, time: 0.10, gain: 0.12 }); },
  slash()  { this.hiss({ from: 900, to: 5200, time: 0.34, gain: 0.26, q: 0.7 }); this.tone({ type: "sawtooth", from: 320, to: 1250, time: 0.26, gain: 0.07, cut: 2600 }); this.tone({ from: 1568, to: 2093, time: 0.5, gain: 0.05 }); },
  burst()  { this.tone({ from: 150, to: 32, time: 0.75, gain: 0.55 }); this.hiss({ type: "lowpass", from: 2400, to: 110, time: 0.8, gain: 0.42 }); },
  halo()   { [523, 659, 784, 1047].forEach((f, i) => this.tone({ type: "triangle", from: f, time: 1.5, gain: 0.075, at: i * 0.07, attack: 0.05 })); },
  haloEnd(){ this.tone({ type: "triangle", from: 784, to: 392, time: 0.5, gain: 0.06 }); },
  ready()  { this.tone({ from: 1175, time: 0.12, gain: 0.035 }); this.tone({ from: 1568, time: 0.16, gain: 0.03, at: 0.06 }); },
  notReady() { this.tone({ type: "square", from: 150, time: 0.06, gain: 0.03, cut: 700 }); },
  hit()    { this.tone({ type: "square", from: rand(300, 360), to: 130, time: 0.05, gain: 0.05, cut: 1600 }); },
  kill(big){ this.hiss({ type: "lowpass", from: big ? 1300 : 2000, to: 130, time: big ? 0.5 : 0.24, gain: big ? 0.36 : 0.20 }); this.tone({ type: "sawtooth", from: big ? 150 : 240, to: 42, time: big ? 0.45 : 0.2, gain: 0.10, cut: 900 }); },
  bite()   { this.hiss({ from: 460, to: 170, time: 0.18, gain: 0.30, q: 2 }); this.tone({ type: "sawtooth", from: 96, to: 52, time: 0.2, gain: 0.14, cut: 420 }); },
  hurt()   { this.tone({ type: "sawtooth", from: 170, to: 55, time: 0.26, gain: 0.20, cut: 900 }); this.hiss({ type: "lowpass", from: 900, time: 0.15, gain: 0.22 }); },
  down()   { this.tone({ type: "triangle", from: 440, to: 55, time: 1.3, gain: 0.22 }); },
  back()   { [392, 523, 784].forEach((f, i) => this.tone({ type: "triangle", from: f, time: 0.4, gain: 0.08, at: i * 0.08 })); },
  dash(withSurge) { this.hiss({ from: withSurge ? 420 : 620, to: withSurge ? 2400 : 1300, time: withSurge ? 0.36 : 0.22, gain: withSurge ? 0.30 : 0.17, q: 0.7 }); },
  wave()   { this.tone({ type: "sawtooth", from: 82, to: 62, time: 1.2, gain: 0.13, cut: 360, attack: 0.2 }); this.tone({ type: "sawtooth", from: 87, to: 65, time: 1.2, gain: 0.11, cut: 360, attack: 0.2 }); },
  spike()  { this.hiss({ from: 2600, to: 700, time: 0.16, gain: 0.12, q: 1.4 }); this.tone({ type: "sawtooth", from: 300, to: 90, time: 0.14, gain: 0.08, cut: 1400 }); },
  pulse()  { this.tone({ from: 90, to: 28, time: 1.1, gain: 0.5 }); this.hiss({ type: "lowpass", from: 900, to: 60, time: 1.0, gain: 0.30 }); this.tone({ type: "sawtooth", from: 62, to: 49, time: 1.0, gain: 0.10, cut: 240 }); },
  call()   { [0, 0.11, 0.22].forEach((at, i) => this.tone({ type: "sawtooth", from: 120 + i * 26, to: 78, time: 0.22, gain: 0.12, cut: 620, at })); },
  count(last) { this.tone({ type: "triangle", from: last ? 784 : 523, time: last ? 0.5 : 0.16, gain: 0.10, out: this.clean }); },
  strandDone() { this.tone({ type: "triangle", from: 196, to: 185, time: 0.45, gain: 0.10 }); },
  cut()    { this.tone({ type: "triangle", from: rand(660, 760), to: 1500, time: 0.12, gain: 0.09 }); this.hiss({ from: 3200, time: 0.07, gain: 0.08 }); },
  merge()  { this.hiss({ type: "lowpass", from: 420, to: 70, time: 0.5, gain: 0.34 }); this.tone({ from: 92, to: 40, time: 0.4, gain: 0.24 }); },
  help()   { [659, 880, 1109, 1319].forEach((f, i) => this.tone({ from: f, time: 0.7, gain: 0.06, at: i * 0.09, out: this.clean })); },

  /* ---- menus ---- */
  move()   { this.tone({ from: 520, time: 0.05, gain: 0.03, out: this.clean }); },
  click()  { this.tone({ type: "triangle", from: 392, to: 588, time: 0.12, gain: 0.07, out: this.clean }); },

  /* ---- story ---- */
  tear()   { this.hiss({ type: "lowpass", from: 5200, to: 90, time: 1.7, gain: 0.7 }); this.tone({ from: 120, to: 24, time: 1.6, gain: 0.7 }); this.hiss({ from: 260, to: 900, time: 0.5, gain: 0.35, q: 3 }); },
  thud()   { this.tone({ from: 95, to: 30, time: 0.4, gain: 0.5, out: this.clean }); this.hiss({ type: "lowpass", from: 500, to: 80, time: 0.25, gain: 0.3, out: this.clean }); },
  monitor(){ this.tone({ from: 988, time: 0.10, gain: 0.05, out: this.clean }); },
  flatline(seconds = 3) { this.tone({ from: 988, time: seconds, gain: 0.05, attack: 0.02, out: this.clean }); },
  puff()   { this.hiss({ from: 1500, to: 500, time: 0.7, gain: 0.22, attack: 0.12, q: 0.6, out: this.clean }); },
  balloon(){ this.hiss({ from: 300, to: 1400, time: 1.8, gain: 0.12, attack: 0.5, q: 2, out: this.clean }); this.tone({ from: 90, to: 190, time: 1.8, gain: 0.12, attack: 0.4, out: this.clean }); },
  siren(seconds = 5, gain = 0.035) {
    for (let i = 0; i < seconds / 1.1; i++) {
      this.tone({ type: "triangle", from: 640, to: 960, bend: 0.5, time: 0.55, gain, cut: 700, at: i * 1.1, attack: 0.05 });
      this.tone({ type: "triangle", from: 960, to: 640, bend: 0.5, time: 0.55, gain, cut: 700, at: i * 1.1 + 0.55, attack: 0.05 });
    }
  },
  /* A muffled voice: one soft bent note for each syllable or so. */
  mumble(text, pitch = 190, out) {
    const words = text.split(/\s+/).length, n = clamp(Math.round(words * 1.3), 2, 16);
    for (let i = 0; i < n; i++) {
      const f = pitch * rand(0.86, 1.22) * (i === n - 1 && text.endsWith("?") ? 1.25 : 1);
      this.tone({ type: "triangle", from: f, to: f * rand(0.86, 1.1), time: rand(0.10, 0.17), gain: 0.055, cut: 620, at: i * 0.135 + rand(0, 0.03), attack: 0.02, out });
    }
  },

  /* A small music box tune, written for the birthday scenes. */
  birthday() {
    const tune = [[0, 72], [1, 76], [2, 79], [3, 84], [4.5, 83], [5, 81], [6, 79], [7.5, 76], [8, 77], [9, 81], [10, 84], [11, 86], [12.5, 84], [13, 83], [14, 84], [14, 76], [14, 72]];
    for (const [beat, note] of tune) this.pluck(note, beat * 0.36, 0.085, this.clean);
    [[0, 48], [2, 55], [4, 53], [6, 55], [8, 53], [10, 57], [12, 55], [14, 48]].forEach(([b, n]) => this.pluck(n, b * 0.36, 0.07, this.clean));
  },
  pluck(note, at, gain, out) {
    const f = 440 * 2 ** ((note - 69) / 12);
    this.tone({ from: f, time: 1.2, gain, at, out });
    this.tone({ from: f * 3.01, time: 0.35, gain: gain * 0.22, at, out });
  },

  /* ---- music: slow chords made of three soft voices ---- */
  mood: "none", nextChord: 0, chordIndex: 0,
  moods: {
    menu:   { seconds: 7, gain: 0.060, cut: 780,  chords: [[50, 57, 65, 69], [46, 53, 62, 65], [48, 55, 64, 67], [45, 52, 60, 64]], pluck: 0.5 },
    phase1: { seconds: 5, gain: 0.058, cut: 620,  chords: [[38, 50, 57, 65], [38, 50, 58, 65], [36, 48, 55, 63], [41, 53, 57, 60]], pluck: 0.25 },
    phase2: { seconds: 4, gain: 0.058, cut: 760,  chords: [[37, 49, 56, 64], [37, 49, 57, 64], [35, 47, 56, 62], [32, 44, 51, 59]], pluck: 0.15, low: true },
    story:  { seconds: 6, gain: 0.050, cut: 700,  chords: [[45, 57, 64, 72], [41, 53, 60, 69], [48, 55, 64, 72], [43, 55, 62, 71]], pluck: 0.6 },
    grief:  { seconds: 7, gain: 0.060, cut: 520,  chords: [[45, 52, 60, 64], [41, 48, 57, 60], [38, 50, 57, 65], [40, 52, 59, 64]], pluck: 0.2 }
  },
  setMood(m) { if (this.mood !== m) { this.mood = m; this.nextChord = 0; this.chordIndex = 0; } },
  playMusic(t) {
    const m = this.moods[this.mood];
    if (!m || t < this.nextChord) return;
    const chord = m.chords[this.chordIndex++ % m.chords.length];
    this.nextChord = t + m.seconds;
    for (const note of chord) for (const cents of [-6, 5]) {
      this.tone({ type: "sawtooth", from: 440 * 2 ** ((note - 69 + cents / 100) / 12), time: m.seconds * 1.45, attack: m.seconds * 0.45, gain: m.gain * 0.5, cut: m.cut, out: this.music, soft: true });
    }
    if (m.low) for (let i = 0; i < 8; i++) this.tone({ type: "triangle", from: 440 * 2 ** ((chord[0] - 69) / 12), time: 0.28, gain: 0.07, at: i * m.seconds / 8, cut: 300, out: this.music });
    for (let i = 0; i < 4; i++) if (Math.random() < m.pluck) this.pluck(pick(chord) + 24, rand(0, m.seconds), 0.045, this.music);
  }
};
