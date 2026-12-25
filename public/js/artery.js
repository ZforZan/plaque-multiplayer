/* ------------------------------------------------------------------
   artery.js
   Draws the place where the game happens: the wall, the plaque on one
   side, the clot, calcium, red blood cells and plasma dust.

   The shape itself comes from shared/tube.js, so the picture and the
   rules always agree about where the wall is.
------------------------------------------------------------------- */
import * as THREE from "three";
import { TAU, clamp, lerp, damp } from "/shared/numbers.js";
import { Tube } from "/shared/tube.js";
import { V1, V2, M1, Q1, rand, randomUnit, mergeParts } from "./base.js";
import { GLSL } from "./shaders.js";
import { Shared, Textures, arteryMaterial, objectMaterial } from "./materials.js";

/* A real red blood cell, from the shape Evans and Fung measured in 1972. */
function redCellGeometry(rings = 9, around = 20) {
  const half = x => 2 * Math.sqrt(Math.max(0, 1 - x * x)) * (0.0518 + 0.50065 * x * x - 0.28069 * x ** 4);
  const pts = [];
  for (let i = 0; i <= rings; i++) { const x = Math.sin((i / rings) * Math.PI / 2); pts.push(new THREE.Vector2(x, -half(x))); }
  for (let i = rings - 1; i >= 0; i--) { const x = Math.sin((i / rings) * Math.PI / 2); pts.push(new THREE.Vector2(x, half(x))); }
  pts[0].x = pts[pts.length - 1].x = 0.0001;
  const g = new THREE.LatheGeometry(pts, around);
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i), p.getZ(i)) < 0.01) n.setXYZ(i, 0, Math.sign(p.getY(i)), 0);
  return mergeParts([{ geometry: g }]);
}

export class Artery {
  constructor() {
    this.tube = new Tube();
    const f = () => ({ C: new THREE.Vector3(), T: new THREE.Vector3(), N: new THREE.Vector3(), B: new THREE.Vector3() });
    this.hit = f(); this.frameTemp = f();
  }

  /* Show the tube of another round. */
  use(tube) { this.tube = tube; this.plaqueHeight = tube.plaque.height; }

  /* The shape, asked from the tube. */
  get plaque() { return this.tube.plaque; }
  get clot() { return this.tube.clot; }
  get radius() { return this.tube.radius; }
  get length() { return this.tube.length; }
  get openRadius() { return this.tube.openRadius; }
  get openOffset() { return this.tube.openOffset; }
  get blockage() { return this.tube.blockage; }
  set blockage(v) { this.tube.blockage = v; }
  get widen() { return this.tube.widen; }
  set widen(v) { this.tube.widen = v; }
  get lean() { return this.tube.lean; }
  set lean(v) { this.tube.lean = v; }
  frame(s, out) { return this.tube.frame(s, out); }
  project(p, near) { return this.tube.project(p, near); }
  point(s, angle, r, out = new THREE.Vector3()) { return this.tube.point(s, angle, r, out); }
  direction(s, out = new THREE.Vector3()) { return this.tube.direction(s, out); }
  radiusAt(s) { return this.tube.radiusAt(s); }
  openAt(s, angle) { return this.tube.openAt(s, angle); }

  /* ---------------- building the meshes ---------------- */

