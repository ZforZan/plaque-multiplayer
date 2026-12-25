/* ------------------------------------------------------------------
   heart.js
   Zandrew's heartbeat. It moves the blood, the light and the sound.

   In most of the body blood surges when the heart squeezes. Heart
   arteries are different: the squeeze pinches them, so their surge
   comes just after, while the heart relaxes.
------------------------------------------------------------------- */
import { clamp, damp, smooth } from "./numbers.js";

export class Heart {
  constructor(dice) {
    this.dice = dice;
    this.bpm = 72;
    this.uneven = 0;       // 0 is steady, 0.35 is a struggling heart
    this.time = 0;
    this.length = 60 / this.bpm;
    this.surge = 0;        // 0 to 1, how strong the push is right now
    this.waveS = -99;      // where the pulse wave is inside the artery
    this.flow = 1;         // falls when the artery is almost closed
    this.stopped = false;
    this.done = {};
    this.onBeat = null;    // called with 0 for "lub" and 1 for "dub"
  }

  update(dt) {
    if (this.stopped) { this.surge = damp(this.surge, 0, 5, dt); this.waveS = -99; return; }
    this.time += dt;
    const lub = 0.02, dub = this.length * 0.34, surge = dub + 0.05;
    if (this.time > lub && !this.done.lub) { this.done.lub = true; this.onBeat?.(0, this.flow); }
    if (this.time > dub && !this.done.dub) { this.done.dub = true; this.onBeat?.(1, this.flow); }
    const t = this.time - surge;
    if (t > 0) {
      this.surge = smooth(0, 0.07, t) * Math.exp(-Math.max(0, t - 0.07) * 4.2);
      this.waveS = 20 + t * 330;
    } else {
      this.surge = damp(this.surge, 0, 9, dt);
      this.waveS = -99;
    }
    if (this.time >= this.length) {
      this.time -= this.length;
      this.length = (60 / this.bpm) * (1 + this.dice.between(-this.uneven, this.uneven));
      this.done = {};
    }
  }

  /* 0 to 1 position in the current beat, for the monitor line on screen. */
  get position() { return clamp(this.time / this.length, 0, 1); }
}
