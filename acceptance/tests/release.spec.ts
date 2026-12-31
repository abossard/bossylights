// R4
import { test } from "../kit";
import { atOnce, release as releaseValues, set } from "./steps";
import { release } from "./tables";

for (const row of release) {
  test(`release: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    for (const [fixture, typed] of row.set) await set(desk, fixture, typed);
    await atOnce(dmx, row.before);
    await releaseValues(desk);
    await atOnce(dmx, { "1/6": 0, "1/14": 0, "1/27": 0 });
  });
}
