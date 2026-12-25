/* ------------------------------------------------------------------
   match.js
   One online match, from the first countdown to the result.

     loading > countdown > PHASE 1 > the plaque tears > choose a skill
     > countdown > PHASE 2 > result of the round
     > the teams swap sides and play a second round > result of the match

   The server runs the real round. Browsers only send their keys and turns,
   so nobody can give themselves more health or a faster skill.

   A seat is one place in the match: { id, name, team: "a" or "b", robot,
   playerId, send(event, data) or null while nobody is connected }.
------------------------------------------------------------------- */
import { ONLINE, DIFFICULTIES, CONFIG } from "../shared/config.js";
import { Round, skillsOf } from "../shared/round.js";
import { Robot } from "../shared/robot.js";
import { ACT } from "../shared/swimmer.js";
import { SNAPSHOTS_PER_SECOND, later, packMe, packWorld, readMoves } from "../shared/wire.js";

const STEP = 1 / 60, SNAP_EVERY = Math.round(60 / SNAPSHOTS_PER_SECOND);
const OWN = new Set(["hit"]);                       // browsers work these out alone, so they are not sent
const MOST_LATE = 0.3;                              // seconds a hit may look back
const EARLY = 0.15;                                 // a skill pressed this much too soon is kept until it is ready

export class Match {
  constructor({ code, level, seats, seconds = {}, robotSkill = 0.55, onEnd = () => {}, onChange = () => {} }) {
    Object.assign(this, { code, level, seats, robotSkill, onEnd, onChange });
    this.seconds = { phase1: ONLINE.phase1Seconds, phase2: ONLINE.phase2Seconds, countdown: ONLINE.countdownSeconds, scene: ONLINE.sceneSeconds,
                     upgrade: ONLINE.upgradeSeconds, result: ONLINE.resultSeconds, back: ONLINE.returnSeconds, loading: 25, ...seconds };
    this.rounds = []; this.counted = seats.some(s => !s.robot);
    this.startedAt = Date.now(); this.over = false;
    for (const s of seats) Object.assign(s, { brain: null, lostFor: 0, left: false, totals: {} });
    this.beginRound();
  }

  say(event, data) { for (const s of this.seats) s.send?.(event, data); }
  get humans() { return this.seats.filter(s => !s.robot && !s.left); }

  /* ---------------- stages ---------------- */
  stage(name, seconds, extra = {}) {
    this.stageName = name; this.left = seconds;
    this.stageInfo = { stage: name, seconds, round: this.rounds.length, ...extra };
    this.say("stage", this.stageInfo);
  }

  /* Team A plays the Angels in round 1 and the Devils in round 2. */
  sideOf(seat, n = this.rounds.length) { return (seat.team === "a") === (n === 1) ? "angel" : "devil"; }

  beginRound() {
    this.rounds.push(null);
    const n = this.rounds.length;
    this.events = [];
    this.round = new Round({
      level: this.level, online: true, seconds: { phase1: this.seconds.phase1, phase2: this.seconds.phase2 },
      players: this.seats.map(s => ({ id: s.id, name: s.name, side: this.sideOf(s, n) })),
      onEvent: e => { if (!OWN.has(e.type)) { e.t = Math.round(this.round.now * 1000) / 1000; this.events.push(e); } }
    });
    this.seats.forEach((s, i) => {
      s.player = this.round.players[i]; s.ack = 0; s.moves = []; s.credit = 0; s.kept = 0; s.ready = false; s.chose = false; s.skip = false;
      if (s.robot || s.left) this.wake(s); else s.brain = null;
    });
    this.round.phase = 1;                             // everyone already waits at the right place
    for (const p of this.round.players) this.round.start(p);
    this.sinceSnap = 0;
    for (const s of this.seats) this.tellRound(s);
    this.stage("loading", n === 1 ? this.seconds.loading : 10);
  }

