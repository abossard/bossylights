// What the computer did during a test run, measured by a program with no part of the desk in it. When it was late too, a long wait of a test is no stop of the desk.
// `report.ts` starts it for each run. It measures 3 things again and again, with 1 s between: how late a timer ends, how long a new connection to a port of its own takes, and how long the start of a program takes.
// It writes each measure as a line of JSON (`Measure`). It is a report and no limit. It ends with the run: its input closes then.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { connect, createServer, type AddressInfo } from "node:net";
import { loadavg } from "node:os";
import { setTimeout as later } from "node:timers/promises";

/** A measure: what it measured, when it started in milliseconds since 1970, how many milliseconds it took, and the load average at its end. For the timer, `from` is its planned end and `took` is how late it was. */
export type Measure = { what: "timer" | "connection" | "program"; from: number; took: number; load: number };

const PAUSE_MS = 1000;

async function measure(what: Measure["what"], run: () => Promise<unknown>, planned = 0) {
  for (;;) {
    const from = Date.now() + planned;
    await run();
    const took = Date.now() - from;
    console.log(JSON.stringify({ what, from, took, load: loadavg()[0] } satisfies Measure));
    await later(PAUSE_MS);
  }
}

process.stdin.resume().on("end", () => process.exit());
const server = createServer((socket) => socket.end()).listen(0, "127.0.0.1", () => {
  const { port } = server.address() as AddressInfo;
  void measure("timer", () => later(PAUSE_MS), PAUSE_MS);
  void measure("connection", () => once(connect(port, "127.0.0.1").resume(), "connect"));
  void measure("program", () => once(execFile("/usr/bin/true"), "exit"));
});
