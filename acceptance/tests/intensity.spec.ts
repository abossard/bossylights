// R2
import { test } from "../kit";
import { atOnce, set } from "./steps";
import { intensity } from "./tables";

for (const row of intensity) {
  test(`intensity: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    for (const typed of row.typed) await set(desk, row.fixture, typed, row.and);
    await atOnce(dmx, row.levels);
  });
}