  tellRound(s) {
    s.send?.("round", { round: this.rounds.length, level: this.level, you: this.seats.indexOf(s), seconds: { phase1: this.seconds.phase1, phase2: this.seconds.phase2 },
      players: this.seats.map(x => ({ id: x.id, name: x.name, team: x.team, side: x.player.side, robot: !!x.robot })), before: this.rounds.filter(Boolean) });
  }
  wake(s) { s.player.robot = s.brain ? s.player.robot : this.robotSkill; s.brain = new Robot(this.round, s.player, this.robotSkill); }

  next() {
    const r = this.round, S = this.seconds;
    if (this.stageName === "loading") {
      r.startPhase1(); r.hold = S.countdown; this.stage("play", Infinity, { phase: 1 });
    } else if (this.stageName === "scene") {
      const row = r.carry;
      this.stage("upgrade", S.upgrade, { cap: Math.round(r.cap), blockage: row.blockage, angels: r.upgradesFor({ side: "angel" }).map(u => u.id), devils: r.upgradesFor({ side: "devil" }).map(u => u.id) });
    } else if (this.stageName === "upgrade") {
      for (const p of r.players) if (!p.upgrade) p.upgrade = r.upgradesFor(p)[0].id;
      r.startPhase2(); r.hold = Math.min(3, S.countdown); this.stage("play", Infinity, { phase: 2 });
    } else if (this.stageName === "result") {
      this.rounds.length < 2 ? this.beginRound() : this.finish();
    }
  }

  roundOver() {
    const r = this.round, result = {
      round: this.rounds.length, angels: this.sideOf({ team: "a" }) === "angel" ? "a" : "b", held: r.held,
      cap: Math.round(this.capLeft), start: r.blockageStart, blockage: Math.round(Math.min(100, r.blockage) * 10) / 10, lasted: Math.round(r.time * 10) / 10,
      players: this.seats.map(s => ({ id: s.id, side: s.player.side, ...tidyStats(s.player.stats) }))
    };
    this.rounds[this.rounds.length - 1] = result;
    for (const s of this.seats) for (const k in s.player.stats) s.totals[k] = (s.totals[k] || 0) + s.player.stats[k];
    this.stage("result", this.seconds.result, { result, last: this.rounds.length === 2, winner: this.rounds.length === 2 ? this.winner() : null });
  }

  /* The team that kept the artery more open as Angels wins. If both lost it, the team that lasted longer. */
  winner() {
    const of = t => this.rounds.find(r => r.angels === t), a = of("a"), b = of("b");
    if (a.held !== b.held) return a.held ? "a" : "b";
    const lead = a.held ? b.blockage - a.blockage : a.lasted - b.lasted;
    return Math.abs(lead) < 0.05 ? "draw" : lead > 0 ? "a" : "b";
  }

  finish() {
    if (this.over) return;
    this.over = true;
    this.onEnd({ code: this.code, level: this.level, winner: this.winner(), rounds: this.rounds, counted: this.counted, seconds: Math.round((Date.now() - this.startedAt) / 1000),
      seats: this.seats.map(s => ({ playerId: s.playerId || null, name: s.name, team: s.team, robot: !!s.robot, left: s.left || s.lostFor >= this.seconds.back, stats: tidyStats(s.totals) })) });
  }
  cancel() { this.over = true; this.onEnd(null); }

  /* ---------------- messages from players ---------------- */
  receive(s, data) {
    const m = readMoves(data);
    if (!m || s.moves.length > 120) return;
    m.list.forEach((c, i) => { c.seq = (m.first + i) & 0xffff; c.places = m.places; c.view = m.view; s.moves.push(c); });
  }
  loaded(s) { s.ready = true; }
  choose(s, id) { if (this.round.chooseUpgrade(s.player, id)) { s.chose = true; this.say("chose", { you: this.seats.indexOf(s) }); } }
  skipScene(s) { s.skip = true; }

