import { expect, test } from "../engine";
import { createSocket } from "node:dgram";
import { query, send, sent } from "../api";
import { useLayout } from "../layout";
import { afterEngine } from "../settled";

const OUTPUT = 12;
const DIMMER ={ maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };

// W1b (Q51): the operator patches one dimmer from the fixture library and sets its intensity to full in the programmer.
// The Mover of the garage rig (Q58) is at 1/1 to 1/23, so the dimmer goes to the free address 1/24.
// The debug mode of the output (Q50) shows 255 at 1/24, the Mover at rest (5 at 1/21), and 0 on each other channel of universe 1.
const ADDRESS = 24;
test("patch one dimmer at universe 1, address 24, set its intensity to full: the output sends 255 at 1/24", { tag: ["@PATCH-DIMMER", "@WIRE-FIELDS"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  let output: number | undefined;
  let fixture: number | undefined;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of W1a, set before the item. A fixed number: the first free number of the UI races with W1a.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    output = OUTPUT;
    await useLayout(page, "Outputs");
    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.getByTestId(`debug-${OUTPUT}`);
    await expect(debug).toHaveCount(1);

    await useLayout(page, "Patch");
    // Patch: the dimmer from the fixture library, in its mode with one channel, at universe 1, address 24.
    const patch = page.getByRole("region", { name: "Patch" });
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByLabel("Universe", { exact: true }).fill("1");
    await patch.getByLabel("Address", { exact: true }).fill(String(ADDRESS));
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(patch.getByRole("listitem").filter({ hasText: DIMMER.model })).toHaveCount(1);

    // The engine has the fixture that the operator patched, at 1/24.
    const patched = (await query(ENGINE)).patch.filter((p) => p.maker === DIMMER.maker && p.model === DIMMER.model);
    expect(patched.map(({ mode, universe, address }) => ({ mode, universe, address }))).toEqual([{ mode: DIMMER.mode, universe: 1, address: ADDRESS }]);
    fixture = patched[0].fixture;

    await useLayout(page, "Programmer");
    // Programmer: select the fixture, then set its intensity to full.
    const programmer = page.getByRole("region", { name: "Programmer" });
    await programmer.getByRole("button", { name: patched[0].name, exact: true }).click();
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");

    await useLayout(page, "Outputs");
    // The debug mode of the output: 255 at 1/24, 5 at 1/21, 0 on each other channel of universe 1.
    await afterEngine(async () => {
        const { first, bytes } = await sent(ENGINE, OUTPUT);
        return { first, full: bytes.length >= 512, at24: bytes[ADDRESS - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at24: 255, at21: 5, lit: 2 });
    await expect(debug.locator("[data-channel]")).toHaveCount(2);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");
  } finally {
    if (fixture !== undefined) {
      await send(ENGINE, { ReleaseIntensity: { target: { Fixture: { fixture } } } });
      await send(ENGINE, { Unpatch: { fixture } });
    }
    if (output !== undefined) await send(ENGINE, { RemoveOutput: { output } });
    udp.close();
  }
});
