/* ------------------------------------------------------------------
   swimmer.js
   One player's body: swimming, hovering, dashing and health. Angels and
   Devils swim with the same rules.

   The browser also runs swim() for its own player, before the server
   answers. That is why your own movement never feels slow online.
------------------------------------------------------------------- */
import { CONFIG } from "./config.js";
import { clamp } from "./numbers.js";
import { Vec3 } from "./vec3.js";

/* Held keys, packed into one number. */
export const KEY = { up: 1, down: 2, right: 4, left: 8, main: 16, second: 32 };
/* Pressed once. */
export const ACT = { dash: 1, q: 2, e: 4, r: 8 };

const WISH = new Vec3(), ALONG = new Vec3(), TEMP = new Vec3();

export class Swimmer {
  constructor(round, index, { id, name, side, robot = null }) {
    Object.assign(this, { round, index, id, name, side, robot });
    this.radius = this.r = side === "angel" ? CONFIG.player.radius : CONFIG.devil.radius;
    this.pos = new Vec3(); this.vel = new Vec3(); this.dashDir = new Vec3();
    this.forward = new Vec3(0, 0, -1); this.right = new Vec3(1, 0, 0); this.upward = new Vec3(0, 1, 0);
    this.stats = { kills: 0, strandsCut: 0, strandsSpun: 0, knockouts: 0, takedowns: 0, capDamage: 0, damageTaken: 0 };
    this.upgrade = null;
    this.places = 0;               // how often it was put somewhere, so the browser knows when to jump
    this.reset();
  }

  reset() {
    this.yaw = this.pitch = 0; this.s = 0;
    this.health = CONFIG.player.health;
    this.down = 0; this.safe = 0; this.sinceHurt = 99; this.slowed = 0;
    this.dashLeft = 0; this.dashWait = 0; this.dashPower = 1;
    this.sticky = false; this.drill = null; this.hidden = 0;
    this.wait = {}; this.hand = 0;
    this.vel.set(0, 0, 0);
  }

  get alive() { return this.down <= 0; }
  get number() { return this.round.players.filter(p => p.side === this.side).indexOf(this); }

  /* Teammates start side by side instead of inside each other. */
  place(ds, angle, r, look) {
    const tube = this.round.tube;
    this.places = (this.places + 1) & 255;
    this.s = tube.plaque.s + ds;
    tube.point(this.s, angle + [0, 0.7, -0.7][this.number], r, this.pos);
    this.vel.set(0, 0, 0);
    TEMP.subVectors(look, this.pos).normalize();
    this.turn(Math.atan2(-TEMP.x, -TEMP.z), Math.asin(clamp(TEMP.y, -1, 1)));
  }

