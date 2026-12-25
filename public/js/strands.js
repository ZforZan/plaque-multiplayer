/* ------------------------------------------------------------------
   strands.js
   Draws the fibrin strands. Their rules are in shared/strands.js.
------------------------------------------------------------------- */
import * as THREE from "three";
import { clamp, damp } from "/shared/numbers.js";
import { CONFIG } from "/shared/config.js";
import { V1, V2, V3, M1, UP, FORWARD } from "./base.js";
import { GLSL } from "./shaders.js";
import { arteryMaterial } from "./materials.js";

export class Strands {
  constructor(game, scene) {
    this.game = game; this.fading = [];         // strands that were just cut
    const max = this.max = CONFIG.strand.max + 14;
    const g = new THREE.CylinderGeometry(1, 1, 1, 7, 22, true);
    g.rotateX(Math.PI / 2); g.translate(0, 0, 0.5);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aStrand", this.data);
    this.mesh = new THREE.InstancedMesh(g, arteryMaterial(GLSL.strandVertex, GLSL.strandFragment, {}, { transparent: true }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    scene.add(this.mesh);
  }

  get list() { return this.game.round.strands.list; }
  clear() { this.game.round.strands.clear(); this.fading = []; this.mesh.count = 0; }
  flash(id, power = 1) { const s = this.list.find(s => s.id === id); if (s) s.flash = power; }
  /* a, b: the two ends it had when it was cut. */
  cut(id, a, b) { this.fading.push({ id, A: new THREE.Vector3(...a), B: new THREE.Vector3(...b), progress: 1, flash: 0, fade: 1 }); }

  /* The cutscenes call this. */
  update(dt) { this.draw(dt); }

  draw(dt) {
    const m = this.mesh, d = this.data.array;
    let n = 0;
    for (const s of this.fading) s.fade -= dt * 3.2;
    this.fading = this.fading.filter(s => s.fade > 0);
    for (const list of [this.list, this.fading]) for (const s of list) {
      if (n >= this.max || s.cut) continue;
      s.flash = damp(s.flash || 0, 0, 9, dt);
      V1.subVectors(s.B, s.A);
      if (V1.lengthSq() < 0.001) continue;
      V2.copy(Math.abs(V1.y) < V1.length() * 0.9 ? UP : FORWARD).cross(V1).normalize();
      V3.crossVectors(V1, V2).normalize();
      const fade = s.fade ?? 1, w = 0.12 * fade;
      M1.makeBasis(V2.multiplyScalar(w), V3.multiplyScalar(w), V1); M1.setPosition(s.A);
      m.setMatrixAt(n, M1);
      d[n * 4] = s.progress; d[n * 4 + 1] = Math.min(1, s.flash); d[n * 4 + 2] = (s.id * 0.618) % 1; d[n * 4 + 3] = clamp(fade, 0, 1);
      n++;
    }
    m.count = n; m.instanceMatrix.needsUpdate = true; this.data.needsUpdate = true;
  }
}
