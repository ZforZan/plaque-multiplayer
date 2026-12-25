/* ------------------------------------------------------------------
   devils.js
   Draws the computer's Devil cells: Rusher, Borer, Weaver and Clumper.
   How they behave is in shared/cells.js.

   Each kind is drawn with one InstancedMesh, so a crowd is one draw call.
------------------------------------------------------------------- */
import * as THREE from "three";
import { TAU, clamp, damp } from "/shared/numbers.js";
import { V1, M1, Q1, Q2, UP, FORWARD, rand, mergeParts, taperedTube, spreadDirections } from "./base.js";
import { GLSL } from "./shaders.js";
import { arteryMaterial } from "./materials.js";

export const DevilShapes = {
  /* The spiky "echinocyte" look: a ball covered in thorns. */
  rusher() {
    const parts = [{ geometry: new THREE.SphereGeometry(0.56, 18, 13), tag: 0 }];
    for (const d of spreadDirections(24)) {
      const long = rand(0.42, 0.74), g = new THREE.ConeGeometry(0.135, long, 6, 3, true);
      g.translate(0, long / 2, 0);
      parts.push({ geometry: g, tagFn: (x, y, z) => clamp((Math.hypot(x, y, z) - 0.55) / 0.55, 0, 1),
        matrix: new THREE.Matrix4().compose(d.clone().multiplyScalar(0.48), new THREE.Quaternion().setFromUnitVectors(UP, d), new THREE.Vector3(1, 1, 1)) });
    }
    return mergeParts(parts);
  },
  /* A drill in front, thorns swept back behind it. Points along +z. */
  borer() {
    const drill = new THREE.CylinderGeometry(0.02, 0.86, 2.0, 22, 26, true);
    drill.rotateX(Math.PI / 2); drill.translate(0, 0, 1.25);
    const p = drill.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(y, x);
      const k = 1 + 0.30 * Math.sin(a * 2 + z * 8.5);
      p.setXYZ(i, x * k, y * k, z);
    }
    drill.computeVertexNormals();
    const body = new THREE.SphereGeometry(1.0, 22, 16); body.scale(1, 1, 0.86);
    const parts = [
      { geometry: drill, tagFn: (x, y, z) => clamp((z - 0.3) / 2.6, 0, 1) * 0.55 },
      { geometry: body, tag: 0 }
    ];
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 9; i++) {
      const a = (i + ring * 0.5) / 9 * TAU, back = [0.15, -0.35, -0.75][ring];
      const d = new THREE.Vector3(Math.cos(a), Math.sin(a), back).normalize();
      const swept = d.clone().add(new THREE.Vector3(0, 0, -0.9)).normalize();
      const long = [1.0, 1.15, 0.85][ring], g = new THREE.ConeGeometry(0.17, long, 6, 3, true); g.translate(0, long / 2, 0);
      parts.push({ geometry: g, tagFn: (x, y, z) => clamp((Math.hypot(x, y, z * 1.1) - 0.95) / 0.95, 0, 1),
        matrix: new THREE.Matrix4().compose(new THREE.Vector3(d.x * 0.86, d.y * 0.86, d.z * 0.74), new THREE.Quaternion().setFromUnitVectors(UP, swept), new THREE.Vector3(1, 1, 1)) });
    }
    return mergeParts(parts);
  },
  /* A small body with eight long bent legs and a thread gland. */
  weaver() {
    const body = new THREE.SphereGeometry(0.5, 18, 13); body.scale(1, 1, 1.25);
    const gland = new THREE.SphereGeometry(0.30, 14, 10); gland.translate(0, 0, -0.72);
    const parts = [{ geometry: body, tag: 0 }, { geometry: gland, tag: 0.05 }];
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) / 8 * TAU, c = Math.cos(a), s = Math.sin(a), z = i % 2 ? 0.28 : -0.12;
      const leg = taperedTube([new THREE.Vector3(c * 0.38, s * 0.38, z), new THREE.Vector3(c * 1.0, s * 1.0, z + 0.55),
        new THREE.Vector3(c * 1.55, s * 1.55, z + 0.15), new THREE.Vector3(c * 1.75, s * 1.75, z - 0.75)], 16, 6, t => 0.095 * (1 - t * 0.86));
      parts.push({ geometry: leg, tagFn: (x, y) => clamp((Math.hypot(x, y) - 0.42) / 1.3, 0, 1) });
    }
    return mergeParts(parts);
  },
  /* An awake platelet: a lumpy disc with thick arms and short thorns. */
  clumper() {
    const body = new THREE.SphereGeometry(0.62, 20, 14);
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) {
      V1.fromBufferAttribute(p, i);
      const k = 1 + 0.13 * Math.sin(V1.x * 9) * Math.sin(V1.y * 8 + 1) + 0.09 * Math.sin(V1.z * 13);
      p.setXYZ(i, V1.x * k, V1.y * k, V1.z * k * 0.72);
    }
    body.computeVertexNormals();
    const parts = [{ geometry: body, tag: 0.08 }];
    const dirs = spreadDirections(11);
    dirs.forEach((d, i) => {
      d.z *= 0.6; d.normalize();
      const side = new THREE.Vector3().crossVectors(d, i % 2 ? UP : FORWARD).normalize().multiplyScalar(0.18);
      parts.push({ geometry: taperedTube([d.clone().multiplyScalar(0.4), d.clone().multiplyScalar(0.78).add(side), d.clone().multiplyScalar(1.14)], 8, 6, t => 0.155 * (1 - t) ** 0.7 + 0.012),
        tagFn: (x, y, z) => clamp((Math.hypot(x, y, z) - 0.6) / 0.6, 0, 1) });
    });
    return mergeParts(parts);
  }
};

