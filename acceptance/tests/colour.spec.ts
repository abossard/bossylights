// R3
import { test } from "../kit";
import { atOnce } from "./steps";
import { colour } from "./tables";

for (const row of colour) {
  test(`colour: ${row.name}`, {}, async ({ desk, dmx }) => {
    await desk.layout("Patch");
    await desk.widget("Fixture library").find("option", "Pixel panel").press();
    await desk.find("button", /^Add\b/).press();
    await desk.layout("Programmer");
    // The group has the same name. So take the card in the list of fixtures.
    await desk.widget("Selection").find("listbox", "Fixtures").find("option", /^Pixel panel/).press();
    await desk.find("button", "Add 10 colours").press();
    await desk.widget("Palettes").find("button", row.name).press();
    await atOnce(dmx, row.levels);
  });
}
