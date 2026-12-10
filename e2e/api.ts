// The engine's API as the tests speak it: typed by the generated engine-api.ts, so a test
// cannot send a message the engine does not know.
import type { Command, Reply, Request } from "../ui/src/engine-api.ts";

type Picture = Extract<Reply, { Picture: unknown }>["Picture"];

let beforeCommand = async () => {};

/** `call` runs before each command that the test sends, until the next call of `onCommand`. The test report ends its open step there (`steps.ts`). */
export const onCommand = (call: () => Promise<void>) => {
  beforeCommand = call;
};

/** The engine's first answer to a request that is not a `Changed`, as any client gets it. */
export async function request(address: string, message: Request): Promise<Reply> {
  if (typeof message === "object" && "Send" in message) await beforeCommand();
  const socket = new WebSocket(`ws://${address}/api`);
  await new Promise((opened, failed) => {
    socket.onopen = opened;
    socket.onerror = failed;
  });
  const reply = new Promise<Reply>((answered, failed) => {
    socket.onclose = () => failed(new Error("the engine closed the connection before it answered"));
    socket.onmessage = (event) => {
      const data: Reply = JSON.parse(String(event.data));
      if (typeof data === "string" || !("Changed" in data)) answered(data);
    };
  });
  socket.send(JSON.stringify(message));
  const answer = await reply;
  socket.close();
  return answer;
}

/** Sends one command and answers the engine's reply to it. */
export const send = (address: string, command: Command): Promise<Reply> => request(address, { Send: { command } });

/** What the engine answers a `Query`: its picture. */
export async function query(address: string): Promise<Picture> {
  const reply = await request(address, "Query");
  if (typeof reply === "string" || !("Picture" in reply)) throw new Error(`a Query answered ${JSON.stringify(reply)}`);
  return reply.Picture;
}

type Sent = Extract<Reply, { Sent: unknown }>["Sent"];

/** The debug mode of `output`: the last bytes that it sent, from address 1 of universe `first`. */
export async function sent(address: string, output: number): Promise<Sent> {
  const reply = await request(address, { Sent: { output } });
  if (typeof reply === "string" || !("Sent" in reply)) throw new Error(`a Sent answered ${JSON.stringify(reply)}`);
  return reply.Sent;
}
