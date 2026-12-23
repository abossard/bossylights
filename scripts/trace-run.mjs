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

/** Writes `text` at the end of the file. A program that started the trace with a channel hears it: on macOS, the watch of a folder can lose a change. */
function append(text) {
  appendFileSync(file, text);
  process.send?.("written");
}

mkdirSync(folder, { recursive: true });
console.log(`trace: ${file}`);
append(`${stamp(start, east)} frame=- ${NOTE}\n`);

let state = begin(engine, utcOffset(east));
let socket = null;

function feed(event) {
  try {
    handle(event);
  } catch (error) {
    failed(error);
  }
}

function failed(error) {
  append(`${stamp(new Date(), east)} frame=- end the trace failed: ${error}\n`);
  process.exit(1);
}

/** A message of the engine. Text that is not JSON (a socket of another program) ends the trace as a failure. */
function received(text) {
  let message;
  try {
    message = JSON.parse(text);
  } catch (error) {
    failed(error);
  }
  feed(message);
}

function handle(event) {
  const now = new Date();
  const result = step(state, event, stamp(now, -now.getTimezoneOffset()));
  state = result.state;
  if (result.lines.length > 0) append(result.lines.map((line) => `${line}\n`).join(""));
  if (result.act === "subscribe") socket.send(JSON.stringify("Subscribe"));
  if (result.act?.exit !== undefined) {
    if (socket) socket.onclose = socket.onerror = socket.onmessage = null;
    socket?.close();
    process.exit(result.act.exit);
  }
}

function connect(path, opened) {
  const made = new WebSocket(`ws://${engine}/${path}`);
  made.onopen = opened;
  made.onmessage = (message) => received(String(message.data));
  made.onclose = () => feed("close");
  made.onerror = () => feed("close");
  return made;
}

/** The messages of the MIDI controller have a socket of their own. It opens first, so the trace has each message after its line `start`. After that, only the end of the other socket ends the trace. */
function open() {
  const controller = connect("controller", () => {
    controller.onclose = controller.onerror = null;
    socket = connect("api", () => feed("open"));
  });
}

process.on("SIGINT", () => feed("stop"));
process.on("SIGTERM", () => feed("stop"));

// A host that drops packets ends the trace after 10 s, not after the system's TCP limit.
setTimeout(() => feed("deadline"), 10_000);
open();