/* The colours of a body: dark skin, a glowing edge and embers inside. */
export function devilMaterial(body, rim, ember, sway) {
  return arteryMaterial(GLSL.devilVertex, GLSL.devilFragment, {
    uBody: { value: new THREE.Color(body) }, uRim: { value: new THREE.Color(rim) }, uEmber: { value: new THREE.Color(ember) }, uSway: { value: sway }
  });
}
/* Room for many bodies in one draw call. aState holds a hit flash, a charge and a random number for each. */
export function crowd(geometry, material, max, parent) {
  const state = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aState", state);
  const mesh = new THREE.InstancedMesh(geometry, material, max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; mesh.count = 0; parent.add(mesh);
  return { mesh, state, max };
}

const PLACE = new THREE.Vector3(), SIZE = new THREE.Vector3();
const LOOKS = {
  rusher:  { max: 80, size: 0.95, material: [0x120718, 0x8a3cff, 0xff1a22, 0.05] },
  borer:   { max: 14, size: 1.05, material: [0x140a10, 0x9a46ff, 0xff5a10, 0.03] },
  weaver:  { max: 18, size: 0.92, material: [0x0d0a1c, 0x5b6bff, 0xe01060, 0.10] },
  clumper: { max: 40, size: 0.95, material: [0x1c0f26, 0xc060ff, 0x9a1048, 0.05] }
};

export class Devils {
  constructor(game, scene) {
    this.game = game; this.groups = {};
    for (const type in LOOKS) this.groups[type] = crowd(DevilShapes[type](), devilMaterial(...LOOKS[type].material), LOOKS[type].max, scene);
  }

  get list() { return this.game.round.cells.list; }
  clear() { this.game.round.cells.clear(); for (const k in this.groups) this.groups[k].mesh.count = 0; }
  flash(id) { const d = this.list.find(d => d.id === id); if (d && d.look) d.look.flash = 1; }

  /* The cutscenes move the cells a little too. */
  update(dt) {
    if (this.game.online) for (const d of this.list) { d.pos.addScaledVector(d.vel, dt); d.vel.multiplyScalar(Math.exp(-1.6 * dt)); }
    else this.game.round.cells.update(dt);
    this.draw(dt);
  }
  throwBack(d, dir, speed, stun) {
    if (!this.game.online) this.game.round.cells.throwBack(d, dir, speed, stun);
    else d.vel.copy(dir).multiplyScalar(speed);
  }

  /* How fast a cell rolls shows what it is doing. */
  rolling(d) {
    if (d.stun > 0) return 9;
    if (d.state === "bite") return d.type === "borer" ? 11 : 1.5;
    if (d.state === "aim") return 12;
    return { rusher: 3, borer: 5, weaver: d.state === "spin" ? 2 : 0.6, clumper: d.state === "stick" ? 0 : 1.5 }[d.type];
  }

  draw(dt) {
    const n = {}, fx = this.game.fx;
    for (const k in this.groups) n[k] = 0;
    for (const d of this.list) {
      const look = d.look || (d.look = { size: 0, flash: 0, roll: rand(0, TAU), speed: rand(-2, 2) }), g = this.groups[d.type], i = n[d.type]++;
      if (i >= g.max) continue;
      look.size = damp(look.size, 1, 5, dt); look.flash = damp(look.flash, 0, 12, dt);
      look.speed = damp(look.speed, this.rolling(d), 5, dt); look.roll += look.speed * dt;
      PLACE.copy(d.pos);
      if (d.state === "bite") {
        const t = this.game.clockTime;
        PLACE.x += Math.sin(t * 31 + d.seed * 9) * 0.06; PLACE.y += Math.cos(t * 27 + d.seed * 5) * 0.06;
        if (Math.random() < dt * (d.type === "borer" ? 16 : 5)) fx.sparks(d.pos, { count: 2, speed: 5, size: 0.16, life: 0.7, color: [1, 0.72, 0.15] });
      }
      Q1.setFromUnitVectors(FORWARD, d.face).multiply(Q2.setFromAxisAngle(FORWARD, look.roll));
      const base = LOOKS[d.type].size * look.size, flat = d.squash ?? 1, wide = base * (2 - flat) ** 0.6;
      M1.compose(PLACE, Q1, SIZE.set(wide, wide, base * flat));
      g.mesh.setMatrixAt(i, M1);
      const a = g.state.array;
      a[i * 3] = look.flash; a[i * 3 + 1] = d.charge; a[i * 3 + 2] = d.seed;
    }
    for (const k in this.groups) {
      const g = this.groups[k];
      g.mesh.count = Math.min(n[k], g.max);
      g.mesh.instanceMatrix.needsUpdate = true; g.state.needsUpdate = true;
    }
  }
}
