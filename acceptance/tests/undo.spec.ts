// R12
import { test } from "../kit";
import { atOnce, grandMaster, set } from "./steps";
import { undo } from "./tables";

for (const row of undo) {
  test(`undo: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    const controller = await desk.plug("APC mini mk2", true);
    await set(desk, "Mover", "100");
    await grandMaster(controller, "50");
    await atOnce(dmx, { "1/6": 128, "1/14": 128 });
    await desk.key(...row.keys);
    await atOnce(dmx, row.levels);
  });
}
