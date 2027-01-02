import { framePeriod, query, send } from "../api";
import { litAt } from "../delta";
import { actionOf, openDesk, widgetOf } from "../desk";
import { expect, test } from "../engine";
import { afterEngine } from "../settled";

test.use({ ownFxScripts: "e2e/fx-scripts" });

const OUTPUT = 12;

// "LED Matrix line 1" of the garage rig has 80 pixels with red, green, blue and white, from 2/1.
// By hand from e2e/fx-scripts/steps.js: in step 0 the row 0 has the first colour. In the column x its high value is 56 + 2x and its low value is 2 (x % 20).
// The white of the strip takes the low value, and the first colour has the rest.
// Column 0: high 56, low 0. Column 1: high 58, low 2.
/** The first pixels from the left, with the first colour on its channel: 1 is red and 2 is green. */
const FROM_LEFT = { green0: 56, white0: 0, green1: 56, white1: 2 };
/** The 4 LED lines are 4 rows of 80. After Turn 180° the first pixel of line 1 has the column 79 of the row 3, which has the first colour too: high 56 + 2 (79 + 5 x 3) = 244, low 2 ((79 + 3 x 3) % 20) = 16. */
const TURNED = { green0: 228, white0: 16 };

test("the layout FX: the operator finds a script, sees it before it is on the stage, changes its colour and its turn, puts it on the stage, stores it, adds a layer and records it", async ({ page, engine: ENGINE, network, clock }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [2], rate: null } })).toBe("Accepted");
  const frame = async () => clock.advance(2 * (await framePeriod(ENGINE)));
  const lit = async () => (await litAt(ENGINE, OUTPUT, [2])).lit;

  await openDesk(page, ENGINE);
  await widgetOf(page, "Screens").getByRole("button", { name: "FX", exact: true }).click();
  const library = widgetOf(page, "FX library");
  const preview = widgetOf(page, "FX preview");
  const settings = widgetOf(page, "FX settings");
  const layers = widgetOf(page, "Layers").getByRole("option");
  const scripts = library.getByRole("region", { name: "Scripts without music", exact: true });

  // Each script has a film, also a script of the operator.
  const fire = library.getByRole("region", { name: "Scripts with music", exact: true }).getByRole("button", { name: "Fire", exact: true });
  await fire.scrollIntoViewIfNeeded();
  await expect(fire.locator("[data-drawn]")).toHaveCount(1);
  await library.getByRole("searchbox", { name: "Search" }).fill("steps");
  await expect(fire).toHaveCount(0);
  await library.getByRole("radio", { name: "With music", exact: true }).click();
  await expect(scripts).toHaveCount(0);
  await library.getByRole("radio", { name: "Without music", exact: true }).click();

  // The show has no group. The FX is for all fixtures, and the preview shows it while the output stays dark.
  await scripts.getByRole("button", { name: "Steps", exact: true }).click();
  await expect(layers).toHaveText([/Steps/]);
  await expect(preview.getByRole("combobox", { name: "For" })).toContainText("All");
  /** The brightest part of the picture of the preview. */
  const brightest = () => preview.getByRole("img", { name: "Picture of the FX" }).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    return data.reduce((most, value, at) => (at % 4 === 3 ? most : Math.max(most, value)), 0);
  });
  await frame();
  await afterEngine(brightest, "the preview shows the light of the FX").toBeGreaterThan(150);
  await afterEngine(lit, "the output is dark before Play live").toEqual({});

  // The script adds the 5th colour to each cell, and the values above are with black.
  await settings.getByRole("button", { name: "Colour 5", exact: true }).click();
  await settings.getByLabel("Another colour", { exact: true }).first().fill("#000000");
  await settings.getByRole("button", { name: "Colour 1", exact: true }).click();
  await expect(settings.getByRole("button", { name: "Warm white", exact: true }).first(), "the basic colours are there with no palette").toBeVisible();
  await settings.getByLabel("Another colour", { exact: true }).first().fill("#00ff00");
  const onStage = actionOf(page, "Stop");
  await actionOf(page, "Play live").click();
  await expect(onStage).toHaveAttribute("aria-pressed", "true");
  await frame();
  await afterEngine(lit, "the FX is on the stage in green").toMatchObject({ "2/2": FROM_LEFT.green0, "2/6": FROM_LEFT.green1, "2/8": FROM_LEFT.white1 });

  // Min lifts the dark pixels, and Max lowers the bright ones.
  const range = (name: "Min" | "Max") => settings.getByRole("slider", { name, exact: true });
  for (const [name, key, green] of [["Min", "End", 255], ["Min", "Home", FROM_LEFT.green0], ["Max", "Home", undefined], ["Max", "End", FROM_LEFT.green0]] as const) {
    await range(name).press(key);
    await frame();
    await afterEngine(async () => (await lit() as Record<string, number>)["2/2"], `the first pixel after ${key} on ${name}`).toBe(green);
  }

  // While the FX plays live, the preview shows what the fixtures get: also with the Grand Master down, which its own calculation does not have.
  /** The colour of the first cell of the picture, and that of the first pixel of line 1 in the output, where the white is a part of each colour. */
  const firstCell = () => preview.getByRole("img", { name: "Picture of the FX" }).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    const at = data.findIndex((value, each) => each % 4 === 3 && value === 255);
    return [...data.slice(at - 3, at)];
  });
  const firstPixel = async () => {
    const now = await lit() as Record<string, number>;
    return [1, 2, 3].map((channel) => (now[`2/${channel}`] ?? 0) + (now["2/4"] ?? 0));
  };
  expect(await send(ENGINE, { SetMaster: { level: 127 } })).toBe("Accepted");
  await frame();
  await afterEngine(async () => (await firstPixel())[1], "the Grand Master halves the output").toBeLessThan(FROM_LEFT.green0);
  await afterEngine(firstCell, "the preview shows the values of the output").toEqual(await firstPixel());
  expect(await send(ENGINE, { SetMaster: { level: 255 } })).toBe("Accepted");
  await frame();

  // Stop takes back the intensity that Play live set, so the stage is as dark as before. The key O does the same as the button.
  await onStage.click();
  await frame();
  await afterEngine(lit, "the output is dark after Stop").toEqual({});
  await page.keyboard.press("o");
  await expect(onStage).toHaveAttribute("aria-pressed", "true");
  await frame();
  await afterEngine(lit, "the FX is on the stage again").toMatchObject({ "2/2": FROM_LEFT.green0, "2/6": FROM_LEFT.green1 });

  // He selects another fixture for the live FX. The FX goes there, and the intensity of the others goes with it.
  const selectFor = async (name: string) => {
    await preview.getByRole("combobox", { name: "For" }).click();
    await preview.getByRole("option", { name, exact: true }).click();
  };
  await selectFor("LED Matrix line 2");
  await expect(onStage).toHaveAttribute("aria-pressed", "true");
  await frame();
  await afterEngine(lit, "the FX left line 1").toEqual({});
  await selectFor("All");
  await expect(onStage).toHaveAttribute("aria-pressed", "true");
  await frame();
  await afterEngine(lit, "the FX is on all fixtures again").toMatchObject({ "2/2": FROM_LEFT.green0, "2/6": FROM_LEFT.green1 });

  // The FX is live on line 2, and he selects line 1 on another screen. The preview names the fixtures of the live FX, with a Stop. A press on the name selects them, and the FX stays.
  await selectFor("LED Matrix line 2");
  await widgetOf(page, "Screens").getByRole("button", { name: "Programmer", exact: true }).click();
  await widgetOf(page, "Selection").getByRole("option", { name: /^LED Matrix line 1\b/ }).click();
  await widgetOf(page, "Screens").getByRole("button", { name: "FX", exact: true }).click();
  await expect(onStage).toHaveCount(0);
  await expect(actionOf(page, "Play live")).toHaveAttribute("aria-pressed", "false");
  const elsewhere = preview.getByRole("button", { name: "Live on LED Matrix line 2", exact: true });
  await elsewhere.click();
  await expect(preview.getByRole("combobox", { name: "For" })).toContainText("LED Matrix line 2");
  await expect(onStage).toHaveAttribute("aria-pressed", "true");
  await expect(elsewhere).toHaveCount(0);
  await selectFor("All");
  await frame();
  await selectFor("LED Matrix line 2");
  await frame();
  await widgetOf(page, "Screens").getByRole("button", { name: "Programmer", exact: true }).click();
  await widgetOf(page, "Selection").getByRole("option", { name: /^LED Matrix line 1\b/ }).click();
  await widgetOf(page, "Screens").getByRole("button", { name: "FX", exact: true }).click();
  await preview.getByRole("button", { name: "Stop the FX on LED Matrix line 2", exact: true }).click();
  await frame();
  await afterEngine(lit, "the Stop beside the name stops that FX").toEqual({});
  await expect(elsewhere).toHaveCount(0);
  await selectFor("All");
  await actionOf(page, "Play live").click();
  await frame();
  await afterEngine(lit, "the FX is on all fixtures again").toMatchObject({ "2/2": FROM_LEFT.green0, "2/6": FROM_LEFT.green1 });

  // A setting from 0 to 1 moves in steps of 0.01: a drag over half of its way takes half of the value, and the stage has half of the light. A drag back gives it all again.
  const gain = settings.getByRole("slider", { name: "Gain" });
  await gain.scrollIntoViewIfNeeded();
  const way = (await gain.boundingBox())!;
  const drag = async (from: number, to: number) => {
    await page.mouse.move(way.x + from * way.width, way.y + way.height / 2);
    await page.mouse.down();
    await page.mouse.move(way.x + to * way.width, way.y + way.height / 2, { steps: 4 });
    await page.mouse.up();
  };
  await drag(0.75, 0.25);
  await expect(gain).toHaveAttribute("aria-valuenow", "0.5");
  await frame();
  await afterEngine(lit, "half of the gain").toMatchObject({ "2/2": FROM_LEFT.green0 / 2 });
  await drag(0.25, 1);
  await expect(gain).toHaveAttribute("aria-valuenow", "1");
  await frame();
  await afterEngine(lit, "all of the gain again").toMatchObject({ "2/2": FROM_LEFT.green0 });

  // It is on the stage, so each change goes there at once.
  await settings.getByRole("radio", { name: "180°", exact: true }).click();
  await frame();
  await afterEngine(lit, "the picture is turned").toMatchObject({ "2/2": TURNED.green0, "2/4": TURNED.white0 });

  // The stored FX is in the Library, and it is on the stage with the same light.
  await actionOf(page, "Save").click();
  await library.getByRole("searchbox", { name: "Search" }).fill("");
  await expect(library.getByRole("region", { name: "Saved", exact: true }).getByRole("button", { name: "Steps", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(preview).toContainText("Saved");
  await expect(onStage).toHaveAttribute("aria-pressed", "true");

  // A new name in the field is for the next Store, and the stored FX keeps its name.
  await page.keyboard.press("Enter");
  await preview.getByRole("button", { name: "Steps", exact: true }).click();
  await preview.getByRole("textbox", { name: "Name" }).fill("Waves");
  await page.keyboard.press("Enter");
  await expect(preview).toContainText("Not saved");
  await actionOf(page, "Save").click();
  await expect(library.getByRole("region", { name: "Saved", exact: true }).locator("b")).toHaveText(["Steps", "Waves"]);
  await page.keyboard.press("Enter");

  await actionOf(page, "Add layer").click();
  await library.getByRole("region", { name: "Shapes", exact: true }).getByRole("button", { name: "Solid colour", exact: true }).click();
  await expect(layers).toHaveText([/Solid colour/, /Steps/]);
  await actionOf(page, "Remove layer").click();
  await expect(layers).toHaveText([/Steps/]);

  // Record waits for a cell. The cue stack plays there with the same light, and the Programmer has no FX.
  await actionOf(page, "Save as new cue").click();
  await widgetOf(page, "Page").getByRole("option", { name: "Free cell, column 1, row 1", exact: true }).click();
  await expect.poll(async () => (await query(ENGINE)).cues.map(({ stack, name }) => ({ stack, name }))).toEqual([{ stack: 1, name: "Waves" }]);
  await expect(actionOf(page, "Play live")).toHaveAttribute("aria-pressed", "false");
  await frame();
  await afterEngine(lit, "the cue has the FX").toMatchObject({ "2/2": TURNED.green0, "2/4": TURNED.white0 });

  // The Library has the stored FX, and its button gives the same light.
  await widgetOf(page, "Screens").getByRole("button", { name: "Show", exact: true }).click();
  await widgetOf(page, "Stop all").getByRole("button").click();
  await frame();
  await afterEngine(lit, "all is stopped").toEqual({});
  const things = widgetOf(page, "Library");
  await things.getByRole("searchbox", { name: "Search" }).fill("steps");
  await things.getByRole("option", { name: "Steps", exact: true }).filter({ hasText: "Saved" }).dblclick();
  await widgetOf(page, "Page").getByRole("option", { name: /^Steps/ }).click();
  await frame();
  await afterEngine(lit, "the button of the stored FX gives its light").toMatchObject({ "2/2": TURNED.green0, "2/4": TURNED.white0 });

  // The stored FX Waves is open. Another script is a new FX: Store proposes the name of the script, with a number only when it is taken.
  await widgetOf(page, "Screens").getByRole("button", { name: "FX", exact: true }).click();
  await library.getByRole("searchbox", { name: "Search" }).fill("");
  const storedNames = library.getByRole("region", { name: "Saved", exact: true }).locator("b");
  const storeOf = async (part: string, name: string, ...stored: string[]) => {
    await library.getByRole("region", { name: part, exact: true }).getByRole("button", { name, exact: true }).click();
    await actionOf(page, "Save").click();
    await expect(storedNames).toHaveText(stored);
    await page.keyboard.press("Enter");
  };
  await storeOf("Favourites", "Rainbow", "Steps", "Waves", "Rainbow");
  await storeOf("Shapes", "Solid colour", "Steps", "Waves", "Rainbow", "Solid colour");
  await storeOf("Favourites", "Rainbow", "Steps", "Waves", "Rainbow", "Solid colour", "Rainbow 2");
});

// Edit cue puts the values of the cue into the Programmer as rows. The engine refused each FX then, with "Value: out of range" (t299).
test.describe("with the fixture library", () => {
  test.use({ library: async ({}, use) => use("fixtures/qlcplus") });

  test("after Edit cue, the button of an FX puts the FX on the selected pixels", async ({ page, engine: ENGINE, network, clock }) => {
    const device = await network.plug("Strip");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [2], rate: null } })).toBe("Accepted");
    const lit = async () => Object.keys((await litAt(ENGINE, OUTPUT, [2])).lit);
    expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture: 1 } }, red: 65535, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    expect(await send(ENGINE, { Release: { target: null, fade: 0 } })).toBe("Accepted");
    expect(await send(ENGINE, { EditCue: { stack: 1, cue: 1 } })).toBe("Accepted");

    await openDesk(page, ENGINE, "Programmer");
    await widgetOf(page, "Selection").getByRole("listbox", { name: "Fixtures", exact: true }).getByRole("option", { name: "LED Matrix line 1", exact: true }).click();
    await afterEngine(lit, "the pixels are dark before the press").toEqual([]);
    await page.getByRole("button", { name: "Expand FX" }).click();
    await widgetOf(page, "FX").getByRole("button", { name: "Rainbow", exact: true }).click();
    await clock.advance(2 * (await framePeriod(ENGINE)));
    await afterEngine(async () => (await lit()).length, "the pixels show the FX").toBeGreaterThan(40);

    // An FX with no name from the operator has the name of what it draws, also when another screen gave it to the stage.
    const screens = widgetOf(page, "Screens");
    const preview = widgetOf(page, "FX preview");
    const named = preview.locator('[data-goal="name"]');
    const tile = (name: string) => widgetOf(page, "FX library").getByRole("button", { name, exact: true }).first();
    await screens.getByRole("button", { name: "FX", exact: true }).click();
    await tile("Sound trace").click();
    await expect(named).toHaveText("Sound trace");
    await screens.getByRole("button", { name: "Programmer", exact: true }).click();
    await widgetOf(page, "FX").getByRole("button", { name: "Rainbow", exact: true }).click();
    await screens.getByRole("button", { name: "FX", exact: true }).click();
    await expect(widgetOf(page, "Layers").getByRole("option")).toHaveText([/Rainbow/]);
    await expect(named).toHaveText("Rainbow");
    await tile("Aurora").click();
    await expect(named).toHaveText("Aurora");

    // A head with a colour wheel: when the FX asks for more turns than the wheel makes, FX channels says so.
    const at = { universe: 1, address: 401 };
    expect(await send(ENGINE, { Patch: { name: "Intimidator", maker: "Chauvet", model: "Intimidator Spot 255 IRC", mode: "8 Channel", at } })).toHaveProperty("Patched");
    await screens.getByRole("button", { name: "Programmer", exact: true }).click();
    await widgetOf(page, "Selection").getByRole("listbox", { name: "Fixtures", exact: true }).getByRole("option", { name: "Intimidator", exact: true }).click();
    await widgetOf(page, "FX").getByRole("button", { name: "Rainbow", exact: true }).click();
    // 1 beat for a cycle goes through the slots of the wheel faster than 2 in each second
    await widgetOf(page, "FX").getByRole("radio", { name: "1", exact: true }).click();
    await screens.getByRole("button", { name: "FX", exact: true }).click();
    const slower = widgetOf(page, "FX channels").getByText("Colour wheel: slower than the FX");
    await afterEngine(async () => {
      await clock.advance(100);
      return slower.count();
    }, "FX channels says that the wheel is slower than the FX").toBe(1);
    await page.screenshot({ path: "harness/out/ui/t354-wheel.png" });
  });
});
