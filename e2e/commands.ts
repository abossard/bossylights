// The commands that the page of the desk sends to the engine, as a test reads them from the page.
import type { Page } from "@playwright/test";
import type { Command } from "../ui/src/engine-api.ts";

/**
 * Keeps each command that the page sends to the engine from now on, in the order of the sends, in the page.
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
      } catch {
        // Another socket of the page, for example the one of the dev server, can send a message that is not JSON.
      }
      send.call(this, data);
    };
  });
}

/** Each command that the page sent to the engine since `recordCommands`. */
export const commandsOf = (page: Page): Promise<Command[]> => page.evaluate(() => [...(window as unknown as { sentCommands: Command[] }).sentCommands]);

/** The name of a command, for example "StartLook". A command with no fields is its own name. */
export const nameOf = (command: Command): string => (typeof command === "string" ? command : Object.keys(command)[0]);

/** The commands that the page sends while `act` runs. `act` ends when the page shows the result of the last press, so the page has sent each command. */
export async function sentBy(page: Page, act: () => Promise<void>): Promise<Command[]> {
  const from = (await commandsOf(page)).length;
  await act();
  return (await commandsOf(page)).slice(from);
}
