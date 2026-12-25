/* ------------------------------------------------------------------
   happenings.js
   The rules only say what happened. This file turns that into light,
   sound and messages. It is the same for a solo and an online game.
------------------------------------------------------------------- */
import * as THREE from "three";
import { CONFIG } from "/shared/config.js";
import { Sound } from "./audio.js";

const AT = new THREE.Vector3(), TO = new THREE.Vector3(), END = new THREE.Vector3();
const gold = [1, 0.7, 0.3], violet = [0.62, 0.22, 1.0], red = [1.0, 0.20, 0.10];

export class Happenings {
  constructor(game) { this.game = game; }

  get(e) {
    const g = this.game, me = g.me, who = i => g.round.players[i];
    if (!this[e.type] || !me) return;
    const mine = e.by === me.index, by = e.by >= 0 ? who(e.by) : null;
    if (e.p) AT.set(...e.p);
    this[e.type](e, { g, me, mine, by, fx: g.fx, hud: g.hud, body: g.player, who, look: by && !mine ? g.others.look(by) : null, far: e.p ? AT.distanceTo(me.pos) : by ? by.pos.distanceTo(me.pos) : 0 });
  }
  shake(fx, k) { fx.shake = Math.min(1, fx.shake + k); }

  /* ---------------- attacks ---------------- */
  shot(e, { mine, look, body, fx, far }) {
    if (mine) { body.kick[e.hand] = 1; Sound.shoot(); } else { look.power = 1; Sound.away(far, () => Sound.shoot()); }
    fx.sparks(AT, { count: 3, speed: 3, size: 0.07, life: 0.18, color: [1, 0.75, 0.35], dir: TO.set(...e.d), spread: 0.6 });
    if (mine) fx.flash(AT, 1.3, 0.85, 0.35, 16);
  }
  spike(e, { mine, look, body, fx, far }) {
    if (mine) { body.hand = 1 - body.hand; body.kick[0] = body.kick[1] = 1; Sound.spike(); } else { look.power = 1; look.lunge = 0.5; Sound.away(far, () => Sound.spike()); }
    fx.sparks(AT, { count: 6, speed: 6, size: 0.10, life: 0.3, color: violet, dir: TO.set(...e.d), spread: 0.5 });
  }
  hit(e, { mine, hud, fx, far }) {
    const colors = { cell: [1, 0.8, 0.45], strand: [1, 0.6, 0.4], blood: [1, 0.25, 0.15], wall: [1, 0.5, 0.3], spike: violet };
    if (colors[e.kind] && far < 45) fx.sparks(AT, { count: e.kind === "strand" || e.kind === "wall" ? 4 : 6, speed: 6, size: 0.12, life: 0.3, color: colors[e.kind] });
    if (mine && (e.kind === "cell" || e.kind === "strand" || e.kind === "slash" || e.kind === "spike")) hud.hitMark(e.kill);
  }
  close(e, { g, mine, by, look, body, fx, hud, far }) {
    g.arsenal.swing(by); g.push(AT.copy(by.pos).addScaledVector(by.forward, 2.5), 3.6, 14);
    if (!mine) { look.power = 1; look.lunge = 0.7; Sound.away(far, () => Sound.close()); return; }
    body.swing = 1; Sound.close();
    if (e.hits) { this.shake(fx, 0.22); hud.hitMark(); fx.flash(AT, 4, 2.4, 0.9, 12); }
  }
  bite(e, { g, mine, by, look, body, fx, hud, far }) {
    g.arsenal.swing(by);
    if (!mine) { look.power = 1; look.lunge = 1; Sound.away(far, () => Sound.close()); return; }
    body.hand = 1 - body.hand; body.swing = 1; e.hits ? Sound.bite() : Sound.close();
    if (e.hits) { this.shake(fx, 0.18); hud.hitMark(); fx.flash(AT.copy(by.pos).addScaledVector(by.forward, 2.4), 2.4, 0.8, 3.0, 12); }
  }
  slash(e, { mine, look, body, fx, far }) {
    if (!mine) { look.power = 1.6; Sound.away(far, () => Sound.slash()); return; }
    body.cross = 1; Sound.slash(); this.shake(fx, 0.25);
  }
  burst(e, { g, mine, look, body, fx, far }) {
    fx.shell(AT, e.radius, 0.7, 0xff8a2a); fx.shell(AT, e.radius * 0.7, 0.5, 0xffd080); fx.flash(AT, 12, 6, 2, 4.5);
    fx.sparks(AT, { count: 90, speed: 34, size: 0.24, life: 0.8, color: [1, 0.55, 0.18], drag: 3.2 });
    g.push(AT, e.radius, 34);
    if (mine) { body.spread = 1; Sound.burst(); this.shake(fx, 0.6); } else { look.power = 2; Sound.away(far * 0.6, () => Sound.burst()); this.shake(fx, 0.3 / (1 + far / 10)); }
  }
  halo(e, { g, me, mine, look, body, fx, hud }) {
    fx.shell(AT, 13, 0.9, 0xffd070); fx.flash(AT, 14, 9, 3, 2.2); fx.sparks(AT, { count: 70, speed: 16, size: 0.2, life: 1.3, color: [1, 0.78, 0.3] });
    if (mine) body.raise = 1; else look.power = 2;
    Sound.halo();
    if (me.side === "angel") hud.pop(g.round.phase === 1 ? "The plaque is protected" : "The clot stops growing");
    else hud.pop(g.round.phase === 1 ? "Halo Guard! The plaque cannot be hurt" : "Halo Guard! The clot stopped growing");
  }
  haloEnd() { Sound.haloEnd(); }
  dash(e, { mine, me, fx, hud, look, far }) {
    if (!mine) { look.power = 0.8; Sound.away(far, () => Sound.dash(e.surge)); return; }
    Sound.dash(e.surge); hud.hintDone("dash");
    if (e.surge) hud.pop("With the surge");
    fx.sparks(AT.addScaledVector(me.forward, 0.5), { count: 14, speed: 9, size: 0.10, life: 0.5, color: me.side === "angel" ? gold : violet, dir: TO.copy(me.dashDir).multiplyScalar(-1), spread: 0.7 });
  }
  drill(e, { mine, me, hud, fx, far }) {
    fx.sparks(AT, { count: 30, speed: 9, size: 0.24, life: 0.9, color: [1, 0.7, 0.14] });
    Sound.away(far * 0.5, () => Sound.bite());
    if (mine) hud.pop("Drilling. Hold on!"); else if (me.side === "angel" && me.hidden <= 0) hud.pop("A Devil player is drilling into the plaque");
  }
  spin(e, { mine, body, look }) { if (mine) body.spread = 1; else look.power = 1; Sound.strandDone(); }
  call(e, { mine, body, look, fx, far }) {
    fx.shell(AT, 5, 0.6, 0x9a46ff); fx.sparks(AT, { count: 30, speed: 12, size: 0.2, life: 0.8, color: violet });
    if (mine) { body.raise = 1; Sound.call(); } else { look.power = 1; Sound.away(far * 0.5, () => Sound.call()); }
  }
  pulse(e, { me, mine, body, look, fx, hud }) {
    fx.shell(AT, 24, 1.1, 0x5a18c0); fx.shell(AT, 15, 0.8, 0xa040ff); fx.sparks(AT, { count: 70, speed: 26, size: 0.26, life: 1.1, color: [0.45, 0.10, 0.9], drag: 2.4 });
    Sound.pulse();
    if (mine) body.spread = 1; else look.power = 2;
    hud.pop(me.side === "angel" ? "Dark Pulse! Your warning arrow is gone" : "The Angels lost their warning arrow");
  }

