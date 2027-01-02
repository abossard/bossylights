import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { delimiter, resolve } from "node:path";
import { query, send } from "../api";
import type { DdpDevice } from "../ddp";
import { actionOf, openDesk, widgetOf } from "../desk";
import { expect, test } from "../engine";
import { afterEngine, afterPicture, answered } from "../settled";

/** In this time each output sends a frame of the last change. */
const NEXT_FRAMES_MS = 40;

test.describe("a WLED on the network", () => {
  const ADDRESS = "127.0.0.1";
  type Leds = { count: number; matrix?: { w: number; h: number }; rgbw?: boolean };
  /** What the WLED says about its LEDs. */
  let leds: Leds = { count: 144 };
  /** The page of the WLED, as `/json/info` gives it. */
  const wled = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(request.url === "/json/info" ? { name: "Wall left", leds } : {}));
  });
  /** It takes the DDP packets of the WLED, at a port of its own: a WLED simulator on this computer keeps port 4048. */
  let wall: DdpDevice;
  let port = 0;
  const listen = () => new Promise<void>((ready) => wled.listen(port, ADDRESS, ready));
  const close = () => new Promise<void>((closed) => { wled.close(() => closed()); wled.closeAllConnections(); });
  test.use({
    // The `dns-sd` of this engine lists the WLED of the test, and one that the system still lists after its cable is out.
    environment: async ({ network }, use, info) => {
      leds = { count: 144 };
      wall = await network.plug();
      await listen();
      ({ port } = wled.address() as AddressInfo);
      const folder = info.outputPath("programs");
      mkdirSync(folder, { recursive: true });
      const list = [`WLED\\032Wall._wled._tcp  SRV  0 0 ${port} 127.0.0.1. ; Replace`, "Gone._wled._tcp  SRV  0 0 80 127.0.0.2. ; Replace"].join("\n");
      writeFileSync(`${folder}/dns-sd`, `#!/bin/sh\n[ "$1" = "-Z" ] || exec "${resolve("e2e/local-only/dns-sd")}" "$@"\ncat <<'END'\n${list}\nEND\nexec sleep 60\n`);
      chmodSync(`${folder}/dns-sd`, 0o755);
      await use({ PATH: `${folder}${delimiter}${process.env.PATH}`, BOSSYLIGHTS_TEST_DDP_PORT: wall.address.split(":")[1]! });
      await close();
    },
  });

  test("the desk finds a WLED by its announcement, with its name and its LEDs. In use it is Connected while it answers, and the desk says when it does not answer", async ({ page, engine: ENGINE, network, clock }) => {
    const strip = await network.plug("Strip");
    const stateOf = (address: string) => ({ devices = [] }: { devices?: { address: string; state: string; output: number | null }[] }) => devices.filter((device) => device.address === address).map(({ state, output }) => [state, output]);
    await openDesk(page, ENGINE, "I/O");
    const found = widgetOf(page, "Connections").getByRole("region", { name: "Found on the network", exact: true });
    await expect(found).toContainText(`Wall left`);
    await expect(found).toContainText(`DDP · ${wall.address} · 144 LEDs`);
    await expect(found, "a DDP device with its model").toContainText("Strip");
    await expect(found, "a WLED that does not answer is not in the list").not.toContainText("Gone");

    await found.getByRole("button", { name: `Add ${wall.address}`, exact: true }).click();
    await expect(found, "a device in use is not in the list").not.toContainText("Wall left");
    await answered(page); // the device is open
    await clock.advance(NEXT_FRAMES_MS);
    await afterPicture(ENGINE, stateOf(wall.address), "the WLED is in use and answers").toEqual([["Answers", expect.any(Number)]]);
    const details = widgetOf(page, "I/O details");
    await expect(details).toContainText("No universe");
    await actionOf(page, "Connect").click();
    await widgetOf(page, "Connections").getByRole("option", { name: "Universe 1", exact: true }).click();
    await answered(page);
    await clock.advance(NEXT_FRAMES_MS);
    await expect(details).toContainText("Connected");

    await close();
    await afterPicture(ENGINE, stateOf(wall.address), "the WLED lost its power").toEqual([["NoAnswer", expect.any(Number)]]);
    await expect(details).toContainText(`No answer from ${wall.address}`);
    await expect((await query(ENGINE)).state.outputs.find((output) => output !== null)?.status, "the desk still sends").toBe("Running");

    await listen();
    await widgetOf(page, "Connections").getByRole("button", { name: /^Search again/ }).click();
    await afterPicture(ENGINE, stateOf(wall.address), "the WLED has power again").toEqual([["Answers", expect.any(Number)]]);
    await expect(details).toContainText("Connected");
    await expect(found.getByRole("button", { name: `Add ${strip.address}`, exact: true })).toBeVisible();
  });

  test.describe("in an empty show", () => {
    test.use({ show: async ({}, use, info) => use(info.outputPath("new.bossylights")) });
    test("1 press adds a WLED with the pixel panel that fits, and 1 step of Undo takes both away. An output with no fixture offers the panel too, and another size of the device shows beside the size of the panel", async ({ page, engine: ENGINE, network, clock }, info) => {
      const FULL = 65535;
      const strip = await network.plug("Strip");
      await openDesk(page, ENGINE, "I/O");
      const connections = widgetOf(page, "Connections");
      const found = connections.getByRole("region", { name: "Found on the network", exact: true });
      const details = widgetOf(page, "I/O details");
      const searchAgain = () => found.getByRole("button", { name: /^Search again/ }).click();
      const picture = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
      /** Sets red on all pixels, then blue on the first one and on the last one. The WLED shows each pixel in the order of its rows. */
      const expectPixels = async (columns: number, rows: number, channels: 3 | 4, universes: number[]) => {
        const { patch } = await query(ENGINE);
        expect(patch.map(({ name, panel }) => [name, panel?.columns, panel?.rows, panel?.color, panel?.wiring.wire]), "the panel has the name and the size of the device").toEqual([["Wall left", columns, rows, channels === 4 ? "Rgbw" : "Rgb", "Zigzag"]]);
        await expect(details).toContainText(universes.length === 1 ? `Universes${universes[0]}` : `Universes${universes[0]} to ${universes.at(-1)}`);
        const [{ fixture, first }] = patch as [(typeof patch)[number]];
        const last = first + columns * rows - 1;
        expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: FULL } })).toHaveProperty("Grabbed");
        expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture } }, red: FULL, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
        for (const light of [first, last]) expect(await send(ENGINE, { SetColour: { target: { Light: { light } }, red: 0, green: 0, blue: FULL } })).toHaveProperty("Grabbed");
        await clock.advance(NEXT_FRAMES_MS);
        const [red, blue] = [[255, 0, 0, 0], [0, 0, 255, 0]].map((each) => each.slice(0, channels));
        // The output sends the last universe to its end, and the WLED has no LEDs there.
        const shown = () => { const last = wall.last(); return last && { type: last.type, channels: last.channels.slice(0, columns * rows * channels) }; };
        await afterEngine(shown).toEqual({ type: channels === 4 ? 0x1b : 0x0b, channels: Array.from({ length: columns * rows }, (_, pixel) => (pixel === 0 || pixel === columns * rows - 1 ? blue : red)).flat() });
      };

      leds = { count: 320, rgbw: true };
      await searchAgain();
      await expect(found).toContainText("LED strip · 320 x 1 · RGBW");
      await page.getByRole("button", { name: "Guides", exact: true }).click();
      const guide = page.getByRole("region", { name: "Guide", exact: true });
      await page.getByRole("button", { name: "Connect outputs and controllers", exact: true }).click();
      await expect(guide).toContainText("Click Add with panel next to your LED controller, in Connections.");
      await picture("guide");
      await found.getByRole("button", { name: `Add ${wall.address}`, exact: true }).click();
      await expect(guide).toContainText("Click Add panel in I/O details.");
      await picture("add-panel");
      await details.getByRole("button", { name: "Add panel", exact: true }).click();
      await expect(guide, "the output has its universes, so the guide goes on with the controller").toContainText("4 of 7");
      await expect(details.getByRole("button", { name: "Add panel", exact: true })).toHaveCount(0);
      await expectPixels(320, 1, 4, [1, 2, 3]);
      expect(await send(ENGINE, { Unpatch: { fixtures: (await query(ENGINE)).patch.map(({ fixture }) => fixture) } })).toBe("Accepted");
      expect(await send(ENGINE, { SetOutput: { output: 1, kind: { Ddp: { address: strip.address, color: "Rgb" } }, universes: [1], rate: null } })).toBe("Accepted");

      leds = { count: 512, matrix: { w: 32, h: 16 }, rgbw: false };
      await searchAgain();
      await expect(found).toContainText(`DDP · ${wall.address} · LED matrix · 32 x 16 · RGB`);
      await picture("found");
      await found.getByRole("button", { name: `Add ${wall.address} with panel`, exact: true }).click();
      await expect(details).toContainText("DeviceLED matrix, 32 x 16, RGB");
      await expect(details.getByRole("button", { name: "Add panel", exact: true })).toHaveCount(0);
      const step = (name: string) => widgetOf(page, "Undo and Redo").getByRole("button", { name, exact: true }).click();
      await step("Undo");
      await expect(found, "1 step of Undo takes the output away").toContainText("Wall left");
      expect((await query(ENGINE)).patch, "and the panel").toEqual([]);
      await step("Redo");
      await expect(found).not.toContainText("Wall left");
      await connections.getByRole("option", { name: "Wall left", exact: true }).last().click();
      // Universe 1 belongs to the other output.
      await expectPixels(32, 16, 3, [2, 3, 4, 5]);
      await picture("matrix");

      leds = { count: 320, matrix: { w: 32, h: 10 }, rgbw: false };
      await searchAgain();
      await expect(details).toContainText("DeviceLED matrix, 32 x 10, RGB");
      await expect(details).toContainText("Panel32 x 16 RGB");
      await picture("other-size");

      const rig = page.locator(".w-rig").first();
      const doctor = page.getByRole("region", { name: "Doctor", exact: true });
      await rig.click();
      for (const text of ["panel does not fit", "Panel32 x 16 RGB", "Device32 x 10 RGB"]) await expect(doctor).toContainText(text);
      await picture("doctor");
      await doctor.getByRole("button", { name: "Set panel to 32 x 10 RGB", exact: true }).click();
      await answered(page);
      await expect(details).toContainText("Universes2 to 3");
      expect((await query(ENGINE)).patch.map(({ panel }) => [panel?.columns, panel?.rows])).toEqual([[32, 10]]);
      expect((await query(ENGINE)).waiting?.length, "a severe change waits").toBeGreaterThan(0);
      await expect(rig).not.toContainText("panel does not fit");
      await step("Undo");
      await expect(details, "1 step of Undo").toContainText("Universes2 to 5");
    });
  });
});
