// `scripts/agents/crew-watch [--dry] [SESSION]` (#473): every 2 minutes reads the panes, the mail and the agent
// logs of SESSION, lets crew-watch.mjs decide, and does what it says with tuios (--dry: prints it, does nothing).
// It stops, closes and kills nothing: Ctrl+C ends it and the one tuios call it may have running.
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { emptyMemory, isFreehandPane, tick } from "./crew-watch.mjs";

const EVERY_MS = 120_000;
const dry = process.argv.includes("--dry");
const session = process.argv.slice(2).find((a) => a !== "--dry") ?? "bossy-crew";
const self = process.env.TUIOS_PANE_ID ?? "";
const lead = process.env.CREW_LEAD ?? "lead";
const planner = process.env.CREW_PLANNER ?? "planner";
const reviewers = (process.env.CREW_REVIEWERS ?? "planner,ux-review,ux-review-2").split(",");

const freehandPanes = (process.env.CREW_FREEHAND_PANES ?? "planner,architect,dev-codex,dev-codex-2,dev-codex-3,dev-tools,dev-ux")
  .split(",").map((name) => name.trim()).filter(Boolean);

const tuios = (...args) => {
  const r = spawnSync("tuios", args, { encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`tuios ${args.slice(0, 4).join(" ")}: ${(r.error?.message ?? r.stderr).trim()}`);
  return r.stdout;
};
const json = (...args) => JSON.parse(tuios(...args, "--json"));
const agentsNow = () => json("list-agents", "-s", session).agents;

function readFacts() {
  const agents = agentsNow();
  if (freehandPanes.length) {
    const known = new Set(agents.map((a) => a.window_id));
    const all = json("list-agents", "-s", session, "--all").agents;
    agents.push(...all.filter((a) => a.window_id !== self && isFreehandPane(a, freehandPanes) && !known.has(a.window_id)));
  }
  const screens = {};
  const logs = {};
  for (const a of agents) {
    if (a.window_id === self) continue;
    if (isFreehandPane(a, freehandPanes)) {
      try {
        screens[a.window_id] = tuios("capture-pane", "-s", session, "-w", a.window_id, "--ansi", "--trim");
      } catch (error) {
        console.log(`${stamp()} Freehand screen for ${a.name} unavailable: ${error.message.split("\n")[0]}`);
      }
    } else if (a.harness_id === "claude-code" && (a.state === "idle" || a.state === "done"))
      screens[a.window_id] = tuios("capture-pane", "-s", session, "-w", a.window_id, "--ansi", "--trim");
    logs[a.window_id] = json("agent-log", "-s", session, "-w", a.window_id).entries ?? [];
  }
  const mail = json("read-agent-messages", "-s", session, "--peek", "--limit", "500").messages ?? [];
  return { session, self, lead, planner, reviewers, freehandPanes, agents, screens, mail, logs };
}

// A pane is typed into only if it is still at rest and not in focus now.
const stillTypable = (pane) =>
  agentsNow().some((a) => a.window_id === pane && a.harness_id === "claude-code" && !a.focused &&
    (a.state === "idle" || a.state === "done"));
const from = self ? ["--from", self] : [];

function perform(effect) {
  if (effect.kind === "mail") return tuios("send-agent-message", "-s", session, "-w", effect.to, ...from, effect.text);
  if (!stillTypable(effect.pane)) return "skipped: no longer at rest";
  return tuios("queue", "-s", session, "-w", effect.pane, effect.text);
}

const stamp = () => new Date().toTimeString().slice(0, 8);
const forbidden = new Set(); // a pane whose grants refuse the watch: printed once, no other verb is tried
let memory = emptyMemory();
console.log(`${stamp()} crew-watch on ${session}, every ${EVERY_MS / 60_000} min${dry ? ", dry: prints, does nothing" : ""}.`);
console.log(`${stamp()} lead ${lead}, planner ${planner}, reviewers ${reviewers.join(" ")}.`);
while (true) {
  try {
    const out = tick(memory, readFacts(), Date.now());
    memory = out.memory;
    for (const effect of out.effects) {
      const where = (effect.pane ?? effect.to).slice(0, 8);
      const what = effect.text ? `: ${effect.text}` : "";
      if (dry) console.log(`${stamp()} would ${effect.kind} ${where}${what}`);
      else if (forbidden.has(where)) continue;
      else
        try {
          const said = (perform(effect) ?? "").trim().split("\n")[0];
          console.log(`${stamp()} ${effect.kind} ${where}${what} -> ${said}`);
        } catch (error) {
          if (/forbidden|grant/.test(error.message)) forbidden.add(where);
          console.log(`${stamp()} ${effect.kind} ${where} failed: ${error.message.split("\n")[0]}`);
        }
    }
  } catch (error) {
    console.log(`${stamp()} scan failed: ${error.message.split("\n")[0]}`);
  }
  await sleep(EVERY_MS);
}
