/* The rules of one round, without a screen and without a server. */
import test from "node:test";
import assert from "node:assert/strict";
import { Round } from "../shared/round.js";
import { CONFIG, DIFFICULTIES } from "../shared/config.js";
import { KEY, ACT } from "../shared/swimmer.js";
import { playRound } from "./balance.js";

const STEP = 1 / 60;
function make({ sides = ["angel"], ...o } = {}) {
  const events = [], round = new Round({ level: 1, seed: 7, players: sides.map((side, i) => ({ id: "p" + i, name: "P" + i, side })), onEvent: e => events.push(e), ...o });
  round.startPhase1();
  return { round, events, of: type => events.filter(e => e.type === type) };
}
const run = (round, seconds, each = () => {}) => { for (let t = 0; t < seconds; t += STEP) { each(t); round.step(STEP); } };
const hold = (round, p, keys, seconds) => run(round, seconds, () => round.command(p, { keys, acts: 0, yaw: p.yaw, pitch: p.pitch, dt: STEP }));
/* Look at a place. */
function look(p, at) { const d = at.clone().sub(p.pos).normalize(); p.turn(Math.atan2(-d.x, -d.z), Math.asin(d.y)); }

test("an artery without any player closes", () => {
  const { round, of } = make();
  run(round, 400, () => { if (round.state === "torn") round.startPhase2(); });
  assert.equal(round.state, "over"); assert.equal(round.held, false);
  assert.ok(round.blockage >= CONFIG.loseAt); assert.ok(of("capBite").length > 5);
});

test("the cap that is left decides how Phase 2 begins", () => {
  for (const [cap, blockage, upgrades] of [[100, 30, 4], [75, 30, 4], [74, 40, 3], [50, 40, 3], [25, 50, 2], [0, 60, 2]]) {
    const { round } = make({ sides: ["angel", "devil"] });
    round.cap = cap; round.state = "torn";
    assert.equal(round.upgradesFor(round.players[0]).length, upgrades);
    round.startPhase2();
    assert.equal(round.blockage, blockage);
  }
});

test("a player cannot choose a skill that was not offered", () => {
  const { round } = make();
  round.cap = 10; round.state = "torn";
  assert.equal(round.chooseUpgrade(round.players[0], "shot"), false);
  assert.equal(round.chooseUpgrade(round.players[0], "burst"), true);
});

test("swimming never leaves the artery, in any direction", () => {
  const { round } = make(), p = round.players[0];
  for (let i = 0; i < 40; i++) {
    p.turn(i * 0.7, Math.sin(i) * 1.4);
    hold(round, p, KEY.up, 1);
    const h = round.tube.project(p.pos, p.s);
    assert.ok(h.r <= round.tube.openAt(h.s, h.angle) + 0.05, "inside the wall");
    assert.ok(p.s > round.tube.playStart - 12 && p.s < round.tube.playEnd + 12, "inside the two ends");
  }
});

test("holding the mouse button does not shoot faster than allowed", () => {
  const { round, of } = make();
  hold(round, round.players[0], KEY.main, 3);
  assert.ok(of("shot").length <= 3 * CONFIG.attacks.shot.perSecond + 1);
  assert.ok(of("shot").length >= 3 * CONFIG.attacks.shot.perSecond - 2);
});

test("a Devil player wears the cap down by drilling, and Halo Guard stops it", () => {
  const { round, of } = make({ sides: ["angel", "devil"], online: true, seconds: { phase1: 75, phase2: 120 } }), [angel, devil] = round.players, { plaque } = round.tube;
  round.waves = [];
  round.tube.point(plaque.s, plaque.angle, 4.5, devil.pos); devil.s = plaque.s; look(devil, round.tube.point(plaque.s, plaque.angle, 11));
  round.command(devil, { keys: 0, acts: ACT.q, yaw: devil.yaw, pitch: devil.pitch, dt: STEP });
  assert.ok(devil.drill, "it holds on");
  run(round, 1);
  assert.ok(round.cap < 99 && round.cap > 95);
  round.command(angel, { keys: 0, acts: ACT.r, yaw: angel.yaw, pitch: angel.pitch, dt: STEP });
  assert.equal(devil.drill, null); const cap = round.cap;
  run(round, 1); assert.equal(round.cap, cap); assert.equal(of("halo").length, 1);
});

test("teammates cannot use Halo Guard one after another", () => {
  const { round, of } = make({ sides: ["angel", "angel", "devil"], online: true }), use = p => round.command(p, { keys: 0, acts: ACT.r, yaw: p.yaw, pitch: p.pitch, dt: STEP });
  use(round.players[0]); run(round, 7); use(round.players[1]);
  assert.equal(of("halo").length, 1); assert.equal(of("note").at(-1).to, 1);
  run(round, 13); use(round.players[1]); assert.equal(of("halo").length, 2);
});

test("a bite knocks an Angel out, who comes back with full health", () => {
  const { round, of } = make({ sides: ["angel", "devil"], online: true }), [angel, devil] = round.players;
  round.waves = [];
  for (let i = 0; i < 12 && angel.alive; i++) { devil.pos.copy(angel.pos).addScaledVector(angel.forward, 3); devil.s = angel.s; look(devil, angel.pos); hold(round, devil, KEY.main, 0.5); }
  assert.equal(angel.alive, false); assert.equal(devil.stats.takedowns, 1); assert.equal(of("down").length, 1);
  run(round, CONFIG.player.respawnSeconds + 0.1);
  assert.equal(angel.health, 100); assert.ok(angel.safe > 0, "nothing can hurt it for a moment");
});

test("a strand of a Devil player can be cut", () => {
  const { round, of } = make({ sides: ["angel", "devil"], online: true }), [angel, devil] = round.players;
  round.state = "torn"; round.startPhase2(); round.timers = { weaver: 99, clumper: 99, hunter: 99 };
  round.tube.point(round.tube.clot.s, 0, 0, devil.pos); devil.s = round.tube.clot.s;
  round.command(devil, { keys: 0, acts: ACT.q, yaw: 1, pitch: 0, dt: STEP });
  run(round, CONFIG.devil.strand.seconds + 0.1);
  assert.equal(round.strands.finished, 1); const before = round.blockage;
  round.strands.hurt(round.strands.list[0], 99, angel);
  assert.equal(of("cut").length, 1); assert.equal(angel.stats.strandsCut, 1); assert.ok(round.blockage <= before);
});

test("the same seed gives the same round", () => {
  const a = playRound({ seed: 5 }), b = playRound({ seed: 5 });
  assert.equal(a.blockage, b.blockage); assert.equal(a.cap, b.cap);
});

test("the balance is fair enough on Medium", () => {
  const list = Array.from({ length: 16 }, (_, i) => playRound({ level: 1, angels: 2, devils: 2, seed: i + 1 })), mean = list.reduce((s, r) => s + r.blockage, 0) / list.length;
  assert.ok(mean > 55 && mean < 90, "final blockage " + mean);
  assert.equal(DIFFICULTIES.length, 4);
});
