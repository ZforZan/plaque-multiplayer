/* ------------------------------------------------------------------
   attacks.js
   Draws the bolts, spikes, slashes, close hits and the halo.
   What they do is in shared/angel.js and shared/devil.js.
------------------------------------------------------------------- */
import * as THREE from "three";
import { damp, lerp, smooth } from "/shared/numbers.js";
import { CONFIG } from "/shared/config.js";
import { V1, V2, M1, Q1, Q2, FORWARD, rand } from "./base.js";
import { Shared, glowMaterial } from "./materials.js";

export class Attacks {
  constructor(game, scene) {
    this.game = game;
    const add = (geometry, material) => { const m = new THREE.Mesh(geometry, material); m.visible = false; m.renderOrder = 7; m.frustumCulled = false; scene.add(m); return m; };
    const many = (geometry, material, max) => {
      const m = new THREE.InstancedMesh(geometry, material, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.renderOrder = 7; scene.add(m); return m;
    };
    const bolt = new THREE.SphereGeometry(1, 10, 8); bolt.scale(0.10, 0.10, 0.62);
    const spike = new THREE.ConeGeometry(0.10, 1.5, 7, 1); spike.rotateX(Math.PI / 2);
    this.shots = {
      bolt: many(bolt, glowMaterial(0xffc050, "a = pow(1.0 - edge, 1.3) * 2.6; c = mix(c, vec3(1.0, 0.95, 0.8), pow(1.0 - edge, 4.0));"), 160),
      spike: many(spike, glowMaterial(0xa050ff, "a = 0.8 + pow(1.0 - edge, 2.0) * 1.8; c = mix(c, vec3(1.0, 0.35, 0.45), pow(1.0 - edge, 3.0));"), 24)
    };
    this.slashes = Array.from({ length: 6 }, () => add(this.slashShape(), glowMaterial(0xffe0a0,
      "float w = vUv.y * 2.0 - 1.0; a = (1.0 - w * w) * smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.75, vUv.x); a *= 1.5 + 0.7 * sin(vUv.x * 30.0 - uTime * 40.0); c = mix(c * vec3(1.0, 0.75, 0.4), vec3(1.0, 0.97, 0.9), pow(1.0 - abs(w), 2.5));")));

    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 10, 90), glowMaterial(0xffc24a, "a = 0.34 + 0.55 * pow(1.0 - edge, 3.0);"));
    this.ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.012, 8, 90), this.ring.material);
    this.rings = new THREE.Group(); this.rings.add(this.ring, this.ring2); this.rings.visible = false;
    this.rings.traverse(o => { o.frustumCulled = false; o.renderOrder = 7; });
    scene.add(this.rings);

    /* The arc drawn by a close hit: gold for an Angel, violet for a Devil. */
    const arc = color => add(this.arcShape(), glowMaterial(color,
      "float w = vUv.y * 2.0 - 1.0; float lead = uSweep * 1.5 - vUv.x; a = (1.0 - w * w) * smoothstep(0.0, 0.05, lead) * smoothstep(0.75, 0.0, lead) * 1.7;", { uSweep: { value: 0 } }));
    this.arcs = { angel: [0, 1, 2].map(() => ({ mesh: arc(0xffb84a), time: 1, by: null })), devil: [0, 1, 2].map(() => ({ mesh: arc(0xb04aff), time: 1, by: null })) };
    this.haloGlow = 0;
  }

  reset() {
    for (const k in this.shots) this.shots[k].count = 0;
    this.slashes.forEach(m => { m.visible = false; });
    for (const k in this.arcs) for (const a of this.arcs[k]) { a.time = 1; a.mesh.visible = false; }
    this.rings.visible = false; this.haloGlow = 0;
  }

  /* Three claw marks side by side. */
  slashShape() {
    const pos = [], uv = [], idx = [];
    let v = 0;
    for (let m = -1; m <= 1; m++) {
      const n = 28, length = m === 0 ? 1 : 0.82;
      for (let i = 0; i <= n; i++) {
        const t = i / n * 2 - 1, y = t * length, w = 0.075 * Math.sqrt(Math.max(0, 1 - t * t)) + 0.004;
        const x = m * 0.36 + 0.24 * (1 - t * t) - 0.12, z = -0.35 * t * t;
        pos.push(x - w, y, z, x + w, y, z); uv.push(i / n, 0, i / n, 1);
        if (i < n) { idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
        v += 2;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  arcShape() {
    const pos = [], uv = [], idx = [], n = 34;
    for (let i = 0; i <= n; i++) {
      const a = lerp(1.15, -1.15, i / n);
      for (const r of [2.0, 3.6]) pos.push(Math.sin(a) * r, 0.75 * Math.sin(a) * 0.9, -Math.cos(a) * r);
      uv.push(i / n, 0, i / n, 1);
      if (i < n) { const v = i * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  /* Somebody hits right in front of them. */
  swing(by) { const list = this.arcs[by.side], a = list.find(a => a.time >= 1) || list[0]; a.time = 0; a.by = by; }

  /* ---------------- every frame ---------------- */
  draw(dt) {
    const g = this.game, round = g.round, n = { bolt: 0, spike: 0 };
    for (const b of round.bolts) {
      const mesh = this.shots[b.kind], i = n[b.kind];
      if (i >= mesh.instanceMatrix.count) continue;
      n[b.kind]++;
      const k = Math.min(1, b.left * 14);
      M1.compose(b.pos, Q1.setFromUnitVectors(FORWARD, b.dir), V1.set(k, k, 1)); mesh.setMatrixAt(i, M1);
    }
    for (const k in n) { this.shots[k].count = n[k]; this.shots[k].instanceMatrix.needsUpdate = true; }

    this.slashes.forEach((mesh, i) => {
      const s = round.slashes[i];
      mesh.visible = !!s;
      if (!s) return;
      const t = s.way / CONFIG.attacks.slash.range;
      g.fx.sparks(V2.copy(s.pos).addScaledVector(s.up, rand(-s.width, s.width) * 0.8), { count: 2, speed: 3, size: 0.12, life: 0.45, color: [1, 0.85, 0.5] });
      g.fx.flash(s.pos, 2.6, 1.8, 0.7, 9);
      M1.makeBasis(s.side, s.up, V1.copy(s.dir).multiplyScalar(-1)); mesh.quaternion.setFromRotationMatrix(M1);
      mesh.position.copy(s.pos); mesh.scale.setScalar(s.width * (0.55 + 0.5 * smooth(0, 0.25, t)));
      mesh.material.uniforms.uPower.value = 0.9 * (1 - smooth(0.7, 1, t));
    });

    for (const k in this.arcs) for (const a of this.arcs[k]) {
      if (a.time >= 1) continue;
      a.time = Math.min(1, a.time + dt / 0.24);
      a.mesh.visible = a.time < 1 && a.by.alive;
      if (!a.mesh.visible) continue;
      a.mesh.position.copy(a.by === g.me ? g.camera.position : a.by.pos); a.mesh.quaternion.setFromRotationMatrix(M1.makeBasis(a.by.right, a.by.upward, V1.copy(a.by.forward).multiplyScalar(-1)));
      a.mesh.material.uniforms.uSweep.value = a.time;
    }
    this.haloGlow = damp(this.haloGlow, round.haloOn ? 1 : 0, round.haloOn ? 7 : 4, dt);
    this.drawHalo();
  }

  drawHalo() {
    const g = this.game, art = g.artery, k = this.haloGlow, phase = g.round.phase;
    art.capMesh.material.uniforms.uHalo.value = phase === 1 ? k : 0;
    art.clotMesh.material.uniforms.uHalo.value = phase === 2 ? k : 0;
    this.rings.visible = k > 0.02;
    if (!this.rings.visible) return;
    const t = Shared.uTime.value;
    art.direction(phase === 1 ? art.plaque.s : art.clot.s, V2);
    if (phase === 1) {
      art.point(art.plaque.s, art.plaque.angle, 2.6, this.rings.position);
      art.point(art.plaque.s, art.plaque.angle, 20, V1); V1.sub(this.rings.position).normalize();
      this.rings.scale.setScalar(6.2 * (0.6 + 0.4 * k));
    } else {
      art.point(art.clot.s, art.plaque.angle + Math.PI, art.openOffset, this.rings.position); V1.copy(V2);
      this.rings.scale.setScalar(Math.max(1.1, art.openRadius * 0.95) * (0.6 + 0.4 * k));
    }
    Q1.setFromUnitVectors(FORWARD, V1); Q2.setFromAxisAngle(FORWARD, t * 0.8);
    this.rings.quaternion.copy(Q1).multiply(Q2);
    this.ring2.rotation.set(Math.sin(t * 1.7) * 0.25, Math.cos(t * 1.3) * 0.25, 0);
    this.ring.material.uniforms.uPower.value = k * (0.85 + 0.25 * Math.sin(t * 6));
  }
}
