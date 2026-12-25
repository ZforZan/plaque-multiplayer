/* ------------------------------------------------------------------
   numbers.js
   Small number helpers, and dice that can repeat the same throws.
------------------------------------------------------------------- */
export const TAU = Math.PI * 2;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/* Move a towards b at a steady feel, whatever the frame rate is. */
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

/* Shortest signed difference between two angles. */
export function angleDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/* 1380 minutes -> "11:00 PM" */
export function clockText(minutes) {
  const m = Math.floor(minutes);
  let h = Math.floor(m / 60) % 24;
  const pm = h >= 12;
  h = h % 12 || 12;
  return h + ":" + String(m % 60).padStart(2, "0") + (pm ? " PM" : " AM");
}

/* Dice for one round. The same seed always gives the same throws, so a
   test can play the same round twice and expect the same result. */
export class Dice {
  constructor(seed = (Math.random() * 2 ** 32) >>> 0) { this.state = seed >>> 0; }
  next() {
    this.state = (this.state + 0x6D2B79F5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  between(lo, hi) { return lo + this.next() * (hi - lo); }
  chance(p) { return this.next() < p; }
}
