/* ------------------------------------------------------------------
   people.js
   Small clay-like people and the furniture around them, built from
   simple shapes. The cutscenes in story.js use them as actors.
------------------------------------------------------------------- */
import * as THREE from "three";
import { TAU, clamp, smooth } from "/shared/numbers.js";
import { V1 } from "./base.js";

/* One material per colour, shared by everything that uses it. */
export const Paint = {
  store: {},
  get(color, rough = 0.82, extra) {
    const key = color + "|" + rough + "|" + JSON.stringify(extra || {});
    return this.store[key] || (this.store[key] = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: 0 }, extra)));
  },
  glow(color, power = 1) { return this.get(color, 1, { emissive: color, emissiveIntensity: power }); }
};

/* Shapes of the same size are built once and shared. It makes loading faster. */
export const Mold = {
  store: {},
  get(name, sizes, make) {
    const key = name + sizes.map(v => v.toFixed(4)).join();
    return this.store[key] || (this.store[key] = make(...sizes));
  }
};

export function solid(geometry, material, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
export const box = (w, h, d, color, x, y, z, parent, rough) => solid(Mold.get("box", [w, h, d, Math.min(w, h, d) * 0.16], roundedBox), Paint.get(color, rough), x, y, z, parent);
export const tinyBall = r => new THREE.SphereGeometry(r, 14, 10), smallBall = r => new THREE.SphereGeometry(r, 20, 14), bigBall = r => new THREE.SphereGeometry(r, 26, 18);
export const ball = (r, color, x, y, z, parent, sx = 1, sy = 1, sz = 1) => { const m = solid(Mold.get("ball", [r], r < 0.03 ? tinyBall : r < 0.06 ? smallBall : bigBall), Paint.get(color), x, y, z, parent); m.scale.set(sx, sy, sz); return m; };
export const rod = (r1, r2, h, color, x, y, z, parent, rough) => solid(Mold.get("rod", [r1, r2, h], (a, b, c) => new THREE.CylinderGeometry(a, b, c, 22)), Paint.get(color, rough), x, y, z, parent);

/* A thin round stick from a to b. */
export function stick(a, b, r, material, parent) {
  const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r, r, d.length(), 8);
  const m = solid(g, material, 0, 0, 0, parent);
  m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

/* A box with soft edges, so light catches them. */
export function roundedBox(w, h, d, r) {
  const g = new THREE.BoxGeometry(w, h, d, 6, 6, 6), p = g.attributes.position, n = g.attributes.normal;
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    /* Push the inner grid lines out to the edges, then round the corners. */
    const sx = p.getX(i) / (w / 2), sy = p.getY(i) / (h / 2), sz = p.getZ(i) / (d / 2);
    const px = Math.sign(sx) * Math.min(1, Math.abs(sx) * 1.5) * hx + clamp((Math.abs(sx) - 0.66) * 3, 0, 1) * Math.sign(sx) * r;
    const py = Math.sign(sy) * Math.min(1, Math.abs(sy) * 1.5) * hy + clamp((Math.abs(sy) - 0.66) * 3, 0, 1) * Math.sign(sy) * r;
    const pz = Math.sign(sz) * Math.min(1, Math.abs(sz) * 1.5) * hz + clamp((Math.abs(sz) - 0.66) * 3, 0, 1) * Math.sign(sz) * r;
    const cx = clamp(px, -hx, hx), cy = clamp(py, -hy, hy), cz = clamp(pz, -hz, hz);
    V1.set(px - cx, py - cy, pz - cz);
    if (V1.lengthSq() < 1e-9) V1.set(n.getX(i), n.getY(i), n.getZ(i));
    V1.normalize();
    p.setXYZ(i, cx + V1.x * r, cy + V1.y * r, cz + V1.z * r); n.setXYZ(i, V1.x, V1.y, V1.z);
  }
  return g;
}

