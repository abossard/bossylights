import { copyFileSync, readFileSync } from "node:fs";
import { query, request, send } from "../api";
import { type Lit, litAt } from "../delta";
import { expectWhole, middleOf, openDesk, showLayout, spotOf, widgetOf, WINDOWS } from "../desk";
import { expect, GARAGE, test } from "../engine";
import { afterEngine, afterFile } from "../settled";

const OUTPUT = 12;
const FULL = 65535;
// By hand from the show file of the garage rig: the UV wash is the fixture 3, at 1/27 with 4 channels, and its dimmer is the first one. The Color macro of the Mover rests at 5 at 1/21. A head with no position looks at its middle: the pan and the tilt of the Mover are at 1/1 and 1/3, those of the Ball at 1/31 and 1/33.
const UV_WASH = { Fixture: { fixture: 3 } };
const uvAt = (address: number, level = 255): Lit => ({ "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96, ...(level > 0 && { [`1/${address}`]: level }) });

// The changes that wait for Accept or Reject:
// - the line at the top has the button "1 change to review" only while a change waits. It opens the region "Changes";
// - the region has the list "Changes to review". Each item has a table with Was and Now, and the buttons "Accept NAME" and "Reject NAME";
// - Fixture details has the region "Changes to review" with the same table and the same buttons for the selected fixtures;
// - in the DMX map, the title of the block says the address of before.
test("a new address waits in the list of changes: Reject gives the DMX values at the old address and keeps the new name, Undo brings the change back, it still waits after a restart of the engine, and Accept ends the wait with no change of the light", async ({ page, reopen, network }, testInfo) => {
  const file = testInfo.outputPath("changes.bossylights");
  copyFileSync(GARAGE, file);
  let { engine: ENGINE } = await reopen(file);
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: UV_WASH, intensity: FULL } })).toHaveProperty("Grabbed");
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  await openDesk(page, ENGINE, "Patch");
  const [map, details, dock] = [widgetOf(page, "DMX map"), widgetOf(page, "Fixture details"), widgetOf(page, "Undo and Redo")];
  const waiting = page.getByRole("button", { name: "1 change to review", exact: true });
  const inDetails = details.getByRole("region", { name: "Changes to review", exact: true });
  const field = (name: string) => details.getByRole("textbox", { name, exact: true });
  await expectOutput(uvAt(27), "the UV wash at full");
  await expect(waiting).toHaveCount(0);

  // A new name needs only Undo.
  const { x, y } = await spotOf(page, 1, 27);
  await page.mouse.click(x, y);
  await field("Name").fill("Black light");
  await page.keyboard.press("Enter");
  await expect(details.getByRole("heading", { name: "Black light" })).toBeVisible();
  await expect(waiting).toHaveCount(0);

  // The real lamp must have the new address too, so this change waits.
  await field("Address").fill("1/100");
  await page.keyboard.press("Enter");
  await expectOutput(uvAt(100), "the light is at the new address at once");
  await expect(waiting).toBeVisible();
  await expect(inDetails.getByRole("row", { name: "Address 1/27 1/100" })).toBeVisible();
  await expect(map.getByRole("option", { name: "Black light, 1/100, 4 channels", exact: true })).toHaveAttribute("title", "Black light, 1/100, 4 channels, was 1/27");

  await waiting.click();
  const list = widgetOf(page, "Changes");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("row", { name: "Address 1/27 1/100" })).toBeVisible();
  await list.getByRole("button", { name: "Reject Black light", exact: true }).click();
  await expectOutput(uvAt(27), "Reject: the old address");
  await expect(waiting).toHaveCount(0);
  await expect(list).toContainText("No changes");
  expect((await query(ENGINE)).patch.find(({ fixture }) => fixture === 3)?.name, "Reject keeps the new name").toBe("Black light");
  await page.keyboard.press("Escape");

  // Undo of Reject: the change waits again. Accept changes no light.
  await expect(dock.getByRole("button", { name: "Undo", exact: true })).toContainText("Reject changes to Black light");
  await page.keyboard.press("ControlOrMeta+z");
  await expectOutput(uvAt(100), "Undo of Reject");
  await expect(waiting).toBeVisible();

  // A new engine opens the show file. The change still waits there, and Reject still knows the old address.
  const copy = testInfo.outputPath("changes-again.bossylights");
  await afterFile(file, () => JSON.parse(readFileSync(file, "utf8")).waiting?.length).toBe(1);
  copyFileSync(file, copy);
  ({ engine: ENGINE } = await reopen(copy));
  expect(await send(ENGINE, { SetIntensity: { target: UV_WASH, intensity: FULL } })).toHaveProperty("Grabbed");
  await openDesk(page, ENGINE, "Patch");
  await expectOutput(uvAt(100), "the new address after the restart");
  await waiting.click();
  await expect(list.getByRole("row", { name: "Address 1/27 1/100" })).toBeVisible();
  await list.getByRole("button", { name: "Reject Black light", exact: true }).click();
  await expectOutput(uvAt(27), "Reject after the restart: the old address");
  await expect(waiting).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");
  await expectOutput(uvAt(100), "Undo of Reject after the restart");
  const now = await spotOf(page, 1, 100);
  await page.mouse.click(now.x, now.y);
  await inDetails.getByRole("button", { name: "Accept Black light", exact: true }).click();
  await expect(waiting).toHaveCount(0);
  await expect(inDetails).toHaveCount(0);
  await expectOutput(uvAt(100), "Accept changes no light");
});

