// The engine's API as the tests speak it: typed by the generated engine-api.ts, so a test
// cannot send a message the engine does not know.
import type { Command, Reply, Request } from "../ui/src/engine-api.ts";
import { waited } from "./waits";

type Picture = Extract<Reply, { Picture: unknown }>["Picture"];

let beforeCommand = async () => {};

/** `call` runs before each command that the test sends, until the next call of `onCommand`. The test report ends its open step there (`steps.ts`). */
export const onCommand = (call: () => Promise<void>) => {
  beforeCommand = call;
};

let beforeQuestion: (engine: string) => Promise<void> = async () => {};

/** `call` runs before each question that the test asks an engine by its address. It waits there until the engine answered the presses of the pages (`settled.ts`). */
export const onQuestion = (call: (engine: string) => Promise<void>) => {
  beforeQuestion = call;
};

/**
 * A connection to the engine that stays open. A `Query` or a `Controls` on it runs no engine frame.
 * The close lets go of the Blackout that the connection holds, in 1 engine frame. A close with no Blackout runs no engine frame.
 */
export type Connection = { request: (message: Request) => Promise<Reply>; close: () => void };

/**
 * A press of no show. The engine takes it in turn, after each press that it already has, and refuses it: it changes nothing and runs no engine frame.
 * A new connection takes the same turn before its first answer (`hand` in `crates/engine-server/src/lib.rs`). So a question after it on a shared connection sees what it sees on a new one.
 */
const TURN: Request = { Send: { command: "ReleaseChannels", show_id: 2 ** 32 - 1 } };

/**
 * Node ends a new connection that is not open after 10 s, and a busy computer can need more. So a connection of a test has no limit of its own: 0 is no limit.
 * Node gives no other way to its connections than these symbols: Node 24 uses the first one and Node 26 the second one. The first use of `WebSocket` sets them.
 */
const node = globalThis as unknown as Record<symbol, { constructor: new (options: object) => never } | undefined>;
for (const version of typeof WebSocket === "function" ? [1, 2] : []) {
  const symbol = Symbol.for(`undici.globalDispatcher.${version}`);
  const Agent = node[symbol]?.constructor;
  const timeout = 0;
  if (Agent?.name === "Agent") node[symbol] = new Agent({ connect: { timeout } });
}

/** A new socket to the engine at `address`, when it is open. */
async function socketTo(address: string): Promise<WebSocket> {
  const socket = new WebSocket(`ws://${address}/api`);
  await waited("connection", () => new Promise((opened, failed) => {
    socket.onopen = opened;
    socket.onerror = () => failed(new Error(`no connection to the engine at ${address}`));
  }));
  return socket;
}

/** Opens a connection to the engine. Each request gets the engine's first answer to it that is not a `Changed`, in the order of the requests. `closed` runs when the connection closes. */
export async function connect(address: string, closed = () => {}): Promise<Connection> {
  const socket = await socketTo(address);
  const waiting: Array<{ answered: (reply: Reply) => void; failed: (error: Error) => void }> = [];
  socket.onclose = () => {
    closed();
    waiting.splice(0).forEach(({ failed }) => failed(new Error("the engine closed the connection before it answered")));
  };
  socket.onmessage = (event) => {
    const data: Reply = JSON.parse(String(event.data));
    if (typeof data === "string" || !("Changed" in data)) waiting.shift()?.answered(data);
  };
  return {
    request: async (message) => {
      const ask = () => {
        const reply = new Promise<Reply>((answered, failed) => waiting.push({ answered, failed }));
        socket.send(JSON.stringify(message));
        return reply;
      };
      if (message === TURN) return ask();
      if (typeof message === "object" && "Send" in message) await beforeCommand();
      return waited("answer", ask);
    },
    close: () => socket.close(),
  };
}

/** The engine's first answer to a request that is not a `Changed`, as any client gets it, on a connection of its own. */
export async function request(address: string, message: Request): Promise<Reply> {
  const connection = await connect(address);
  try {
    return await connection.request(message);
  } finally {
    connection.close();
  }
}

/** The connection for the questions of a test to each engine, by its address. It opens at the first question and closes with the engine. */
const shared = new Map<string, Promise<Connection>>();

function questionsTo(address: string): Promise<Connection> {
  const known = shared.get(address);
  if (known) return known;
  const forget = () => {
    if (shared.get(address) === open) shared.delete(address);
  };
  const open: Promise<Connection> = connect(address, forget);
  open.catch(forget);
  shared.set(address, open);
  return open;
}

/** Closes the connection for the questions to the engine at `address`, before the engine stops. The next question opens a new one. */
export function closeQuestions(address: string) {
  shared.get(address)?.then((connection) => connection.close(), () => undefined);
  shared.delete(address);
}

/**
 * The engine's answer to `message`, which changes nothing, on the connection for the questions of the test. It has each press that came before the question: a press of a page of the test
 * (`beforeQuestion`), also when the press is still on its way to the engine, and a press of another client that the engine already has (`TURN`).
 */
async function question(address: string, message: Request): Promise<Reply> {
  await beforeQuestion(address);
  const connection = await questionsTo(address);
  const [, reply] = await Promise.all([connection.request(TURN), connection.request(message)]);
  return reply;
}

/** What a `Picture` and each `Changed` always hold. The other fields of a `Changed` are `null` when they did not change. */
type Seen = Pick<Picture, "state" | "project" | "show" | "library" | "adapters" | "ddp"> & { load: Picture["load"] | null; controller: Picture["controller"] | null; programmer: Picture["programmer"] | null; devices?: Picture["devices"]; open_song: Picture["open_song"] | null };

