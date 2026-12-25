/* ------------------------------------------------------------------
   robot.js
   A robot that plays either side. It fills an empty place in a room,
   takes over when a player leaves, and plays the test matches.

   It does not cheat: it only sends the same keys and turns a person can.
   skill: 0 is a beginner and 1 is an expert.
------------------------------------------------------------------- */
import { TAU, angleDiff, clamp, lerp } from "./numbers.js";
import { Vec3 } from "./vec3.js";
import { KEY, ACT } from "./swimmer.js";

const TO = new Vec3(), AT = new Vec3(), PLACE = new Vec3();

export class Robot {
  constructor(round, player, skill = 0.6) {
    Object.assign(this, { round, player, skill, dice: round.dice });
    this.target = null; this.error = { x: 0, y: 0 };
    this.thinkIn = 0;          // seconds until it looks for a new target
    this.restFor = 0;          // people stop and look around. So does the robot.
    this.restIn = 2;
  }

  /* What the robot does for the next dt seconds. */
  play(dt) {
    const p = this.player, k = this.skill, dice = this.dice;
    this.c = { keys: 0, acts: 0, yaw: p.yaw, pitch: p.pitch, dt };
    if (!p.alive || !this.round.running) return this.c;

    this.restFor -= dt; this.restIn -= dt; this.thinkIn -= dt;
    if (this.restIn <= 0) { this.restIn = dice.between(2, 5); this.restFor = dice.between(0, 1.8) * (1 - k) + 0.15; }
    if (this.restFor > 0) { if (dice.chance(0.5)) this.c.keys |= KEY.up; return this.c; }

    if (this.thinkIn <= 0 || !this.target || this.target.dead || this.target.cut || this.target.alive === false) {
      this.thinkIn = lerp(0.9, 0.25, k) + dice.between(0, 0.2);
      const e = lerp(0.10, 0.015, k);
      this.error = { x: dice.between(-e, e), y: dice.between(-e, e) };
      this.target = p.side === "angel" ? this.angelTarget() : this.devilTarget();
    }
    if (!this.target) { this.c.yaw += dt * 1.6; return this.c; }      // nothing in sight: look around
    p.side === "angel" ? this.playAngel(dt) : this.playDevil(dt);
    return this.c;
  }

  /* Turn towards a place, only as fast as a hand could. Returns how far off the aim is. */
  face(place, dt) {
    const p = this.player, k = this.skill, to = TO.subVectors(place, p.pos), dist = to.length();
    to.divideScalar(dist || 1);
    const yaw = angleDiff(Math.atan2(-to.x, -to.z) + this.error.x, p.yaw), pitch = Math.asin(clamp(to.y, -1, 1)) + this.error.y - p.pitch;
    const most = lerp(2.0, 7.5, k) * dt, pull = Math.min(1, lerp(5, 14, k) * dt * 2);
    this.c.yaw += clamp(yaw * pull, -most, most);
    this.c.pitch += clamp(pitch * pull, -most, most);
    return { dist, off: Math.hypot(yaw * Math.cos(p.pitch), pitch) };
  }
  sway() { this.c.keys |= Math.sin(this.round.time * 0.9 + this.player.index * 2) > 0 ? KEY.left : KEY.right; }
  often(perSecond, dt) { return this.dice.chance(perSecond * dt); }

  /* ---------------- Angel ---------------- */
  notices(pos) {
    const p = this.player, k = this.skill, far = TO.subVectors(pos, p.pos).length(), ahead = TO.dot(p.forward) / (far || 1);
    if (far > 48) return false;
    return ahead > 0.55 || (ahead > -0.2 && this.dice.chance(lerp(0.25, 0.8, k))) || this.dice.chance(lerp(0.06, 0.5, k)) || (far < 7 && this.dice.chance(0.6));
  }
  middle(s) { return AT.lerpVectors(s.A, s.B, 0.5 * s.progress); }

