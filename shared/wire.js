/* ------------------------------------------------------------------
   wire.js
   What travels between a browser and the server during a match.

   A snapshot is the whole round squeezed into a small binary message. The
   server sends one 20 times a second. Numbers are rounded to what the eye
   can see, so 60 Devil cells need less than one kilobyte.
------------------------------------------------------------------- */
import { TAU } from "./numbers.js";
import { CELL_TYPES, CELL_STATES } from "./cells.js";
import { CONFIG } from "./config.js";

export const SNAPSHOTS_PER_SECOND = 20;
export const MOST_DT = 0.05;                      // the longest single move, in seconds
const STATES = ["ready", "phase1", "torn", "phase2", "over"];
const BUTTONS = ["main", "second", "q", "e", "r"];
const upgradeList = p => (p.side === "angel" ? CONFIG.upgrades : CONFIG.devilUpgrades);

/* ---------- a pen and a reader for binary messages ---------- */
const PLACE = 64, TURN = 65536 / TAU;
class Pen {
  constructor(size) { this.buffer = new ArrayBuffer(size); this.view = new DataView(this.buffer); this.at = 0; }
  u8(v) { this.view.setUint8(this.at, Math.max(0, Math.min(255, Math.round(v)))); this.at += 1; }
  i8(v) { this.view.setInt8(this.at, Math.max(-127, Math.min(127, Math.round(v)))); this.at += 1; }
  u16(v) { this.view.setUint16(this.at, Math.max(0, Math.min(65535, Math.round(v)))); this.at += 2; }
  i16(v) { this.view.setInt16(this.at, Math.max(-32767, Math.min(32767, Math.round(v)))); this.at += 2; }
  f32(v) { this.view.setFloat32(this.at, v); this.at += 4; }
  angle(a) { this.view.setUint16(this.at, Math.round(a * TURN) & 0xffff); this.at += 2; }
  place(p) { this.i16(p.x * PLACE); this.i16(p.y * PLACE); this.i16(p.z * PLACE); }
  exact(p) { this.f32(p.x); this.f32(p.y); this.f32(p.z); }
  small(p, k) { this.i8(p.x * k); this.i8(p.y * k); this.i8(p.z * k); }
  done() { return new Uint8Array(this.buffer, 0, this.at); }
}
class Reader {
  constructor(data) { this.view = data instanceof ArrayBuffer ? new DataView(data) : new DataView(data.buffer, data.byteOffset, data.byteLength); this.at = 0; }
  u8() { return this.view.getUint8(this.at++); }
  i8() { return this.view.getInt8(this.at++); }
  u16() { const v = this.view.getUint16(this.at); this.at += 2; return v; }
  i16() { const v = this.view.getInt16(this.at); this.at += 2; return v; }
  f32() { const v = this.view.getFloat32(this.at); this.at += 4; return v; }
  angle() { return this.i16() / TURN; }
  place() { return { x: this.i16() / PLACE, y: this.i16() / PLACE, z: this.i16() / PLACE }; }
  exact() { return { x: this.f32(), y: this.f32(), z: this.f32() }; }
  small(k) { return { x: this.i8() / k, y: this.i8() / k, z: this.i8() / k }; }
  get left() { return this.view.byteLength - this.at; }
}

/* ---------- server to browser ---------- */

/* The part that is the same for everyone. */
export function packWorld(r) {
  const pen = new Pen(80 + r.players.length * 20 + r.cells.list.length * 15 + r.strands.list.length * 12);
  pen.f32(r.now); pen.u8(STATES.indexOf(r.state)); pen.u8(r.phase); pen.f32(r.time); pen.u8(r.hold * 20);
  pen.u16(r.cap * 100); pen.u16(r.blockage * 100); pen.u16(r.blockageStart * 100);
  pen.u8(r.haloLeft * 10); pen.u8(r.haloRest * 10); pen.u8(r.tube.widen * 2000);
  const h = r.heart;
  pen.u16(h.time * 1000); pen.u16(h.length * 1000); pen.u8(h.bpm); pen.u8(h.uneven * 200); pen.u8(h.flow * 200); pen.u8(r.danger * 200);

  pen.u8(r.players.length);
  for (const p of r.players) {
    pen.u8((p.alive ? 1 : 0) | (p.sticky ? 2 : 0) | (p.drill ? 4 : 0) | (p.away ? 8 : 0) | (p.robot != null ? 16 : 0) | (p.safe > 0.6 ? 32 : 0));
    pen.u8(upgradeList(p).findIndex(u => u.id === p.upgrade) + 1);
    pen.u8(Math.ceil(p.health)); pen.u8(p.down * 40);
    pen.angle(p.yaw); pen.angle(p.pitch); pen.place(p.pos); pen.small(p.vel, 1.9);
  }
  pen.u8(r.cells.list.length);
  for (const d of r.cells.list) {
    pen.u16(d.id); pen.u8(CELL_TYPES.indexOf(d.type) | CELL_STATES.indexOf(d.state) << 3);
    pen.place(d.pos); pen.small(d.face, 127); pen.u8(d.charge * 200); pen.u8(d.squash * 200);
  }
  pen.u8(r.strands.list.length);
  for (const s of r.strands.list) {
    pen.u16(s.id); pen.i16(s.a.s * PLACE); pen.angle(s.a.angle); pen.i16(s.b.s * PLACE); pen.angle(s.b.angle);
    pen.u8(s.cut ? 0 : s.progress * 200 + (s.done ? 1 : 0));
  }
  return pen.done();
}

