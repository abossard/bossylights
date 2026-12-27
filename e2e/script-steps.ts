// What the script "Steps" (`e2e/fx-scripts/steps.js`) draws with the colours and the settings of a new FX. No value comes from the engine.
import { expect, type Page } from "@playwright/test";
import { openTempo, tempoControlsOf, useLayout } from "./layout";

/** The steps of the script "Steps", 1 for each beat. Then it starts again. */
export const STEPS = 8;

/** The values of the cell in the column `x` and the row `y`, each from 0: red, green, blue, and white where the light has it. */
export type Paint = (x: number, y: number) => number[];

/** Red, green and blue that the script "Steps" draws in its step `step`. */
export const steps = (step: number): Paint => (x, y) => {
  const high = 56 + 2 * ((x + 5 * y + 11 * step) % 100);
  const low = 2 * ((x + 3 * y + 7 * step) % 20);
  return [0, 1, 2].map((part) => (part === (y + step) % 3 ? high : low));
};

/** The same picture on lights with a white: the white takes the part that red, green and blue have together. */
export const stepsRgbw = (step: number): Paint => (x, y) => {
  const cell = steps(step)(x, y);
  const white = Math.min(...cell);
  return [...cell.map((value) => value - white), white];
};

/** Sets the tempo of the desk. At 120 a beat is 500 ms. */
export async function setTempo(page: Page, bpm = 120) {
  await useLayout(page, "Show");
  await openTempo(page);
  const tempo = tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true });
  await tempo.fill(String(bpm));
  await tempo.press("Enter");
  await expect(tempo).toHaveValue(String(bpm));
}
