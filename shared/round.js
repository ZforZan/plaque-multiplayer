/* ------------------------------------------------------------------
   round.js
   One round: Phase 1, the tear, and Phase 2. This is the whole game
   without any picture or sound. The browser runs it for a solo game and
   the server runs it for an online match.

     ready > PHASE 1 > torn > PHASE 2 > over

   It never draws. It tells what happened with events, for example
   emit("kill", { ... }), and the screen turns those into light and sound.
------------------------------------------------------------------- */
import { CONFIG, DIFFICULTIES, pacing } from "./config.js";
import { Dice, clamp, damp, lerp, smooth } from "./numbers.js";
import { Vec3 } from "./vec3.js";
import { Tube } from "./tube.js";
import { Heart } from "./heart.js";
import { Cells } from "./cells.js";
import { Strands } from "./strands.js";
import { Swimmer, KEY, ACT } from "./swimmer.js";
import { angelSkills, moveBolts, moveSlashes } from "./angel.js";
import { devilSkills } from "./devil.js";

export const skillsOf = p => (p.side === "angel" ? angelSkills : devilSkills);
const LOOK = new Vec3(), SEEN = new Vec3(), TRAIL = 30, TRAIL_STEP = 1 / 60;

export class Round {
  /* players: [{ id, name, side: "angel" or "devil", robot: skill or null }] */
  constructor({ level = 0, players, seconds, online = false, seed, cover = null, onEvent = () => {} }) {
    this.dice = new Dice(seed);
    this.level = DIFFICULTIES[level]; this.levelIndex = level;
    this.online = online;
    this.cover = cover;            // red blood cells, which only a solo game has as cover
    this.onEvent = onEvent;
    this.seconds = { phase1: seconds?.phase1 ?? CONFIG.phase1Seconds, phase2: seconds?.phase2 ?? CONFIG.phase2Seconds };
    this.tube = new Tube();
    this.heart = new Heart(this.dice);
    this.players = [];
    players.forEach((p, i) => this.players.push(new Swimmer(this, i, p)));
    this.cells = new Cells(this);
    this.strands = new Strands(this);
    this.bolts = []; this.slashes = [];
    this.pace = pacing(this.seconds, Math.max(1, this.angels.length), this.devils.length, online);
    this.waves = CONFIG.waves.filter((w, i) => !this.pace.waveSkip || i % 3 !== 1).map(w => ({ ...w, at: w.at * this.pace.waveTime }));
    this.state = "ready"; this.phase = 0; this.time = 0;
    this.now = 0;                  // seconds since the round was made. It never goes back.
    this.hold = 0;                 // seconds to wait before a phase really begins
    this.cap = 100; this.blockage = this.blockageStart = 0; this.danger = 0;
    this.haloLeft = 0; this.haloRest = 0; this.widenLeft = 0;
    this.clock = CONFIG.clockStart;
  }

  emit(type, data = {}) { data.type = type; this.onEvent(data); }

  get angels() { return this.players.filter(p => p.side === "angel"); }
  get devils() { return this.players.filter(p => p.side === "devil"); }
  get haloOn() { return this.haloLeft > 0; }
  get running() { return (this.state === "phase1" || this.state === "phase2") && this.hold <= 0; }

  /* Everything an Angel can hit: the computer's cells and the Devil players. */
  devilTargets() { return [...this.cells.list, ...this.devils.filter(p => p.alive && p.safe <= 0)]; }

  strike(target, damage, dir, { push = 0, stun = 0, by }) {
    if (!(target instanceof Swimmer)) return this.cells.hurt(target, damage, dir, { push, stun, by });
    if (stun > 0.3) target.slowed = Math.max(target.slowed, stun);
    target.hurt(damage * CONFIG.devil.armor, by.pos, { push: push * 0.7, by });
  }

