// R11
import { test } from "../kit";
import { atOnce, cell, store } from "./steps";
import { keep } from "./tables";

for (const row of keep) {
  test(`keep: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    await store(desk, 1, "Mover", "60");
    await desk.reopen();
    await desk.layout("Show");
    if (row.start) await cell(desk, 1).press();
    else await cell(desk, 1).count(1);
    await dmx.keeps(row.levels, 1, 1);
  });
}