/* A picture drawn with canvas, used for the banner, clock and signs. */
export function drawnTexture(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export const Shapes = {
  head: null, torso: null,
  headShape() {
    if (this.head) return this.head;
    const g = new THREE.SphereGeometry(1, 40, 30), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const low = y < 0 ? y * y : 0;
      x *= 0.88 * (1 - 0.20 * low); z *= 0.94 * (1 - 0.10 * low);
      if (y < 0.25 && z > 0) z += 0.03 * (0.25 - y);                      // chin forward
      p.setXYZ(i, x, y * 1.07, z);
    }
    g.computeVertexNormals();
    return this.head = g;
  },
  torsoShape(belly) {
    const pts = [[0.001, -0.03], [0.120, -0.025], [0.158, 0.03], [0.160 + belly * 0.4, 0.12], [0.150 + belly, 0.22], [0.158 + belly * 0.4, 0.33], [0.176, 0.42], [0.166, 0.485], [0.110, 0.535], [0.058, 0.56], [0.001, 0.565]]
      .map(p => new THREE.Vector2(p[0], p[1]));
    const curve = new THREE.SplineCurve(pts), g = new THREE.LatheGeometry(curve.getPoints(30), 32);
    g.scale(1, 1, 0.70);
    g.computeVertexNormals();
    return g;
  }
};

