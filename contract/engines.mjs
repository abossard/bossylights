// Every engine behind the port, as the contract suite opens it: a fresh engine for each case.
// Run the suite through `cargo run -q -p engine-slot -- ...`: the Rust engine takes the machine's one engine slot.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { browserPort } from "../ui/src/browser-port.ts";
import { socketPort } from "../ui/src/socket-port.ts";
import { labPort } from "./lab-port.mjs";

const ROOT = new URL("../", import.meta.url);
const WASM = new URL("target/wasm32-unknown-unknown/release/browser_engine.wasm", ROOT);
const SERVER = new URL("target/debug/bossylights-engine", ROOT);

/** A stepped clock: each request is 25 ms after the one before, in µs. */
function stepped() {
  let at = 0;
  return () => (at += 25_000);
}

/** The in-browser engine: crates/browser-engine as WebAssembly, on a stepped clock. */
export function browser() {
  const module = new WebAssembly.Module(readFileSync(WASM));
  return { open: browserPort(module, stepped(), 1), stop: async () => {} };
}

/** The Theory Lab, on a stepped clock. */
export function lab() {
  return { open: labPort(stepped()), stop: async () => {} };
}

/** The Rust engine process, as the desktop shell runs it, on a free port. Its own clock. */
export async function rust() {
  const port = await freePort();
  const server = spawn(SERVER.pathname, ["--listen", `127.0.0.1:${port}`, "--universes", "1"], { stdio: "ignore" });
  const ended = new Promise((resolve) => server.once("exit", resolve));
  await until(async () => (await fetch(`http://127.0.0.1:${port}/health`).catch(() => undefined))?.ok === true);
  return {
    open: socketPort(new URL(`ws://127.0.0.1:${port}/api`)),
    stop: async () => {
      server.kill();
      await ended;
    },
  };
}

export const ENGINES = { browser, rust, lab };

function freePort() {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** Asks `ready` again until it is true. A hang guard of 10 s, never a timing check (docs/coding.md, rule 8). */
export async function until(ready) {
  for (const deadline = Date.now() + 10_000; Date.now() < deadline; await new Promise((resolve) => setTimeout(resolve, 10))) {
    if (await ready()) return;
  }
  throw new Error("hang guard: 10 s passed");
}

/** A client on a port: each request waits for its reply, in order. */
export async function client(open) {
  const waiting = [];
  let opened;
  const ready = new Promise((resolve) => (opened = resolve));
  const port = open({ opened: () => opened(), lost: () => {}, reply: (text) => waiting.shift()?.(JSON.parse(text)) });
  await ready;
  return {
    ask: (request) => new Promise((resolve) => {
      waiting.push(resolve);
      port.send(request);
    }),
    close: () => port.close(),
  };
}
