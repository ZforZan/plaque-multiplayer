/* ------------------------------------------------------------------
   body.js
   What you see of yourself: the camera, and the two arms of an Angel cell
   or the two claws of a Devil cell.
------------------------------------------------------------------- */
import * as THREE from "three";
import { TAU, clamp, damp, lerp, smooth } from "/shared/numbers.js";
import { CONFIG } from "/shared/config.js";
import { M1, UP, rand, mergeParts, taperedTube } from "./base.js";
import { GLSL } from "./shaders.js";
import { Shared, arteryMaterial } from "./materials.js";
import { crowd, devilMaterial } from "./devils.js";

/* One gold arm. The left one is its mirror image. */
function angelArm() {
  const P = (x, y, z) => new THREE.Vector3(x, y, z);
  const path = [P(0.50, -0.56, -0.06), P(0.47, -0.44, -0.26), P(0.385, -0.30, -0.44), P(0.265, -0.215, -0.60)];
  const curve = new THREE.CatmullRomCurve3(path);
  const wave = t => 1 + 0.07 * Math.sin(t * 34);
  const arm = taperedTube(curve, 34, 14, t => (0.052 * (1 - t) ** 0.9 + 0.0135) * wave(t));
  const tag = (x, y, z) => clamp((-z - 0.02) / 0.58, 0, 1) * 0.88;
  const parts = [{ geometry: arm, tagFn: tag }];
  /* Four thin feelers that open around a ball of light. */
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4, dx = Math.cos(a) * 0.027, dy = Math.sin(a) * 0.027;
    parts.push({ geometry: taperedTube([P(0.268, -0.217, -0.592), P(0.250 + dx, -0.205 + dy, -0.632), P(0.232 + dx * 0.66, -0.192 + dy * 0.66, -0.676)], 9, 7, t => 0.0098 * (1 - t * 0.8)), tag: 0.86 });
  }
  parts.push({ geometry: new THREE.SphereGeometry(0.0185, 14, 10), matrix: new THREE.Matrix4().makeTranslation(0.238, -0.197, -0.655), tag: 1 });
  return mergeParts(parts);
}

/* One dark claw: a thorny arm that ends in three hooked nails. */
function devilArm() {
  const P = (x, y, z) => new THREE.Vector3(x, y, z), out = new THREE.Vector3(), at = new THREE.Vector3();
  const curve = new THREE.CatmullRomCurve3([P(0.62, -0.60, 0.02), P(0.56, -0.47, -0.24), P(0.45, -0.34, -0.45), P(0.34, -0.265, -0.60)]);
  const thick = t => (0.088 * (1 - t) ** 0.7 + 0.034) * (1 + 0.10 * Math.sin(t * 26));
  const parts = [{ geometry: taperedTube(curve, 30, 13, thick), tagFn: (x, y, z) => 0.40 + 0.10 * Math.sin(x * 60 + z * 34) * Math.sin(y * 52 - z * 21) }];
  /* Thorns along the arm, swept back. */
  for (let i = 0; i < 15; i++) {
    const t = 0.24 + i / 15 * 0.68, a = i * 2.4, long = lerp(0.13, 0.055, t), g = new THREE.ConeGeometry(0.019 * (1.25 - t), long, 6, 2, true);
    g.translate(0, long / 2, 0);
    out.set(Math.cos(a), Math.sin(a), 0.75).normalize(); curve.getPointAt(t, at).addScaledVector(out, thick(t) * 0.72);
    const start = at.clone();
    parts.push({ geometry: g, tagFn: (x, y, z) => clamp(Math.hypot(x - start.x, y - start.y, z - start.z) / long, 0, 1), matrix: new THREE.Matrix4().compose(start, new THREE.Quaternion().setFromUnitVectors(UP, out), new THREE.Vector3(1, 1, 1)) });
  }
  const palm = new THREE.SphereGeometry(0.052, 16, 12); palm.scale(1, 0.82, 1.2); palm.translate(0.335, -0.262, -0.61);
  parts.push({ geometry: palm, tag: 0.30 });
  /* Nails: they bend towards the middle of the picture. */
  for (const [dx, dy, bend] of [[-0.034, 0.030, -0.075], [0.020, 0.040, -0.050], [-0.012, -0.034, -0.070]]) {
    const x = 0.335 + dx, y = -0.262 + dy;
    parts.push({ geometry: taperedTube([P(x, y, -0.632), P(x + dx * 0.7, y + dy * 0.8, -0.715), P(x + dx * 0.5 + bend * 0.5, y + dy * 0.6, -0.795), P(x + bend, y - dy * 0.1, -0.862)], 14, 8, t => 0.0205 * (1 - t) ** 0.8 + 0.0012),
      tagFn: (px, py, pz) => clamp((-pz - 0.62) / 0.24, 0, 1) });
  }
  return mergeParts(parts);
}

export class Body {
  constructor(game, camera) {
    this.game = game; this.camera = camera;
    camera.rotation.order = "YXZ";
    this.arms = { angel: new THREE.Group(), devil: new THREE.Group() };
    this.gold = arteryMaterial(GLSL.objectVertex, GLSL.angelFragment, { uPower: { value: 0 } }, { transparent: true });
    const shape = angelArm();
    this.pivots = [1, -1].map(side => {
      const pivot = new THREE.Group(), m = new THREE.Mesh(shape, this.gold);
      m.scale.x = side; m.frustumCulled = false; m.renderOrder = 9; pivot.add(m); this.arms.angel.add(pivot);
      return pivot;
    });
    this.claws = crowd(devilArm(), devilMaterial(0x1c0c28, 0x5420a8, 0xe01c14, 0.0), 2, this.arms.devil);
    this.claws.mesh.count = 2; this.claws.mesh.renderOrder = 9; this.claws.mesh.material.side = THREE.DoubleSide;
    camera.add(this.arms.angel, this.arms.devil);
    this.reset();
  }

