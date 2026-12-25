/* The binary messages between browser and server. */
import test from "node:test";
import assert from "node:assert/strict";
import { Round, skillsOf } from "../shared/round.js";
import { later, packMe, packMoves, packWorld, readMoves, readSnapshot, tidy } from "../shared/wire.js";
import { playRound } from "./balance.js";

test("a snapshot arrives as it was sent", () => {
  const round = new Round({ level: 1, seed: 3, online: true, players: [{ id: "a", name: "A", side: "angel" }, { id: "b", name: "B", side: "devil" }] });
  round.startPhase1();
  for (let i = 0; i < 900; i++) round.step(1 / 60);
  round.players[0].wait.slash = 3.25; round.players[1].health = 41; round.players[1].upgrade = "call";
  const world = packWorld(round), me = packMe(round.players[0], 513, skillsOf(round.players[0])), all = new Uint8Array(world.length + me.length);
  all.set(world); all.set(me, world.length);
  const s = readSnapshot(all);
  assert.equal(s.state, "phase1"); assert.equal(s.cells.size, round.cells.list.length); assert.ok(s.cells.size > 3);
  assert.ok(Math.abs(s.cap - round.cap) < 0.01); assert.ok(Math.abs(s.time - round.time) < 0.001);
  for (const d of round.cells.list) { const c = s.cells.get(d.id); assert.equal(c.type, d.type); assert.equal(c.state, d.state); assert.ok(Math.hypot(c.pos.x - d.pos.x, c.pos.y - d.pos.y, c.pos.z - d.pos.z) < 0.03); }
  assert.equal(s.players[1].health, 41); assert.equal(s.me.ack, 513); assert.ok(Math.abs(s.me.wait.q - 3.25) < 0.01);
  assert.ok(Math.abs(s.me.pos.x - round.players[0].pos.x) < 1e-4);
});

test("a full fight fits into a small message", () => {
  const round = playRound({ level: 3, angels: 3, devils: 3, seed: 2 });
  assert.ok(packWorld(round).length < 2500, packWorld(round).length + " bytes");
});

test("moves arrive as they were sent, and broken ones are refused", () => {
  const list = [0.3, -3.1, 9.4].map((yaw, i) => tidy({ keys: 17 + i, acts: i, yaw, pitch: -0.5 * i, dt: 0.0167 })), data = packMoves(65535, 9, 12.5, list), m = readMoves(data);
  assert.equal(m.first, 65535); assert.equal(m.places, 9); assert.equal(m.view, 12.5);
  m.list.forEach((c, i) => { assert.equal(c.keys, list[i].keys); assert.ok(Math.abs(c.yaw - list[i].yaw) < 1e-9, "the same turn on both sides"); assert.ok(Math.abs(c.dt - list[i].dt) < 1e-9); });
  assert.equal(readMoves(data.slice(0, data.length - 1)), null);
  const huge = packMoves(0, 0, 0, [{ keys: 0, acts: 0, yaw: 0, pitch: 0, dt: 0.051 }]);
  assert.ok(readMoves(huge).list[0].dt <= 0.05);
});

test("move numbers start again after 65535", () => { assert.ok(later(2, 65534)); assert.ok(!later(65534, 2)); assert.ok(!later(7, 7)); });
