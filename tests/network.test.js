/* Whole matches with a pretend internet. See network.js. */
import test from "node:test";
import assert from "node:assert/strict";
import { playMatch } from "./network.js";

const SHORT = { phase1: 20, phase2: 30, countdown: 2, scene: 1, upgrade: 3, result: 1, back: 5 };
const middle = (list, k) => [...list].sort((a, b) => a - b)[Math.floor(list.length * k)];

test("two players finish a match and swap sides", () => {
  const { ended, browsers } = playMatch({ seconds: SHORT });
  assert.deepEqual(ended.rounds.map(r => r.angels), ["a", "b"]);
  assert.ok(["a", "b", "draw"].includes(ended.winner)); assert.equal(ended.counted, true);
  assert.deepEqual(browsers[0].stats.stages, ["loading", "play", "scene", "upgrade", "play", "result", "loading", "play", "scene", "upgrade", "play", "result"]);
});

test("your own cell stays smooth with a slow connection", () => {
  const { browsers } = playMatch({ ping: 0.2, jitter: 0.03, seconds: SHORT }), s = browsers[0].stats;
  assert.ok(middle(s.fixes, 0.9) < 0.3, "corrections are small: " + middle(s.fixes, 0.9));
  assert.ok(middle(s.jumps, 0.999) < 95, "it never jumps: " + middle(s.jumps, 0.999));
});

test("six players and robots share one match", () => {
  assert.equal(playMatch({ team: 3, seconds: SHORT }).ended.seats.length, 6);
  const { ended } = playMatch({ team: 2, robots: 2, seconds: SHORT });
  assert.equal(ended.seats.filter(s => s.robot).length, 2); assert.equal(ended.counted, true);
});

test("nobody can swim faster by sending more time", () => {
  /* How far a player swims in a second, on average, when every move is sent "times" times. */
  const speed = times => {
    let way = 0, seconds = 0, last = null;
    playMatch({ robots: 1, seconds: SHORT, each(t, match, [b]) {
      const p = match.round.players[0];
      if (last && last.places === p.places && p.alive && match.round.running) { way += p.pos.distanceTo(last.pos); seconds += 1 / 60; }
      last = { pos: p.pos.clone(), places: p.places };
      if (b.ready) return;
      b.ready = true; const send = b.queue.bind(b);
      b.queue = (line, m) => { for (let i = 0; i < (m.type === "moves" ? times : 1); i++) send(line, { ...m, data: m.data?.slice?.() ?? m.data }); };
    } });
    return way / seconds;
  };
  const honest = speed(1), cheat = speed(4);
  assert.ok(honest > 5 && cheat < honest * 1.35, `honest ${honest.toFixed(1)}, cheat ${cheat.toFixed(1)}`);
});

test("a player who falls out can return, and after a while a robot plays", () => {
  let away = null, robotAt = 0, backAt = 0, keep;
  const { ended } = playMatch({ seconds: SHORT, each(t, match, [b]) {
    const s = b.seat;
    if (t > 8 && !away) { away = t; keep = s.send; match.lost(s); }
    if (away && !robotAt && s.brain) robotAt = t - away;
    if (away && t > away + 9 && !backAt) { backAt = t; match.returned(s, keep); }
  } });
  assert.ok(Math.abs(robotAt - SHORT.back) < 0.1, "a robot takes over after " + robotAt); assert.ok(backAt);
  assert.equal(ended.counted, false); assert.equal(ended.seats[0].robot, false);
});

test("a short break does not spoil the match", () => {
  let away = null, done = false, keep;
  const { ended } = playMatch({ seconds: SHORT, each(t, match, [b]) {
    if (t > 8 && !away) { away = t; keep = b.seat.send; match.lost(b.seat); }
    if (away && t > away + 2 && !done) { done = true; match.returned(b.seat, keep); }
  } });
  assert.equal(ended.counted, true);
});

test("a match without any human stops", () => {
  const { ended } = playMatch({ seconds: SHORT, each(t, match, list) { if (t > 6) for (const b of list) if (b.seat.send) match.lost(b.seat); } });
  assert.equal(ended, "cancelled");
});