/* ------------------------------------------------------------------
   makePerson(options) returns a group with joints you can turn:
   p.torso, p.head, p.armL/R, p.elbowL/R, p.legL/R, p.kneeL/R
   They face +z. Their left hand is on the +x side.
------------------------------------------------------------------- */
export function makePerson(o) {
  const skin = o.skin || 0xb97a56, top = o.top || 0x547a9c, pants = o.pants || 0x3a3f4e;
  const p = new THREE.Group(), joint = (x, y, z, parent) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  p.hips = joint(0, 0.90, 0, p);
  p.torso = joint(0, 0, 0, p.hips);
  solid(Mold.get("torso", [o.belly || 0], Shapes.torsoShape), Paint.get(top, 0.92), 0, 0, 0, p.torso);
  ball(0.150, pants, 0, -0.03, 0, p.hips, 1.03, 0.62, 0.74);
  rod(0.046, 0.055, 0.10, skin, 0, 0.585, 0.004, p.torso);
  if (o.collar) { const c = solid(new THREE.TorusGeometry(0.066, 0.020, 10, 26), Paint.get(o.collar, 0.9), 0, 0.553, 0.006, p.torso); c.rotation.x = Math.PI / 2; c.scale.y = 0.86; }
  if (o.open) {                                                              // an open cardigan over a shirt
    const s = solid(Mold.get("torso", [o.belly || 0], Shapes.torsoShape), Paint.get(o.open, 0.9), 0, 0, 0.012, p.torso); s.scale.set(0.46, 0.985, 1.0);
    for (let i = 0; i < 3; i++) ball(0.009, 0xe8dcc4, 0.052, 0.12 + i * 0.11, 0.118 + (o.belly || 0) * 0.5 - i * 0.004, p.torso);
  }

  /* Head and face */
  p.head = joint(0, 0.625, 0.005, p.torso);
  const R = o.headSize || 0.142, face = joint(0, R * 0.98, 0.012, p.head);
  p.face = face;
  const skull = solid(Shapes.headShape(), Paint.get(skin, 0.78), 0, 0, 0, face); skull.scale.setScalar(R);
  const at = (x, y, out = 0) => {                                            // a point on the front of the face
    const xx = x / 0.88, yy = y / 1.07, z = Math.sqrt(Math.max(0, 1 - xx * xx - yy * yy)) * 0.94;
    return new THREE.Vector3(x * R, y * R, (z + out) * R);
  };
  const dark = 0x1d1410;
  p.eyes = [-1, 1].map(s => {
    const e = joint(0, 0, 0, face); e.position.copy(at(s * 0.31, 0.06, -0.03));
    ball(R * 0.085, dark, 0, 0, 0, e, 1, 1.28, 0.6); ball(R * 0.026, 0xffffff, R * 0.028, R * 0.045, R * 0.045, e);
    return e;
  });
  p.brows = [-1, 1].map(s => {
    const b = solid(new THREE.CapsuleGeometry(R * 0.034 * (o.browSize || 1), R * 0.20, 4, 10), Paint.get(o.brow || o.hair || dark, 0.95), 0, 0, 0, face);
    b.position.copy(at(s * 0.32, 0.31, 0.03)); b.rotation.z = Math.PI / 2 + s * (o.browTilt || -0.12); b.userData.side = s;
    return b;
  });
  const nose = ball(R * 0.115 * (o.nose || 1), skin, 0, 0, 0, face, 0.95, 1.0, 1.1); nose.position.copy(at(0, -0.13, 0.05));
  [-1, 1].forEach(s => ball(R * 0.17, skin, s * R * 0.89, -R * 0.02, -R * 0.02, face, 0.42, 1, 0.72));
  p.setMouth = smile => {
    if (p.mouth) { face.remove(p.mouth); p.mouth.geometry.dispose(); }
    const pts = []; for (let i = -4; i <= 4; i++) { const x = i / 4 * (0.20 + 0.05 * Math.abs(smile)); pts.push(at(x, -0.44 + smile * 0.11 * ((i / 4) ** 2 - 0.4), 0.012)); }
    p.mouth = solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, R * 0.024, 7), Paint.get(0x6b2a22, 0.9), 0, 0, 0, face);
    p.mouth.castShadow = false;
  };
  p.setMouth(o.smile ?? 0.6);

  /* Hair */
  const hair = o.hair !== undefined ? Paint.get(o.hair, 0.96) : null, cap = (t0, t1, k, phi0 = 0, phi = TAU) => {
    const h = solid(Mold.get("hair", [phi0, phi, t0, t1], (...a) => new THREE.SphereGeometry(1, 34, 20, ...a)), hair, 0, 0, 0, face); h.scale.set(R * 0.93 * k, R * 1.10 * k, R * 0.99 * k); return h;
  };
  if (o.style === "old") {                                                   // bald on top, white around the sides
    const h = solid(new THREE.SphereGeometry(1, 34, 14, 0, Math.PI, Math.PI * 0.30, Math.PI * 0.34), hair, 0, 0, 0, face); h.scale.set(R * 0.97, R * 1.10, R * 1.04); h.rotation.y = Math.PI;
    [-1, 1].forEach(s => { ball(R * 0.20, o.hair, s * R * 0.80, R * 0.30, -R * 0.10, face, 0.62, 1.1, 1.2); ball(R * 0.17, o.hair, s * R * 0.78, R * 0.04, -R * 0.30, face, 0.6, 1.1, 1); });
    [-0.34, -0.1, 0.16, 0.38].forEach((x, i) => { const c = ball(R * 0.13, o.hair, x * R, R * (0.98 - 0.12 * Math.abs(x) * 2), -R * (0.10 + 0.05 * (i % 2)), face, 1.25, 0.45, 1.3); c.castShadow = false; });
    if (o.moustache) [-1, 1].forEach(s => { const m = ball(R * 0.13, o.hair, 0, 0, 0, face, 1.35, 0.55, 0.7); m.position.copy(at(s * 0.12, -0.29, 0.03)); m.rotation.z = -s * 0.32; });
    [-0.05, 0.07].forEach(d => { const pts = [-3, -2, -1, 0, 1, 2, 3].map(i => at(i * 0.09, 0.53 + d * 1.5 + 0.012 * Math.cos(i), 0.006)); const w = solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, R * 0.011, 5), Paint.get(new THREE.Color(skin).multiplyScalar(0.72).getHex(), 0.95), 0, 0, 0, face); w.castShadow = false; });
  } else if (o.style === "bun" || o.style === "long") {
    cap(0, Math.PI * 0.40, 1.07); const back = cap(Math.PI * 0.2, Math.PI * 0.42, 1.08, Math.PI * 1.10, Math.PI * 0.80); back.castShadow = false; ball(R * 0.62, o.hair, 0, -R * 0.12, -R * 0.52, face, 1.12, 1.0, 0.72);
    [-1, 1].forEach(s => ball(R * 0.34, o.hair, s * R * 0.66, R * 0.34, R * 0.34, face, 0.55, 1.15, 0.9));
    if (o.style === "bun") ball(R * 0.42, o.hair, 0, R * 0.92, -R * 0.62, face);
    else ball(R * 0.80, o.hair, 0, -R * 0.42, -R * 0.52, face, 1.05, 1.35, 0.55);
  } else if (o.style === "short") {
    cap(0, Math.PI * 0.37, 1.07); cap(Math.PI * 0.22, Math.PI * 0.34, 1.07, Math.PI * 1.12, Math.PI * 0.76); ball(R * 0.60, o.hair, 0, R * 0.02, -R * 0.50, face, 1.15, 1.0, 0.76);
    [-1, 1].forEach(s => ball(R * 0.22, o.hair, s * R * 0.80, R * 0.32, R * 0.10, face, 0.45, 1.2, 1.1));
  } else if (o.style === "kid") {
    cap(0, Math.PI * 0.385, 1.08); cap(Math.PI * 0.2, Math.PI * 0.40, 1.08, Math.PI * 1.10, Math.PI * 0.80); ball(R * 0.62, o.hair, 0, -R * 0.08, -R * 0.50, face, 1.14, 1.0, 0.76);
    [-1, 1].forEach(s => ball(R * 0.24, o.hair, s * R * 0.80, R * 0.30, R * 0.12, face, 0.42, 1.1, 1.1));
    for (let i = -3; i <= 3; i++) { const b = ball(R * 0.215, o.hair, 0, 0, 0, face, 1, 0.92, 0.62); b.position.copy(at(i * 0.19, 0.545 - 0.028 * Math.abs(i), 0.04)); b.rotation.z = i * 0.16; b.castShadow = false; }
    const tuft = ball(R * 0.13, o.hair, R * 0.08, R * 1.15, -R * 0.1, face, 0.6, 1.3, 0.6); tuft.rotation.z = -0.4;
  } else if (o.style === "surgeon") {
    const c = solid(new THREE.SphereGeometry(1, 34, 18, 0, TAU, 0, Math.PI * 0.385), Paint.get(0x4aa39c, 0.9), 0, R * 0.02, -R * 0.02, face); c.scale.set(R * 0.965, R * 1.17, R * 1.02); c.rotation.x = -0.12;
    const band = solid(new THREE.TorusGeometry(R * 0.885, R * 0.045, 8, 40), Paint.get(0x3c8f89, 0.9), 0, R * 0.425, -R * 0.075, face); band.rotation.x = Math.PI / 2 - 0.12; band.scale.y = 1.06;
    [-1, 1].forEach(s => ball(R * 0.17, o.hair, s * R * 0.80, R * 0.20, -R * 0.02, face, 0.40, 1.25, 1.1));
  }
  if (o.glasses) {
    const metal = Paint.get(o.glasses, 0.4, { metalness: 0.5 });
    [-1, 1].forEach(s => {
      const t = solid(new THREE.TorusGeometry(R * 0.215, R * 0.021, 8, 28), metal, 0, 0, 0, face); t.position.copy(at(s * 0.32, 0.05, 0.10)); t.rotation.y = s * 0.20; t.castShadow = false;
      stick(new THREE.Vector3(s * R * 0.545, R * 0.09, R * 0.86), new THREE.Vector3(s * R * 0.90, R * 0.09, 0), R * 0.017, metal, face).castShadow = false;
    });
    const b = solid(new THREE.CylinderGeometry(R * 0.018, R * 0.018, R * 0.20, 6), metal, 0, 0, 0, face); b.position.copy(at(0, 0.08, 0.13)); b.rotation.z = Math.PI / 2;
  }

  /* Arms */
  const limb = (r1, r2, len, color, parent) => { const g = Mold.get("limb", [r1, r2, len], (a, b, c) => new THREE.CylinderGeometry(a, b, c, 18, 1).translate(0, -c / 2, 0)); solid(g, Paint.get(color, 0.9), 0, 0, 0, parent); };
  for (const [key, s] of [["L", 1], ["R", -1]]) {
    const a = p["arm" + key] = joint(s * 0.168, 0.470, 0, p.torso);
    ball(0.060, top, 0, 0, 0, a); limb(0.055, 0.044, 0.235, top, a);
    const e = p["elbow" + key] = joint(0, -0.235, 0, a);
    ball(0.0445, o.sleeves === "short" ? skin : top, 0, 0, 0, e); limb(0.0435, 0.033, 0.205, o.sleeves === "short" ? skin : top, e);
    const h = p["hand" + key] = joint(0, -0.222, 0, e);
    ball(0.041, skin, 0, -0.018, 0.004, h, 0.72, 1.18, 1); ball(0.017, skin, -s * 0.004, -0.008, 0.038, h, 0.9, 1.5, 0.9);
    a.rotation.z = s * 0.10;
  }
  /* Legs */
  for (const [key, s] of [["L", 1], ["R", -1]]) {
    const l = p["leg" + key] = joint(s * 0.078, -0.04, 0, p.hips);
    ball(0.078, pants, 0, 0, 0, l); limb(0.077, 0.058, 0.40, pants, l);
    const k = p["knee" + key] = joint(0, -0.40, 0, l);
    ball(0.059, pants, 0, 0, 0, k); limb(0.058, 0.044, 0.385, pants, k);
    const f = p["foot" + key] = joint(0, -0.41, 0.03, k);
    ball(0.062, o.shoes || 0x2b2422, 0, 0, 0.025, f, 0.78, 0.58, 1.5);
  }
  if (o.scope) {                                                             // stethoscope
    const dark2 = Paint.get(0x23303a, 0.5), Vv = (x, y, z) => new THREE.Vector3(x, y, z);
    solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([Vv(-0.075, 0.33, 0.128), Vv(-0.088, 0.47, 0.105), Vv(-0.066, 0.565, 0.0), Vv(0, 0.585, -0.066), Vv(0.066, 0.565, 0.0), Vv(0.088, 0.47, 0.105), Vv(0.070, 0.30, 0.130), Vv(0.055, 0.22, 0.128)]), 40, 0.0075, 8), dark2, 0, 0, 0, p.torso);
    const d = rod(0.021, 0.021, 0.012, 0xc6ccd0, 0.055, 0.20, 0.130, p.torso, 0.3); d.rotation.x = Math.PI / 2;
  }
  /* Small face parts would throw streaky shadows. */
  [...p.eyes, ...p.brows, nose].forEach(x => x.traverse(m => { m.castShadow = false; }));
  if (o.scale) p.scale.setScalar(o.scale);

  p.sit = height => { p.hips.position.y = height; p.legL.rotation.x = p.legR.rotation.x = -1.50; p.kneeL.rotation.x = p.kneeR.rotation.x = 1.46; };
  p.stand = () => { p.hips.position.y = 0.90; p.legL.rotation.x = p.legR.rotation.x = p.kneeL.rotation.x = p.kneeR.rotation.x = 0; };
  p.closeEyes = v => p.eyes.forEach(e => { e.scale.y = v ? 0.16 : 1; });
  p.browAngle = v => p.brows.forEach(b => { b.rotation.z = Math.PI / 2 - b.userData.side * v; });   // positive looks worried
  return p;
}

