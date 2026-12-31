// The steps of the operator. The names are the names on the screen of the desk.
import type { Controller, Desk, Dmx, Levels } from "../kit";

export const atOnce = (dmx: Dmx, levels: Levels) => dmx.reaches(levels, { within: 0.1, tolerance: 1 });

/** The card of a fixture. Its name starts with the fixture name, then "No.". */
export const fixtureCard = (desk: Desk, name: string) => desk.widget("Selection").find("option", name);

export async function set(desk: Desk, fixture: string, typed: string, and?: string) {
  await desk.layout("Programmer");
  await fixtureCard(desk, fixture).press();
  if (and) await fixtureCard(desk, and).press({ keys: ["Shift"] });
  // The value field of the line of actions takes "50" and also "20 to 80".
  await desk.find("textbox", "Type a value").type(typed);
  await desk.key("Enter");
}

export const release = (desk: Desk) => desk.find("button", "Release").press();
export const stopAll = (desk: Desk) => desk.find("button", "Stop all").press();
/** Fader 9 of the APC mini is the Grand Master of the desk. It starts at the top, where the Grand Master is. The desk gets each position alone. */
export async function grandMaster(controller: Controller, ...percents: string[]) {
  await controller.fader(9, 127);
  for (const percent of percents) await controller.fader(9, Math.round((Number(percent) * 127) / 100));
}

/** The button of the cue stack that he stored in this column of row 8. It is also pad (column, 8). */
export const cell = (desk: Desk, column: number) => desk.widget("Page").find("option", `Look ${column}`);

/** Records each level as 1 cue of a new cue stack in this column. The record empties the Programmer. Then he stops it. */
export async function store(desk: Desk, column: number, fixture: string, ...percents: string[]) {
  for (const [cue, percent] of percents.entries()) {
    await set(desk, fixture, percent);
    await desk.layout("Show");
    await desk.key("r");
    if (cue === 0) {
      await desk.widget("Page").find("textbox", "Name of the new cue").type(`Look ${column}`);
      await desk.widget("Page").find("option", `Free cell, column ${column}, row 8`).press();
    } else await cell(desk, column).press();
  }
  await stopAll(desk);
}
