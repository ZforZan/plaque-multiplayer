/* ------------------------------------------------------------------
   rooms.js
   Rooms with a short code, up to six players and one host. This file also
   connects every player's messages to the right match.
------------------------------------------------------------------- */
import { randomInt, randomUUID } from "node:crypto";
import { ONLINE, DIFFICULTIES } from "../shared/config.js";
import { Match } from "./match.js";
import { cleanName } from "./accounts.js";
import { config } from "./config.js";

const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";              // no vowels, so a code never spells a word
const MOST_ROOMS = 40, EMPTY_MINUTES = 3;
const TEST_SECONDS = { phase1: 12, phase2: 14, countdown: 2, scene: 2, upgrade: 5, result: 4, back: 25 };

export class Rooms {
  constructor({ io, accounts, results }) {
    Object.assign(this, { io, accounts, results, rooms: new Map(), last: performance.now(), behind: 0 });
    io.use(async (socket, next) => {
      try { socket.data.player = await accounts.of(socket.handshake.headers.cookie); next(); }
      catch (e) { console.error("Connection:", e.message); next(new Error("The server could not read your account. Please try again.")); }
    });
    io.on("connection", socket => this.connect(socket));
    this.timer = setInterval(() => this.tick(), 1000 / 120);
  }
  stop() { clearInterval(this.timer); this.rooms.clear(); }

  /* Every match moves in steps of 1/60 second, however busy the computer is. */
  tick() {
    const now = performance.now();
    this.behind = Math.min(0.25, this.behind + (now - this.last) / 1000); this.last = now;
    while (this.behind >= 1 / 60) {
      this.behind -= 1 / 60;
      for (const room of this.rooms.values()) if (room.match) {
        try { room.match.step(); } catch (e) { console.error("Match " + room.code + " stopped:", e); room.match.cancel(); }
      }
    }
    if (now > (this.cleanAt || 0)) { this.cleanAt = now + 10000; this.clean(); }
  }
  clean() {
    for (const room of this.rooms.values()) {
      if (room.match || room.seats.some(s => s.socket)) room.emptySince = 0;
      else if (!room.emptySince) room.emptySince = Date.now();
      else if (Date.now() - room.emptySince > EMPTY_MINUTES * 60000) this.rooms.delete(room.code);
    }
  }

  newCode() { for (;;) { const code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(""); if (!this.rooms.has(code)) return code; } }

  /* ---------------- what everyone in a room can see ---------------- */
  view(room) {
    return { code: room.code, size: room.size, level: room.level, playing: !!room.match, seats: room.seats.map(s => ({
      id: s.id, name: s.name, team: s.team, ready: s.ready, host: s.id === room.host, here: !!s.socket, account: !!s.playerId })) };
  }
  tell(room) { const v = this.view(room); for (const s of room.seats) s.socket?.emit("room", { ...v, you: s.id }); }

  freeTeam(room) {
    const n = t => room.seats.filter(s => s.team === t).length;
    const a = n("a"), b = n("b");
    if (a + b >= room.size * 2) return null;
    return a <= b && a < room.size ? "a" : b < room.size ? "b" : "a";
  }

  enter(room, socket, name) {
    const seat = { id: randomUUID().slice(0, 8), key: randomUUID(), name: this.freshName(room, name), playerId: socket.data.player?.id || null, team: this.freeTeam(room), ready: false, socket };
    room.seats.push(seat);
    if (!room.host) room.host = seat.id;
    socket.data.room = room; socket.data.seat = seat;
    return { ok: true, code: room.code, key: seat.key };
  }
  /* The nickname of the account, or what a guest typed. Two equal names get a number. */
  nameOf(socket, typed) { return socket.data.player?.nickname || cleanName(typed) || "Guest " + randomInt(100, 1000); }
  freshName(room, name) {
    const taken = n => room.seats.some(s => s.name.toLowerCase() === n.toLowerCase());
    if (!taken(name)) return name;
    for (let i = 2; ; i++) if (!taken(name + " " + i)) return name + " " + i;
  }

