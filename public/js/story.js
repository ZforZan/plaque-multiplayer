/* ------------------------------------------------------------------
   story.js
   The cutscenes. Each one is a list of shots. A shot says which set to
   film, for how long, where the camera is and what moves.

   Sets:  home (the living room), heart (outside of the heart),
          corridor, theatre (operating room), ward, and the artery itself.
------------------------------------------------------------------- */
import * as THREE from "three";
import { TAU, clamp, lerp, smooth, damp } from "/shared/numbers.js";
import { V1, V2, V3, V4, M1, Q1, UP, FORWARD, rand, $, taperedTube } from "./base.js";
import { GLSL } from "./shaders.js";
import { Shared, Textures, arteryMaterial, glowMaterial } from "./materials.js";
import { Sound } from "./audio.js";
import { Paint, solid, box, ball, rod, drawnTexture, Cast, Props } from "./people.js";

export class Story {
  constructor(game) {
    this.game = game;
    this.camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.05, 80);
    this.shots = []; this.index = 0; this.time = 0; this.clock = 0;
    this.sets = {};
    this.idleRun = null;
  }
  resize() { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); }

  build(part) {
    if (part === 0) { this.buildHome(); this.buildHeart(); this.buildTools(); }
    else { this.buildCorridor(); this.buildTheatre(); this.buildWard(); }
    this.resize();
  }
