/* ------------------------------------------------------------------
   others.js
   The other players: gold Angel cells with two arms, and big dark Devil
   cells with horns and claws. A name floats above each of them.
------------------------------------------------------------------- */
import * as THREE from "three";
import { TAU, clamp, damp } from "/shared/numbers.js";
import { V1, V2, M1, Q1, UP, $, mergeParts, taperedTube, spreadDirections } from "./base.js";
import { GLSL } from "./shaders.js";
import { arteryMaterial, glowMaterial } from "./materials.js";
import { crowd, devilMaterial } from "./devils.js";

const P = (x, y, z) => new THREE.Vector3(x, y, z);

/* Both bodies look along -z, like a camera. */
function angelBody() {
  const parts = [], skin = new THREE.SphereGeometry(0.74, 30, 22); skin.scale(1, 1, 1.12);
  const a = skin.attributes.position;
  for (let i = 0; i < a.count; i++) {                         // a soft, living surface
    const x = a.getX(i), y = a.getY(i), z = a.getZ(i), k = 1 + 0.05 * Math.sin(x * 7 + 1) * Math.sin(y * 6) + 0.04 * Math.sin(z * 8);
    a.setXYZ(i, x * k, y * k, z * k);
  }
  skin.computeVertexNormals();
  parts.push({ geometry: skin, tag: 0.20 });
  parts.push({ geometry: new THREE.SphereGeometry(0.34, 18, 14), tag: 0.90 });                 // the bright core
  for (const s of [1, -1]) {
    parts.push({ geometry: taperedTube([P(s * 0.56, -0.18, -0.20), P(s * 0.86, -0.34, -0.62), P(s * 0.72, -0.26, -1.10), P(s * 0.44, -0.12, -1.46)], 26, 10, t => 0.135 * (1 - t) ** 0.8 + 0.028),
      tagFn: (x, y, z) => 0.30 + 0.66 * clamp((-z - 0.2) / 1.26, 0, 1) });
    const tip = new THREE.SphereGeometry(0.066, 12, 10); tip.translate(s * 0.44, -0.12, -1.48); parts.push({ geometry: tip, tag: 1 });
  }
  /* Six feelers stream behind it. */
  for (let i = 0; i < 6; i++) {
    const w = i / 6 * TAU + 0.3, c = Math.cos(w), s = Math.sin(w);
    parts.push({ geometry: taperedTube([P(c * 0.40, s * 0.40, 0.55), P(c * 0.62, s * 0.62, 1.00), P(c * 0.50, s * 0.50 + 0.06, 1.50), P(c * 0.62, s * 0.62 - 0.05, 2.0)], 18, 7, t => 0.075 * (1 - t) + 0.008),
      tagFn: (x, y, z) => 0.36 + 0.50 * clamp((z - 0.5) / 1.5, 0, 1) });
  }
  return mergeParts(parts);
}

function devilBody() {
  const body = new THREE.SphereGeometry(0.86, 26, 18); body.scale(1.06, 0.94, 1.05);
  /* Dark skin with glowing cracks, and two eyes. */
  const cracks = (x, y, z) => { const n = Math.sin(x * 6.3 + Math.sin(y * 5.1) * 1.4) * Math.sin(y * 6.9 + Math.sin(z * 4.7) * 1.6) * Math.sin(z * 5.7 + x * 3.1); return 0.56 - 0.50 * clamp(1 - Math.abs(n) * 9, 0, 1); };
  const parts = [{ geometry: body, tagFn: cracks }];
  for (const s of [1, -1]) {
    const eye = new THREE.SphereGeometry(0.17, 14, 10); eye.scale(1.25, 0.62, 0.6);
    parts.push({ geometry: eye, tag: 0, matrix: new THREE.Matrix4().compose(P(s * 0.36, 0.20, -0.80), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, s * 0.45)), P(1, 1, 1)) });
  }
  const horn = (from, mid, tip, thick) => parts.push({ geometry: taperedTube([from, mid, tip], 14, 8, t => thick * (1 - t) ** 0.85 + 0.004), tagFn: (x, y, z) => 0.38 + 0.62 * clamp((Math.hypot(x, y, z) - 0.80) / 0.9, 0, 1) });
  for (const d of spreadDirections(34)) {                      // thorns, swept back
    if (d.z < -0.45) continue;
    const far = d.clone().multiplyScalar(1.38).add(P(0, 0, 0.42));
    horn(d.clone().multiplyScalar(0.74), d.clone().multiplyScalar(1.12).add(P(0, 0, 0.12)), far, 0.125);
  }
  for (const s of [1, -1]) {
    horn(P(s * 0.42, 0.58, -0.10), P(s * 0.92, 1.18, 0.05), P(s * 0.70, 1.72, -0.42), 0.21);                       // two long horns
    const arm = [P(s * 0.66, -0.26, -0.20), P(s * 1.20, -0.42, -0.70), P(s * 0.92, -0.32, -1.34), P(s * 0.58, -0.22, -1.62)];
    parts.push({ geometry: taperedTube(arm, 24, 9, t => 0.185 * (1 - t) ** 0.7 + 0.055), tagFn: (x, y, z) => 0.46 + 0.10 * Math.sin(x * 21 + z * 17) * Math.sin(y * 19) });
    for (const [dx, dy] of [[-0.08, 0.10], [0.09, 0.05], [-0.02, -0.11]])
      parts.push({ geometry: taperedTube([P(s * (0.58 + dx), -0.22 + dy, -1.60), P(s * (0.60 + dx * 1.7), -0.20 + dy * 1.6, -1.92), P(s * (0.36 + dx), -0.20 + dy * 0.6, -2.24)], 10, 6, t => 0.062 * (1 - t) + 0.003), tagFn: (x, y, z) => clamp((-z - 1.55) / 0.7, 0, 1) });
    /* Fangs around the mouth in front. */
    for (const y of [0.24, -0.02, -0.28]) horn(P(s * 0.34, y, -0.72), P(s * 0.42, y * 1.1, -1.02), P(s * 0.12, y * 0.7, -1.26), 0.085);
  }
  return mergeParts(parts);
}

