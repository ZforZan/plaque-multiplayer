/* ------------------------------------------------------------------
   devil.js
   Everything a Devil player can do.

     Left click   Bite        an Angel in front of you, or the plaque
     Right click  Spike       a short shot that slows an Angel
     Q            Drill       Phase 1: hold on to the plaque and wear it down
                  Strand      Phase 2: spin a strand across the artery
     E            Call        bring more Devil cells
     R            Dark Pulse  hide the attack from the Angels
------------------------------------------------------------------- */
import { CONFIG } from "./config.js";
import { Vec3 } from "./vec3.js";

const D = CONFIG.devil, TO = new Vec3(), SEEN = new Vec3(), PROBE = new Vec3();

/* Is the plaque right in front of this player? */
export function facesPlaque(tube, p, reach) {
  for (const k of [0.3, 0.65, 1]) {
    const h = tube.project(PROBE.copy(p.pos).addScaledVector(p.forward, reach * k), p.s);
    if (h.r > tube.openAt(h.s, h.angle) - 0.4 && tube.plaqueRise(h.s, h.angle) > 0.3) return true;
  }
  return false;
}

export const devilSkills = {
  main: "bite", second: "spike", q: "drill", e: "call", r: "pulse",

  full(p, id) {
    if (id === "drill" && p.round.phase === 2) return p.upgrade === "drill" ? 6 : D.strand.cooldown;
    return D[id].cooldown;
  },

  bite(round, p) {
    const a = D.bite, k = p.upgrade === "bite" ? 1.5 : 1;
    let hits = 0;
    for (const v of round.angels) {
      if (!v.alive) continue;
      const dist = TO.subVectors(round.seenBy(p, v, SEEN), p.pos).length();
      if (dist > a.range || TO.divideScalar(dist || 1).dot(p.forward) < a.cone) continue;
      v.hurt(a.damage * k, p.pos, { push: 6, by: p }); hits++;
    }
    if (!hits && round.phase === 1 && facesPlaque(round.tube, p, a.range)) {
      if (round.haloOn) round.emit("note", { to: p.index, text: "Halo Guard protects the plaque" });
      else { round.biteCap(a.cap * k, { pos: PROBE, by: p }); hits++; }
    }
    round.emit("bite", { by: p.index, hits });
  },

  spike(round, p) {
    const a = D.spike, pos = p.pos.clone().addScaledVector(p.forward, 1.2).addScaledVector(p.upward, -0.2);
    const dir = new Vec3().copy(p.pos).addScaledVector(p.forward, a.range * 0.7).sub(pos).normalize();
    round.bolts.push({ by: p, kind: "spike", pos, dir, s: p.s, speed: a.speed, left: a.range / a.speed });
    round.emit("spike", { by: p.index, p: pos.toArray(), d: dir.toArray() });
  },

  /* Q is a drill in Phase 1 and a strand in Phase 2. */
  drill(round, p) { return round.phase === 1 ? this.hold(round, p) : this.spin(round, p); },

  hold(round, p) {
    const note = text => { round.emit("note", { to: p.index, text }); return false; };
    if (round.haloOn) return note("Halo Guard protects the plaque");
    if (!facesPlaque(round.tube, p, D.drill.reach)) return note("Get close and look at the plaque to drill");
    p.drill = { left: D.drill.seconds };
    round.emit("drill", { by: p.index, p: PROBE.toArray() });
  },

  spin(round, p) {
    const { tube, strands } = round, clot = tube.clot;
    const note = text => { round.emit("note", { to: p.index, text }); return false; };
    if (Math.abs(p.s - clot.s) > 14) return note("Go to the clot to spin a strand");
    if (strands.full) return note("The clot has no room for more strands");
    /* From the wall you look at, across to the other side. */
    const h = tube.project(p.pos, p.s), angle = Math.atan2(p.forward.dot(h.B), p.forward.dot(h.N)), s = h.s;
    strands.begin({ s, angle }, { s: s + p.forward.dot(h.T) * -3, angle: angle + Math.PI + round.dice.between(-0.5, 0.5) }, p);
    p.stats.strandsSpun++;
    round.emit("spin", { by: p.index });
  },

  call(round, p) {
    const type = round.phase === 1 ? "rusher" : "clumper", n = round.phase === 1 ? D.call.rushers : p.upgrade === "call" ? 4 : D.call.clumpers;
    for (let i = 0; i < n; i++) round.cells.spawn(type, p.s, 4, p.pos);
    round.emit("call", { by: p.index, p: p.pos.toArray() });
  },

  pulse(round, p) {
    const seconds = p.upgrade === "pulse" ? 10 : D.pulse.seconds;
    for (const v of round.angels) v.hidden = Math.max(v.hidden, seconds);
    round.emit("pulse", { by: p.index, p: p.pos.toArray(), seconds });
  },

  /* A Devil that is holding on to the plaque. */
  tick(round, p, dt) {
    if (!p.drill) return;
    p.drill.left -= dt;
    round.biteCap(D.drill.cap * dt, { by: p, quiet: true });
    if (p.drill.left <= 0 || round.phase !== 1 || round.haloOn) p.drill = null;
  }
};
