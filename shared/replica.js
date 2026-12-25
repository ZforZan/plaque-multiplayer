/* ------------------------------------------------------------------
   replica.js
   The copy of an online round that each browser keeps.

   The server decides everything. Its messages arrive a little late, so the
   copy does two things to hide that:
     1. Your own cell moves at once. Every move is remembered until the
        server has answered it. If the answer is different, the copy starts
        from the server's place and repeats the moves after it.
     2. Everything else is shown about a tenth of a second in the past,
        between two messages, so it glides instead of jumping.
------------------------------------------------------------------- */
import { Round, skillsOf } from "./round.js";
import { moveBolts, moveSlashes } from "./angel.js";
import { CONFIG } from "./config.js";
import { angleDiff, clamp, lerp, smooth } from "./numbers.js";
import { Vec3 } from "./vec3.js";
import { ACT } from "./swimmer.js";
import { SNAPSHOTS_PER_SECOND, later, packMoves, readSnapshot, tidy, upgradeAt } from "./wire.js";

/* What you see at once, without waiting for the server. */
const AT_ONCE = new Set(["shot", "close", "slash", "burst", "bite", "spike", "dash"]);
/* What is shown as soon as it arrives. The rest waits until its moment. */
const NOW = new Set(["phase", "go", "torn", "over", "say", "help", "note", "haloEnd", "halo"]);
const OLD = new Vec3(), FROM = new Vec3();

export class Replica extends Round {
  constructor({ level, players, seconds, you, onEvent }) {
    super({ level, players, seconds, online: true, onEvent });
    this.me = this.players[you];
    this.snaps = []; this.waiting = []; this.sent = []; this.toSend = [];
    this.seq = 0; this.view = null; this.delay = 0.1; this.age = 0;
    this.offset = new Vec3();        // smooths a small correction, so the picture never jumps
    this.known = new Map(); this.knownStrands = new Map(); this.gone = new Set();
    this.cells.hurt = this.strands.hurt = () => {};
    for (const p of this.players) p.hurt = () => {};
  }
  strike() {}                         // only the server can hurt anybody

  /* ---------------- messages from the server ---------------- */
  receive(data) {
    const s = readSnapshot(data), last = this.snaps[this.snaps.length - 1];
    if (last && s.now <= last.now) return;
    this.snaps.push(s); this.age = 0;
    if (this.snaps.length > 40) this.snaps.shift();
    if (this.view === null) this.view = s.now - this.delay;

    this.state = s.state; this.phase = s.phase; this.time = s.time; this.hold = s.hold;
    this.cap = s.cap; this.blockage = this.tube.blockage = s.blockage; this.blockageStart = s.blockageStart;
    this.haloLeft = s.haloLeft; this.haloRest = s.haloRest; this.danger = s.danger; this.tube.widen = s.widen;
    this.tube.clot.grow = s.phase === 2 ? smooth(0, 3.2, s.time) : 0;
    const T = this.seconds, C = CONFIG;
    this.clock = s.phase === 2 ? lerp(C.clockPhase2, C.clockEnd, clamp(s.time / T.phase2, 0, 1)) : lerp(C.clockStart, C.clockPhase2, clamp(s.time / T.phase1, 0, 1));
    s.players.forEach((q, i) => {
      const p = this.players[i];
      p.health = q.health; p.down = q.alive ? 0 : Math.max(q.down, 0.01); p.away = q.away; p.isRobot = q.robot; p.upgrade = upgradeAt(p, q.upgrade);
    });
    this.beat(s.heart);
    if (s.me) this.correct(s.me);
  }

  events(list) { for (const e of list) this.concernsMe(e) || NOW.has(e.type) ? this.happen(e) : this.waiting.push(e); }
  concernsMe(e) { const i = this.me.index; return e.by === i || e.who === i; }

  happen(e) {
    const i = this.me.index;
    if (e.by === i && AT_ONCE.has(e.type)) return;                                       // already shown
    if (e.type === "shot" || e.type === "spike") {
      const by = this.players[e.by], a = e.type === "shot" ? CONFIG.attacks.shot : CONFIG.devil.spike;
      this.bolts.push({ by, kind: e.type === "shot" ? "bolt" : "spike", pos: new Vec3(...e.p), dir: new Vec3(...e.d), s: this.tube.findS(new Vec3(...e.p)), speed: a.speed, left: a.range / a.speed });
    }
    if (e.type === "slash") {
      const dir = new Vec3(...e.d), side = new Vec3(...e.side);
      this.slashes.push({ by: this.players[e.by], pos: new Vec3(...e.p), dir, side, up: new Vec3().crossVectors(side, dir).normalize().multiplyScalar(-1), width: e.width, way: 0, hit: new Set() });
    }
    if (e.type === "kill" || e.type === "merge") { this.gone.add(e.id); const d = this.known.get(e.id); if (d) { d.dead = true; e.p = d.pos.toArray(); } }
    if (e.type === "cut") { const s = this.knownStrands.get(e.id); if (s) s.cut = true; }
    if (e.type === "phase") { this.bolts = []; this.slashes = []; this.waiting = this.waiting.filter(w => w.t > e.t); }
    this.onEvent(e);
  }

