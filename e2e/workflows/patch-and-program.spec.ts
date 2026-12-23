import { expect, test } from "../engine";
import { createSocket } from "node:dgram";
import { query, send, sent } from "../api";
import { changes, expectShown, type Lit } from "../delta";
import { useLayout } from "../layout";
import { afterEngine } from "../settled";

const OUTPUT = 12;
const DIMMER ={ maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };

// W1b (Q51): the operator patches one dimmer from the fixture library and sets its intensity to full in the programmer.
// The Mover of the garage rig (Q58) is at 1/1 to 1/23, so the dimmer goes to the free address 1/24.
// The debug mode of the output (Q50) shows 255 at 1/24, the Mover at rest (5 at 1/21), and 0 on each other channel of universe 1.
const ADDRESS = 24;
// PATCH-QUANTITY (owner, 2026-12-22): then the operator types the Name Dimmer and the Quantity 4, and adds 4 dimmers with one press. At 1/80 they do not fit,
// because the Strobe is at 1/81 to 1/87: the desk adds none and names the Strobe. At 1/88 it adds Dimmer 1 to Dimmer 4, and the address moves to the next free place each time.
// Dimmer 3 at full gives 255 at 1/90 and changes no other channel. The operator changes its name to Left in the Fixture options, and each view shows the name.
// 2 more dimmers get the names Dimmer 5 and Dimmer 6: the numbers go on after the highest one in use.
// When the desk refuses a press for its address, its universe or its mode, the text says what to do, and nothing changes.
const NAME = "Dimmer";
/** The first address of the 4 dimmers. Dimmer 3 is at 1/90. */
const ROW = 88;
const THIRD = ROW + 2;

/** Presses on Add fixture that the desk refuses, and what the text says. A PAR has one DMX line, so it cannot go from 6/510 to 7/2. The mode of the wash has a colour wheel that the desk cannot set. */
const REFUSED = [
  { type: { maker: "MARQ", model: "Colormax Par64", mode: "5-Channel" }, universe: 6, address: 510, says: "Select another address" },
  { type: { maker: "Stairville", model: "MH-100 Beam 36x3 LED", mode: "14-Ch Mode" }, universe: 6, address: 1, says: "Select another mode" },
];

