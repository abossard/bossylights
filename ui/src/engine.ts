// The only file that talks to the engine: the ports and timers live here.
// The UI sees one port (port.ts), whichever engine is behind it.
// What happens next is decided by the state machine in connection.ts; what the
// engine reported is kept by picture.ts.
import { createSignal, type Accessor } from "solid-js";
import { browserPort } from "./browser-port";
import { pickEngine, start, transition, type Address, type Connection, type ConnectionEvent, type Effect } from "./connection";
import type { Command, Reply, Request } from "./engine-api";
import { decode, receive, type Picture } from "./picture";
import type { OpenPort, Port } from "./port";
import { socketPort } from "./socket-port";

export type SaveRequest = Extract<Request, "RetrySave" | { SaveShowAs: unknown }>;

export interface Engine {
  picture: Accessor<Picture | undefined>;
  connection: Accessor<Connection>;
  /** The current port delivered its first full picture. */
  ready: Accessor<boolean>;
  /** Replies follow command order. A lost connection retires its requests with undefined. */
  command: (command: Command) => Promise<Reply | undefined>;
  save: (request: SaveRequest) => Promise<Reply | undefined>;
  close: () => void;
}

const RETRY_MS = 1000;

/** The engine's API. `?engine=ws://host:port/api` picks another engine; the desktop shell names its own. */
export function engineAddress(): Address {
  return pickEngine(location.search, (window as { __BOSSYLIGHTS_ENGINE__?: string }).__BOSSYLIGHTS_ENGINE__);
}

/** The in-browser engine, compiled once. Its time is this page's clock, from when the engine starts. */
function wasmPort(): OpenPort {
  const compiled = WebAssembly.compileStreaming(fetch(new URL("../../target/wasm32-unknown-unknown/release/browser_engine.wasm", import.meta.url)));
  return (events) => {
    let port: Port | undefined;
    let closed = false;
    compiled.then(
      (module) => {
        const since = performance.now();
        if (!closed) port = browserPort(module, () => (performance.now() - since) * 1000)(events);
      },
      () => closed || events.lost(),
    );
    return {
      send: (request) => port?.send(request),
      close: () => {
        closed = true;
        port?.close();
      },
    };
  };
}

/** Connects to the engine, subscribes to its state and keeps reconnecting until closed. */
export function connectEngine(address: Address): Engine {
  const [first, startEffects] = start(address);
  const [picture, setPicture] = createSignal<Picture>();
  const [ready, setReady] = createSignal(false);
  const pending: ((reply: Reply | undefined) => void)[] = [];
  const [connection, setConnection] = createSignal<Connection>(first);
  const open: OpenPort | undefined = "url" in address ? socketPort(address.url) : "browser" in address ? wasmPort() : undefined;
  let port: Port | undefined;
  let opened = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const request = (message: Request) => {
    if (opened) port?.send(message);
  };

  const answered = (message: Request): Promise<Reply | undefined> => {
    if (!ready() || !opened) return Promise.resolve(undefined);
    return new Promise((resolve) => {
      pending.push(resolve);
      request(message);
    });
  };

  const disconnected = () => {
    opened = false;
    setReady(false);
    for (const answer of pending.splice(0)) answer(undefined);
  };

  const send = (event: ConnectionEvent) => {
    const [next, effects] = transition(connection(), event);
    setConnection(next);
    effects.forEach(perform);
  };

  const perform = (effect: Effect) => {
    if (open === undefined) return;
    switch (effect) {
      case "open": {
        port = open({
          opened: () => {
            opened = true;
            send("opened");
            request("Subscribe");
          },
          lost: () => {
            disconnected();
            send("lost");
          },
          reply: (text) => {
            const reply = decode(text);
            if (reply === undefined) send("garbled");
            else if (typeof reply === "object" && ("Picture" in reply || "Changed" in reply)) {
              setPicture((before) => receive(before, reply));
              if ("Picture" in reply) setReady(true);
            } else if (!(typeof reply === "object" && "Health" in reply)) {
              pending.shift()?.(reply);
            }
          },
        });
        return;
      }
      case "wait":
        retry = setTimeout(() => send("retry"), RETRY_MS);
        return;
      case "shut":
        disconnected();
        clearTimeout(retry);
        port?.close();
        port = undefined;
        return;
    }
  };

  startEffects.forEach(perform);
  return { picture, connection, ready, command: (command) => answered({ Send: { command } }), save: answered, close: () => send("close") };
}