  /* Keep our heartbeat in step with the server's, because dashing uses it. */
  beat(h) {
    const mine = this.heart, off = h.time - mine.time;
    mine.bpm = h.bpm; mine.uneven = h.uneven; mine.flow = h.flow; mine.length = h.length;
    if (Math.abs(off) < 0.12) { mine.time += off * 0.3; return; }
    if (Math.abs(off) > h.length - 0.25) return;                                         // one of us is just past the beat
    mine.time = h.time; mine.done = { lub: h.time > 0.02, dub: h.time > h.length * 0.34 };
  }

  /* ---------------- your own cell ---------------- */
  correct(m) {
    const p = this.me;
    p.hidden = m.hidden; p.drill = m.drill;
    if (m.places !== p.places) {                                                         // put somewhere new
      p.places = m.places; this.sent = []; this.toSend = []; this.offset.set(0, 0, 0);
      p.pos.copy(m.pos); p.vel.copy(m.vel); p.s = this.tube.findS(p.pos);
      const q = this.snaps[this.snaps.length - 1].players[p.index];
      p.turn(q.yaw, q.pitch); p.jumped = true;
    }
    this.sent = this.sent.filter(c => later(c.seq, m.ack));
    OLD.copy(p.pos).add(this.offset);
    const yaw = p.yaw, pitch = p.pitch, names = skillsOf(p);
    p.pos.copy(m.pos); p.vel.copy(m.vel); p.dashLeft = m.dashLeft; p.dashWait = m.dashWait; p.dashPower = m.dashPower; p.dashDir.copy(m.dashDir); p.slowed = m.slowed;
    for (const b in m.wait) p.wait[names[b]] = m.wait[b];
    for (const c of this.sent) this.swimOnce(p, c, true);
    p.turn(yaw, pitch);
    this.offset.subVectors(OLD, p.pos);
    if (this.offset.lengthSq() > 25) this.offset.set(0, 0, 0);
  }

  swimOnce(p, c, again) {
    p.turn(c.yaw, c.pitch);
    if (!this.running) return null;
    if (c.acts & ACT.dash && p.dash(c.keys) && !again) this.emit("dash", { by: p.index, surge: p.dashPower > 1, p: p.pos.toArray() });
    if (again) for (const id in c.used) p.wait[id] = c.used[id];
    const end = p.swim(c.keys, c.dt);
    p.slowed = Math.max(0, p.slowed - c.dt);
    for (const id in p.wait) if (p.wait[id] > 0) p.wait[id] = Math.max(0, p.wait[id] - c.dt);
    return end;
  }

  /* One move of your own cell, for one picture. */
  command(p, c) {
    tidy(c); c.seq = this.seq = (this.seq + 1) & 0xffff; c.used = {};
    p.feelStrands();
    p.turn(c.yaw, c.pitch);
    this.using = c;
    if (this.running) {
      if (c.acts & ACT.q) this.use(p, "q"); if (c.acts & ACT.e) this.use(p, "e"); if (c.acts & ACT.r) this.use(p, "r");
      if (c.keys & 16) this.use(p, "main"); if (c.keys & 32) this.use(p, "second");
    }
    const end = this.swimOnce(p, c, false);
    this.sent.push(c); this.toSend.push(c);
    if (this.sent.length > 400) this.sent.shift();
    return end;
  }
  use(p, button) {
    const skills = skillsOf(p), id = skills[button];
    if (!AT_ONCE.has(id) || !p.alive || p.wait[id] > 0 || p.drill) return false;
    skills[id](this, p);
    p.wait[id] = this.using.used[id] = skills.full(p, id);
    return true;
  }

  /* The moves that the server has not been told about yet. */
  outbox() {
    if (!this.toSend.length) return null;
    const list = this.toSend.splice(0, 60);
    return packMoves(list[0].seq, this.me.places, this.view ?? 0, list);
  }

