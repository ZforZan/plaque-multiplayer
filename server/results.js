/* ------------------------------------------------------------------
   results.js
   Saves finished games and makes the leaderboards.

   Online results come from the server's own match, so they are always
   true. A solo game runs in the browser, so its result is only accepted
   if it is possible: enough time has passed and the numbers fit the rules.
------------------------------------------------------------------- */
import { randomUUID } from "node:crypto";
import { CONFIG, DIFFICULTIES } from "../shared/config.js";
import { seal, unseal } from "./accounts.js";

const NAMES = { kills: "kills", strandsCut: "strands_cut", strandsSpun: "strands_spun", takedowns: "takedowns", knockouts: "knockouts", capDamage: "cap_damage" };

export class Results {
  constructor(db, accounts) { this.db = db; this.accounts = accounts; this.used = new Set(); }

  /* ---------------- online ---------------- */
  saveMatch(r) {
    return this.db.together(async run => {
      const [{ id }] = await run("insert into matches (room_code, team_size, level, winner, counted, seconds) values ($1, $2, $3, $4, $5, $6) returning id",
        r.code, r.seats.length / 2, r.level, r.winner, r.counted, r.seconds);
      for (const x of r.rounds) await run("insert into rounds (match_id, round, angel_team, held, cap_left, blockage, lasted) values ($1, $2, $3, $4, $5, $6, $7)",
        id, x.round, x.angels, x.held, x.cap, x.blockage, x.lasted);
      for (const s of r.seats) {
        const keys = Object.keys(NAMES);
        await run(`insert into match_players (match_id, player_id, name, team, robot, left_early, ${keys.map(k => NAMES[k]).join(", ")}) values ($1, $2, $3, $4, $5, $6, ${keys.map((k, i) => "$" + (i + 7)).join(", ")})`,
          id, s.playerId, s.name, s.team, s.robot, s.left, ...keys.map(k => s.stats[k] || 0));
      }
      return id;
    });
  }

  /* ---------------- solo ---------------- */
  static possible(run, r, now = Date.now()) {
    const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi, level = DIFFICULTIES[run.level];
    if (!level || typeof r.held !== "boolean" || !whole(r.cap, 0, 100) || !whole(r.kills, 0, 2000) || !whole(r.strandsCut, 0, 500) || !whole(r.knockouts, 0, 200)) return false;
    if (typeof r.blockage !== "number" || !(r.blockage >= 0 && r.blockage <= 100) || r.held !== r.blockage < CONFIG.loseAt) return false;
    /* The clot can never be smaller than it was at the start of Phase 2. */
    if (r.blockage < CONFIG.carryOver.find(c => r.cap >= c.min).blockage) return false;
    /* A game that was won needs all of Phase 2, and all of Phase 1 unless the cap broke early. */
    const least = (r.cap > 0 ? CONFIG.phase1Seconds : 20) + (r.held ? CONFIG.phase2Seconds : 15);
    return now - run.at >= least * 1000 && now - run.at < 6 * 36e5;
  }

