/* ------------------------------------------------------------------
   angel.js
   Everything an Angel can do.

     Left click   Basic shot     quick bolts at short range
     Right click  Close hit      a strong hit right in front of you
     Q            Plasmin Slash  a flying slash that cuts a whole line
     E            Nitric Burst   throws cells away and widens the artery
     R            Halo Guard     protects the plaque or holds the clot
------------------------------------------------------------------- */
import { CONFIG, ONLINE } from "./config.js";
import { Vec3, segmentDistance } from "./vec3.js";

const A = CONFIG.attacks, TO = new Vec3(), SEEN = new Vec3(), TIP = new Vec3(), REACH = new Vec3();

/* Where a hand is, so bolts leave from the fingers. */
export const handTip = (p, hand, out) =>
  out.copy(p.pos).addScaledVector(p.right, hand ? -0.236 : 0.236).addScaledVector(p.upward, -0.195).addScaledVector(p.forward, 0.70);

/* What the crosshair is on, so bolts from the hand meet it. "seen" gives
   the place where this player saw a target. Online that is a moment ago. */
export function aimPoint(p, targets, seen, out) {
  const reach = A.shot.range;
  let best = null, bestScore = 0.9965;
  for (const d of targets) {
    TO.subVectors(seen(d, SEEN), p.pos);
    const dist = TO.length();
    if (dist > reach + 4) continue;
    const score = TO.divideScalar(dist || 1).dot(p.forward) + (d.r / dist) ** 2 * 0.4;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  if (best) return out.copy(best.pos).addScaledVector(best.vel, best.pos.distanceTo(p.pos) / A.shot.speed);
  return out.copy(p.pos).addScaledVector(p.forward, reach * 0.8);
}

export const angelSkills = {
  main: "shot", second: "close", q: "slash", e: "burst", r: "halo",

  /* Waiting time in seconds, with the chosen upgrade counted. */
  full(p, id) {
    if (id === "shot") return 1 / A.shot.perSecond;
    if (id === "slash" && p.upgrade === "slash") return 4.5;
    return A[id].cooldown;
  },

  shot(round, p) {
    const target = aimPoint(p, round.devilTargets(), (d, out) => round.seenBy(p, d, out), new Vec3());
    const hands = p.upgrade === "shot" ? [0, 1] : [p.hand];
    p.hand = 1 - p.hand;
    for (const hand of hands) {
      const pos = handTip(p, hand, new Vec3()), dir = new Vec3().subVectors(target, pos).normalize();
      round.bolts.push({ by: p, kind: "bolt", pos, dir, s: p.s, speed: A.shot.speed, left: A.shot.range / A.shot.speed });
      round.emit("shot", { by: p.index, hand, p: pos.toArray(), d: dir.toArray() });
    }
  },

  close(round, p) {
    const a = A.close;
    let hits = 0;
    for (const d of round.devilTargets()) {
      const dist = TO.subVectors(round.seenBy(p, d, SEEN), p.pos).length();
      if (dist > a.range + d.r || TO.divideScalar(dist || 1).dot(p.forward) < a.cone - d.r / Math.max(dist, 1) * 0.35) continue;
      round.strike(d, a.damage, TO.clone(), { push: 13, stun: 0.35, by: p }); hits++;
    }
    REACH.copy(p.forward).multiplyScalar(a.range);
    for (const s of round.strands.list) if (!s.cut && segmentDistance(p.pos, REACH, s.A, round.strands.tip(s, TIP)) < 1.9) { round.strands.hurt(s, 3, p); hits++; }
    round.cover?.blast(TO.copy(p.pos).addScaledVector(p.forward, 2.5), 3.6, 14);
    round.emit("close", { by: p.index, hits });
  },

  slash(round, p) {
    /* Tilt the claw marks a little, like the picture on the skill button. */
    const side = p.right.clone().multiplyScalar(0.80).addScaledVector(p.upward, 0.60).normalize(), dir = p.forward.clone();
    const up = new Vec3().crossVectors(side, dir).normalize().multiplyScalar(-1);
    const pos = p.pos.clone().addScaledVector(dir, 1.2), width = A.slash.width * (p.upgrade === "slash" ? 1.35 : 1);
    round.slashes.push({ by: p, pos, dir, side, up, width, way: 0, hit: new Set() });
    round.emit("slash", { by: p.index, p: pos.toArray(), d: dir.toArray(), side: side.toArray(), width });
  },

  burst(round, p) {
    const a = A.burst, better = p.upgrade === "burst", radius = a.radius * (better ? 1.4 : 1);
    for (const d of round.devilTargets()) {
      const dist = TO.subVectors(d.pos, p.pos).length();
      if (dist > radius + d.r) continue;
      round.strike(d, a.damage + (better ? 3 : 0), TO.divideScalar(dist || 1).clone(), { push: a.push * (1 - 0.45 * dist / radius), stun: a.stun, by: p });
    }
    round.cover?.blast(p.pos, radius, 34);
    round.widenLeft = Math.max(round.widenLeft, better ? 7 : a.widen);
    round.emit("burst", { by: p.index, p: p.pos.toArray(), radius });
  },

  /* Teammates cannot use this one after another. The team has to wait a little. */
  halo(round, p) {
    if (round.online && (round.haloOn || round.haloRest > 0)) { round.emit("note", { to: p.index, text: "Halo Guard is resting for your team" }); return false; }
    round.haloLeft = p.upgrade === "halo" ? 10 : A.halo.seconds;
    if (round.online) round.haloRest = round.haloLeft + ONLINE.haloRest;
    const { plaque, clot } = round.tube, spot = round.phase === 1 ? round.tube.point(plaque.s, plaque.angle, 5) : round.tube.point(clot.s, 0, 0);
    if (round.phase === 1) {
      for (const d of round.cells.list) if (d.state === "bite") round.cells.throwBack(d, TO.subVectors(spot, d.pos).normalize(), 20, 1.2);
      for (const d of round.devils) if (d.drill) { d.drill = null; d.vel.copy(TO.subVectors(spot, d.pos).normalize()).multiplyScalar(20); }
    }
    round.emit("halo", { by: p.index, p: spot.toArray() });
  }
};

/* Move the bolts of both sides and see what they hit. */
export function moveBolts(round, dt) {
  const step = new Vec3(), at = new Vec3();
  for (const b of round.bolts) {
    const long = b.speed * dt, spike = b.kind === "spike";
    step.copy(b.dir).multiplyScalar(long);
    let gone = false;
    for (const d of spike ? round.angels : round.devilTargets()) {
      if (d.dead || (spike && !d.alive)) continue;
      const t = Math.max(0, Math.min(long, TO.subVectors(d.pos, b.pos).dot(b.dir)));
      const reach = d.r + (spike ? 0.45 : A.shot.aimHelp);
      if (at.copy(b.pos).addScaledVector(b.dir, t).distanceToSquared(d.pos) >= reach * reach) continue;
      if (spike) {
        const k = CONFIG.devil.spike;
        d.hurt(k.damage, b.pos, { push: 4, by: b.by }); d.slowed = k.slowSeconds;
      } else round.strike(d, A.shot.damage, b.dir, { push: 2.2, by: b.by });
      round.emit("hit", { by: b.by.index, kind: spike ? "spike" : "cell", p: at.toArray(), kill: !!(d.dead || d.alive === false) });
      gone = true; break;
    }
    if (!gone && !spike) {
      const s = round.strands.touch(b.pos, step, 0.5);
      if (s) { round.strands.hurt(s, A.shot.damage, b.by); round.emit("hit", { by: b.by.index, kind: "strand", p: b.pos.toArray() }); gone = true; }
    }
    b.pos.add(step); b.left -= dt;
    if (!gone && round.cover?.block(b.pos, 0.1, b.dir)) { round.emit("hit", { by: b.by.index, kind: "blood", p: b.pos.toArray() }); gone = true; }
    if (!gone && round.tube.isWall(b.pos, b.s)) { round.emit("hit", { by: b.by.index, kind: "wall", p: b.pos.toArray() }); gone = true; }
    b.s = round.tube.hit.s;
    if (gone) b.left = 0;
  }
  round.bolts = round.bolts.filter(b => b.left > 0);
}

export function moveSlashes(round, dt) {
  const a = A.slash, at = new Vec3(), tip = new Vec3();
  for (const s of round.slashes) {
    const step = a.speed * dt, width = s.width;
    s.way += step; s.pos.addScaledVector(s.dir, step);
    for (const d of round.devilTargets()) {
      if (s.hit.has(d) || d.dead) continue;
      TO.subVectors(d.pos, s.pos);
      if (Math.abs(TO.dot(s.dir)) > step + d.r || Math.hypot(TO.dot(s.side), TO.dot(s.up)) > width + d.r * 0.6) continue;
      s.hit.add(d); round.strike(d, a.damage, s.dir, { push: 12, stun: 0.4, by: s.by });
      round.emit("hit", { by: s.by.index, kind: "slash", p: d.pos.toArray(), kill: !!(d.dead || d.alive === false) });
    }
    for (const t of round.strands.list) {
      if (t.cut || s.hit.has(t)) continue;
      round.strands.tip(t, tip);
      for (let i = 0; i <= 8; i++) {
        TO.subVectors(at.lerpVectors(t.A, tip, i / 8), s.pos);
        if (Math.abs(TO.dot(s.dir)) < step + 1.2 && Math.abs(TO.dot(s.side)) < width * 0.62 && Math.abs(TO.dot(s.up)) < width) { s.hit.add(t); round.strands.hurt(t, 99, s.by); break; }
      }
    }
  }
  round.slashes = round.slashes.filter(s => s.way < a.range);
}
