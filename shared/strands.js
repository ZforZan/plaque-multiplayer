/* ------------------------------------------------------------------
   strands.js
   Fibrin strands across the artery in Phase 2. Finished strands make the
   blockage grow faster. Cutting one gives a little space back.
------------------------------------------------------------------- */
import { CONFIG } from "./config.js";
import { Vec3, segmentDistance } from "./vec3.js";

const TIP = new Vec3();

export class Strands {
  constructor(round) { this.round = round; this.list = []; this.nextId = 1; }

  get finished() { return this.list.reduce((n, s) => n + (s.done ? 1 : 0), 0); }
  get full() { return this.list.length >= CONFIG.strand.max; }

  /* a and b are places on the wall: { s, angle }. */
  begin(a, b, by = null) {
    const s = { id: this.nextId++, a, b, A: new Vec3(), B: new Vec3(), progress: 0.02, hp: CONFIG.strand.hp, done: false, cut: false, by };
    this.nextId &= 0xffff;
    this.place(s);
    this.list.push(s);
    return s;
  }

  /* The ends sit on the clot, so they move with it when it closes. */
  place(s) {
    const tube = this.round.tube;
    tube.point(s.a.s, s.a.angle, tube.openAt(s.a.s, s.a.angle) + 0.15, s.A);
    tube.point(s.b.s, s.b.angle, tube.openAt(s.b.s, s.b.angle) + 0.15, s.B);
  }

  finish(s) { s.done = true; s.progress = 1; this.round.emit("strand", { id: s.id }); }

  /* The far end while it is still being spun. */
  tip(s, out) { return out.lerpVectors(s.A, s.B, s.progress); }

  hurt(s, damage, by) {
    if (s.cut) return;
    s.hp -= damage;
    if (s.hp <= 0) this.cut(s, by); else this.round.emit("strandHit", { id: s.id });
  }

  cut(s, by, quiet = false) {
    if (s.cut) return;
    s.cut = true;
    this.tip(s, TIP);
    this.round.emit("cut", { id: s.id, by: by ? by.index : -1, quiet, a: s.A.toArray(), b: TIP.toArray() });
    if (!quiet) this.round.strandCut(s, by);
  }

  /* The strand that a moving point touches, if any. */
  touch(p, d, reach) {
    for (const s of this.list) if (!s.cut && segmentDistance(p, d, s.A, this.tip(s, TIP)) < reach) return s;
    return null;
  }

  update(dt) {
    this.list = this.list.filter(s => !s.cut);
    for (const s of this.list) {
      this.place(s);
      if (s.by && !s.done) {                      // spun by a Devil player
        s.progress = Math.min(1, s.progress + dt / CONFIG.devil.strand.seconds);
        if (s.progress >= 1) this.finish(s);
      }
    }
  }

  clear() { this.list = []; }
}