/* The part for one player only: exactly where they are and what they wait for. */
export function packMe(p, ack, skills) {
  const pen = new Pen(64);
  pen.u8(p.index); pen.u16(ack); pen.u8(p.places); pen.exact(p.pos); pen.exact(p.vel);
  pen.u16(p.dashLeft * 1000); pen.u16(p.dashWait * 1000); pen.u8(p.dashPower * 100); pen.small(p.dashDir, 127);
  pen.u16(p.slowed * 1000); pen.u16(p.hidden * 1000); pen.u8(p.drill ? p.drill.left * 40 + 1 : 0);
  for (const b of BUTTONS) pen.u16((p.wait[skills[b]] || 0) * 1000);
  return pen.done();
}

export function readSnapshot(data) {
  const r = new Reader(data), s = { now: r.f32(), state: STATES[r.u8()], phase: r.u8(), time: r.f32(), hold: r.u8() / 20,
    cap: r.u16() / 100, blockage: r.u16() / 100, blockageStart: r.u16() / 100, haloLeft: r.u8() / 10, haloRest: r.u8() / 10, widen: r.u8() / 2000,
    heart: { time: r.u16() / 1000, length: r.u16() / 1000, bpm: r.u8(), uneven: r.u8() / 200, flow: r.u8() / 200 }, danger: r.u8() / 200 };
  s.players = Array.from({ length: r.u8() }, () => {
    const f = r.u8();
    return { alive: !!(f & 1), sticky: !!(f & 2), drill: !!(f & 4), away: !!(f & 8), robot: !!(f & 16), safe: !!(f & 32),
      upgrade: r.u8() - 1, health: r.u8(), down: r.u8() / 40, yaw: r.angle(), pitch: r.angle(), pos: r.place(), vel: r.small(1.9) };
  });
  s.cells = new Map();
  for (let n = r.u8(); n > 0; n--) {
    const id = r.u16(), k = r.u8();
    s.cells.set(id, { id, type: CELL_TYPES[k & 7], state: CELL_STATES[k >> 3], pos: r.place(), face: r.small(127), charge: r.u8() / 200, squash: r.u8() / 200 });
  }
  s.strands = new Map();
  for (let n = r.u8(); n > 0; n--) {
    const id = r.u16(), a = { s: r.i16() / PLACE, angle: r.angle() }, b = { s: r.i16() / PLACE, angle: r.angle() }, k = r.u8();
    s.strands.set(id, { id, a, b, progress: Math.min(1, k / 200), done: k > 200 });
  }
  if (r.left > 0) {
    s.me = { index: r.u8(), ack: r.u16(), places: r.u8(), pos: r.exact(), vel: r.exact(), dashLeft: r.u16() / 1000, dashWait: r.u16() / 1000,
      dashPower: r.u8() / 100, dashDir: r.small(127), slowed: r.u16() / 1000, hidden: r.u16() / 1000, drill: r.u8(), wait: {} };
    if (s.me.drill) s.me.drill = { left: (s.me.drill - 1) / 40 }; else s.me.drill = null;
    for (const b of BUTTONS) s.me.wait[b] = r.u16() / 1000;
  }
  return s;
}
export const upgradeAt = (p, i) => upgradeList(p)[i]?.id ?? null;

/* ---------- browser to server ---------- */

/* Round a move the same way on both sides, so both get the same result. */
export function tidy(c) {
  c.yaw = angleOf(c.yaw); c.pitch = angleOf(Math.max(-1.48, Math.min(1.48, c.pitch)));
  c.dt = Math.max(1, Math.min(250, Math.round(c.dt * 5000))) / 5000;
  return c;
}
const angleOf = a => { let v = Math.round(a * TURN) & 0xffff; if (v > 32767) v -= 65536; return v / TURN; };

/* view: the moment of the round that this player was looking at. */
export function packMoves(first, places, view, list) {
  const pen = new Pen(8 + list.length * 7);
  pen.u16(first); pen.u8(places); pen.f32(view); pen.u8(list.length);
  for (const c of list) { pen.u8(c.keys); pen.u8(c.acts); pen.angle(c.yaw); pen.angle(c.pitch); pen.u8(c.dt * 5000); }
  return pen.done();
}
export function readMoves(data) {
  const r = new Reader(data), first = r.u16(), places = r.u8(), view = r.f32(), n = r.u8();
  if (!Number.isFinite(view) || r.left !== n * 7) return null;
  return { first, places, view, list: Array.from({ length: n }, () => ({ keys: r.u8(), acts: r.u8(), yaw: r.angle(), pitch: r.angle(), dt: Math.min(MOST_DT, r.u8() / 5000) })) };
}
export const later = (a, b) => ((a - b) & 0xffff) < 0x8000 && a !== b;      // is move a after move b?
