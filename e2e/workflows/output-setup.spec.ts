import { expect, test } from "@playwright/test";
import { createSocket } from "node:dgram";
import { send, sent } from "../api";
import { ENGINE } from "../ports";

// W1a (Q51): the operator adds a DDP output in the UI on universe 1. Its debug mode (Q50) shows each channel at 0.
test("add a DDP output on universe 1: the output list shows it and its debug mode sends each channel at 0", { tag: ["@OUT-DDP"] }, async ({ page }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  let output: number | undefined;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The Patch also has a Universe field (W1b): find the fields next to "Add output".
    const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
    await addOutput.getByRole("radio", { name: "DDP" }).click();
    await addOutput.getByLabel("IP address", { exact: true }).fill(to);
    await addOutput.getByLabel("Universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await expect(line).toHaveCount(1);

    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.locator('[data-testid^="debug-"]');
    await expect(debug).toHaveCount(1);
    output = Number((await debug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(output) && output >= 1).toBe(true);

    // The debug mode of the output: the bytes that it sends start at address 1 of universe 1, and each one is 0.
    // Poll: another test file can hold a channel of universe 1 for a short time.
    await expect
      .poll(async () => {
        const { first, bytes } = await sent(ENGINE, output!);
        return { first, full: bytes.length >= 512, lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, lit: 0 });
    await expect(debug.locator("[data-channel]")).toHaveCount(0);
  } finally {
    if (output !== undefined) await send(ENGINE, { RemoveOutput: { output } });
    udp.close();
  }
});