test("Undo live: a drag of a value goes back with 1 press, and the dock says when Undo changes the light now and when a later value stays", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  await openDesk(page, ENGINE, "Programmer");
  await showLayout(page, "Programmer");
  const undo = widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true });
  const slider = widgetOf(page, "Channels").getByRole("slider", { name: "Intensity", exact: true });
  await widgetOf(page, "Selection").getByRole("option", { name: "UV wash", exact: true }).click();
  await expect(undo).not.toContainText("Undo: changes DMX");
  const level = async () => Number((await litAt(ENGINE, OUTPUT, [1])).lit["1/27"] ?? 0);

  // 1 drag with many values is 1 step.
  const { x, y } = await middleOf(slider);
  await page.mouse.move(x, y + 30);
  await page.mouse.down();
  for (let by = 25; by >= -30; by -= 5) await page.mouse.move(x, y + by);
  await page.mouse.up();
  await afterEngine(async () => (await level()) > 0, "the drag gives light").toBe(true);
  await expect(undo).toContainText("Undo: changes DMX");
  await expect(undo).toContainText("Set intensity");
  await expect(undo).toHaveAttribute("title", /DMX output: changes now$/);
  // The dock has 5 of its 48 columns for the widget. A window of 1024 gives it the width of 4 columns at 1280, its least size.
  for (const size of [{ width: 1024, height: 800 }, ...WINDOWS]) {
    await page.setViewportSize(size);
    await expectWhole(page, ["Undo and Redo"]);
  }
  await page.keyboard.press("ControlOrMeta+z");
  await expectOutput(uvAt(27, 0), "1 Undo takes the drag back");
  await expect(undo).not.toContainText("Undo: changes DMX");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await afterEngine(async () => (await level()) > 0, "Redo gives the light again").toBe(true);

  // Another client sets the same light while he drags. His drag is 1 step from before that, so the step of the other client is the last one, and its value has a newer one.
  await slider.focus();
  const redone = await level();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 10);
  await afterEngine(async () => (await level()) !== redone, "the engine has the drag").toBe(true);
  expect(await request(ENGINE, { Send: { command: { SetIntensity: { target: UV_WASH, intensity: FULL } }, step: 1 } })).toHaveProperty("Grabbed");
  await expectOutput(uvAt(27), "the value of the other client");
  await page.mouse.move(x, y + 20);
  await page.mouse.up();
  await afterEngine(async () => (await level()) < 255, "his hand has the light again").toBe(true);
  const his = await level();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.getByRole("status").filter({ hasText: "Later changes: kept" })).toBeVisible();
  expect(await level(), "his newer value stays").toBe(his);
});

test.describe(() => {
  test.use({ library: async ({}, use) => use("fixtures/qlcplus") });

  test("a new mode with no dimmer takes the light of a cue away, and the list says so. Reject gives the mode, the value of the cue and the light back. A removed fixture waits only when a cue uses it", async ({ page, engine: ENGINE, network }) => {
    const device = await network.plug("Strip");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
    const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
    expect(await send(ENGINE, { SetIntensity: { target: UV_WASH, intensity: FULL } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    await openDesk(page, ENGINE, "Patch");
    await expectOutput(uvAt(27), "the cue gives the light");
    const waiting = page.getByRole("button", { name: "1 change to review", exact: true });
    const list = widgetOf(page, "Changes");

    // From the fixture file: the mode "1 Channel 1" has only the strobe, which rests at 0.
    expect(await send(ENGINE, { ChangeType: { fixtures: [3], maker: "Cameo", model: "Thunderwash 600 UV", mode: "1 Channel 1" } })).toBe("Accepted");
    await expectOutput(uvAt(27, 0), "the new mode has no dimmer");
    await waiting.click();
    await expect(list.getByRole("row", { name: "Mode 4 Channel 1 Channel 1" })).toBeVisible();
    await expect(list.getByRole("listitem")).toContainText("No channel forIntensityCues1");
    await list.getByRole("button", { name: "Reject UV wash", exact: true }).click();
    await expectOutput(uvAt(27), "Reject: the cue gives the light again");
    await expect(waiting).toHaveCount(0);

    // No cue uses the Haze, so its removal needs only Undo. The UV wash is in a cue.
    expect(await send(ENGINE, { Unpatch: { fixtures: [2] } })).toBe("Accepted");
    await afterEngine(async () => (await query(ENGINE)).patch.length, "the Haze is gone").toBe(8);
    await expect(waiting).toHaveCount(0);
    expect(await send(ENGINE, { Unpatch: { fixtures: [3] } })).toBe("Accepted");
    await expectOutput(uvAt(27, 0), "the UV wash is gone");
    await expect(list.getByRole("listitem")).toContainText("Removed fixtureUV washUsed by: cue stacks 1");
    await list.getByRole("button", { name: "Reject UV wash", exact: true }).click();
    await expectOutput(uvAt(27), "Reject: the fixture and its light are there again");
    expect((await query(ENGINE)).patch.map(({ name }) => name)).not.toContain("Haze");
  });
});
