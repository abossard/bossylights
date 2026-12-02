// `npm run trace [-- --engine 127.0.0.1:7744]`: one log file for each session, written by a
// client of the running engine (#506). The lines come from trace.mjs; this file only feeds it.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { NOTE, apiVersion, begin, fileName, stamp, step, traceFolder, utcOffset } from "./trace.mjs";

const { values } = parseArgs({ options: { engine: { type: "string", default: "127.0.0.1:7744" } } });
const engine = values.engine;
const api = apiVersion(readFileSync(new URL("../ui/src/engine-api.ts", import.meta.url), "utf8"));
const start = new Date();
const east = -start.getTimezoneOffset();
const folder = traceFolder(process.env, process.platform, homedir());
const file = join(folder, fileName(start, east));

mkdirSync(folder, { recursive: true });
console.log(`trace: ${file}`);
appendFileSync(file, `${stamp(start, east)} frame=- ${NOTE}\n`);

let state = begin(engine, api, utcOffset(east));
let socket = null;

function feed(event) {
  try {
    handle(event);
  } catch (error) {
    appendFileSync(file, `${stamp(new Date(), east)} frame=- end the trace failed: ${error}\n`);
    process.exit(1);
  }
}

function handle(event) {
  const now = new Date();
  const result = step(state, event, stamp(now, -now.getTimezoneOffset()));
  state = result.state;
  if (result.lines.length > 0) appendFileSync(file, result.lines.map((line) => `${line}\n`).join(""));
  if (result.act === "open") open();
  if (result.act === "subscribe") socket.send(JSON.stringify("Subscribe"));
  if (result.act?.exit !== undefined) {
    if (socket) socket.onclose = socket.onerror = socket.onmessage = null;
    socket?.close();
    process.exit(result.act.exit);
  }
}

function open() {
  socket = new WebSocket(`ws://${engine}/api`);
  socket.onopen = () => feed("open");
  socket.onmessage = (message) => feed(JSON.parse(String(message.data)));
  socket.onclose = () => feed("close");
  socket.onerror = () => feed("close");
}

process.on("SIGINT", () => feed("stop"));
process.on("SIGTERM", () => feed("stop"));

try {
  const answer = await fetch(`http://${engine}/version`, { signal: AbortSignal.timeout(10_000) });
  feed({ version: Number((await answer.text()).trim()) });
} catch {
  feed("close");
}
