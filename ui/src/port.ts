// The engine port: wire requests go in, wire replies come out, in order.
// The Rust engine is behind it, over its WebSocket.
import type { Request } from "./engine-api";

/** What the engine behind a port tells its user. A reply is the JSON text of one `wire::Reply`. */
export interface PortEvents {
  opened(): void;
  reply(text: string): void;
  /** The connection closed. `stopped`: the engine closed it because it stopped, and not by a fault. */
  lost(stopped: boolean): void;
}

/** One engine. It takes the requests in the order sent: one queue. Replies come back in the same order. */
export interface Port {
  send(request: Request): void;
  close(): void;
}

/** Opens a port. The engine reports `opened` before it takes a request. */
export type OpenPort = (events: PortEvents) => Port;
