import { createSocket } from "node:dgram";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { delimiter, resolve } from "node:path";
import { query } from "../api";
import { actionOf, openDesk, widgetOf } from "../desk";
import { expect, test } from "../engine";
import { afterPicture, answered } from "../settled";

/** In this time each output sends a frame of the last change. */
const NEXT_FRAMES_MS = 40;

test.describe("a WLED on the network", () => {
  const ADDRESS = "127.0.0.1";
  /** The page of the WLED, as `/json/info` gives it. */
  const wled = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(request.url === "/json/info" ? { name: "Wall left", leds: { count: 144 } } : {}));
  });
  /** It takes DDP packets at the port of each WLED. */
  const ddp = createSocket({ type: "udp4", reuseAddr: true }); // 2 tests at the same time can have it
  let port = 0;
  const listen = () => new Promise<void>((ready) => wled.listen(port, ADDRESS, ready));
  const close = () => new Promise<void>((closed) => { wled.close(() => closed()); wled.closeAllConnections(); });
  test.use({
    // The `dns-sd` of this engine lists the WLED of the test, and one that the system still lists after its cable is out.
    environment: async ({}, use, info) => {
      await listen();
      await new Promise<void>((bound) => ddp.bind(4048, ADDRESS, bound));
      ({ port } = wled.address() as AddressInfo);
      const folder = info.outputPath("programs");
      mkdirSync(folder, { recursive: true });
      const list = [`WLED\\032Wall._wled._tcp  SRV  0 0 ${port} 127.0.0.1. ; Replace`, "Gone._wled._tcp  SRV  0 0 80 192.0.2.1. ; Replace"].join("\n");
      writeFileSync(`${folder}/dns-sd`, `#!/bin/sh\n[ "$1" = "-Z" ] || exec "${resolve("e2e/local-only/dns-sd")}" "$@"\ncat <<'END'\n${list}\nEND\nexec sleep 60\n`);
      chmodSync(`${folder}/dns-sd`, 0o755);
      await use({ PATH: `${folder}${delimiter}${process.env.PATH}` });
      await close();
      ddp.close();
    },
  });

  test("the desk finds a WLED by its announcement, with its name and its LEDs. In use it is Connected while it answers, and the desk says when it does not answer", async ({ page, engine: ENGINE, network, clock }) => {
    const strip = await network.plug("Strip");
    const stateOf = (address: string) => ({ devices = [] }: { devices?: { address: string; state: string; output: number | null }[] }) => devices.filter((device) => device.address === address).map(({ state, output }) => [state, output]);
    await openDesk(page, ENGINE, "I/O");
    const found = widgetOf(page, "Connections").getByRole("region", { name: "Found on the network", exact: true });
    await expect(found).toContainText(`Wall left`);
    await expect(found).toContainText(`DDP · ${ADDRESS} · 144 LEDs`);
    await expect(found, "a DDP device with its model").toContainText("Strip");
    await expect(found, "a WLED that does not answer is not in the list").not.toContainText("Gone");

    await found.getByRole("button", { name: `Add ${ADDRESS}`, exact: true }).click();
    await expect(found, "a device in use is not in the list").not.toContainText("Wall left");
    await answered(page); // the device is open
    await clock.advance(NEXT_FRAMES_MS);
    await afterPicture(ENGINE, stateOf(`${ADDRESS}:4048`), "the WLED is in use and answers").toEqual([["Answers", expect.any(Number)]]);
    const details = widgetOf(page, "I/O details");
    await expect(details).toContainText("No universe");
    await actionOf(page, "Connect").click();
    await widgetOf(page, "Connections").getByRole("option", { name: "Universe 1", exact: true }).click();
    await answered(page);
    await clock.advance(NEXT_FRAMES_MS);
    await expect(details).toContainText("Connected");

    await close();
    await afterPicture(ENGINE, stateOf(`${ADDRESS}:4048`), "the WLED lost its power").toEqual([["NoAnswer", expect.any(Number)]]);
    await expect(details).toContainText(`No answer from ${ADDRESS}`);
    await expect((await query(ENGINE)).state.outputs.find((output) => output !== null)?.status, "the desk still sends").toBe("Running");

    await listen();
    await widgetOf(page, "Connections").getByRole("button", { name: /^Search again/ }).click();
    await afterPicture(ENGINE, stateOf(`${ADDRESS}:4048`), "the WLED has power again").toEqual([["Answers", expect.any(Number)]]);
    await expect(details).toContainText("Connected");
    await expect(found.getByRole("button", { name: `Add ${strip.address}`, exact: true })).toBeVisible();
  });
});