/* The cast. The same person can be made for several scenes. */
export const Cast = {
  zandrew: extra => makePerson(Object.assign({ skin: 0xcb9168, hair: 0xeae6df, style: "old", moustache: true, glasses: 0x5b4a38, top: 0x7b3f34, open: 0xe5dccb, collar: 0xe5dccb, pants: 0x55504a, shoes: 0x6b4a34, browSize: 1.35, nose: 1.25, belly: 0.012, smile: 0.35 }, extra)),
  patient: () => Cast.zandrew({ top: 0xa9cbd3, open: undefined, collar: 0x8fb8c2, pants: 0xa9cbd3, shoes: 0xe9eef0, smile: 0.1 }),
  daughter: () => makePerson({ skin: 0xcf946b, hair: 0x33211a, style: "bun", top: 0xc9853c, pants: 0x3f4c63, shoes: 0x7a4335 }),
  son: () => makePerson({ skin: 0xc0845c, hair: 0x2a1d18, style: "short", top: 0x4c6f58, pants: 0x4a4038 }),
  child: () => makePerson({ skin: 0xd59a72, hair: 0x241813, style: "kid", top: 0xf0b53a, pants: 0x3d6b94, shoes: 0xd9d4c8, scale: 0.70, headSize: 0.178, smile: 0.9, sleeves: "short" }),
  doctor: () => makePerson({ skin: 0xb77d58, hair: 0x2a1c16, style: "surgeon", top: 0x4aa39c, pants: 0x4aa39c, collar: 0x3c8f89, sleeves: "short", smile: -0.25, browTilt: -0.05, scope: true }),
  nurse: () => makePerson({ skin: 0xd8a27c, hair: 0x4a2c1d, style: "bun", top: 0x7fb3c8, pants: 0x7fb3c8, sleeves: "short", smile: 0 }),
  medic: () => makePerson({ skin: 0xbd8560, hair: 0x1f1714, style: "short", top: 0x24405f, pants: 0x24405f, collar: 0xe25a2b, smile: -0.1 })
};