  /* ---------------- players ---------------- */
  hurt(e, { g, me, mine, fx, hud, who }) {
    if (e.who === me.index) { this.shake(fx, Math.min(0.45, 0.1 + e.amount * 0.03)); hud.hurt(hud.angleTo(AT)); Sound.hurt(); return; }
    const p = who(e.who); g.others.look(p).flash = 1;
    if (mine) Sound.hit();
  }
  down(e, { g, me, mine, by, fx, hud, who, far }) {
    const p = who(e.who), you = p === me;
    if (you) { Sound.down(); fx.sparks(AT, { count: 60, speed: 9, size: 0.16, life: 1.4, color: gold }); }
    else {
      Sound.away(far * 0.5, () => Sound.kill(true));
      fx.sparks(AT, { count: 70, speed: 15, size: 0.3, life: 1.0, color: p.side === "angel" ? [1, 0.7, 0.25] : violet }); fx.shell(AT, 6, 0.6, p.side === "angel" ? 0xffc050 : 0x9a46ff); fx.flash(AT, 5, 3, 2, 6);
      if (mine) hud.hitMark(true);
    }
    if (g.online) hud.feed(by ? `${mine ? "You" : by.name} knocked out ${you ? "you" : p.name}` : `${you ? "You were" : p.name + " was"} knocked out`, by ? by.side : "");
  }
  back(e, { me }) { if (e.who === me.index) Sound.back(); }

