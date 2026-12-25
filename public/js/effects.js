/* ------------------------------------------------------------------
   effects.js
   Sparks, flashes of light, shock waves and the halo.
------------------------------------------------------------------- */
import * as THREE from "three";
import { clamp, damp } from "/shared/numbers.js";
import { V1, rand, randomUnit } from "./base.js";
import { GLSL } from "./shaders.js";
import { Shared, glowMaterial } from "./materials.js";

export class Effects {
  constructor(scene, maxSparks) {
    this.scene = scene;
    this.shake = 0;

    /* Sparks: one Points object, reused in a circle. */
    const n = this.max = maxSparks;
    this.next = 0;
    this.p = new Float32Array(n * 3); this.c = new Float32Array(n * 4); this.z = new Float32Array(n);
    this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.full = new Float32Array(n);
    this.drag = new Float32Array(n); this.size = new Float32Array(n);
    const g = this.geometry = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aColor", new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.z, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: GLSL.sparkVertex, fragmentShader: GLSL.sparkFragment, uniforms: { uScale: Shared.uScale },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 8;
    scene.add(this.points);

    /* Expanding shells for Nitric Burst and big hits. */
    this.shells = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), glowMaterial(0xff9a3c,
        "a = pow(edge, 3.0) * 1.3 + pow(edge, 14.0) * 2.0;"));
      m.visible = false; m.renderOrder = 7; scene.add(m);
      this.shells.push({ mesh: m, time: 1, seconds: 1, radius: 1 });
    }
    this.light = { power: 0, decay: 5, color: new THREE.Vector3() };
  }

  /* o: count, speed, size, life, color [r,g,b], drag, dir, spread */
  sparks(pos, o) {
    for (let i = 0; i < o.count; i++) {
      const k = this.next; this.next = (this.next + 1) % this.max;
      randomUnit(V1);
      if (o.dir) V1.multiplyScalar(o.spread ?? 0.5).add(o.dir);
      V1.multiplyScalar(o.speed * rand(0.35, 1));
      this.p[k * 3] = pos.x; this.p[k * 3 + 1] = pos.y; this.p[k * 3 + 2] = pos.z;
      this.v[k * 3] = V1.x; this.v[k * 3 + 1] = V1.y; this.v[k * 3 + 2] = V1.z;
      const tint = rand(0.7, 1.15);
      this.c[k * 4] = o.color[0] * tint; this.c[k * 4 + 1] = o.color[1] * tint; this.c[k * 4 + 2] = o.color[2] * tint;
      this.life[k] = this.full[k] = o.life * rand(0.6, 1.1);
      this.size[k] = o.size * rand(0.6, 1.3);
      this.drag[k] = o.drag ?? 2.5;
    }
  }

  flash(pos, r, g, b, decay = 6) {
    const power = Math.max(r, g, b);
    if (power < this.light.power) return;
    Shared.uFlashPos.value.copy(pos);
    this.light.color.set(r, g, b); this.light.power = power; this.light.decay = decay;
  }

  shell(pos, radius, seconds, color) {
    const s = this.shells.find(x => !x.mesh.visible) || this.shells[0];
    s.mesh.visible = true; s.mesh.position.copy(pos); s.time = 0; s.seconds = seconds; s.radius = radius;
    s.mesh.material.uniforms.uColor.value.set(color);
  }

  update(dt) {
    for (let k = 0; k < this.max; k++) {
      if (this.life[k] <= 0) { this.c[k * 4 + 3] = 0; continue; }
      this.life[k] -= dt;
      const f = Math.exp(-this.drag[k] * dt), i = k * 3;
      this.v[i] *= f; this.v[i + 1] *= f; this.v[i + 2] *= f;
      this.p[i] += this.v[i] * dt; this.p[i + 1] += this.v[i + 1] * dt; this.p[i + 2] += this.v[i + 2] * dt;
      const t = clamp(this.life[k] / this.full[k], 0, 1);
      this.c[k * 4 + 3] = t; this.z[k] = this.size[k] * (0.4 + 0.6 * t);
    }
    const a = this.geometry.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = true;

    for (const s of this.shells) {
      if (!s.mesh.visible) continue;
      s.time += dt / s.seconds;
      if (s.time >= 1) { s.mesh.visible = false; continue; }
      const e = 1 - (1 - s.time) ** 3;
      s.mesh.scale.setScalar(0.4 + s.radius * e);
      s.mesh.material.uniforms.uPower.value = (1 - s.time) ** 1.5 * 1.2;
    }
    const L = this.light;
    L.power *= Math.exp(-L.decay * dt);
    if (L.power < 0.01) L.power = 0;
    const top = Math.max(L.color.x, L.color.y, L.color.z, 0.001);
    Shared.uFlashColor.value.copy(L.color).multiplyScalar(L.power / top);
    this.shake = damp(this.shake, 0, 6, dt);
  }

  clear() { this.life.fill(0); this.shells.forEach(s => (s.mesh.visible = false)); this.light.power = 0; this.shake = 0; }
}