  routes(app, limit) {
    const { db, accounts } = this;
    /* A ticket for one solo game. It remembers when the game began. */
    app.post("/api/solo/start", limit(30, 60), async (req, res) => {
      const p = await accounts.of(req.headers.cookie), level = req.body.level;
      if (!p || !DIFFICULTIES[level]) return res.json({ ticket: null });
      res.json({ ticket: seal({ id: randomUUID(), player: String(p.id), level, at: Date.now() }) });
    });

    app.post("/api/solo/finish", limit(30, 60), async (req, res) => {
      const p = await accounts.of(req.headers.cookie), run = unseal(req.body.ticket), r = req.body.result || {};
      if (!p || !run || run.player !== String(p.id) || this.used.has(run.id)) return res.status(400).json({ error: "This game was not saved." });
      if (!Results.possible(run, r)) return res.status(400).json({ error: "This result is not possible, so it was not saved." });
      this.used.add(run.id); if (this.used.size > 5000) this.used.delete(this.used.values().next().value);
      await db.all("insert into solo_runs (player_id, level, held, cap_left, blockage, kills, strands_cut, knockouts) values ($1, $2, $3, $4, $5, $6, $7, $8)",
        p.id, run.level, r.held, r.cap, Math.round(r.blockage * 10) / 10, r.kills, r.strandsCut, r.knockouts);
      const unlocked = r.held && DIFFICULTIES[run.level].id === "widowmaker" && !p.left_main;
      if (unlocked) await db.all("update players set left_main = true where id = $1", p.id);
      res.json({ unlocked });
    });

    /* ---------------- leaderboards ---------------- */
    app.get("/api/leaderboard/online", async (req, res) => {
      const me = await accounts.of(req.headers.cookie);
      const rows = await db.all(`
        with played as (
          select mp.player_id, mp.team, m.winner, m.id as match_id
          from match_players mp join matches m on m.id = mp.match_id
          where m.counted and mp.player_id is not null and not mp.left_early
        ), scores as (
          select p.player_id,
            count(distinct p.match_id) as matches,
            count(distinct p.match_id) filter (where p.winner = p.team) as wins,
            count(*) filter (where r.angel_team = p.team and r.held) as angel_wins,
            count(*) filter (where r.angel_team <> p.team and not r.held) as devil_wins,
            min(r.blockage) filter (where r.angel_team = p.team and r.held) as best
          from played p join rounds r on r.match_id = p.match_id group by p.player_id
        ), ranked as (
          select s.*, rank() over (order by wins desc, angel_wins + devil_wins desc, matches asc) as place from scores s
        )
        select r.place, r.matches, r.wins, r.angel_wins, r.devil_wins, r.best, p.nickname, p.id = $1 as you
        from ranked r join players p on p.id = r.player_id
        where p.nickname is not null and (r.place <= 20 or p.id = $1) order by r.place, p.nickname limit 21`, me ? me.id : 0);
      res.json({ rows: rows.map(r => ({ place: Number(r.place), name: r.nickname, matches: Number(r.matches), wins: Number(r.wins), angelWins: Number(r.angel_wins), devilWins: Number(r.devil_wins), best: r.best, you: r.you })) });
    });

    app.get("/api/leaderboard/solo", async (req, res) => {
      const me = await accounts.of(req.headers.cookie), level = Math.max(0, Math.min(3, Number(req.query.level) | 0));
      const rows = await db.all(`
        with best as (
          select distinct on (player_id) player_id, blockage, cap_left, kills, played_at
          from solo_runs where level = $1 and held order by player_id, blockage, cap_left desc, played_at
        ), ranked as (select b.*, rank() over (order by blockage, cap_left desc) as place from best b)
        select r.place, r.blockage, r.cap_left, r.kills, p.nickname, p.id = $2 as you
        from ranked r join players p on p.id = r.player_id
        where p.nickname is not null and (r.place <= 20 or p.id = $2) order by r.place, p.nickname limit 21`, level, me ? me.id : 0);
      res.json({ rows: rows.map(r => ({ place: Number(r.place), name: r.nickname, blockage: r.blockage, cap: r.cap_left, kills: r.kills, you: r.you })) });
    });

    /* Everything about your own games. */
    app.get("/api/stats", async (req, res) => {
      const p = await accounts.of(req.headers.cookie);
      if (!p) return res.status(401).json({ error: "Please sign in first." });
      const online = await db.one(`
        select count(*) as matches, count(*) filter (where m.winner = mp.team) as wins, coalesce(sum(mp.kills), 0) as kills, coalesce(sum(mp.strands_cut), 0) as strands_cut,
          coalesce(sum(mp.strands_spun), 0) as strands_spun, coalesce(sum(mp.takedowns), 0) as takedowns, coalesce(sum(mp.knockouts), 0) as knockouts
        from match_players mp join matches m on m.id = mp.match_id where mp.player_id = $1`, p.id);
      const solo = await db.one("select count(*) as games, count(*) filter (where held) as wins, min(blockage) filter (where held) as best, coalesce(sum(kills), 0) as kills from solo_runs where player_id = $1", p.id);
      const last = await db.all(`
        select m.id, m.team_size, m.level, m.winner, m.counted, m.played_at, mp.team
        from match_players mp join matches m on m.id = mp.match_id where mp.player_id = $1 order by m.id desc limit 5`, p.id);
      const whole = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null ? null : Number(v)]));
      res.json({ online: whole(online), solo: whole(solo),
        last: last.map(m => ({ size: m.team_size, level: m.level, counted: m.counted, at: m.played_at, result: m.winner === "draw" ? "draw" : m.winner === m.team ? "won" : "lost" })) });
    });
  }
}
