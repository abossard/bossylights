// R10
import { test } from "../kit";
import { atOnce, grandMaster, set } from "./steps";
import { master } from "./tables";

for (const row of master) {
  test(`grand master: ${row.name}`, { show: "Garage" }, async ({ desk, dmx }) => {
    const controller = await desk.plug("APC mini mk2", true);
    await set(desk, "Mover", "100");
    await set(desk, "UV wash", "50");
    await grandMaster(controller, ...row.master);
    await atOnce(dmx, row.levels);
  });
}
