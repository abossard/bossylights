// The MCP server of the session that writes the acceptance tests: 2 tools, over stdio, 1 JSON message in each line.
// The session has no shell and reads only `acceptance/`. So no answer has a path or a line of another folder, and each file is checked before it runs (`allowed.mjs`).
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { faultsOf } from "./allowed.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const TESTS = join(ROOT, "acceptance/tests");
const KIT = join(ROOT, "acceptance/kit/index.ts");
const OUT = join(ROOT, "harness/out/acceptance/mcp");
const LOOK = join(OUT, "look");
const RESULTS = join(OUT, "results");
mkdirSync(TESTS, { recursive: true });
const kitAtStart = readFileSync(KIT, "utf8");
/** A picture uses much of the context of the session. */
const MOST_PICTURES = 4;

const TOOLS = [
  {
    name: "run_tests",
    description: "Runs the tests in acceptance/tests. It gives each passed and each failed test, the message, the DMX values and a picture of a failure.",
    inputSchema: {
      type: "object",
      properties: {
        file: { type: "string", description: "1 file of acceptance/tests, for example cues.spec.ts. Without it, all files run." },
        filter: { type: "string", description: "Only the tests with this text or regular expression in their name." },
      },
    },
  },
  {
    name: "look",
    description: "Opens a new desk, does your steps and gives a picture, the roles and names on the screen, and the DMX values. The steps are the body of a test in the words of acceptance/kit. Each desk.look() in them gives a picture too.",
    inputSchema: {
      type: "object",
      properties: {
        show: { type: "string", enum: ["empty", "Garage"] },
        output: { type: "string", enum: ["connected", "found"] },
        steps: { type: "string", description: 'For example: await desk.layout("Show"); await desk.widget("Page").find("option", "Red").press();' },
      },
    },
  },
];

const text = (text) => ({ type: "text", text });

/** Runs a program of `node_modules/.bin` to its end, and gives what it printed. */
const run = (program, args, env = {}) =>
  new Promise((ended) => {
    const child = spawn(join(ROOT, "node_modules/.bin", program), args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (part) => { out += part; });
    child.on("close", () => ended(out));
  });

