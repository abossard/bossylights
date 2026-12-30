import { framePeriod, query, send } from "../api";
import { litAt } from "../delta";
import { actionOf, openDesk, widgetOf } from "../desk";
import { expect, test } from "../engine";
import { afterEngine } from "../settled";

test.use({ ownFxScripts: "e2e/fx-scripts" });

const OUTPUT = 12;
/** "LED Matrix line 1" of the garage rig: 80 pixels with red, green, blue and white, from 2/1. */
const LINE = 6;

// By hand from e2e/fx-scripts/steps.js: in step 0 the row 0 has the first colour. In the column x its high value is 56 + 2x and its low value is 2 (x % 20).
// The white of the strip takes the low value, and the first colour has the rest.
// Column 0: high 56, low 0. Column 1: high 58, low 2. Column 79: high 214, low 38.
/** The first pixels from the left, with the first colour on its channel: 1 is red and 2 is green. */
const FROM_LEFT = { green0: 56, white0: 0, green1: 56, white1: 2 };
/** After Turn 180° the first pixel has the column 79. */
const TURNED = { green0: 176, white0: 38 };

test("the layout FX: the operator finds a script, sees it on a group before it is on the stage, changes its colour and its turn, plays it, adds a layer and takes it away", async ({ page, engine: ENGINE, network, clock }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [2], rate: null } })).toBe("Accepted");
  expect(await send(ENGINE, { SetGroup: { name: "Line", members: [{ Fixture: { fixture: LINE } }] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetGroup: { name: "Lines", members: [{ Fixture: { fixture: LINE } }, { Fixture: { fixture: LINE + 1 } }] } })).toBe("Accepted");
  const frame = async () => clock.advance(2 * (await framePeriod(ENGINE)));
  const lit = async () => (await litAt(ENGINE, OUTPUT, [2])).lit;
  const fxOf = async () => (await query(ENGINE)).cues.flatMap((row) => ("cue" in row ? (row.cue.fx ?? []) : []));

  await openDesk(page, ENGINE);
  await widgetOf(page, "Layouts").getByRole("button", { name: "FX", exact: true }).click();
  const library = widgetOf(page, "FX library");
  const preview = widgetOf(page, "FX preview");
  const settings = widgetOf(page, "FX settings");
  const layers = widgetOf(page, "Layers").getByRole("option");

  // Each script has a film, also a script of the operator.
  const steps = library.getByRole("button", { name: "Steps", exact: true });
  await library.getByRole("button", { name: "Audio Fire", exact: true }).scrollIntoViewIfNeeded();
  await expect(library.getByRole("button", { name: "Audio Fire", exact: true }).locator("[data-drawn]")).toHaveCount(1);
  await library.getByRole("searchbox", { name: "Search" }).fill("steps");
  await expect(library.getByRole("button", { name: "Audio Fire", exact: true })).toHaveCount(0);
  await library.getByRole("radio", { name: "With music", exact: true }).click();
  await expect(steps).toHaveCount(0);
  await library.getByRole("radio", { name: "Without music", exact: true }).click();

  // The press puts it into a new cue stack. The preview shows it, and the output stays dark.
  await steps.click();
  await expect(layers).toHaveCount(1);
  await expect.poll(fxOf).toMatchObject([{ group: "Line", kind: { Script: { file: "steps.js" } } }]);
  /** The brightest part of the picture of the preview. */
  const brightest = () => preview.getByRole("img", { name: "Picture of the FX" }).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    return data.reduce((most, value, at) => (at % 4 === 3 ? most : Math.max(most, value)), 0);
  });
  await frame();
  await afterEngine(brightest, "the preview shows the light of the FX").toBeGreaterThan(150);
  await afterEngine(lit, "the output is dark while the cue does not play").toEqual({});

  await settings.getByRole("button", { name: "Colour 1", exact: true }).click();
  await settings.getByRole("button", { name: "Green", exact: true }).first().click();
  await expect.poll(async () => (await fxOf())[0]).toMatchObject({ kind: { Script: { colours: [{ red: 0, green: 100, blue: 0 }, {}, {}, {}, {}] } } });

  await actionOf(page, "On stage").click();
  await expect(actionOf(page, "On stage")).toHaveAttribute("aria-pressed", "true");
  await frame();
  await afterEngine(lit, "the FX is on the stage in green").toMatchObject({ "2/2": FROM_LEFT.green0, "2/6": FROM_LEFT.green1, "2/8": FROM_LEFT.white1 });

  await settings.getByRole("radio", { name: "180°", exact: true }).click();
  await expect.poll(async () => (await fxOf())[0]).toMatchObject({ kind: { Script: { turn: "Half" } } });
  await frame();
  await afterEngine(lit, "the picture is turned").toMatchObject({ "2/2": TURNED.green0, "2/4": TURNED.white0 });

  // A new layer hides the script, and without it the script shows again.
  await actionOf(page, "Add layer").click();
  await library.getByRole("searchbox", { name: "Search" }).fill("one");
  await library.getByRole("button", { name: "One colour", exact: true }).click();
  await expect(layers).toHaveCount(2);
  await actionOf(page, "Remove layer").click();
  await expect(layers).toHaveCount(1);
  expect(await fxOf()).toMatchObject([{ kind: { Script: { file: "steps.js", turn: "Half" } } }]);

  // The FX runs over another group with the same settings, and the group gets 2 rows.
  await preview.getByRole("combobox", { name: "For" }).click();
  await preview.getByRole("option", { name: "Lines", exact: true }).click();
  await expect.poll(fxOf).toMatchObject([{ group: "Lines", kind: { Script: { file: "steps.js", turn: "Half", colours: [{ red: 0, green: 100, blue: 0 }, {}, {}, {}, {}] } } }]);
  await preview.getByRole("button", { name: "Arrange", exact: true }).click();
  const rows = preview.getByLabel("Rows", { exact: true });
  await rows.fill("2");
  await rows.press("Enter");
  await expect.poll(async () => (await query(ENGINE)).groups.find(({ name }) => name === "Lines")?.grid).toEqual({ columns: 1, rows: 2, cells: [[1, 1], [1, 2]] });

  await actionOf(page, "On stage").click();
  await expect(actionOf(page, "On stage")).toHaveAttribute("aria-pressed", "false");
  await frame();
  await afterEngine(lit, "the output is dark after the stop").toEqual({});
});
