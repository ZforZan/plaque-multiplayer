/* ------------------------------------------------------------------
   online.js
   The connection to the server: rooms, and the online match on screen.

   The server says which part of the match is running ("stage") and sends
   the round 20 times a second. This file shows it and sends your moves back.
------------------------------------------------------------------- */
import { io } from "socket.io-client";
import { Replica } from "/shared/replica.js";
import { $ } from "./base.js";
import { Sound } from "./audio.js";
import { Input } from "./input.js";
import { Screens } from "./screens.js";

const SEND_EVERY = 1 / 30;

/* The seat is remembered for this tab, so loading the page again brings you back. */
const Seat = {
  get() { try { return JSON.parse(sessionStorage.getItem("plaque.seat")); } catch (e) { return null; } },
  set(v) { try { v ? sessionStorage.setItem("plaque.seat", JSON.stringify(v)) : sessionStorage.removeItem("plaque.seat"); } catch (e) { /* ignore */ } }
};

export class Online {
  constructor(game) { this.game = game; this.socket = null; this.room = null; this.sinceSend = 0; this.ping = 0; }

  /* ---------------- the connection ---------------- */
  connect() {
    if (this.socket) { if (!this.socket.connected) this.socket.connect(); return this.socket; }
    const s = this.socket = io({ transports: ["websocket", "polling"], reconnectionDelay: 500, reconnectionDelayMax: 3000 });
    s.on("connect", () => {
      this.net("");
      const seat = Seat.get();
      if (seat) s.emit("return", seat, r => { if (r.error) { Seat.set(null); this.closed("That room is closed."); } });
    });
    s.on("disconnect", () => this.net("Connection lost. Trying again..."));
    s.on("connect_error", e => { if (!s.active) this.net(e.message); else if (this.wanted || this.room) this.net("The server does not answer yet. Trying again..."); });
    s.on("room", r => { this.room = r; if (this.game.state === "menu" && ["room", "online"].includes(this.game.shown)) this.showRoom(); else if (this.game.shown === "room") Screens.drawRoom(r); });
    s.on("round", d => this.round(d));
    s.on("stage", d => this.stage(d));
    s.on("snap", d => { const m = this.game.online; if (m) m.round.receive(d); });
    s.on("events", list => { const m = this.game.online; if (m) m.round.events(list); });
    s.on("chose", () => {});
    s.on("ended", r => { if (!r) this.closed("The match was stopped.", true); });
    s.on("removed", () => { this.forget(); this.closed("The host removed you from the room."); });
    s.on("moved", () => { this.forget(); this.closed("You opened this room in another tab."); });
    setInterval(() => { if (s.connected && this.game.online) { const at = performance.now(); s.emit("ping!", () => { this.ping = performance.now() - at; }); } }, 2000);
    return s;
  }
  /* Ask the server something and wait for the answer. */
  ask(name, data) {
    this.wanted = true;
    return new Promise(done => this.connect().timeout(70000).emit(name, data, (late, r) => { this.wanted = false; done(late ? { error: "The server does not answer. Please try again." } : r || {}); }));
  }
  net(text) { $("net").textContent = text; $("net").hidden = !text; }
  forget() { this.room = null; Seat.set(null); }
  /* Sign-in changed: say hello to the server again, so it knows the account. */
  renew() { if (this.socket && !this.room) { this.socket.disconnect(); this.socket.connect(); } }

  /* Leave whatever is on the screen and say why. */
  closed(text, keepRoom = false) {
    const g = this.game;
    if (!keepRoom) this.forget();
    if (!g.online && g.state !== "menu") return;
    const show = () => { if (keepRoom && this.room) this.showRoom(); else { g.screen("online"); Screens.open("online"); } Screens.say("online", text); Screens.say("room", text); };
    g.online ? g.menu(show) : show();
  }

  /* ---------------- rooms ---------------- */
  async enter(kind, data) {
    Screens.say("online", "Connecting. A sleeping server needs up to a minute to wake up.");
    const r = await this.ask(kind, { ...data, name: Screens.guestName() });
    if (r.error) return Screens.say("online", r.error);
    Screens.say("online", "");
    Seat.set({ code: r.code, key: r.key });
    this.showRoom();
  }
  showRoom() {
    const g = this.game;
    if (!this.room) return;
    if (g.state !== "menu") return g.menu(() => this.showRoom());
    if (g.shown !== "room") { g.screen("room"); Screens.say("room", ""); }
    Screens.drawRoom(this.room);
  }
  async tell(name, data) { const r = await this.ask(name, data); Screens.say("room", r.error || ""); }

  /* Buttons that belong to online play. */
  go(where) {
    const g = this.game, me = this.room?.seats.find(s => s.id === this.room.you);
    if (where === "create") return this.enter("create", { size: 1 });
    if (where === "join") { const code = Screens.typedCode(); return code ? this.enter("join", { code }) : Screens.say("online", "Type the four letters of the room."); }
    if (where === "ready") return this.tell("ready", !me?.ready);
    if (where === "start") return this.tell("start");
    if (where === "leaveRoom") { this.socket.emit("leave"); this.forget(); g.screen("online"); Screens.open("online"); return; }
    if (where === "leaveMatch") { this.socket.emit("leave"); this.forget(); return g.menu(() => { g.screen("online"); Screens.open("online"); }); }
    if (where === "toRoom") return this.room ? this.showRoom() : g.menu();
    if (where === "loaded") return this.loaded();
  }

