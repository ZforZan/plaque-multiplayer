/* ------------------------------------------------------------------
   quality.js
   How much detail the game draws.
------------------------------------------------------------------- */
import { Save } from "./base.js";

/* ratio: how many pixels to draw for each pixel of the page, at most and at least.
   smooth: soften jagged edges. It looks good but costs a lot on small graphics chips. */
export const QUALITY = {
  low:    { label: "Low",    texture: 512,  sharp: 2, cells: 100, round: 20, dust: 220, sparks: 420, plaque: 52, clotAlong: 56, clotAround: 80,  ratio: 0.8, least: 0.5,  smooth: false },
  medium: { label: "Medium", texture: 1024, sharp: 4, cells: 150, round: 28, dust: 320, sparks: 600, plaque: 66, clotAlong: 72, clotAround: 100, ratio: 1.5, least: 0.65, smooth: false },
  high:   { label: "High",   texture: 1024, sharp: 8, cells: 180, round: 34, dust: 420, sparks: 800, plaque: 76, clotAlong: 84, clotAround: 116, ratio: 2,   least: 0.8,  smooth: true }
};

export const Quality = {
  name: QUALITY[Save.get("quality", "medium")] ? Save.get("quality", "medium") : "medium",
  get now() { return QUALITY[this.name]; }
};