/* Start compiling the shaders of every set. The ward needs two versions,
     because the big cake brings its own light. */
  compile(renderer) {
    const go = name => renderer.compileAsync(this.sets[name].scene, this.camera);
    this.setHome("opening");
    this.setWard(true); const weak = go("ward");
    this.setWard(false);
    return [weak, ...Object.keys(this.sets).map(go)];
  }

  /* ---------------- playing ---------------- */
  play(shots, done) {
    if (this.lastOnly) shots = shots.slice(-1);
    $("skip").textContent = this.game.online ? "Press Space to skip. It needs everyone." : "Press Space to skip";
    this.shots = shots; this.done = done; this.index = -1; this.over = false;
    $("skip").hidden = !!this.lastOnly; $("shade").style.transitionDuration = "0s";
    this.next();
  }
  next() {
    this.index++; this.time = 0; this.line = 0;
    const s = this.shots[this.index];
    if (!s) return this.end();
    this.game.view = s.set === "artery" ? { scene: this.game.scene, camera: this.game.camera } : { scene: this.sets[s.set].scene, camera: this.camera };
    if (s.begin) s.begin();
    this.frame(0);
  }
  end() {
    if (this.over) return;
    this.over = true;
    $("skip").hidden = true; this.game.hud.clearCaption();
    $("shade").style.background = "#000"; $("shade").style.opacity = 0;
    this.done();
  }
  skip() {
    if (this.over || this.time < 0.15) return;
    /* Make sure the last picture is set up before leaving. */
    const last = this.shots[this.shots.length - 1];
    if (last && last.keep && this.index < this.shots.length - 1) { this.index = this.shots.length - 2; this.next(); this.time = last.seconds; last.run && last.run(last.seconds, 1, 0.016); this.cameraMove(last, 1); }
    this.end();
  }
  update(dt) {
    if (this.over) { if (this.idleRun) this.idle(dt); return; }
    this.clock += dt; this.time += dt;
    this.frame(dt);
    this.game.hud.tickCaption(dt);
    if (this.time >= this.shots[this.index].seconds) this.next();
  }
  frame(dt) {
    const s = this.shots[this.index], k = clamp(this.time / s.seconds, 0, 1);
    if (s.run) s.run(this.time, k, dt);
    this.cameraMove(s, k);
    if (s.set === "artery") this.runArtery(dt);
    const line = s.lines && s.lines[this.line];
    if (line && this.time >= line[0]) { this.line++; this.game.hud.caption(line[1], line[2], line[3] || 3); if (line[4]) Sound.mumble(line[2], line[4], Sound.clean); }
    const fadeIn = s.fadeIn ?? 0.35, fadeOut = s.fadeOut ?? 0.35;
    let dark = 0;
    if (fadeIn && this.time < fadeIn) dark = 1 - this.time / fadeIn;
    if (fadeOut && this.time > s.seconds - fadeOut) dark = Math.max(dark, 1 - (s.seconds - this.time) / fadeOut);
    $("shade").style.background = s.flash || "#000";
    $("shade").style.opacity = clamp(dark, 0, 1).toFixed(3);
    if (s.set !== "artery") Sound.update(0, 1, 0, false);
  }
  /* from, to: [x, y, z, lookX, lookY, lookZ, fieldOfView] */
  cameraMove(s, k) {
    if (!s.from) return;
    const a = s.from, b = s.to || a, e = (s.ease || (x => x * x * (3 - 2 * x)))(k), v = a.map((n, i) => lerp(n, b[i], e)), c = this.camera;
    const hand = s.hand ?? 0.004, t = this.clock;
    c.position.set(v[0] + Math.sin(t * 0.9) * hand, v[1] + Math.sin(t * 1.3) * hand, v[2]);
    c.up.set(0, 1, 0); c.lookAt(v[3], v[4], v[5]);
    if (c.fov !== v[6]) { c.fov = v[6]; c.updateProjectionMatrix(); }
    /* On a tall or narrow window, step back so nobody is cut off. */
    const wide = innerWidth / innerHeight;
    if (wide < 1.6) { c.fov = Math.min(80, v[6] * Math.min(1.7, 1.6 / wide)); c.updateProjectionMatrix(); }
  }
  runArtery(dt) {
    const g = this.game;
    g.heart.update(dt); g.fx.update(dt); g.arsenal.drawHalo();
    g.camera.updateMatrixWorld();
    V3.set(0, 1, 0).applyQuaternion(g.camera.quaternion);
    Shared.uLamp.value.copy(g.camera.position).addScaledVector(V3, 2.6); Shared.uLampPower.value = 1;
    g.artery.update(dt, g.heart, g.camera);
    Shared.uFade.value = damp(Shared.uFade.value, this.fadeTo || 0, 3, dt); Shared.uDim.value = damp(Shared.uDim.value, this.dimTo ?? 1, 3, dt);
    g.player.moveArms(0);
    Sound.update(g.heart.surge, 1, 0, true);
  }
  idle(dt) { this.clock += dt; if (this.idleRun) this.idleRun(dt); this.game.hud.tickCaption(dt); }

  /* ================================================================
     SETS
  ================================================================ */
  room(scene, o) {
    const wall = drawnTexture(256, 256, (c, w) => {
      c.fillStyle = o.wall; c.fillRect(0, 0, w, w);
      if (o.stripe) { c.fillStyle = o.stripe; for (let x = 0; x < w; x += 64) { c.fillRect(x, 0, 26, w); c.fillStyle = o.stripe; } c.fillStyle = o.dot; for (let y = 32; y < w; y += 64) for (let x = 45; x < w; x += 64) { c.beginPath(); c.arc(x, y + (x % 128 > 60 ? 32 : 0), 5, 0, 7); c.fill(); } }
      if (o.tile) { c.strokeStyle = o.tile; c.lineWidth = 3; for (let i = 0; i <= w; i += 64) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, w); c.moveTo(0, i); c.lineTo(w, i); c.stroke(); } }
    });
    wall.wrapS = wall.wrapT = THREE.RepeatWrapping; wall.repeat.set(o.w / 1.6, o.h / 1.6);
    const wm = new THREE.MeshStandardMaterial({ map: wall, roughness: 0.95 });
    const plane = (w, h, m, x, y, z, ry = 0, rx = 0) => { const p = solid(new THREE.PlaneGeometry(w, h), m, x, y, z, scene); p.rotation.set(rx, ry, 0); p.castShadow = false; return p; };
    const back = plane(o.w, o.h, wm, 0, o.h / 2, o.back);
    plane(6, o.h, wm, -o.w / 2, o.h / 2, o.back + 3, Math.PI / 2); plane(6, o.h, wm, o.w / 2, o.h / 2, o.back + 3, -Math.PI / 2);
    const floor = drawnTexture(512, 512, (c, w) => {
      c.fillStyle = o.floor; c.fillRect(0, 0, w, w);
      if (o.wood) for (let y = 0; y < 8; y++) for (let x = -1; x < 3; x++) { const v = Math.sin(y * 7.3 + x * 3.1) * 0.5 + 0.5; c.fillStyle = `rgba(${v > 0.5 ? "255,220,170" : "30,10,0"},${0.05 + Math.abs(v - 0.5) * 0.16})`; c.fillRect(x * 256 + (y % 2) * 128, y * 64, 254, 62); c.fillStyle = "rgba(20,8,2,.42)"; c.fillRect(x * 256 + (y % 2) * 128, y * 64 + 61, 256, 3); c.fillRect(x * 256 + (y % 2) * 128 + 253, y * 64, 3, 64); }
      else { c.fillStyle = "rgba(255,255,255,.10)"; for (let i = 0; i < 900; i++) c.fillRect((i * 97) % w, (i * 53) % w, 3, 2); }
    });
    floor.wrapS = floor.wrapT = THREE.RepeatWrapping; floor.repeat.set(o.w / 2, 4);
    plane(o.w, 9, new THREE.MeshStandardMaterial({ map: floor, roughness: o.wood ? 0.62 : 0.4 }), 0, 0, o.back + 4.5, 0, -Math.PI / 2);
    if (o.trim) box(o.w, 0.12, 0.03, o.trim, 0, 0.06, o.back + 0.015, scene, 0.7).castShadow = false;
    return back;
  }
  sun(scene, color, power, from, to, size = 3.2) {
    const l = new THREE.DirectionalLight(color, power); l.position.set(...from); l.target.position.set(...to); l.castShadow = true;
    l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0008; l.shadow.normalBias = 0.02; l.shadow.radius = 4;
    Object.assign(l.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 0.5, far: 16 });
    scene.add(l, l.target);
    return l;
  }

  /* ---------------- the living room ---------------- */
  buildHome() {
    const scene = new THREE.Scene(), h = this.home = {};
    this.sets.home = { scene }; scene.background = new THREE.Color(0x120a0c);
    this.room(scene, { w: 8.4, h: 4.6, back: -2.5, wall: "#8a6a4f", stripe: "#94745a", dot: "#a78463", floor: "#7a4a2b", wood: true, trim: 0x4b2c1a });

    /* Window with the night (or the morning) behind it */
    h.sky = solid(new THREE.PlaneGeometry(1.16, 1.36), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), -2.35, 1.72, -2.47, scene); h.sky.castShadow = h.sky.receiveShadow = false;
    h.night = drawnTexture(256, 300, (c, w, t) => { const g = c.createLinearGradient(0, 0, 0, t); g.addColorStop(0, "#0b1430"); g.addColorStop(1, "#2a3560"); c.fillStyle = g; c.fillRect(0, 0, w, t); c.fillStyle = "#fff"; for (let i = 0; i < 46; i++) { c.globalAlpha = 0.3 + (i % 5) * 0.14; c.fillRect((i * 83) % w, (i * 47) % t, 2, 2); } c.globalAlpha = 1; c.fillStyle = "#f6edd0"; c.beginPath(); c.arc(176, 82, 25, 0, 7); c.fill(); });
    h.morning = drawnTexture(256, 300, (c, w, t) => { const g = c.createLinearGradient(0, 0, 0, t); g.addColorStop(0, "#7cc3ec"); g.addColorStop(1, "#fdf0cf"); c.fillStyle = g; c.fillRect(0, 0, w, t); c.fillStyle = "#6aa463"; c.beginPath(); c.arc(60, 330, 110, 0, 7); c.arc(220, 340, 100, 0, 7); c.fill(); c.fillStyle = "rgba(255,255,255,.85)"; [[70, 70, 22], [96, 64, 28], [124, 72, 20]].forEach(([x, y, r]) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }); });
    [[-2.35, 2.43, 1.36, 0.09], [-2.35, 1.01, 1.44, 0.10]].forEach(([x, y, w, t]) => box(w, t, 0.10, 0xe5d4b6, x, y, -2.44, scene)); [-2.97, -1.73].forEach(x => box(0.08, 1.46, 0.10, 0xe5d4b6, x, 1.72, -2.44, scene)); box(0.035, 1.36, 0.04, 0xe5d4b6, -2.35, 1.72, -2.45, scene); box(1.16, 0.035, 0.04, 0xe5d4b6, -2.35, 1.72, -2.45, scene);
    [-1, 1].forEach(s => { const c = new THREE.PlaneGeometry(0.50, 1.75, 24, 1), p = c.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 44) * 0.035); c.computeVertexNormals(); solid(c, Paint.get(0xa8442f, 0.95, { side: THREE.DoubleSide }), -2.35 + s * 0.80, 1.68, -2.36, scene); });

    h.clock = Props.clock(0.27); h.clock.position.set(2.62, 2.02, -2.46); scene.add(h.clock);
    h.banner = Props.banner(2.7); h.banner.position.set(0.45, 2.52, -2.40); scene.add(h.banner);
    [[-0.98, 1.72, 0.30, 0.38, 0x6d3f24]].forEach(([x, y, w, t, c]) => { box(w, t, 0.03, c, x, y, -2.47, scene); box(w - 0.07, t - 0.07, 0.035, 0xd9c8a8, x, y, -2.465, scene); ball(0.052, 0x9c5840, x, y + 0.02, -2.445, scene, 1, 1.2, 0.2); });
    const rug = solid(new THREE.CylinderGeometry(1.75, 1.75, 0.016, 60), Paint.get(0x8f3d2e, 0.98), 0.0, 0.009, 0.6, scene); rug.castShadow = false; const rug2 = solid(new THREE.TorusGeometry(1.55, 0.03, 6, 60), Paint.get(0xd9b26a, 0.98), 0.0, 0.010, 0.6, scene); rug2.rotation.x = Math.PI / 2; rug2.scale.z = 0.2; rug2.castShadow = false;
    box(1.05, 0.78, 0.36, 0x6b4026, 3.0, 0.39, -2.25, scene, 0.6); [0.26, 0.52].forEach(y => { box(0.94, 0.20, 0.02, 0x7d4d30, 3.0, y, -2.065, scene, 0.6); ball(0.017, 0xd9b26a, 3.0, y, -2.045, scene); });
    h.lamp = Props.lamp(); h.lamp.position.set(-1.92, 0, -0.55); scene.add(h.lamp);

    h.chair = Props.armchair(); h.chair.position.set(-0.95, 0, 0.35); h.chair.rotation.y = 0.92; scene.add(h.chair);
    h.table = Props.table(0.98, 0.62, 0.56); h.table.position.set(0.42, 0, 0.95); scene.add(h.table);
    h.cake = Props.cake(); h.cake.position.set(0.42, 0.585, 0.95); scene.add(h.cake);
    h.balloons = [[0xc8402f, 3.50, 1.78, -1.85], [0xe8a92f, 3.78, 1.98, -2.0], [0x2f7f86, 3.68, 1.62, -1.65]].map(b => Props.balloon(b[0], b[1], b[2], b[3], scene));

    h.man = Cast.zandrew(); h.daughter = Cast.daughter(); h.son = Cast.son(); h.child = Cast.child();
    scene.add(h.man, h.daughter, h.son, h.child);
    h.phone = box(0.035, 0.075, 0.010, 0x20262c, 0, 0, 0, null, 0.3); h.child.handR.add(h.phone); h.phone.position.set(0, -0.03, 0.04);

    h.hemi = new THREE.HemisphereLight(0xffd9b0, 0x4a2a1c, 0.75); scene.add(h.hemi);
    h.key = this.sun(scene, 0xffd2a0, 2.6, [2.6, 4.4, 4.6], [0.2, 0.6, -0.4], 3.9);
    h.glow = new THREE.PointLight(0xffa24d, 9, 6, 1.6); h.glow.position.set(-1.92, 1.60, -0.40); scene.add(h.glow);
    h.confetti = this.makeConfetti(scene);
  }
  makeConfetti(scene) {
    const n = 150, m = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.035, 0.022), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), n), list = [];
    const c = [0xc8402f, 0xe8a92f, 0x2f7f86, 0xf2ead9, 0xd9709a];
    for (let i = 0; i < n; i++) { m.setColorAt(i, new THREE.Color(c[i % 5])); list.push({ x: rand(-1.9, 2.3), y: rand(1.8, 4.6), z: rand(-1.4, 1.8), a: rand(0, 9), s: rand(0.35, 0.75) }); }
    m.visible = false; m.frustumCulled = false; scene.add(m);
    m.tick = dt => { list.forEach((p, i) => { p.y -= p.s * dt; if (p.y < 0.02) p.y = p.stay ? 0.02 : rand(2.6, 3.4); p.a += dt * 3; Q1.setFromEuler(new THREE.Euler(p.a, p.a * 0.7, 0)); M1.compose(V1.set(p.x + Math.sin(p.a) * 0.05, p.y, p.z), Q1, V2.set(1, 1, 1)); m.setMatrixAt(i, M1); }); m.instanceMatrix.needsUpdate = true; };
    return m;
  }

  /* Put the living room in one of its states. */
  setHome(mood) {
    const h = this.home, m = h.man, seat = 0.525;
    h.confetti.visible = false; h.phone.visible = false;
    for (const p of [h.man, h.daughter, h.son, h.child]) { p.visible = true; p.stand(); p.torso.rotation.set(0, 0, 0); p.head.rotation.set(0, 0, 0); p.armL.rotation.set(0, 0, 0.10); p.armR.rotation.set(0, 0, -0.10); p.elbowL.rotation.set(-0.2, 0, 0); p.elbowR.rotation.set(-0.2, 0, 0); p.closeEyes(false); p.browAngle(0.12); p.hips.rotation.set(0, 0, 0); }
    h.child.setMouth(0.9); h.man.setMouth(0.35); h.daughter.setMouth(0.6); h.son.setMouth(0.6);
    const night = mood !== "birthday";
    h.sky.material.map = night ? h.night : h.morning; h.sky.material.needsUpdate = true;
    h.hemi.intensity = { opening: 1.05, collapse: 0.95, empty: 0.62, birthday: 1.5 }[mood]; h.hemi.color.set(mood === "empty" ? 0x7d93d6 : mood === "birthday" ? 0xfff2df : 0xffd9b0);
    h.key.intensity = { opening: 2.1, collapse: 2.0, empty: 1.35, birthday: 2.6 }[mood]; h.key.color.set(mood === "empty" ? 0x7f9cf0 : mood === "birthday" ? 0xfff0d2 : 0xffd2a0);
    h.key.position.set(...(mood === "empty" ? [-3.0, 3.8, 3.4] : [2.6, 4.4, 4.6]));
    h.glow.intensity = night && mood !== "empty" ? 9 : 0; h.lamp.children[2].material.emissiveIntensity = night && mood !== "empty" ? 0.9 : 0.02;
    h.cake.burn(0); h.table.position.set(0.42, 0, 0.95); h.cake.position.set(0.42, 0.585, 0.95);
    h.balloons.forEach((b, i) => { b.home.set(...(mood === "birthday" ? [[1.95, 1.75, -1.75], [2.25, 1.95, -1.95], [2.12, 1.60, -1.55]] : [[3.50, 1.78, -1.85], [3.78, 1.98, -2.0], [3.68, 1.62, -1.65]])[i]); });
    if (mood === "birthday") {
      h.clock.set(9, 30); h.cake.burn(1); h.confetti.visible = true;
      h.table.position.set(0.30, 0, 0.62); h.cake.position.set(0.30, 0.585, 0.62);
      m.position.set(-0.36, 0, 0.36); m.rotation.y = 1.10; m.setMouth(1);
      h.child.position.set(0.98, 0, 0.30); h.child.rotation.y = -0.95; h.daughter.position.set(0.52, 0, -0.42); h.daughter.rotation.y = -0.12; h.son.position.set(1.42, 0, -0.42); h.son.rotation.y = -0.45;
      return;
    }
    h.clock.set(mood === "empty" ? 23 : 22, mood === "empty" ? 59 : mood === "collapse" ? 45 : 0);
    m.position.set(-0.925, 0, 0.37); m.rotation.y = 0.92; m.sit(seat);
    m.armL.rotation.set(-0.62, 0, 0.42); m.elbowL.rotation.set(-0.72, 0, -0.10); m.armR.rotation.set(-0.62, 0, -0.42); m.elbowR.rotation.set(-0.72, 0, 0.10);
    m.torso.rotation.x = -0.10; m.head.rotation.set(0.12, 0.02, 0);
    h.daughter.position.set(-0.78, 0, -2.02); h.daughter.rotation.y = 2.85; h.son.position.set(1.70, 0, -2.02); h.son.rotation.y = -2.85;
    for (const p of [h.daughter, h.son]) { p.armL.rotation.set(-2.72, 0, 0.12); p.armR.rotation.set(-2.72, 0, -0.12); p.elbowL.rotation.x = p.elbowR.rotation.x = -0.18; p.head.rotation.x = -0.35; }
    h.child.position.set(1.32, 0, -0.55); h.child.rotation.y = -2.5; h.child.armR.rotation.set(-2.5, 0, -0.1); h.child.elbowR.rotation.x = -0.25;
    if (mood === "empty") { for (const p of [h.man, h.daughter, h.son, h.child]) p.visible = false; }
  }

  /* ---------------- the outside of the heart ---------------- */
  buildHeart() {
    const scene = new THREE.Scene(), h = this.heartSet = { group: new THREE.Group() };
    this.sets.heart = { scene }; scene.background = new THREE.Color(0x0a0103); scene.add(h.group);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const blobs = [[V(0.38, -0.42, -0.05), V(1.02, 1.32, 0.98)], [V(-0.38, -0.30, 0.34), V(1.0, 1.12, 0.78)], [V(0.66, -1.22, 0.14), V(0.62, 0.72, 0.56)], [V(0.52, 0.78, -0.42), V(0.76, 0.56, 0.60)], [V(-0.98, 0.55, 0.06), V(0.58, 0.74, 0.58)], [V(0.98, 0.62, 0.22), V(0.36, 0.28, 0.32)]];
    const field = p => { let d = 9; for (const [c, r] of blobs) { const x = (p.x - c.x) / r.x, y = (p.y - c.y) / r.y, z = (p.z - c.z) / r.z, q = (Math.hypot(x, y, z) - 1) * Math.min(r.x, r.y, r.z), k = 0.28, m = Math.max(k - Math.abs(d - q), 0) / k; d = Math.min(d, q) - m * m * k * 0.25; } return d; };
    const mid = V(0, -0.25, 0.05);
    const surface = (dir, lift = 0) => { let a = 0, b = 3.2; const p = V(0, 0, 0); for (let i = 0; i < 16; i++) { const m = (a + b) / 2; p.copy(mid).addScaledVector(dir, m); field(p) > 0 ? b = m : a = m; } return p.copy(mid).addScaledVector(dir, a + lift); };

    /* Coronary arteries: points on the heart, joined by smooth curves. */
    const path = pts => new THREE.CatmullRomCurve3(pts.flatMap((p, i) => i === pts.length - 1 ? [p] : [0, 0.34, 0.67].map(t => surface(p.clone().lerp(pts[i + 1], t).sub(mid).normalize(), 0.035))).map((p, i, all) => i === all.length - 1 ? surface(p.clone().sub(mid).normalize(), 0.02) : p));
    const vessels = [
      [[V(0.13, 0.98, 0.62), V(0.20, 0.45, 1.05), V(0.22, -0.2, 1.1), V(0.34, -0.9, 0.95), V(0.62, -1.6, 0.6)], 0.095, 1],
      [[V(0.20, 0.72, 0.95), V(0.75, 0.42, 0.85), V(1.25, 0.18, 0.4), V(1.4, -0.1, -0.2)], 0.070, 0],
      [[V(0.21, 0.10, 1.1), V(0.62, -0.28, 0.98), V(1.05, -0.72, 0.6)], 0.050, 0], [[V(0.24, -0.35, 1.1), V(0.58, -0.80, 0.92), V(0.92, -1.15, 0.5)], 0.040, 0],
      [[V(-0.30, 0.80, 0.85), V(-0.80, 0.18, 0.95), V(-1.15, -0.45, 0.65), V(-1.0, -1.05, 0.35), V(-0.4, -1.4, 0.25)], 0.080, 0],
      [[V(-1.0, -0.15, 0.85), V(-0.62, -0.55, 1.0), V(-0.30, -0.95, 0.95)], 0.042, 0]
    ].map(([pts, r, main]) => ({ curve: path(pts), r, main }));
    const near = vessels.flatMap(v => v.curve.getPoints(40));

    const ball = new THREE.SphereGeometry(1, 96, 66), p = ball.attributes.position, fat = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const q = surface(V1.fromBufferAttribute(p, i).normalize().clone());
      let d = 9; for (const n of near) d = Math.min(d, n.distanceToSquared(q));
      fat[i] = Math.exp(-d * 24) * 0.85 + 0.30 * smooth(0.35, 0.9, q.y) * smooth(1.3, 0.8, q.y);
      p.setXYZ(i, q.x, q.y, q.z);
    }
    ball.setAttribute("aFat", new THREE.BufferAttribute(fat, 1)); ball.computeVertexNormals();
    const material = kind => arteryMaterial(GLSL.heartVertex, GLSL.heartFragment, { uMap: { value: Textures.wall.map }, uNormal: { value: Textures.wall.normal }, uNoise: { value: Textures.noise }, uSqueeze: h.squeeze || (h.squeeze = { value: 0 }), uKind: { value: kind } });
    h.group.add(new THREE.Mesh(ball, material(0)));
    const withFat = (g, v) => { g.setAttribute("aFat", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1)); return g; };
    const artery = material(1), great = material(2);
    for (const v of vessels) h.group.add(new THREE.Mesh(withFat(taperedTube(v.curve, 90, 12, t => v.r * (1 - 0.55 * t) * smooth(-0.02, 0.05, t) + 0.004), v.main), artery));
    [[[V(-0.05, 0.35, 0.05), V(-0.14, 1.45, 0.10), V(0.10, 2.25, -0.10), V(0.68, 2.40, -0.45), V(0.92, 1.75, -0.75), V(0.92, 0.6, -0.95)], 0.36], [[V(-0.22, 0.15, 0.42), V(-0.06, 0.95, 0.66), V(0.18, 1.45, 0.52), V(0.66, 1.76, 0.08), V(1.40, 1.74, -0.25)], 0.30], [[V(-0.98, 0.55, 0.0), V(-0.92, 1.7, -0.05), V(-0.90, 2.6, -0.10)], 0.25],
     [[V(0.02, 2.20, -0.05), V(-0.16, 2.7, 0.0), V(-0.30, 3.1, 0.0)], 0.12], [[V(0.36, 2.40, -0.25), V(0.36, 2.85, -0.2), V(0.34, 3.2, -0.2)], 0.11]].forEach(([pts, r]) => h.group.add(new THREE.Mesh(withFat(taperedTube(pts, 60, 26, () => r), 0), great)));
    h.group.traverse(o => { o.frustumCulled = false; });
    h.target = vessels[0].curve.getPointAt(0.24).clone(); h.out = h.target.clone().sub(mid).normalize();
    h.mark = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.008, 8, 48), glowMaterial(0xffb030, "a = 0.42;")); h.mark.position.copy(h.target).addScaledVector(h.out, 0.06); h.mark.quaternion.setFromUnitVectors(FORWARD, h.out); h.group.add(h.mark);
  }
  beatHeart(dt) {
    const g = this.game;
    g.heart.update(dt); Shared.uSurge.value = g.heart.surge;
    const t = g.heart.position; this.heartSet.squeeze.value = Math.max(0, Math.sin(clamp(t / 0.38, 0, 1) * Math.PI)) ** 1.2;
    Shared.uLamp.value.copy(this.camera.position).add(V1.set(2.2, 2.6, 0.5)); Shared.uLampPower.value = 0.95; Shared.uFlow.value.set(0.55, -0.70, 0.30).normalize(); Shared.uDim.value = 1; Shared.uFade.value = 0;
    this.heartSet.mark.material.uniforms.uPower.value = 0.5 + 0.5 * Math.sin(this.clock * 6);
  }

  /* ---------------- balloon and stent ---------------- */
  buildTools() {
    const g = this.game, art = g.artery, c = art.clot, t = this.tools = {};
    const mesh = (geo, mat, order) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.visible = false; m.renderOrder = order; g.scene.add(m); return m; };
    const half = 13.5;
    t.balloon = mesh(art.tubeGrid(c.s - half, c.s + half, 60, 0, TAU, 44), arteryMaterial(GLSL.balloonVertex, GLSL.balloonFragment, { uSize: { value: 0 }, uMiddle: { value: c.s }, uHalf: { value: half }, uHead: { value: 999 }, uSolid: { value: 0 } }, { transparent: true, depthWrite: false }), 4);
    t.wire = mesh(art.tubeGrid(20, c.s + half + 3, 160, 0, TAU, 12), arteryMaterial(GLSL.balloonVertex, GLSL.balloonFragment, { uSize: { value: 0 }, uMiddle: { value: 0 }, uHalf: { value: 1 }, uHead: { value: 0 }, uSolid: { value: 1 } }, {}), 1);

    /* The mesh: zigzag rings joined by short bridges. */
    const center = [], dir = [], tan = [], off = [], rs = [], uv = [], idx = [], f = { C: new THREE.Vector3(), T: new THREE.Vector3(), N: new THREE.Vector3(), B: new THREE.Vector3() };
    const rings = 12, peaks = 14, sides = 6, thick = 0.13, gap = 2.0;
    const bar = (s0, a0, s1, a1, steps) => {
      const start = center.length / 3;
      for (let i = 0; i <= steps; i++) {
        const s = lerp(s0, s1, i / steps), a = lerp(a0, a1, i / steps);
        art.frame(s, f);
        const d = V1.copy(f.N).multiplyScalar(Math.cos(a)).addScaledVector(f.B, Math.sin(a)).clone(), u = V2.crossVectors(f.T, d).normalize().clone(), along = f.T.clone().multiplyScalar(s1 - s0).addScaledVector(u, (a1 - a0) * 9).normalize(), side = new THREE.Vector3().crossVectors(along, d).normalize();
        for (let j = 0; j < sides; j++) { const q = j / sides * TAU; center.push(f.C.x, f.C.y, f.C.z); dir.push(d.x, d.y, d.z); tan.push(f.T.x, f.T.y, f.T.z); off.push((side.x * Math.cos(q) + d.x * Math.sin(q)) * thick, (side.y * Math.cos(q) + d.y * Math.sin(q)) * thick, (side.z * Math.cos(q) + d.z * Math.sin(q)) * thick); rs.push(12, s); uv.push(0, 0); }
      }
      for (let i = 0; i < steps; i++) for (let j = 0; j < sides; j++) { const a = start + i * sides + j, b = start + i * sides + (j + 1) % sides; idx.push(a, a + sides, b, b, a + sides, b + sides); }
    };
    for (let r = 0; r < rings; r++) {
      const s = c.s - (rings - 1) / 2 * gap + r * gap, h = 0.72;
      for (let k = 0; k < peaks * 2; k++) bar(s + (k % 2 ? h : -h), k / (peaks * 2) * TAU, s + (k % 2 ? -h : h), (k + 1) / (peaks * 2) * TAU, 3);
      if (r < rings - 1) for (let k = 0; k < peaks; k += 2) { const a = (k * 2 + 1 + (r % 2) * 2) / (peaks * 2) * TAU; bar(s + h, a, s + gap - h, a, 2); }
    }
    const geo = new THREE.BufferGeometry(), put = (n, v, k) => geo.setAttribute(n, new THREE.Float32BufferAttribute(v, k));
    put("position", center, 3); put("aCenter", center, 3); put("aDir", dir, 3); put("aTan", tan, 3); put("aOffset", off, 3); put("aRs", rs, 2); put("uv", uv, 2); geo.setIndex(idx);
    t.stent = mesh(geo, arteryMaterial(GLSL.stentVertex, GLSL.stentFragment, { uSize: { value: 1 }, uShift: { value: 0 } }, { side: THREE.DoubleSide }), 1);
  }
  hideTools() { if (this.tools) for (const k in this.tools) this.tools[k].visible = false; }

  /* ---------------- hospital corridor ---------------- */
  buildCorridor() {
    const scene = new THREE.Scene(), h = this.corridor = {}; this.sets.corridor = { scene }; scene.background = new THREE.Color(0x5d7678); scene.fog = new THREE.Fog(0x5d7678, 5, 24);
    h.move = new THREE.Group(); scene.add(h.move);
    const wall = Paint.get(0xb9ccc9, 0.9), stripe = Paint.get(0x3f8f8a, 0.8), floor = Paint.get(0x8fa3a3, 0.35), light = new THREE.MeshBasicMaterial({ color: 0xf2fbff, toneMapped: false });
    for (let i = -2; i < 9; i++) {
      const z = -i * 3;
      [-1, 1].forEach(s => { const w = solid(new THREE.PlaneGeometry(3, 2.8), wall, s * 1.55, 1.4, z, h.move); w.rotation.y = -s * Math.PI / 2; const b = solid(new THREE.PlaneGeometry(3, 0.16), stripe, s * 1.545, 1.02, z, h.move); b.rotation.y = -s * Math.PI / 2; box(0.05, 0.10, 3, 0x7f9592, s * 1.51, 0.86, z, h.move);
        if ((i + (s > 0 ? 1 : 0)) % 2 === 0) { box(0.05, 2.1, 0.96, 0x6f8f92, s * 1.53, 1.05, z + 0.4, h.move, 0.6); box(0.055, 0.5, 0.22, 0xd9eef2, s * 1.528, 1.55, z + 0.15, h.move, 0.2); } });
      solid(new THREE.PlaneGeometry(3.1, 3), floor, 0, 0, z, h.move).rotation.x = -Math.PI / 2;
      const c = solid(new THREE.PlaneGeometry(3.1, 3), Paint.get(0xa9b9b7, 0.95), 0, 2.8, z, h.move); c.rotation.x = Math.PI / 2; const l = solid(new THREE.PlaneGeometry(0.62, 1.3), light, 0, 2.79, z, h.move); l.rotation.x = Math.PI / 2; l.castShadow = false;
    }
    h.bed = Props.bed(); h.bed.back.rotation.x = 0.42; scene.add(h.bed);
    h.man = Cast.patient(); this.lieDown(h.man, h.bed, 0.42); scene.add(h.man);
    h.cover = Props.blanket(); h.cover.position.set(0, 0.62, 0.38); scene.add(h.cover);
    h.mask = ball(0.040, 0xcfe8ee, 0, -0.045, 0.142, h.man.face, 0.95, 1.05, 0.72);
    h.medic = Cast.medic(); h.medic.position.set(-0.78, 0, 0.15); h.medic.rotation.y = 0.20; h.nurse = Cast.nurse(); h.nurse.position.set(0.78, 0, -0.35); h.nurse.rotation.y = -0.20; h.child = Cast.child(); h.child.position.set(1.02, 0, -1.55); h.child.setMouth(-0.8);
    scene.add(h.medic, h.nurse, h.child);
    scene.add(new THREE.HemisphereLight(0xf2fdff, 0x7d9294, 1.75)); h.key = this.sun(scene, 0xf6fdff, 2.0, [0.5, 2.9, 3.2], [0, 0.7, -0.2], 2.4);
  }
  /* Lay a person on a hospital bed whose back is raised by "angle". */
  lieDown(p, bed, angle) {
    p.position.set(bed.position.x, 0, bed.position.z); p.stand();
    p.hips.position.set(0, 0.70, -0.20); p.hips.rotation.x = -Math.PI / 2;
    p.torso.rotation.x = angle; p.head.rotation.x = 0.28;
    p.armL.rotation.set(-0.10 - angle * 0.5, 0, 0.16); p.armR.rotation.set(-0.10 - angle * 0.5, 0, -0.16); p.elbowL.rotation.x = p.elbowR.rotation.x = -0.35;
    p.footL.visible = p.footR.visible = false;                              // under the blanket
  }

  /* ---------------- operating room ---------------- */
  buildTheatre() {
    const scene = new THREE.Scene(), h = this.theatre = {}; this.sets.theatre = { scene }; scene.background = new THREE.Color(0x0a1416);
    this.room(scene, { w: 7, h: 3.2, back: -2.2, wall: "#5d8f8d", tile: "#6da19e", floor: "#6f8587", trim: 0x3d6866 });
    h.clock = Props.clock(0.27); h.clock.position.set(1.42, 2.15, -2.16); h.clock.set(23, 59); scene.add(h.clock);
    box(0.62, 0.72, 1.95, 0x86989b, 0, 0.36, 0, scene, 0.4); box(0.70, 0.10, 2.05, 0xe4ecec, 0, 0.77, 0, scene, 0.9);
    h.man = Cast.patient(); this.lieDown(h.man, { position: new THREE.Vector3() }, 0.10); h.man.hips.position.y = 0.92; h.man.closeEyes(true); h.man.position.z = 0.02; scene.add(h.man);
    h.cover = Props.blanket(0x4f9d97); h.cover.position.set(0, 0.84, 0.36); scene.add(h.cover); h.cover2 = null;
    ball(0.040, 0xcfe8ee, 0, -0.045, 0.142, h.man.face, 0.95, 1.05, 0.72);
    h.doctor = Cast.doctor(); h.doctor.position.set(-0.62, 0, 0.06); h.doctor.rotation.y = 1.25; scene.add(h.doctor);
    h.nurse = Cast.nurse(); h.nurse.position.set(0.80, 0, -0.62); h.nurse.rotation.y = -0.9; scene.add(h.nurse);
    h.monitor = Props.monitor(); h.monitor.position.set(0.92, 1.52, -1.15); h.monitor.rotation.y = -0.35; scene.add(h.monitor); rod(0.02, 0.02, 1.4, 0x86989b, 0.92, 0.70, -1.18, scene, 0.4); box(0.42, 0.04, 0.42, 0x5c6c6f, 0.92, 0.03, -1.18, scene);
    /* The big lamp */
    h.lamp = new THREE.Group(); h.lamp.position.set(-0.1, 2.38, 0.05); scene.add(h.lamp); rod(0.03, 0.03, 0.9, 0xb4c2c4, 0, 0.45, 0, h.lamp, 0.3); rod(0.50, 0.44, 0.10, 0xd6dfe0, 0, 0, 0, h.lamp, 0.35);
    const glass = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }); h.glass = glass;
    for (let i = 0; i < 7; i++) { const a = i / 6 * TAU, r = i === 6 ? 0 : 0.29, d = solid(new THREE.CircleGeometry(0.105, 26), glass, Math.cos(a) * r, -0.056, Math.sin(a) * r, h.lamp); d.rotation.x = Math.PI / 2; d.castShadow = false; }
    h.hemi = new THREE.HemisphereLight(0xe6fafa, 0x5f7476, 1.5); scene.add(h.hemi);
    h.key = new THREE.SpotLight(0xfafeff, 11, 7, 0.95, 0.75, 1.7); h.key.position.set(-0.1, 2.35, 0.3); h.key.target.position.set(0, 0.7, 0.05); h.key.castShadow = true; h.key.shadow.mapSize.set(1024, 1024); h.key.shadow.bias = -0.0006; scene.add(h.key, h.key.target);
    h.face = new THREE.PointLight(0xfff4e6, 2.2, 5, 1.6); h.face.position.set(0.70, 1.50, 1.45); scene.add(h.face);
  }

  /* ---------------- hospital room ---------------- */
  buildWard() {
    const scene = new THREE.Scene(), h = this.ward = {}; this.sets.ward = { scene }; scene.background = new THREE.Color(0x1d1a1c);
    this.room(scene, { w: 7, h: 3.1, back: -1.7, wall: "#cfc6b2", stripe: "#d4ccba", dot: "#d9d2c2", floor: "#9aa29b", trim: 0x8b8574 });
    h.sky = solid(new THREE.PlaneGeometry(1.7, 1.3), new THREE.MeshBasicMaterial({ toneMapped: false }), -1.75, 1.72, -1.67, scene); h.sky.castShadow = h.sky.receiveShadow = false;
    h.day = this.home.morning; h.sunset = drawnTexture(256, 200, (c, w, t) => { const g = c.createLinearGradient(0, 0, 0, t); g.addColorStop(0, "#5a4a86"); g.addColorStop(0.5, "#e88a5c"); g.addColorStop(1, "#ffd08a"); c.fillStyle = g; c.fillRect(0, 0, w, t); c.fillStyle = "#fff0c0"; c.beginPath(); c.arc(170, 150, 24, 0, 7); c.fill(); c.fillStyle = "#4a3350"; c.beginPath(); c.arc(40, 250, 90, 0, 7); c.arc(210, 262, 86, 0, 7); c.fill(); });
    [[-1.75, 2.40, 1.86, 0.07], [-1.75, 1.04, 1.90, 0.08]].forEach(([x, y, w, t]) => box(w, t, 0.08, 0xf0eadb, x, y, -1.65, scene)); [-2.64, -1.75, -0.86].forEach(x => box(0.05, 1.36, 0.06, 0xf0eadb, x, 1.72, -1.65, scene));
    h.bed = Props.bed(); h.bed.position.set(0.35, 0, -0.35); scene.add(h.bed);
    h.man = Cast.patient(); scene.add(h.man); h.cover = Props.blanket(0x9cc0b8); h.cover.position.set(0.35, 0.62, 0.05); scene.add(h.cover);
    h.monitor = Props.monitor(); h.monitor.position.set(1.42, 1.50, -1.42); h.monitor.rotation.y = -0.35; h.monitor.number = 72; h.monitor.rate = 0.85; scene.add(h.monitor); rod(0.018, 0.018, 1.45, 0xa9b4ba, 1.42, 0.72, -1.45, scene, 0.4);
    /* The tray table over the bed */
    h.tray = new THREE.Group(); scene.add(h.tray); box(0.86, 0.028, 0.44, 0xd9c7a4, 0, 0.955, 0, h.tray, 0.5); rod(0.018, 0.018, 0.92, 0xa9b4ba, 0.50, 0.48, 0, h.tray, 0.4); box(0.05, 0.03, 0.62, 0xa9b4ba, 0.50, 0.03, 0, h.tray); box(0.12, 0.024, 0.05, 0xa9b4ba, 0.46, 0.93, 0, h.tray);
    h.cake = Props.cake(); h.cake.scale.setScalar(0.82); h.cake.position.set(-0.02, 0.97, 0); h.tray.add(h.cake);
    h.small = new THREE.Group(); h.small.position.set(-0.05, 0.97, 0.02); h.tray.add(h.small); rod(0.042, 0.030, 0.045, 0xc8402f, 0, 0.022, 0, h.small); ball(0.047, 0xfff0dc, 0, 0.055, 0, h.small, 1, 0.72, 1); rod(0.0055, 0.0055, 0.075, 0xe8a92f, 0, 0.122, 0, h.small); h.flame = solid(new THREE.SphereGeometry(0.009, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffd98a, toneMapped: false }), 0, 0.176, 0, h.small); h.flame.scale.y = 2; h.flame.castShadow = false; h.flameLight = new THREE.PointLight(0xffa94d, 0, 2.4, 1.8); h.flameLight.position.set(0, 0.24, 0.04); h.small.add(h.flameLight);
    h.daughter = Cast.daughter(); h.son = Cast.son(); h.child = Cast.child(); scene.add(h.daughter, h.son, h.child);
    h.stool = rod(0.17, 0.17, 0.36, 0x8b8574, -0.42, 0.18, 0.02, scene, 0.6);
    h.balloons = [[0xc8402f, 1.62, 1.95, -0.95], [0xe8a92f, 1.86, 2.10, -1.10], [0x2f7f86, 1.95, 1.80, -0.90]].map(b => Props.balloon(b[0], b[1], b[2], b[3], scene));
    h.hemi = new THREE.HemisphereLight(0xfff5e4, 0x6b6357, 1.25); scene.add(h.hemi);
    h.key = this.sun(scene, 0xfff0d0, 2.6, [-3.2, 3.4, 2.4], [0.3, 0.6, -0.2], 2.7);
    h.confetti = this.makeConfetti(scene);
  }
  setWard(weak) {
    const h = this.ward, m = h.man, tilt = weak ? 0.62 : 1.0;
    h.bed.back.rotation.x = tilt; this.lieDown(m, h.bed, tilt); m.hips.position.set(0, 0.70, -0.16);
    m.position.set(0.35, 0, -0.35); m.setMouth(weak ? 0.3 : 0.9); m.closeEyes(weak); m.head.rotation.x = weak ? 0.05 : 0.10;
    const arm = weak ? -0.02 : -0.42; m.armL.rotation.set(arm, 0, 0.22); m.armR.rotation.set(arm, 0, -0.22); m.elbowL.rotation.set(-0.62, 0, -0.35); m.elbowR.rotation.set(-0.62, 0, 0.35);
    h.sky.material.map = weak ? h.sunset : h.day; h.sky.material.needsUpdate = true;
    h.hemi.intensity = weak ? 0.95 : 1.35; h.hemi.color.set(weak ? 0xffe0cc : 0xfff5e4); h.key.color.set(weak ? 0xffb585 : 0xfff0d0); h.key.intensity = weak ? 2.0 : 2.7;
    h.tray.position.set(0.35, 0, weak ? 0.36 : 0.40); h.cake.visible = !weak; h.small.visible = weak; h.cake.burn(weak ? 0 : 1); h.flameLight.intensity = weak ? 0.9 : 0;
    h.balloons.forEach((b, i) => { b.visible = !weak || i === 0; }); h.confetti.visible = !weak; h.stool.visible = weak;
    for (const p of [h.daughter, h.son, h.child]) { p.visible = !weak || p === h.child; p.stand(); p.torso.rotation.set(0, 0, 0); p.head.rotation.set(0, 0, 0); p.armL.rotation.set(-0.5, 0, 0.1); p.armR.rotation.set(-0.5, 0, -0.1); p.elbowL.rotation.set(-1.1, 0, -0.25); p.elbowR.rotation.set(-1.1, 0, 0.25); }
    h.daughter.position.set(-0.52, 0, -0.62); h.daughter.rotation.y = 0.75; h.son.position.set(1.18, 0, -0.62); h.son.rotation.y = -0.72;
    if (weak) { h.child.position.set(-0.42, 0, 0.02); h.child.rotation.y = 1.25; h.child.sit(0.545); h.child.armR.rotation.set(-1.0, 0, -0.1); h.child.elbowR.rotation.x = -0.35; h.child.armL.rotation.set(-1.0, 0, 0.0); h.child.elbowL.rotation.x = -0.35; h.child.setMouth(0.6); }
    else { h.child.position.set(-0.40, 0, 0.42); h.child.rotation.y = 1.15; h.child.setMouth(1); }
  }

  /* ================================================================
     SCENES
  ================================================================ */

  /* 10:00 PM. The night before. */
  opening(done) {
    const h = this.home, g = this.game, heart = g.heart;
    Sound.setMood("story"); this.setHome("opening"); heart.bpm = 70; heart.stopped = false;
    const hold = k => {                                                       // the hand goes to the chest
      const m = h.man, e = smooth(0, 1, k);
      m.armR.rotation.set(lerp(-0.62, -0.78, e), lerp(0, 0.35, e), lerp(-0.42, 0.10, e)); m.elbowR.rotation.set(lerp(-0.72, -2.02, e), 0, lerp(0.10, 0.52, e));
      m.torso.rotation.x = lerp(-0.10, 0.20, e); m.head.rotation.x = lerp(0.12, 0.34, e); m.browAngle(lerp(0.12, 0.45, e));
    };
    const party = t => {
      h.daughter.armL.rotation.x = -2.72 + Math.sin(t * 2.1) * 0.06; h.son.armR.rotation.x = -2.72 + Math.sin(t * 1.7 + 1) * 0.06; h.child.torso.rotation.z = Math.sin(t * 3) * 0.05; h.child.armR.rotation.x = -2.5 + Math.sin(t * 6) * 0.14;
      h.balloons.forEach(b => b.sway(t)); h.banner.rotation.x = Math.sin(t * 1.3) * 0.012; h.clock.set(22, 0, t % 60);
    };
    this.play([
      { set: "home", seconds: 5.4, from: [2.3, 1.62, 5.1, 0.55, 1.28, -0.9, 38], to: [1.55, 1.50, 4.3, 0.42, 1.22, -0.9, 37], fadeIn: 1.1,
        run: t => party(t), lines: [[0.7, "", "10:00 PM, the night before his 100th birthday", 3.2], [3.3, "Grandchild", "One more sleep, Grandpa!", 2.4, 300]] },
      { set: "home", seconds: 4.6, from: [1.55, 1.12, 2.05, -0.72, 0.98, 0.42, 30], to: [1.28, 1.10, 1.86, -0.74, 1.02, 0.42, 27], fadeOut: 0,
        begin: () => { h.man.head.rotation.set(0.16, 0.10, 0); }, run: t => { party(t + 5); h.man.torso.scale.y = 1 + Math.sin(t * 2.2) * 0.006; hold(clamp((t - 2.9) / 1.5, 0, 1)); if (t > 2.9 && !this.said) { this.said = true; h.man.setMouth(-0.35); } } },
      { set: "home", seconds: 2.6, from: [0.42, 1.12, 1.28, -0.72, 1.02, 0.50, 32], to: [-0.52, 0.97, 0.66, -0.80, 0.94, 0.46, 20], fadeIn: 0, fadeOut: 0.5, flash: "#3a0508", ease: k => k * k * k, hand: 0.010,
        begin: () => { this.said = false; this.thump = 0; Sound.setMood("none"); }, run: (t, k) => { hold(1); h.man.closeEyes(t > 0.5); h.man.torso.rotation.x = 0.20 + Math.sin(t * 9) * 0.008; if (t > this.thump) { this.thump += 0.84; Sound.beat(0, 1, 0.7 + k); setTimeout(() => Sound.beat(1, 1, 0.7 + k), 280); } } },
      { set: "heart", seconds: 5.6, fadeIn: 0.5, fadeOut: 0.45, flash: "#3a0508",
        begin: () => { heart.bpm = 72; }, run: (t, k, dt) => {
          this.beatHeart(dt);
          const s = this.heartSet, e = smooth(0.30, 1, k), c = this.camera, far = V2.set(1.7 - t * 0.12, 0.75, 7.2), close = V3.copy(s.target).addScaledVector(s.out, 0.30);
          c.position.lerpVectors(far, close, e); V4.set(0.12, 0.25, 0).lerp(s.target, smooth(0.15, 0.7, k)); c.up.set(0, 1, 0); c.lookAt(V4); c.fov = 38; c.updateProjectionMatrix(); s.mark.visible = k < 0.86;
        }, lines: [[0.8, "", "Inside his chest, an old plaque is about to tear.", 4]] }
    ], done);
  }

  /* Only the last picture of an ending, for the result of an online match. */
  ending(won, blockage) {
    this.lastOnly = true; this.dimTo = 1; this.fadeTo = 0;
    this[won ? "win" : "lose"](blockage, () => {});
    this.lastOnly = false;
  }

  /* The plaque tears. Then the sound comes back. An online match leaves out the room. */
  rupture(done, short = false) {
    const g = this.game, art = g.artery, p = art.plaque, cam = g.camera, h = this.home, cap = g.cap;
    g.hideArms = true; this.fadeTo = 0; this.dimTo = 1; Sound.setMood("none");
    g.strands.clear(); g.arsenal.reset();
    const film = (t, shake) => {
      art.point(p.s - 15 + t * 0.9, p.angle + Math.PI - 0.5, 3.5 - t * 0.5, cam.position); art.point(p.s + 3.5, p.angle, 7.5, V1);
      cam.up.copy(UP); cam.lookAt(V1); cam.rotateZ(Math.sin(this.clock * 31) * shake); cam.rotateX(Math.sin(this.clock * 37) * shake);
    };
    const wound = () => art.point(p.s + 3.5 + rand(-6, 6), p.angle + rand(-0.3, 0.3), 7.6, new THREE.Vector3());
    let quiet = false, torn = false;
    this.play([
      { set: "artery", seconds: 4.9, fadeIn: 0.15, fadeOut: 0.4,
        run: (t, k, dt) => {
          film(t, t < 1.7 ? 0.003 + t * 0.004 : t < 2.6 ? 0 : 0.016 * Math.exp(-(t - 2.6) * 1.8));
          art.capStrength = lerp(cap, 0, smooth(0.1, 1.7, t));
          g.devils.update(Math.min(dt, 0.02));
          if (t > 1.7 && !quiet) { quiet = true; g.heart.stopped = true; }              // one missed heartbeat
          if (t > 2.6 && !torn) { torn = true; g.heart.stopped = false; Sound.tear(); g.fx.flash(wound(), 16, 6, 1.4, 2.6); g.fx.shell(art.point(p.s + 3.5, p.angle, 7, new THREE.Vector3()), 11, 1.0, 0xffb040); art.cells.blast(wound(), 26, 26); for (let i = 0; i < 9; i++) g.fx.sparks(wound(), { count: 26, speed: 15, size: 0.42, life: 1.8, color: [1, 0.62, 0.10], drag: 1.6 }); for (const d of g.devils.list) g.devils.throwBack(d, V1.subVectors(cam.position, d.pos).normalize().multiplyScalar(-1).clone(), 14, 3); }
          if (t > 2.6) { art.tear = smooth(2.6, 3.5, t); if (Math.random() < dt * 22) g.fx.sparks(wound(), { count: 5, speed: 7, size: 0.3, life: 1.6, color: Math.random() < 0.5 ? [1, 0.6, 0.1] : [1, 0.12, 0.08], drag: 1.2 }); }
        } },
      ...(short ? [] : [{ set: "home", seconds: 4.4, from: [1.25, 1.25, 2.55, -0.45, 0.88, 0.30, 34], to: [1.05, 1.20, 2.45, -0.62, 0.86, 0.32, 35], hand: 0.014, fadeOut: 0.45,
        begin: () => {
          this.setHome("collapse"); const m = h.man, c = h.child; m.closeEyes(true); m.setMouth(-0.5); m.browAngle(0.45); Sound.thud();
          c.setMouth(-1); c.browAngle(0.50); for (const x of [h.daughter, h.son]) { x.setMouth(-0.7); x.browAngle(0.45); } c.armL.rotation.set(-1.0, 0, 0.1); c.armR.rotation.set(-1.0, 0, -0.1); c.elbowL.rotation.x = c.elbowR.rotation.x = -0.4; h.phone.visible = true;
          for (const x of [h.daughter, h.son]) { x.armL.rotation.set(-0.3, 0, 0.1); x.armR.rotation.set(-0.3, 0, -0.1); x.head.rotation.x = 0; } h.son.rotation.y = -0.9;
        },
        run: t => {
          const m = h.man, c = h.child, e = smooth(0, 0.75, t);                          // he falls against the arm of the chair
          m.torso.rotation.set(lerp(0.15, 0.30, e), 0.10 * e, lerp(0, -0.46, e)); m.head.rotation.set(lerp(0.2, 0.42, e), 0, lerp(0, -0.40, e)); m.armL.rotation.set(-0.30, 0, 0.20); m.elbowL.rotation.x = -0.35; m.armR.rotation.set(-0.35 * (1 - e), 0, -0.16); m.elbowR.rotation.x = -0.20;
          const r = smooth(0.25, 1.15, t), call = smooth(1.9, 2.5, t);                   // the grandchild runs in, looks, then calls
          c.position.set(lerp(-2.5, -1.02, r), Math.abs(Math.sin(t * 11)) * 0.04 * (1 - smooth(1.0, 1.2, t)), lerp(1.75, 1.22, r)); c.rotation.y = lerp(1.9, 2.75, smooth(0.8, 1.3, t)) - call * 1.72;
          c.legL.rotation.x = Math.sin(t * 11) * 0.6 * (1 - r); c.legR.rotation.x = -c.legL.rotation.x; c.torso.rotation.x = 0.12 * r * (1 - call);
          c.armR.rotation.set(lerp(-1.0, -1.15, call), 0, lerp(-0.1, -0.55, call)); c.elbowR.rotation.x = lerp(-0.4, -2.15, call); c.armL.rotation.set(lerp(-1.0, -0.4, call), 0, 0.12);
          const d = h.daughter, near = smooth(0.9, 2.5, t), step = (1 - smooth(2.2, 2.6, t)) * smooth(0.8, 1.0, t);
          d.position.set(lerp(-0.5, -0.30, near), 0, lerp(-2.0, -0.28, near)); d.rotation.y = lerp(-0.2, -0.75, near); d.legL.rotation.x = Math.sin(t * 9) * 0.5 * step; d.legR.rotation.x = -d.legL.rotation.x; d.torso.rotation.x = 0.30 * near; d.armL.rotation.set(-0.3 - near * 0.7, 0, 0.1); d.armR.rotation.set(-0.3 - near * 0.7, 0, -0.1); d.head.rotation.x = 0.15 * near;
          h.son.position.set(1.35, 0, lerp(-2.0, -1.0, smooth(1.2, 3.4, t))); h.balloons.forEach(b => b.sway(t));
        }, lines: [[0.8, "Grandchild", "Grandpa? Grandpa!", 1.4, 320], [2.3, "Grandchild", "Somebody call an ambulance!", 2, 330]] }]),
      { set: "artery", seconds: 1.0, fadeIn: 0.5, fadeOut: 0, keep: true, begin: () => { g.devils.clear(); art.tear = 1; art.capStrength = 0; g.heart.stopped = false; this.idleRun = dt => { film(4.2 + Math.sin(this.clock * 0.3) * 0.4, 0); this.runArtery(dt); }; }, run: () => { art.tear = 1; art.capStrength = 0; film(4.2, 0); } }
    ], done);
  }

  /* The way to the hospital, shared by both endings. */
  hospital() {
    const c = this.corridor, th = this.theatre, g = this.game;
    return [
      { set: "corridor", seconds: 4.0, from: [0.72, 1.62, 2.75, 0, 0.92, -0.35, 44], to: [-0.55, 1.50, 2.45, 0, 0.95, -0.35, 42], hand: 0.018, fadeIn: 0.7,
        begin: () => { Sound.setMood("none"); Sound.siren(3, 0.02); for (const p of [c.medic, c.nurse]) { p.armL.rotation.set(-0.75, 0, 0.1); p.armR.rotation.set(-0.75, 0, -0.1); p.elbowL.rotation.x = p.elbowR.rotation.x = -0.55; } c.man.closeEyes(true); },
        run: (t, k, dt) => {
          c.move.position.z = (t * 4.4) % 6;
          [c.medic, c.nurse, c.child].forEach((p, i) => { const w = t * 8.6 + i * 1.4; p.legL.rotation.x = Math.sin(w) * 0.55; p.legR.rotation.x = -Math.sin(w) * 0.55; p.kneeL.rotation.x = Math.max(0, -Math.cos(w)) * 0.8; p.kneeR.rotation.x = Math.max(0, Math.cos(w)) * 0.8; p.hips.position.y = 0.90 + Math.abs(Math.sin(w)) * 0.022; });
          c.child.armL.rotation.x = Math.sin(t * 8.6 + 2.8) * 0.6; c.child.armR.rotation.x = -c.child.armL.rotation.x; const j = Math.sin(t * 40) * 0.002; c.bed.position.y = j; c.man.position.y = j; c.cover.position.y = 0.62 + j;
          c.key.intensity = 1.6 + 0.9 * Math.max(0, Math.cos((t * 4.4 / 3) * TAU));
        }, lines: [[0.5, "Paramedic", "Ninety-nine years old. His main heart artery is closing.", 3.2, 180]] },
      { set: "theatre", seconds: 3.6, from: [0.95, 1.30, 1.95, -0.22, 1.34, 0.02, 36], to: [0.72, 1.36, 1.62, -0.28, 1.42, 0.02, 34],
        begin: () => { this.setTheatre(false); th.monitor.onBeat = () => Sound.monitor(); }, run: (t, k, dt) => { th.monitor.tick(dt); th.doctor.head.rotation.x = 0.30 - smooth(1.2, 1.8, t) * 0.16; }, lines: [[0.8, "Doctor", "I have the artery. Balloon, please.", 2.4, 150]] }
    ];
  }
  setTheatre(over) {
    const h = this.theatre, d = h.doctor, n = h.nurse; n.visible = true;
    h.monitor.flat = over; h.monitor.rate = 1.5; h.monitor.number = 128; h.monitor.onBeat = null;
    d.torso.rotation.x = 0.14; d.head.rotation.set(0.30, 0, 0); d.armL.rotation.set(-0.85, 0, 0.05); d.armR.rotation.set(-0.85, 0, -0.05); d.elbowL.rotation.x = d.elbowR.rotation.x = -0.75; d.setMouth(-0.1); d.browAngle(0.05);
    n.torso.rotation.x = 0.10; n.head.rotation.set(0.32, 0, 0); n.armL.rotation.set(-0.8, 0, 0.05); n.armR.rotation.set(-0.8, 0, -0.05); n.elbowL.rotation.x = n.elbowR.rotation.x = -0.7;
    h.key.intensity = 11; h.hemi.intensity = 1.5; h.glass.color.set(0xffffff);
  }

  /* The balloon opens the artery and a stent holds it. */
  rescue(from) {
    const g = this.game, art = g.artery, c = art.clot, cam = g.camera, t0 = this.tools;
    let puffed = false;
    return { set: "artery", seconds: 8.4, fadeOut: 0.8,
      begin: () => {
        g.devils.clear(); g.strands.clear(); g.arsenal.reset(); g.hideArms = true; this.fadeTo = 0; this.dimTo = 1; Shared.uFade.value = 0; Shared.uDim.value = 1;
        art.clot.grow = 1; art.blockage = from; art.tear = 1; art.capStrength = 0; g.heart.stopped = false; g.heart.bpm = 96; g.heart.uneven = 0; g.heart.flow = 0.4;
        t0.balloon.visible = t0.wire.visible = t0.stent.visible = true;
      },
      run: (t, k, dt) => {
        const arrive = smooth(0.2, 2.2, t), blow = smooth(2.9, 5.0, t), empty = smooth(5.7, 6.4, t), leave = smooth(6.3, 7.8, t);
        if (t > 2.9 && !puffed) { puffed = true; Sound.balloon(); }
        art.lean = 1 - arrive; art.blockage = lerp(from, 9, blow); art.plaqueHeight = lerp(5.4, 1.4, blow); g.heart.flow = lerp(0.4, 1.35, empty);
        const slide = -(1 - arrive) * 60 - leave * 70, B = t0.balloon.material.uniforms, W = t0.wire.material.uniforms, S = t0.stent.material.uniforms;
        W.uHead.value = c.s + 15 + slide; t0.wire.visible = leave < 0.98;
        t0.balloon.visible = arrive > 0.97 && leave < 0.4; B.uSize.value = Math.max(0.45, art.openRadius * 0.955 * blow * (1 - empty)) * (blow > 0 ? 1 : 0.9);
        t0.stent.visible = arrive > 0.2; S.uShift.value = -(1 - arrive) * 60; S.uSize.value = Math.max(0.62, blow * art.openRadius * 0.975);
        art.point(c.s - 27 - t * 0.35, art.plaque.angle + Math.PI + 0.55, 4.6, cam.position); art.point(c.s, 0, 0, V1); cam.up.copy(UP); cam.lookAt(V1);
        if (empty > 0 && Math.random() < dt * 30) g.fx.sparks(art.point(c.s + rand(-14, 6), rand(0, TAU), rand(2, 9), new THREE.Vector3()), { count: 2, speed: 3, size: 0.16, life: 1.2, color: [1, 0.8, 0.4] });
      }, lines: [[0.6, "Doctor", "Going in. Easy, easy.", 2.0, 150], [2.9, "Doctor", "Balloon up. Opening the stent.", 2.4, 150], [6.0, "Doctor", "It is holding. We have blood flow.", 2.2, 160]] };
  }

  win(blockage, done) {
    const kind = blockage < 60 ? 0 : blockage < 80 ? 1 : 2, h = this.home, w = this.ward;
    const cheer = (p, t, i) => { p.armL.rotation.set(-1.25 + Math.sin(t * 9 + i) * 0.10, 0, -0.16 + Math.abs(Math.sin(t * 9 + i)) * 0.24); p.armR.rotation.set(-1.25 + Math.sin(t * 9 + i) * 0.10, 0, 0.16 - Math.abs(Math.sin(t * 9 + i)) * 0.24); p.elbowL.rotation.set(-0.95, 0, -0.17); p.elbowR.rotation.set(-0.95, 0, 0.17); p.torso.rotation.z = Math.sin(t * 4.5 + i) * 0.03; };
    const happy = [
      /* He stands and blows out the candles himself. */
      { set: "home", seconds: 8.2, fadeIn: 1.0, fadeOut: 0, keep: true, from: [2.15, 1.42, 3.65, 0.42, 1.12, 0.05, 36], to: [1.75, 1.36, 3.05, 0.42, 1.12, 0.05, 35],
        begin: () => { this.setHome("birthday"); Sound.birthday(); this.birth = 0; this.idleRun = dt => { this.birth += dt; happyRun(this.birth); h.confetti.tick(dt); }; },
        run: (t, k, dt) => { this.birth = t; happyRun(t); h.confetti.tick(dt); }, lines: [[1.0, "Everyone", "Happy birthday!", 2.6, 260], [5.4, "Zandrew", "One hundred. Who wants cake?", 2.8, 130]] },
      /* In the hospital bed with his family around him. */
      { set: "ward", seconds: 8.2, fadeIn: 1.0, fadeOut: 0, keep: true, from: [1.75, 1.55, 3.05, 0.32, 1.06, -0.25, 36], to: [1.35, 1.48, 2.60, 0.32, 1.08, -0.25, 35],
        begin: () => { this.setWard(false); Sound.birthday(); this.birth = 0; w.monitor.onBeat = null; this.idleRun = dt => { this.birth += dt; bedRun(this.birth, dt); }; },
        run: (t, k, dt) => { this.birth = t; bedRun(t, dt); }, lines: [[1.0, "Everyone", "Happy birthday!", 2.6, 260], [5.2, "Zandrew", "You brought the cake here?", 2.8, 130]] },
      /* Late in the day, weak, with one candle on a tray. */
      { set: "ward", seconds: 9.0, fadeIn: 1.4, fadeOut: 0, keep: true, from: [-0.95, 1.42, 2.35, 0.22, 0.98, -0.2, 34], to: [-0.72, 1.36, 1.98, 0.24, 0.98, -0.2, 32],
        begin: () => { this.setWard(true); Sound.birthday(); this.birth = 0; w.monitor.onBeat = null; this.idleRun = dt => { this.birth += dt; weakRun(this.birth, dt); }; },
        run: (t, k, dt) => { this.birth = t; weakRun(t, dt); }, lines: [[3.0, "Grandchild", "You're awake! You did it. You're one hundred.", 3.2, 300], [6.6, "Zandrew", "So I am.", 2.2, 125]] }
    ][kind];
    const happyRun = t => {
      const m = h.man, lean = smooth(2.3, 3.0, t) - smooth(3.9, 4.6, t);
      m.torso.rotation.x = 0.10 + lean * 0.42; m.head.rotation.x = 0.10 + lean * 0.10; m.armL.rotation.set(-0.35 - lean * 0.2, 0, 0.14); m.armR.rotation.set(-0.35 - lean * 0.2, 0, -0.14);
      if (lean > 0.6 && this.lit !== false && t < 5) { this.lit = false; Sound.puff(); } if (t < 1) this.lit = true;
      if (t < 3.05) h.cake.flicker(t); h.cake.burn(t < 3.05 ? 1 : Math.max(0, 1 - (t - 3.05) * 5));
      [h.daughter, h.son, h.child].forEach((p, i) => cheer(p, t, i)); h.child.position.y = Math.abs(Math.sin(t * 5)) * 0.05; h.balloons.forEach(b => b.sway(t));
      if (t > 4.7) { const e = smooth(4.7, 5.3, t); m.armL.rotation.set(lerp(-0.35, -0.75, e), 0, lerp(0.14, 0.75, e)); m.armR.rotation.set(lerp(-0.35, -0.75, e), 0, lerp(-0.14, -0.75, e)); m.head.rotation.y = -0.30 * e; }
    };
    const bedRun = (t, dt) => {
      w.monitor.tick(dt); w.cake.flicker(t); w.confetti.tick(dt); [w.daughter, w.son, w.child].forEach((p, i) => cheer(p, t, i)); w.child.position.y = Math.abs(Math.sin(t * 5)) * 0.04; w.balloons.forEach(b => b.sway(t));
      w.man.head.rotation.set(0.10 + Math.sin(t * 1.4) * 0.03, Math.sin(t * 0.8) * 0.22, 0); const up = smooth(3, 3.8, t); w.man.armR.rotation.x = -0.42 - up * 0.55; w.man.elbowR.rotation.x = -0.62 - up * 1.0; w.man.armR.rotation.z = -0.22 - up * (0.25 + 0.10 * Math.sin(t * 7));
    };
    const weakRun = (t, dt) => {
      w.monitor.tick(dt); w.flame.scale.y = 2 + 0.35 * Math.sin(t * 12); w.flameLight.intensity = 0.85 + 0.15 * Math.sin(t * 11); w.balloons[0].sway(t);
      w.man.closeEyes(t < 2.4 || (t % 4.1) < 0.12); w.man.head.rotation.set(0.05 + smooth(2.4, 3.6, t) * 0.10, -0.42 * smooth(2.8, 4.2, t), 0); w.child.torso.rotation.x = 0.14 + Math.sin(t * 1.6) * 0.02; w.child.head.rotation.x = -0.08;
    };
    Sound.setMood("none");
    this.play([...this.hospital(), this.rescue(blockage), happy], done);
  }

  lose(blockage, done) {
    const th = this.theatre, h = this.home, g = this.game, art = g.artery, cam = g.camera;
    this.fadeTo = 1; this.dimTo = 0.25; Sound.setMood("none");
    this.play([
      /* The last look inside: the artery closes. */
      { set: "artery", seconds: 2.6, fadeIn: 0, fadeOut: 1.0, begin: () => { g.hideArms = true; art.point(art.clot.s - 22, art.plaque.angle + Math.PI, 3, cam.position); art.point(art.clot.s, 0, 0, V1); cam.up.copy(UP); cam.lookAt(V1); }, run: (t, k, dt) => { art.blockage = lerp(blockage, 99, smooth(0, 1.8, t)); g.heart.flow = 0.15 * (1 - k); g.heart.bpm = lerp(120, 40, k); g.devils.update(dt * 0.3); g.strands.update(dt); } },
      ...this.hospital(),
      { set: "theatre", seconds: 3.0, from: [0.72, 1.50, 0.30, 1.06, 1.68, -1.25, 38], to: [0.76, 1.52, 0.08, 1.06, 1.70, -1.25, 36], fadeOut: 0.2,
        begin: () => { this.setTheatre(false); th.nurse.visible = false; th.monitor.onBeat = () => Sound.monitor(); this.flat = false; }, run: (t, k, dt) => { th.monitor.rate = 1.5 - t * 0.6; th.monitor.number = Math.max(18, Math.round(110 - t * 60)); if (t > 1.4 && !this.flat) { this.flat = true; th.monitor.flat = true; Sound.flatline(4.2); } th.monitor.tick(dt); } },
      { set: "theatre", seconds: 6.2, from: [0.46, 1.40, 1.36, -0.52, 1.545, 0.08, 27], to: [0.30, 1.44, 1.10, -0.50, 1.555, 0.08, 25], fadeIn: 0.2, fadeOut: 0.8,
        begin: () => { this.setTheatre(true); Sound.setMood("grief"); th.key.intensity = 7; th.hemi.intensity = 1.05; }, run: (t, k, dt) => {
          const d = th.doctor, up = smooth(1.5, 2.4, t) - smooth(4.6, 5.4, t), low = smooth(4.6, 5.6, t);
          th.monitor.tick(dt); d.head.rotation.set(lerp(0.30, -0.10, up) + low * 0.12, lerp(0, -0.42, up), 0); d.torso.rotation.x = 0.14 - up * 0.10; d.armL.rotation.x = d.armR.rotation.x = lerp(-0.85, -0.35, smooth(0.6, 1.6, t)); d.browAngle(lerp(0.05, 0.42, smooth(0.8, 2, t))); d.closeEyes(low > 0.6 || (t % 3.3) < 0.1);
          if (!this.sad && t > 0.5) { this.sad = true; d.setMouth(-0.6); }
        }, lines: [[2.5, "Doctor", "Time of death, 11:59 PM.", 3.2, 140]] },
      { set: "home", seconds: 5.0, from: [2.05, 1.72, 0.55, 2.62, 1.98, -2.46, 30], to: [2.35, 1.50, 4.35, 0.75, 1.22, -0.9, 37], fadeIn: 1.2, fadeOut: 0, keep: true,
        begin: () => { this.sad = false; this.setHome("empty"); this.idleRun = dt => { h.balloons.forEach(b => b.sway(this.clock)); h.clock.set(23, 59, 30 + (this.clock % 29)); }; }, run: t => { h.clock.set(23, 59, 30 + t); h.balloons.forEach(b => b.sway(this.clock)); } }
    ], done);
  }
}