/**
 * The first picture of the engine at `address` for which `holds` is true. It opens a connection of its own and subscribes.
 * The first picture that the engine sends can already hold. If it does not, each `Changed` is the next picture, until one holds.
 * It waits for these events only: it has no time and no step. It fails when the engine closes the connection, or cannot be reached, before a picture holds.
 */
export async function pictureWhere(address: string, holds: (picture: Seen) => boolean): Promise<Seen> {
  const socket = await socketTo(address);
  try {
    return await waited("answer", () => new Promise<Seen>((found, failed) => {
      socket.onclose = () => failed(new Error("the engine closed the connection before its picture held"));
      socket.onmessage = (event) => {
        const reply: Reply = JSON.parse(String(event.data));
        if (typeof reply === "string") return;
        const picture = "Picture" in reply ? reply.Picture : "Changed" in reply ? reply.Changed : undefined;
        if (picture && holds(picture)) found(picture);
      };
      socket.send(JSON.stringify("Subscribe"));
    }));
  } finally {
    socket.close();
  }
}

/** The question `message` on the connection `to`, or on the connection for the questions to the engine at the address `to`. */
const ask = (to: string | Connection, message: Request): Promise<Reply> => (typeof to === "string" ? question(to, message) : to.request(message));

/** Sends one command and answers the engine's reply to it. At an address, the command has a connection of its own, because its close lets go of a Blackout and of each button that the command holds. */
export const send = (to: string | Connection, command: Command): Promise<Reply> => (typeof to === "string" ? request(to, { Send: { command } }) : to.request({ Send: { command } }));

/** `POST /test/late`, a debug route of virtual time: from now on the engine at `address` wakes `ms` later than it asked for. 0 ends it. */
export async function lateBy(address: string, ms: number) {
  const answer = await fetch(`http://${address}/test/late`, { method: "POST", body: String(ms) });
  if (!answer.ok) throw new Error(`POST /test/late ${ms}: ${await answer.text()}`);
}

/** What the engine answers a `Query`: its picture. */
export async function query(to: string | Connection): Promise<Picture> {
  const reply = await ask(to, "Query");
  if (typeof reply === "string" || !("Picture" in reply)) throw new Error(`a Query answered ${JSON.stringify(reply)}`);
  return reply.Picture;
}

/**
 * The frame period of the engine at `address`, in whole milliseconds (the engine takes no fraction): the longest period of its outputs, `1000 / rate`, rounded up.
 * An advance of this span gives each output that runs at least 1 frame. It fails when the engine has no output.
 */
export async function framePeriod(address: string): Promise<number> {
  const { project, state } = await query(address);
  const rates = project.outputs.flatMap((output, at) => (output ? [Number(state.outputs[at]?.rate)] : [])).filter((rate) => rate > 0);
  if (rates.length === 0) throw new Error("the engine has no output, so it has no frame period");
  return Math.ceil(1000 / Math.min(...rates));
}

type Sent = Extract<Reply, { Sent: unknown }>["Sent"];

/** The debug mode of `output`: the last bytes that it sent, and the count of channels of each of its universes in the order of these bytes. */
export async function sent(address: string, output: number): Promise<Sent> {
  const reply = await ask(address, { Sent: { output } });
  if (typeof reply === "string" || !("Sent" in reply)) throw new Error(`a Sent answered ${JSON.stringify(reply)}`);
  return reply.Sent;
}

type Cells = Extract<Reply, { Controls: unknown }>["Controls"]["cells"];

/** The controls of `fixture` and the channel of each, as the programmer shows them: one run of cells after the other. */
export async function controls(to: string | Connection, fixture: number): Promise<Cells> {
  const reply = await ask(to, { Controls: { fixture } });
  if (typeof reply === "string" || !("Controls" in reply)) throw new Error(`a Controls answered ${JSON.stringify(reply)}`);
  return reply.Controls.cells;
}

/** `count` universes from `first` on, for `SetOutput`. */
export const run = (first: number, count: number): number[] => Array.from({ length: count }, (_, n) => first + n);

/** Adds the MIDI controller at this port to the show of the engine at `address`, when the show has none for it. The engine then opens its port. */
export async function addController(address: string, name: string, id: number): Promise<void> {
  const deviceIn = ({ controller }: Seen) => controller?.devices.find(({ port, state }) => port?.name === name && port.id === id && state !== "Lost");
  const found = deviceIn(await pictureWhere(address, (seen) => deviceIn(seen) !== undefined));
  if (found?.state !== "Found") return;
  const reply = await request(address, { Change: { edits: [{ Put: { new: 1, is: { Input: { port: found.port, profile: found.profile } } } }] } });
  if (typeof reply !== "object" || !("Made" in reply)) throw new Error(`the engine does not add the controller: ${JSON.stringify(reply)}`);
  await pictureWhere(address, (seen) => deviceIn(seen)?.state === "Answers");
}

/** Puts an APC mini mk2 with no port into the show, as an old show with mappings has it: it gets the port of the controller that the test plugs. */
export async function useApcMini(address: string): Promise<void> {
  const reply = await request(address, { Change: { edits: [{ Put: { new: 1, is: { Input: { profile: "APC mini mk2" } } } }] } });
  if (typeof reply !== "object" || !("Made" in reply)) throw new Error(`the engine does not add the controller: ${JSON.stringify(reply)}`);
}