  /* ---------------- a match ---------------- */
  round(d) {
    const g = this.game, before = g.online;
    const round = new Replica({ level: d.level, seconds: d.seconds, you: d.you, onEvent: e => g.event(e), players: d.players.map(p => ({ id: p.id, name: p.name, side: p.side })) });
    round.players.forEach((p, i) => { p.team = d.players[i].team; });
    const start = () => {
      g.online = { round, number: d.round, info: d, stage: null };
      g.devils.clear(); g.strands.clear(); g.fx.clear(); g.arsenal.reset(); g.player.reset(); g.others.hide(); g.story.hideTools();
      g.show(round, round.me);
      g.artery.tear = 0; g.artery.capStrength = 100; g.artery.plaqueMesh.visible = g.artery.capMesh.visible = true;
      g.view = { scene: g.scene, camera: g.camera }; g.hideArms = false; g.paused = false; g.acts = 0;
      g.hud.clearCaption(); $("feed").replaceChildren();
    };
    start();
    if (!before) Sound.hush(false);
  }

  stage(d) {
    const g = this.game, m = g.online;
    if (!m) return;
    m.stage = d.stage; m.until = performance.now() + d.seconds * 1000; m.sent = false;
    if (d.stage === "loading") {
      g.state = "ready"; g.hud.show(false); g.screen("ready"); Screens.showRole(m);
    } else if (d.stage === "play") {
      if (g.state === "ready" || g.state === "upgrade" || !Input.locked) Input.lock(() => { if (g.paused && g.online) g.unpause(); });
      g.state = "online"; g.paused = false;
      if (d.phase === 2) { g.fx.clear(); g.arsenal.reset(); g.player.reset(); g.strands.fading = []; }
      g.enterPhase(d.phase); g.welcome(d.phase);
    } else if (d.stage === "scene") {
      g.state = "scene"; g.paused = false; g.hud.show(false); g.hud.clearCaption(); g.screen(null); g.others.hide(); g.round.haloLeft = 0;
      g.story.rupture(() => {}, true);
    } else if (d.stage === "upgrade") {
      if (g.state !== "scene") g.story.rupture(() => {}, true);               // came back just now
      g.state = "upgrade"; Input.unlock(); $("skip").hidden = true;
      const side = g.me.side;
      Screens.showUpgrades(side, side === "angel" ? d.angels : d.devils, d.cap, d.blockage, id => { this.socket.emit("choose", id); m.sent = true; Input.lock(); Screens.wait("Waiting for the others."); });
      g.screen("upgrade");
    } else if (d.stage === "result") {
      g.paused = false; Input.unlock(); g.hud.show(false); g.hud.clearCaption(); g.others.hide(); $("skip").hidden = true;
      g.state = d.last ? "matchend" : "roundend";
      m.result = d;
      g.fade(() => {
        g.hideArms = true; Sound.setMood("none");
        g.story.ending(d.result.held, d.result.blockage);
        d.last ? Screens.showMatch(m, d) : Screens.showRound(m, d);
        g.screen(d.last ? "matchend" : "roundend");
      }, 0.35);
    }
  }
  loaded() {
    const m = this.game.online;
    if (!m || m.stage !== "loading" || m.sent) return;
    m.sent = true;
    Input.lock(() => {}); this.socket.emit("loaded"); Screens.wait("Waiting for the others.");
  }
  /* Keys between the phases. */
  key(code) {
    const g = this.game;
    if (g.state === "scene" && (code === "Space" || code === "Enter")) { this.socket.emit("skip"); $("skip").textContent = "Waiting for the others."; return true; }
    if (g.state === "ready" && (code === "Space" || code === "Enter")) { this.loaded(); return true; }
    return false;
  }

  /* ---------------- every frame ---------------- */
  update(dt) {
    const g = this.game, m = g.online, r = m.round;
    const left = Math.max(0, Math.ceil((m.until - performance.now()) / 1000));
    if (g.state === "scene" || g.state === "upgrade" || g.state === "roundend" || g.state === "matchend") {
      g.story.update(dt); if (Number.isFinite(left)) Screens.countdown(left);
      return;
    }
    if (g.state === "ready") Screens.countdown(left);
    if (r.view === null) return;
    if (g.state === "online") g.move(dt);
    r.advance(dt);
    this.sinceSend += dt;
    if (this.sinceSend >= SEND_EVERY) { this.sinceSend %= SEND_EVERY; const box = r.outbox(); if (box && this.socket.connected) this.socket.emit("moves", box); }
    g.draw(dt);
  }
}

export const shareLink = code => location.origin + location.pathname + "?room=" + code;
export const linkedRoom = () => (new URLSearchParams(location.search).get("room") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
export const hasSeat = () => !!Seat.get();