  nearestAngel(pos) {
    let best = null, d = Infinity;
    for (const p of this.players) if (p.side === "angel" && p.alive) { const q = p.pos.distanceToSquared(pos); if (q < d) { d = q; best = p; } }
    return best;
  }

  /* ---------------- fair hits online ----------------
     A player sees the others a moment late. Every body leaves a short trail,
     so a hit is checked against the place where the player saw it. */
  leaveTrail(b) {
    if (!b.trail) { b.trail = new Float32Array(TRAIL * 3); b.trailAt = 0; b.trailLong = 0; }
    b.pos.toArray(b.trail, b.trailAt * 3);
    b.trailAt = (b.trailAt + 1) % TRAIL; b.trailLong = Math.min(TRAIL, b.trailLong + 1);
  }
  seenBy(p, body, out = SEEN) {
    const back = Math.round((p.late || 0) / TRAIL_STEP);
    if (!back || !body.trailLong) return out.copy(body.pos);
    const i = (body.trailAt - 1 - Math.min(back, body.trailLong - 1) + TRAIL * 2) % TRAIL * 3;
    return out.set(body.trail[i], body.trail[i + 1], body.trail[i + 2]);
  }

  /* ---------------- what the players do ----------------
     c: { keys, acts, yaw, pitch, dt }. A solo game sends one for every
     picture. Online they arrive from the browser. */
  command(p, c) {
    p.turn(c.yaw, c.pitch);
    if (!this.running) return null;
    if (c.acts & ACT.dash && p.dash(c.keys)) this.emit("dash", { by: p.index, surge: p.dashPower > 1, p: p.pos.toArray() });
    if (c.acts & ACT.q) this.use(p, "q");
    if (c.acts & ACT.e) this.use(p, "e");
    if (c.acts & ACT.r) this.use(p, "r");
    if (c.keys & KEY.main) this.use(p, "main");
    if (c.keys & KEY.second) this.use(p, "second");
    return p.swim(c.keys, c.dt);
  }

  use(p, button) {
    const skills = skillsOf(p), id = skills[button];
    if (!p.alive || p.wait[id] > 0 || p.drill) return false;
    if (skills[id](this, p) === false) { p.wait[id] = 0.3; return false; }
    p.wait[id] = skills.full(p, id);
    if (p.side === "devil") p.safe = 0;
    return true;
  }

  /* ---------------- phases ---------------- */
  start(p) {
    const { tube, phase } = this, { plaque, clot } = tube, across = plaque.angle + Math.PI;
    if (p.side === "angel") p.place(phase === 1 && this.time < 1 ? -9 : -20, across, 3, phase === 1 ? tube.point(plaque.s - 40, 0, 0, LOOK) : tube.point(clot.s, 0, 0, LOOK));
    else p.place(phase === 1 ? -36 : 38, across, 3.5, phase === 1 ? tube.point(plaque.s, plaque.angle, 4, LOOK) : tube.point(clot.s, 0, 0, LOOK));
  }

  startPhase1() {
    this.state = "phase1"; this.phase = 1; this.time = 0; this.wave = 0; this.voice = 0;
    for (const p of this.players) this.start(p);
    this.emit("phase", { phase: 1 });
  }

  startPhase2() {
    const row = this.carry;
    this.cells.clear(); this.strands.clear(); this.bolts = []; this.slashes = [];
    this.state = "phase2"; this.phase = 2; this.time = 0; this.voice = 0; this.helpIndex = 0;
    this.haloLeft = this.haloRest = this.widenLeft = 0; this.tube.widen = 0;
    this.blockageStart = this.blockage = this.tube.blockage = row.blockage; this.tube.clot.grow = 0;
    this.timers = { weaver: 3 * this.pace.every, clumper: 1.5 * this.pace.every, hunter: 7 * this.pace.every };
    for (const p of this.players) { p.reset(); this.start(p); }
    this.emit("phase", { phase: 2 });
  }

