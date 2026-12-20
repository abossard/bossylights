import { createHash } from "node:crypto";
import { createSocket } from "node:dgram";
import { createServer } from "node:http";
import type { Socket } from "node:net";
import type { OutputKind } from "../ui/src/engine-api.ts";
import { framePeriod, send } from "./api";
import { expect, test } from "./engine";
import { useLayout } from "./layout";
import { afterEmitted } from "./settled";

// [channel of universe 1, value]. DDP (3waylabs): a 10 byte header, then the data from its first channel.
const levels = [
  [1, 200],
  [2, 123],
];

for (const [address, value] of levels) {
  test(`channel ${address} set through the API goes out as DDP and the page says where the output sends`, { tag: "@f-ddp" }, async ({ page, engine, clock }) => {
    const udp = createSocket("udp4");
    const packets: Buffer[] = [];
    udp.on("message", (packet) => packets.push(packet));
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const output = 17 - address;
    try {
      const to = `127.0.0.1:${udp.address().port}`;
      await page.goto(`/?engine=ws://${engine}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      const kind: OutputKind = { Ddp: { address: to, color: "Rgb" } };
      expect(await send(engine, { SetOutput: { output, kind, universes: { first: 1, count: 1 }, rate: "30" } })).toBe("Accepted");
      await clock.advance(2 * (await framePeriod(engine)));
      await useLayout(page, "Outputs");
      await expect(page.getByTestId("outputs")).toContainText(`DDP to ${to}, running, 30 a second`);
      const channel = { universe: 1, address };
      // First 0, then the value: a level left by another test cannot pass for this one.
      for (const level of [0, value]) {
        expect(await send(engine, { SetChannel: { channel, value: level } })).toBe("Accepted");
        await clock.advance(await framePeriod(engine));
        await afterEmitted(udp, "message", () => packets.at(-1)?.[10 + address - 1]).toBe(level);
      }
      // Header: version and push, sequence, RGB, destination.
      expect([...packets.at(-1)!.subarray(0, 4)]).toEqual([0x41, packets.at(-1)![1], 0x0b, 1]);
    } finally {
      expect(await send(engine, { ReleaseChannel: { channel: { universe: 1, address } } })).toBe("Accepted");
      expect(await send(engine, { RemoveOutput: { output } })).toBe("Accepted");
      udp.close();
    }
  });
}

const states = [
  { name: "the test engine", url: (engine: string) => `ws://${engine}/api`, status: "connected" },
  { name: "an address with no engine", url: () => "ws://127.0.0.1:9/api", status: "disconnected" },
];

for (const { name, url, status } of states) {
  test(`shows ${status} for ${name}`, { tag: "@r-visible" }, async ({ page, engine }) => {
    await page.goto(`/?engine=${url(engine)}`);
    await expect(page.getByTestId("status")).toHaveText(status);
  });
}

// #455: the window asks no version. A server that answers GET /version but has no socket is only disconnected.
test("shows disconnected for a server that answers /version but has no socket", { tag: "@r-visible" }, async ({ page }) => {
  let versionAsks = 0;
  const other = createServer((ask, answer) => {
    answer.setHeader("access-control-allow-origin", "*");
    if (ask.url === "/version") {
      versionAsks += 1;
      answer.end("0");
    } else answer.writeHead(404).end();
  });
  await new Promise<void>((listening) => other.listen(0, "127.0.0.1", listening));
  try {
    const address = other.address();
    const port = typeof address === "object" && address ? address.port : 0;
    await page.goto(`/?engine=ws://127.0.0.1:${port}/api`);
    await expect(page.getByTestId("status")).toHaveText("disconnected");
    expect(versionAsks).toBe(0);
  } finally {
    await new Promise((closed) => other.close(closed));
  }
});

// #455: a socket that sends what the window cannot read is "unreadable reply", with no version asked first (docs/design/ui-states.md).
test("shows unreadable reply for a socket that sends what the window cannot read", { tag: "@r-visible" }, async ({ page }) => {
  let versionAsks = 0;
  const sockets: Socket[] = [];
  const other = createServer((ask, answer) => {
    if (ask.url === "/version") versionAsks += 1;
    answer.writeHead(404).end();
  });
  // RFC 6455: the handshake answer, then one unmasked text frame "not json".
  other.on("upgrade", (ask, socket: Socket) => {
    sockets.push(socket);
    const accept = createHash("sha1").update(`${ask.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const text = Buffer.from("not json");
    socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text]));
  });
  await new Promise<void>((listening) => other.listen(0, "127.0.0.1", listening));
  try {
    const address = other.address();
    const port = typeof address === "object" && address ? address.port : 0;
    await page.goto(`/?engine=ws://127.0.0.1:${port}/api`);
    await expect(page.getByTestId("status")).toHaveText("unreadable reply");
    expect(versionAsks).toBe(0);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((closed) => other.close(closed));
  }
});

// #377 [family, the font the app asks for]: both come from the app's own files
const appFonts = [
  ["Archivo", "16px Archivo"],
  ["Big Shoulders Display", '800 16px "Big Shoulders Display"'],
] as const;
for (const [family, font] of appFonts) {
  test(`the app loads ${family} from its own files, nothing from off the machine`, { tag: "@r-offline" }, async ({ page, engine }) => {
    // The page and the engine: both on this machine
    const elsewhere: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol !== "data:" && url.hostname !== "127.0.0.1" && url.hostname !== "localhost") elsewhere.push(url.href);
    });
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const loaded = await page.evaluate(
      async ([name, asked]) => {
        await document.fonts.load(asked);
        return [...document.fonts].filter((face) => face.family.replaceAll('"', "") === name && face.status === "loaded").length;
      },
      [family, font] as const,
    );
    expect(loaded).toBeGreaterThan(0);
    expect(elsewhere).toEqual([]);
  });
}
