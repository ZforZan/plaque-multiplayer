/* ------------------------------------------------------------------
   screens.js
   Every screen that is made from data: levels, skills to choose, rooms,
   results, leaderboards, the account and the settings.
------------------------------------------------------------------- */
import { CONFIG, DIFFICULTIES } from "/shared/config.js";
import { cleanCode, el } from "./elements.js";
import { $, Save } from "./base.js";
import { Sound } from "./audio.js";
import { Input } from "./input.js";
import { Account } from "./account.js";
import { SKILLS, skillButton, skillFor } from "./skills.js";
import { QUALITY, Quality } from "./quality.js";
import { Game } from "./game.js";
import { shareLink } from "./online.js";

const percent = v => (v === null || v === undefined ? "none" : (Math.round(v * 10) / 10) + "%");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const sideName = s => (s === "angel" ? "Angel cell" : "Devil cell");

export const Screens = {
  /* ---------------- moving between screens ---------------- */
  open(name) {
    if (name === "difficulty") this.showLevels();
    if (name === "online") this.showOnline();
    if (name === "board") this.showBoard();
    if (name === "account") this.showAccount();
  },
  back() {
    const parent = { room: null, online: "menu", account: this.from || "menu" }[Game.shown];
    if (parent === null) return;                              // leaving a room needs its own button
    this.from = null;
    Game.go(parent || "menu");
  },
  menu() {
    const d = Game.level;
    $("menuLevel").textContent = d.name + (d.label ? ", " + d.label.toLowerCase() : "");
    $("whoText").textContent = Account.player ? Account.name || "Choose a nickname" : "Sign in";
  },
  /* A short message on a screen. */
  say(name, text) { const e = $(name + "Say"); if (e) e.textContent = text || ""; },
  countdown(seconds) { const text = String(seconds); for (const e of document.querySelectorAll(".left")) if (e.textContent !== text) e.textContent = text; },
  wait(text) { for (const e of document.querySelectorAll(".waiting")) e.textContent = text; },

  /* ---------------- levels ---------------- */
  /* A map of the heart arteries. Each level marks where the blockage is. */
  drawMap(index) {
    const vessels = [
      ["M150 24C152 44 150 58 146 74", 15, "trunk"],
      ["M146 74C132 112 128 158 134 206 138 246 150 288 168 326", 11, "lad"],
      ["M146 74C178 78 214 92 236 124 254 152 258 190 250 232", 10, "side"],
      ["M132 160C112 176 98 198 90 228", 6, "branch"], ["M134 212C152 222 166 240 174 262", 5, "d2"],
      ["M212 98C216 128 212 160 200 190", 6, "om"],
      ["M124 26C92 40 60 74 52 122 46 172 62 226 98 268", 11, "right"], ["M54 150C76 158 88 170 96 188", 5, "rb"]
    ];
    const blocks = [
      { x: 104, y: 187, r: 8, part: 0.55 },          // a small side branch
      { x: 243, y: 140, r: 11, part: 0.7 },          // partly blocked
      { x: 136, y: 104, r: 14, part: 1 },            // start of the LAD
      { x: 150, y: 52, r: 18, part: 1 }              // the trunk
    ][index];
    const ns = d => d.map(([p, w, id]) => `<path d="${p}" stroke-width="${w}" data-v="${id}"/>`).join("");
    $("heartMap").innerHTML = `
      <path d="M160 48C206 20 292 44 298 128 304 214 236 300 172 346 104 312 24 236 24 140 24 60 104 22 160 48z" fill="#4a0d12" stroke="#a53a30" stroke-width="4"/>
      <g fill="none" stroke="#200407" stroke-linecap="round" transform="translate(3 4)">${ns(vessels)}</g>
      <g fill="none" stroke="#e8503f" stroke-linecap="round">${ns(vessels)}</g>
      <circle cx="${blocks.x}" cy="${blocks.y}" r="${blocks.r + 9}" fill="none" stroke="#ffc65a" stroke-width="3.5"/>
      <circle cx="${blocks.x}" cy="${blocks.y}" r="${blocks.r * 0.86}" fill="#2a0307"/>
      <path d="M${blocks.x - blocks.r * 0.62} ${blocks.y}a${blocks.r * 0.62} ${blocks.r * 0.62} 0 1 1 ${blocks.r * 1.24} 0${blocks.part < 1 ? `A${blocks.r} ${blocks.r * 0.35} 0 0 0 ${blocks.x - blocks.r * 0.62} ${blocks.y}` : `a${blocks.r * 0.62} ${blocks.r * 0.62} 0 1 1 ${-blocks.r * 1.24} 0`}z" fill="#f0b429"/>`;
    const d = DIFFICULTIES[index];
    $("levelName").textContent = d.name; $("levelFact").textContent = d.fact; $("levelPlay").textContent = d.play;
  },

  levelButtons(box, chosen, choose, locked) {
    box.replaceChildren(...DIFFICULTIES.map((d, i) => {
      const shut = d.locked && locked, extra = shut ? "Beat Widowmaker to unlock" : d.label;
      const b = el("button", { className: "level" }, el("span", {}, d.level), el("b", {}, d.name, extra ? el("small", {}, extra) : ""));
      b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(i === chosen)); b.setAttribute("aria-disabled", String(!!shut));
      b.onclick = () => (shut ? Sound.notReady() : (Sound.click(), choose(i)));
      return b;
    }));
    return [...box.children];
  },
  showLevels() {
    this.levelButtons($("levels"), Game.levelIndex, i => { Game.levelIndex = i; Save.set("level", i); Account.keep({ level: i }); this.showLevels(); }, !Save.get("leftMain", false))
      .forEach((b, i) => { b.onmouseenter = b.onfocus = () => this.drawMap(i); });
    this.drawMap(Game.levelIndex);
  },

  /* ---------------- between the phases ---------------- */
  showUpgrades(side, ids, cap, start, choose) {
    const devil = side === "devil", list = devil ? CONFIG.devilUpgrades : CONFIG.upgrades;
    $("upgradeLead").textContent = `Cap Strength was ${cap}% when the plaque tore, so the artery starts ${start}% blocked. ` +
      (devil ? `You can choose from ${ids.length} skills.` : ids.length >= 4 ? "You guarded it well and can choose from every skill." : `You can choose from ${ids.length} skills.`);
    $("s-upgrade").classList.toggle("devil", devil); $("upgradeWait").hidden = !Game.online; this.wait("");
    this.offers = ids.map(id => list.find(u => u.id === id)); this.chooseOffer = choose;
    $("upgrades").replaceChildren(...this.offers.map((u, i) => {
      const icon = skillButton(skillFor(side, u.id), 2); icon.querySelector("em").remove();
      const b = el("button", { className: "upgrade" }, icon, el("b", {}, u.name), el("span", {}, u.text));
      b.onclick = () => this.pickUpgrade(i);
      return b;
    }));
  },
  pickUpgrade(i) {
    if (Game.state !== "upgrade" || !this.offers[i] || !this.chooseOffer) return;
    const choose = this.chooseOffer; this.chooseOffer = null;
    [...$("upgrades").children].forEach((b, k) => { b.disabled = true; b.classList.toggle("chosen", k === i); });
    Sound.halo(); choose(this.offers[i].id);
  },

  rows(box, rows) { box.replaceChildren(...rows.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, String(v))))); },

  showResults(won, s, level, unlocked, saved) {
    $("resultTitle").textContent = won ? "Zandrew turned 100" : "Zandrew died at 11:59 PM";
    const text = !won ? "The blockage reached 90%. He was one minute from his birthday."
      : s.final < 60 ? "He blew out every candle himself." : s.final < 80 ? "He is weak, but his family is with him." : "It was very close. One candle was enough.";
    $("resultText").textContent = text + (unlocked ? " You unlocked the hardest level, Left Main." : "");
    this.rows($("stats"), [["Final blockage", s.final + "%"], ["Cap Strength saved", s.capLeft + "%"], ["Difficulty", level.name],
      ["Devil cells destroyed", s.kills], ["Strands cut", s.strandsCut], ["Times knocked out", s.knockouts]]);
    const note = $("resultSaved"); note.textContent = "";
    if (!Account.player && Account.reached) note.textContent = "Sign in to keep your results on the leaderboard.";
    saved.then(t => { if (t) note.textContent = t; });
  },

  /* ---------------- playing online ---------------- */
  guestName() { const v = $("guestName").value.trim(); if (v) Save.set("name", v); return v; },
  typedCode() { return cleanCode($("roomCode").value); },
  showOnline() {
    this.say("online", "");
    $("guestLine").hidden = !!Account.name; $("nameLine").hidden = !Account.name;
    $("nameLine").textContent = Account.name ? "You play as " + Account.name + "." : "";
    $("onlineSign").hidden = !!Account.player;
    if (!$("guestName").value) $("guestName").value = Save.get("name", "");
  },

  drawRoom(room) {
    const me = room.seats.find(s => s.id === room.you), host = !!me?.host;
    $("roomName").textContent = room.code;
    const team = (letter, title, note) => {
      const list = room.seats.filter(s => s.team === letter), box = $("team-" + letter);
      const rows = list.map(s => {
        const state = !s.here ? "Connecting" : s.host ? "Host" : s.ready ? "Ready" : "Not ready";
        const row = el("li", { className: s.id === room.you ? "you" : "" }, el("b", {}, s.name), el("span", { className: s.ready || s.host ? "yes" : "" }, state));
        if (host && s.id !== room.you) row.append(el("button", { className: "small", onclick: () => { Sound.click(); Game.net.tell("remove", s.id); } }, "Remove"));
        return row;
      });
      for (let i = list.length; i < room.size; i++) {
        const row = el("li", { className: "free" }, el("b", {}, "Robot"), el("span", {}, "until somebody joins"));
        if (me && me.team !== letter && i === list.length) row.append(el("button", { className: "small", onclick: () => { Sound.click(); Game.net.tell("team", letter); } }, "Move here"));
        rows.push(row);
      }
      box.replaceChildren(el("h3", {}, title), el("p", {}, note), el("ul", {}, ...rows));
    };
    team("a", "Team Gold", "Angels first, then Devils"); team("b", "Team Violet", "Devils first, then Angels");

    const choice = (box, items, chosen, set) => box.replaceChildren(...items.map(([v, text, off]) => {
      const b = el("button", { disabled: !host || !!off }, text); b.setAttribute("aria-pressed", String(v === chosen)); b.onclick = () => { Sound.click(); Game.net.tell("setup", set(v)); }; return b;
    }));
    choice($("roomSize"), [[1, "1 against 1"], [2, "2 against 2"], [3, "3 against 3"]], room.size, size => ({ size }));
    choice($("roomLevel"), DIFFICULTIES.map((d, i) => [i, d.name, d.locked && !Account.player?.leftMain]), room.level, level => ({ level }));
    const others = room.seats.filter(s => !s.host), all = others.every(s => s.ready);
    $("roomStart").hidden = !host; $("roomReady").hidden = host;
    $("roomStart").setAttribute("aria-disabled", String(!all)); $("roomReady").textContent = me?.ready ? "Not ready yet" : "I am ready";
    $("roomNote").textContent = room.playing ? "The match is ending." : host ? (all ? "Start whenever you like. Robots take the empty places." : "Wait until everyone is ready.") : me?.ready ? "The host starts the match." : "Press the button when you are ready.";
  },
  async copyLink() {
    const link = shareLink(Game.net.room.code);
    try { await navigator.clipboard.writeText(link); this.say("room", "The link is copied. Send it to your friends."); }
    catch (e) { this.say("room", link); }
  },

  /* Before a round: which side you play and what your keys do. */
  showRole(m) {
    const me = m.round.me, devil = me.side === "devil";
    $("s-ready").classList.toggle("devil", devil);
    $("readyRound").textContent = `Round ${m.number} of 2`; $("readySide").textContent = "You are " + (devil ? "a Devil cell" : "an Angel cell");
    $("readyGoal").textContent = devil ? "First, break the plaque open. Then close the artery to 90% before the time is over." : "First, guard the plaque until the time is over. Then keep the artery open: the blockage must stay below 90%.";
    $("readyKeys").replaceChildren(...SKILLS[me.side].map(s => el("div", {}, skillButton(s), el("p", {}, el("b", {}, s.phase2 ? `${s.name}, then ${s.phase2.name}` : s.name), " ", ABOUT[s.id]))));
    const names = side => m.round.players.filter(p => p.side === side).map(p => p.name).join(", ");
    $("readyTeams").textContent = `Angels: ${names("angel")}. Devils: ${names("devil")}.`;
    this.wait("");
  },
  score(r) { return r.held ? `The artery stayed open. Final blockage: ${percent(r.blockage)}` : `The artery closed after ${Math.round(r.lasted)} seconds of Phase 2`; },
  showRound(m, d) {
    const mine = m.round.me.side, won = (mine === "angel") === d.result.held;
    $("roundTitle").textContent = won ? (mine === "angel" ? "You kept it open" : "You closed it") : mine === "angel" ? "The artery closed" : "They kept it open";
    const goal = d.result.held ? `finish below ${percent(d.result.blockage)}` : `keep it open for longer than ${Math.round(d.result.lasted)} seconds`;
    $("roundText").textContent = this.score(d.result) + ". Now the teams swap sides. " + (mine === "angel" ? `The others must ${goal} to win.` : `Your team must ${goal} to win.`);
    this.personal($("roundStats"), m, d.result);
  },
  personal(box, m, result) {
    const me = m.round.me, s = result.players.find(p => p.id === me.id);
    this.rows(box, me.side === "angel"
      ? [["Devil cells destroyed", s.kills], ["Strands cut", s.strandsCut], ["Devil players knocked out", s.takedowns], ["Times knocked out", s.knockouts]]
      : [["Cap Strength broken", s.capDamage + "%"], ["Strands spun", s.strandsSpun], ["Angels knocked out", s.takedowns], ["Times knocked out", s.knockouts]]);
  },
  showMatch(m, d) {
    const team = m.round.me.team, all = [...m.info.before, d.result], names = t => m.round.players.filter(p => p.team === t).map(p => p.name).join(", ");
    $("matchTitle").textContent = d.winner === "draw" ? "It is a draw" : d.winner === team ? "Your team wins" : "The other team wins";
    const row = t => { const r = all.find(r => r.angels === t); return el("tr", { className: t === team ? "you" : "" }, el("th", {}, names(t)), el("td", {}, r.held ? "Held" : "Closed"), el("td", {}, percent(r.blockage)), el("td", {}, r.held ? "All of it" : Math.round(r.lasted) + " s")); };
    $("matchTable").replaceChildren(el("tr", {}, el("th", {}, "As Angels"), el("th", {}, "Artery"), el("th", {}, "Final blockage"), el("th", {}, "Lasted in Phase 2")), row(team), row(team === "a" ? "b" : "a"));
    $("matchText").textContent = all.every(r => r.held) ? "Both teams kept the artery open, so the lower blockage wins." : all.some(r => r.held) ? "Only one team kept the artery open." : "Nobody kept the artery open, so the team that lasted longer wins.";
    this.personal($("matchStats"), m, d.result);
  },

  /* ---------------- leaderboards ---------------- */
  async showBoard(tab = this.tab || "online", level = this.boardLevel ?? Game.levelIndex) {
    this.tab = tab; this.boardLevel = level;
    for (const b of $("boardTabs").children) b.setAttribute("aria-pressed", String(b.dataset.tab === tab));
    $("boardLevels").hidden = tab !== "solo";
    $("boardLevels").replaceChildren(...DIFFICULTIES.map((d, i) => { const b = el("button", { onclick: () => { Sound.click(); this.showBoard("solo", i); } }, d.name); b.setAttribute("aria-pressed", String(i === level)); return b; }));
    $("boardLead").textContent = tab === "online" ? "Finished matches of players with an account. A match does not count if somebody left." : "The lowest final blockage of every player who kept the artery open.";
    const table = $("boardTable"), note = $("boardNote"); table.replaceChildren(); note.textContent = "Loading";
    try {
      const { rows } = await Account.ask(tab === "online" ? "leaderboard/online" : "leaderboard/solo?level=" + level);
      if (this.tab !== tab || this.boardLevel !== level) return;
      const head = tab === "online" ? ["", "Player", "Wins", "Rounds won as Angels", "Rounds won as Devils", "Matches"] : ["", "Player", "Final blockage", "Cap Strength saved", "Devil cells destroyed"];
      const cells = r => (tab === "online" ? [r.place, r.name, r.wins, r.angelWins, r.devilWins, r.matches] : [r.place, r.name, percent(r.blockage), r.cap + "%", r.kills]);
      note.textContent = rows.length ? "" : "Nobody is here yet. You could be the first.";
      if (rows.length) table.replaceChildren(el("tr", {}, ...head.map(h => el("th", {}, h))), ...rows.map(r => el("tr", { className: r.you ? "you" : "" }, ...cells(r).map(c => el("td", {}, String(c))))));
    } catch (e) { note.textContent = "The leaderboard needs the server, and it did not answer."; }
  },

  /* ---------------- account ---------------- */
  async showAccount() {
    const p = Account.player;
    this.say("account", "");
    $("signedOut").hidden = !!p; $("signedIn").hidden = !p;
    if (!p) {
      $("googleBox").hidden = !Account.googleClientId; $("testBox").hidden = !Account.testSignIn;
      $("noSign").hidden = !!Account.googleClientId || Account.testSignIn;
      if (Account.googleClientId) this.googleButton();
      return;
    }
    $("accountTitle").textContent = p.nickname || "Choose a nickname";
    $("nickname").value = p.nickname || "";
    if (!p.nickname) $("nickname").focus();
    try {
      const { online: o, solo: s, last } = await Account.ask("stats");
      this.rows($("accountStats"), [["Online matches", o.matches], ["Matches won", o.wins], ["Players knocked out", o.takedowns], ["Solo games", s.games], ["Solo games won", s.wins], ["Best final blockage", percent(s.best)],
        ["Devil cells destroyed", o.kills + s.kills], ["Strands cut online", o.strands_cut], ["Strands spun online", o.strands_spun]]);
      $("accountLast").replaceChildren(...last.map(m => el("li", {}, `${m.size} against ${m.size} on ${DIFFICULTIES[m.level].name}: ${m.result}${m.counted ? "" : ", not counted"}`)));
      $("accountLastTitle").hidden = !last.length;
    } catch (e) { this.say("account", "Your numbers could not be loaded."); }
  },
  googleButton() {
    const draw = () => {
      window.google.accounts.id.initialize({ client_id: Account.googleClientId, callback: r => this.signIn({ credential: r.credential }) });
      window.google.accounts.id.renderButton($("googleButton"), { theme: "filled_black", size: "large", shape: "pill", text: "signin_with" });
    };
    if (window.google?.accounts) return draw();
    const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = draw; s.onerror = () => this.say("account", "Google's sign-in button did not load. Check your connection.");
    document.head.append(s);
  },
  async signIn(proof) {
    try {
      await Account.signIn(proof); Game.net.renew();
      const s = Account.player.settings;
      if (typeof s.volume === "number") Sound.setVolume(s.volume);
      if (typeof s.sensitivity === "number") { Input.sensitivity = s.sensitivity; Save.set("sensitivity", s.sensitivity); }
      if (typeof s.level === "number") Game.setLevel(s.level);
      this.settings(); this.showAccount();
    } catch (e) { this.say("account", e.message); }
  },
  async account(action) {
    try {
      if (action === "nickname") { await Account.nickname($("nickname").value); Game.net.renew(); if (this.from) return this.back(); this.showAccount(); this.say("account", "Saved."); }
      if (action === "signOut") { await Account.signOut(); Game.net.renew(); this.showAccount(); }
      if (action === "delete") {
        const b = $("deleteAccount");
        if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Press again to delete everything"; setTimeout(() => { delete b.dataset.sure; b.textContent = "Delete my account"; }, 5000); return; }
        await Account.remove(); Game.net.renew(); this.showAccount(); this.say("account", "Your account and your results are deleted.");
      }
    } catch (e) { this.say("account", e.message); }
  },

  /* ---------------- settings ---------------- */
  settings() {
    document.querySelectorAll(".settings").forEach(box => {
      const slider = (name, min, max, value, change) => el("label", {}, name, Object.assign(document.createElement("input"), { type: "range", min, max, step: 0.05, value, oninput: e => change(Number(e.target.value)) }));
      const choice = el("div", { className: "choice" }, ...Object.keys(QUALITY).map(q => {
        const b = el("button", { onclick: () => { if (Quality.name !== q) { Save.set("quality", q); location.reload(); } } }, QUALITY[q].label);
        b.setAttribute("aria-pressed", String(Quality.name === q)); return b;
      }));
      box.replaceChildren(slider("Sound volume", 0, 1, Sound.volume, v => { Sound.setVolume(v); Account.keep({ volume: v }); }),
        slider("Mouse speed", 0.2, 3, Input.sensitivity, v => { Input.sensitivity = v; Save.set("sensitivity", v); Account.keep({ sensitivity: v }); }),
        el("div", {}, "Graphics", choice, el("p", { className: "speed" }, "Changing the graphics reloads the game.")));
    });
  },

  /* The buttons and forms that are always on the page. */
  start() {
    this.settings();
    $("joinForm").onsubmit = e => { e.preventDefault(); Game.go("join"); };
    $("roomCode").oninput = e => { e.target.value = cleanCode(e.target.value); };
    $("copyLink").onclick = () => { Sound.click(); this.copyLink(); };
    $("onlineSign").onclick = () => { this.from = "online"; Game.go("account"); };
    for (const b of $("boardTabs").children) b.onclick = () => { Sound.click(); this.showBoard(b.dataset.tab); };
    $("nickForm").onsubmit = e => { e.preventDefault(); Sound.click(); this.account("nickname"); };
    $("testForm").onsubmit = e => { e.preventDefault(); Sound.click(); this.signIn({ test: $("testName").value }); };
    $("signOut").onclick = () => { Sound.click(); this.account("signOut"); };
    $("deleteAccount").onclick = () => { Sound.click(); this.account("delete"); };
    Account.onChange = () => this.menu();
  }
};

/* What each skill does, in one line. */
const ABOUT = {
  shot: "Hold it to keep firing.", close: "Strong, and it knocks enemies away.", slash: "Cuts a whole line of enemies and strands.", burst: "Throws enemies back and widens the artery.",
  halo: "Protects the plaque, or stops the clot. Your team shares its rest.",
  bite: "Hurts Angels in front of you, and the plaque.", spike: "Slows an Angel down.", drill: "Drill into the plaque in Phase 1. Spin a strand at the clot in Phase 2.", call: "Brings more Devil cells to you.", pulse: "The Angels lose their warning arrow."
};
