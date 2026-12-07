// Start and stop one real stack. No source from Bossylights is used to read the output.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { appendFileSync, closeSync, copyFileSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { ddpRow, ROUTE, runNight, WIDTHS } from "./night-journey.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const guard = () => AbortSignal.timeout(10_000); // hang guard only
const hash = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

/** Run a child that we own and save its diagnostic output. */
function start(program, args, log, env = process.env) {
  const fd = openSync(log, "wx");
  let child;
  try {
    child = spawn(program, args, { cwd: root, env, stdio: ["ignore", "pipe", fd] });
  } finally {
    closeSync(fd);
  }
  let exited = false;
  const closed = new Promise((settle) => child.once("close", (code, signal) => { exited = true; settle({ code, signal }); }));
  const lines = createInterface({ input: child.stdout });
  return {
    lines,
    async firstLine() {
      const result = await Promise.race([
        once(lines, "line", { signal: guard() }).then(([line]) => line),
        once(child, "error").then(([error]) => { throw error; }),
        closed.then((exit) => { throw new Error(`${program} stopped before it was ready: ${JSON.stringify(exit)}; see ${log}`); }),
      ]);
      return result;
    },
    async stop() {
      if (!exited && child.pid) child.kill();
      await closed;
    },
  };
}

function client(address) {
  return async (request) => {
    const socket = new WebSocket(`ws://${address}/api`);
    const deadline = guard();
    try {
      return await new Promise((answer, fail) => {
        deadline.addEventListener("abort", () => fail(new Error(`No engine reply to ${JSON.stringify(request)}`)), { once: true });
        socket.addEventListener("open", () => socket.send(JSON.stringify(request)), { once: true });
        socket.addEventListener("message", ({ data }) => {
          const reply = JSON.parse(data);
          if (typeof reply === "string" || !("Changed" in reply || "Health" in reply)) answer(reply);
        });
        socket.addEventListener("error", () => fail(new Error(`Cannot reach ${address}`)), { once: true });
        socket.addEventListener("close", () => fail(new Error("Engine ended the connection before its reply")), { once: true });
      });
    } finally {
      socket.close();
    }
  };
}

async function setup(request, artifacts, port) {
  const send = (command) => request({ Send: { command } });
  async function accepted(command) {
    const reply = await send(command);
    if (reply !== "Accepted") throw new Error(`${JSON.stringify(command)}: ${JSON.stringify(reply)}`);
  }
  const patch = await send({ PatchStrip: { name: "Row 1", pixels: 80, color: "Rgbw", at: { universe: 2, address: 1 } } });
  const fixture = patch.Patched?.fixture;
  if (!Number.isInteger(fixture)) throw new Error(`Cannot patch Row 1: ${JSON.stringify(patch)}`);
  await accepted({ PutStep: { look: 1, name: "Row 1 blue", step: {
    target: { Fixture: { fixture } },
    values: { intensity: 65535, colour: { red: 0, green: 0, blue: 65535 }, position: null, zoom: null, gobos: [null, null, null] },
  } } });
  const show = join(artifacts, "working.bossylights");
  const saved = await request({ SaveShowAs: { path: show } });
  if (saved !== "Accepted") throw new Error(`Cannot save the prepared show: ${JSON.stringify(saved)}`);
  const prepared = join(artifacts, "row-1.bossylights");
  copyFileSync(show, prepared);
  const digest = hash(prepared);
  await accepted({ SetOutput: {
    output: 1,
    kind: { Ddp: { address: `127.0.0.1:${port}`, color: "Rgbw" } },
    universes: { first: 2, count: 1 },
    rate: "30",
  } });
  return {
    digest,
    async reset() {
      const picture = (await request("Query")).Picture;
      for (const { play } of picture.state.plays) await accepted({ StopLook: { play } });
      await accepted({ SetBlackoutLatch: { on: false } });
    },
  };
}