  /* ---------------- players who lose the connection ---------------- */
  lost(s) { s.send = null; s.lostFor = 0; s.moves = []; if (!s.left) this.onChange(); }
  returned(s, send) {
    s.send = send; s.lostFor = 0; s.moves = []; s.credit = 0; s.ready = true; s.ack = 0;
    if (s.brain && !s.robot) { s.brain = null; s.player.robot = null; }
    s.left = false;
    this.tellRound(s); send("stage", { ...this.stageInfo, seconds: this.left });
    this.onChange();
  }
  leave(s) { s.send = null; s.left = true; this.counted = false; this.wake(s); this.onChange(); }

  /* ---------------- one step ---------------- */
  step() {
    if (this.over) return;
    const r = this.round;
    for (const s of this.seats) {
      if (!s.robot && !s.send && !s.left && !s.brain) {
        s.lostFor += STEP;
        if (s.lostFor >= this.seconds.back) { this.counted = false; this.wake(s); this.onChange(); }
      }
      s.player.away = !s.robot && !s.send && !s.brain;
      if (s.player.away) s.player.safe = Math.max(s.player.safe, 0.1);        // nobody can hurt a player who is not there
      if (s.brain) r.command(s.player, s.brain.play(STEP)); else this.obey(s);
    }
    if (!this.humans.some(s => s.send)) { this.aloneFor = (this.aloneFor || 0) + STEP; if (this.aloneFor > this.seconds.back) return this.cancel(); } else this.aloneFor = 0;
    r.step(STEP);

    this.left -= STEP;
    const here = this.humans.filter(s => s.send);
    if (this.stageName === "play") {
      if (r.state === "torn") { this.capLeft = r.cap; this.stage("scene", this.seconds.scene); }
      if (r.state === "over") this.roundOver();
    } else if (this.left <= 0 || (this.stageName === "loading" && here.every(s => s.ready)) ||
      (this.stageName === "scene" && here.length && here.every(s => s.skip)) || (this.stageName === "upgrade" && here.every(s => s.chose))) this.next();
    if (++this.sinceSnap >= SNAP_EVERY) { this.sinceSnap = 0; this.snapshot(); }
  }

  /* Do what a player asked for. Nobody can move for more time than has really passed. */
  obey(s) {
    const r = this.round, p = s.player;
    s.credit = Math.min(0.35, s.credit + STEP);
    if (s.kept) for (const b of ["q", "e", "r"]) if (s.kept & ACT[b] && !(p.wait[skillsOf(p)[b]] > 0)) { s.kept &= ~ACT[b]; if (r.running) r.use(p, b); }
    while (s.moves.length) {
      const c = s.moves[0];
      if (c.dt > s.credit + 0.001 && s.moves.length < 40) break;               // too early. It has to wait.
      s.moves.shift(); s.ack = c.seq;
      if (c.places !== p.places) continue;                                     // made before the player was put somewhere else
      if (c.dt > s.credit + 0.001) c.dt = 0; else s.credit -= c.dt;
      for (const b of ["q", "e", "r"]) { const w = p.wait[skillsOf(p)[b]] || 0; if (c.acts & ACT[b] && w > 0 && w < EARLY) { s.kept |= ACT[b]; c.acts &= ~ACT[b]; } }
      p.late = Math.max(0, Math.min(MOST_LATE, r.now - c.view));
      r.command(p, c);
    }
  }

  snapshot() {
    const here = this.seats.filter(s => s.send);
    if (here.length) {
      const world = packWorld(this.round), events = this.events;
      for (const s of here) {
        const list = events.filter(e => e.to === undefined || e.to === s.player.index);
        if (list.length) s.send("events", list);
        const me = packMe(s.player, s.ack, skillsOf(s.player)), all = new Uint8Array(world.length + me.length);
        all.set(world); all.set(me, world.length);
        s.send("snap", all);
      }
    }
    this.events = [];
  }
}

function tidyStats(s) { const out = {}; for (const k in s) out[k] = Math.round(s[k]); return out; }
export const levelName = i => DIFFICULTIES[i]?.name;
export const loseAt = CONFIG.loseAt;
