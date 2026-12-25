/* ------------------------------------------------------------------
   vec3.js
   A point or direction in space. The names match THREE.Vector3, so the
   drawing code can pass its own vectors in and use these as they are.
------------------------------------------------------------------- */
export class Vec3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new Vec3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  subVectors(a, b) { return this.set(a.x - b.x, a.y - b.y, a.z - b.z); }
  addScaledVector(v, k) { this.x += v.x * k; this.y += v.y * k; this.z += v.z * k; return this; }
  multiplyScalar(k) { this.x *= k; this.y *= k; this.z *= k; return this; }
  divideScalar(k) { return this.multiplyScalar(1 / k); }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  crossVectors(a, b) { return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
  lerp(v, t) { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
  lerpVectors(a, b, t) { return this.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t); }
  lengthSq() { return this.dot(this); }
  length() { return Math.sqrt(this.dot(this)); }
  normalize() { return this.divideScalar(this.length() || 1); }
  distanceToSquared(v) { const x = this.x - v.x, y = this.y - v.y, z = this.z - v.z; return x * x + y * y + z * z; }
  distanceTo(v) { return Math.sqrt(this.distanceToSquared(v)); }
  toArray(out = [], at = 0) { out[at] = this.x; out[at + 1] = this.y; out[at + 2] = this.z; return out; }
}

const U = new Vec3(), V = new Vec3(), W = new Vec3(), R = new Vec3();

/* Shortest distance between two line pieces, p to p+d and a to b. */
export function segmentDistance(p, d, a, b) {
  const u = U.copy(d), v = V.subVectors(b, a), w = W.subVectors(p, a);
  const uu = u.dot(u), uv = u.dot(v), vv = v.dot(v), uw = u.dot(w), vw = v.dot(w);
  const D = uu * vv - uv * uv, limit = x => (x < 0 ? 0 : x > 1 ? 1 : x);
  let s = D < 1e-6 ? 0 : limit((uv * vw - vv * uw) / D);
  const t = vv < 1e-6 ? 0 : limit((uv * s + vw) / vv);
  s = uu < 1e-6 ? 0 : limit((uv * t - uw) / uu);
  return R.copy(w).addScaledVector(u, s).addScaledVector(v, -t).length();
}
