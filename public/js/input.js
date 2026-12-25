/* ------------------------------------------------------------------
   input.js
   Mouse and keyboard. While playing, the browser "locks" the mouse so
   it can turn forever. Browsers only allow that soon after a click or a
   key press, so the game asks when Play is pressed and keeps the mouse
   through the opening. If a browser never allows it, the game steers by
   where the mouse is on the screen instead.
------------------------------------------------------------------- */
import { KEY } from "/shared/swimmer.js";
import { Save } from "./base.js";

export const Input = {
  keys: {}, left: false, right: false,
  sensitivity: Save.get("sensitivity", 1),
  locked: false,       // the browser gave the mouse to the game
  noLock: false,       // it will not, so steer without it
  wanted: false,       // the game wants the mouse right now
  mx: 0, my: 0, touched: -1e9, asked: -1e9,

  start(canvas, game) {
    this.canvas = canvas; this.game = game;
    const stop = e => { if (!e.target.closest?.("input")) e.preventDefault(); };
    addEventListener("contextmenu", stop);

    const touch = e => { if (e.code !== "Escape") this.touched = performance.now(); };
    addEventListener("mousedown", touch, true);
    addEventListener("keydown", touch, true);

    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.locked && !this.wanted) document.exitPointerLock();      // the answer came too late
      else if (this.locked) { this.noLock = false; this.ready(); }
      else if (this.game.playing) this.game.pause();                              // the player pressed Esc
      else if (this.game.state === "story" && this.wanted && document.hasFocus()) this.game.story.skip();
    });
    document.addEventListener("pointerlockerror", () => { if (!this.promises) this.refused(); });
    addEventListener("mousemove", e => {
      if (this.locked) {
        /* Some browsers send one huge jump now and then. Ignore it. */
        if (Math.abs(e.movementX) < 350 && Math.abs(e.movementY) < 350) this.game.steer(e.movementX, e.movementY);
      } else { this.mx = e.clientX / innerWidth * 2 - 1; this.my = e.clientY / innerHeight * 2 - 1; }
    });
    addEventListener("mousedown", e => {
      if (!this.game.playing) return;
      if (e.button === 0) this.left = true;
      if (e.button === 2) this.right = true;
      if (e.button === 1) e.preventDefault();
    });
    addEventListener("mouseup", e => { if (e.button === 0) this.left = false; if (e.button === 2) this.right = false; });

    addEventListener("keydown", e => {
      if (this.game.key(e)) { e.preventDefault(); }
      if (this.game.playing) {
        if (!/^F\d+$/.test(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
        this.keys[e.code] = true;
      }
    });
    addEventListener("keyup", e => { this.keys[e.code] = false; });
    addEventListener("blur", () => { this.clear(); if (this.game.playing) this.game.pause(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden && this.game.playing) this.game.pause(); });
  },

  clear() { this.keys = {}; this.left = this.right = false; },

  /* The keys that are held right now, packed into one number. */
  get held() {
    const k = this.keys;
    return (k.KeyW || k.ArrowUp ? KEY.up : 0) | (k.KeyS || k.ArrowDown ? KEY.down : 0) | (k.KeyD || k.ArrowRight ? KEY.right : 0) | (k.KeyA || k.ArrowLeft ? KEY.left : 0) |
      (this.left ? KEY.main : 0) | (this.right ? KEY.second : 0);
  },

  /* Ask for the mouse. "then" runs once the player can steer. */
  lock(then = () => {}) {
    this.clear();
    this.wanted = true; this.then = then; this.tries = 0;
    if (this.locked || this.noLock) this.ready(); else this.ask();
  },
  ask() {
    this.asked = performance.now();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refused(), 1500);                // in case no answer comes
    try {
      const answer = this.canvas.requestPointerLock();
      this.promises = !!(answer && answer.catch);                       // older browsers send an event instead
      if (this.promises) answer.catch(() => this.refused());
    } catch (e) { this.refused(); }
  },
  ready() {
    clearTimeout(this.timer);
    const then = this.then; this.then = null;
    if (then) then();
  },
  refused() {
    clearTimeout(this.timer);
    if (this.locked || !this.then) return;
    const active = navigator.userActivation;
    const justClicked = active ? active.isActive : performance.now() - this.touched < 4500;
    if (!justClicked) { this.then = null; this.game.needClick(); }
    else if (this.tries++ === 0) {
      /* Chrome makes you wait a second after Esc. */
      this.game.pauseNote("One moment. The browser is handing over the mouse.");
      this.timer = setTimeout(() => this.ask(), 1300);
    }
    else { this.noLock = true; this.ready(); }
  },
  /* While steering without the mouse, a click is a good time to ask again. */
  again() { if (!this.locked && performance.now() - this.asked > 3000) { this.wanted = true; this.then = null; this.ask(); } },

  unlock() {
    this.clear();
    this.wanted = false; this.then = null; clearTimeout(this.timer);
    if (document.pointerLockElement) document.exitPointerLock();
  },

  /* Steering without a lock: the farther from the middle, the faster the turn. */
  update(dt) {
    if (!this.game.playing || this.locked || !this.noLock) return;
    const curve = v => Math.sign(v) * Math.max(0, Math.abs(v) - 0.12) ** 1.4;
    this.game.steer(curve(this.mx) * 1300 * dt, curve(this.my) * 1000 * dt);
  }
};
