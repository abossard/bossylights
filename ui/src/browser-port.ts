// The in-browser engine behind the port: the WebAssembly build of crates/browser-engine.
// Time comes in from `now`, in µs since the engine started. The engine reads no clock.
import type { OpenPort } from "./port";

/** The exports of crates/browser-engine/src/exports.rs. */
interface Exports {
  memory: WebAssembly.Memory;
  start(universes: number): number;
  inbox(length: number): number;
  request(at: bigint): number;
  tick(at: bigint): number;
  outbox(): number;
}

/** Frames a second while a client subscribed: the rate of a DMX output. */
const RATE = 44;

/** A port to a new engine of `universes` from the compiled `module`. */
export function browserPort(module: WebAssembly.Module, now: () => number, universes = 4): OpenPort {
  return (events) => {
    const engine = new WebAssembly.Instance(module).exports as unknown as Exports;
    engine.start(universes);
    const at = () => BigInt(Math.max(0, Math.round(now())));
    const read = (length: number) => new TextDecoder().decode(new Uint8Array(engine.memory.buffer, engine.outbox(), length));
    let frames: ReturnType<typeof setInterval> | undefined;
    let open = true;
    queueMicrotask(() => open && events.opened());
    return {
      send(request) {
        if (!open) return;
        const bytes = new TextEncoder().encode(JSON.stringify(request));
        new Uint8Array(engine.memory.buffer, engine.inbox(bytes.length), bytes.length).set(bytes);
        const reply = read(engine.request(at()));
        queueMicrotask(() => open && events.reply(reply));
        if (request === "Subscribe" && frames === undefined) {
          frames = setInterval(() => {
            const length = engine.tick(at());
            if (open && length > 0) events.reply(read(length));
          }, 1000 / RATE);
        }
      },
      close() {
        open = false;
        clearInterval(frames);
      },
    };
  };
}