  reset() { this.roll = this.bob = this.lean = 0; this.kick = [0, 0]; this.swing = this.cross = this.spread = this.raise = 0; this.hand = 0; }

  /* Move the camera and the arms to where the player is. */
  draw(dt) {
    const g = this.game, me = g.me, cam = this.camera, off = g.round.offset;
    this.roll = me.alive ? damp(this.roll, 0, 5, dt) : damp(this.roll, 0.5, 1.2, dt);
    this.bob += dt * (1.2 + me.vel.length() * 0.12);
    const side = me.vel.dot(me.right) / CONFIG.player.speed, shake = g.fx.shake * 0.05 + (me.drill ? 0.006 : 0);
    this.lean = damp(this.lean, -side * 0.045, 6, dt);
    cam.rotation.set(me.pitch + rand(-shake, shake), me.yaw + rand(-shake, shake), this.lean + this.roll);
    cam.position.copy(me.pos);
    if (off) cam.position.add(off);
    cam.position.y += Math.sin(this.bob * 1.4) * 0.05;
    cam.updateMatrixWorld();
    Shared.uLamp.value.copy(cam.position).addScaledVector(me.upward, 2.2).addScaledVector(me.right, 1.1).addScaledVector(me.forward, 0.6);
    Shared.uLampPower.value = 1 + g.heart.surge * 0.12;
    this.moveArms(dt);
  }

  moveArms(dt) {
    const g = this.game, me = g.me, show = me.alive && !g.hideArms;
    this.arms.angel.visible = show && me.side === "angel"; this.arms.devil.visible = show && me.side === "devil";
    if (!show) return;
    const t = this.bob, sway = clamp(me.vel.dot(me.forward) / 14, -1, 1);
    this.kick[0] = damp(this.kick[0], 0, 14, dt); this.kick[1] = damp(this.kick[1], 0, 14, dt);
    this.swing = Math.max(0, this.swing - dt / 0.30);
    this.cross = Math.max(0, this.cross - dt / 0.42);
    this.spread = Math.max(0, this.spread - dt / 0.55);
    this.raise = Math.max(0, this.raise - dt / 0.9);
    const ease = x => Math.sin(clamp(x, 0, 1) * Math.PI), drill = me.drill ? 1 : 0;
    this.drilling = damp(this.drilling || 0, drill, 9, dt);
    this.pivots.forEach((p, i) => {
      const s = i ? -1 : 1;
      p.position.set(Math.sin(t * 1.3 + i * 2) * 0.006, Math.sin(t * 1.9 + i) * 0.008 - 0.02 * sway, this.kick[i] * 0.085 + 0.03 * sway);
      p.rotation.set(this.kick[i] * 0.16, 0, 0);
      if (this.swing > 0 && (me.side === "devil" ? i === this.hand : i === 0)) {      // one arm sweeps across
        const e = 1 - this.swing;
        p.rotation.y += s * lerp(-0.75, 0.95, smooth(0, 1, e)) * ease(this.swing * 0.9 + 0.1);
        p.position.z -= ease(this.swing) * 0.22; p.position.y += ease(this.swing) * 0.05;
      }
      if (this.cross > 0) {                                  // both arms cross
        p.rotation.y += s * ease(this.cross) * 0.85; p.position.z -= ease(this.cross) * 0.16;
        p.rotation.z += s * ease(this.cross) * 0.5;
      }
      if (this.spread > 0) {                                 // arms open
        p.rotation.y -= s * ease(this.spread) * 0.75; p.position.z -= ease(this.spread) * 0.10; p.position.x += s * ease(this.spread) * 0.05;
      }
      if (this.raise > 0) { p.position.y += ease(this.raise) * 0.17; p.rotation.x += ease(this.raise) * 0.32; }
      if (this.drilling > 0.01) {                            // both claws dig, one after the other
        const w = Math.sin(t * 9 + i * Math.PI); p.position.z -= this.drilling * (0.16 + 0.07 * w); p.rotation.y += s * this.drilling * 0.28; p.rotation.x -= this.drilling * 0.08 * w;
      }
    });
    const power = Math.max(this.kick[0], this.kick[1]) * 0.8 + ease(this.cross) + ease(this.spread) + ease(this.raise) + ease(this.swing) * 0.6 + this.drilling * 0.7;
    this.gold.uniforms.uPower.value = Math.min(1.4, power);
    if (me.side !== "devil") return;
    this.pivots.forEach((p, i) => {
      p.updateMatrix(); M1.copy(p.matrix);
      if (i) M1.multiply(MIRROR);
      this.claws.mesh.setMatrixAt(i, M1);
      const a = this.claws.state.array; a[i * 3] = 0; a[i * 3 + 1] = Math.min(1, power * 0.8); a[i * 3 + 2] = i * 0.37;
    });
    this.claws.mesh.instanceMatrix.needsUpdate = true; this.claws.state.needsUpdate = true;
  }
}
const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);
