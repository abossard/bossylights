// R7
import { test } from "../kit";
import { atOnce, cell, store } from "./steps";
import { hold } from "./tables";

for (const row of hold) {
  test(`hold: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    const controller = await desk.plug("APC mini mk2", true);
    await store(desk, 1, "Mover", "100");
    // A new button is Hybrid: a tap latches it. So he sets the button to Flash first.
    await cell(desk, 1).press({ button: "right" });
    await desk.widget("Button settings").find("combobox", /^Press/).press();
    await desk.find("option", "Flash").press();
    const pad = controller.pad(1, 8);
    await pad.down();
    await atOnce(dmx, { "1/6": 255, "1/14": 255 });
    await desk.wait(row.seconds);
    await pad.up();
    await atOnce(dmx, { "1/6": 0, "1/14": 0 });
  });
}
