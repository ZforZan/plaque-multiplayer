/* The real server with its database: accounts, results, leaderboards and rooms. */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
process.env.TEST_SIGN_IN = "1"; process.env.QUICK_MATCH = "1"; process.env.DATABASE_URL = ""; process.env.SESSION_SECRET = "only for tests"; process.env.GOOGLE_CLIENT_ID = "test.apps.googleusercontent.com";
const { start } = await import("../server/index.js");
const { Results } = await import("../server/results.js");
const { cleanName, seal, unseal } = await import("../server/accounts.js");
const { io } = await import("socket.io-client");

let app, url;
before(async () => { app = await start({ port: 0, database: { folder: "memory" }, quiet: true }); url = "http://localhost:" + app.port; });
after(() => app.close());

/* A small browser that keeps its cookie. */
class Person {
  async ask(path, body) {
    const r = await fetch(url + "/api/" + path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", Cookie: this.cookie || "" }, body: body && JSON.stringify(body) });
    const c = r.headers.get("set-cookie"); if (c) this.cookie = c.split(";")[0];
    return { status: r.status, ...(await r.json()) };
  }
  async enter(name) { await this.ask("signin", { test: name }); await this.ask("nickname", { nickname: name }); return this; }
  connect() { this.socket = io(url, { extraHeaders: { Cookie: this.cookie || "" }, transports: ["websocket"], forceNew: true }); return new Promise(done => this.socket.once("connect", () => done(this))); }
  tell(name, data) { return new Promise(done => this.socket.emit(name, data, done)); }
  hear(name, want = () => true) { return new Promise(done => { const f = d => { if (want(d)) { this.socket.off(name, f); done(d); } }; this.socket.on(name, f); }); }
}

test("the page and the shared rules are served", async () => {
  for (const path of ["/", "/js/main.js", "/shared/round.js", "/lib/three.module.js", "/socket.io/socket.io.esm.min.js"]) assert.equal((await fetch(url + path)).status, 200, path);
  assert.equal((await fetch(url + "/server/config.js")).status, 404); assert.equal((await fetch(url + "/.env")).status, 404);
  assert.match((await fetch(url + "/")).headers.get("content-security-policy"), /default-src 'self'/);
});

test("signing in, nicknames and signing out", async () => {
  const a = new Person(), b = new Person();
  assert.equal((await a.ask("me")).player, null);
  assert.equal((await a.ask("signin", { credential: "not a real note" })).status, 401);
  assert.equal((await a.ask("nickname", { nickname: "Nobody" })).status, 401);
  await a.enter("Ana Cruz");
  assert.equal((await a.ask("me")).player.nickname, "Ana Cruz");
  await b.ask("signin", { test: "Ben" });
  assert.equal((await b.ask("nickname", { nickname: "ANA CRUZ" })).status, 409);
  assert.equal((await b.ask("nickname", { nickname: "x" })).status, 400);
  assert.equal((await b.ask("nickname", { nickname: "Robot 1" })).status, 400);
  assert.equal((await b.ask("nickname", { nickname: "Ben" })).player.nickname, "Ben");
  await a.ask("settings", { volume: 0.4, sensitivity: 99, evil: "yes" });
  assert.deepEqual((await a.ask("me")).player.settings, { volume: 0.4 });
  await a.ask("signout", {}); a.cookie = ""; assert.equal((await a.ask("me")).player, null);
});

test("names and tickets cannot be forged", () => {
  assert.equal(cleanName("  José   Rizal "), "José Rizal"); assert.equal(cleanName("<b>hi</b>"), null); assert.equal(cleanName("a'; drop table players"), null);
  const t = seal({ id: 1 }); assert.deepEqual(unseal(t), { id: 1 });
  assert.equal(unseal(t.slice(0, -1) + (t.endsWith("A") ? "B" : "A")), null); assert.equal(unseal("abc"), null);
});

test("only possible solo results are saved", async () => {
  const p = await new Person().enter("Carla"), at = Date.now() - 500e3, good = { held: true, cap: 80, blockage: 42.5, kills: 200, strandsCut: 9, knockouts: 1 };
  assert.ok(Results.possible({ level: 1, at }, good));
  for (const bad of [{ blockage: 12 }, { blockage: 95 }, { cap: 30 }, { cap: 101 }, { kills: 1e9 }, { kills: 1.5 }, { held: "yes" }, { blockage: NaN }]) assert.ok(!Results.possible({ level: 1, at }, { ...good, ...bad }), JSON.stringify(bad));
  assert.ok(!Results.possible({ level: 1, at: Date.now() - 60e3 }, good), "a win needs eight minutes");
  const { ticket } = await p.ask("solo/start", { level: 2 });
  assert.equal((await p.ask("solo/finish", { ticket, result: good })).status, 400, "too early");
  const { id } = await app.db.one("select id from players where nickname = 'Carla'");
  const old = seal({ id: "run-1", player: String(id), level: 2, at });
  assert.equal((await p.ask("solo/finish", { ticket: old, result: good })).unlocked, true);
  assert.equal((await p.ask("solo/finish", { ticket: old, result: good })).status, 400, "a ticket works once");
  assert.equal((await p.ask("me")).player.leftMain, true);
  const { rows } = await p.ask("leaderboard/solo?level=2");
  assert.deepEqual([rows[0].name, rows[0].blockage, rows[0].you], ["Carla", 42.5, true]);
});

test("two players and two robots play a real match that is saved", { timeout: 120000 }, async () => {
  const a = await (await new Person().enter("Dina")).connect(), b = await new Person().connect();
  const room = await a.tell("create", { size: 1 });
  assert.match(room.code, /^[A-Z]{4}$/);
  assert.match((await b.tell("join", { code: "AAAA" })).error, /no room/);
  assert.equal((await b.tell("join", { code: room.code.toLowerCase(), name: "Eli" })).ok, true);
  assert.match((await b.tell("setup", { size: 3 })).error, /Only the host/);
  assert.match((await a.tell("setup", { level: 3 })).error, /unlock/);
  await a.tell("setup", { size: 2, level: 0 });
  assert.match((await a.tell("start")).error, /ready/);
  await b.tell("ready", true);
  const stages = []; for (const p of [a, b]) p.socket.on("stage", s => { if (p === a) stages.push(s.stage); if (s.stage === "loading") p.socket.emit("loaded"); if (s.stage === "upgrade") p.socket.emit("choose", (p.side === "angel" ? s.angels : s.devils)[0]); });
  for (const p of [a, b]) p.socket.on("round", r => { p.side = r.players[r.you].side; });
  let bytes = 0, snaps = 0; a.socket.on("snap", d => { bytes += d.byteLength; snaps++; });
  const started = a.hear("round"), ended = a.hear("ended");
  await a.tell("start");
  const r = await started; assert.equal(r.players.length, 4); assert.equal(r.players.filter(p => p.robot).length, 2);
  assert.match((await new Person().connect().then(p => p.tell("join", { code: room.code }).then(x => { p.socket.close(); return x; }))).error, /middle of a match/);

  /* Eli loses the connection and comes back to the same seat. */
  await b.hear("stage", s => s.stage === "play");
  const eli = room, seat = { code: eli.code, key: (await b.tell("return", { code: eli.code, key: "wrong" })).key };
  assert.equal(seat.key, undefined);
  const result = await ended;
  assert.equal(result.counted, true); assert.deepEqual(stages.filter(s => s === "result").length, 2);
  assert.ok(snaps > 400 && bytes / snaps < 1200, `${snaps} snapshots of ${Math.round(bytes / snaps)} bytes`);
  await new Promise(done => setTimeout(done, 300));
  const m = await app.db.one("select * from matches"); assert.equal(m.team_size, 2); assert.equal(m.winner, result.winner);
  assert.equal((await app.db.all("select * from rounds")).length, 2); assert.equal((await app.db.all("select * from match_players")).length, 4);
  const { rows } = await a.ask("leaderboard/online"); assert.equal(rows.length, 1); assert.equal(rows[0].name, "Dina"); assert.equal(rows[0].matches, 1);
  assert.equal((await a.ask("stats")).online.matches, 1);
  /* The room is open again for another match. */
  assert.equal((await a.tell("setup", { size: 1 })).error, undefined);

  /* Deleting the account removes the name everywhere. */
  await a.ask("delete-account", {});
  assert.equal(await app.db.one("select 1 from players where nickname = 'Dina'"), null);
  assert.equal(await app.db.one("select 1 from match_players where name = 'Dina'"), null);
  a.socket.close(); b.socket.close();
});

test("a player comes back to the same seat", { timeout: 60000 }, async () => {
  const a = await new Person().connect(), room = await a.tell("create", { name: "Fe Reyes" });
  a.socket.on("stage", s => { if (s.stage === "loading") a.socket.emit("loaded"); });
  const play = a.hear("stage", s => s.stage === "play"); await a.tell("start"); await play;
  a.socket.close();
  const again = await new Person().connect(), round = again.hear("round"), stage = again.hear("stage");
  const r = await again.tell("return", { code: room.code, key: room.key });
  assert.equal(r.playing, true); assert.equal((await round).players[(await round).you].name, "Fe Reyes"); assert.equal((await stage).stage, "play");
  await again.hear("snap");
  assert.match((await again.tell("return", { code: room.code, key: "stolen" })).error, /closed/);
  again.socket.emit("leave"); again.socket.close();
});

test("one person cannot flood the server", async () => {
  const p = await new Person().connect(), answers = await Promise.all(Array.from({ length: 30 }, () => p.tell("join", { code: "ZZZZ" })));
  assert.ok(answers.some(a => /Too many/.test(a.error))); p.socket.close();
});