async function held(sha, artifacts, repeats, target) {
  const path = (name) => join(artifacts, name);
  const write = (name, object) => writeFileSync(path(name), JSON.stringify(object, null, 2) + "\n", { flag: "wx" });
  const rows = [];
  let fatal = null;
  let ui, engine, receiver;
  try {
    receiver = start("python3", [join(here, "night-witness.py"), path("ddp.jsonl")], path("receiver.stderr"));
    const { port, clock } = JSON.parse(await receiver.firstLine());
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("No loopback UDP port from receiver");
    const frames = [];
    let invalid;
    receiver.lines.on("line", (line) => {
      if (invalid) return;
      try {
        const packet = JSON.parse(line);
        frames.push({ ...packet, row: ddpRow(Buffer.from(packet.hex, "hex")) });
      } catch (cause) {
        invalid = cause;
      }
    });
    const witness = {
      count: () => frames.length,
      slice(start, end) {
        if (invalid) throw invalid;
        return frames.slice(start, end);
      },
    };
    ui = await createServer({ root: join(root, "ui"), server: { host: "127.0.0.1", port: 0, strictPort: true, hmr: false } });
    await ui.listen();
    const uiPort = ui.httpServer.address().port;
    const binary = join(target, "debug/bossylights-engine");
    engine = start(binary, ["--listen", "127.0.0.1:0", "--universes", "5"], path("engine.stderr"), {
      ...process.env, BOSSYLIGHTS_TEST_PAGE_PORT: String(uiPort),
    });
    const engineReady = await engine.firstLine();
    const address = /http:\/\/(127\.0\.0\.1:[1-9][0-9]*)\b/.exec(engineReady)?.[1];
    if (!address) throw new Error(`Cannot read the engine address: ${engineReady}`);
    const request = client(address);
    const show = await setup(request, artifacts, port);
    write("run.json", {
      productCommit: sha, kitCommit: sha, node: process.version, engineSha256: hash(binary),
      show: "row-1.bossylights", initialShowSha256: show.digest,
      profile: "row-1-blue-v1", answers: "docs/agents/verification-night.md", repeats, widths: WIDTHS,
      capture: "ddp.jsonl", receiver: "Independent Python UDP socket on loopback",
      clock: `Host wall clock: Chromium trusted pointerdown and ${clock}`,
    });
    await runNight({ address, ui: `http://127.0.0.1:${uiPort}`, artifacts, repeats, witness, reset: show.reset, writeAttempt(row) {
      appendFileSync(path("attempts.jsonl"), JSON.stringify(row) + "\n");
      rows.push(row);
    } });
  } catch (error) {
    fatal = error.message;
  } finally {
    await Promise.all([engine?.stop(), receiver?.stop(), ui?.close()]);
  }
  const results = WIDTHS.flatMap(({ width }) => ROUTE.map(([id]) => {
    const records = rows.filter((row) => row.width === width && row.id === id);
    const pass = records.filter((row) => row.status === "pass").length;
    const fail = records.filter((row) => row.status === "fail").length;
    return { width, id, planned: repeats, pass, fail, noEvidence: repeats - pass - fail, passRate: pass / repeats };
  }));
  const samples = rows.flatMap(({ status, timing }) => status === "pass" && timing?.latencyMs != null ? [timing.latencyMs] : []).sort((a, b) => a - b);
  const percentile = (p) => samples.length ? samples[Math.ceil(samples.length * p) - 1] : null;
  write("summary.json", { profile: "row-1-blue-v1", productCommit: sha, kitCommit: sha, fatal, results,
    timingMs: { count: samples.length, ambiguous: rows.filter((row) => row.timingAmbiguous).length, p50: percentile(0.5), p95: percentile(0.95), max: samples.at(-1) ?? null },
    visualReview: "not performed", hardware: "not performed", wholeNight: "not tested" });
  console.table(results);
  if (fatal) console.error(fatal);
  console.log(`Evidence: ${artifacts}`);
  if (fatal || results.some(({ pass }) => pass !== repeats)) process.exitCode = 1;
}

async function main(args) {
  if (args[0] === "--inside-slot") return held(args[1], args[2], Number(args[3]), args[4]);
  const [sha, directory, count = "10", ...extra] = args;
  if (extra.length || !/^[0-9a-f]{40}$/.test(sha ?? "") || !directory || !/^[1-9][0-9]?$/.test(count)) {
    throw new Error("Usage: node scripts/agents/verify-night.mjs FULL_COMMIT NEW_EVIDENCE_DIR [REPEATS_PER_WIDTH: 1-99]");
  }
  if (git("rev-parse", "HEAD") !== sha || git("status", "--porcelain")) throw new Error("Use a clean checkout of the exact commit");
  const artifacts = resolve(directory);
  if (!relative(root, artifacts).startsWith("../")) throw new Error("The evidence directory must be outside the checkout");
  mkdirSync(artifacts);
  const options = { cwd: root, env: { ...process.env, CARGO_BUILD_JOBS: "4" } };
  execFileSync("nice", ["-n", "15", "cargo", "build", "--locked", "-p", "engine-slot", "-p", "engine-server"], { ...options, stdio: "inherit" });
  const target = JSON.parse(execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], options)).target_directory;
  const child = spawn(join(target, "debug/engine-slot"), [process.execPath, fileURLToPath(import.meta.url), "--inside-slot", sha, artifacts, count, target], { ...options, stdio: "inherit" });
  const [code] = await once(child, "exit");
  if (git("rev-parse", "HEAD") !== sha || git("status", "--porcelain")) throw new Error("The exact checkout changed during the run");
  process.exitCode = code ?? 1;
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
