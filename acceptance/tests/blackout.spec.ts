// R9
import { test } from "../kit";
import { atOnce, cell, set, store } from "./steps";
import { blackout } from "./tables";

for (const row of blackout) {
  test(`blackout: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    const controller = row.by === "pad" ? await desk.plug("APC mini mk2", true) : undefined;
    if (row.source === "programmer") await set(desk, "Mover", "100");
    else {
      await store(desk, 1, "Mover", "100");
      await cell(desk, 1).press();
    }
    await atOnce(dmx, { "1/6": 255, "1/14": 255 });
    for (let press = 0; press < row.presses; press++) {
      // On the APC mini, Blackout is button 8 below the pads (review 5, B8).
      if (controller) await controller.button("below", 8).tap();
      else if (row.by === "key") await desk.key("Meta+b");
      else await desk.find("button", "Blackout").press();
    }
    await atOnce(dmx, row.levels);
  });
}