  /* A grid over part of the tube wall, with the numbers the shaders need. */
  tubeGrid(s0, s1, along, a0, a1, around, withAngle, baseAngle = 0) {
    const count = (along + 1) * (around + 1);
    const center = new Float32Array(count * 3), dir = new Float32Array(count * 3), tan = new Float32Array(count * 3);
    const rs = new Float32Array(count * 2), uv = new Float32Array(count * 2), ang = new Float32Array(count);
    const f = { C: new THREE.Vector3(), T: new THREE.Vector3(), N: new THREE.Vector3(), B: new THREE.Vector3() };
    const pos = new Float32Array(count * 3);
    let v = 0;
    for (let i = 0; i <= along; i++) {
      const s = lerp(s0, s1, i / along);
      this.frame(s, f); f.T.normalize(); f.N.normalize(); f.B.normalize();
      const R = this.radiusAt(s);
      for (let j = 0; j <= around; j++, v++) {
        const rel = lerp(a0, a1, j / around), a = rel + baseAngle;
        V1.copy(f.N).multiplyScalar(Math.cos(a)).addScaledVector(f.B, Math.sin(a));
        f.C.toArray(center, v * 3); V1.toArray(dir, v * 3); f.T.toArray(tan, v * 3);
        V2.copy(f.C).addScaledVector(V1, R).toArray(pos, v * 3);
        rs[v * 2] = R; rs[v * 2 + 1] = s;
        uv[v * 2] = (j / around) * 6; uv[v * 2 + 1] = s / 12.6;
        ang[v] = rel;
      }
    }
    const index = [];
    for (let i = 0; i < along; i++) for (let j = 0; j < around; j++) {
      const a = i * (around + 1) + j, b = a + around + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aCenter", new THREE.BufferAttribute(center, 3));
    g.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
    g.setAttribute("aTan", new THREE.BufferAttribute(tan, 3));
    g.setAttribute("aRs", new THREE.BufferAttribute(rs, 2));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    if (withAngle) g.setAttribute("aAngle", new THREE.BufferAttribute(ang, 1));
    g.setIndex(index);
    return g;
  }

  build(scene, detail) {
    const p = this.plaque, c = this.clot;
    const add = (g, m, order = 0) => {
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = order; scene.add(mesh); return mesh;
    };

    this.wallMesh = add(this.tubeGrid(0, this.length, 300, 0, TAU, 60),
      arteryMaterial(GLSL.wallVertex, GLSL.wallFragment, {
        uMap: { value: Textures.wall.map }, uNormal: { value: Textures.wall.normal }
      }, { side: THREE.DoubleSide }), 1);      // drawn after the plaque, clot and cells, which hide much of it

    /* Plaque and its cap use the same shape. The cap is lifted a little. */
    const shape = {
      uMap: { value: Textures.plaque.map }, uNormal: { value: Textures.plaque.normal }, uNoise: { value: Textures.noise },
      uPlaqueS: { value: p.s }, uPlaqueLength: { value: p.length }, uPlaqueWidth: { value: p.width },
      uPlaqueHeight: { value: p.height }, uTear: { value: 0 }
    };
    const grid = this.tubeGrid(p.s - p.length * 1.04, p.s + p.length * 1.04, detail.plaque, -p.width * 1.05, p.width * 1.05, detail.plaque, true, p.angle);
    this.plaqueMesh = add(grid, arteryMaterial(GLSL.plaqueVertex, GLSL.plaqueFragment,
      Object.assign({ uLift: { value: 0 } }, shape), { side: THREE.DoubleSide }));
    this.capMesh = add(grid, arteryMaterial(GLSL.plaqueVertex, GLSL.capFragment,
      Object.assign({ uLift: { value: 0.16 }, uCap: { value: 1 }, uBite: { value: 0 }, uHalo: { value: 0 } }, shape),
      { side: THREE.DoubleSide, transparent: true, depthWrite: false }), 2);

    this.clotMesh = add(this.tubeGrid(c.s - c.length, c.s + c.length, detail.clotAlong, 0, TAU, detail.clotAround, true),
      arteryMaterial(GLSL.clotVertex, GLSL.clotFragment, {
        uMap: { value: Textures.clot.map }, uNormal: { value: Textures.clot.normal },
        uClotS: { value: c.s }, uClotLength: { value: c.length }, uOpen: { value: 12 },
        uOffset: { value: 0 }, uOffsetAngle: { value: p.angle + Math.PI }, uGrow: { value: 0 },
        uHalo: { value: 0 }, uHurt: { value: 0 }
      }, { side: THREE.DoubleSide }));
    this.clotMesh.visible = false;

    this.buildCalcium(scene);
    this.cells = new RedCells(this, scene, detail.cells, detail.round);
    this.buildDust(scene, detail.dust);
  }

  /* The hard, pale lumps of calcium. */
  buildCalcium(scene) {
    const parts = [];
    for (const { pos, size } of this.tube.calcium) {
      for (let k = 0; k < 6; k++) {
        const g = new THREE.SphereGeometry(size * rand(0.42, 0.72), 14, 10);
        const a = g.attributes.position;
        for (let i = 0; i < a.count; i++) {
          V1.fromBufferAttribute(a, i);
          const n = 1 + 0.16 * Math.sin(V1.x * 5.1 + k) * Math.sin(V1.y * 4.3) + 0.10 * Math.sin(V1.z * 9.7 + k * 2);
          V1.multiplyScalar(n); a.setXYZ(i, V1.x, V1.y, V1.z);
        }
        g.deleteAttribute("uv"); g.computeVertexNormals();
        randomUnit(V2).multiplyScalar(size * 0.52).add(pos);
        const shade = rand(0.82, 1.05);
        parts.push({ geometry: g, matrix: new THREE.Matrix4().makeTranslation(V2.x, V2.y, V2.z), color: new THREE.Color(0.62 * shade, 0.50 * shade, 0.36 * shade) });
      }
    }
    const mesh = new THREE.Mesh(mergeParts(parts), objectMaterial(0xffffff, { gloss: 16, wet: 0.14, soft: 0.25 }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    this.calciumMesh = mesh;
  }

  buildDust(scene, count) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.drift = new THREE.Vector3();
    const m = new THREE.ShaderMaterial({
      vertexShader: GLSL.dustVertex, fragmentShader: GLSL.dustFragment,
      uniforms: { uScale: Shared.uScale, uTime: Shared.uTime, uDrift: { value: this.drift }, uDim: Shared.uDim },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    this.dust = new THREE.Points(g, m);
    this.dust.frustumCulled = false; this.dust.renderOrder = 5;
    scene.add(this.dust);
  }

  /* Copy the game state into the shaders. Runs every frame. */
  update(dt, heart, camera) {
    const clot = this.clotMesh.material.uniforms;
    this.clotMesh.visible = this.clot.grow > 0.001;
    clot.uGrow.value = this.clot.grow;
    clot.uOpen.value = this.openRadius;
    clot.uOffset.value = this.openOffset;
    clot.uHurt.value = damp(clot.uHurt.value, 0, 4, dt);
    const cap = this.capMesh.material.uniforms;
    cap.uBite.value = damp(cap.uBite.value, 0, 3, dt);
    Shared.uWiden.value = this.widen;
    Shared.uSurge.value = heart.surge;
    Shared.uWaveS.value = heart.waveS;

    const s = this.project(camera.position, this.cameraS).s;
    this.cameraS = s;
    this.direction(s, Shared.uFlow.value);
    this.drift.addScaledVector(Shared.uFlow.value, dt * (1.2 + heart.surge * 9 * heart.flow));
    this.cells.update(dt, heart, camera.position);
  }

  /* How tall the plaque is. The surgeon's balloon presses it flat. */
  set plaqueHeight(h) { this.plaque.height = h; for (const m of [this.plaqueMesh, this.capMesh]) m.material.uniforms.uPlaqueHeight.value = h; }
  set capStrength(v) { this.capMesh.material.uniforms.uCap.value = clamp(v / 100, 0, 1); }
  set tear(v) { this.plaqueMesh.material.uniforms.uTear.value = v; this.capMesh.material.uniforms.uTear.value = v; }
  get tear() { return this.plaqueMesh.material.uniforms.uTear.value; }
}

/* ------------------------------------------------------------------
   Red blood cells: one instanced mesh, so hundreds of them cost a
   single draw call. They drift with the pulse and block shots.
------------------------------------------------------------------- */
class RedCells {
  constructor(artery, scene, count, round) {
    this.artery = artery; this.count = count;
    this.mesh = new THREE.InstancedMesh(redCellGeometry(round > 24 ? 11 : 8, round), objectMaterial(0xffffff, { gloss: 30, wet: 0.32, soft: 0.6 }), count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.list = [];
    for (let i = 0; i < count; i++) {
      const q = Math.sqrt(Math.random()) * 0.9, a = rand(0, TAU);
      this.list.push({
        s: rand(0, artery.length), x: Math.cos(a) * q, y: Math.sin(a) * q, vx: 0, vy: 0, vs: 0,
        pos: new THREE.Vector3(), size: rand(0.92, 1.16), speed: rand(0.8, 1.25),
        axis: randomUnit(), spin: rand(0.2, 0.9), turn: rand(0, TAU), stuck: false
      });
    }
    const tint = new Float32Array(count * 3);
    this.mesh.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.mesh.geometry.attributes.position.count * 3).fill(1), 3));
    const shade = new THREE.Color();
    for (let i = 0; i < count; i++) { const v = rand(0.75, 1.1); shade.setRGB(0.50 * v, 0.022 * v, 0.020 * v).toArray(tint, i * 3); }
    this.mesh.geometry.setAttribute("color", new THREE.InstancedBufferAttribute(tint, 3));
  }

  update(dt, heart, eye) {
    const art = this.artery, f = art.hit, flow = heart.flow;
    /* Flow stays close to normal until about 85% and then collapses. */
    const push = (2.0 + heart.surge * 15) * flow;
    for (let i = 0; i < this.count; i++) {
      const c = this.list[i];
      art.frame(c.s, f);
      const q = Math.hypot(c.x, c.y), angle = Math.atan2(c.y, c.x);
      const open = art.openAt(c.s, angle), R = art.radius;
      const squeeze = clamp((R / Math.max(open, 1)) ** 1.3, 1, 3.2);      // faster through a narrow gap
      c.s += (push * c.speed * squeeze * (1 - 0.45 * q * q) + c.vs) * dt;
      c.x += c.vx * dt; c.y += c.vy * dt;
      const drag = Math.exp(-2.2 * dt);
      c.vx *= drag; c.vy *= drag; c.vs *= drag;
      const q2 = Math.hypot(c.x, c.y);
      if (q2 > 0.93) { c.x *= 0.93 / q2; c.y *= 0.93 / q2; c.vx *= -0.3; c.vy *= -0.3; }
      if (c.s > art.length - 2) { c.s = rand(0, 4); }
      const reach = Math.max(open - 0.75, 0.05);
      c.pos.copy(f.C).addScaledVector(f.N, c.x * reach).addScaledVector(f.B, c.y * reach);

      /* Slide around the player. A cell must never pass through the camera. */
      V2.subVectors(c.pos, eye);
      const far = V2.length(), min = c.size * 1.02 + 1.15;
      if (far < min) {
        V2.divideScalar(far || 1);
        const out = min - far, side = Math.max(reach, 1.5);
        c.pos.addScaledVector(V2, out);
        c.s += V2.dot(f.T) * out; c.x += V2.dot(f.N) * out / side; c.y += V2.dot(f.B) * out / side;
        c.vx += V2.dot(f.N) * out * 0.4; c.vy += V2.dot(f.B) * out * 0.4;
      }
      c.turn += c.spin * dt * (0.6 + heart.surge * 3);
      Q1.setFromAxisAngle(c.axis, c.turn);
      const size = c.size * Math.min(1, 0.45 + open * 0.14);
      M1.compose(c.pos, Q1, V1.set(size, size, size));
      this.mesh.setMatrixAt(i, M1);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /* Is a small thing at p touching a cell? Returns the cell and pushes it. */
  block(p, radius, push) {
    for (let i = 0; i < this.count; i++) {
      const c = this.list[i], reach = 0.72 * c.size + radius;
      if (c.pos.distanceToSquared(p) < reach * reach) {
        if (push) {
          const f = this.artery.frameTemp;
          this.artery.frame(c.s, f);
          c.vx += push.dot(f.N) * 0.05; c.vy += push.dot(f.B) * 0.05; c.vs += push.dot(f.T) * 0.35;
          c.spin = Math.min(6, c.spin + 2);
        }
        return c;
      }
    }
    return null;
  }

  /* Nitric Burst throws every nearby cell outward. */
  blast(p, radius, power) {
    const f = this.artery.frameTemp;
    for (const c of this.list) {
      const d = c.pos.distanceTo(p);
      if (d > radius) continue;
      V1.subVectors(c.pos, p).divideScalar(d || 1).multiplyScalar(power * (1 - d / radius));
      this.artery.frame(c.s, f);
      c.vx += V1.dot(f.N) * 0.09; c.vy += V1.dot(f.B) * 0.09; c.vs += V1.dot(f.T);
    }
  }
}
