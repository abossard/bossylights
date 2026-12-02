// `npm run up` (#423): starts what is missing of the desktop app and the garage and desks server, opens the tabs and
// prints one table. Anything already running is reused. Ctrl+C stops what up started, and nothing else.
// up.mjs decides; this file looks, starts and stops. Each started part writes its output to a log in the temp folder.
import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PARTS, kindOf, opener, plan, table, tabs } from "./up.mjs";

const COMMANDS = { app: ["npm", ["run", "dev"]], rig: ["node", ["research/rig-viz/server.mjs"]] };
/** Hang guards, generous because a busy machine is normal: the app builds the engine and the shell first. */
const LIMITS = { app: 20 * 60_000, rig: 2 * 60_000 };
/** What must answer before a started part counts as up. */
const READY = { app: ["app", "engine"], rig: ["rig"] };
const windows = process.platform === "win32";

async function look(part) {
  try {
    const r = await fetch(PARTS[part].probe, { signal: AbortSignal.timeout(1500) });
    return { status: r.status, body: await r.text(), headers: Object.fromEntries(r.headers) };
  } catch {
    return null;
  }
}
const lookAll = async () =>
  Object.fromEntries(await Promise.all(Object.keys(PARTS).map(async (part) => [part, kindOf(part, await look(part))])));

const started = new Map(); // part -> { child, log }
let stopping = false;

function start(part) {
  const log = join(tmpdir(), `bossylights-up-${part}.log`);
  const out = openSync(log, "w");
  const [command, args] = COMMANDS[part];
  const child = spawn(command, args, { stdio: ["ignore", out, out], detached: !windows, shell: windows });
  child.on("exit", (code) => {
    if (stopping) return;
    console.error(`up: ${PARTS[part].name} ended (exit ${code}), log ${log}. Stopping the rest.`);
    void stopAll(code || 1);
  });
  started.set(part, { child, log });
}

const pause = (ms) => new Promise((later) => setTimeout(later, ms));
/** Once a stop began, the rest of the start waits here until the stop ends the process. */
const halted = () => new Promise(() => {});

async function ready(part) {
  const until = Date.now() + LIMITS[part];
  while (Date.now() < until) {
    if (stopping) return halted();
    const all = await Promise.all(READY[part].map(async (p) => kindOf(p, await look(p))));
    if (all.every((kind) => kind === "ours")) return;
    await pause(500);
  }
  throw new Error(`${PARTS[part].name} did not answer within ${LIMITS[part] / 1000} s, log ${started.get(part).log}`);
}

/** Whether any process of the child's group still runs. Its first process may have ended before the rest. */
function groupAlive(child) {
  if (windows) return child.exitCode === null && child.signalCode === null;
  try {
    process.kill(-child.pid, 0);
    return true;
  } catch {
    return false;
  }
}
const signal = (child, name) => {
  try {
    process.kill(-child.pid, name);
  } catch {
    // The group is gone already.
  }
};
async function gone(child, ms) {
  const until = Date.now() + ms;
  while (groupAlive(child) && Date.now() < until) await pause(100);
}

/** Stops a started part's process group: SIGTERM, then SIGKILL after 2 s for any process that ignores it. */
async function kill(child) {
  if (!groupAlive(child)) return;
  if (windows) {
    spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    return gone(child, 5000);
  }
  signal(child, "SIGTERM");
  await gone(child, 2000);
  signal(child, "SIGKILL");
  await gone(child, 2000);
}

/** Asks the engine to stop: it saves the show first. Answers when it replied or closed the socket. */
function askStop() {
  return new Promise((done) => {
    const socket = new WebSocket(`ws://127.0.0.1:${PARTS.engine.port}/api`);
    socket.onopen = () => socket.send(JSON.stringify("Stop"));
    socket.onmessage = (event) => {
      if (JSON.parse(String(event.data)) === "Stopping") done();
    };
    socket.onerror = done;
    socket.onclose = done;
  });
}

/**
 * The shell starts the engine in a process group of its own, so stopping the app leaves it running. A Ctrl+C while
 * the shell waits for it may come before it answers: look for it a little longer than the shell waits (5 s). After
 * Stop, waits until its port is free: it saves the show before it lets go.
 */
async function stopEngine() {
  const until = Date.now() + 6000;
  while (kindOf("engine", await look("engine")) !== "ours") {
    if (Date.now() >= until) return;
    await pause(300);
  }
  await Promise.race([askStop(), pause(5000)]);
  const free = Date.now() + 10_000;
  while (Date.now() < free && (await look("engine")) !== null) await pause(200);
}

let stopsEngine = false;
async function stopAll(code) {
  if (stopping) return;
  stopping = true;
  const app = started.get("app");
  if (app) {
    await kill(app.child);
  }
  if (stopsEngine) await stopEngine();
  const rig = started.get("rig");
  if (rig) {
    await kill(rig.child);
  }
  process.exit(code);
}

process.on("SIGINT", () => void stopAll(0));
process.on("SIGTERM", () => void stopAll(0));

try {
  const found = await lookAll();
  const planned = plan(found);
  if (planned.refusal) throw new Error(planned.refusal);
  stopsEngine = planned.stopsEngine;
  for (const part of planned.starts) start(part);
  if (planned.starts.length) console.log(`up: starting ${planned.starts.map((p) => PARTS[p].name).join(" and ")}…`);
  await Promise.all(planned.starts.map(ready));
  if (stopping) await halted();
  const rig = await look("rig");
  const desks = rig ? JSON.parse(rig.body).desks : [];
  for (const tab of tabs(desks)) {
    const [command, args] = opener(process.platform, tab.url);
    spawn(command, args, { stdio: "ignore", detached: true }).unref();
  }
  console.log(table(found, planned.starts, desks));
  if (!planned.starts.length) process.exit(0);
} catch (error) {
  console.error(`up: ${error.message}`);
  await stopAll(1);
}
