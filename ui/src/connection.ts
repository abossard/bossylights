// The UI's connection to the engine, written down as one state machine (docs/design/ui-states.md).
// A calculation: what must happen is returned as effects, done by engine.ts.

export type Connection =
  | "connecting"
  | "connected"
  | "disconnected"
  | "unreadable reply"
  | "no address"
  | "closed";
/** silent: the engine gives no sign, on a connection that is open or that opens. */
export type ConnectionEvent = "opened" | "lost" | "retry" | "garbled" | "silent" | "close";
/**
 * open: a new socket. wait: retry later.
 * shut: close the socket, cancel the retry, and forget the socket so its late close is no event.
 * Effects run in their order: in [shut, wait] the shut cancels the old retry before the new wait.
 */
export type Effect = "open" | "wait" | "shut";

/** An engine address the window can open, or the text it was given that it cannot. */
export type Address = { url: URL } | { unusable: string };

/** Where the machine starts for this address. */
export function start(address: Address): [Connection, Effect[]] {
  return "unusable" in address ? ["no address", []] : ["connecting", ["open"]];
}

/** Every transition. A pair that is not a transition changes nothing. */
export function transition(state: Connection, event: ConnectionEvent): [Connection, Effect[]] {
  if (state === "closed") return [state, []];
  if (state === "no address") return event === "close" ? ["closed", []] : [state, []];
  if (event === "close") return ["closed", ["shut"]];
  switch (event) {
    case "opened":
      return state === "connecting" ? ["connected", []] : [state, []];
    case "lost":
      return state === "connecting" || state === "connected" ? ["disconnected", ["wait"]] : [state, []];
    case "retry":
      return state === "disconnected" || state === "unreadable reply" ? ["connecting", ["open"]] : [state, []];
    case "garbled":
      return state === "connected" ? ["unreadable reply", ["shut", "wait"]] : [state, []];
    case "silent":
      return state === "connecting" || state === "connected" ? ["disconnected", ["shut", "wait"]] : [state, []];
  }
}

const DEFAULT_ENGINE = "ws://127.0.0.1:7744/api";

/**
 * The engine to talk to: `?engine=` in the page's address, else what the shell told the window, else the default.
 * A WebSocket opens only a ws: or wss: address without a fragment;
 * anything else is unusable.
 */
export function pickEngine(search: string, told: string | undefined): Address {
  const text = new URLSearchParams(search).get("engine") ?? told ?? DEFAULT_ENGINE;
  const url = URL.canParse(text) ? new URL(text) : undefined;
  if (url === undefined || (url.protocol !== "ws:" && url.protocol !== "wss:") || text.includes("#")) return { unusable: text };
  return { url };
}