  /* Look in a direction. */
  turn(yaw, pitch) {
    this.yaw = yaw; this.pitch = clamp(pitch, -1.48, 1.48);
    const c = Math.cos(this.pitch), s = Math.sin(this.pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
    this.forward.set(-sy * c, s, -cy * c);
    this.right.set(cy, 0, -sy);
    this.upward.crossVectors(this.right, this.forward);
  }

  /* The direction the held keys ask for, relative to where you look. */
  wish(keys, out) {
    out.set(0, 0, 0);
    if (keys & KEY.up) out.add(this.forward);
    if (keys & KEY.down) out.sub(this.forward);
    if (keys & KEY.right) out.add(this.right);
    if (keys & KEY.left) out.sub(this.right);
    return out.lengthSq() > 0 ? out.normalize() : out;
  }

  /* Returns false if the dash is not ready. */
  dash(keys) {
    if (!this.alive || this.dashWait > 0) return false;
    const P = CONFIG.player, { tube, heart } = this.round;
    this.drill = null;
    if (this.wish(keys, this.dashDir).lengthSq() < 0.01) this.dashDir.copy(this.forward);
    const along = this.dashDir.dot(tube.direction(this.s, ALONG));
    this.dashPower = 1;
    if (heart.surge > 0.25 && along > 0.35) this.dashPower = P.dashWithSurge;
    if (heart.surge > 0.25 && along < -0.35) this.dashPower = P.dashAgainstSurge;
    this.dashLeft = P.dashTime; this.dashWait = P.dashCooldown;
    return true;
  }

  /* Move for dt seconds. Returns "strong" or "narrow" at the two ends. */
  swim(keys, dt) {
    const P = CONFIG.player, { tube, heart, danger } = this.round;
    this.dashWait = Math.max(0, this.dashWait - dt);
    if (!this.alive) {
      this.vel.multiplyScalar(Math.exp(-1.5 * dt)).addScaledVector(tube.direction(this.s, ALONG), dt * 3);
    } else if (this.drill) {
      this.vel.set(0, 0, 0);
      return null;
    } else {
      const slow = (this.sticky ? 0.5 : 1) * (this.slowed > 0 ? CONFIG.devil.spike.slow : 1) * (this.side === "angel" && danger > 0 ? 0.72 : 1);
      this.vel.lerp(this.wish(keys, WISH).multiplyScalar(P.speed * slow), 1 - Math.exp(-P.response * dt));
      if (this.dashLeft > 0) {
        this.dashLeft -= dt;
        this.vel.copy(this.dashDir).multiplyScalar(P.dashSpeed * this.dashPower * slow);
        if (this.dashLeft <= 0) this.vel.multiplyScalar(0.35);
      }
    }
    /* The two ends. Upstream the blood is too strong, downstream it is too narrow. */
    tube.direction(this.s, ALONG);
    const early = tube.playStart - this.s, late = this.s - tube.playEnd;
    if (early > 0) this.vel.addScaledVector(ALONG, (12 + early * 14 + heart.surge * 30) * dt * 6);
    if (late > 0) this.vel.addScaledVector(ALONG, -(12 + late * 14) * dt * 6);
    this.pos.addScaledVector(this.vel, dt);
    tube.keepInside(this, this.radius);
    return early > 0 ? "strong" : late > 0 ? "narrow" : null;
  }

  /* Health and waiting times. Runs once for every step of the round. */
  tick(dt) {
    this.safe = Math.max(0, this.safe - dt);
    this.slowed = Math.max(0, this.slowed - dt);
    this.sinceHurt += dt;
    for (const id in this.wait) if (this.wait[id] > 0) this.wait[id] = Math.max(0, this.wait[id] - dt);
    if (!this.alive) { this.down -= dt; if (this.down <= 0) this.revive(); return; }
    const P = CONFIG.player;
    if (this.sinceHurt > P.regenDelay) this.health = Math.min(P.health, this.health + P.regenPerSecond * dt);
    this.feelStrands();
  }

  /* Strands slow an Angel down. */
  feelStrands() { this.sticky = this.side === "angel" && this.round.phase === 2 && !!this.round.strands.touch(this.pos, TEMP.set(0.01, 0, 0), 1.0); }

  hurt(amount, from, { safe = 0, push = 0, by = null } = {}) {
    if (!this.alive || this.safe > 0) return;
    this.health -= amount; this.sinceHurt = 0; this.safe = safe;
    this.stats.damageTaken += amount;
    if (push > 7) this.drill = null;
    if (push && !this.drill) this.vel.addScaledVector(TEMP.subVectors(this.pos, from).normalize(), push);
    this.round.emit("hurt", { who: this.index, by: by ? by.index : -1, p: from.toArray(), amount: Math.round(amount) });
    if (this.health > 0) return;
    this.health = 0; this.down = CONFIG.player.respawnSeconds; this.drill = null; this.dashLeft = 0;
    this.stats.knockouts++;
    if (by) by.stats.takedowns++;
    this.round.emit("down", { who: this.index, by: by ? by.index : -1, p: this.pos.toArray() });
  }

  revive() {
    this.down = 0; this.health = CONFIG.player.health; this.safe = 2; this.sinceHurt = 99; this.slowed = 0;
    this.round.start(this);
    this.round.emit("back", { who: this.index });
  }
}