export class Others {
  constructor(game, scene) {
    this.game = game;
    const body = angelBody(), aura = new THREE.SphereGeometry(1.15, 24, 16);
    this.angels = [0, 1, 2].map(() => {
      const group = new THREE.Group(), skin = new THREE.Mesh(body, arteryMaterial(GLSL.objectVertex, GLSL.angelFragment, { uPower: { value: 0 } }, { transparent: true, depthWrite: false }));
      const light = new THREE.Mesh(aura, glowMaterial(0xffa838, "a = pow(1.0 - edge, 3.5) * 0.10;"));
      skin.renderOrder = 6; light.renderOrder = 5;
      group.add(skin, light); group.traverse(o => { o.frustumCulled = false; }); group.visible = false; scene.add(group);
      return { group, skin, light };
    });
    this.devils = crowd(devilBody(), devilMaterial(0x22102f, 0x7434d8, 0xff2c14, 0.04), 3, scene);
    this.tags = Array.from({ length: 5 }, () => { const e = document.createElement("div"); e.className = "tag"; e.innerHTML = "<b></b><i><u></u></i>"; e.hidden = true; $("tags").append(e); return { e, name: e.firstChild, bar: e.querySelector("u"), last: "" }; });
  }

  hide() { this.angels.forEach(a => { a.group.visible = false; }); this.devils.mesh.count = 0; this.tags.forEach(t => { t.e.hidden = true; }); }
  look(p) { return p.look || (p.look = { size: 0, flash: 0, power: 0, lunge: 0, time: Math.random() * 9 }); }

  draw(dt) {
    const g = this.game, me = g.me;
    let a = 0, d = 0, t = 0;
    for (const p of g.round.players) {
      if (p === me) continue;
      const k = this.look(p);
      k.size = damp(k.size, p.alive ? 1 : 0, p.alive ? 6 : 9, dt); k.flash = damp(k.flash, 0, 10, dt); k.power = damp(k.power, 0, 7, dt); k.lunge = damp(k.lunge, 0, 9, dt); k.time += dt;
      /* A new player blinks a little while nothing can hurt them. */
      const size = k.size * (p.safe > 0.6 || p.away ? 0.82 + 0.18 * Math.sin(k.time * 16) : 1);
      V1.copy(p.pos).addScaledVector(p.forward, k.lunge * 0.9 - 0.25);
      V1.y += Math.sin(k.time * 1.7) * 0.06;
      Q1.setFromRotationMatrix(M1.makeBasis(p.right, p.upward, V2.copy(p.forward).multiplyScalar(-1)));
      if (p.side === "angel") {
        const s = this.angels[a++]; if (!s) continue;
        s.group.visible = size > 0.02; s.group.position.copy(V1); s.group.quaternion.copy(Q1); s.group.scale.setScalar(Math.max(0.001, size));
        s.skin.material.uniforms.uPower.value = Math.min(1.3, k.power * 0.7 + k.flash);
      } else {
        const i = d++; if (i >= 3) continue;
        this.devils.mesh.setMatrixAt(i, M1.compose(V1, Q1, V2.setScalar(Math.max(0.001, size * 1.05))));
        const s = this.devils.state.array; s[i * 3] = k.flash * 0.25; s[i * 3 + 1] = Math.min(1, k.power + (p.drill ? 0.6 : 0)); s[i * 3 + 2] = 0.21 + i * 0.3;
      }
      this.tag(this.tags[t++], p, me);
    }
    for (; a < 3; a++) this.angels[a].group.visible = false;
    for (; t < 5; t++) this.tags[t].e.hidden = true;
    this.devils.mesh.count = d; this.devils.mesh.instanceMatrix.needsUpdate = true; this.devils.state.needsUpdate = true;
  }

  /* Teammates always show their name. Enemies only when they are near and in front of you. */
  tag(tag, p, me) {
    const friend = p.side === me.side;
    V1.copy(p.pos); V1.y += 1.9;
    const far = V1.distanceTo(this.game.camera.position);
    V1.project(this.game.camera);
    const show = p.alive && this.game.showNames && V1.z < 1 && Math.abs(V1.x) < 1.05 && Math.abs(V1.y) < 1.05 && (friend || far < 26);
    if (tag.e.hidden === show) tag.e.hidden = !show;
    if (!show) return;
    const text = p.name + "|" + p.side;
    if (tag.last !== text) { tag.last = text; tag.name.textContent = p.name; tag.e.className = "tag " + p.side; }
    tag.bar.style.width = Math.max(0, Math.round(p.health)) + "%";
    tag.e.style.transform = `translate(-50%, -100%) translate(${((V1.x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - V1.y) / 2 * innerHeight).toFixed(1)}px) scale(${clamp(16 / far, 0.62, 1).toFixed(2)})`;
    tag.e.style.opacity = friend ? 0.95 : clamp((26 - far) / 6, 0, 0.9).toFixed(2);
  }
}
