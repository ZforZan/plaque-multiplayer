/* ------------------------------------------------------------------
   balance.js
   Robots play many rounds without a screen, to see if both sides have a
   fair chance.   node tests/balance.js [rounds]
------------------------------------------------------------------- */
import { Round } from "../shared/round.js";
import { Robot } from "../shared/robot.js";
import { ONLINE, DIFFICULTIES } from "../shared/config.js";

export function playRound({ level = 1, angels = 1, devils = 1, angelSkill = 0.6, devilSkill = 0.6, seconds, online = true, seed = 1 }) {
  const players = [...Array(angels).fill("angel"), ...Array(devils).fill("devil")].map((side, i) => ({ id: "r" + i, name: "Robot", side }));
  const round = new Round({ level, players, seed, online, seconds: seconds || (online ? { phase1: ONLINE.phase1Seconds, phase2: ONLINE.phase2Seconds } : undefined) });
  const robots = round.players.map(p => new Robot(round, p, p.side === "angel" ? angelSkill : devilSkill));
  const run = state => { while (round.state === state) { for (const r of robots) round.command(r.player, r.play(1 / 60)); round.step(1 / 60); } };
  round.startPhase1(); run("phase1");
  for (const p of round.players) p.upgrade = round.upgradesFor(p)[0].id;
  round.startPhase2(); run("phase2");
  return round;
}

if (process.argv[1]?.endsWith("balance.js")) {
  const n = Number(process.argv[2]) || 30;
  const table = (title, cases) => { console.log("\n" + title); for (const c of cases) {
    const list = Array.from({ length: n }, (_, i) => playRound({ ...c.o, seed: i + 1 })), mean = f => (list.reduce((a, r) => a + f(r), 0) / n).toFixed(1);
    console.log(c.name.padEnd(34), "Angels hold", String(Math.round(list.filter(r => r.held).length / n * 100)).padStart(3) + "%", "| cap", mean(r => r.cap).padStart(5), "| blockage", mean(r => r.blockage).padStart(5), "| lasted", mean(r => r.time), "s");
  } };
  table("Online, equal robots", [1, 2, 3].flatMap(t => DIFFICULTIES.map((d, level) => ({ name: `${t} against ${t}, ${d.name}`, o: { level, angels: t, devils: t } }))));
  table("Solo, a good robot", DIFFICULTIES.map((d, level) => ({ name: d.name, o: { level, devils: 0, online: false, angelSkill: 0.75 } })));
}
