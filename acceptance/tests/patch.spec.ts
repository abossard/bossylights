// R1
import { test } from "../kit";
import { atOnce } from "./steps";
import { patch } from "./tables";

for (const row of patch) {
  test(`patch: ${row.name}`, {}, async ({ desk, dmx }) => {
    await desk.layout("Patch");
    for (const address of row.add) {
      // A dimmer with a 1 channel mode: 1 fixture is 1 address.
      await desk.widget("Fixture library").find("searchbox", "Search the library").type("dimmer");
      await desk.widget("Fixture library").find("option", "Proel Analogue Dimmer 6Ch").press();
      await desk.widget("Fixture details").find("radio", "1Ch Group Mode (1)").press();
      await desk.widget("Fixture details").find("textbox", "Address").type(`1/${address}`);
      await desk.find("button", "Add").press();
    }
    await desk.layout("Programmer");
    const fixtures = desk.widget("Selection").find("listbox", "Fixtures").find("option", /Dimmer/);
    await fixtures.count(row.fixtures);
    if (row.fixtures > 0) {
      // "All" also takes a second fixture that must not be there.
      await desk.widget("Selection").find("option", /^All\b/).press();
      await desk.find("textbox", "Type a value").type("100");
      await desk.key("Enter");
    }
    await atOnce(dmx, row.levels);
  });
}
