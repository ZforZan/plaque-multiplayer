/* ------------------------------------------------------------------
   db.js
   The connection to the database. It is always PostgreSQL:
     - online, a real server whose address is in DATABASE_URL
     - at home, PGlite, a small PostgreSQL that runs inside this program
       and keeps its files in the folder "data". Nothing to install.

   Values never become part of the SQL text. They are sent apart from it
   ($1, $2 ...), so nobody can slip a command into the database.
------------------------------------------------------------------- */
import { readFile } from "node:fs/promises";
import { config } from "./config.js";

export async function openDatabase({ url = config.databaseUrl, folder = config.dataFolder } = {}) {
  let db;
  if (url) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000 });
    pool.on("error", e => console.error("Database connection:", e.message));
    db = {
      kind: "PostgreSQL",
      all: async (sql, ...values) => (await pool.query(sql, values)).rows,
      script: sql => pool.query(sql),
      /* Several commands that all happen, or none of them. */
      async together(work) {
        const c = await pool.connect();
        try {
          await c.query("begin");
          const answer = await work(async (sql, ...values) => (await c.query(sql, values)).rows);
          await c.query("commit"); return answer;
        } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
      },
      close: () => pool.end()
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const lite = await PGlite.create(folder === "memory" ? undefined : folder);
    db = {
      kind: "PGlite",
      all: async (sql, ...values) => (await lite.query(sql, values)).rows,
      script: sql => lite.exec(sql),
      together: work => lite.transaction(t => work(async (sql, ...values) => (await t.query(sql, values)).rows)),
      close: () => lite.close()
    };
  }
  db.one = async (sql, ...values) => (await db.all(sql, ...values))[0] || null;
  await db.script(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  return db;
}
