// R8
import { test } from "../kit";
import { atOnce, cell, set, stopAll as clickStopAll, store } from "./steps";
import { stopAll } from "./tables";

for (const row of stopAll) {
  test(`stop all: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    await store(desk, 1, "Mover", "60");
    await store(desk, 2, "UV wash", "100");
    await cell(desk, 1).press();
    await cell(desk, 2).press();
    await atOnce(dmx, { "1/6": 153, "1/27": 255 });
    if (row.typed) {
      await set(desk, "UV wash", row.typed);
      await desk.layout("Show");
    }
    if (row.by === "key") await desk.key("Meta+.");
    else await clickStopAll(desk);
    await atOnce(dmx, row.levels);
  });
}
