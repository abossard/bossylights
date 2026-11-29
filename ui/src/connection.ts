// The UI's connection to the engine, written down as one state machine (docs/design/ui-states.md).
// A calculation: what must happen is returned as effects, done by engine.ts.

export type Connection =
  | "connecting"
  | "connected"
  | "disconnected"
  | "other version"
  | "unreadable reply"
  | "no address"
  | "closed";
export type ConnectionEvent = "matched" | "mismatched" | "opened" | "lost" | "retry" | "garbled" | "close";
/**
 * check: ask the engine its API version. open: a new socket. wait: retry later.
 * shut: close the socket, cancel the retry, and forget the socket so its late close is no event.
 * Effects run in their order: in [shut, wait] the shut cancels the old retry before the new wait.
 */
export type Effect = "check" | "open" | "wait" | "shut";

/** An engine address the window can open, or the text it was given that it cannot. */
export type Address = { url: URL } | { unusable: string };

/** Where the machine starts for this address. */
export function start(address: Address): [Connection, Effect[]] {
  return "url" in address ? ["connecting", ["check"]] : ["no address", []];
}

/** Every transition. A pair that is not a transition changes nothing. */
export function transition(state: Connection, event: ConnectionEvent): [Connection, Effect[]] {
  if (state === "closed") return [state, []];
  if (state === "no address") return event === "close" ? ["closed", []] : [state, []];
  if (event === "close") return ["closed", ["shut"]];
  // An engine of another version is not talked to, but asked again: the right one may be started later.
  if (state === "other version") {
    switch (event) {
      case "matched":
        return ["connecting", ["open"]];
      case "mismatched":
      case "lost":
        return [state, ["wait"]];
      case "retry":
        return [state, ["check"]];
      case "opened":
      case "garbled":
        return [state, []];
    }
  }
  switch (event) {
    case "matched":
      return state === "connecting" ? [state, ["open"]] : [state, []];
    case "mismatched":
      return state === "connecting" ? ["other version", ["wait"]] : [state, []];
    case "opened":
      return state === "connecting" ? ["connected", []] : [state, []];
    case "lost":
      return state === "connecting" || state === "connected" ? ["disconnected", ["wait"]] : [state, []];
    case "retry":
      return state === "disconnected" || state === "unreadable reply" ? ["connecting", ["check"]] : [state, []];
    case "garbled":
      return state === "connected" ? ["unreadable reply", ["shut", "wait"]] : [state, []];
  }
}

/** The event for an authenticated answer to `GET /version`, or a failed check. */
export function versionEvent(
  answer: string | undefined,
  mine: number,
  returnedProof: string | null | undefined,
  expectedProof: string | undefined,
): ConnectionEvent {
  if (answer === undefined) return "lost";
  return answer.trim() === String(mine)
    && returnedProof !== undefined
    && returnedProof !== null
    && expectedProof !== undefined
    && CHALLENGE.test(returnedProof)
    && returnedProof === expectedProof
    ? "matched"
    : "mismatched";
}

const DEFAULT_ENGINE = "ws://127.0.0.1:7744/api";

/**
 * The engine to talk to: `?engine=` in the page's address, else what the shell told the window, else the default.
 * A WebSocket opens only a ws: or wss: address without a fragment; anything else is unusable.
 */
export function pickEngine(search: string, told: string | undefined): Address {
  const text = new URLSearchParams(search).get("engine") ?? told ?? DEFAULT_ENGINE;
  const url = URL.canParse(text) ? new URL(text) : undefined;
  if (url === undefined || (url.protocol !== "ws:" && url.protocol !== "wss:") || text.includes("#")) return { unusable: text };
  return { url };
}

const CAPABILITY = /^[0-9a-f]{64}$/;
const PROTOCOL = /^bossylights\.[0-9a-f]{64}$/;
const CHALLENGE = /^[0-9a-f]{64}$/;

export const PROOF_HEADER = "x-bossylights-engine-proof";

type Subtle = Pick<SubtleCrypto, "importKey" | "sign">;

function hexBytes(value: string): Uint8Array<ArrayBuffer> | undefined {
  if (!CHALLENGE.test(value)) return undefined;
  const bytes = new Uint8Array(32);
  for (let at = 0; at < bytes.length; at += 1) {
    bytes[at] = Number.parseInt(value.slice(at * 2, at * 2 + 2), 16);
  }
  return bytes;
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A fresh 256-bit challenge for one `/version` request. */
export function freshChallenge(random: Pick<Crypto, "getRandomValues"> = globalThis.crypto): string {
  const bytes = new Uint8Array(32);
  random.getRandomValues(bytes);
  return hex(bytes.buffer);
}

/** The engine's proof: HMAC-SHA256 of the raw challenge with the raw capability. */
export async function proofFor(
  challenge: string,
  protocol: string,
  subtle: Subtle = globalThis.crypto.subtle,
): Promise<string | undefined> {
  const message = hexBytes(challenge);
  const keyBytes = PROTOCOL.test(protocol) ? hexBytes(protocol.slice("bossylights.".length)) : undefined;
  if (message === undefined || keyBytes === undefined) return undefined;
  try {
    const key = await subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return hex(await subtle.sign("HMAC", key, message));
  } catch {
    return undefined;
  }
}

/**
 * The WebSocket subprotocol: what the shell injected, or an explicit 256-bit
 * lowercase capability in `?capability=` for a development page or a test.
 */
export function pickCapability(search: string, told: string | undefined): string | undefined {
  const token = new URLSearchParams(search).get("capability");
  if (token !== null) {
    return CAPABILITY.test(token) ? `bossylights.${token}` : undefined;
  }
  return told !== undefined && PROTOCOL.test(told) ? told : undefined;
}
