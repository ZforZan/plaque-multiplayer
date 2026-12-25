/* ------------------------------------------------------------------
   game.js
   The middle of everything in the browser. It moves between the screens,
   gives your keys to the round and draws what the round says.

   A round comes from shared/round.js. In a solo game it runs right here.
   In an online game it is a copy of the round on the server (see online.js).

   Solo:   menu > opening > PHASE 1 > the plaque tears > choose a skill
           > PHASE 2 > ending > results
------------------------------------------------------------------- */
import * as THREE from "three";
import { clamp, damp } from "/shared/numbers.js";
import { DIFFICULTIES } from "/shared/config.js";
import { Round } from "/shared/round.js";
import { ACT } from "/shared/swimmer.js";
import { $, Save, UP, V1, V2 } from "./base.js";
import { Sound } from "./audio.js";
import { Shared } from "./materials.js";
import { Artery } from "./artery.js";
import { Effects } from "./effects.js";
import { Devils } from "./devils.js";
import { Strands } from "./strands.js";
import { Attacks } from "./attacks.js";
import { Body } from "./body.js";
import { Others } from "./others.js";
import { Hud } from "./hud.js";
import { Happenings } from "./happenings.js";
import { Story } from "./story.js";
import { Input } from "./input.js";
import { Account } from "./account.js";
import { Screens } from "./screens.js";
import { Online } from "./online.js";

const HINTS = {
  angel: [["move", ["W", "A", "S", "D"], "Swim"], ["main", ["Left click"], "Shoot"], ["second", ["Right click"], "Close hit"], ["dash", ["Shift"], "Dash"], ["skills", ["Q", "E", "R"], "Skills"]],
  devil: [["move", ["W", "A", "S", "D"], "Swim"], ["main", ["Left click"], "Bite"], ["second", ["Right click"], "Spike"], ["dash", ["Shift"], "Dash"], ["skills", ["Q", "E", "R"], "Skills"]]
};
const WELCOME = {
  angel: [["The Rupture", "Guard the plaque. Stop the Devil cells before they reach it."], ["The Blockage", "Cut the strands and clear the clot. Keep the blockage below 90%."]],
  devil: [["The Rupture", "Swim to the yellow plaque. Bite it and drill into it."], ["The Blockage", "Spin strands across the clot. Push the blockage to 90%."]]
};