  /* ---------------- cells, plaque and clot ---------------- */
  cellHit(e, { g, far }) { g.devils.flash(e.id); if (far < 40) Sound.hit(); }
  kill(e, { mine, fx, hud, far }) {
    const big = e.big;
    Sound.away(far * 0.7, () => Sound.kill(big));
    fx.sparks(AT, { count: big ? 60 : 24, speed: big ? 14 : 10, size: big ? 0.34 : 0.22, life: 0.75, color: violet });
    fx.sparks(AT, { count: big ? 34 : 12, speed: big ? 9 : 6, size: 0.18, life: 1.0, color: red, drag: 1.5 });
    if (far < 50) fx.flash(AT, big ? 6 : 2.4, big ? 2.4 : 0.8, big ? 7 : 3.2, 8);
    if (big) { fx.shell(AT, 5, 0.5, 0x9a46ff); if (far < 30) this.shake(fx, 0.3); }
    if (mine) hud.hitMark(true);
  }
  capBite(e, { g, me, fx, hud }) {
    const u = g.artery.capMesh.material.uniforms.uBite;
    u.value = Math.min(1, u.value + 0.6);
    Sound.bite(); hud.bump();
    fx.sparks(AT, { count: e.big ? 40 : 14, speed: 9, size: 0.22, life: 0.9, color: [1, 0.7, 0.14] }); fx.flash(AT, 3.2, 1.3, 0.3, 7);
    if (e.big && me.side === "angel") hud.pop("A Borer is drilling into the plaque");
  }
  wave(e, { me, hud }) { Sound.wave(); if (e.back && me.side === "angel") hud.pop("More are coming from the dark end"); }
  strand(e, { g }) { g.strands.flash(e.id, 0.5); Sound.strandDone(); }
  strandHit(e, { g }) { g.strands.flash(e.id); }
  cut(e, { g, fx }) {
    g.strands.cut(e.id, e.a, e.b);
    if (e.quiet) return;
    Sound.cut();
    AT.set(...e.a); END.set(...e.b);
    for (let i = 0; i <= 5; i++) fx.sparks(TO.lerpVectors(AT, END, i / 5), { count: 3, speed: 4, size: 0.12, life: 0.6, color: [1, 0.45, 0.32] });
  }
  merge(e, { g, fx, hud }) {
    g.artery.clotMesh.material.uniforms.uHurt.value = 1; hud.bump(); Sound.merge();
    fx.sparks(AT, { count: 16, speed: 5, size: 0.2, life: 0.8, color: [0.9, 0.1, 0.12] });
  }

  /* ---------------- words ---------------- */
  note(e, { hud }) { hud.pop(e.text); Sound.notReady(); }
  say(e, { hud }) {
    hud.caption(e.who, e.text, 4.6);
    Sound.mumble(e.text, /Grandchild/.test(e.who) ? 300 : /Zandrew$/.test(e.who) ? 130 : 190);
    if (/ambulance|Tell them/.test(e.text)) Sound.siren(7);
  }
  help(e, { me, hud }) {
    const h = CONFIG.help[e.help];
    hud.caption(h.who, h.text, 5); Sound.mumble(h.text, 170); Sound.help();
    hud.pop(me.side === "devil" && e.help === "oxygen" ? "Oxygen: the Angels are at full health" : h.note);
  }
  go(e, { hud }) { Sound.count(true); $go(hud); }
}
const $go = hud => { const c = document.getElementById("count"); c.textContent = "Go"; hud.restart(c, "on"); };
