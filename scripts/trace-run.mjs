// `npm run trace [-- --engine 127.0.0.1:7744]`: one log file for each session, written by a
// client of the running engine (#506). The lines come from trace.mjs; this file only feeds it.
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { NOTE, begin, fileName, stamp, step, traceFolder, utcOffset } from "./trace.mjs";

const { values } = parseArgs({ options: { engine: { type: "string", default: "127.0.0.1:7744" } } });
const engine = values.engine;
const start = new Date();
const east = -start.getTimezoneOffset();
const folder = traceFolder(process.env, process.platform, homedir());
const file = join(folder, fileName(start, east));

mkdirSync(folder, { recursive: true });
console.log(`trace: ${file}`);
appendFileSync(file, `${stamp(start, east)} frame=- ${NOTE}\n`);

let state = begin(engine, utcOffset(east));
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
  if (result.act === "subscribe") socket.send(JSON.stringify("Subscribe"));
  if (result.act?.exit !== undefined) {
    if (socket) socket.onclose = socket.onerror = socket.onmessage = null;
    socket?.close();
    process.exit(result.act.exit);
  }
}

/** Opens the socket. A host that drops packets is `close` after 10 s, not after the system's TCP limit. */
function open() {
  const deadline = setTimeout(() => feed("close"), 10_000);
  socket = new WebSocket(`ws://${engine}/api`);
  socket.onopen = () => {
    clearTimeout(deadline);
    feed("open");
  };
  socket.onmessage = (message) => feed(JSON.parse(String(message.data)));
  socket.onclose = () => feed("close");
  socket.onerror = () => feed("close");
}

process.on("SIGINT", () => feed("stop"));
process.on("SIGTERM", () => feed("stop"));

open();