export const Game = {
  state: "disclaimer",     // which screen or scene is running
  paused: false,
  online: null,            // the online match while there is one
  round: null, me: null,   // the round that is drawn, and your own cell in it
  hideArms: false,
  acts: 0,                 // skills pressed since the last picture
  clockTime: 0,
  levelIndex: 0,

  get playing() { return !this.paused && (this.state === "phase1" || this.state === "phase2" || this.state === "online"); },
  get level() { return DIFFICULTIES[this.levelIndex]; },
  get heart() { return this.round.heart; },
  get cap() { return this.round.cap; },
  get showNames() { return this.state === "online"; },

  /* ---------------- building the world ---------------- */
  build(renderer, quality) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(78, innerWidth / innerHeight, 0.05, 260);
    this.scene.add(this.camera);
    this.view = { scene: this.scene, camera: this.camera };
    this.artery = new Artery();
    this.artery.build(this.scene, quality);
    this.fx = new Effects(this.scene, quality.sparks);
    this.devils = new Devils(this, this.scene);
    this.strands = new Strands(this, this.scene);
    this.arsenal = new Attacks(this, this.scene);
    this.others = new Others(this, this.scene);
    this.player = new Body(this, this.camera);
    this.hud = new Hud(this);
    this.happenings = new Happenings(this);
    this.setLevel(Save.get("level", 0));
    this.soloRound();
    this.story = new Story(this);
    this.net = new Online(this);
  },
  setLevel(i) { this.levelIndex = clamp(i | 0, 0, 3); if (this.level.locked && !Save.get("leftMain", false)) this.levelIndex = 2; },

  /* Draw another round from now on. */
  show(round, me) {
    this.round = round; this.me = me;
    this.artery.use(round.tube);
    round.heart.onBeat = (part, flow) => Sound.beat(part, flow);
    this.hud.last = {}; this.hud.teamKey = null;
  },
  soloRound() {
    const round = new Round({ level: this.levelIndex, players: [{ id: "me", name: "You", side: "angel" }], cover: this.artery.cells, onEvent: e => this.event(e) });
    this.show(round, round.players[0]);
  },

  /* Something happened in the round. */
  event(e) {
    if (e.type === "torn" && !this.online) return this.rupture();
    if (e.type === "over" && !this.online) return this.finish(e.held);
    if (this.state === "phase1" || this.state === "phase2" || this.state === "online") this.happenings.get(e);
  },
  /* Online, blood cells are only scenery, so the picture pushes them. In a solo game the rules do it. */
  push(place, radius, power) { if (this.online) this.artery.cells.blast(place, radius, power); },

  /* ---------------- screens ---------------- */
  screen(name) {
    document.querySelectorAll(".screen").forEach(s => { s.hidden = s.id !== "s-" + name; });
    const first = name && document.querySelector(`#s-${name} nav button, #s-${name} [data-first]`);
    if (first && name !== "results" && name !== "matchend") first.focus({ preventScroll: true });
    document.body.classList.toggle("playing", !name && (this.state.startsWith("phase") || this.state === "online"));
    document.body.classList.toggle("covered", !!name);
    this.shown = name;
  },

  /* Fade to black, change something, fade back. */
  fade(change, seconds = 0.45) {
    const shade = $("shade");
    shade.style.transitionDuration = seconds + "s"; shade.style.opacity = 1;
    clearTimeout(this.fadeTimer);
    this.fadeTimer = setTimeout(() => { change(); requestAnimationFrame(() => { shade.style.opacity = 0; }); }, seconds * 1000 + 40);
  },

  menu(then = () => this.screen("menu")) {
    Input.unlock(); Sound.hush(false);
    this.fade(() => { Input.unlock(); this.quiet(); then(); Screens.menu(); });
  },
  /* The slow view behind the menus. */
  quiet() {
    this.paused = false; this.state = "menu"; this.online = null;
    this.resetWorld();
    this.hud.show(false); this.hud.clearCaption(); this.others.hide();
    this.view = { scene: this.scene, camera: this.camera };
    this.hideArms = true; this.menuTime = 0;
    Sound.setMood("menu");
  },

  /* A button on any screen was used. */
  go(where) {
    Sound.click();
    const plain = { controls: "controls", difficulty: "difficulty", online: "online", board: "board", account: "account" }[where];
    if (where === "load") return this.load();
    if (where === "play" || where === "again") return this.begin();
    if (where === "restart") { Sound.hush(false); return this.begin(true); }
    if (plain) { if (this.state === "results") this.quiet(); this.screen(plain); Screens.open(plain); return; }
    if (where === "menu") { if (this.state === "menu") { this.screen("menu"); Screens.menu(); return; } return this.menu(); }
    if (where === "quit") return this.menu();
    if (where === "resume") return this.resume();
    if (where === "back") return Screens.back();
    this.net.go(where);
  },

  pause() {
    if (!this.playing) return;
    this.paused = true; Input.unlock();
    if (this.online) { this.screen("away"); return; }        // an online match goes on without you
    Sound.hush(true);
    this.pauseNote(""); this.screen("pause");
  },
  resume() { Input.lock(() => this.unpause()); },
  unpause() {
    this.paused = false; Sound.hush(false);
    this.screen(null);
    if (this.onStart) { this.onStart(); this.onStart = null; }
  },
  pauseNote(text) { $("pauseNote").textContent = $("awayNote").textContent = text; },

  /* A solo phase starts when the player can steer, so no Devil cell gets a head start. */
  startWithMouse(onStart) {
    this.paused = true; this.onStart = onStart;
    Input.lock(() => this.unpause());
  },
  /* The browser wants a click before it hands over the mouse. */
  needClick() {
    if (this.online) { if (this.state === "online") { this.paused = true; this.screen("away"); this.pauseNote("Click Resume to steer with the mouse."); } return; }
    if (!this.state.startsWith("phase")) return;          // still in the opening. The phase asks again.
    this.paused = true; Sound.hush(true);
    this.screen("pause"); this.pauseNote("Click Resume to steer with the mouse.");
  },

  /* Keys that work outside of swimming. Returns true if the key was used. */
  key(e) {
    const code = e.code, typing = e.target.matches?.("input:not([type=range])");
    if (typing) { if (code === "Escape") e.target.blur(); return false; }
    if (e.repeat && !this.playing) return false;
    if (this.state === "disclaimer") { if (code !== "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) { this.go("load"); return true; } return false; }
    if (this.state === "story") { if (code === "Space" || code === "Enter" || code === "Escape") { this.story.skip(); return true; } return false; }
    if (this.paused && (code === "Escape" || code === "KeyP")) { this.resume(); return true; }
    if (this.state === "upgrade" && /^Digit[1-4]$/.test(code)) { Screens.pickUpgrade(Number(code.slice(5)) - 1); return true; }
    if (this.online && !this.playing && this.net.key(code)) return true;
    if (!this.playing) {
      if (code === "ArrowDown" || code === "ArrowUp") {
        const list = [...document.querySelectorAll(".screen:not([hidden]) button:not([aria-disabled=true]):not([disabled])")];
        const i = list.indexOf(document.activeElement);
        list[(i + (code === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus(); Sound.move();
        return true;
      }
      if (code === "Escape" && this.state === "menu") { Screens.back(); return true; }
      return false;
    }
    if (e.repeat) return true;
    if (code === "KeyP" || code === "Escape") { this.pause(); return true; }
    if (code === "ShiftLeft" || code === "ShiftRight" || code === "Space") { this.acts |= ACT.dash; return true; }
    const act = { KeyQ: "q", KeyE: "e", KeyR: "r" }[code];
    if (act) { this.pressSkill(act); return true; }
    return false;
  },
  pressSkill(act) {
    const me = this.me, el = $("skills").querySelector(".skill." + act), id = el?.dataset.id;
    this.acts |= ACT[act];
    if (me.alive && me.wait[id] > 0.15) Sound.notReady();
    else if (me.alive && id) this.hud.press(id);
    this.hud.hintDone("skills");
  },

  steer(dx, dy) {
    if (!this.playing || !this.me.alive) return;
    const k = 0.0022 * Input.sensitivity;
    this.me.turn(this.me.yaw - dx * k, this.me.pitch - dy * k);
  },

  /* ---------------- a solo game ---------------- */
  resetWorld() {
    this.soloRound();
    this.devils.clear(); this.strands.clear(); this.fx.clear(); this.arsenal.reset(); this.player.reset();
    const a = this.artery;
    a.tear = 0; a.capStrength = 100;
    this.story.hideTools();
    a.plaqueMesh.visible = a.capMesh.visible = true;
    this.acts = 0; this.gnawed = 100;
    this.heart.bpm = 66;
    Shared.uDim.value = 1; Shared.uFade.value = 0;
  },

  begin(skipOpening) {
    this.online = null;
    this.ticket = Account.startSolo(this.levelIndex);
    Input.lock();                                         // now, because the player just clicked
    this.fade(() => {
      this.resetWorld(); this.others.hide();
      this.screen(null); this.hud.show(false);
      if (skipOpening) this.startPhase1();
      else { this.state = "story"; this.story.opening(() => this.fade(() => this.startPhase1(), 0.3)); }
    });
  },

  /* What both modes do when a phase begins. */
  enterPhase(phase) {
    this.view = { scene: this.scene, camera: this.camera };
    this.hideArms = false; this.acts = 0;
    if (phase === 2) { this.artery.tear = 1; this.artery.capStrength = 0; } else { this.artery.tear = 0; this.gnawed = 100; }
    this.hud.setPhase(phase); this.hud.setUpgrade(phase === 2 ? this.me.upgrade : null); this.hud.show(true); this.screen(null);
    this.hud.hints(phase === 1 ? HINTS[this.me.side] : []);
    Sound.setMood("phase" + phase);
  },
  welcome(phase) { this.hud.banner(...WELCOME[this.me.side][phase - 1]); },

  startPhase1() {
    this.round.startPhase1();
    this.state = "phase1"; this.enterPhase(1);
    this.startWithMouse(() => this.welcome(1));
  },

  rupture() {
    const round = this.round, row = round.carry;
    this.state = "story"; Input.unlock();
    this.stats = { capLeft: Math.round(round.cap), start: row.blockage };
    round.haloLeft = 0;
    this.hud.show(false); this.hud.clearCaption();
    this.story.rupture(() => this.fade(() => {
      this.state = "upgrade";
      this.view = { scene: this.scene, camera: this.camera };
      Screens.showUpgrades("angel", round.upgradesFor(this.me).map(u => u.id), this.stats.capLeft, row.blockage, id => this.startPhase2(id));
      this.screen("upgrade");
    }, 0.3));
  },

  startPhase2(upgrade) {
    this.state = "leaving";
    Input.lock();
    this.fade(() => {
      this.fx.clear(); this.arsenal.reset(); this.player.reset(); this.strands.clear();
      this.me.upgrade = upgrade;
      this.round.startPhase2();
      this.state = "phase2"; this.enterPhase(2);
      this.startWithMouse(() => this.welcome(2));
    });
  },

  finish(won) {
    this.state = "story"; Input.unlock();
    this.hud.show(false); this.hud.clearCaption();
    const { kills, strandsCut, knockouts } = this.me.stats, level = this.level;
    const s = Object.assign(this.stats, { kills, strandsCut, knockouts, final: Math.min(100, Math.round(this.round.blockage)) });
    /* 89.6% must not be shown as a loss, so a game that was held never reads 90%. */
    if (won) s.final = Math.min(89, s.final);
    let unlocked = false;
    if (won && level.id === "widowmaker" && !Save.get("leftMain", false)) { Save.set("leftMain", true); unlocked = true; }
    const saved = Account.finishSolo(this.ticket, { held: won, cap: s.capLeft, blockage: Math.min(100, Math.round(this.round.blockage * 10) / 10), kills, strandsCut, knockouts });
    this.round.haloLeft = 0;
    this.story[won ? "win" : "lose"](this.round.blockage, () => {
      this.state = "results";
      Screens.showResults(won, s, level, unlocked, saved);
      this.screen("results");
    });
  },

  /* ---------------- every frame ---------------- */
  update(dt) {
    Shared.uTime.value += dt; this.clockTime += dt;
    if (this.online) return this.net.update(dt);
    if (this.state === "story") { this.story.update(dt); return; }
    if (this.state === "menu" || this.state === "disclaimer" || this.state === "loading") { if (this.artery) this.menuView(dt); return; }
    if (this.state === "results" || this.state === "upgrade" || this.state === "leaving") { this.story.idle(dt); return; }
    if (!this.playing) return;
    this.move(dt);
    this.round.step(dt);
    if (this.playing) this.draw(dt);
  },

  /* Give what you hold and press to the round. */
  move(dt) {
    Input.update(dt);
    const me = this.me, keys = this.playing ? Input.held : 0, acts = this.playing ? this.acts : 0;
    this.acts = 0;
    if (keys & 15) this.hud.hintDone("move"); if (keys & 16) this.hud.hintDone("main"); if (keys & 32) this.hud.hintDone("second");
    const end = this.round.command(me, { keys, acts, yaw: me.yaw, pitch: me.pitch, dt });
    if (end) this.hud.edge(end === "strong" ? "The incoming blood is too strong here" : "Too narrow and dark to go on");
  },

  /* Draw the round. */
  draw(dt) {
    const r = this.round, me = this.me, art = this.artery;
    this.player.draw(dt);
    this.devils.draw(dt); this.strands.draw(dt); this.arsenal.draw(dt); this.others.draw(dt); this.fx.update(dt);
    if (r.phase === 1) {
      art.capStrength = r.cap;
      const u = art.capMesh.material.uniforms.uBite;                     // gnawing lights the cap up a little
      u.value = Math.min(1, u.value + Math.max(0, this.gnawed - r.cap) * 0.6); this.gnawed = r.cap;
    }
    art.update(dt, r.heart, this.camera);

    /* Danger zone and knock-out look. A Devil player likes the danger zone. */
    const out = me.alive ? 0 : 1, danger = me.side === "angel" ? r.danger : 0;
    Shared.uFade.value = damp(Shared.uFade.value, Math.max(out * 0.9, danger * 0.75), 4, dt);
    Shared.uDim.value = damp(Shared.uDim.value, 1 - Math.max(out * 0.55, danger * 0.45), 4, dt);
    Sound.update(r.heart.surge, r.heart.flow, Math.max(danger, out * 0.6), true);
    this.hud.update(dt);
  },

  /* The slow swim behind the main menu. */
  menuView(dt) {
    this.menuTime = (this.menuTime || 0) + dt;
    const t = this.menuTime, art = this.artery, p = art.plaque, cam = this.camera;
    this.heart.update(dt);
    art.point(p.s - 21 + Math.sin(t * 0.13) * 5, p.angle + Math.PI + Math.sin(t * 0.17) * 0.5, 4.6 + Math.sin(t * 0.21) * 1.2, cam.position);
    art.point(p.s + 6, p.angle + 0.15 * Math.sin(t * 0.11), 3.2, V1);
    cam.up.copy(UP); cam.lookAt(V1);
    /* Look a little to the left of the plaque, so it sits beside the title. */
    cam.rotateY(0.62 * clamp((innerWidth / innerHeight - 1) / 0.78, 0, 1));
    cam.updateMatrixWorld();
    Shared.uLamp.value.copy(cam.position).add(V2.set(1.5, 2.4, 0));
    this.player.moveArms(dt);
    this.fx.update(dt);
    this.arsenal.drawHalo();
    art.update(dt, this.heart, cam);
    Sound.update(this.heart.surge * 0.6, 1, 0, true);
    this.hud.tickCaption(dt);
  }
};
