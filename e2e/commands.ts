// The commands that the page of the desk sends to the engine, as a test reads them from the page.
import type { Page } from "@playwright/test";
import type { Command, Request } from "../ui/src/engine-api.ts";

/** What a page sends to the engine for one press: a command, or an act of the programmer (INTENT-ONLY). */
export type Sent = Command | Extract<Request, { Program: unknown }>;

/**
 * Keeps each command that the page sends to the engine from now on, in the order of the sends, in the page. An act of the programmer is one entry, `{ Program: { act } }`.
 * The page sends a command in the handler of its event, so the list has it when the press, the key or the release ends. A second call changes nothing.
 */
export async function recordCommands(page: Page) {
  await page.evaluate(() => {
    const own = window as unknown as { sentCommands?: unknown[] };
    if (own.sentCommands !== undefined) return;
    const sentCommands: unknown[] = [];
    own.sentCommands = sentCommands;
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (this: WebSocket, data: Parameters<WebSocket["send"]>[0]) {
      try {
        const request: unknown = JSON.parse(String(data));
        if (typeof request === "object" && request !== null && "Send" in request) sentCommands.push((request as { Send: { command: unknown } }).Send.command);
        else if (typeof request === "object" && request !== null && "Program" in request) sentCommands.push({ Program: { act: (request as { Program: { act: unknown } }).Program.act } });
      } catch {
        // Another socket of the page, for example the one of the dev server, can send a message that is not JSON.
      }
      send.call(this, data);
    };
  });
}

/** Each command that the page sent to the engine since `recordCommands`. */
export const commandsOf = (page: Page): Promise<Sent[]> => page.evaluate(() => [...(window as unknown as { sentCommands: Sent[] }).sentCommands]);

/** The name of a command, for example "StartLook". A command with no fields is its own name. */
export const nameOf = (command: Sent): string => (typeof command === "string" ? command : Object.keys(command)[0]);

/** The commands that the page sends while `act` runs. `act` ends when the page shows the result of the last press, so the page has sent each command. */
export async function sentBy(page: Page, act: () => Promise<void>): Promise<Sent[]> {
  const from = (await commandsOf(page)).length;
  await act();
  return (await commandsOf(page)).slice(from);
}

/** Holds back each picture of the engine from `page` until `show`. The page has the answers to its presses, as while its picture is late. Call it before the page connects. */
export async function latePictures(page: Page, engine: string) {
  let late: Array<() => void> | undefined;
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    client.connectToServer().onMessage((message) => {
      const show = () => client.send(message);
      if (late && String(message).startsWith('{"Changed"')) late.push(show);
      else show();
    });
  });
  return {
    hold: () => void (late = []),
    show: () => {
      const all = late ?? [];
      late = undefined;
      for (const show of all) show();
    },
  };
}
