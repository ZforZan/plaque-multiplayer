/* ------------------------------------------------------------------
   account.js
   Who you are, and every question to the server that is not part of a
   match: signing in, nickname, settings, solo results, leaderboards.

   Everything here is allowed to fail. Without a server you can still
   play a solo game.
------------------------------------------------------------------- */
import { Save } from "./base.js";

async function ask(path, body) {
  const answer = await fetch("/api/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await answer.json().catch(() => ({}));
  if (!answer.ok) throw new Error(data.error || "The server did not answer. Please try again.");
  return data;
}

export const Account = {
  player: null, googleClientId: null, testSignIn: false, reached: false,
  onChange: () => {},              // called when somebody signs in or out
  ask,

  async start() {
    try { this.set(await ask("me")); this.reached = true; } catch (e) { this.reached = false; }
  },
  set(data) {
    if ("googleClientId" in data) { this.googleClientId = data.googleClientId; this.testSignIn = data.testSignIn; }
    this.player = data.player || null;
    if (this.player?.leftMain) Save.set("leftMain", true);
    this.onChange();
  },
  get name() { return this.player?.nickname || ""; },

  async signIn(proof) { this.set(await ask("signin", proof)); },
  async signOut() { await ask("signout", {}); window.google?.accounts.id.disableAutoSelect(); this.set({ player: null }); },
  async nickname(name) { this.set(await ask("nickname", { nickname: name })); },
  async remove() { await ask("delete-account", {}); this.set({ player: null }); },

  /* Settings are sent a moment after the last change. */
  keep(change) {
    if (!this.player) return;
    this.changes = Object.assign(this.changes || {}, change);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { ask("settings", this.changes).catch(() => {}); this.changes = null; }, 900);
  },

  /* A ticket for a solo game. It proves later how long the game took. */
  startSolo(level) { return this.player ? ask("solo/start", { level }).then(r => r.ticket).catch(() => null) : Promise.resolve(null); },
  async finishSolo(ticket, result) {
    const t = await ticket;
    if (!t) return null;
    try { const r = await ask("solo/finish", { ticket: t, result }); if (r.unlocked) this.player.leftMain = true; return "Your result was saved to your account."; }
    catch (e) { return e.message; }
  }
};
