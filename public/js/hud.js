/* ------------------------------------------------------------------
   hud.js
   Everything drawn on top of the 3D picture with HTML and SVG:
   meters, clock, skill buttons, messages and subtitles.
------------------------------------------------------------------- */
import { clamp, clockText } from "/shared/numbers.js";
import { skillsOf } from "/shared/round.js";
import { V1, $ } from "./base.js";
import { Sound } from "./audio.js";
import { SKILLS, skillButton } from "./skills.js";

export class Hud {
  constructor(game) {
    this.game = game;
    this.skills = {};
    this.ecg = $("ecg").getContext("2d");
    this.trace = new Float32Array(200); this.glow = new Float32Array(200); this.head = 0; this.traceWait = 0;
    this.last = {};
    this.captionTime = 0; this.edgeTime = 0;
    this.turn = 0;
  }

  /* Only touch the page when a value really changed. */
  put(id, value) { if (this.last[id] !== value) { this.last[id] = value; $(id).textContent = value; } }
  mark(id, name, value) { const k = id + name; if (this.last[k] !== value) { this.last[k] = value; $(id).setAttribute(name, value); } }

  show(on) { $("hud").hidden = !on; }

  /* ---------------- messages ---------------- */
  restart(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  banner(title, text) { $("bannerTitle").textContent = title; $("bannerText").textContent = text; this.restart($("banner"), "on"); }
  pop(text) { $("pop").textContent = text; this.restart($("pop"), "on"); }
  edge(text) { $("edgeNote").textContent = text; $("edgeNote").classList.add("on"); this.edgeTime = 0.5; }
  caption(who, text, seconds = 4.2) {
    $("captionWho").textContent = who || ""; $("captionText").textContent = text;
    $("caption").classList.add("on"); this.captionTime = seconds;
  }
  clearCaption() { this.captionTime = 0; $("caption").classList.remove("on"); }
  hitMark(kill) { const c = $("cross"); c.classList.remove("kill"); this.restart(c, kill ? "kill" : "hit"); }
  bump() { this.restart($("meter"), "bump"); }
  ready(id) { this.restart(this.skills[id].el, "ready"); }
  press(id) { const el = this.skills[id].el; el.classList.add("press"); setTimeout(() => el.classList.remove("press"), 110); }

  hurt(angle) {
    const r = $("hurtRing");
    r.style.transform = `rotate(${angle}rad)`;
    r.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: "ease-in" });
  }

  /* Where something is around you: 0 is ahead, positive is to the right. */
  angleTo(pos) { const p = this.game.me; V1.subVectors(pos, p.pos); return Math.atan2(V1.dot(p.right), V1.dot(p.forward)); }

  /* Who knocked out whom, at the right side. */
  feed(text, side) {
    const e = document.createElement("p"); e.textContent = text; e.className = side;
    $("feed").append(e); while ($("feed").children.length > 4) $("feed").firstChild.remove();
    setTimeout(() => e.remove(), 5200);
  }

  /* Small reminders of the keys. Each disappears once you have used it. */
  hints(list) {
    const box = $("hints");
    box.replaceChildren(...list.map(([id, keys, text]) => {
      const s = document.createElement("span"); s.dataset.id = id;
      for (const k of keys) { const e = document.createElement("kbd"); e.textContent = k; s.append(e); }
      s.append(text);
      return s;
    }));
  }
  hintDone(id) { const s = $("hints").querySelector(`[data-id="${id}"]`); if (s) s.classList.add("done"); }

  /* Make the display fit the side you play and the phase. */
  setPhase(phase) {
    const side = this.game.me.side, devil = side === "devil";
    $("hud").classList.toggle("devil", devil);
    $("lumenPhase1").style.display = phase === 1 ? "" : "none";
    $("lumenPhase2").style.display = phase === 2 ? "" : "none";
    this.put("meterName", phase === 1 ? "Cap Strength" : "Blockage");
    this.put("meterNote", phase === 1 ? (devil ? "Break the plaque open" : "Keep the plaque closed") : devil ? "You win at 90%" : "You lose at 90%");
    this.skills = {};
    $("skills").replaceChildren(...SKILLS[side].map(s => { const el = skillButton(s, phase); this.skills[s.id] = { el, num: el.querySelector("em"), last: "", wait: 0 }; return el; }));
  }

  setUpgrade(id) { for (const k in this.skills) this.skills[k].el.classList.toggle("better", k === id); }

  /* Both teams at the top of the screen. Only teammates show their health. */
  drawTeams() {
    const g = this.game, box = $("teams");
    box.hidden = !g.online;
    if (!g.online) return;
    const key = g.round.players.map(p => p.name + p.side).join();
    if (this.teamKey !== key) {
      this.teamKey = key;
      const chip = p => { const e = document.createElement("div"); e.className = "chip " + p.side + (p === g.me ? " you" : ""); e.innerHTML = "<b></b><i><u></u></i>"; e.firstChild.textContent = p.name; p.chip = { e, bar: e.querySelector("u"), last: "" }; return e; };
      const mine = document.createElement("div"), theirs = document.createElement("div"), mid = document.createElement("span");
      mid.id = "roundName";
      mine.append(...g.round.players.filter(p => p.side === g.me.side).map(chip)); theirs.append(...g.round.players.filter(p => p.side !== g.me.side).map(chip));
      box.replaceChildren(mine, mid, theirs); delete this.last.roundName;
    }
    this.put("roundName", `Round ${g.online.number} of 2`);
    for (const p of g.round.players) {
      const friend = p.side === g.me.side, text = `${p.alive ? 1 : 0}${p.away ? 1 : 0}${friend ? Math.round(p.health) : 0}`;
      if (p.chip.last === text) continue;
      p.chip.last = text; p.chip.e.classList.toggle("out", !p.alive); p.chip.e.classList.toggle("away", !!p.away);
      p.chip.bar.style.width = friend ? Math.max(0, p.health) + "%" : p.alive ? "100%" : "0%";
    }
  }

  /* 4, 3, 2, 1 before a phase begins. */
  drawCount() {
    const h = this.game.round.hold, n = this.game.online && h > 0 ? Math.ceil(h) : 0;
    if (this.last.count === n) return;
    this.last.count = n;
    if (n > 0 && n < 6) { $("count").textContent = n; this.restart($("count"), "on"); Sound.count(false); }
  }

  /* ---------------- every frame ---------------- */
  update(dt) {
    const g = this.game, p = g.me, phase = g.round.phase, cap = g.round.cap;

    /* The meter is a slice through the artery. */
    if (phase === 1) {
      this.put("meterNumber", String(Math.ceil(cap)));
      const k = cap / 100;
      this.mark("capLine", "stroke-width", (0.6 + 5 * k).toFixed(2));
      this.mark("capLine", "stroke", k > 0.5 ? "#ffe9d2" : k > 0.25 ? "#ffb08a" : "#ff5a48");
      this.mark("capLine", "stroke-dasharray", k > 0.75 ? "none" : `${(4 + 20 * k).toFixed(1)} ${(5 - 4 * k).toFixed(1)}`);
      $("meter").classList.toggle("low", cap < 25);
    } else {
      const shown = g.round.blockage * g.artery.clot.grow;
      this.put("meterNumber", String(Math.floor(shown)));
      const r = 43 * (1 - shown / 100), off = Math.min(9, r * 0.3) * g.artery.clot.grow;
      this.mark("opening", "r", r.toFixed(2)); this.mark("opening", "cx", (50 + off * 0.7).toFixed(2)); this.mark("opening", "cy", (50 + off * 0.7).toFixed(2));
      this.mark("loseLine", "cx", (50 + off * 0.7).toFixed(2)); this.mark("loseLine", "cy", (50 + off * 0.7).toFixed(2));
      this.mark("opening", "stroke", shown > 80 ? "#ff5a48" : shown > 65 ? "#ff9b54" : "#ffd27a");
      $("meter").classList.toggle("low", shown >= 75);
    }

    this.put("clockTime", clockText(g.round.clock));
    if (g.online) {
      const left = Math.max(0, Math.ceil(g.round.seconds[phase === 2 ? "phase2" : "phase1"] - g.round.time));
      this.put("clockNote", `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left in Phase ${phase}`);
    } else this.put("clockNote", phase === 2 ? "Hold on until 11:59 PM" : "He turns 100 at midnight");
    this.drawTeams(); this.drawCount();

    /* Health */
    const h = Math.max(0, Math.round(p.health));
    this.put("healthNumber", String(h));
    if (this.last.arc !== h) {
      this.last.arc = h;
      this.mark("healthArc", "stroke-dasharray", `${h} 100`);
      this.mark("healthArc", "stroke", h > 35 ? "#ffc65a" : "#ff4a3a");
    }
    $("surgeNote").classList.toggle("on", g.heart.surge > 0.25);
    this.drawTrace(dt);

    /* Skill buttons */
    const names = skillsOf(p);
    for (const id in this.skills) {
      const s = this.skills[id], wait = p.wait[id] || 0;
      if (id === names.main || id === names.second) continue;
      if (s.wait > 0 && wait <= 0) { Sound.ready(); this.ready(id); }
      s.wait = wait;
      const text = wait > 0 ? String(Math.ceil(wait)) : "";
      if (s.last !== text) { s.last = text; s.num.textContent = text; s.el.classList.toggle("cooling", wait > 0); }
      const turn = wait > 0 ? clamp(wait / names.full(p, id), 0, 1).toFixed(3) : "0";
      if (s.turn !== turn) { s.turn = turn; s.el.style.setProperty("--wait", turn); }
    }

    /* Angels: point to the worst danger behind your back. Devils: point to the plaque or the clot. */
    const arrow = $("plaqueArrow"), goal = p.alive ? this.goal(p, phase) : null, show = goal ? this.point(arrow, goal) : 0;
    if (this.last.arrow !== show) { this.last.arrow = show; arrow.style.opacity = show; }

    const danger = g.round.danger > 0 ? (0.4 + 0.6 * g.heart.surge).toFixed(1) : "0";
    if (this.last.danger !== danger) { this.last.danger = danger; $("hud").style.setProperty("--danger", danger); }
    if (this.last.alive !== p.alive) { this.last.alive = p.alive; $("knocked").classList.toggle("on", !p.alive); }
    if (!p.alive) this.put("knockedTime", String(Math.ceil(p.down)));

    if (this.edgeTime > 0) { this.edgeTime -= dt; if (this.edgeTime <= 0) $("edgeNote").classList.remove("on"); }
    this.tickCaption(dt);
  }

  tickCaption(dt) {
    if (this.captionTime > 0) { this.captionTime -= dt; if (this.captionTime <= 0) $("caption").classList.remove("on"); }
  }

  goal(p, phase) {
    const { round, artery } = this.game;
    if (p.side === "devil") {
      if (phase === 1) return p.drill ? null : artery.point(artery.plaque.s, artery.plaque.angle, 8);
      return Math.abs(p.s - artery.clot.s) < 12 ? null : artery.point(artery.clot.s, 0, 0);
    }
    if (p.hidden > 0) return null;                          // a Dark Pulse hides it
    const cells = round.cells.list, one = f => cells.find(f)?.pos;
    if (phase === 1) return round.devils.find(d => d.drill)?.pos || one(d => d.state === "bite" && d.type === "borer") || one(d => d.state === "bite");
    return one(d => d.state === "spin");
  }

  /* Turn an arrow around the crosshair towards something off screen. */
  point(el, pos) {
    const p = this.game.me;
    V1.subVectors(pos, p.pos);
    const x = V1.dot(p.right), y = V1.dot(p.upward), z = V1.dot(p.forward), side = Math.hypot(x, y);
    if (z > 0 && side / z < 0.75) return 0;
    const a = Math.atan2(x, y), r = Math.min(innerHeight * 0.30, 260);
    el.style.transform = `translate(${Math.sin(a) * r / 16}rem, ${-Math.cos(a) * r / 16}rem) rotate(${a}rad)`;
    return 0.95;
  }

  /* The heart monitor line. The gold part is the surge. */
  drawTrace(dt) {
    this.traceWait += dt;
    const heart = this.game.heart;
    while (this.traceWait > 1 / 90) {
      this.traceWait -= 1 / 90;
      const t = heart.position, bell = (c, w) => Math.exp(-(((t - c) / w) ** 2));
      const v = heart.stopped ? 0 : 0.16 * bell(0.90, 0.030) - 0.14 * bell(0.004, 0.009) + bell(0.028, 0.013) - 0.28 * bell(0.056, 0.012) + 0.26 * bell(0.30, 0.050);
      this.trace[this.head] = v; this.glow[this.head] = heart.surge;
      this.head = (this.head + 1) % this.trace.length;
    }
    const c = this.ecg, n = this.trace.length, W = 400, H = 92;
    c.clearRect(0, 0, W, H);
    c.lineWidth = 4.5; c.lineJoin = "round"; c.lineCap = "round";
    for (const gold of [false, true]) {
      c.beginPath(); c.strokeStyle = gold ? "#ffc65a" : "#e9705a";
      let pen = false;
      for (let i = 0; i < n; i++) {
        const k = (this.head + i) % n, on = this.glow[k] > 0.25;
        const x = 4 + i / (n - 1) * (W - 8), y = H * 0.68 - this.trace[k] * H * 0.58;
        if (on === gold || !gold) { pen ? c.lineTo(x, y) : c.moveTo(x, y); pen = true; } else pen = false;
      }
      c.stroke();
    }
  }
}
