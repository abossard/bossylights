// This file starts the two engines that the contract tests use: the in-browser engine and the Rust engine.
// Each test case starts a new engine.
// Run the tests with `cargo run -q -p engine-slot -- ...`. The Rust engine needs the engine slot, and the machine has only one.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { browserPort } from "../ui/src/browser-port.ts";
import { socketPort } from "../ui/src/socket-port.ts";

const ROOT = new URL("../", import.meta.url);
const WASM = new URL("target/wasm32-unknown-unknown/release/browser_engine.wasm", ROOT);
const SERVER = new URL("target/debug/bossylights-engine", ROOT);

/** A stepped clock: each request is 25 ms after the one before, in µs. */
function stepped() {
  let at = 0;
  return () => (at += 25_000);
}

/** Starts the in-browser engine of `universes`. It runs crates/browser-engine as WebAssembly on the clock `now`, in µs. */
export function browser(universes = 1, now = stepped()) {
  const module = new WebAssembly.Module(readFileSync(WASM));
  return { open: browserPort(module, now, universes), stop: async () => {} };
}

/** Starts the Rust engine process of `universes`, as the desktop shell runs it, on a free port. It has its own clock. */
export async function rust(universes = 1) {
  const port = await freePort();
  const server = spawn(SERVER.pathname, ["--listen", `127.0.0.1:${port}`, "--universes", String(universes)], { stdio: "ignore" });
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

export const ENGINES = { browser, rust };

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
