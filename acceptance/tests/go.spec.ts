// R6
import { test } from "../kit";
import { atOnce, cell, store } from "./steps";
import { go } from "./tables";

for (const row of go) {
  test(`go: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    await store(desk, 1, "Mover", "20", "60", "100");
    await cell(desk, 1).press();
    await atOnce(dmx, { "1/6": 51, "1/14": 51 });
    await desk.key(...row.keys);
    await atOnce(dmx, row.levels);
  });
}