/** Each channel of universe 1 that is not 0. */
const litOf = (bytes: number[]): Lit => Object.fromEntries(bytes.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

test("patch one dimmer at universe 1, address 24, set its intensity to full: the output sends 255 at 1/24. Add 4 dimmers with one press and set the third to full: only its channel changes, and each view shows its new name", { tag: ["@PATCH-DIMMER", "@WIRE-FIELDS", "@PATCH-RIG", "@PATCH-QUANTITY"] }, async ({ page, engine: ENGINE }) => {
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

    // PATCH-QUANTITY: the address moves to the next free place. The garage rig uses 1/25 to 1/79, so it is 1/80.
    const address = patch.getByLabel("Address", { exact: true });
    await expect(address).toHaveValue("80");
    await expect(patch.getByLabel("Universe", { exact: true })).toHaveValue("1");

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

    // PATCH-QUANTITY: 4 dimmers at 1/80 do not fit, because the Strobe uses 1/81. The desk adds none and names the Strobe. The patch, the 512 values and the address do not change.
    const bytes = async () => (await sent(ENGINE, OUTPUT)).bytes;
    const [rig, alone] = [(await query(ENGINE)).patch, await bytes()];
    await useLayout(page, "Patch");
    const quantity = patch.getByLabel("Quantity", { exact: true });
    const add = patch.getByRole("button", { name: "Add fixture" });
    await patch.getByLabel("Name", { exact: true }).fill(NAME);
    await expect(quantity).toHaveValue("1");
    await quantity.fill("4");
    await add.click();
    await expect(patch.getByRole("alert")).toContainText("Strobe");
    await afterEngine(async () => (await query(ENGINE)).patch).toEqual(rig);
    expect(await bytes()).toEqual(alone);
    await expect(address).toHaveValue("80");

    /** The dimmers with a number in the Patch: the engine, the universe grid and the list have the fixture of `names` at each address, and the Address field has `next`. */
    const cell = (channel: number) => patch.getByRole("gridcell", { name: `1/${channel}`, exact: true });
    const lineOf = (name: string, at: number) => patch.getByRole("listitem").filter({ hasText: `${name}, ${DIMMER.maker} ${DIMMER.model}, ${DIMMER.mode}, 1/${at}` });
    const expectDimmers = async (names: Record<number, string>, next: number) => {
      await afterEngine(async () => (await query(ENGINE)).patch.slice(rig.length).map(({ name, model, mode, universe, address, channels }) => ({ name, model, mode, universe, address, channels }))).toEqual(
        Object.entries(names).map(([at, name]) => ({ name, model: DIMMER.model, mode: DIMMER.mode, universe: 1, address: Number(at), channels: 1 })),
      );
      for (const [at, name] of Object.entries(names)) {
        await expect(cell(Number(at))).toHaveAttribute("data-fixture", name);
        await expect(lineOf(name, Number(at))).toHaveCount(1);
      }
      await expect(patch.getByRole("alert")).toHaveCount(0);
      await expect(address).toHaveValue(String(next));
    };

    // The same press at 1/88 adds the 4 dimmers one after the other. They are at rest, so no channel changes.
    await address.fill(String(ROW));
    await add.click();
    await expectDimmers({ 88: "Dimmer 1", 89: "Dimmer 2", 90: "Dimmer 3", 91: "Dimmer 4" }, 92);
    expect(await bytes()).toEqual(alone);

    // Programmer: select Dimmer 3 and set its intensity to full. The first dimmer has its value, so this press starts a new selection. 1/90 goes from 0 to 255, and no other channel changes.
    await useLayout(page, "Programmer");
    const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
    await fixtures.getByRole("button", { name: "Dimmer 3", exact: true }).click();
    await expect(fixtures.getByRole("button", { name: patched[0].name, exact: true })).toHaveAttribute("aria-pressed", "false");
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");
    await afterEngine(async () => changes(litOf(alone), litOf(await bytes()))).toEqual({ [`1/${THIRD}`]: 255 });
    await useLayout(page, "Outputs");
    await expectShown(debug, { [`1/${THIRD}`]: 255, [`1/${ADDRESS}`]: 255 });

    // Fixture options: change the name of Dimmer 3 to Left. The grid, the list, the title of the options, the Programmer and Why show it, and no channel changes.
    const third = await bytes();
    await useLayout(page, "Patch");
    await cell(THIRD).click();
    await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
    const name = patch.getByRole("region", { name: "Options of Dimmer 3", exact: true }).getByLabel("Name", { exact: true });
    await expect(name).toHaveValue("Dimmer 3");
    await name.fill("Left");
    await name.press("Enter");
    await expect(patch.getByRole("region", { name: "Options of Left", exact: true }).getByText(`Left, 1/${THIRD}`, { exact: true })).toBeVisible();
    await expectDimmers({ 88: "Dimmer 1", 89: "Dimmer 2", 90: "Left", 91: "Dimmer 4" }, THIRD);
    await expect(page.getByRole("region", { name: "Why", exact: true }).getByLabel("Fixture", { exact: true })).toHaveText("Left");
    await useLayout(page, "Programmer");
    await expect(fixtures.getByRole("button", { name: "Left", exact: true })).toHaveCount(1);
    await expect(fixtures.getByRole("button", { name: "Dimmer 3", exact: true })).toHaveCount(0);
    await afterEngine(bytes).toEqual(third);

    // Add 2 more dimmers at 1/92: Dimmer 5 and Dimmer 6. The Name field still has Dimmer.
    await useLayout(page, "Patch");
    await quantity.fill("2");
    await address.fill("92");
    await add.click();
    await expectDimmers({ 88: "Dimmer 1", 89: "Dimmer 2", 90: "Left", 91: "Dimmer 4", 92: "Dimmer 5", 93: "Dimmer 6" }, 94);
    expect(await bytes()).toEqual(third);

    // One fixture that the desk refuses: the text says what to do. The patch and the output do not change.
    const universe = patch.getByLabel("Universe", { exact: true });
    const alert = patch.getByRole("alert");
    const full = (await query(ENGINE)).patch;
    await quantity.fill("1");
    for (const { type, universe: at, address: channel, says } of REFUSED) {
      await patch.getByLabel("Fixture type", { exact: true }).fill(type.model);
      await patch.getByRole("option", { name: `${type.maker} ${type.model}` }).click();
      await patch.getByRole("radio", { name: new RegExp(`^${type.mode}`) }).first().click();
      await universe.fill(String(at));
      await address.fill(String(channel));
      await add.click();
      await expect(alert).toContainText(says);
    }

    // Move Left to universe 9: the text gives the number of universes of the desk.
    await universe.fill("9");
    await patch.getByRole("button", { name: "Move fixture", exact: true }).click();
    await expect(alert).toContainText("8 universes");
    await afterEngine(async () => (await query(ENGINE)).patch).toEqual(full);
    expect(await bytes()).toEqual(third);
  } finally {
    if (fixture !== undefined) {
      await send(ENGINE, { ReleaseIntensity: { target: { Fixture: { fixture } } } });
      await send(ENGINE, { Unpatch: { fixture } });
    }
    if (output !== undefined) await send(ENGINE, { RemoveOutput: { output } });
    udp.close();
  }
});
