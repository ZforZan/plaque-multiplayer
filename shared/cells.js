/* ------------------------------------------------------------------
   cells.js
   How the computer's Devil cells behave.

     Rusher   Phase 1: swims at the plaque in groups.
              Phase 2: hunts the nearest Angel.
     Borer    Phase 1: slow and tough, drills into the plaque.
     Weaver   Phase 2: spins fibrin strands across the artery.
     Clumper  Phase 2: sticks to the clot and becomes part of it.
------------------------------------------------------------------- */
import { CONFIG } from "./config.js";
import { TAU, clamp, damp, lerp } from "./numbers.js";
import { Vec3 } from "./vec3.js";

export const CELL_TYPES = ["rusher", "borer", "weaver", "clumper"];
export const CELL_STATES = ["swim", "bite", "aim", "lunge", "hold", "spin", "stick"];
const MOST = { rusher: 80, borer: 14, weaver: 18, clumper: 40 };

const A = new Vec3(), B = new Vec3(), D = new Vec3();
const isFixed = d => d.state === "bite" || d.state === "stick";

export class Cells {
  constructor(round) {
    this.round = round; this.list = []; this.nextId = 1;
    this.slow = { weaver: 0, clumper: 0 };      // seconds of outside help left
  }

  clear() { this.list = []; this.slow.weaver = this.slow.clumper = 0; }
  count(type) { return this.list.reduce((n, d) => n + (d.type === type ? 1 : 0), 0); }

  spawn(type, s, spread = 6, at = null) {
    if (this.count(type) >= MOST[type]) return null;
    const { tube, dice, level } = this.round, spec = CONFIG.enemies[type], a = dice.between(0, TAU), r = Math.sqrt(dice.next()) * 7;
    const d = {
      id: this.nextId++, type, spec, hp: spec.hp, r: spec.radius, s: s + dice.between(-spread, spread) * 0.5,
      pos: new Vec3(), vel: new Vec3(), face: new Vec3(0, 0, 1), seed: dice.next(),
      state: "swim", time: 0, charge: 0, stun: 0, squash: 1, merge: 0, thread: null, dead: false,
      lane: { x: Math.cos(a) * r, y: Math.sin(a) * r, turn: dice.between(-0.5, 0.5) },
      speed: spec.speed * level.speed * dice.between(0.88, 1.14)
    };
    this.nextId &= 0xffff;
    if (at) d.pos.copy(at).add(D.set(dice.between(-2, 2), dice.between(-2, 2), dice.between(-2, 2)));
    else tube.point(d.s, a, r, d.pos);
    this.choose(d);
    this.list.push(d);
    return d;
  }

  /* Pick where this cell wants to go. */
  choose(d) {
    const { tube, dice } = this.round, p = tube.plaque, c = tube.clot;
    if (d.type === "rusher" || d.type === "borer") {
      d.goal = { s: p.s + dice.between(-0.55, 0.55) * p.length, angle: p.angle + dice.between(-0.5, 0.5) * p.width };
    } else if (d.type === "weaver") {
      const a = dice.between(0, TAU), s = c.s + dice.between(-7, 6);
      d.goal = { s, angle: a };
      d.goal2 = { s: s + dice.between(-3.5, 3.5), angle: a + Math.PI + dice.between(-0.8, 0.8) };
    } else {
      d.goal = { s: c.s + dice.between(-11, 4), angle: dice.between(0, TAU) };
    }
  }

  /* ---------------- every step ---------------- */
  update(dt) {
    const round = this.round, tube = round.tube, list = this.list;
    this.slow.weaver = Math.max(0, this.slow.weaver - dt);
    this.slow.clumper = Math.max(0, this.slow.clumper - dt);
    this.spreadOut(list);

    for (const d of list) {
      d.time += dt;
      d.stun = Math.max(0, d.stun - dt);
      if (d.stun > 0) {
        d.vel.multiplyScalar(Math.exp(-1.6 * dt));
        d.charge = damp(d.charge, 0, 8, dt);
      } else if (d.type === "rusher" && round.phase === 2) this.hunt(d, dt);
      else if (d.type === "rusher" || d.type === "borer") this.rush(d, dt);
      else if (round.phase === 2) d.type === "weaver" ? this.weave(d, dt) : this.clump(d, dt);

      if (!isFixed(d)) {
        d.pos.addScaledVector(d.vel, dt).addScaledVector(tube.direction(d.s, A), round.heart.surge * 2.2 * round.heart.flow * dt);
        tube.keepInside(d, d.r * 0.8);
        for (const p of round.angels) this.touch(d, p);
        if (d.vel.lengthSq() > 0.3) d.face.lerp(A.copy(d.vel).normalize(), 1 - Math.exp(-7 * dt)).normalize();
      }
      for (const p of round.players) this.keepApart(d, p);
    }
    this.list = list.filter(d => !d.dead);
  }

