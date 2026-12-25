/* ------------------------------------------------------------------
   tube.js
   The shape of the artery: a curved tube with a plaque on one side and
   a clot that can close. Nothing is drawn here.

   Positions in the tube are described with three numbers:
     s      how far along the artery (0 is upstream, blood flows to higher s)
     angle  direction from the centre line
     r      distance from the centre line
------------------------------------------------------------------- */
import { clamp, lerp, smooth, angleDiff } from "./numbers.js";
import { Vec3 } from "./vec3.js";

/* The centre line. It runs almost straight in the middle, where the fight
   is, and bends away at both ends so the ends are never visible. */
const PATH = [
  [66, 22, 96], [38, 13, 84], [13, 5, 62], [0, 0, 36], [-2, -1, 10], [0, 0, -16],
  [2.5, 1, -42], [0, 0, -68], [-14, -5, -92], [-42, -13, -106], [-74, -18, -106]
].map(p => new Vec3(...p));

/* A smooth curve through the points (a centripetal Catmull-Rom curve). */
function curvePoint(points, u) {
  const n = points.length - 1, at = clamp(u, 0, 1) * n, i = Math.min(Math.floor(at), n - 1), w = at - i;
  const p1 = points[i], p2 = points[i + 1];
  const p0 = points[i - 1] || p1.clone().multiplyScalar(2).sub(p2), p3 = points[i + 2] || p2.clone().multiplyScalar(2).sub(p1);
  const gap = (a, b) => Math.sqrt(a.distanceTo(b)) || 1, d0 = gap(p0, p1), d1 = gap(p1, p2), d2 = gap(p2, p3);
  const one = k => {
    const a = p0[k], b = p1[k], c = p2[k], d = p3[k];
    const m1 = ((b - a) / d0 - (c - a) / (d0 + d1) + (c - b) / d1) * d1, m2 = ((c - b) / d1 - (d - b) / (d1 + d2) + (d - c) / d2) * d1;
    return b + m1 * w + (-3 * b + 3 * c - 2 * m1 - m2) * w * w + (2 * b - 2 * c + m1 + m2) * w * w * w;
  };
  return new Vec3(one("x"), one("y"), one("z"));
}

const frameOf = () => ({ C: new Vec3(), T: new Vec3(), N: new Vec3(), B: new Vec3() });
const OUT = new Vec3(), GAP = new Vec3();

export class Tube {
  constructor() {
    this.trace(480);
    this.radius = 12;
    this.plaque = { s: 0, angle: -0.95, length: 18, width: 1.25, height: 5.4 };
    this.plaque.s = this.findS(new Vec3(0.4, 0.2, -22));
    this.clot = { s: this.plaque.s + 9, length: 17, grow: 0 };
    this.startS = this.plaque.s - 62;           // Devil cells appear here
    this.playStart = this.plaque.s - 40;        // strong current pushes back
    this.playEnd = this.plaque.s + 44;          // too narrow and dark
    this.backS = this.plaque.s + 60;            // Devil cells from the dark end

    this.blockage = 0;       // percent
    this.widen = 0;          // extra width from Nitric Burst
    this.lean = 1;           // 1: the gap sits away from the plaque, 0: in the middle
    this.hit = Object.assign(frameOf(), { s: 0, r: 0, angle: 0, x: 0, y: 0 });
    this.temp = frameOf();

    /* Old arteries collect hard, pale calcium. The lumps are cover in a fight. */
    this.calcium = [[-31, 2.4, 2.6], [-20, -2.6, 2.1], [-9, 1.7, 2.4], [6, 2.9, 1.9], [21, 0.9, 2.5], [30, -2.2, 2.6], [37, 1.9, 2.2]]
      .map(([ds, angle, size]) => {
        const s = this.plaque.s + ds;
        return { s, size, radius: size * 0.92, pos: this.point(s, angle, this.radiusAt(s) - size * 0.18, new Vec3()) };
      });
  }