/** A message without colours, source lines, stack lines and paths of the computer. */
const clean = (message = "") =>
  message
    .replace(/\u001b\[[\d;]*m/g, "")
    .replace(/\n*Call log:[\s\S]*/, "")
    .split("\n")
    .filter((line) => !/^\s*(>?\s*\d+ \||\|\s*\^|at )/.test(line))
    .join("\n")
    .replace(/(?<![\w/.])(file:\/\/)?\/[\w.@-]+(\/[^\s"'`),:]+)+/g, (path) => (path.startsWith(`${TESTS}/`) ? relative(TESTS, path) : "a file of the kit"))
    .trim();

/** Where in the file of the writer the error is. */
const placeOf = (error, folder) => {
  const at = `${error.message}\n${error.stack}\n${error.location?.file}:${error.location?.line}`.split(`${folder}/`)[1];
  return at === undefined ? "" : /^[\w.-]+:\d+/.exec(at)?.[0] ?? "";
};

/** The values of a panel are hundreds of channels. A run of channels in equal steps with 1 value is 1 entry, for example "2/1 to 2/317 in steps of 4: 255". */
function shortOf(levels) {
  const runs = [];
  for (const [channel, value] of Object.entries(levels)) {
    const [universe, address] = channel.split("/").map(Number);
    const run = runs.at(-1);
    const step = run && address - run.last;
    if (run?.universe === universe && run.value === value && (run.step === undefined || run.step === step)) Object.assign(run, { last: address, step });
    else runs.push({ universe, value, first: address, last: address });
  }
  return runs.map(({ universe, value, first, last, step }) => {
    if (step === undefined) return `${universe}/${first}: ${value}`;
    if (last === first + step) return `${universe}/${first}: ${value}; ${universe}/${last}: ${value}`;
    return `${universe}/${first} to ${universe}/${last}${step === 1 ? "" : ` in steps of ${step}`}: ${value}`;
  }).join("; ") || "none";
}

const specsOf = (suite) => [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specsOf)];

/** Runs Playwright on `folder` and gives its report. */
async function play(folder, args) {
  rmSync(RESULTS, { recursive: true, force: true });
  mkdirSync(RESULTS, { recursive: true });
  const file = join(OUT, "report.json");
  rmSync(file, { force: true });
  await run("playwright", ["test", "-c", "e2e/acceptance/playwright.config.ts", ...args], {
    ACCEPTANCE_TESTS: folder, ACCEPTANCE_RESULTS: RESULTS, PLAYWRIGHT_JSON_OUTPUT_FILE: file,
  });
  const report = JSON.parse(readFileSync(file, "utf8"));
  const tests = report.suites.flatMap(specsOf).map(({ title, tests: [{ results }] }) => {
    const { status, duration, errors = [], attachments = [] } = results.at(-1) ?? { status: "skipped", duration: 0 };
    const read = (name) => attachments.filter((each) => each.name === name).map(({ body }) => body);
    return { title, status, duration, errors, pictures: read("picture"), screens: read("screen").map((body) => Buffer.from(body, "base64").toString()), levels: read("dmx").map((body) => shortOf(JSON.parse(Buffer.from(body, "base64").toString()))) };
  });
  return { tests, errors: report.errors };
}

const picture = (data) => ({ type: "image", data, mimeType: "image/jpeg" });
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

async function runTests({ file, filter }) {
  const files = readdirSync(TESTS).filter((name) => !name.startsWith(".")).sort();
  if (files.length === 0) return [text("acceptance/tests has no file yet")];
  if (file !== undefined && !files.includes(file)) return [text(`acceptance/tests has no file ${JSON.stringify(file)}. It has: ${files.join(", ")}`)];
  const faults = files.flatMap((name) => (name.endsWith(".ts") ? faultsOf(name, readFileSync(join(TESTS, name), "utf8")) : [`${name}: acceptance/tests has only files with the ending .ts`]));
  if (faults.length > 0) return [text(`Nothing ran:\n${faults.join("\n")}`)];
  const [{ tests, errors }, types] = await Promise.all([
    play(TESTS, [...(file === undefined ? [] : [`/${file.replace(/\./g, "\\.")}$`]), ...(filter === undefined ? [] : [`--grep=${filter}`])]),
    run("tsc", ["-p", "e2e/acceptance"]),
  ]);
  const failed = tests.filter(({ status }) => status !== "passed");
  const wrongTypes = types.split("\n").filter((line) => line.startsWith("acceptance/tests/")).map(clean);
  return [
    text([
      `${tests.length - failed.length} passed, ${failed.length} failed`,
      ...errors.map((error) => `ERROR ${placeOf(error, TESTS)} ${clean(error.message)}`),
      ...wrongTypes.map((line) => `TYPE ${line}`),
      ...tests.map(({ title, status, duration, errors, levels }) =>
        status === "passed" ? `passed: ${title} (${seconds(duration)})` : [`FAILED: ${title} (${seconds(duration)})`, ...errors.map((error) => `${placeOf(error, TESTS)} ${clean(error.message)}`), ...levels.slice(-1).map((each) => `DMX at the end: ${each}`)].join("\n")),
    ].join("\n")),
    ...failed.flatMap(({ title, pictures }) => pictures.slice(-1).map((data) => [text(`The screen at the end of: ${title}`), picture(data)])).slice(0, MOST_PICTURES).flat(),
  ];
}

async function look({ show = "empty", output = "connected", steps = "" }) {
  const source = (kit) => `import { expect, test } from ${JSON.stringify(kit)};\ntest("look", ${JSON.stringify({ show, output })}, async ({ desk, dmx }) => {\n${steps}\nawait desk.look();\n});\n`;
  const faults = faultsOf("steps", source("../kit"));
  if (faults.length > 0) return [text(`Nothing ran:\n${faults.join("\n").replace(/(steps:|\()(\d+)/g, (_, before, line) => `${before}${line - 2}`)}`)];
  mkdirSync(LOOK, { recursive: true });
  writeFileSync(join(LOOK, "steps.spec.ts"), source(KIT.replace(/\/index\.ts$/, "")));
  const { tests: [test], errors } = await play(LOOK, []);
  if (test === undefined) return [text(errors.map(({ message }) => clean(message)).join("\n") || "The desk did not start")];
  return [
    text(test.status === "passed" ? "All steps are done." : test.errors.map((error) => `A step failed: ${placeOf(error, LOOK).replace(/^steps\.spec\.ts:(\d+)/, (_, line) => `line ${line - 2} of the steps:`)} ${clean(error.message)}`).join("\n")),
    ...test.pictures.flatMap((data, at) => [picture(data), text(`${test.screens[at]}\n\nDMX, all channels that are not 0: ${test.levels[at]}`)]),
  ];
}

async function call({ name, arguments: args = {} }) {
  if (readFileSync(KIT, "utf8") !== kitAtStart) return [text("acceptance/kit/index.ts changed. Nothing runs until it is as it was at the start of this session.")];
  if (name === "run_tests") return runTests(args);
  if (name === "look") return look(args);
  throw new Error(`There is no tool ${name}`);
}

const answers = {
  initialize: ({ protocolVersion }) => ({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "desk", version: "1" } }),
  ping: () => ({}),
  "tools/list": () => ({ tools: TOOLS }),
  "tools/call": (params) => call(params).then((content) => ({ content }), (error) => ({ content: [text(`This did not work: ${clean(error.message)}`)], isError: true })),
};

const say = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
/** 1 run at a time: the desks of a run already use the computer. */
let last = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim() === "") return;
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const answer = answers[method];
  if (answer === undefined) return say({ id, error: { code: -32601, message: `no method ${method}` } });
  last = last.then(async () => say({ id, result: await answer(params) }));
});