  leave(socket) {
    const { room, seat } = socket.data;
    socket.data.room = socket.data.seat = null;
    if (!room || seat.socket !== socket) return;
    seat.socket = null;
    if (room.match) { const s = room.match.seats.find(x => x.id === seat.id); if (s) room.match.leave(s); }
    room.seats = room.seats.filter(s => s !== seat);
    this.newHost(room);
    this.tell(room);
  }
  newHost(room) { if (!room.seats.some(s => s.id === room.host)) room.host = (room.seats.find(s => s.socket) || room.seats[0])?.id || null; }

  /* ---------------- one player ---------------- */
  connect(socket) {
    /* Every message goes through here: not too many, and an error never stops the server. */
    let tokens = 60, at = Date.now();
    const on = (name, cost, work) => socket.on(name, (data, answer) => {
      if (typeof data === "function") { answer = data; data = null; }
      const now = Date.now(); tokens = Math.min(60, tokens + (now - at) / 1000 * 10); at = now;
      if (cost) { if (tokens < cost) return typeof answer === "function" && answer({ error: "Too many tries. Please wait a moment." }); tokens -= cost; }
      try { const r = work(data ?? {}); if (typeof answer === "function") answer(r ?? {}); }
      catch (e) { console.error("Message " + name + ":", e); if (typeof answer === "function") answer({ error: "Something went wrong." }); }
    });
    const seatInMatch = () => socket.data.room?.match?.seats.find(s => s.id === socket.data.seat?.id && s.send);
    const inRoom = work => data => { const { room, seat } = socket.data; return room && !room.match ? work(room, seat, data) : { error: "You are not in a room." }; };
    const asHost = work => inRoom((room, seat, data) => (room.host === seat.id ? work(room, data) : { error: "Only the host can do that." }));

    on("create", 10, d => {
      if (this.rooms.size >= MOST_ROOMS) return { error: "The server is full. Please try again in a few minutes." };
      this.leave(socket);
      const room = { code: this.newCode(), size: [1, 2, 3].includes(d.size) ? d.size : 1, level: 1, host: null, seats: [], match: null };
      this.rooms.set(room.code, room);
      const r = this.enter(room, socket, this.nameOf(socket, d.name));
      this.tell(room); return r;
    });
    on("join", 5, d => {
      const room = this.rooms.get(String(d.code || "").toUpperCase().trim());
      if (!room) return { error: "There is no room with that code." };
      if (room.match) return { error: "That room is in the middle of a match." };
      if (!this.freeTeam(room)) return { error: "That room is full." };
      this.leave(socket);
      const r = this.enter(room, socket, this.nameOf(socket, d.name));
      this.tell(room); return r;
    });
    /* Come back after losing the connection or loading the page again. */
    on("return", 3, d => {
      const room = this.rooms.get(String(d.code || "")), seat = room?.seats.find(s => s.key === d.key);
      if (!seat) return { error: "That room is closed." };
      if (seat.socket && seat.socket !== socket) { seat.socket.data.room = seat.socket.data.seat = null; seat.socket.emit("moved"); }
      seat.socket = socket; socket.data.room = room; socket.data.seat = seat;
      this.tell(room);
      const s = room.match?.seats.find(x => x.id === seat.id);
      if (s) room.match.returned(s, (type, data) => socket.emit(type, data));
      return { ok: true, code: room.code, key: seat.key, playing: !!s };
    });
    on("leave", 0, () => { this.leave(socket); });

    on("team", 1, inRoom((room, seat, team) => {
      if (!["a", "b"].includes(team) || seat.team === team) return;
      if (room.seats.filter(s => s.team === team).length >= room.size) return { error: "That team is full." };
      seat.team = team; seat.ready = false; this.tell(room);
    }));
    on("ready", 1, inRoom((room, seat, ready) => { seat.ready = !!ready; this.tell(room); }));
    on("setup", 1, asHost((room, d) => {
      if ([1, 2, 3].includes(d.size) && d.size !== room.size) {
        if (room.seats.length > d.size * 2) return { error: "There are too many players in the room for that." };
        room.size = d.size;
        for (const s of room.seats) if (room.seats.filter(x => x.team === s.team).length > room.size) s.team = s.team === "a" ? "b" : "a";
      }
      if (Number.isInteger(d.level) && DIFFICULTIES[d.level]) {
        if (DIFFICULTIES[d.level].locked && !socket.data.player?.left_main) return { error: "Beat Widowmaker with your account to unlock Left Main." };
        room.level = d.level;
      }
      for (const s of room.seats) s.ready = false;
      this.tell(room);
    }));
    on("remove", 1, asHost((room, id) => {
      const s = room.seats.find(x => x.id === id);
      if (!s || s.id === room.host) return;
      if (s.socket) { s.socket.emit("removed"); s.socket.data.room = s.socket.data.seat = null; }
      room.seats = room.seats.filter(x => x !== s); this.tell(room);
    }));
    on("start", 5, asHost(room => {
      if (room.seats.some(s => s.id !== room.host && !s.ready)) return { error: "Wait until everyone is ready." };
      this.start(room);
    }));

    /* ---- during a match ---- */
    on("moves", 0, data => { const s = seatInMatch(); if (s && Buffer.isBuffer(data) && data.length <= 1024) socket.data.room.match.receive(s, data); });
    on("loaded", 0, () => { const s = seatInMatch(); if (s) socket.data.room.match.loaded(s); });
    on("choose", 1, id => { const s = seatInMatch(); if (s) socket.data.room.match.choose(s, String(id)); });
    on("skip", 1, () => { const s = seatInMatch(); if (s) socket.data.room.match.skipScene(s); });
    /* To show how long messages take. */
    socket.on("ping!", answer => { if (typeof answer === "function") answer(); });

    socket.on("disconnect", () => {
      const { room, seat } = socket.data;
      if (!room || seat.socket !== socket) return;
      if (room.match) { seat.socket = null; const s = room.match.seats.find(x => x.id === seat.id); if (s) room.match.lost(s); this.tell(room); return; }
      /* In the lobby, wait a moment. The page may only be loading again. */
      seat.socket = null; seat.ready = false; this.tell(room);
      setTimeout(() => { if (!seat.socket && !room.match && room.seats.includes(seat)) { room.seats = room.seats.filter(s => s !== seat); this.newHost(room); this.tell(room); } }, 20000).unref();
    });
  }

  /* ---------------- a match ---------------- */
  start(room) {
    const seats = room.seats.filter(s => s.socket).map(s => ({ id: s.id, name: s.name, team: s.team, robot: false, playerId: s.playerId, send: (type, data) => s.socket?.emit(type, data) }));
    /* Robots take the empty places. */
    let n = 0;
    for (const team of ["a", "b"]) while (seats.filter(s => s.team === team).length < room.size) seats.push({ id: "robot" + ++n, name: "Robot " + n, team, robot: true, playerId: null, send: null });
    seats.sort((a, b) => (a.team < b.team ? -1 : a.team > b.team ? 1 : 0));
    room.match = new Match({
      code: room.code, level: room.level, seats, seconds: config.quick ? TEST_SECONDS : {},
      onChange: () => this.tell(room),
      onEnd: r => {
        room.match = null;
        for (const s of room.seats) s.ready = false;
        room.seats = room.seats.filter(s => s.socket); this.newHost(room);
        if (r) this.results.saveMatch(r).catch(e => console.error("A match was not saved:", e.message));
        for (const s of room.seats) s.socket.emit("ended", r ? { winner: r.winner, counted: r.counted } : null);
        this.tell(room);
      }
    });
    this.tell(room);
  }
}