  /* Walk along the curve in equal steps and note the centre and directions. */
  trace(n) {
    const fine = 6000, points = Array.from({ length: fine + 1 }, (_, i) => curvePoint(PATH, i / fine)), walked = [0];
    for (let i = 1; i <= fine; i++) walked.push(walked[i - 1] + points[i].distanceTo(points[i - 1]));
    this.samples = n; this.length = walked[fine]; this.step = this.length / (n - 1);
    this.C = []; this.T = []; this.N = []; this.B = [];
    let k = 0, normal = new Vec3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const goal = i * this.step;
      while (k < fine - 1 && walked[k + 1] < goal) k++;
      const a = points[k], b = points[k + 1], t = clamp((goal - walked[k]) / (walked[k + 1] - walked[k]), 0, 1);
      const along = new Vec3().subVectors(b, a).normalize();
      /* Carry the same "up" along the tube so the frame never twists. */
      normal = normal.clone().addScaledVector(along, -normal.dot(along)).normalize();
      this.C.push(new Vec3().lerpVectors(a, b, t)); this.T.push(along); this.N.push(normal);
      this.B.push(new Vec3().crossVectors(along, normal));
    }
  }

  findS(p) {
    let best = 0, d = Infinity;
    for (let i = 0; i < this.samples; i++) {
      const q = this.C[i].distanceToSquared(p);
      if (q < d) { d = q; best = i; }
    }
    return best * this.step;
  }

  /* Centre point and directions at distance s. Fills "out". */
  frame(s, out) {
    const f = clamp(s / this.step, 0, this.samples - 1.001), i = Math.floor(f), t = f - i;
    out.C.lerpVectors(this.C[i], this.C[i + 1], t);
    out.T.lerpVectors(this.T[i], this.T[i + 1], t);
    out.N.lerpVectors(this.N[i], this.N[i + 1], t);
    out.B.lerpVectors(this.B[i], this.B[i + 1], t);
    return out;
  }

  /* Turn a world position into s, angle and r. "near" is the last known s. */
  project(p, near) {
    const h = this.hit;
    let s = near === undefined || near === null ? this.findS(p) : near;
    for (let k = 0; k < 4; k++) {
      this.frame(s, h);
      const d = GAP.subVectors(p, h.C).dot(h.T);
      s = clamp(s + d, 0, this.length);
      if (Math.abs(d) < 0.02) break;
    }
    this.frame(s, h);
    GAP.subVectors(p, h.C);
    h.s = s; h.x = GAP.dot(h.N); h.y = GAP.dot(h.B);
    h.r = Math.hypot(h.x, h.y); h.angle = Math.atan2(h.y, h.x);
    return h;
  }

  /* World position of a point given in tube coordinates. */
  point(s, angle, r, out = new Vec3()) {
    const h = this.temp;
    this.frame(s, h);
    return out.copy(h.C).addScaledVector(h.N, Math.cos(angle) * r).addScaledVector(h.B, Math.sin(angle) * r);
  }

  direction(s, out = new Vec3()) { return out.copy(this.T[clamp(Math.round(s / this.step), 0, this.samples - 1)]); }

  /* Radius of the healthy tube. It narrows at the dark end. */
  radiusAt(s) {
    const wobble = 0.35 * Math.sin(s * 0.11) + 0.25 * Math.sin(s * 0.23 + 1.3);
    return lerp(this.radius + wobble, 5.2, smooth(this.playEnd - 14, this.playEnd + 14, s));
  }

  plaqueRise(s, angle) {
    const p = this.plaque, a = Math.abs(s - p.s) / p.length, b = Math.abs(angleDiff(angle, p.angle)) / p.width;
    if (a >= 1 || b >= 1) return -0.5;
    return p.height * (1 - smooth(0.30, 1, a)) * (1 - smooth(0.22, 1, b)) * 0.98 - 0.5;
  }

  /* Radius that is still open in the middle of the clot. */
  get openRadius() { return this.radius * (1 - this.blockage / 100) * (1 + this.widen * 2.2); }
  get openOffset() { return Math.min(2.2, this.openRadius * 0.34) * this.clot.grow * this.lean; }

  clotRadius(s, angle, R) {
    const c = this.clot, k = (1 - smooth(0.26, 1, Math.abs(s - c.s) / c.length)) * c.grow;
    if (k <= 0) return R;
    const o = this.openOffset, d = angle - (this.plaque.angle + Math.PI), side = o * Math.sin(d), Ro = this.openRadius;
    return lerp(R + 0.6, o * Math.cos(d) + Math.sqrt(Math.max(Ro * Ro - side * side, 0.01)), k);
  }

  /* How far from the centre line you can be at this place. */
  openAt(s, angle) {
    const R = this.radiusAt(s) * (1 + this.widen);
    let r = Math.min(R, R - this.plaqueRise(s, angle) * (1 - 0.35 * this.clot.grow));
    if (this.clot.grow > 0) r = Math.min(r, this.clotRadius(s, angle, R));
    return Math.max(r, 0.6);
  }

  /* Keep a round body inside the tube. body needs pos, vel and s. */
  keepInside(body, radius) {
    const h = this.project(body.pos, body.s);
    body.s = h.s;
    const limit = Math.max(0.02, this.openAt(h.s, h.angle) - radius);
    let touched = false;
    if (h.r > limit) {
      const k = limit / h.r;
      OUT.copy(h.N).multiplyScalar(h.x).addScaledVector(h.B, h.y).divideScalar(h.r || 1);
      body.pos.copy(h.C).addScaledVector(h.N, h.x * k).addScaledVector(h.B, h.y * k);
      const out = body.vel.dot(OUT);
      if (out > 0) body.vel.addScaledVector(OUT, -out);
      touched = true;
    }
    for (const rock of this.calcium) {
      const d = body.pos.distanceTo(rock.pos), min = rock.radius + radius;
      if (d >= min) continue;
      OUT.subVectors(body.pos, rock.pos).divideScalar(d || 1);
      body.pos.addScaledVector(OUT, min - d);
      const into = body.vel.dot(OUT);
      if (into < 0) body.vel.addScaledVector(OUT, -into);
      touched = true;
    }
    return touched;
  }

  /* Is this point outside the open part of the artery? */
  isWall(p, near) {
    const h = this.project(p, near);
    return h.r > this.openAt(h.s, h.angle) || this.calcium.some(rock => rock.pos.distanceToSquared(p) < rock.radius ** 2);
  }
}