  /* ---------------- everything else, for every picture ---------------- */
  advance(dt) {
    if (this.view === null) return;
    const snaps = this.snaps, last = snaps[snaps.length - 1];
    this.age += dt; this.now = last.now + this.age;
    this.heart.update(dt);
    if (this.hold > 0) this.hold = Math.max(0.001, this.hold - dt);

    /* The moment to show. If messages come late, look a little farther back. */
    if (this.age > 1.5 / SNAPSHOTS_PER_SECOND) this.delay = Math.min(0.3, this.delay + dt * 0.5);
    else this.delay = Math.max(0.1, this.delay - dt * 0.004);
    const goal = this.now - this.delay, off = goal - this.view - dt;
    this.view = Math.abs(off) > 0.4 ? goal : this.view + dt + off * Math.min(1, dt * 4);

    let i = snaps.length - 1;
    while (i > 0 && snaps[i - 1].now > this.view) i--;
    const b = snaps[i], a = snaps[i - 1] || b, k = b === a ? 1 : clamp((this.view - a.now) / (b.now - a.now), 0, 1.5);
    while (snaps.length > 3 && snaps[1].now < this.view - 0.3) snaps.shift();
    this.showPlayers(a, b, k); this.showCells(a, b, k); this.showStrands(a, b, k);

    const ready = this.waiting.filter(e => e.t <= this.view);
    if (ready.length) { this.waiting = this.waiting.filter(e => e.t > this.view); ready.forEach(e => this.happen(e)); }
    moveBolts(this, dt); moveSlashes(this, dt);
    this.offset.multiplyScalar(Math.exp(-11 * dt));
  }

  between(a, b, k, out) { return out.set(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k)); }
  showPlayers(a, b, k) {
    this.players.forEach((p, i) => {
      if (p === this.me) return;
      const x = a.players[i], y = b.players[i];
      const far = Math.hypot(x.pos.x - y.pos.x, x.pos.y - y.pos.y, x.pos.z - y.pos.z) > 9;       // it came back somewhere else
      this.between(x.pos, y.pos, far ? 1 : k, p.pos); p.vel.copy(y.vel); p.drill = y.drill || null; p.safe = y.safe ? 1 : 0;
      p.turn(x.yaw + angleDiff(y.yaw, x.yaw) * k, lerp(x.pitch, y.pitch, k));
    });
  }
  showCells(a, b, k) {
    const list = [], span = Math.max(0.01, b.now - a.now);
    for (const y of b.cells.values()) {
      if (this.gone.has(y.id)) continue;
      const x = a.cells.get(y.id) || y;
      let d = this.known.get(y.id);
      if (!d) { d = { id: y.id, type: y.type, spec: CONFIG.enemies[y.type], r: CONFIG.enemies[y.type].radius, pos: new Vec3(), vel: new Vec3(), face: new Vec3(0, 0, 1), seed: (y.id * 0.618) % 1, dead: false }; this.known.set(y.id, d); }
      this.between(x.pos, y.pos, k, d.pos); d.vel.subVectors(FROM.copy(y.pos), x.pos).divideScalar(span);
      this.between(x.face, y.face, Math.min(1, k), d.face); if (d.face.lengthSq() < 0.01) d.face.copy(y.face); d.face.normalize();
      d.state = y.state; d.charge = lerp(x.charge, y.charge, k); d.squash = clamp(lerp(x.squash, y.squash, k), 0, 1);
      list.push(d);
    }
    if (this.known.size > list.length + 60) this.known = new Map(list.map(d => [d.id, d]));
    if (this.gone.size > 300) this.gone = new Set([...this.gone].filter(id => b.cells.has(id) || snapsHave(this.snaps, id)));
    this.cells.list = list;
  }
  showStrands(a, b, k) {
    const list = [];
    for (const y of b.strands.values()) {
      let s = this.knownStrands.get(y.id);
      if (!s) { s = { id: y.id, a: y.a, b: y.b, A: new Vec3(), B: new Vec3(), cut: false, hp: 3 }; this.knownStrands.set(y.id, s); }
      if (s.cut) continue;
      s.progress = Math.max(0.02, lerp((a.strands.get(y.id) || y).progress, y.progress, Math.min(1, k))); s.done = y.done;
      this.strands.place(s); list.push(s);
    }
    this.strands.list = list;
    if (this.knownStrands.size > 60) this.knownStrands = new Map([...this.knownStrands].filter(([id]) => b.strands.has(id)));
  }
}
const snapsHave = (snaps, id) => snaps.some(s => s.cells.has(id));