/* ---------------- things ---------------- */
export const Props = {
  clock(radius = 0.24) {
    const g = new THREE.Group();
    const face = drawnTexture(256, 256, (c, w) => {
      c.fillStyle = "#f5ecd9"; c.fillRect(0, 0, w, w); c.translate(w / 2, w / 2); c.fillStyle = "#33241c"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = "700 33px Georgia, serif";
      for (let i = 1; i <= 12; i++) { const a = i / 12 * TAU; c.fillText(String(i), Math.sin(a) * 92, -Math.cos(a) * 92 + 2); }
      for (let i = 0; i < 60; i++) { c.save(); c.rotate(i / 60 * TAU); c.fillRect(-1, -119, i % 5 ? 2 : 4, i % 5 ? 5 : 9); c.restore(); }
    });
    const rim = solid(new THREE.TorusGeometry(radius, radius * 0.11, 14, 48), Paint.get(0x6d3f24, 0.45), 0, 0, 0.02, g); rim.castShadow = false;
    const disc = solid(new THREE.CircleGeometry(radius, 48), new THREE.MeshStandardMaterial({ map: face, roughness: 0.7 }), 0, 0, 0.012, g); disc.castShadow = false;
    const hand = (w, h, color, z) => { const s = new THREE.BoxGeometry(w, h, 0.004); s.translate(0, h * 0.40, 0); const m = solid(s, Paint.get(color, 0.6), 0, 0, z, g); m.castShadow = false; return m; };
    const hour = hand(radius * 0.075, radius * 0.60, 0x2b1d16, 0.022), minute = hand(radius * 0.05, radius * 0.88, 0x2b1d16, 0.028), second = hand(radius * 0.02, radius * 0.92, 0xb53325, 0.033);
    ball(radius * 0.05, 0xb53325, 0, 0, 0.034, g).castShadow = false;
    g.set = (h, m, s = 0) => { hour.rotation.z = -((h % 12) + m / 60) / 12 * TAU; minute.rotation.z = -(m + s / 60) / 60 * TAU; second.rotation.z = -s / 60 * TAU; };
    g.set(22, 0);
    return g;
  },

  banner(width = 2.5) {
    const g = new THREE.Group(), colors = ["#c8402f", "#e8a92f", "#2f7f86"];
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-width / 2, 0, 0), new THREE.Vector3(0, -0.36, 0.05), new THREE.Vector3(width / 2, 0, 0));
    const rope = solid(new THREE.TubeGeometry(curve, 30, 0.006, 6), Paint.get(0xe9dcc4), 0, 0, 0, g); rope.castShadow = false;
    const signs = ["1", "0", "0"], n = 9;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, at = curve.getPoint(t), mid = i >= 3 && i <= 5, w = mid ? width * 0.108 : width * 0.076, h = mid ? width * 0.145 : width * 0.095, color = colors[i % 3];
      const tex = drawnTexture(192, 240, (c, W, H) => {
        c.clearRect(0, 0, W, H); c.fillStyle = color; c.beginPath(); c.moveTo(0, 0); c.lineTo(W, 0); c.lineTo(W, H * 0.80); c.lineTo(W / 2, H); c.lineTo(0, H * 0.80); c.fill();
        if (mid) { c.fillStyle = "#fff3d8"; c.font = "900 188px 'Sofia X', Impact, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(signs[i - 3], W / 2, H * 0.44); }
      });
      const f = solid(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), at.x, at.y - h / 2, at.z + 0.012, g);
      f.rotation.z = (t - 0.5) * 0.30; f.castShadow = false;
    }
    return g;
  },

  /* A two-layer cake with "100" candles that can burn. */
  cake() {
    const g = new THREE.Group();
    rod(0.24, 0.24, 0.02, 0xf2ead9, 0, 0.01, 0, g); rod(0.195, 0.20, 0.115, 0x6b3a22, 0, 0.078, 0, g); rod(0.198, 0.198, 0.022, 0xfff0dc, 0, 0.140, 0, g); rod(0.135, 0.14, 0.09, 0x6b3a22, 0, 0.195, 0, g); rod(0.139, 0.139, 0.022, 0xfff0dc, 0, 0.245, 0, g);
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; ball(0.018, i % 2 ? 0xc8402f : 0xfff0dc, Math.cos(a) * 0.187, 0.156, Math.sin(a) * 0.187, g); ball(0.021, 0xfff0dc, Math.cos(a) * 0.200, 0.030, Math.sin(a) * 0.200, g); }
    g.flames = [];
    const digit = (x, one) => {
      const wax = Paint.get(0xe8a92f, 0.5);
      if (one) { solid(new THREE.CapsuleGeometry(0.013, 0.085, 4, 12), wax, x, 0.318, 0, g); const f = solid(new THREE.CapsuleGeometry(0.010, 0.026, 4, 10), wax, x - 0.014, 0.352, 0, g); f.rotation.z = -0.9; }
      else { const o = solid(new THREE.TorusGeometry(0.030, 0.0125, 12, 30), wax, x, 0.318, 0, g); o.scale.y = 1.55; }
      rod(0.0022, 0.0022, 0.022, 0x2b1d16, x, 0.384, 0, g);
      const flame = solid(new THREE.SphereGeometry(0.012, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffd98a, toneMapped: false }), x, 0.407, 0, g); flame.scale.y = 1.9; flame.castShadow = false; flame.receiveShadow = false;
      g.flames.push(flame);
    };
    digit(-0.075, true); digit(0.0, false); digit(0.085, false);
    g.light = new THREE.PointLight(0xffa94d, 0, 3.2, 1.8); g.light.position.set(0, 0.48, 0.04); g.add(g.light);
    g.burn = v => { g.flames.forEach(f => { f.visible = v > 0.02; f.scale.set(v, 1.9 * v, v); }); g.light.intensity = v * 0.7; };
    g.flicker = t => { if (g.flames[0].visible) { g.flames.forEach((f, i) => { f.scale.y = 1.9 + 0.3 * Math.sin(t * 13 + i * 2); f.position.x += 0; }); g.light.intensity = 0.65 + 0.10 * Math.sin(t * 11) + 0.05 * Math.sin(t * 23); } };
    g.burn(0);
    return g;
  },

  balloon(color, x, y, z, parent) {
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
    const b = solid(new THREE.SphereGeometry(0.15, 26, 20), Paint.get(color, 0.28), 0, 0, 0, g); b.scale.y = 1.2;
    solid(new THREE.ConeGeometry(0.02, 0.03, 10), Paint.get(color, 0.3), 0, -0.19, 0, g);
    const s = solid(new THREE.CylinderGeometry(0.0022, 0.0022, 1.0, 5), Paint.get(0xe9dcc4), 0, -0.70, 0, g); s.castShadow = false;
    g.home = new THREE.Vector3(x, y, z); g.phase = Math.random() * 9;
    g.sway = t => { g.position.x = g.home.x + Math.sin(t * 0.7 + g.phase) * 0.03; g.position.y = g.home.y + Math.sin(t * 0.9 + g.phase * 2) * 0.02; g.rotation.z = Math.sin(t * 0.7 + g.phase) * 0.06; };
    return g;
  },

  armchair(color = 0x8a4a34) {
    const g = new THREE.Group();
    box(0.78, 0.20, 0.72, color, 0, 0.30, 0.02, g, 0.95); box(0.60, 0.13, 0.60, 0x9c5840, 0, 0.44, 0.06, g, 0.95);
    const b = box(0.76, 0.82, 0.18, color, 0, 0.76, -0.31, g, 0.95); b.rotation.x = -0.14;
    [-1, 1].forEach(s => { box(0.16, 0.34, 0.70, color, s * 0.37, 0.52, 0.02, g, 0.95); rod(0.024, 0.018, 0.18, 0x3b2417, s * 0.30, 0.09, 0.28, g); rod(0.024, 0.018, 0.18, 0x3b2417, s * 0.30, 0.09, -0.26, g); });
    return g;
  },

  table(w = 1.0, d = 0.62, h = 0.60, color = 0x7a4b2c) {
    const g = new THREE.Group(); box(w, 0.045, d, color, 0, h, 0, g, 0.55);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => rod(0.024, 0.018, h, color, x * (w / 2 - 0.07), h / 2, z * (d / 2 - 0.07), g, 0.6));
    return g;
  },

  lamp() {
    const g = new THREE.Group(); rod(0.15, 0.16, 0.03, 0x3b2a20, 0, 0.015, 0, g); rod(0.012, 0.012, 1.45, 0x9a7a48, 0, 0.75, 0, g, 0.4);
    const shade = solid(new THREE.CylinderGeometry(0.13, 0.22, 0.28, 30, 1, true), new THREE.MeshStandardMaterial({ color: 0xf3d9a6, emissive: 0xffb45e, emissiveIntensity: 0.9, side: THREE.DoubleSide, roughness: 0.9 }), 0, 1.56, 0, g); shade.castShadow = false; shade.receiveShadow = false;
    return g;
  },

  bed() {
    const g = new THREE.Group(), white = 0xe9eef0, steel = 0xa9b4ba;
    box(0.92, 0.07, 2.02, steel, 0, 0.42, 0, g, 0.4); box(0.88, 0.14, 1.25, white, 0, 0.53, 0.36, g, 0.95);
    g.back = new THREE.Group(); g.back.position.set(0, 0.50, -0.27); g.add(g.back);
    box(0.88, 0.14, 0.76, white, 0, 0.03, -0.38, g.back, 0.95); box(0.62, 0.13, 0.36, 0xffffff, 0, 0.145, -0.52, g.back, 0.98);
    g.back.rotation.x = 0.86;
    box(0.92, 0.52, 0.05, 0xc9d6da, 0, 0.72, -1.02, g, 0.5); box(0.92, 0.36, 0.05, 0xc9d6da, 0, 0.60, 1.02, g, 0.5);
    [-1, 1].forEach(s => { [0.05, 0.40].forEach(z => rod(0.012, 0.012, 0.30, steel, s * 0.475, 0.63, z, g, 0.35)); const r = rod(0.014, 0.014, 0.62, steel, s * 0.475, 0.78, 0.22, g, 0.35); r.rotation.x = Math.PI / 2; [-0.85, 0.85].forEach(z => { rod(0.016, 0.016, 0.30, steel, s * 0.36, 0.24, z, g, 0.4); ball(0.055, 0x3a4246, s * 0.36, 0.055, z, g, 0.5, 1, 1); }); });
    return g;
  },

  blanket(color = 0x8fb8c2) {
    const g = new THREE.PlaneGeometry(1.06, 1.20, 26, 34), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), side = clamp((Math.abs(x) - 0.42) / 0.11, 0, 1);
      const legs = 0.115 * Math.exp(-(((Math.abs(x) - 0.10) / 0.12) ** 2)) * smooth(0.70, 0.40, Math.abs(y + 0.02) * 0.9) + 0.045;
      p.setXYZ(i, x - Math.sign(x) * side * 0.06, y, legs * (1 - side) - side * 0.20 + 0.010 * Math.sin(y * 17 + x * 5) + 0.007 * Math.sin(x * 23));
    }
    g.rotateX(-Math.PI / 2); g.computeVertexNormals();
    const m = solid(g, Paint.get(color, 0.97, { side: THREE.DoubleSide }));
    return m;
  },

  /* A heart monitor whose picture is redrawn while it runs. */
  monitor() {
    const g = new THREE.Group(), c = document.createElement("canvas"); c.width = 320; c.height = 220;
    const ctx = c.getContext("2d"), tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    box(0.50, 0.37, 0.10, 0x2e373b, 0, 0, 0, g, 0.6);
    const s = solid(new THREE.PlaneGeometry(0.43, 0.295), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), 0, 0.005, 0.052, g); s.castShadow = false;
    const line = new Float32Array(160); let head = 0, wait = 0, clock = 0;
    g.rate = 1.0; g.flat = false; g.number = 96; g.onBeat = null;
    g.tick = dt => {
      wait += dt;
      while (wait > 1 / 70) {
        wait -= 1 / 70; clock += 1 / 70 * g.rate;
        if (clock > 1) { clock -= 1; if (!g.flat && g.onBeat) g.onBeat(); }
        const b = (m, w) => Math.exp(-(((clock - m) / w) ** 2));
        line[head] = g.flat ? 0.006 * Math.sin(head) : 0.14 * b(0.25, 0.035) - 0.16 * b(0.36, 0.012) + b(0.40, 0.016) - 0.30 * b(0.44, 0.014) + 0.24 * b(0.66, 0.05);
        head = (head + 1) % line.length;
      }
      ctx.fillStyle = "#04100e"; ctx.fillRect(0, 0, 320, 220);
      ctx.strokeStyle = "#0d2b27"; ctx.lineWidth = 1; for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.moveTo(i * 40, 0); ctx.lineTo(i * 40, 220); ctx.moveTo(0, i * 40); ctx.lineTo(320, i * 40); ctx.stroke(); }
      ctx.strokeStyle = g.flat ? "#ff5a48" : "#59f0a8"; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.beginPath();
      for (let i = 0; i < line.length; i++) { const y = 138 - line[(head + i) % line.length] * 90; i ? ctx.lineTo(i * 2, y) : ctx.moveTo(0, y); }
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.font = "800 58px 'Sofia X', sans-serif"; ctx.textAlign = "right"; ctx.fillText(g.flat ? "0" : String(g.number), 308, 52);
      tex.needsUpdate = true;
    };
    g.tick(0.001);
    return g;
  }
};