  angelTarget() {
    const { round, player: p } = this;
    let best = null, bestScore = Infinity;
    const consider = (thing, score) => { if (score < bestScore) { bestScore = score; best = thing; } };
    for (const d of round.devilTargets()) {                        // lower is more important
      if (!this.notices(d.pos)) continue;
      let score = d.pos.distanceTo(p.pos);
      if (d.side) score -= d.drill ? 60 : score < 16 ? 16 : 0;       // a Devil player
      else if (round.phase === 1) score -= (d.state === "bite" ? (d.type === "borer" ? 60 : 28) : 0) + (d.type === "borer" ? 8 : 0);
      else score -= { spin: 18, stick: 10 }[d.state] || (d.type === "rusher" && score < 14 ? 22 : 0);
      consider(d, score);
    }
    if (round.phase === 2) for (const s of round.strands.list) if (s.done && !s.cut) consider(s, this.middle(s).distanceTo(p.pos) - 6);
    return best;
  }

  playAngel(dt) {
    const { round, player: p, skill: k, target: t, c } = this, { dist, off } = this.face(t.A ? this.middle(t) : t.pos, dt);
    if (dist > 13) c.keys |= KEY.up;
    else if (dist < 6 && (t.type === "rusher" || t.side)) c.keys |= KEY.down;
    this.sway();
    if (dist > 20 && this.often(0.7 * k, dt)) c.acts |= ACT.dash;
    if (off < 0.10 + 0.6 / dist && dist < 27 && this.dice.chance(lerp(0.55, 1, k))) c.keys |= KEY.main;
    if (dist < 5.5 && off < 0.5) c.keys |= KEY.second;
    if (!this.often(4 * k, dt)) return;
    const inFront = pos => { const far = TO.subVectors(pos, p.pos).length(); return far < 28 && TO.dot(p.forward) / far > 0.93; };
    const cells = round.cells.list, all = round.devilTargets();
    const lined = all.filter(d => inFront(d.pos)).length + round.strands.list.filter(s => !s.cut && inFront(this.middle(s))).length;
    const biting = cells.filter(d => d.state === "bite").length + round.devils.filter(d => d.drill).length * 2;
    const near = all.filter(d => d.pos.distanceTo(p.pos) < 12).length;
    if ((lined >= 3 || (t.side && dist < 20)) && off < 0.2) c.acts |= ACT.q;
    if (near >= 3 && (round.phase === 2 || biting >= 2)) c.acts |= ACT.e;
    if (round.phase === 1 ? biting >= 4 : round.strands.finished >= 4 || round.blockage > 70) c.acts |= ACT.r;
  }

  /* ---------------- Devil ---------------- */
  devilTarget() {
    const { round, player: p } = this, near = round.nearestAngel(p.pos), dist = near ? near.pos.distanceTo(p.pos) : 99;
    /* Fight an Angel that is close. Otherwise go for the plaque or the clot. */
    if (near && dist < (round.phase === 1 ? 12 : 22) && this.notices(near.pos)) return near;
    const { plaque, clot } = round.tube, dice = this.dice;
    if (round.phase === 1) return { place: true, pos: round.tube.point(plaque.s + dice.between(-5, 5), plaque.angle + dice.between(-0.3, 0.3), 9, new Vec3()) };
    return { place: true, pos: round.tube.point(clot.s + dice.between(-8, 8), dice.between(0, TAU), 3, new Vec3()) };
  }

  playDevil(dt) {
    const { round, player: p, skill: k, target: t, c } = this, { dist, off } = this.face(t.pos, dt);
    if (p.drill) return;
    if (dist > (t.place ? 3 : 4)) c.keys |= KEY.up;
    if (!t.place || dist < 6) this.sway();
    if (dist > 18 && this.often(0.7 * k, dt)) c.acts |= ACT.dash;
    if (!t.place) {
      if (dist < 4.4 && off < 0.6) c.keys |= KEY.main;
      if (dist < 28 && off < 0.12) c.keys |= KEY.second;
    } else if (round.phase === 1 && dist < 6 && off < 0.4) {
      if (this.often(3, dt)) c.acts |= ACT.q;
      c.keys |= KEY.main;
    }
    if (round.phase === 2 && Math.abs(p.s - round.tube.clot.s) < 12 && this.often(1.5 * k, dt)) c.acts |= ACT.q;
    if (this.often(0.8 * k, dt)) c.acts |= ACT.e;
    if (this.often(0.5 * k, dt)) c.acts |= ACT.r;
  }
}