  /* What the cap that is left means for Phase 2. */
  get carry() { return CONFIG.carryOver.find(r => this.cap >= r.min); }
  upgradesFor(p) {
    const angels = this.carry.upgrades;
    return p.side === "angel" ? CONFIG.upgrades.slice(0, angels) : CONFIG.devilUpgrades.slice(0, { 4: 2, 3: 3, 2: 4 }[angels]);
  }
  chooseUpgrade(p, id) { if (this.state === "torn" && this.upgradesFor(p).some(u => u.id === id)) { p.upgrade = id; return true; } return false; }

  /* ---------------- one step ---------------- */
  step(dt) {
    this.now += dt;
    this.heart.update(dt);
    if (this.hold > 0) { this.hold = Math.max(0, this.hold - dt); if (!this.hold) this.emit("go"); }
    if (!this.running) return;
    this.time += dt;
    for (const p of this.players) {
      p.hidden = Math.max(0, p.hidden - dt);
      p.tick(dt);
      if (p.side === "devil") devilSkills.tick(this, p, dt);
    }
    this.pushApart();
    this.cells.update(dt);
    moveBolts(this, dt); moveSlashes(this, dt);
    this.strands.update(dt);
    if (this.online) { this.cells.list.forEach(this.leaveTrail); this.players.forEach(this.leaveTrail); }

    this.widenLeft = Math.max(0, this.widenLeft - dt);
    this.tube.widen = damp(this.tube.widen, this.widenLeft > 0 ? 0.085 * Math.min(1, this.widenLeft / 0.8) : 0, 7, dt);
    this.haloRest = Math.max(0, this.haloRest - dt);
    if (this.haloLeft > 0) { this.haloLeft -= dt; if (this.haloLeft <= 0) { this.haloLeft = 0; this.emit("haloEnd"); } }
    this.phase === 1 ? this.phase1(dt) : this.phase2(dt);
  }

