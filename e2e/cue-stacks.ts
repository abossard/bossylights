// The steps of the operator with the cue stacks of the desk, for the workflow of the show file (`workflows/show-file.spec.ts`) and for the real app (`shell.spec.ts`).
import { expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Command } from "../ui/src/engine-api.ts";
import { send } from "./api";
import { barOf, type Layout, programmerOf, showFader, useLayout } from "./layout";
import { afterFile } from "./settled";

/** One setting of an FX of a cue, as the hand changes it (INTENT-ONLY). */
type FxChange = Extract<Command, { SetFx: unknown }>["SetFx"]["change"];

/** Gives the FX `at` of a cue these settings, one after the other, with commands. */
export async function changeFx(engine: string, fx: { stack: number; cue: number; at: number }, ...changes: FxChange[]) {
  for (const change of changes) expect(await send(engine, { SetFx: { ...fx, change } }), JSON.stringify(change)).toBe("Accepted");
}

/** Adds an FX of `group` to a cue with a command, and gives it these settings: `at` is its number, the next one of the cue. */
export async function addFxOf(engine: string, group: string, fx: { stack: number; cue: number; at: number }, ...changes: FxChange[]) {
  expect(await send(engine, { AddFx: { stack: fx.stack, cue: fx.cue, group } }), `FX ${fx.at} of Cue ${fx.cue}`).toBe("Accepted");
  await changeFx(engine, fx, ...changes);
}

const region = (page: Page) => page.getByRole("region", { name: "Execute", exact: true });

/** The grid of Execute. */
export const execute = (page: Page) => region(page).getByRole("grid");

/** The button of Cue stack `id` in Execute. */
export const stack = (page: Page, id: number) => execute(page).getByRole("button", { name: new RegExp(`^Cue stack ${id}\\b`) });

/** The tabs of the pages of Execute. */
const tabs = (page: Page) => region(page).getByRole("tablist", { name: "Page", exact: true });

/** Shows the page `name` of Execute. */
export async function showTab(page: Page, name: string) {
  const tab = tabs(page).getByRole("tab", { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** Adds Page 2 to Execute: it shows. Then the desk shows the layout Stage. */
export async function showStagePage2(page: Page) {
  await useLayout(page, "Show");
  await region(page).getByRole("button", { name: "Add page", exact: true }).click();
  await useLayout(page, "Stage");
  await expectPlace(page, "Stage", "Page 2");
}

/** The desk shows the layout `layout` and the page `name` of Execute. */
export async function expectPlace(page: Page, layout: Layout, name: string) {
  await expect(barOf(page).getByRole("group", { name: "Layouts", exact: true }).locator('[aria-pressed="true"]')).toHaveText(layout);
  await expect(tabs(page).locator('[aria-selected="true"]')).toHaveText(name);
}

/** The cue stacks that play, in Running. */
export const playing = (page: Page) => page.getByRole("region", { name: "Running", exact: true }).getByRole("listitem");

/** The button with the names of the cue stacks that played before the engine ended. */
export const playAgain = (page: Page) => page.getByRole("button", { name: /^Play again/ });

/** Moves a fader to `percent`: End, then PageDown in steps of 10. Each step waits for the value that the engine holds. */
export async function faderTo(fader: Locator, percent: number) {
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", "100");
  for (let at = 90; at >= percent; at -= 10) {
    await fader.press("PageDown");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
}

/** Sets the fader `name` of `fixture` in the programmer. */
async function program(page: Page, fixture: string, percent: number, name = "Intensity") {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const button = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await showFader(page, name);
  await faderTo(programmer.getByRole("slider", { name, exact: true }), percent);
  return programmer;
}

/** Records the intensity of `fixture` as the new Cue stack `id`. It starts, and the show file `file` holds it. */
export async function record(page: Page, file: string, fixture: string, percent: number, id: number) {
  const programmer = await program(page, fixture, percent);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(stack(page, id)).toHaveAttribute("aria-pressed", "true");
  await afterFile(file, () => readFileSync(file, "utf8")).toContain(`"Cue stack ${id}"`);
}

/** Opens the options of Cue stack `id` with its `control`, its button or its fader, makes a change there, and closes them. The cue stack does not start or stop. */
export async function inOptions(page: Page, id: number, change: (options: Locator) => Promise<void>, control = stack(page, id)) {
  await useLayout(page, "Show");
  const tool = region(page).getByRole("button", { name: "Cue stack options", exact: true });
  await tool.click();
  await control.click();
  await change(page.getByRole("region", { name: `Options of Cue stack ${id}`, exact: true }));
  await tool.click();
  await expect(tool).toHaveAttribute("aria-pressed", "false");
}

/** Records the values of the programmer as Cue `cue` of Cue stack `id`, in its options. */
const recordNext = (page: Page, id: number, cue: number) =>
  inOptions(page, id, async (options) => {
    await options.getByRole("button", { name: `Record Cue ${cue}`, exact: true }).click();
    await expect(options.getByRole("group", { name: `Cue ${cue}`, exact: true })).toHaveCount(1);
  });

/** Records the intensity of `fixture` as Cue 2 of Cue stack `id`, in its options. */
export async function recordCue2(page: Page, fixture: string, percent: number, id: number) {
  await program(page, fixture, percent);
  await recordNext(page, id, 2);
}

/** The colour of a cue of `recordBeatChase`: one fader at 100%, or "Dark" with Red at 0%. */
export type ChaseColour = "Red" | "Green" | "Blue" | "Dark";

/**
 * Records the new Cue stack `id`, a chase of `fixture` with a cue for each of `colours`, which counts beats: the Fade in of the cues are equal and have no Hold between them, so all cues together take 1 beat.
 * The light of the chase shows the tempo in each frame. The cue stack does not run after it.
 */
export async function recordBeatChase(page: Page, fixture: string, id: number, colours: ChaseColour[]) {
  for (const [at, colour] of colours.entries()) {
    const programmer = await program(page, fixture, colour === "Dark" ? 0 : 100, colour === "Dark" ? "Red" : colour);
    if (at > 0) await recordNext(page, id, at + 1);
    else {
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await toggle(page, id, false);
    }
  }
  await inOptions(page, id, async (options) => {
    const beats = options.getByRole("radiogroup", { name: "Time unit", exact: true }).getByRole("radio", { name: "Beats", exact: true });
    await beats.click();
    await expect(beats).toHaveAttribute("aria-checked", "true");
    for (const cue of colours.keys())
      for (const [label, value] of [["Fade in", 1 / colours.length], ["Hold", 0]] as const) {
        const field = options.getByRole("group", { name: `Cue ${cue + 1}`, exact: true }).getByLabel(label, { exact: true });
        await field.fill(String(value));
        await field.press("Enter");
        await expect(field).toHaveValue(String(value));
      }
  });
}

/** Presses the button of Cue stack `id`: it starts, or it stops. */
export async function toggle(page: Page, id: number, on: boolean) {
  await useLayout(page, "Show");
  const button = stack(page, id);
  await expect(button).toHaveAttribute("aria-pressed", String(!on));
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(on));
}
