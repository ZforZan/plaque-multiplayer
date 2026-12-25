/* ------------------------------------------------------------------
   index.js
   Starts the server. It does three jobs:
     1. sends the game's files to the browser
     2. answers questions about accounts and leaderboards (/api/...)
     3. runs the online matches over a connection that stays open
------------------------------------------------------------------- */
import http from "node:http";
import express from "express";
import compression from "compression";
import { Server } from "socket.io";
import { config, ROOT } from "./config.js";
import { openDatabase } from "./db.js";
import { Accounts } from "./accounts.js";
import { Results } from "./results.js";
import { Rooms } from "./rooms.js";

/* At most "times" requests in "seconds" from one address. */
function limiter() {
  const seen = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of seen) if (v.until < now) seen.delete(k); }, 60000).unref();
  return (times, seconds) => (req, res, next) => {
    const key = req.ip + " " + req.path, now = Date.now();
    let v = seen.get(key);
    if (!v || v.until < now) seen.set(key, v = { n: 0, until: now + seconds * 1000 });
    if (++v.n > times) return res.status(429).json({ error: "Too many tries. Please wait a minute." });
    next();
  };
}

/* What a page from this server may load. Google's sign-in button needs its own places. */
const SAFE = [
  "default-src 'self'", "script-src 'self' https://accounts.google.com/gsi/client 'sha256-IMPORTMAP'", "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: https://*.googleusercontent.com", "font-src 'self'", "connect-src 'self' ws: wss: https://accounts.google.com/gsi/",
  "frame-src https://accounts.google.com/gsi/", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"
];

export async function start({ port = config.port, database, quiet = false } = {}) {
  const db = await openDatabase(database), app = express(), server = http.createServer(app), limit = limiter();
  const { readFile } = await import("node:fs/promises"), { createHash } = await import("node:crypto");
  const map = (await readFile(ROOT + "public/index.html", "utf8")).match(/<script type="importmap">([\s\S]*?)<\/script>/)?.[1] ?? "";
  const policy = SAFE.join("; ").replace("sha256-IMPORTMAP", "sha256-" + createHash("sha256").update(map).digest("base64"));

  app.disable("x-powered-by");
  app.use(compression());
  app.set("trust proxy", 1);                                   // the hosting company passes the real address on
  app.use((req, res, next) => {
    res.set({ "Content-Security-Policy": policy, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "Cross-Origin-Opener-Policy": "same-origin-allow-popups" });
    next();
  });
  app.use("/api", express.json({ limit: "8kb" }), (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST" && !req.is("application/json")) return res.status(415).json({ error: "Please send JSON." });
    req.body ??= {}; next();
  });

  const accounts = new Accounts(db), results = new Results(db, accounts);
  accounts.routes(app, limit); results.routes(app, limit);
  app.get("/api/health", (req, res) => res.json({ ok: true, rooms: rooms.rooms.size }));
  app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

  const files = { maxAge: config.production ? "10m" : 0 };
  app.use(express.static(ROOT + "public", files));
  app.use("/shared", express.static(ROOT + "shared", files));
  app.use("/lib", express.static(ROOT + "node_modules/three/build", { maxAge: "7d" }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if ((error.status || 500) >= 500) console.error(req.method, req.path, error);
    res.status(error.status || 500).json({ error: error.status ? "That request could not be read." : "The server had a problem. Please try again." });
  });

  const io = new Server(server, { serveClient: true, maxHttpBufferSize: 16384, pingInterval: 5000, pingTimeout: 7000, perMessageDeflate: false });
  const rooms = new Rooms({ io, accounts, results });
  await new Promise((done, fail) => { server.once("error", fail); server.listen(port, done); });
  const address = server.address();
  if (!quiet) {
    console.log(`Plaque is running. Open http://localhost:${address.port} in your browser.`);
    console.log(`Database: ${db.kind}. Google sign-in: ${config.googleClientId ? "on" : "off, so everyone plays as a guest"}.`);
  }
  return { app, server, io, db, rooms, port: address.port, async close() { rooms.stop(); await io.close(); await db.close(); } };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll("\\", "/").split("/").slice(-2).join("/"))) {
  const running = await start().catch(e => { console.error("The server could not start:", e.message); process.exit(1); });
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, async () => { await running.close().catch(() => {}); process.exit(0); });
}
