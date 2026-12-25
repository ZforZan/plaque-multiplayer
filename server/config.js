/* ------------------------------------------------------------------
   config.js
   Settings that are different on every computer. They come from
   environment variables, so no secret is ever written in the code.
   A file named .env in the project folder works too. See .env.example.
------------------------------------------------------------------- */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
if (existsSync(ROOT + ".env")) process.loadEnvFile(ROOT + ".env");
const env = process.env;

export const config = {
  port: Number(env.PORT) || 3000,
  production: env.NODE_ENV === "production",
  databaseUrl: env.DATABASE_URL || "",            // empty: a small database in the folder "data"
  dataFolder: env.DATA_FOLDER || ROOT + "data",
  googleClientId: env.GOOGLE_CLIENT_ID || "",     // empty: nobody can sign in, but everyone can play as a guest
  sessionSecret: env.SESSION_SECRET || "",
  testSignIn: env.TEST_SIGN_IN === "1" && env.NODE_ENV !== "production",
  quick: env.QUICK_MATCH === "1"                  // very short rounds, for tests
};

if (!config.sessionSecret) {
  if (config.production) throw new Error("SESSION_SECRET is missing. Set it to a long random text.");
  config.sessionSecret = randomBytes(32).toString("hex");      // fine at home: you only have to sign in again after a restart
}
