import type { Page } from "@playwright/test";
import { request, send } from "../api";
import { actionOf, openDesk, widgetOf } from "../desk";
import { plugAgain, test, USB_GONE } from "../devices";
import { expect } from "../engine";
import { settled } from "../settled";

// The layout Engine and Doctor in the new window. The operator unplugs the DMX USB Pro of the garage rig: the Engine map, Doctor and the dock show the same fault in the same colour, and 1 press goes to the output.
// Cue stacks and values do not matter here: the Mover is at full so that its output has light to lose.
const MOVER = 1;
const SPAN_MS = 2000;
const DANGER = "rgb(255, 74, 61)";

const partOf = (page: Page, name: string) => widgetOf(page, "Engine map").getByRole("button", { name: new RegExp(`^${name}: `) });
const rigOf = (page: Page) => widgetOf(page, "State of the rig").getByRole("button");
const doctorOf = (page: Page) => page.getByRole("region", { name: "Doctor", exact: true });

test("Engine: the operator sees the time of a press and the load, and an output that is gone has 1 colour in the Engine map, in Doctor and in the dock, until it is back", { tag: ["@ENGINE-VIEW"] }, async ({ page, engine: ENGINE, clock, adapters, devices }) => {
  await openDesk(page, ENGINE, "Show");
  await page.keyboard.press("Meta+8");
  const map = widgetOf(page, "Engine map");
  await expect(map).toHaveCount(1);
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  await clock.advance(SPAN_MS);
  await settled(page);
  await expect(partOf(page, "Devices")).toHaveAttribute("data-lamp", "ok");

  // A press of the operator: its way has the time of each step.
  await widgetOf(page, "Blackout").getByRole("button").click();
  await expect(rigOf(page)).toContainText("Blackout is on");
  await rigOf(page).click();
  await doctorOf(page).getByRole("button", { name: "End Blackout", exact: true }).click();
  await clock.advance(SPAN_MS);
  await expect(map.getByRole("group", { name: "Last press" }).getByRole("listitem")).toHaveText([/^Read.*s$/, /^Wait for the next frame.*s$/, /^Engine frame.*s$/, /^Wait for the output.*s$/, /^DMX cable.*s$/]);
  await expect(widgetOf(page, "Session log").getByRole("row").nth(1)).toContainText("by the window");

  // Each summary of the load that the engine has for the outputs shows in the details.
  const details = widgetOf(page, "Engine details");
  await partOf(page, "Devices").click();
  const { Load } = (await request(ENGINE, "Load")) as unknown as { Load: { outputs: { lateness: unknown; press: unknown }[] } };
  const times = Load.outputs.flatMap(({ lateness, press }) => [lateness, press]).filter((each) => each !== null);
  await expect(details.getByRole("table", { name: "Load", exact: true }).getByRole("row")).toHaveCount(times.length + 1);

  await devices.usb.unplug();
  await clock.advance(SPAN_MS, USB_GONE);
  await expect(partOf(page, "Devices")).toHaveAttribute("data-lamp", "danger");
  await expect(partOf(page, "Devices")).toHaveCSS("background-color", DANGER);
  await expect(rigOf(page)).toContainText("DMX USB Pro");
  await expect(rigOf(page).locator(".k-lamp")).toHaveCSS("background-color", DANGER);
  await rigOf(page).click();
  const fault = doctorOf(page).getByRole("listitem").filter({ hasText: "DMX USB Pro" });
  await expect(fault).toHaveAttribute("data-lamp", "danger");
  await expect(fault).toContainText("Mover");
  await fault.getByRole("button", { name: "Show the output", exact: true }).click();
  await expect(doctorOf(page)).toHaveCount(0);
  await expect(widgetOf(page, "Connections").getByRole("option", { name: "DMX USB Pro", exact: true })).toHaveAttribute("aria-selected", "true");

  await plugAgain({ adapters });
  await clock.advance(SPAN_MS);
  await page.keyboard.press("Meta+8");
  await expect(partOf(page, "Devices")).toHaveAttribute("data-lamp", "ok");
  await expect(widgetOf(page, "Session log")).toContainText("Solved: DMX USB Pro: not connected");
  await expect(actionOf(page, "Show the fault")).toHaveAttribute("aria-disabled", "true");
});
