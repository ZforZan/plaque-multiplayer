/* ------------------------------------------------------------------
   accounts.js
   Who is playing. Google checks the password, never this server.

     1. The browser shows Google's own button and gets a signed note.
     2. The server checks the signature on the note.
     3. The server gives the browser a cookie that says who it is.

   Only Google's number for the account is stored. The real name and the
   email address are not. Other players see the nickname.
------------------------------------------------------------------- */
import { createHmac, timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { config } from "./config.js";

const COOKIE = "plaque_session", DAYS = 30;
const google = new OAuth2Client();

const sign = text => createHmac("sha256", config.sessionSecret).update(text).digest("base64url");
/* A text that only this server can have made. */
export function seal(data) { const body = Buffer.from(JSON.stringify(data)).toString("base64url"); return body + "." + sign(body); }
export function unseal(text) {
  const [body, mark] = String(text || "").split(".");
  if (!body || !mark) return null;
  const a = Buffer.from(mark), b = Buffer.from(sign(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try { return JSON.parse(Buffer.from(body, "base64url").toString()); } catch { return null; }
}

function readCookie(header) {
  const found = String(header || "").split(";").map(c => c.trim()).find(c => c.startsWith(COOKIE + "="));
  return found ? found.slice(COOKIE.length + 1) : null;
}

/* Nicknames: 3 to 16 letters or numbers, with single spaces or lines between them. */
export function cleanName(text) {
  const name = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  return /^[\p{L}\p{N}]+(?:[ _-][\p{L}\p{N}]+)*$/u.test(name) && [...name].length >= 3 && [...name].length <= 16 ? name : null;
}
const reserved = name => /^(robot|guest|admin|server|google)\b/i.test(name);

export class Accounts {
  constructor(db) { this.db = db; }

  /* The player who belongs to a request, or null for a guest. */
  async of(cookies) {
    const s = unseal(readCookie(cookies));
    if (!s || s.until < Date.now()) return null;
    return this.db.one("select id, nickname, settings, left_main from players where id = $1", s.id);
  }
  show(p) { return p && { nickname: p.nickname, settings: p.settings, leftMain: p.left_main }; }

  async signIn(res, googleId) {
    const p = await this.db.one("insert into players (google_id) values ($1) on conflict (google_id) do update set last_seen = now() returning id, nickname, settings, left_main", googleId);
    res.cookie(COOKIE, seal({ id: String(p.id), until: Date.now() + DAYS * 864e5 }), { httpOnly: true, sameSite: "lax", secure: config.production, maxAge: DAYS * 864e5, path: "/" });
    return p;
  }

  routes(app, limit) {
    const { db } = this;
    app.get("/api/me", async (req, res) => {
      const p = await this.of(req.headers.cookie);
      res.json({ player: this.show(p), googleClientId: config.googleClientId || null, testSignIn: config.testSignIn });
    });

    app.post("/api/signin", limit(20, 60), async (req, res) => {
      let id = null;
      if (config.googleClientId && typeof req.body.credential === "string") {
        try { id = (await google.verifyIdToken({ idToken: req.body.credential, audience: config.googleClientId })).getPayload().sub; }
        catch (e) { console.warn("Sign-in refused:", e.message.slice(0, 120)); }
      } else if (config.testSignIn && cleanName(req.body.test)) id = "test:" + cleanName(req.body.test).toLowerCase();
      if (!id) return res.status(401).json({ error: "Google could not confirm this account. Please try again." });
      res.json({ player: this.show(await this.signIn(res, id)) });
    });

    app.post("/api/signout", (req, res) => { res.clearCookie(COOKIE, { path: "/" }); res.json({}); });

    app.post("/api/nickname", limit(20, 60), async (req, res) => {
      const p = await this.of(req.headers.cookie), name = cleanName(req.body.nickname);
      if (!p) return res.status(401).json({ error: "Please sign in first." });
      if (!name) return res.status(400).json({ error: "Use 3 to 16 letters or numbers." });
      if (reserved(name)) return res.status(400).json({ error: "That name is reserved. Please choose another one." });
      const taken = await db.one("select 1 from players where lower(nickname) = lower($1) and id <> $2", name, p.id);
      if (taken) return res.status(409).json({ error: "Another player has that name." });
      try { await db.all("update players set nickname = $1 where id = $2", name, p.id); }
      catch { return res.status(409).json({ error: "Another player has that name." }); }     // two people at the same moment
      res.json({ player: this.show({ ...p, nickname: name }) });
    });

    /* Sound, mouse speed and level follow the account to another computer. */
    app.post("/api/settings", limit(60, 60), async (req, res) => {
      const p = await this.of(req.headers.cookie), s = req.body || {}, num = (v, lo, hi) => (typeof v === "number" && v >= lo && v <= hi ? v : undefined);
      if (!p) return res.status(401).json({ error: "Please sign in first." });
      const clean = JSON.parse(JSON.stringify({ volume: num(s.volume, 0, 1), sensitivity: num(s.sensitivity, 0.1, 4), level: num(s.level, 0, 3) }));
      await db.all("update players set settings = settings || $1::jsonb where id = $2", JSON.stringify(clean), p.id);
      res.json({});
    });

    app.post("/api/delete-account", limit(5, 60), async (req, res) => {
      const p = await this.of(req.headers.cookie);
      if (!p) return res.status(401).json({ error: "Please sign in first." });
      await db.all("update match_players set name = 'Deleted player' where player_id = $1", p.id);
      await db.all("delete from players where id = $1", p.id);
      res.clearCookie(COOKIE, { path: "/" }); res.json({});
    });
  }
}