  /* Keep free cells from overlapping. */
  spreadOut(list) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (isFixed(a)) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (isFixed(b)) continue;
        const min = a.r + b.r, q = A.subVectors(a.pos, b.pos).lengthSq();
        if (q >= min * min || q < 1e-5) continue;
        A.multiplyScalar((min - Math.sqrt(q)) * 3 / Math.sqrt(q));
        a.vel.add(A); b.vel.sub(A);
      }
    }
  }

  /* Steer towards a direction with a limited turning speed. */
  steer(d, dir, speed, dt, k = d.spec.turn) { d.vel.lerp(B.copy(dir).multiplyScalar(speed), 1 - Math.exp(-k * dt)); }

  /* Follow the tube while the goal is far, then go straight for it. */
  towards(d, goal, inside, out) {
    const tube = this.round.tube, h = tube.project(d.pos, d.s);
    d.s = h.s;
    const ds = goal.s - h.s;
    if (Math.abs(ds) > 11) {
      d.lane.turn += 0.004;
      const c = Math.cos(d.time * d.lane.turn * 0.6), s = Math.sin(d.time * d.lane.turn * 0.6);
      const lx = d.lane.x * c - d.lane.y * s, ly = d.lane.x * s + d.lane.y * c;
      const room = clamp((tube.openAt(h.s + Math.sign(ds) * 6, Math.atan2(ly, lx)) - 1.5) / 9, 0.12, 1);
      out.copy(h.T).multiplyScalar(Math.sign(ds)).addScaledVector(h.N, (lx * room - h.x) * 0.16).addScaledVector(h.B, (ly * room - h.y) * 0.16);
      out.normalize();
      return 99;
    }
    tube.point(goal.s, goal.angle, Math.max(0.2, tube.openAt(goal.s, goal.angle) - inside), out);
    out.sub(d.pos);
    const dist = out.length();
    out.divideScalar(dist || 1);
    return dist;
  }

  /* Sit on the wall at the goal, facing it. */
  sitOnWall(d, depth) {
    const tube = this.round.tube, g = d.goal;
    tube.point(g.s, g.angle, tube.openAt(g.s, g.angle) - depth, d.pos);
    d.s = g.s;
    d.face.copy(tube.point(g.s, g.angle, 20, A).sub(d.pos).normalize());
  }

  /* ---- Rusher and Borer in Phase 1 ---- */
  rush(d, dt) {
    const round = this.round;
    if (d.state === "bite") {
      this.sitOnWall(d, d.r * 0.42);
      d.charge = 0.4;
      round.biteCap(d.spec.gnaw * dt);
      return;
    }
    const dist = this.towards(d, d.goal, d.r * 0.42, D);
    d.charge = damp(d.charge, 0, 5, dt);
    if (round.haloOn && dist < 3.4) {                      // Halo Guard throws it back
      this.throwBack(d, D.multiplyScalar(-1), 17, 0.9);
      return;
    }
    this.steer(d, D, d.speed * (dist < 12 ? 1.25 : 1), dt);
    if (dist < 0.9 + d.r * 0.25) {
      d.state = "bite"; d.time = 0; d.vel.set(0, 0, 0);
      round.biteCap(d.spec.bite, { pos: d.pos, big: d.type === "borer" });
    }
  }

  throwBack(d, dir, speed, stun) {
    d.state = "swim"; d.stun = stun; d.vel.copy(dir).multiplyScalar(speed); d.charge = 0;
    this.breakThread(d);
  }

  /* ---- Rusher in Phase 2 ---- */
  hunt(d, dt) {
    const round = this.round, tube = round.tube, h = tube.project(d.pos, d.s);
    d.s = h.s;
    if (d.state === "bite") d.state = "swim";
    const p = round.nearestAngel(d.pos);
    if (!p) { this.steer(d, D.copy(h.C).sub(d.pos).multiplyScalar(0.1), d.speed * 0.4, dt); d.state = "swim"; return; }
    const to = D.subVectors(p.pos, d.pos), dist = to.length();
    to.divideScalar(dist || 1);
    if (d.state === "swim") {
      if (Math.abs(p.s - d.s) > 16) this.towards(d, { s: p.s, angle: 0 }, 6, D);
      this.steer(d, D, d.speed * 1.15, dt);
      d.charge = damp(d.charge, 0, 6, dt);
      if (dist < 12.5 && d.time > 0.9) { d.state = "aim"; d.time = 0; }
    } else if (d.state === "aim") {                        // glows, then lunges
      this.steer(d, to, 0.6, dt, 5);
      d.charge = Math.min(1, d.time / 0.45);
      if (d.time > 0.5) { d.state = "lunge"; d.time = 0; d.vel.copy(to).multiplyScalar(30); }
    } else if (d.state === "lunge") {
      if (d.time > 0.55 || round.cover?.block(d.pos, 0.25, d.vel)) { d.state = "swim"; d.time = -0.6; d.vel.multiplyScalar(0.2); }
    } else d.state = "swim";
  }

  /* How close a cell can get before it touches a player. */
  reach(d, p) { return d.r * 0.85 + p.radius * 0.75; }

  /* Nothing may pass through a player's eyes. A free cell slides off.
     A cell that is stuck to the wall pushes the player back instead. */
  keepApart(d, p) {
    const min = this.reach(d, p) - 0.05, far = A.subVectors(d.pos, p.pos).length();
    if (far >= min || far < 0.001) return;
    A.divideScalar(far);
    if (isFixed(d)) { if (!p.drill) p.pos.addScaledVector(A, far - min); return; }
    d.pos.addScaledVector(A, min - far);
    const into = d.vel.dot(A);
    if (into < 0) d.vel.addScaledVector(A, -into);
  }

  touch(d, p) {
    if (!p.alive || p.safe > 0) return;
    const min = this.reach(d, p);
    if (d.pos.distanceToSquared(p.pos) > min * min) return;
    const round = this.round;
    p.hurt(d.spec.touch * (d.state === "lunge" ? 1.6 : 1) * round.level.touch * (round.phase === 1 ? 0.6 : 1), d.pos, { safe: 0.55, push: 13 });
    d.vel.copy(A.subVectors(d.pos, p.pos).normalize()).multiplyScalar(9); d.stun = Math.max(d.stun, 0.25);
    if (d.state === "lunge" || d.state === "aim") { d.state = "swim"; d.time = -0.8; }
  }

  /* ---- Weaver ---- */
  weave(d, dt) {
    const round = this.round, k = this.slow.weaver > 0 ? 0.35 : 1;
    d.charge = damp(d.charge, d.state === "spin" ? 0.5 : 0, 5, dt);
    if (d.state === "swim") {
      const dist = this.towards(d, d.goal, d.r * 0.6, D);
      this.steer(d, D, d.speed * k, dt);
      if (dist < 1.2) { d.state = "hold"; d.time = 0; }
    } else if (d.state === "hold") {
      this.steer(d, D.set(0, 0, 0), 0, dt, 6);
      if (d.time <= 0.7) return;
      if (round.strands.full || round.haloOn) { d.time = 0.2; return; }
      d.thread = round.strands.begin(d.goal, d.goal2); d.state = "spin"; d.time = 0;
    } else {
      const s = d.thread;
      if (!s || s.cut) { d.thread = null; d.state = "swim"; d.stun = 0.5; this.choose(d); return; }
      s.progress = Math.min(1, s.progress + CONFIG.strand.spinSpeed * round.level.speed * k * dt / Math.max(s.A.distanceTo(s.B), 2));
      d.vel.copy(round.strands.tip(s, D).sub(d.pos)).multiplyScalar(9);
      if (s.progress >= 1) { round.strands.finish(s); d.thread = null; d.state = "swim"; d.time = 0; this.choose(d); }
    }
  }
  breakThread(d) { if (d.thread) { this.round.strands.cut(d.thread, null, true); d.thread = null; } }

  /* ---- Clumper ---- */
  clump(d, dt) {
    const round = this.round, k = this.slow.clumper > 0 ? 0.3 : 1;
    if (d.state === "stick") {
      this.sitOnWall(d, 0.35 * d.squash);
      if (!round.haloOn) d.merge += dt * k;
      const t = d.merge / d.spec.mergeSeconds;
      d.squash = lerp(1, 0.35, t); d.charge = t * 0.8;
      if (t >= 1) { d.dead = true; round.clumpJoined(d); }
      return;
    }
    const dist = this.towards(d, d.goal, d.r * 0.4, D);
    this.steer(d, D, d.speed * k, dt);
    if (dist < 1.0) { d.state = "stick"; d.merge = 0; d.time = 0; d.vel.set(0, 0, 0); }
  }

  /* ---------------- damage ---------------- */
  hurt(d, damage, dir, { push = 0, stun = 0, by = null } = {}) {
    if (d.dead) return;
    d.hp -= damage;
    if (push > 0) {
      const heavy = d.type === "borer" ? 0.4 : 1;
      if (d.state !== "swim" && d.state !== "aim" && d.state !== "lunge" && push * heavy > 7) {
        d.state = "swim"; d.time = -0.4; this.breakThread(d); this.choose(d);
      }
      if (!isFixed(d)) d.vel.addScaledVector(dir, push * heavy);
      d.stun = Math.max(d.stun, stun * heavy);
    }
    if (d.hp > 0) { this.round.emit("cellHit", { id: d.id }); return; }
    d.dead = true;
    this.breakThread(d);
    if (by) by.stats.kills++;
    this.round.emit("kill", { id: d.id, by: by ? by.index : -1, big: d.type === "borer", p: d.pos.toArray() });
  }
}
