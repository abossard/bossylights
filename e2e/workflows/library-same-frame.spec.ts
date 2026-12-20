import { connect, framePeriod, query, sent } from "../api";
import { expect, test } from "../engine";
import { useLayout } from "../layout";
import { afterEngine } from "../settled";

// LIBRARY-SAME-FRAME (FR10 monitoring, DP10.1 decoder, DP2 rig library): every client sees the same library in the same frame.
// The Rust test `every_client_sees_the_same_library_in_the_same_frame` has no UI path: it reads the pictures that the engine sends on the wire. Its checks are in `crates/engine-server/tests/library.rs`.
// The gate runs them with the test. The engine of the test starts with `--clock virtual`, so its engine time stands still until a command or an advance.
// The second picture of a frame stays. The operator finds a DDP device and a fixture type while the engine time stands still, patches the dimmer from the library, and sets its Intensity to 100%.
// Two clients that ask the engine see the same frame and the same library, and the debug mode of the output shows the exact DMX values.

const DIMMER = { maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };
const ADDRESS = 24;

test(
  "every client sees the same library in the same frame: the operator finds a device and a fixture type while the engine time stands still, patches the dimmer from the library and sees 255 at 1/24",
  { tag: ["@LIBRARY-SAME-FRAME", "@LIBRARY-FIXED-NUMBERS"] },
  async ({ page, engine: ENGINE, network, clock }) => {
    // 2 clients that ask the engine see the same frame and the same library. The engine has read its library, and no engine frame ran for the 2 questions.
    const desk = await connect(ENGINE);
    try {
      const [first, second] = [await query(ENGINE), await query(desk)];
      expect(first.library, "the engine has read its library").toEqual({ Read: expect.objectContaining({ read: expect.any(Number), failed: expect.any(Number) }) });
      expect(second.state.frame).toBe(first.state.frame);
      expect(second.library).toEqual(first.library);

      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");

      // A DDP device on the network: the operator finds it in Outputs while the engine time stands still. The picture of the same frame has the new find.
      await useLayout(page, "Outputs");
      const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
      const stoodAt = (await query(ENGINE)).state.frame;
      const device = await network.plug("Strip");
      const found = addOutput.getByRole("radio", { name: `DDP ${device.address}`, exact: true });
      await expect(found).toHaveCount(1);
      expect((await query(ENGINE)).state.frame, "the device reached the UI in the same frame").toBe(stoodAt);

      // The operator adds the output on universe 1 and turns on its debug mode.
      await found.click();
      await expect(addOutput.getByLabel("IP address", { exact: true })).toHaveValue(device.address);
      await addOutput.getByLabel("First universe", { exact: true }).fill("1");
      await addOutput.getByRole("button", { name: "Add output" }).click();
      const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device.address}` });
      await expect(line).toHaveCount(1);
      await line.getByRole("button", { name: "Debug" }).click();
      const debug = line.locator('[data-testid^="debug-"]');
      await expect(debug).toHaveCount(1);
      const output = Number((await debug.getAttribute("data-testid"))?.slice("debug-".length));
      expect(Number.isInteger(output) && output >= 1).toBe(true);

      /** The DMX values that the output sends on universe 1: the rest value of the Mover at 1/21, the dimmer at 1/24, and the count of channels that are not 0. */
      const universe1 = async () => {
        const { first, bytes } = await sent(ENGINE, output);
        return { first, full: bytes.length >= 512, at21: bytes[20], at24: bytes[ADDRESS - 1], lit: bytes.filter((value) => value !== 0).length };
      };
      // The garage rig at rest: 5 at 1/21 and 0 on each other channel.
      await clock.advance(await framePeriod(ENGINE));
      await afterEngine(universe1).toEqual({ first: 1, full: true, at21: 5, at24: 0, lit: 1 });

      // The operator finds the dimmer in the fixture library while the engine time stands still, and patches it at universe 1, address 24 in its mode with one channel.
      await useLayout(page, "Patch");
      const patch = page.getByRole("region", { name: "Patch" });
      const standing = (await query(ENGINE)).state.frame;
      await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
      const option = patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` });
      await expect(option).toHaveCount(1);
      expect((await query(ENGINE)).state.frame, "the fixture type reached the UI in the same frame").toBe(standing);
      await option.click();
      await patch.getByRole("radio", { name: DIMMER.mode }).click();
      await patch.getByLabel("Universe", { exact: true }).fill("1");
      await patch.getByLabel("Address", { exact: true }).fill(String(ADDRESS));
      await patch.getByRole("button", { name: "Add fixture" }).click();
      await expect(patch.getByRole("listitem").filter({ hasText: DIMMER.model })).toHaveCount(1);
      const patched = (await query(ENGINE)).patch.filter((entry) => entry.maker === DIMMER.maker && entry.model === DIMMER.model);
      expect(patched.map(({ mode, universe, address }) => ({ mode, universe, address }))).toEqual([{ mode: DIMMER.mode, universe: 1, address: ADDRESS }]);

      // The operator selects the dimmer in the programmer and sets its Intensity to 100%.
      await useLayout(page, "Programmer");
      const programmer = page.getByRole("region", { name: "Programmer" });
      await programmer.getByRole("button", { name: patched[0].name, exact: true }).click();
      const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
      await intensity.focus();
      await intensity.press("End");
      await expect(intensity).toHaveAttribute("aria-valuenow", "100");
      await clock.advance(await framePeriod(ENGINE));

      // The debug mode of the output: 255 at 1/24, the Mover at rest with 5 at 1/21, and 0 on each other channel.
      await useLayout(page, "Outputs");
      await afterEngine(universe1).toEqual({ first: 1, full: true, at21: 5, at24: 255, lit: 2 });
      await expect(debug.locator("[data-channel]")).toHaveCount(2);
      await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");
      await expect(debug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

      // The engine time moved on. The 2 clients still see one frame and one library, and the library is the one of the start.
      const [later, again] = [await query(ENGINE), await query(desk)];
      expect(again.state.frame).toBe(later.state.frame);
      expect(again.library).toEqual(later.library);
      expect(later.library).toEqual(first.library);
    } finally {
      desk.close();
    }
  },
);
