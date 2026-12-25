/* ------------------------------------------------------------------
   network.js
   Whole matches with a pretend internet: every message takes some time to
   arrive. Robots sit at the browsers' side and play through the same
   Replica that a real browser uses.
------------------------------------------------------------------- */
import { Match } from "../server/match.js";
import { Replica } from "../shared/replica.js";
import { Robot } from "../shared/robot.js";

const STEP = 1 / 60;

export class PretendBrowser {
  constructor(seat, { ping = 0.06, jitter = 0.01, skill = 0.6, clock }) {
    Object.assign(this, { seat, delay: ping / 2, jitter, skill, clock });
    this.down = []; this.up = []; this.stats = { jumps: [], fixes: [], events: {}, stages: [] }; this.timer = 0;
    seat.send = (type, data) => this.queue(this.down, { type, data: data instanceof Uint8Array ? data.slice() : JSON.parse(JSON.stringify(data)) });
  }
  queue(line, m) { const last = line[line.length - 1]; m.at = Math.max(last ? last.at : 0, this.clock.t + this.delay + Math.random() * this.jitter); line.push(m); }
  frame(match, dt) {
    while (this.up.length && this.up[0].at <= this.clock.t) { const m = this.up.shift(); m.type === "moves" ? match.receive(this.seat, m.data) : match[m.type](this.seat, m.data); }
    while (this.down.length && this.down[0].at <= this.clock.t) this.hear(this.down.shift());
    const r = this.replica;
    if (!r || r.view === null) return;
    const me = r.me, before = me.pos.clone().add(r.offset), places = me.places;
    r.command(me, this.robot.play(dt));
    r.advance(dt);
    const moved = before.distanceTo(me.pos.clone().add(r.offset));
    if (places === me.places) this.stats.jumps.push(moved / dt);
    if ((this.timer += dt) > 1 / 30) { this.timer = 0; const data = r.outbox(); if (data) this.queue(this.up, { type: "moves", data: data.slice() }); }
  }
  hear({ type, data }) {
    if (type === "round") {
      this.replica = new Replica({ ...data, onEvent: e => { this.stats.events[e.type] = (this.stats.events[e.type] || 0) + 1; } });
      this.robot = new Robot(this.replica, this.replica.me, this.skill);
      this.queue(this.up, { type: "loaded" });
    }
    if (type === "snap") { const r = this.replica, old = r.me.pos.clone(), places = r.me.places; r.receive(data); if (places === r.me.places) this.stats.fixes.push(old.distanceTo(r.me.pos)); }
    if (type === "events") this.replica.events(data);
    if (type === "stage") { this.stats.stages.push(data.stage); if (data.stage === "upgrade") this.queue(this.up, { type: "choose", data: (this.replica.me.side === "angel" ? data.angels : data.devils)[1] }); }
  }
}

export function playMatch({ team = 1, level = 1, ping = 0.06, jitter = 0.01, robots = 0, seconds = {}, each = () => {} } = {}) {
  const clock = { t: 0 }, seats = [];
  for (let i = 0; i < team * 2; i++) seats.push({ id: "s" + i, name: "Player " + (i + 1), team: i < team ? "a" : "b", robot: i >= team * 2 - robots, playerId: null, send: null });
  const browsers = seats.filter(s => !s.robot).map(s => new PretendBrowser(s, { ping, jitter, clock }));
  let ended = null, bytes = 0, snaps = 0;
  const match = new Match({ code: "TEST", level, seats, seconds, onEnd: r => { ended = r || "cancelled"; } });
  while (!ended && clock.t < 700) {
    clock.t += STEP; match.step();
    for (const b of browsers) b.frame(match, STEP);
    each(clock.t, match, browsers);
  }
  return { ended, browsers, match, clock, bytes, snaps };
}

if (process.argv[1]?.endsWith("network.js")) {
  for (const [team, ping] of [[1, 0.04], [1, 0.15], [3, 0.08], [2, 0.25]]) {
    const t0 = performance.now();
    const r = playMatch({ team, ping, jitter: ping / 5 });
    const mid = (l, k) => { const s = [...l].sort((a, b) => a - b); return s[Math.floor(s.length * k)]?.toFixed(3); };
    const b = r.browsers[0];
    console.log(`${team}v${team} ping ${ping * 1000}ms: winner ${r.ended.winner}, rounds ${r.ended.rounds.map(x => `${x.held ? "held" : "lost"} ${x.blockage}% cap ${x.cap}`).join(" | ")}, match ${r.clock.t.toFixed(0)}s, ran in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
    console.log("   correction (units) half", mid(b.stats.fixes, 0.5), "95%", mid(b.stats.fixes, 0.95), "99%", mid(b.stats.fixes, 0.99), "| speed on screen 99.9%", mid(b.stats.jumps, 0.999), "most", mid(b.stats.jumps, 0.99999));
    console.log("   stages", b.stats.stages.join(" "), "\n   events", JSON.stringify(b.stats.events));
    console.log("   kills", r.ended.seats.map(s => `${s.name}: ${s.stats.kills} kills, ${s.stats.takedowns} takedowns, ${s.stats.knockouts} knocked out, ${s.stats.strandsCut} cut, ${s.stats.strandsSpun} spun, cap ${s.stats.capDamage}`).join(" / "));
  }
}
