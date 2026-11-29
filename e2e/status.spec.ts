import { expect, test } from "@playwright/test";
import { createHmac } from "node:crypto";
import { createSocket } from "node:dgram";
import { createServer } from "node:http";
import { API_VERSION, type OutputKind } from "../ui/src/engine-api.ts";
import { send as sendTo } from "./api";
import { CAPABILITY, CAPABILITY_QUERY, ENGINE } from "./ports";

const send = (command: Parameters<typeof sendTo>[1]) => sendTo(ENGINE, command);

// [channel of universe 1, value]. DDP (3waylabs): a 10 byte header, then the data from its first channel.
const levels = [
  [1, 200],
  [2, 123],
];

for (const [address, value] of levels) {
  test(`channel ${address} set through the API goes out as DDP and the page says where the output sends`, async ({ page }) => {
    const udp = createSocket("udp4");
    const packets: Buffer[] = [];
    udp.on("message", (packet) => packets.push(packet));
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const output = 17 - address;
    try {
      const to = `127.0.0.1:${udp.address().port}`;
      await page.goto(`/?engine=ws://${ENGINE}/api&${CAPABILITY_QUERY}`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      const kind: OutputKind = { Ddp: { address: to, color: "Rgb" } };
      expect(await send({ SetOutput: { output, kind, universes: { first: 1, count: 1 }, rate: "30" } })).toBe("Accepted");
      await expect(page.getByTestId("outputs")).toContainText(`DDP to ${to}, running, 30 a second`);
      const channel = { universe: 1, address };
      // First 0, then the value: a level left by another test cannot pass for this one.
      for (const level of [0, value]) {
        expect(await send({ SetChannel: { channel, value: level } })).toBe("Accepted");
        await expect.poll(() => packets.at(-1)?.[10 + address - 1]).toBe(level);
      }
      // Header: version and push, sequence, RGB, destination.
      expect([...packets.at(-1)!.subarray(0, 4)]).toEqual([0x41, packets.at(-1)![1], 0x0b, 1]);
    } finally {
      expect(await send({ ReleaseChannel: { channel: { universe: 1, address } } })).toBe("Accepted");
      expect(await send({ RemoveOutput: { output } })).toBe("Accepted");
      udp.close();
    }
  });
}

const states = [
  { engine: `ws://${ENGINE}/api`, status: "connected" },
  { engine: "ws://127.0.0.1:9/api", status: "disconnected" },
];

for (const { engine, status } of states) {
  test(`shows ${status} for ${engine}`, async ({ page }) => {
    await page.goto(`/?engine=${engine}&${CAPABILITY_QUERY}`);
    await expect(page.getByTestId("status")).toHaveText(status);
  });
}

test("shows other version for an engine that speaks another API version", async ({ page }) => {
  const other = createServer((ask, answer) => {
    answer.setHeader("access-control-allow-origin", "*");
    if (new URL(ask.url!, "http://engine.test").pathname === "/version") answer.end("0");
    else answer.writeHead(404).end();
  });
  await new Promise<void>((listening) => other.listen(0, "127.0.0.1", listening));
  try {
    const address = other.address();
    const port = typeof address === "object" && address ? address.port : 0;
    await page.goto(`/?engine=ws://127.0.0.1:${port}/api&${CAPABILITY_QUERY}`);
    await expect(page.getByTestId("status")).toHaveText("other version");
  } finally {
    await new Promise((closed) => other.close(closed));
  }
});

for (const [returnsWrong, name] of [[false, "no proof"], [true, "a wrong proof"]] as const) {
  test(`does not open a same-version impostor with ${name}`, async ({ page }) => {
    let websocketAttempts = 0;
    const impostor = createServer((ask, answer) => {
      answer.setHeader("access-control-allow-origin", "*");
      const path = new URL(ask.url!, "http://engine.test").pathname;
      if (path === "/version") {
        if (returnsWrong) {
          const challenge = new URL(ask.url!, "http://engine.test").searchParams.get("challenge")!;
          const valid = createHmac("sha256", Buffer.from(CAPABILITY, "hex"))
            .update(Buffer.from(challenge, "hex"))
            .digest("hex");
          const wrong = `${valid[0] === "0" ? "1" : "0"}${valid.slice(1)}`;
          answer.setHeader("x-bossylights-engine-proof", wrong);
          answer.setHeader("access-control-expose-headers", "x-bossylights-engine-proof");
        }
        answer.end(String(API_VERSION));
      } else {
        if (path === "/api") websocketAttempts += 1;
        answer.writeHead(404).end();
      }
    });
    await new Promise<void>((listening) => impostor.listen(0, "127.0.0.1", listening));
    try {
      const address = impostor.address();
      const port = typeof address === "object" && address ? address.port : 0;
      await page.goto(`/?engine=ws://127.0.0.1:${port}/api&${CAPABILITY_QUERY}`);
      await expect(page.getByTestId("status")).toHaveText("other version");
      expect(websocketAttempts).toBe(0);
    } finally {
      await new Promise((closed) => impostor.close(closed));
    }
  });
}
