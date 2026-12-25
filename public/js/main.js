/* ------------------------------------------------------------------
   main.js
   Starts everything: the renderer, the loading screen and the loop that
   runs for every picture.
------------------------------------------------------------------- */
import * as THREE from "three";
import { clamp } from "/shared/numbers.js";
import { $ } from "./base.js";
import { Sound } from "./audio.js";
import { Shared, Textures } from "./materials.js";
import { Input } from "./input.js";
import { Quality } from "./quality.js";
import { Account } from "./account.js";
import { Screens } from "./screens.js";
import { hasSeat, linkedRoom } from "./online.js";
import { Game } from "./game.js";

const Main = {
  last: 0, ratio: 1, manual: /[?&]manual\b/.test(location.search),
  fps: 0, frames: 0, seconds: 0, slow: 0, fast: 0, limit: Infinity,
  place: "artery", other: null, turn: false, lastScene: null,

  start() {
    this.quality = Quality.now;
    const canvas = $("view");
    try {
      if (!canvas.getContext("webgl2", { antialias: this.quality.smooth, powerPreference: "high-performance", alpha: false })) throw new Error("no webgl2");
      this.renderer = new THREE.WebGLRenderer({ canvas, context: canvas.getContext("webgl2"), antialias: this.quality.smooth, alpha: false });
    } catch (e) { Game.state = "error"; Game.screen("error"); $("shade").style.opacity = 0; return; }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setClearColor(0x050001);
    this.renderer.debug.checkShaderErrors = /[?&]check\b/.test(location.search);   // checking is slow, so only do it in tests
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;          // see draw()
    canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); Game.pause(); });
    canvas.addEventListener("webglcontextrestored", () => location.reload());
    this.ratio = this.most;
    this.resize(); addEventListener("resize", () => this.resize());
    Input.start(canvas, Game);
    Game.load = () => this.load();
    Screens.start();
    this.account = Account.start();
    document.addEventListener("click", e => {
      const b = e.target.closest("[data-go]");
      if (b) { Game.go(b.dataset.go); return; }
      if (Game.state === "disclaimer") Game.go("load");
      else if (Game.state === "story") Game.story.skip();
      else if (Game.state === "ready") Game.net.loaded();
      else if (Game.playing) Input.again();
    });
    document.querySelectorAll("nav button").forEach(b => b.addEventListener("mouseenter", () => Sound.move()));
    $("shade").style.opacity = 0;
  },

  get most() { return Math.min(devicePixelRatio || 1, this.quality.ratio); },

  resize() {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    Shared.uScale.value = innerHeight * this.ratio / (2 * Math.tan(78 * Math.PI / 360));
    if (Game.camera) { Game.camera.aspect = innerWidth / innerHeight; Game.camera.updateProjectionMatrix(); }
    if (Game.story && Game.story.resize) Game.story.resize();
  },

  /* Loading. The shaders compile side by side in the background while this
     code builds the shapes, so the slow part of starting is shared out. */
  async load() {
    if (Game.state !== "disclaimer") return;
    Game.state = "loading"; Sound.start(); Game.screen("loading");
    const R = this.renderer, q = this.quality, compiling = [];
    let part = 0, colors;
    const bar = more => { part += more; $("tubeFill").style.width = Math.min(100, part) + "%"; };
    const jobs = [
      ["Mixing the colors",       () => { colors = Textures.prepare(R, q.texture, q.sharp); }],
      ["Building the artery",     () => { Game.build(R, q); compiling.push(R.compileAsync(Game.scene, Game.camera)); }],
      ["Setting up the birthday", () => Game.story.build(0)],
      ["Setting up the hospital", () => { Game.story.build(1); compiling.push(...Game.story.compile(R)); }],
      ["Painting the artery",     () => colors.then(() => Textures.paint())],
      ["Starting the heart",      () => Promise.all(compiling.map(c => c.then(() => bar(30 / compiling.length))))],
      ["Almost there",            () => { this.warmUp(); this.measure(); }]
    ];
    try {
      for (const [text, job] of jobs) {
        $("loadingText").textContent = text; bar(10);
        await new Promise(done => setTimeout(done, 30));
        await job();
      }
    } catch (e) {
      console.error(e); Game.state = "error";
      $("errorText").textContent = "The game could not start: " + e.message; Game.screen("error"); return;
    }
    await this.account;                       // it began long ago, so this never takes extra time
    this.firstScreen();
  },

  /* A link to a room, or a match you just fell out of, opens the online part at once. */
  firstScreen() {
    const code = linkedRoom();
    if (code) history.replaceState(null, "", location.pathname);
    if (hasSeat()) return Game.menu(() => { Game.screen("online"); Screens.open("online"); Screens.say("online", "Going back to your room."); Game.net.wanted = true; Game.net.connect(); });
    if (code) return Game.menu(() => { Game.screen("online"); Screens.open("online"); $("roomCode").value = code; Screens.say("online", `Press Join to enter room ${code}.`); });
    Game.menu();
  },

  /* Draw every scene once into a single pixel, so nothing stutters the first time. */
  warmUp() {
    const R = this.renderer, undo = [], story = Game.story;
    const set = (o, key, value) => { const was = o[key]; if (was !== value) { o[key] = value; undo.push(() => { o[key] = was; }); } };
    Game.scene.traverse(o => { set(o, "visible", true); if (o.isInstancedMesh) set(o, "count", Math.max(1, o.count)); });
    for (const name in story.sets) story.sets[name].scene.traverse(o => set(o, "frustumCulled", false));
    R.setScissor(0, 0, 1, 1); R.setScissorTest(true);
    R.render(Game.scene, Game.camera);
    for (const name in story.sets) { R.shadowMap.needsUpdate = true; R.render(story.sets[name].scene, story.camera); }
    R.setScissorTest(false);
    undo.reverse().forEach(f => f());
  },

  /* How sharp can the picture be? Draw the menu a few times and time it. */
  measure() {
    const R = this.renderer, gl = R.getContext(), dot = new Uint8Array(4);
    const draw = () => { R.render(Game.scene, Game.camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dot); };
    this.resize(); Game.menuView(1 / 60); draw();
    const from = performance.now(); let n = 0;
    while (n < 8 && performance.now() - from < 150) { draw(); n++; }
    const cost = (performance.now() - from) / n, wanted = 10;      // milliseconds. The rest of a frame is for everything else.
    if (cost > wanted) this.ratio = clamp(this.most * Math.sqrt(wanted / cost), this.quality.least, this.most);
    this.resize();
  },

  frame(now) {
    if (!this.manual) requestAnimationFrame(t => this.frame(t));
    const real = (now - this.last) / 1000 || 0.016;
    this.last = now;
    this.step(Math.min(0.05, real));
    this.remember();
    if (real < 0.5) this.count(real);
    this.draw();
  },

  /* The artery and the rooms do not cost the same to draw, so each keeps its own sharpness. */
  remember() {
    if (!Game.view) return;
    const place = Game.view.scene === Game.scene ? "artery" : "rooms";
    if (place === this.place) return;
    const now = { ratio: this.ratio, limit: this.limit }, then = this.other || now;
    this.other = now; this.place = place;
    this.limit = then.limit; this.slow = this.fast = this.frames = this.seconds = 0;
    if (then.ratio !== this.ratio) { this.ratio = then.ratio; this.resize(); }
  },

  /* Count the frames, once a second. */
  count(dt) {
    this.frames++; this.seconds += dt;
    if (this.seconds < 1) return;
    this.fps = this.frames / this.seconds; this.frames = this.seconds = 0;
    if (Game.view && (!Game.paused || Game.online) && Game.state !== "loading") this.adapt();
    const c = this.renderer.domElement;
    if (!$("screens").querySelector(".settings").closest(".screen").hidden || Game.paused)
      document.querySelectorAll(".speed").forEach(p => { p.textContent = `Now ${Math.round(this.fps)} frames per second at ${c.width} x ${c.height}. Changing the graphics reloads the game.`; });
  },

  /* If the computer cannot keep up, draw fewer pixels. If there is room, draw more,
     but not as many as the last time that was too slow. */
  adapt() {
    if (this.fps < 48) {
      this.fast = 0;
      if (++this.slow < 2 || this.ratio <= this.quality.least) return;
      this.slow = 0; this.limit = this.ratio * 0.97;
      this.ratio = Math.max(this.quality.least, this.ratio * 0.88); this.resize();
    } else {
      this.slow = 0;
      if (this.fps < 57 || ++this.fast < 5) return;
      this.fast = 0; this.limit *= 1.05;                 // the busy moment may be over by now
      const next = Math.min(this.most, this.limit, this.ratio * 1.06);
      if (next > this.ratio + 0.004) { this.ratio = next; this.resize(); }
    }
  },

  step(dt) { if (Game.view && (!Game.paused || Game.online)) Game.update(dt); },
  draw() {
    if (!Game.view || Game.state === "loading") return;
    const { scene, camera } = Game.view;
    /* Only the rooms have shadows. Drawing them for every second picture is enough. */
    this.turn = !this.turn;
    this.renderer.shadowMap.needsUpdate = this.turn || this.manual || scene !== this.lastScene;
    this.lastScene = scene;
    this.renderer.render(scene, camera);
  }
};

Main.start();
if (!Main.manual && Main.renderer) requestAnimationFrame(t => { Main.last = t; Main.frame(t); });

/* For the tests, and for curious people in the browser's console. */
window.Plaque = { Game, Main, Input, Screens, Account };
