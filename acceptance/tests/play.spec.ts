// R5
import { test } from "../kit";
import { atOnce, cell, store } from "./steps";
import { play } from "./tables";

for (const row of play) {
  test(`play: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    const controller = row.by === "pad" ? await desk.plug("APC mini mk2", true) : undefined;
    await store(desk, 1, "Mover", "60");
    await desk.layout(row.layout);
    for (let press = 0; press < row.presses; press++) {
      if (controller) await controller.pad(1, 8).tap();
      else await cell(desk, 1).press();
    }
    // Dark is true before the pad too. So dark must stay for a while.
    if (row.layout === "Programmer") await dmx.keeps(row.levels, 0.5, 1);
    else await atOnce(dmx, row.levels);
  });
}