  /* Players cannot swim through each other. */
  pushApart() {
    const list = this.players;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (!a.alive || !b.alive) continue;
      const min = (a.radius + b.radius) * 0.9, d = LOOK.subVectors(a.pos, b.pos).length();
      if (d >= min || d < 1e-4) continue;
      LOOK.multiplyScalar((min - d) / d / 2);
      if (!a.drill) a.pos.add(LOOK);
      if (!b.drill) b.pos.sub(LOOK);
    }
  }

  /* ---------------- Phase 1 ---------------- */
  phase1() {
    const T = this.seconds.phase1, tube = this.tube, k = clamp(this.time / T, 0, 1), next = this.waves[this.wave];
    this.clock = lerp(CONFIG.clockStart, CONFIG.clockPhase2, k);
    if (next && this.time >= next.at) {
      this.wave++;
      const some = n => (n ? Math.max(1, Math.round(n * this.level.scale * this.pace.waveSize)) : 0);
      for (let i = some(next.rushers); i > 0; i--) this.cells.spawn("rusher", tube.startS, 13);
      for (let i = some(next.borers); i > 0; i--) this.cells.spawn("borer", tube.startS + 4, 10);
      for (let i = some(next.back); i > 0; i--) this.cells.spawn("rusher", tube.backS, 8);
      this.emit("wave", { back: !!next.back });
    }
    this.speak(CONFIG.voices1, T / CONFIG.phase1Seconds);
    this.heart.bpm = lerp(74, 106, k) + (100 - this.cap) * 0.10;
    this.heart.uneven = lerp(0, 0.07, k);
    if (this.time >= T || this.cap <= 0) { this.state = "torn"; this.emit("torn", { cap: this.cap }); }
  }

  /* A Devil damages the fibrous cap. "first" is set for a real bite, not for gnawing. */
  biteCap(amount, first = null) {
    if (this.haloOn || this.state !== "phase1") return;
    const lost = amount * this.level.bite;
    this.cap = Math.max(0, this.cap - lost);
    if (first?.by) first.by.stats.capDamage += lost;
    if (first && !first.quiet) this.emit("capBite", { p: first.pos.toArray(), big: !!first.big, by: first.by ? first.by.index : -1 });
  }

  /* ---------------- Phase 2 ---------------- */
  phase2(dt) {
    const T = this.seconds.phase2, L = this.level, tube = this.tube, dice = this.dice, pace = this.pace, k = clamp(this.time / T, 0, 1);
    this.clock = lerp(CONFIG.clockPhase2, CONFIG.clockEnd, k);
    tube.clot.grow = smooth(0, 3.2, this.time);

    /* The clot grows on its own, and faster with every finished strand. */
    if (!this.haloOn && this.time > 3) this.blockage += (L.growth * pace.growth + this.strands.finished * L.strandGrowth * pace.strandGrowth) * dt;
    tube.blockage = this.blockage;

    const hurry = lerp(1.2, 0.68, k) * pace.every, t = this.timers, i = this.levelIndex;
    const spawn = (type, back = 0.25) => this.cells.spawn(type, dice.chance(back) ? tube.backS : tube.startS + 14, 8);
    if ((t.weaver -= dt) <= 0) { t.weaver = L.weaverEvery * hurry * dice.between(0.85, 1.15); if (this.cells.count("weaver") < 4 + i) spawn("weaver"); }
    if ((t.clumper -= dt) <= 0) { t.clumper = L.clumperEvery * hurry * dice.between(0.8, 1.2); if (this.cells.count("clumper") < 9 + i * 3) spawn("clumper", 0.15); }
    if ((t.hunter -= dt) <= 0) {
      t.hunter = L.hunterEvery * hurry;
      if (this.cells.count("rusher") < L.hunters * 2 + 1) for (let n = 0; n < L.hunters; n++) spawn("rusher", 0.35);
      this.emit("wave", { back: false });
    }

    const slower = T / CONFIG.phase2Seconds, help = L.help[this.helpIndex];
    this.speak(CONFIG.voices2, slower);
    if (help && this.time >= help.at * slower) { this.helpIndex++; this.outsideHelp(help.type); }

    this.heart.bpm = lerp(112, 128, k); this.heart.uneven = 0.16 + 0.10 * k;
    this.heart.flow = 1 - 0.75 * smooth(82, 95, this.blockage);
    this.danger = smooth(CONFIG.dangerAt - 0.01, CONFIG.loseAt, this.blockage) * 0.75 + (this.blockage >= CONFIG.dangerAt ? 0.25 : 0);

    if (this.blockage >= CONFIG.loseAt) this.finish(false);
    else if (this.time >= T) this.finish(true);
  }

  strandCut(s, by) {
    if (by) by.stats.strandsCut++;
    if (s.done) this.blockage = Math.max(this.blockageStart, this.blockage - CONFIG.strand.cutReward);
  }
  clumpJoined(d) {
    if (this.state !== "phase2") return;
    this.blockage += this.level.clump * this.pace.clump;
    this.emit("merge", { id: d.id, p: d.pos.toArray() });
  }

  outsideHelp(type) {
    const seconds = CONFIG.help[type].seconds;
    if (type === "aspirin") this.cells.slow.clumper = seconds;
    if (type === "thinner") this.cells.slow.weaver = seconds;
    if (type === "oxygen") for (const p of this.angels) { p.health = CONFIG.player.health; p.wait = {}; if (!p.alive) p.revive(); }
    this.emit("help", { help: type });
  }

  /* Lines from the family and the paramedics, heard through the chest. */
  speak(list, slower) {
    const v = list[this.voice];
    if (!v || this.time < v.at * slower) return;
    this.voice++;
    this.emit("say", { who: v.who, text: v.text });
  }

  finish(held) {
    this.state = "over"; this.held = held;
    this.emit("over", { held, blockage: this.blockage, seconds: this.time });
  }
}
