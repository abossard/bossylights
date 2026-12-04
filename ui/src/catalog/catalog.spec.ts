import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { SITUATIONS, type SituationId } from "../controls/situations.ts";
import { PRIMITIVES } from "../controls/spec.ts";
import { CONTROLS } from "../controls/table.ts";
import { withReview } from "./reviews-file.mjs";

// The headless run of the catalog: every page mounts, and a gesture shows the command it sends.
// It checks what is sent, never how fast.

// A page opens with its fonts in: no measure takes the fallback's (#377).
const test = base.extend({
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      const response = await goto(url, options);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return response;
    };
    await use(page);
  },
});

/** Every request a page makes that leaves the catalog's own origin (#377). */
const offOrigin = (page: Page, origin: string | undefined) => {
  const urls: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith(`${origin}/`) && !url.startsWith("data:")) urls.push(url);
  });
  return urls;
};

const frame = (page: Page, key: string) => page.locator(`[data-frame="${key}"]`);
const sent = (page: Page, key: string) => frame(page, key).locator("[data-sent]");

test("the index lists every control and the search narrows it", { tag: "@r-catalog" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("[data-link]")).toHaveCount(CONTROLS.length);
  await page.getByLabel("Search").fill("blackout");
  await expect(page.locator("[data-link]")).toHaveCount(1);
  await expect(page.locator("[data-count]")).toHaveText(`1 of ${CONTROLS.length} controls`);
  await page.locator('[data-link="top.blackout"]').click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Blackout");
});

const KIT = Object.keys(PRIMITIVES);

test("the index starts with the primitives, and where a control lives is a tag that narrows it", { tag: "@r-catalog" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("[data-kit-link]")).toHaveCount(KIT.length);
  await expect(page.locator(".c-list section").first()).toContainText("Primitives");
  await expect(page.locator('[data-link="top.blackout"]')).toContainText("Top bar");
  // The picker of the index is the kit's own list.
  await page.getByRole("combobox", { name: /Where it lives/ }).click();
  await page.getByRole("option", { name: "Menu bar" }).click();
  await expect(page.locator("[data-link]")).toHaveCount(CONTROLS.filter((c) => c.screen === "Menu bar").length);
  await expect(page.locator("[data-kit-link]")).toHaveCount(KIT.length);
});

test("every primitive has its page: kinds, states and colours side by side, the controls drawn with it, no error", { tag: ["@r-catalog", "@r-offline"] }, async ({ page, baseURL }) => {
  const errors: string[] = [];
  const elsewhere = offOrigin(page, baseURL);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  for (const primitive of KIT) {
    await page.locator(`[data-kit-link="${primitive}"]`).click();
    await expect(page.locator(`[data-kit-page="${primitive}"] h1`)).toHaveText(primitive);
    await expect(page.locator("[data-specimen]").first()).toBeVisible();
    await expect(page.locator("[data-specimen] .c-stage:empty")).toHaveCount(0);
    const drawn = CONTROLS.filter((c) => c.kit === primitive || c.kit.startsWith(`${primitive}.`)).length;
    await expect(page.locator(`[data-kit-page="${primitive}"] tbody a`)).toHaveCount(drawn);
  }
  expect(errors).toEqual([]);  expect(elsewhere).toEqual([]);
});

test("a control names its primitive and leads to it", { tag: "@r-catalog" }, async ({ page }) => {
  await page.goto("/#/top.indicator.autopilot");
  await page.locator("[data-kit-of]").click();
  await expect(page.locator('[data-kit-page="Button"] h1')).toHaveText("Button");
});

test("a list is the kit's own: it opens, arrows move, Enter picks, Escape changes nothing", { tag: "@r-access" }, async ({ page }) => {
  await page.goto("/#/console.autopilot.style");
  const list = frame(page, "alone").locator(".k-list-button");
  await expect(list).toContainText("House");
  await list.click();
  await expect(frame(page, "alone").getByRole("option")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(frame(page, "alone").getByRole("option")).toHaveCount(0);
  await expect(sent(page, "alone")).toHaveText("Nothing sent yet");
  await list.press("ArrowDown");
  await list.press("ArrowDown");
  await list.press("Enter");
  await expect(list).toContainText("Techno");
  await expect(sent(page, "alone")).toContainText("Techno");
  await list.click();
  await frame(page, "alone").getByRole("option", { name: "Chill" }).click();
  await expect(sent(page, "alone")).toContainText("Chill");
});

test("a button that changes its words keeps its width", { tag: "@r-steady" }, async ({ page }) => {
  await page.goto("/#/top.blackout");
  const button = frame(page, "alone").getByRole("button");
  const before = await button.evaluate((el) => el.getBoundingClientRect().width);
  await button.click();
  await expect(button).toContainText("Blackout on");
  expect(await button.evaluate((el) => el.getBoundingClientRect().width)).toBe(before);
});

// Every button of the top bar, as on the Top bar page, and the sign button that holds its lines. The trouble chip comes and goes: it has its own test.
const topButtons = CONTROLS.filter((c) => c.screen === "Top bar" && c.kit.startsWith("Button.") && c.id !== "top.trouble" && c.first.verdict !== "remove");
const signs = CONTROLS.filter((c) => c.id === "looks.step.colour.add");
for (const control of [...topButtons, ...signs]) {
  test(`#433 ${control.id} is as wide in every frame: going off or changing its words moves nothing beside it`, { tag: "@r-steady" }, async ({ page }) => {
    await page.goto(`/#/${control.id}`);
    const widths = await page.locator(".c-frame .c-stage > :not(.c-gone)").evaluateAll((all) =>
      all.map((b) => `${b.closest("[data-frame]")?.getAttribute("data-frame")} ${Math.round(b.getBoundingClientRect().width)}`),
    );
    const alone = widths.find((w) => w.startsWith("alone "))?.split(" ")[1];
    expect(widths.filter((w) => !w.endsWith(` ${alone}`)), `alone is ${alone} px`).toEqual([]);
  });
}

test("every control has its page: the element alone, a frame or a line per situation, a frame per state, no error", { tag: ["@r-catalog", "@r-offline"] }, async ({ page, baseURL }) => {
  const errors: string[] = [];
  const elsewhere = offOrigin(page, baseURL);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  for (const control of CONTROLS) {
    await page.goto(`/#/${control.id}`);
    await expect(page.locator(`[data-page="${control.id}"] h1`)).toHaveText(control.name);
    await expect(page.locator("[data-frame], [data-not-there]")).toHaveCount(1 + SITUATIONS.length + control.states.length);
    await expect(frame(page, "alone").locator(".c-stage > *")).toHaveCount(1);
    // Each description finds a line that says something (#433).
    const unsaid = await page.locator("[aria-describedby]").evaluateAll((all) =>
      all.flatMap((el) => (el.getAttribute("aria-describedby") ?? "").split(" ").filter((id) => !document.getElementById(id)?.textContent?.trim())),
    );
    expect(unsaid, control.id).toEqual([]);
  }
  expect(errors).toEqual([]);
  expect(elsewhere).toEqual([]);
});

// [control, frame, the control in the frame by role and name, the command shown, the row that this press proves]
const presses = [
  ["top.live", "alone", "switch", "LIVE off", "SetLive on: true", "f-golive"],
  ["top.tap", "alone", "button", "Tap", "TapTempo", "f-tempo"],
  ["top.tap", "learn", "button", "Tap", "StartLearn top.tap", "f-midi"],
  ["console.pad", "alone", "button", "Warm wash", "StartLook", "r-first60"],
  ["console.running.release-all", "holding", "button", "Release all", "ReleaseAll", "f-playbacks"],
  ["console.speed", "alone", "radio", "double", "SetSpeed double", "f-speed"],
  ["songs.section.remove-look", "alone", "button", "Take Warm wash out", "RemoveSectionLook", "f-songdir"],
  ["menubar.stop-engine", "window-closed", "menuitem", /Stop engine/, "Stop", "f-shell"],
] as const;
for (const [id, key, role, name, command, row] of presses) {
  test(`a press shows what is sent: ${id} in ${key}`, { tag: `@${row}` }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    await expect(sent(page, key)).toHaveText("Nothing sent yet");
    await frame(page, key).getByRole(role, { name }).click();
    await expect(sent(page, key)).toHaveText(command);
    await expect(page.locator("[data-log] li").first()).toContainText(command);
  });
}

// [control, frame, why it is off, shown on the control or only in the frame's title (#433)]
const offs = [
  ["console.running.release-all", "alone", "Nothing held", "on it"],
  ["menubar.stop-engine", "live-on", "LIVE is on", "on it"],
  ["top.learn", "lock", "Locked while LIVE is on", "on it"],
  ["console.pad", "no-engine", "Engine not connected", "in the title"],
] as const;
for (const [id, key, reason, shown] of offs) {
  test(`a control that is off says why and sends nothing: ${id} in ${key}`, { tag: "@r-why" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const control = frame(page, key).locator(".c-stage button").first();
    await expect(control).toBeDisabled();
    await expect(control).toHaveAccessibleDescription(reason);
    if (shown === "on it") await expect(control).toContainText(reason);
    else await expect(control).not.toContainText(reason);
    await control.click({ force: true });
    await expect(sent(page, key)).toHaveText("Nothing sent yet");
  });
}

test("a control that is not there leaves an empty frame with the reason", { tag: "@r-catalog" }, async ({ page }) => {
  await page.goto("/#/top.trouble");
  await expect(frame(page, "live-off").locator(".c-stage")).toHaveText("Not there");
});

// #439 [page, the window closed is drawn as]
const windowClosed = [
  ["top.blackout", "line"],
  ["patch.details.address", "line"],
  ["menubar.item", "frame"],
  ["menubar.open-window", "frame"],
  ["menubar.stop-engine", "frame"],
] as const;
for (const [id, drawn] of windowClosed) {
  test(`#439 ${id}: the window closed is a ${drawn}`, { tag: "@f-shell" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    await expect(frame(page, "alone")).toBeVisible();
    await expect(frame(page, "window-closed")).toHaveCount(drawn === "frame" ? 1 : 0);
    await expect(page.locator('[data-not-there="window-closed"]')).toHaveText(drawn === "line" ? ["Not there when the window is closed."] : []);
  });
}

test("the pad: a press latches it, a press on a running pad switches it off", { tag: "@r-first60" }, async ({ page }) => {
  await page.goto("/#/console.pad");
  const pad = frame(page, "alone").getByRole("button");
  await pad.click();
  await expect(pad).toHaveAttribute("data-state", "manual");
  await expect(sent(page, "alone")).toHaveText("StartLook");
  await pad.click();
  await expect(pad).toHaveAttribute("data-state", "idle");
  await expect(sent(page, "alone")).toHaveText("StopLook");
});

test("Blackout: Space holds it, a short press latches it, the next one brings the lights back", { tag: "@f-panic" }, async ({ page }) => {
  await page.goto("/#/top.blackout");
  const button = frame(page, "alone").getByRole("button");
  await button.focus();
  await page.keyboard.down("Space");
  await expect(button).toHaveText(/Blackout on/);
  await expect(sent(page, "alone")).toHaveText("Blackout on: true");
  await page.keyboard.up("Space");
  await expect(button).toHaveText("Blackout");
  await expect(sent(page, "alone")).toHaveText("Blackout on: false");
  await page.keyboard.press("Enter");
  await expect(button).toHaveText(/Blackout on/);
  const commands = sent(page, "alone").locator(".c-command");
  await expect(commands).toHaveText(["SetBlackoutLatch on: true", "Blackout on: false"]);
  await button.click();
  await expect(button).toHaveText("Blackout");
  await expect(commands).toHaveText(["SetBlackoutLatch on: false", "Blackout on: false"]);
});

// [control, the top of its range, what End sends]. A level is 0 to 100, a raw DMX channel 0 to 255 (DMX512).
const faders = [
  ["console.fader", "100", /^SetMaster 100$/],
  ["dmx.channel.fader", "255", /^SetChannel .*255/],
] as const;
for (const [id, most, command] of faders) {
  test(`a fader follows the keyboard and sends its level: ${id} up to ${most}`, { tag: "@r-access" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const fader = frame(page, "alone").getByRole("slider");
    await expect(fader).toHaveAttribute("aria-valuemax", most);
    await fader.focus();
    await page.keyboard.press("End");
    await expect(fader).toHaveAttribute("aria-valuenow", most);
    await expect(sent(page, "alone")).toHaveText(command);
  });
}

test("a light dragged in the universe grid sends its new address once, when dropped", { tag: "@f-patch" }, async ({ page }) => {
  await page.goto("/#/patch.grid.light");
  const light = frame(page, "alone").getByRole("button");
  const box = await light.boundingBox();
  if (!box) throw new Error("the light is not on screen");
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 10, { steps: 4 });
  await expect(light).toHaveAttribute("data-standing", "lifted");
  await expect(sent(page, "alone")).toHaveText("Nothing sent yet");
  await page.mouse.up();
  await expect(sent(page, "alone")).toHaveText("SetAddress 20 to 26");
  await expect(light).toHaveAttribute("data-standing", "plain");
});

test("a rating and a comment stay, show in the index and come out in the export", { tag: "@r-catalog" }, async ({ page }) => {
  await page.goto("/#/top.tap");
  await page.getByRole("button", { name: "4 of 5" }).click();
  await page.getByLabel("What works, what does not?").fill("Feels right");
  await page.reload();
  await expect(page.getByRole("button", { name: "4 of 5" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("What works, what does not?")).toHaveValue("Feels right");
  await expect(page.locator('[data-link="top.tap"]')).toContainText("4");
  await page.goto("/#/");
  await expect(page.locator("[data-rated]")).toHaveText("1 rated");
  await expect(page.locator("[data-export]")).toHaveValue(/\| Tap \| `top\.tap` \| Top bar \| 4 of 5 \| Feels right \|/);
  await page.goto("/#/kit/Pad");
  await page.getByRole("button", { name: "5 of 5" }).click();
  await expect(page.locator('[data-kit-link="Pad"]')).toContainText("5");
  await page.goto("/#/");
  await expect(page.locator("[data-export]")).toHaveValue(/\| Pad \| `kit:Pad` \| Kit \| 5 of 5 \|/);
});

test("#434 saved browser reviews keep the same keys after an edit", { tag: "@r-catalog" }, async ({ page }) => {
  const key = "bossylights.catalog.reviews.v1";
  const saved = [
    { id: "kit:Item", route: "kit/Item", name: "Item", where: "Kit", rating: 2, comment: "Item review" },
    { id: "kit:Picker", route: "kit/Picker", name: "Picker", where: "Kit", rating: 3, comment: "Picker review" },
    { id: "dmx.channel", route: "dmx.channel", name: "Channel", where: "DMX", rating: 4, comment: "Channel review" },
  ];
  const initial = Object.fromEntries(saved.map(({ id, rating, comment }) => [id, { rating, comment }]));
  const updated: typeof initial = { ...initial, "kit:Item": { ...initial["kit:Item"], rating: 5 } };
  expect(await (await page.request.get("/reviews.json")).json()).toEqual({});
  await page.goto("/#/");
  await page.evaluate(([name, value]) => localStorage.setItem(name, JSON.stringify(value)), [key, initial] as const);
  await page.reload();
  for (const { route, rating, comment } of saved) {
    await page.goto(`/#/${route}`);
    await expect(page.getByRole("button", { name: `${rating} of 5` })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("What works, what does not?")).toHaveValue(comment);
  }
  await page.goto("/#/kit/Item");
  await page.getByRole("button", { name: "5 of 5" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "5 of 5" })).toHaveAttribute("aria-pressed", "true");
  const stored: unknown = JSON.parse((await page.evaluate((name) => localStorage.getItem(name), key)) ?? "{}");
  expect(stored).toEqual(updated);
  await page.goto("/#/");
  const exported = await page.locator("[data-export]").inputValue();
  for (const { id, name, where, comment } of saved) {
    expect(exported).toContain(`| ${name} | \`${id}\` | ${where} | ${updated[id].rating} of 5 | ${comment} |`);
  }
});

// ---- the review of the catalog (#188): each row a check, red before its fix

const away = [
  ["Space comes up with the focus outside the frame", async (page: Page) => {
    await page.getByLabel("What works, what does not?").focus();
    await page.keyboard.up("Space");
  }],
  ["the page is hidden", async (page: Page) => {
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }],
  ["the window loses the focus", async (page: Page) => {
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  }],
] as const;
for (const [how, letGo] of away) {
  test(`UX-01 Blackout held by Space lets go once when ${how}`, { tag: "@f-panic" }, async ({ page }) => {
    await page.goto("/#/top.blackout");
    const button = frame(page, "alone").getByRole("button");
    await button.focus();
    await page.keyboard.down("Space");
    await expect(sent(page, "alone")).toHaveText("Blackout on: true");
    await letGo(page);
    await expect(button).toHaveText("Blackout");
    await expect(sent(page, "alone")).toHaveText("Blackout on: false");
    await expect(page.locator("[data-log] li")).toHaveCount(2);
  });
}

test("UX-02 every control that is off without the engine looks off, keeps its Tab stops and says why on each (#432), by the frame's title only (#433)", { tag: "@r-why" }, async ({ page }) => {
  const wrong: string[] = [];
  for (const control of CONTROLS) {
    const cell = control.cells["no-engine"];
    if (cell.is !== "off") continue;
    await page.goto(`/#/${control.id}`);
    const stage = frame(page, "no-engine").locator(".c-stage");
    await expect(stage).toBeVisible();
    const text = await stage.innerText();
    if (text.includes(cell.says)) wrong.push(`${control.id}: "${text.replace(/\s+/g, " ")}" says "${cell.says}" again`);
    if ((await stage.locator("[disabled]").count()) > 0) wrong.push(`${control.id}: a native disabled drops a Tab stop`);
    await stage.evaluate((s) => {
      const before = document.createElement("span");
      before.tabIndex = 0;
      s.before(before);
      before.focus();
    });
    for (let stops = 0; ; stops++) {
      await page.keyboard.press("Tab");
      const stop = await stage.evaluate((s) => {
        const at = document.activeElement;
        if (!(at instanceof HTMLElement) || !s.contains(at)) return undefined;
        const said = [at.getAttribute("aria-label"), at.textContent, ...(at.getAttribute("aria-describedby") ?? "").split(" ").map((id) => (id ? document.getElementById(id)?.textContent : ""))].join(" ");
        return { off: at.getAttribute("aria-disabled") === "true", said };
      });
      if (stop === undefined) {
        if (stops === 0) wrong.push(`${control.id}: no Tab stop`);
        break;
      }
      if (!stop.off || !stop.said.includes(cell.says)) wrong.push(`${control.id}: Tab stop ${stops + 1} ${stop.off ? "" : "is not said off, "}says "${stop.said.trim()}"`);
    }
  }
  expect(wrong).toEqual([]);
});

// [control, keys, readout after, command sent]
const placings = [
  ["patch.grid.light", ["ArrowRight"], "18 to 24", "SetAddress 18 to 24"],
  ["patch.grid.light", ["ArrowDown"], "49 to 55", "SetAddress 49 to 55"],
  ["patch.grid.light", ["ArrowLeft", "ArrowLeft"], "15 to 21", "SetAddress 15 to 21"],
  ["looks.seq.bar", ["ArrowRight"], "At beat 1¼, 1 beat", "SetSequenceEntry At beat 1¼, 1 beat"],
  ["looks.seq.bar", ["Shift+ArrowRight"], "At beat 1, 1¼ beats", "SetSequenceEntry At beat 1, 1¼ beats"],
  ["looks.seq.bar", ["Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft"], "At beat 1, ¼ beat", "SetSequenceEntry At beat 1, ¼ beat"],
] as const;
for (const [id, keys, readout, command] of placings) {
  test(`UX-05 ${id} moves by the keyboard: ${keys.join(", ")}`, { tag: "@r-access" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const bar = frame(page, "alone").getByRole("button");
    await bar.focus();
    for (const key of keys) await page.keyboard.press(key);
    await expect(bar).toContainText(readout);
    await expect(sent(page, "alone")).toHaveText(command);
  });
}

// [control, px dragged to the right, readout after]
const drags = [
  ["patch.grid.light", 80, "21 to 27"],
  ["patch.grid.light", -80, "13 to 19"],
  ["looks.seq.bar", 80, "At beat 2, 1 beat"],
] as const;
for (const [id, dx, readout] of drags) {
  test(`UX-05 ${id} dragged ${dx} px shows and sends where it landed`, { tag: ["@f-patch", "@f-chaser"] }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const bar = frame(page, "alone").getByRole("button");
    const box = await bar.boundingBox();
    if (!box) throw new Error("the bar is not on screen");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(bar).toContainText(readout);
    await expect(sent(page, "alone")).toContainText(readout);
  });
}

// [px out, px back]: a thing that is not placed, dropped where it started, sends nothing
for (const [out, back] of [[60, -60], [200, -200], [0, 0]] as const) {
  test(`UX-05 songs.section.edge dragged ${out} px and back ${back} px sends nothing`, { tag: "@f-timeline" }, async ({ page }) => {
    await page.goto("/#/songs.section.edge");
    const edge = frame(page, "alone").getByRole("separator");
    const box = await edge.boundingBox();
    if (!box) throw new Error("the edge is not on screen");
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + out, y, { steps: 5 });
    await page.mouse.move(x + out + back, y, { steps: 5 });
    await page.mouse.up();
    await expect(sent(page, "alone")).toHaveText("Nothing sent yet");
  });
}

test("UX-05 songs.section.edge dragged 80 px sends where it landed", { tag: "@f-timeline" }, async ({ page }) => {
  await page.goto("/#/songs.section.edge");
  const edge = frame(page, "alone").getByRole("separator");
  const box = await edge.boundingBox();
  if (!box) throw new Error("the edge is not on screen");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(sent(page, "alone")).toHaveText("MoveSectionEdge where it landed");
});

// [control, the words before, the words while on, the command of the first press]
const toggles = [
  ["inout.osc.on", "Off", "Listening", "SetOsc on: true"],
] as const;
for (const [id, before, on, command] of toggles) {
  test(`UX-07 ${id} starts off and its first press turns it on`, { tag: "@f-osc" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const button = frame(page, "alone").getByRole("button");
    await expect(button).toHaveText(before);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await button.click();
    await expect(button).toHaveText(on);
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(sent(page, "alone")).toHaveText(command);
  });
}

test("UX-07 OSC goes back off on the second press", { tag: "@f-osc" }, async ({ page }) => {
  await page.goto("/#/inout.osc.on");
  const button = frame(page, "alone").getByRole("button");
  await button.click();
  await button.click();
  await expect(button).toHaveText("Off");
  await expect(sent(page, "alone")).toHaveText("SetOsc on: false");
});

for (const id of ["top.workspaces", "console.speed", "inout.tempo.feed", "looks.pattern.shape", "looks.step.gobo"]) {
  test(`UX-08 arrows keep moving in ${id}: the picked option has the focus`, { tag: "@r-access" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    await frame(page, "alone").locator('.k-pick-opt[tabindex="0"]').focus();
    const focused = () => page.evaluate(() => (document.activeElement?.classList.contains("k-pick-opt") ? document.activeElement.textContent : document.activeElement?.tagName));
    const start = await focused();
    await page.keyboard.press("ArrowRight");
    const once = await focused();
    await page.keyboard.press("ArrowRight");
    const twice = await focused();
    expect(new Set([start, once, twice]).size).toBe(3);
    await expect(frame(page, "alone").locator('.k-pick-opt[tabindex="0"]')).toBeFocused();
  });
  test(`UX-08 a pick in ${id} keeps the option elements: nothing is drawn anew`, { tag: "@r-catalog" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const options = frame(page, "alone").locator(".k-pick-opt");
    await options.evaluateAll((nodes) => nodes.forEach((n) => n.setAttribute("data-kept", "")));
    await frame(page, "alone").locator('.k-pick-opt[tabindex="0"]').focus();
    await page.keyboard.press("ArrowRight");
    await expect(frame(page, "alone").locator(".k-pick-opt:not([data-kept])")).toHaveCount(0);
    await expect(options).not.toHaveCount(0);
  });
}

// [frame, armed or writing]: a song plays or not, whatever the lamp went through
const recording = [
  ["live-on", "armed"],
  ["lock", "armed"],
  ["no-song", "ready"],
  ["alone", "ready"],
  ["state:armed", "armed"],
  ["recording", "writing"],
  ["state:on", "writing"],
] as const;
for (const [key, is] of recording) {
  for (const presses of [0, 2]) {
    test(`UX-09 the Recording lamp is red only while it writes: ${key}, ${presses} presses`, { tag: "@f-record" }, async ({ page }) => {
      await page.goto("/#/top.indicator.recording");
      const button = frame(page, key).getByRole("button");
      for (let i = 0; i < presses; i++) await button.click();
      // #430: pressed means on. Ready is not pressed: it says "Ready" in its name
      await expect(button).toHaveAttribute("aria-pressed", is === "ready" ? "false" : "true");
      if (is === "ready") {
        await expect(button.locator(".k-lamp")).not.toHaveAttribute("data-colour", "danger");
        await expect(button).toHaveAttribute("aria-label", /Ready/);
        await expect(button).not.toContainText("Armed");
      } else if (is === "armed") {
        await expect(button.locator(".k-lamp")).not.toHaveAttribute("data-colour", "danger");
        await expect(button).toContainText("Armed");
      } else await expect(button.locator(".k-lamp")).toHaveAttribute("data-colour", "danger");
    });
  }
}

/** Ready and On differ in shape and word, not only in fill (#194). Off: a dashed ring, no word, the name struck. `token`: the colour of the ring, and of the fill when solid. */
const LOCK = {
  ready: { solid: false, ring: "solid", token: "--mute", word: "Ready", says: "Ready, starts with LIVE" },
  on: { solid: true, ring: "solid", token: "--paper", word: "On", says: "On" },
  off: { solid: false, ring: "dashed", token: "--mute", word: "", says: "Off" },
} as const;
type LockState = keyof typeof LOCK;
/** What is painted, not only what is in the DOM. `reason`: why it is off. It stands in place of the word, on screen and in the name. */
/** `where`: the reason is said on the Lock, or only in the frame's title, and the Lock shows no line at all (#433). */
const lockShows = async (button: Locator, state: LockState, reason = "", where: "on it" | "in the title" = "on it") => {
  const { solid, ring, token, word, says } = LOCK[state];
  const lamp = button.locator(".k-lamp");
  await expect(lamp).toBeVisible();
  const painted = await lamp.evaluate((e, colour) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = `var(${colour})`;
    const expected = getComputedStyle(probe).color;
    probe.remove();
    const style = getComputedStyle(e);
    return { expected, fill: style.backgroundColor, ring: style.borderTopColor, style: style.borderTopStyle, width: style.borderTopWidth };
  }, token);
  expect(painted.width, "the lamp has a ring").not.toBe("0px");
  expect(painted.style, `the ring is ${ring}`).toBe(ring);
  expect(painted.ring, `the ring is ${token}`).toBe(painted.expected);
  expect(painted.fill, `the lamp is ${solid ? "solid" : "empty"}`).toBe(solid ? painted.expected : "rgba(0, 0, 0, 0)");
  const line = where === "in the title" ? "" : reason || word;
  if (line === "") await expect(button.locator(".k-reason")).toHaveCount(0);
  else {
    await expect(button.locator(".k-reason")).toBeVisible();
    await expect(button.locator(".k-reason")).toHaveText(line);
  }
  const struck = await button.locator(".k-label").evaluate((e) => getComputedStyle(e).textDecorationLine);
  expect(struck.includes("line-through"), `the name is ${state === "off" ? "" : "not "}struck through`).toBe(state === "off");
  // The name says what it is, the description why it is off (#432).
  await expect(button).toHaveAccessibleName(`Lock: ${says}`);
  if (reason !== "") await expect(button).toHaveAccessibleDescription(reason);
};
// [frame, the Lock's state there]
const lockFrames = [
  ["alone", "ready"],
  ["live-off", "ready"],
  ["state:ready", "ready"],
  ["live-on", "on"],
  ["lock", "on"],
  ["state:on", "on"],
  ["state:off", "off"],
] as const;
for (const [key, state] of lockFrames) {
  test(`#194 the Lock lamp says ${state} by shape and word: ${key}`, { tag: "@f-golive" }, async ({ page }) => {
    await page.goto("/#/top.indicator.lock");
    await lockShows(frame(page, key).getByRole("button"), state);
  });
}
/** The Lock in each situation, written here, not read from the button: on while LIVE is on, ready otherwise; without the engine off, and the frame's title says why (#433). */
const LOCK_IN: Record<SituationId, readonly [LockState, string, "on it" | "in the title"] | "gone"> = {
  "live-off": ["ready", "", "on it"],
  "live-on": ["on", "", "on it"],
  lock: ["on", "", "on it"],
  recording: ["on", "", "on it"],
  autopilot: ["ready", "", "on it"],
  holding: ["ready", "", "on it"],
  "no-engine": ["ready", "Engine not connected", "in the title"],
  empty: ["ready", "", "on it"],
  "edit-surface": ["ready", "", "on it"],
  learn: ["ready", "", "on it"],
  song: ["ready", "", "on it"],
  "no-song": ["ready", "", "on it"],
  "output-lost": ["ready", "", "on it"],
  "window-closed": "gone",
};
test("#194 the Lock lamp shows its state by shape, word and name in every situation frame", { tag: "@f-golive" }, async ({ page }) => {
  await page.goto("/#/top.indicator.lock");
  for (const { id } of SITUATIONS) {
    const button = frame(page, id).locator(".c-stage button");
    const is = LOCK_IN[id];
    if (is === "gone") await expect(button, id).toHaveCount(0);
    else {
      await expect(button, id).toHaveAttribute("data-state", is[0]);
      await lockShows(button, ...is);
    }
  }
});
for (const width of [320, 1280]) {
  test(`#194 at ${width} px the Lock keeps its width in every frame, a reason too: nothing beside it moves`, { tag: "@r-steady" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/top.indicator.lock");
    await expect(frame(page, "no-engine").getByRole("button")).toBeDisabled();
    const widths = await page.locator(".c-stage button[data-mark=lamp]").evaluateAll((buttons) =>
      buttons.map((b) => [b.closest("[data-frame]")?.getAttribute("data-frame"), Math.round(b.getBoundingClientRect().width)] as const),
    );
    const ready = widths.find(([key]) => key === "live-off")?.[1];
    expect(widths.length).toBeGreaterThan(lockFrames.length);
    expect(widths.filter(([, w]) => Math.abs(w - (ready ?? 0)) > 1)).toEqual([]);
  });
}

const stripPills = (page: Page, key: string) => frame(page, key).locator('.k-item[data-kind="strip"] > .k-status[data-kind="pill"]');

// #428 [frame, what Manual, Show, Autopilot, deck 1 and deck 2 say]: the usual runs nothing, each situation adds its one fact
const nowSays = [
  ["alone", ["nothing", "nothing", "nothing", "Stopped", "Stopped"]],
  ["no-song", ["nothing", "nothing", "nothing", "Stopped", "Stopped"]],
  ["empty", ["nothing", "nothing", "nothing", "Stopped", "Stopped"]],
  ["holding", ["Warm wash", "nothing", "nothing", "Stopped", "Stopped"]],
  ["song", ["nothing", "Drop", "nothing", "Playing: Night drive, Kaito", "Cued: Sunrise, Mira"]],
  ["autopilot", ["nothing", "nothing", "Slow sweep", "Stopped", "Stopped"]],
  ["state:no song plays", ["nothing", "nothing", "nothing", "Stopped", "Cued: Sunrise, Mira"]],
] as const;
for (const [key, says] of nowSays) {
  test(`#428 the Now strip in ${key} says ${says.join(", ")}`, { tag: "@r-visible" }, async ({ page }) => {
    await page.goto("/#/top.now-strip");
    await expect(stripPills(page, key).locator(".k-status-label")).toHaveText([...says]);
  });
}

for (const width of [1024, 1280]) {
  test(`#428 at ${width} px no label of the Now strip is cut`, { tag: "@r-visible" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/top.now-strip");
    await expect(stripPills(page, "song")).toHaveCount(5);
    const cut = await page.locator('.k-item[data-kind="strip"] .k-status-label').evaluateAll((labels) =>
      labels.filter((l) => l.scrollWidth > l.clientWidth).map((l) => `${l.closest("[data-frame]")?.getAttribute("data-frame")}: ${l.textContent}`),
    );
    expect(cut).toEqual([]);
  });
}

test("#428 at 1024 px an empty lane of the Now strip is narrower than a deck with a song", { tag: "@r-steady" }, async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto("/#/top.now-strip");
  const widths = await stripPills(page, "song").evaluateAll((pills) => pills.map((p) => p.getBoundingClientRect().width));
  expect(widths[2]).toBeLessThan(widths[4] ?? 0);
});

// [frame, a song plays]: only a frame with a song has a deck that plays and a Show lane that runs
const nowFrames = [
  ...["alone", "live-off", "live-on", "lock", "autopilot", "holding", "no-engine", "empty", "edit-surface", "learn", "no-song", "output-lost"].map((key) => [key, false] as const),
  ["song", true],
  ["recording", true],
] as const;
for (const [key, plays] of nowFrames) {
  test(`UX-09 the Now strip in ${key}: ${plays ? "a deck plays" : "no deck plays"}`, { tag: "@r-visible" }, async ({ page }) => {
    await page.goto("/#/top.now-strip");
    const text = (await frame(page, key).locator(".c-stage").innerText()).replace(/\s+/g, " ");
    if (plays) expect(text).toMatch(/1 ?Playing/);
    else {
      expect(text).not.toMatch(/Playing/);
      expect(text).toMatch(/Show ?nothing/);
    }
  });
}

// [control, frame, the reason shown on the control]
const refusals = [
  ["patch.panel.add", "state:off: Universe 2 is already used", "Universe 2 is already used"],
  ["patch.add.next", "state:off: Pick a free address", "Pick a free address"],
  ["patch.panel.add", "state:off: It needs universes past 64", "It needs universes past 64"],
] as const;
for (const [id, key, reason] of refusals) {
  test(`UX-11 ${id} is off and says why: ${reason}`, { tag: "@r-why" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const control = frame(page, key).locator(".c-stage button").first();
    await expect(control).toBeDisabled();
    await expect(control).toContainText(reason);
  });
}

/** What a field of the panel's draft shows as sent: it changes the draft, Add the panel sends the panel. */
const PANEL = "Sends nothing: it changes the draft of the panel";
/** What a field that saves only on Enter says when it is left with a text not saved. */
const NOT_SAVED = "Not saved. Enter saves it";

// [control, typed, how it is left, sent, the value it keeps, the reason]
const typed = [
  ["inout.osc.port", "Banana", "Enter", "Nothing sent yet", "9000", "A port is a number from 1 to 65535"],
  ["inout.osc.port", "", "Enter", "Nothing sent yet", "9000", ""],
  ["inout.osc.port", "9001", "Tab", "SetOsc 9001", "9001", ""],
  ["inout.osc.port", "9001", "Enter", "SetOsc 9001", "9001", ""],
  ["inout.out.universes", "Banana", "Enter", "Nothing sent yet", "2 to 9", "One universe from 1 to 64, as 1, or a range, as 2 to 9"],
  ["inout.out.universes", "9 to 2", "Tab", "Nothing sent yet", "2 to 9", "One universe from 1 to 64, as 1, or a range, as 2 to 9"],
  ["inout.out.universes", "3", "Tab", "SetOutput 3", "3", ""],
  ["inout.mapping.message", "Banana", "Enter", "Nothing sent yet", "Note 36", "A note, as Note 36, or a controller, as CC 48"],
  ["inout.mapping.message", "CC 48", "Tab", "UpdateMapping CC 48", "CC 48", ""],
  ["inout.mapping.message", "", "Tab", "Nothing sent yet", "Note 36", ""],
  ["looks.name", "", "Enter", "Nothing sent yet", "Warm wash", ""],
  ["inout.osc.port", "007", "Enter", "SetOsc 7", "7", ""],
  ["inout.out.universes", "99999999", "Enter", "Nothing sent yet", "2 to 9", "One universe from 1 to 64, as 1, or a range, as 2 to 9"],
  ["inout.out.universes", "2 to 40000", "Tab", "Nothing sent yet", "2 to 9", "One universe from 1 to 64, as 1, or a range, as 2 to 9"],
  ["patch.panel.size", "Banana", "Enter", PANEL, "16 x 16", "Columns x rows, as 16 x 16, at most 10880 pixels"],
  ["patch.panel.size", "0", "Enter", PANEL, "16 x 16", "Columns x rows, as 16 x 16, at most 10880 pixels"],
  ["patch.panel.size", "-3", "Enter", PANEL, "16 x 16", "Columns x rows, as 16 x 16, at most 10880 pixels"],
  ["patch.panel.size", "Banana", "Tab", PANEL, "16 x 16", "Columns x rows, as 16 x 16, at most 10880 pixels"],
  ["patch.panel.size", "32 x 8", "Enter", PANEL, "32 x 8", ""],
  ["patch.panel.start", "40000", "Enter", PANEL, "2", "A universe is a number from 1 to 64"],
  ["patch.panel.start", "Banana", "Tab", PANEL, "2", "A universe is a number from 1 to 64"],
  ["inout.out.universes", "1 to 32768", "Enter", "Nothing sent yet", "2 to 9", "One universe from 1 to 64, as 1, or a range, as 2 to 9"],
  ["inout.out.universes", "2 to 64", "Enter", "SetOutput 2 to 64", "2 to 64", ""],
  ["patch.panel.start", "65", "Enter", PANEL, "2", "A universe is a number from 1 to 64"],
  ["patch.panel.start", "64", "Enter", PANEL, "64", ""],
  ["patch.panel.size", "1024 x 1024", "Enter", PANEL, "16 x 16", "Columns x rows, as 16 x 16, at most 10880 pixels"],
] as const;
// [control, typed and left by Tab, what stays in the field, it says it is not saved]: a field that saves only on Enter keeps a fitting text as a draft and says so
const drafts = [
  ["patch.panel.start", "7", "7", true],
  ["patch.panel.start", "007", "007", true],
  ["patch.panel.start", "", "2", false],
  ["patch.panel.size", "32 x 8", "32 x 8", true],
  ["patch.panel.size", "", "16 x 16", false],
  ["patch.panel.start", "2", "2", false],
] as const;
for (const [id, text, stays, draft] of drafts) {
  test(`UX-31 ${id}: "${text}" and Tab ${draft ? "stays a draft and says so" : "keeps the value"}`, { tag: "@f-patch" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const field = frame(page, "alone").getByRole("textbox");
    await field.fill(text);
    await field.press("Tab");
    await expect(field).toHaveValue(stays);
    await expect(frame(page, "alone").locator(".c-stage .k-reason")).toHaveCount(0);
    const note = frame(page, "alone").locator(".c-stage .k-unsaved");
    if (!draft) return await expect(note).toHaveCount(0);
    await expect(note).toHaveText(NOT_SAVED);
    await field.press("Enter");
    await expect(note).toHaveCount(0);
  });
}

for (const [id, text, leave, command, keeps, reason] of typed) {
  test(`UX-31 ${id}: "${text}" and ${leave}`, { tag: "@r-why" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const field = frame(page, "alone").getByRole("textbox");
    await field.fill(text);
    await field.press(leave);
    await expect(sent(page, "alone")).toHaveText(command);
    if (reason) {
      await expect(frame(page, "alone").locator(".c-stage")).toContainText(reason);
      await expect(field).toHaveAttribute("aria-invalid", "true");
    } else await expect(frame(page, "alone").locator(".c-stage .k-reason")).toHaveCount(0);
    if (leave === "Tab" || !reason) await expect(field).toHaveValue(keeps);
  });
}

// ---- #189: the should-fix list and the nits

/** Drags the first control of a frame by `dy` px down. */
async function dragDown(page: Page, key: string, dy: number) {
  const control = frame(page, key).locator(".c-stage button").first();
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  if (!box) throw new Error("the control is not on screen");
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + box.height / 2 + dy, { steps: 6 });
  await page.mouse.up();
}

test("UX-03 without the engine a look dragged onto a group is refused and says why", { tag: "@r-why" }, async ({ page }) => {
  await page.goto("/#/looks.library.look");
  await dragDown(page, "no-engine", 60);
  await expect(sent(page, "no-engine")).toHaveText("Refused: Engine not connected");
});

test("UX-03 a press opens the look and marks it, without the engine too", { tag: "@f-looks" }, async ({ page }) => {
  await page.goto("/#/looks.library.look");
  for (const key of ["alone", "no-engine"]) {
    await frame(page, key).locator(".k-item").click();
    await expect(frame(page, key).locator('.k-item[data-standing="picked"]')).toHaveCount(1);
    await expect(sent(page, key)).toHaveText("Nothing sent yet");
  }
});

test("UX-06 Escape ends Learn from anywhere", { tag: "@f-midi" }, async ({ page }) => {
  await page.goto("/#/top.learn");
  const learn = frame(page, "state:wait").getByRole("button");
  await expect(learn).toHaveAttribute("aria-pressed", "true");
  await page.locator("h1").click();
  await page.keyboard.press("Escape");
  await expect(learn).toHaveAttribute("aria-pressed", "false");
  await expect(sent(page, "state:wait")).toHaveText("CancelLearn");
});

test("UX-06 Escape ends Learn in a control that waits to be picked", { tag: "@f-midi" }, async ({ page }) => {
  await page.goto("/#/top.tap");
  await expect(frame(page, "learn").locator(".c-stage.is-learn")).toHaveCount(1);
  await page.locator("h1").click();
  await page.keyboard.press("Escape");
  await expect(frame(page, "learn").locator(".c-stage.is-learn")).toHaveCount(0);
});

// [control, the options it shows, how many have a picture]
const pictured = [
  ["looks.pattern.shape", ["Plasma", "Stripes", "Wave", "Sparkle"], 4],
  ["patch.panel.wiring", ["Snake", "Zigzag"], 2],
  ["patch.add.model", ["LED PAR 64", "Moving head 250", "Strobe 1500"], 3],
  ["looks.step.colour.slot", ["Open", "Red", "Amber", "Green", "Blue", "Red and blue"], 6],
] as const;
for (const [id, names, pictures] of pictured) {
  test(`UX-10, UX-27 ${id} shows its real choices, each with a picture`, { tag: "@r-nomemory" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const options = frame(page, "alone").locator(".k-pick-opt");
    await expect(options.locator(".k-label")).toHaveText([...names]);
    await expect(options.locator(".k-pick-picture")).toHaveCount(pictures);
  });
}

test("UX-12 a second tab rating another control keeps the first tab's rating", { tag: "@r-catalog" }, async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await a.goto("/#/top.tap");
  await b.goto("/#/top.undo");
  await a.getByRole("button", { name: "4 of 5" }).click();
  await b.getByRole("button", { name: "3 of 5" }).click();
  await a.reload();
  await expect(a.locator(".c-rating-says")).toHaveText("4 of 5");
  await b.goto("/#/top.undo");
  await b.reload();
  await expect(b.locator(".c-rating-says")).toHaveText("3 of 5");
});

test("UX-26 with the feed the tempo source is words, not a button", { tag: "@f-tempo" }, async ({ page }) => {
  await page.goto("/#/top.tempo.source");
  await expect(frame(page, "state:from the feed").getByRole("button", { name: /from/ })).toHaveCount(0);
  await expect(frame(page, "state:from the feed").locator(".k-status")).toContainText("from VirtualDJ");
});

test("UX-26 the tempo source pressed gives the beat back and turns to words", { tag: "@f-tempo" }, async ({ page }) => {
  await page.goto("/#/top.tempo.source");
  await frame(page, "alone").getByRole("button", { name: /from Tap/ }).click();
  await expect(frame(page, "alone").getByRole("button", { name: /from/ })).toHaveCount(0);
  await expect(frame(page, "alone").locator(".k-status")).toContainText("from VirtualDJ");
});

test("UX-12 a review in another tab shows in this one without a reload", { tag: "@r-catalog" }, async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await a.goto("/#/top.tap");
  await b.goto("/#/console.fader");
  await b.getByRole("button", { name: "2 of 5" }).click();
  await expect(a.locator('[data-link="console.fader"] .c-rated')).toHaveText("2");
});

test("UX-12 a review only in the file stays when another tab rates, and a comment keeps its rating", { tag: "@r-catalog" }, async ({ context }) => {
  let file = JSON.stringify({ "top.tap": { rating: 4, comment: "from the file" } });
  await context.route("**/reviews.json", (route) => {
    if (route.request().method() !== "PUT") return route.fulfill({ status: 200, contentType: "application/json", body: file });
    file = withReview(file, route.request().postData() ?? "") ?? file;
    return route.fulfill({ status: 204 });
  });
  const a = await context.newPage();
  const b = await context.newPage();
  await a.goto("/#/top.tap");
  await expect(a.locator(".c-rating-says")).toHaveText("4 of 5");
  await b.goto("/#/console.fader");
  await b.getByRole("button", { name: "2 of 5" }).click();
  await expect(a.locator('[data-link="console.fader"] .c-rated')).toHaveText("2");
  await expect(a.locator(".c-rating-says")).toHaveText("4 of 5");
  await expect(a.locator(".c-comment textarea")).toHaveValue("from the file");
  await a.locator(".c-comment textarea").press("End");
  await a.locator(".c-comment textarea").pressSequentially(" ok");
  await expect.poll((): unknown => JSON.parse(file)).toEqual({ "console.fader": { rating: 2, comment: "" }, "top.tap": { rating: 4, comment: "from the file ok" } });
  await a.goto("/#/");
  await expect(a.locator("textarea[data-export]")).toHaveValue(/from the file ok/);
});

test("UX-12 a review that is not written to the file says so", { tag: "@r-catalog" }, async ({ page }) => {
  await page.route("**/reviews.json", (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 500 }) : route.continue()));
  await page.goto("/#/top.tap");
  await page.getByRole("button", { name: "4 of 5" }).click();
  await expect(page.locator("[data-unsaved]")).toContainText("Not written to the file");
});

/** The contrast of two colours as `rgb(…)`, after WCAG. */
const contrast = (a: string, b: string) => {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((v) => Number(v) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (bl ?? 0);
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

// [page, the edge that must be seen]
const edges = [
  ["inout.osc.port", ".k-input"],
  ["console.fader", ".k-fader-track"],
  ["console.xy", ".k-xy"],
  ["top.tap", ".c-comment textarea"],
] as const;
for (const [id, selector] of edges) {
  test(`UX-13 the edge of ${selector} reaches 3:1 against the stage`, { tag: "@r-access" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const edge = await page.locator(selector).first().evaluate((el) => getComputedStyle(el).borderTopColor);
    const stage = await page.locator(".c-stage").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(contrast(edge, stage)).toBeGreaterThanOrEqual(3);
  });
}

// [page, frame, the control]: marks drawn round a control, which the focus ring must still be seen over
const marked = [
  ["console.pad", "holding", ".k-pad"],
  ["looks.seq.bar", "state:dragged", ".k-block"],
  ["top.tap", "learn", ".c-stage button"],
  ["looks.step.colour.add", "alone", ".c-stage button"],
] as const;
for (const [id, key, selector] of marked) {
  test(`UX-14 the focus ring wins over the marks of ${id} in ${key}`, { tag: "@r-access" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const control = frame(page, key).locator(selector).first();
    const look = () => control.evaluate((el) => {
      const s = getComputedStyle(el);
      return { ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`, all: `${s.outline} ${s.outlineOffset} ${s.boxShadow}` };
    });
    const blurred = await look();
    await page.keyboard.press("Tab");
    await control.focus();
    const focused = await look();
    expect(focused.ring).toBe("solid 3px rgb(244, 239, 230) 2px");
    expect(focused.all).not.toBe(blurred.all);
  });
}

test("UX-14 a picked bar looks different with the focus", { tag: "@r-access" }, async ({ page }) => {
  await page.goto("/#/looks.seq.bar");
  const bar = frame(page, "alone").locator(".k-block");
  await bar.click();
  await expect(bar).toHaveAttribute("data-standing", "picked");
  const look = () => bar.evaluate((el) => `${getComputedStyle(el).outline} ${getComputedStyle(el).boxShadow}`);
  await page.locator("h1").click();
  const blurred = await look();
  await page.keyboard.press("Tab");
  await bar.focus();
  expect(await look()).not.toBe(blurred);
});

// [page, the control that is off without the engine]
const offline = [
  ["console.xy", ".k-xy"],
  ["console.fader", '[role="slider"]'],
] as const;
for (const [id, selector] of offline) {
  test(`UX-17 ${id} without the engine is said off, says why and keeps the focus`, { tag: "@r-why" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const control = frame(page, "no-engine").locator(selector);
    await expect(control).toHaveAttribute("aria-disabled", "true");
    await expect(control).toHaveAttribute("tabindex", "0");
    await expect(control).toHaveAccessibleDescription("Engine not connected");
  });
}

test("UX-17 an offline pad says why", { tag: "@r-why" }, async ({ page }) => {
  await page.goto("/#/console.pad");
  await expect(frame(page, "no-engine").locator(".k-pad")).toHaveAccessibleDescription("Engine not connected");
});

test("unsaved show changes require confirmation before Stop", { tag: ["@f-project", "@f-shell"] }, async ({ page }) => {
  await page.goto("/#/menubar.stop-engine");
  const key = "state:show not saved";
  const example = frame(page, key);
  const stop = example.getByRole("menuitem", { name: /Stop engine/ });
  await stop.click();
  const warning = page.getByRole("alertdialog");
  await expect(warning).toContainText("Stopping will lose unsaved changes.");
  await expect(warning.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(warning).toHaveCount(0);
  await expect(sent(page, key)).toHaveText("Nothing sent yet");
  await stop.click();
  await warning.getByRole("button", { name: "Stop without saving" }).click();
  await expect(sent(page, key)).toHaveText("Stop");
});

test("the save trouble notice offers a new destination or retries the active one", { tag: "@f-project" }, async ({ page }) => {
  await page.goto("/#/top.trouble");
  const none = frame(page, "state:no show file");
  await expect(none.getByRole("button", { name: "Retry save" })).toHaveCount(0);
  await none.getByRole("button", { name: "Save as…" }).click();
  const dialog = page.getByRole("dialog", { name: "Save as" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(none).toContainText("No show file chosen");
  await none.getByRole("button", { name: "Save as…" }).click();
  await dialog.getByRole("textbox", { name: "New show file" }).fill("/Shows/New.bossylights");
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  const [ink, paper] = await save.evaluate((button) => {
    const style = getComputedStyle(button);
    return [style.color, style.backgroundColor] as const;
  });
  expect(contrast(ink, paper)).toBeGreaterThanOrEqual(4.5);
  await save.click();
  await expect(sent(page, "state:no show file")).toContainText("SaveShowAs /Shows/New.bossylights");
  await frame(page, "state:show not saved").getByRole("button", { name: "Retry save" }).click();
  await expect(sent(page, "state:show not saved")).toHaveText("RetrySave");
});

test("UX-18 the menu bar item opens its menu", { tag: "@f-shell" }, async ({ page }) => {
  await page.goto("/#/menubar.item");
  const f = frame(page, "window-closed");
  await f.getByRole("button").first().click();
  await expect(f.getByRole("button").first()).toHaveAttribute("aria-expanded", "true");
  const menu = f.getByRole("menu");
  await expect(menu).toHaveAccessibleDescription(/^Running Frame \d/);
  await expect(menu.getByRole("menuitem")).toHaveText(["Open window", "Stop engine"]);
});

for (const [id, width] of [["top.now-strip", 400], ["top.workspaces", 400], ["top.workspaces", 1280], ["looks.seq.width", 1280], ["console.speed", 1280], ["patch.details.address", 400]] as const) {
  test(`UX-21, UX-22 ${id} at ${width} px: nothing runs past the page or its frame`, { tag: "@r-steady" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/#/${id}`);
    await expect(page.locator(".c-frame").first()).toBeVisible();
    const main = await page.locator(".c-main").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(main).toBeLessThanOrEqual(1);
    const over = await page.locator(".c-stage").evaluateAll((stages) => stages.filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.closest(".c-frame")?.getAttribute("data-frame")));
    expect(over).toEqual([]);
  });
}

for (const width of [400, 1280]) {
  test(`UX-24 at ${width} px a page of tabs opens at its top, and a pick scrolls only the tab strip`, { tag: "@r-steady" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/#/top.workspaces");
    await expect(page.locator(".c-frame").first()).toBeVisible();
    await expect(page.locator("h1")).toBeInViewport();
    const f = frame(page, "live-on");
    await f.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => [document.querySelector(".c-main")?.scrollTop, document.scrollingElement?.scrollTop]);
    await f.getByRole("tab", { name: "In/Out" }).click();
    await expect(f.getByRole("tab", { name: "In/Out" })).toHaveAttribute("aria-selected", "true");
    expect(await page.evaluate(() => [document.querySelector(".c-main")?.scrollTop, document.scrollingElement?.scrollTop])).toEqual(before);
  });
}

test("UX-28 the tab of a lost output carries the trouble mark in its name", { tag: "@f-health" }, async ({ page }) => {
  await page.goto("/#/dmx.universe");
  await expect(frame(page, "output-lost").getByRole("tab", { name: "2 has trouble" })).toHaveCount(1);
});

test("UX-32 a lifted bar keeps its colour at full strength", { tag: "@r-catalog" }, async ({ page }) => {
  await page.goto("/#/looks.seq.bar");
  await expect(frame(page, "state:dragged").locator(".k-block")).toHaveCSS("opacity", "1");
});

test("UX-33 the explainer pad stops on a second press", { tag: "@r-first60" }, async ({ page }) => {
  await page.goto("/#/how.pad");
  const pad = frame(page, "alone").locator(".k-pad");
  await pad.click();
  await expect(pad).toHaveAttribute("aria-pressed", "true");
  await pad.click();
  await expect(pad).toHaveAttribute("aria-pressed", "false");
  await expect(frame(page, "alone").locator(".c-sent-none")).toHaveText("Sends nothing: it changes the explainer's own model");
});

// [page, the target that must be 44 px both ways]
const targets = [
  ["console.speed", ".k-pick-opt"],
  ["songs.section.remove-look", ".k-item .k-btn"],
] as const;
for (const [id, selector] of targets) {
  test(`UX-15 ${id}: every target is 44 px both ways`, { tag: "@r-access" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const sizes = await frame(page, "alone").locator(selector).evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => Math.min(Math.round(r.width), Math.round(r.height))));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
  });
}

// [page, frame, key, what is sent]
const keys = [
  ["top.undo", "alone", "ControlOrMeta+z", "Undo"],
  ["top.redo", "state:has a step", "ControlOrMeta+Shift+z", "Redo"],
] as const;
for (const [id, key, keys_, command] of keys) {
  test(`UX-20 ${keys_} in a frame of ${id} sends ${command}`, { tag: "@f-undo" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    await frame(page, key).locator(".c-stage").click({ position: { x: 4, y: 4 } });
    await page.keyboard.press(keys_);
    await expect(sent(page, key)).toContainText(command);
  });
}

// [page, frame, the other control's key]
const notTheirs = [
  ["top.redo", "state:has a step", "ControlOrMeta+z"],
  ["top.undo", "alone", "ControlOrMeta+Shift+z"],
] as const;
for (const [id, key, keys_] of notTheirs) {
  test(`UX-20 ${keys_} in a frame of ${id} sends nothing`, { tag: "@f-undo" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    await frame(page, key).locator(".c-stage").click({ position: { x: 4, y: 4 } });
    await page.keyboard.press(keys_);
    await expect(sent(page, key)).toHaveText("Nothing sent yet");
  });
}

test("UX-20 Redo with nothing to redo sends nothing", { tag: "@f-undo" }, async ({ page }) => {
  await page.goto("/#/top.redo");
  await frame(page, "alone").locator(".c-stage").click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(sent(page, "alone")).toHaveText("Nothing sent yet");
});

test("UX-20 a number key in a frame of the workspaces picks that workspace", { tag: "@f-hid" }, async ({ page }) => {
  await page.goto("/#/top.workspaces");
  await frame(page, "alone").locator(".c-stage").click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("2");
  await expect(frame(page, "alone").getByRole("tab", { name: "Songs" })).toHaveAttribute("aria-selected", "true");
});

test("UX-23 at 400 px a specimen of the kit is not squeezed", { tag: "@r-steady" }, async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 900 });
  await page.goto("/#/kit/Block");
  const squeezed = await page.locator(".c-specimen .c-stage").evaluateAll((stages) => stages.filter((s) => s.scrollWidth > s.clientWidth + 1).length);
  expect(squeezed).toBe(0);
});

test("UX-30 the review export has a name", { tag: "@r-catalog" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Review Markdown" })).toHaveCount(1);
});

// ---- #191: the catalog's leftovers, each row red before its fix

test("#191 G1 a review taken back in one tab does not come back from a comment in another", { tag: "@r-catalog" }, async ({ context }) => {
  let file = JSON.stringify({ "top.tap": { rating: 4, comment: "" } });
  await context.route("**/reviews.json", (route) => {
    if (route.request().method() === "PUT") file = withReview(file, route.request().postData() ?? "") ?? file;
    return route.fulfill({ status: 200, contentType: "application/json", body: file });
  });
  const a = await context.newPage();
  const b = await context.newPage();
  await a.goto("/#/top.tap");
  await b.goto("/#/top.tap");
  await expect(a.locator(".c-rating-says")).toHaveText("4 of 5");
  await expect(b.locator(".c-rating-says")).toHaveText("4 of 5");
  await b.getByRole("button", { name: "4 of 5" }).click();
  await expect.poll((): unknown => JSON.parse(file)).toEqual({});
  // the browser's store was empty and stays so: no store event tells A
  await expect(a.locator(".c-rating-says")).toHaveText("4 of 5");
  await a.locator(".c-comment textarea").fill("note from A");
  await expect.poll((): unknown => JSON.parse(file)).toEqual({ "top.tap": { rating: 0, comment: "note from A" } });
  await expect(a.locator(".c-rating-says")).toHaveText("Not rated");
  await a.goto("/#/");
  await expect(a.locator("textarea[data-export]")).not.toHaveValue(/4 of 5/);
});

test("#191 G1 an answer of the file that comes late does not undo what another tab wrote since", { tag: "@r-catalog" }, async ({ context }) => {
  let file = JSON.stringify({ "top.tap": { rating: 4, comment: "" } });
  let late: (() => Promise<void>) | undefined;
  const a = await context.newPage();
  const b = await context.newPage();
  await context.route("**/reviews.json", (route) => {
    if (route.request().method() !== "PUT") return route.fulfill({ status: 200, contentType: "application/json", body: file });
    file = withReview(file, route.request().postData() ?? "") ?? file;
    const answer = file;
    // B's answer is held until A has written: it is older than what A wrote
    if (route.request().frame().page() !== b) return route.fulfill({ status: 200, contentType: "application/json", body: answer });
    late = () => route.fulfill({ status: 200, contentType: "application/json", body: answer });
  });
  await a.goto("/#/top.tap");
  await b.goto("/#/top.tap");
  await expect(b.locator(".c-rating-says")).toHaveText("4 of 5");
  await b.getByRole("button", { name: "4 of 5" }).click();
  await expect.poll((): unknown => JSON.parse(file)).toEqual({});
  await a.locator(".c-comment textarea").fill("note from A");
  await expect(b.locator(".c-comment textarea")).toHaveValue("note from A");
  await late?.();
  await expect.poll((): unknown => JSON.parse(file)).toEqual({ "top.tap": { rating: 0, comment: "note from A" } });
  for (const page of [a, b]) {
    await expect(page.locator(".c-comment textarea")).toHaveValue("note from A");
    await expect(page.locator(".c-rating-says")).toHaveText("Not rated");
  }
});

const TABS = CONTROLS.filter((c) => c.kit === "Picker.tabs").map((c) => c.id);

for (const id of TABS) {
  test(`#191 G2 at 1280 px every tab strip of ${id} shows all its tabs, in every frame`, { tag: "@r-steady" }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/#/${id}`);
    await expect(page.locator(".c-frame").first()).toBeVisible();
    const cut = await page.locator('.c-frame .k-pick[data-kind="tabs"]').evaluateAll((strips) => strips.filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.closest(".c-frame")?.getAttribute("data-frame")));
    expect(cut).toEqual([]);
  });

  test(`#191 F-ring the focus ring of every tab of ${id} is drawn whole`, { tag: "@r-access" }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/#/${id}`);
    const tabs = frame(page, "alone").getByRole("tab");
    await expect(tabs.first()).toBeVisible();
    for (const tab of await tabs.all()) {
      await tab.focus();
      // the ring's box, and every box around it that clips: the ring must lie inside each
      const clipped = await tab.evaluate((el) => {
        const style = getComputedStyle(el);
        if (!el.matches(":focus-visible") || style.outlineStyle === "none") return "no ring";
        const out = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        const r = el.getBoundingClientRect();
        const ring = { left: r.left - out, top: r.top - out, right: r.right + out, bottom: r.bottom + out };
        for (let up = el.parentElement; up; up = up.parentElement) {
          const s = getComputedStyle(up);
          if (s.overflowX === "visible" && s.overflowY === "visible") continue;
          const b = up.getBoundingClientRect();
          const box = { left: b.left + up.clientLeft, top: b.top + up.clientTop, right: b.left + up.clientLeft + up.clientWidth, bottom: b.top + up.clientTop + up.clientHeight };
          if (ring.left < box.left - 0.5 || ring.top < box.top - 0.5 || ring.right > box.right + 0.5 || ring.bottom > box.bottom + 0.5) return up.className;
        }
        return "";
      });
      expect(clipped, await tab.textContent() ?? "").toBe("");
    }
  });
}

for (const width of [400, 1280]) {
  test(`#191 F-row at ${width} px no control runs past its stage, on any page`, { tag: "@r-steady" }, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 900 });
    const over: string[] = [];
    for (const control of CONTROLS) {
      await page.goto(`/#/${control.id}`);
      await expect(page.locator(`[data-page="${control.id}"] h1`)).toHaveText(control.name);
      const frames = await page.locator(".c-stage").evaluateAll((stages) => stages.filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.closest(".c-frame")?.getAttribute("data-frame")));
      over.push(...frames.map((f) => `${control.id} ${f}`));
    }
    expect(over).toEqual([]);
  });
}

test("#191 N Escape in the review notes keeps Learn", { tag: "@f-midi" }, async ({ page }) => {
  await page.goto("/#/top.learn");
  const learn = frame(page, "state:wait").getByRole("button");
  await expect(learn).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("What works, what does not?").focus();
  await page.keyboard.press("Escape");
  await expect(learn).toHaveAttribute("aria-pressed", "true");
});

test("#191 N Escape in one frame ends Learn in that frame only", { tag: "@f-midi" }, async ({ page }) => {
  await page.goto("/#/top.learn");
  const wait = frame(page, "state:wait").getByRole("button");
  const pick = frame(page, "state:pick").getByRole("button");
  await expect(wait).toHaveAttribute("aria-pressed", "true");
  await expect(pick).toHaveAttribute("aria-pressed", "true");
  await wait.focus();
  await page.keyboard.press("Escape");
  await expect(wait).toHaveAttribute("aria-pressed", "false");
  await expect(pick).toHaveAttribute("aria-pressed", "true");
});

test("#191 N a field left with its own value between spaces shows it without them", { tag: "@f-patch" }, async ({ page }) => {
  await page.goto("/#/patch.panel.size");
  const field = frame(page, "alone").getByRole("textbox");
  await field.fill(" 16 x 16 ");
  await field.press("Enter");
  await expect(field).toHaveValue("16 x 16");
});

// ---- #435: a fader moves by drag, wheel and touch. A tap does not jump

const specimen = (page: Page, says: string) => page.locator("[data-specimen]").filter({ has: page.locator("figcaption").getByText(says, { exact: true }) });

const renamedKinds = [
  ["Item", "channel", "cell", ".k-item", [["width", "72px"], ["height", "56px"]]],
  ["Picker", "choices", "segments", ".k-pick", [["border-top-style", "solid"], ["border-top-width", "2px"]]],
] as const;
for (const [part, kind, old, selector, styles] of renamedKinds) {
  test(`#434 ${part} shows ${kind} with its existing style`, { tag: ["@r-catalog", "@r-words"] }, async ({ page }) => {
    await page.goto(`/#/kit/${part}`);
    const tags = page.locator(".c-page-head .c-tag");
    await expect(tags.getByText(kind, { exact: true })).toBeVisible();
    await expect(tags.getByText(old, { exact: true })).toHaveCount(0);
    await expect(page.locator(`${selector}[data-kind="${old}"]`)).toHaveCount(0);
    const example = specimen(page, kind).locator(`${selector}[data-kind="${kind}"]`);
    await expect(example).toBeVisible();
    for (const [property, value] of styles) await expect(example).toHaveCSS(property, value);
    if (part === "Picker") {
      await expect(example.getByRole("radio", { name: "half" })).toHaveCSS("padding-left", "14px");
      await expect(example.getByRole("radio", { name: "half" })).toHaveCSS("background-color", "rgb(244, 239, 230)");
    }
  });
}

test("#434 pressing a DMX channel selects it on release and sends nothing", { tag: "@r-catalog" }, async ({ page }) => {
  await page.goto("/#/dmx.channel");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Channel");
  const control = frame(page, "alone").getByRole("button", { name: /^Channel 17,/ });
  const output = sent(page, "alone");
  await expect(control).toHaveAttribute("data-kind", "channel");
  await expect(control).toHaveAttribute("data-standing", "plain");
  await expect(output).toHaveText("Sends nothing: it changes the selected channel");
  await control.hover();
  await page.mouse.down();
  await expect(control).toHaveAttribute("data-standing", "plain");
  await expect(output).toHaveText("Sends nothing: it changes the selected channel");
  await page.mouse.up();
  await expect(control).toHaveAttribute("data-standing", "picked");
  await expect(output).toHaveText("Sends nothing: it changes the selected channel");
});
const faderOf = (page: Page, says: string) => specimen(page, says).getByRole("slider");
/** Every scroll offset on the page: the window's and each scrolled box's. */
const scrolled = (page: Page) => page.evaluate(() => [window.scrollY, ...[...document.querySelectorAll("*")].map((e) => e.scrollTop)].join(","));

test("#435 a tap on the track changes nothing", { tag: "@f-vc-widgets" }, async ({ page }) => {
  await page.goto("/#/kit/Fader");
  const fader = faderOf(page, "at 62");
  const box = await fader.boundingBox();
  if (!box) throw new Error("no track");
  await page.mouse.click(box.x + box.width / 2, box.y + 4);
  await expect(fader).toHaveAttribute("aria-valuenow", "62");
  await expect(fader).toBeFocused();
});

test("#435 a drag over half the travel from 20 ends at 70", { tag: "@f-vc-widgets" }, async ({ page }) => {
  await page.goto("/#/kit/Fader");
  const fader = faderOf(page, "at 0");
  await fader.focus();
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Shift+ArrowUp");
  await expect(fader).toHaveAttribute("aria-valuenow", "20");
  const box = await fader.boundingBox();
  const travel = await fader.evaluate((el) => el.clientHeight - 14);
  if (!box) throw new Error("no track");
  const x = box.x + box.width / 2;
  const y = box.y + 10;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y - travel / 2, { steps: 6 });
  await page.mouse.up();
  await expect(fader).toHaveAttribute("aria-valuenow", "70");
});

// [the specimen, keys first, wheel deltaY, the value after]
const wheels = [
  ["at 62", [], -100, "63"],
  ["at 62", [], 100, "61"],
  ["a byte, 0 to 255", ["Home"], -100, "1"],
  ["a byte, 0 to 255", ["End"], 100, "254"],
] as const;
for (const [says, keys, deltaY, after] of wheels) {
  test(`#435 with the focus, one notch of ${deltaY} on "${says}" after ${keys.join(", ") || "nothing"} is one step, the page stays`, { tag: "@f-vc-widgets" }, async ({ page }) => {
    await page.goto("/#/kit/Fader");
    const fader = faderOf(page, says);
    await fader.focus();
    for (const key of keys) await page.keyboard.press(key);
    const box = await fader.boundingBox();
    if (!box) throw new Error("no track");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const before = await scrolled(page);
    await page.mouse.wheel(0, deltaY);
    await expect(fader).toHaveAttribute("aria-valuenow", after);
    expect(await scrolled(page)).toBe(before);
  });
}

test("#435 without the focus the wheel scrolls the page and the value stays", { tag: "@f-vc-widgets" }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto("/#/kit/Fader");
  const fader = faderOf(page, "at 62");
  const box = await fader.boundingBox();
  if (!box) throw new Error("no track");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const before = await scrolled(page);
  await page.mouse.wheel(0, 100);
  await expect.poll(() => scrolled(page)).not.toBe(before);
  await expect(fader).toHaveAttribute("aria-valuenow", "62");
});

for (const says of ["at 0", "at 100"]) {
  test(`#435 the thumb stays inside the track ${says}`, { tag: "@f-vc-widgets" }, async ({ page }) => {
    await page.goto("/#/kit/Fader");
    const fader = faderOf(page, says);
    const track = await fader.boundingBox();
    const thumb = await fader.locator(".k-fader-thumb").boundingBox();
    if (!track || !thumb) throw new Error("no track");
    expect(thumb.y).toBeGreaterThanOrEqual(track.y);
    expect(thumb.y + thumb.height).toBeLessThanOrEqual(track.y + track.height);
    expect(thumb.x).toBeGreaterThanOrEqual(track.x);
    expect(thumb.x + thumb.width).toBeLessThanOrEqual(track.x + track.width);
  });
}

// [page, where the fader is held by hand]
const heldFaders = [
  ["kit/Fader", (page: Page) => faderOf(page, "held by hand")],
  ["dmx.channel.fader", (page: Page) => frame(page, "state:held by hand").getByRole("slider")],
] as const;
for (const [id, held] of heldFaders) test(`#435 a fader held by hand has a pink thumb: ${id}`, { tag: ["@f-monitor", "@r-visible"] }, async ({ page }) => {
  await page.goto(`/#/${id}`);
  const colours = await held(page).locator(".k-fader-thumb").evaluate((thumb) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--layer-manual)";
    const pink = getComputedStyle(probe).color;
    probe.remove();
    return { thumb: getComputedStyle(thumb).backgroundColor, pink };
  });
  expect(colours.thumb).toBe(colours.pink);
});

test.describe("#435 touch", () => {
  test.use({ hasTouch: true });
  test("a touch drag moves the fader by the distance and the page does not scroll", { tag: "@f-vc-widgets" }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await page.goto("/#/kit/Fader");
    // From 62, a finger near the top that moves down a quarter of the travel: 37. A jump to the finger would read about 65.
    const fader = faderOf(page, "at 62");
    const box = await fader.boundingBox();
    const travel = await fader.evaluate((el) => el.clientHeight - 14);
    if (!box) throw new Error("no track");
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + 20);
    const before = await scrolled(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i += 1) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (travel / 4) * (i / 6) }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(fader).toHaveAttribute("aria-valuenow", "37");
    expect(await scrolled(page)).toBe(before);
  });
});

// ---- #429: a control that is off says why once

// [page, where on it, why it is off, the line under the group: none when the frame's title says why (#433)]
const offSteps = [
  ["kit/Field", "steps, off", "Engine not connected", "Engine not connected"],
  ["kit/Field", "steps, one side off", "1 beat is the least", "1 beat is the least"],
  ["patch.details.address", "no-engine", "Engine not connected", ""],
] as const;
for (const [id, where, why, line] of offSteps) {
  test(`#429 a stepper that is off keeps its row and says why once: ${id} ${where}`, { tag: "@r-why" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    const steps = (id.startsWith("kit/") ? specimen(page, where) : frame(page, where)).locator(".k-steps");
    const tops = await steps.locator(".k-steps-row > *").evaluateAll((parts) => parts.map((p) => p.getBoundingClientRect().top));
    expect(tops).toHaveLength(3);
    expect(Math.max(...tops) - Math.min(...tops), "the three parts sit on one line").toBeLessThanOrEqual(4);
    await expect(steps.locator(".k-reason:visible")).toHaveText(line ? [line] : []);
    await expect(steps).toHaveAccessibleDescription(why);
  });
}

// [kind, the option that is off, the line under the group]
const offOptions = [
  ["tabs", "In/Out", "In/Out: Engine not connected"],
  ["choices", "double", "double: Only with a tempo"],
] as const;
for (const [kind, name, line] of offOptions) {
  test(`#429 ${kind} with one option off say why once, under the group`, { tag: "@r-why" }, async ({ page }) => {
    await page.goto("/#/kit/Picker");
    const wrap = specimen(page, `${kind}, one option off`).locator(".k-pick-wrap");
    await expect(wrap.locator(".k-reason:visible")).toHaveText([line]);
    await expect(wrap.getByRole(kind === "tabs" ? "tab" : "radio", { name })).toHaveAccessibleDescription(line);
    const bottom = Math.max(...(await wrap.locator(".k-pick-opt").evaluateAll((options) => options.map((o) => o.getBoundingClientRect().bottom))));
    const top = await wrap.locator(".k-reason").evaluate((r) => r.getBoundingClientRect().top);
    expect(top, "the line stands under the options").toBeGreaterThanOrEqual(bottom);
    if (kind === "choices") {
      const group = wrap.locator('.k-pick[data-kind="choices"]');
      const normal = group.getByRole("radio", { name: "normal" });
      await normal.click();
      await expect(normal).toHaveAttribute("aria-checked", "true");
      const off = group.getByRole("radio", { name });
      await expect(off).toHaveAttribute("aria-disabled", "true");
      await off.click({ force: true });
      await expect(normal).toHaveAttribute("aria-checked", "true");
      await expect(off).toHaveAttribute("aria-checked", "false");
      await expect(wrap.locator(".k-reason:visible")).toHaveText([line]);
    }
  });
}

// ---- #430: keyboard and screen reader, five small gaps

// [page, specimen, the ring of its lamp]: off is a dashed ring, ready a solid one
const lampRings = [
  ["kit/Status", "plain, dashed", "dashed"],
  ["kit/Status", "plain, outline", "solid"],
  ["kit/Button", "lamp, quiet: off", "dashed"],
  ["kit/Button", "lamp, quiet: ready", "solid"],
] as const;
for (const [id, says, ring] of lampRings) {
  test(`#430 the lamp of ${id} "${says}" has a ${ring} ring`, { tag: "@r-visible" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    await expect(specimen(page, says).locator(".k-lamp")).toHaveCSS("border-top-style", ring);
  });
}

test("#430 an off lamp and a ready lamp differ inside their 12 px box", { tag: "@r-visible" }, async ({ page }) => {
  await page.goto("/#/kit/Status");
  const off = await specimen(page, "plain, dashed").locator(".k-lamp").screenshot();
  const ready = await specimen(page, "plain, outline").locator(".k-lamp").screenshot();
  expect(off.equals(ready)).toBe(false);
});

for (const id of ["kit/Fader", "console.fader", "dmx.channel.fader"]) {
  test(`#430 every fader on ${id} says it is vertical`, { tag: "@r-access" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    await expect(page.getByRole("slider").first()).toBeVisible();
    const flat = await page.getByRole("slider").evaluateAll((sliders) => sliders.filter((s) => s.getAttribute("aria-orientation") !== "vertical").length);
    expect(flat).toBe(0);
  });
}

// [specimen, pressed]: only on is pressed
const pressedToggles = [
  ["toggle, off", "false"],
  ["toggle, ready", "false"],
  ["toggle, on", "true"],
] as const;
for (const [says, pressed] of pressedToggles) {
  test(`#430 a ${says} has aria-pressed ${pressed}`, { tag: "@r-access" }, async ({ page }) => {
    await page.goto("/#/kit/Button");
    await expect(specimen(page, says).getByRole("button")).toHaveAttribute("aria-pressed", pressed);
  });
}

// [page, the control by role, key]: in Learn a key on the focused control picks it once, and the control hears nothing
const learnKeys = [
  ["console.fader", "slider", "Enter"],
  ["console.fader", "slider", " "],
  ["console.xy", "application", "Enter"],
  ["console.xy", "application", " "],
  ["top.tap", "button", "Enter"],
  ["top.tap", "button", " "],
] as const;
for (const [id, role, key] of learnKeys) {
  test(`#430 in Learn ${key === " " ? "Space" : key} on ${id} picks it once`, { tag: "@f-midi" }, async ({ page }) => {
    await page.goto(`/#/${id}`);
    await expect(frame(page, "learn").locator(".c-stage.is-learn")).toHaveCount(1);
    await frame(page, "learn").getByRole(role).first().focus();
    await page.keyboard.press(key);
    await expect(sent(page, "learn")).toHaveText(`StartLearn ${id}`);
    await expect(page.locator("[data-log] li")).toHaveCount(1);
  });
}

test("#430 every universe tab is at least 44 px wide", { tag: "@r-access" }, async ({ page }) => {
  await page.goto("/#/dmx.universe");
  const widths = await frame(page, "alone").getByRole("tab").evaluateAll((tabs) => tabs.map((t) => t.getBoundingClientRect().width));
  expect(widths.length).toBeGreaterThan(1);
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(44);
});

// ---- #431: catalog pages

test("#431 at 1280 px the rating says 4 of 5 on one line", { tag: "@r-catalog" }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/top.tap");
  await page.getByRole("button", { name: "4 of 5" }).click();
  const says = page.locator(".c-rating-says");
  await expect(says).toHaveText("4 of 5");
  expect((await says.boundingBox())?.height).toBeLessThanOrEqual(24);
});

test("#431 a refusal reads in the danger colour", { tag: "@r-why" }, async ({ page }) => {
  await page.goto("/#/looks.library.look");
  await dragDown(page, "no-engine", 60);
  const refused = sent(page, "no-engine").locator(".c-refused");
  await expect(refused).toHaveText("Refused: Engine not connected");
  const danger = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--danger)";
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  await expect(refused).toHaveCSS("color", danger);
});

test("#431 the trouble chip has a red lamp in every state", { tag: "@r-visible" }, async ({ page }) => {
  await page.goto("/#/top.trouble");
  for (const state of CONTROLS.find((c) => c.id === "top.trouble")?.states ?? []) await expect(frame(page, `state:${state}`).locator('.c-stage :is(.k-lamp[data-colour="danger"], .k-status[data-colour="danger"] .k-lamp)'), state).toHaveCount(1);
});

// [state, lamp colour, lamp fill, the word under the name]: the DJ link is green, orange or red
const djLamps = [
  ["on", "ok", "solid", "On"],
  ["searching", "warn", "solid", "Searching"],
  ["lost", "danger", "solid", "Lost"],
  ["ready", "mute", "outline", "Ready"],
  ["off", "mute", "dashed", ""],
] as const;
for (const [state, colour, fill, word] of djLamps) {
  test(`#431 the DJ link lamp when ${state}: ${colour}, ${fill}`, { tag: "@f-vdj" }, async ({ page }) => {
    await page.goto("/#/top.indicator.dj");
    const button = frame(page, `state:${state}`).getByRole("button");
    await expect(button.locator(".k-lamp")).toHaveAttribute("data-colour", colour);
    await expect(button.locator(".k-lamp")).toHaveAttribute("data-fill", fill);
    await expect(button.locator(".k-reason")).toHaveText(word === "" ? [] : [word]);
  });
}

test("#431 the Picker page speaks of Latest and Highest", { tag: "@r-words" }, async ({ page }) => {
  await page.goto("/#/kit/Picker");
  await expect(specimen(page, "choices, small").getByRole("radio")).toHaveText(["Latest", "Highest"]);
});

test("#431 an action button can carry a solid lamp in its colour", { tag: "@r-visible" }, async ({ page }) => {
  await page.goto("/#/kit/Button");
  const lamp = specimen(page, "action, with a lamp").locator(".k-lamp");
  await expect(lamp).toHaveAttribute("data-colour", "danger");
  await expect(lamp).toHaveAttribute("data-fill", "solid");
});

// ---- #377: no font comes from the internet

// [family, the font a page asks for]
const families = [
  ["Archivo", "16px Archivo"],
  ["Big Shoulders Display", '800 16px "Big Shoulders Display"'],
] as const;
for (const [family, font] of families) {
  test(`#377 ${family} is loaded from the catalog's own files`, { tag: "@r-offline" }, async ({ page, baseURL }) => {
    const elsewhere = offOrigin(page, baseURL);
    await page.goto("/#/top.tap");
    const loaded = await page.evaluate(
      async ([name, asked]) => {
        await document.fonts.load(asked);
        return [...document.fonts].filter((face) => face.family.replaceAll('"', "") === name && face.status === "loaded").length;
      },
      [family, font] as const,
    );
    expect(loaded).toBeGreaterThan(0);
    expect(elsewhere).toEqual([]);
  });
}

// ---- #432: an off control keeps its Tab stop, says why and does nothing

/** Tabs into a stage from just before it: the first Tab stop inside it gets the focus. */
async function tabInto(page: Page, stage: Locator) {
  await stage.evaluate((s) => {
    const before = document.createElement("span");
    before.tabIndex = 0;
    before.dataset.before = "";
    s.before(before);
    before.focus();
  });
  await page.keyboard.press("Tab");
  expect(await stage.evaluate((s) => s.contains(document.activeElement)), "Tab reaches it").toBe(true);
  return page.locator(":focus");
}
const words = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

// [kit page, specimen, why it is off]. A specimen "said above" is off for the line above it (#433).
const offSpecimens = [
  ["Button", "off, with the reason", "Locked while LIVE is on"],
  ["Button", "a play, off with the reason", "Engine not connected"],
  ["Button", "a toggle, off with the reason", "Engine not connected"],
  ["Pad", "off, with the reason", "Engine not connected"],
  ["Fader", "off, with the reason", "Engine not connected"],
  ["XY", "off, with the reason", "No moving lights"],
  ["XY", "colour, off", "This light has a colour wheel"],
  ["Picker", "choices, off", "No song plays"],
  ["Picker", "tabs, off", "Engine not connected"],
  ["Picker", "list, off", "Engine not connected"],
  ["Picker", "off", "This light has no gobos"],
  ["Field", "text, off", "Locked while LIVE is on"],
  ["Field", "search, off", "Engine not connected"],
  ["Field", "steps, off", "Engine not connected"],
  ["Item", "off, with the reason", "Engine not connected"],
  ["Item", "entry, off", "LIVE is on"],
  ["Block", "bar, off", "Engine not connected"],
  ["Block", "frame, off", "Locked while LIVE is on"],
  ["Handle", "edge, off", "Engine not connected"],
  ["Handle", "corner, off", "Locked while LIVE is on"],
  ["Button", "off, said above", "Engine not connected"],
  ["Button", "a lamp, off, said above", "Engine not connected"],
  ["Pad", "off, said above", "Engine not connected"],
  ["Fader", "off, said above", "Engine not connected"],
  ["XY", "off, said above", "Engine not connected"],
  ["Picker", "tabs, off, said above", "Engine not connected"],
  ["Picker", "list, off, said above", "Engine not connected"],
  ["Field", "search, off, said above", "Engine not connected"],
  ["Field", "steps, off, said above", "Engine not connected"],
  ["Item", "off, said above", "Engine not connected"],
  ["Block", "bar, off, said above", "Engine not connected"],
  ["Block", "frame, off, said above", "Engine not connected"],
  ["Handle", "edge, off, said above", "Engine not connected"],
] as const;
// Every way to act on a control. An off one does nothing on any of them.
// The pointer goes first: a key can scroll the page under it.
const ways = ["drag", "wheel", "click", "Enter", "Space", "ArrowUp", "ArrowRight", "Home", "Delete", "x"] as const;
for (const [part, says, why] of offSpecimens) {
  test(`#432 ${part} "${says}" keeps its Tab stop, says it is off and why, and does nothing`, { tag: "@r-why" }, async ({ page }) => {
    await page.goto(`/#/kit/${part}`);
    const stage = specimen(page, says).locator(".c-stage");
    await expect(stage.locator("[disabled]")).toHaveCount(0);
    const control = await tabInto(page, stage);
    await expect(control).toHaveAttribute("aria-disabled", "true");
    await expect(control).toHaveAccessibleDescription(why);
    await expect(control).not.toHaveAccessibleName(words(why));
    // Said once: under the control, or only in the line above it, with no line under the control (#433).
    expect((await stage.innerText()).split(why).length - 1, "said once").toBe(1);
    if (says.endsWith("said above")) await expect(stage.locator(".k-reason, .k-pad-runs")).toHaveCount(0);
    // What it shows, and how many gestures reached it (`data-heard`), stays as it is.
    const before = await stage.innerHTML();
    const box = await control.boundingBox();
    if (!box) throw new Error("the control is not on screen");
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    for (const way of ways) {
      if (way === "click") await control.click({ force: true });
      else if (way === "drag") {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 40, y - 40, { steps: 6 });
        await page.mouse.up();
      } else if (way === "wheel") {
        // To the control itself: a real wheel turn scrolls the page under the next click.
        await control.dispatchEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true });
      } else await control.press(way === "Space" ? " " : way);
      expect(await stage.innerHTML(), way).toBe(before);
    }
  });
}

test("#432 the list picker is a combobox that names its open list", { tag: "@r-access" }, async ({ page }) => {
  await page.goto("/#/console.autopilot.style");
  const box = frame(page, "alone").getByRole("combobox", { name: /Autopilot style/ });
  await expect(box).toHaveAttribute("aria-expanded", "false");
  const picked = await box.innerText();
  await box.focus();
  await page.keyboard.press("Enter");
  await expect(box).toHaveAttribute("aria-expanded", "true");
  const list = page.locator(`#${await box.getAttribute("aria-controls")}`);
  await expect(list).toHaveCount(1);
  await expect(list).toBeVisible();
  await expect(list).toHaveAttribute("role", "listbox");
  const active = async () => list.locator(`[id="${await box.getAttribute("aria-activedescendant")}"][role="option"]`);
  await expect(await active()).toHaveCount(1);
  const first = await box.getAttribute("aria-activedescendant");
  await page.keyboard.press("ArrowDown");
  expect(await box.getAttribute("aria-activedescendant")).not.toBe(first);
  await expect(await active()).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(box).toHaveAttribute("aria-expanded", "false");
  await expect(box).toHaveText(picked);
  await expect(sent(page, "alone")).toHaveText("Nothing sent yet");
});

test("#432 tabs whose picked one is off: Tab lands on the first open one, the arrows go on from there", { tag: "@r-access" }, async ({ page }) => {
  await page.goto("/#/kit/Picker");
  const stage = specimen(page, "tabs, the picked one off").locator(".c-stage");
  await expect(stage.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  const tab = await tabInto(page, stage);
  await expect(tab).toHaveAccessibleName("Songs");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toHaveAccessibleName("Looks");
  await expect(stage.getByRole("tab", { name: "Looks" })).toHaveAttribute("aria-selected", "true");
  await expect(stage.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus"), "the off one is passed over").toHaveAccessibleName("Songs");
});

test("#432 an arrow goes on from the focused option, not from the picked one", { tag: "@r-access" }, async ({ page }) => {
  await page.goto("/#/kit/Picker");
  const stage = specimen(page, "tabs, one option off").locator(".c-stage");
  await stage.getByRole("tab", { name: "In/Out" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toHaveAccessibleName("Console");
  await expect(stage.getByRole("tab", { name: "Console" })).toHaveAttribute("aria-selected", "true");
});

test("#432 tabs that are off keep one stop on the picked one, say why and pick nothing", { tag: "@r-why" }, async ({ page }) => {
  await page.goto("/#/kit/Picker");
  const stage = specimen(page, "tabs, off").locator(".c-stage");
  await expect(stage.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  const tab = await tabInto(page, stage);
  await expect(tab).toHaveAccessibleName("Console");
  for (const key of ["ArrowRight", "ArrowLeft", "Enter", " "]) await page.keyboard.press(key);
  await stage.getByRole("tab", { name: "Songs" }).click({ force: true });
  await expect(stage.getByRole("tab", { name: "Console" })).toHaveAttribute("aria-selected", "true");
});

test("#432 the action after off tabs keeps its Tab stop, says why and does nothing", { tag: "@r-why" }, async ({ page }) => {
  await page.goto("/#/kit/Picker");
  const stage = specimen(page, "tabs, off").locator(".c-stage");
  const add = stage.getByRole("button", { name: "Add page" });
  await expect(add).toHaveAttribute("aria-disabled", "true");
  await expect(add).toHaveAccessibleDescription("Engine not connected");
  const before = await stage.innerHTML();
  await add.click({ force: true });
  for (const key of ["Enter", " "]) await add.press(key);
  expect(await stage.innerHTML()).toBe(before);
});

test("#432 an off option of a choice that plays picks nothing on the way down", { tag: "@r-why" }, async ({ page }) => {
  await page.goto("/#/kit/Picker");
  const stage = specimen(page, "choices that play, one option off").locator(".c-stage");
  const double = stage.getByRole("radio", { name: "double" });
  await double.scrollIntoViewIfNeeded();
  const box = await double.boundingBox();
  if (!box) throw new Error("the option is not on screen");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(stage.getByRole("radio", { name: "half" })).toHaveAttribute("aria-checked", "true");
  await page.mouse.up();
  await expect(stage.getByRole("radio", { name: "half" })).toHaveAttribute("aria-checked", "true");
});

for (const says of ["cards, one option off", "one option off"]) {
  test(`#432 Picker "${says}": the off option is described by its own line, its name does not hold it`, { tag: "@r-why" }, async ({ page }) => {
    await page.goto("/#/kit/Picker");
    const option = specimen(page, says).locator('.k-pick-opt[aria-disabled="true"]');
    const why = (await option.locator(".k-reason").textContent()) ?? "";
    expect(why).not.toBe("");
    await expect(option).toHaveAccessibleDescription(why);
    await expect(option).not.toHaveAccessibleName(words(why));
  });
}

// The Show file form is not in the kit: its raw disabled elements wear kit classes.
test("#432 a raw disabled element with a kit class looks as off as an aria-disabled one", { tag: "@r-catalog" }, async ({ page }) => {
  await page.goto("/#/kit/Button");
  const looks = await page.evaluate((tags) => {
    const look = (html: string) => {
      const box = document.createElement("div");
      box.innerHTML = html;
      document.body.append(box);
      const s = getComputedStyle(box.firstElementChild as Element);
      const seen = [s.borderStyle, s.borderColor, s.color, s.backgroundColor].join(" ");
      box.remove();
      return seen;
    };
    return tags.map((tag) => [look(`<${tag} disabled>`), look(`<${tag} aria-disabled="true">`)]);
  }, ['button class="k-btn is-filled" data-kind="action" data-colour="plain"', 'input class="k-input"']);
  for (const [raw, off] of looks) expect(raw).toBe(off);
});

test("#432 an off search field shows no clear cross, and keeps its value", { tag: "@r-why" }, async ({ page }) => {
  await page.goto("/#/kit/Field");
  const input = specimen(page, "search, off").locator("input");
  const box = await input.boundingBox();
  if (!box) throw new Error("the field is not on screen");
  await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2); // where the clear cross stands
  await expect(input).toHaveValue("Wash");
  await input.focus();
  await page.keyboard.type("x");
  await page.keyboard.press("Escape");
  await input.evaluate((i: HTMLInputElement) => {
    i.value = "";
    i.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(input).toHaveValue("Wash");
});

test("#432 Enter in an off text field submits no form around it", { tag: "@r-why" }, async ({ page }) => {
  await page.goto("/#/kit/Field");
  const input = specimen(page, "text, off").locator("input");
  await input.evaluate((i) => {
    const form = document.createElement("form");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      document.body.dataset.submitted = "yes";
    });
    i.closest("label")?.replaceWith(form);
    form.append(i.closest("label") ?? i);
  });
  await input.focus();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => document.body.dataset.submitted)).toBeUndefined();
});

// ---- #433: the top bar says a lost engine once, and no control in it changes its width

const barSituations = SITUATIONS.filter((s) => s.id !== "window-closed");
const bar = (page: Page) => page.locator("[data-bar]");
async function seeTheBarIn(page: Page, name: string) {
  await page.locator('[data-top-bar-page] .k-list-button').click();
  await page.getByRole("option", { name, exact: true }).click();
  await expect(page.locator('[data-top-bar-page] .k-list-button')).toContainText(name);
}
/** Where each control of the bar is, by its row id: left edge and width in px. */
const placesIn = (page: Page): Promise<Record<string, { x: number; w: number }>> =>
  bar(page).locator("[data-control]").evaluateAll((all) =>
    Object.fromEntries(all.map((el) => [el.getAttribute("data-control") ?? "", { x: Math.round(el.getBoundingClientRect().left), w: Math.round(el.getBoundingClientRect().width) }])),
  );

test("#433 the Top bar page: each control is as wide in every situation, Row 2 fits, Row 1 shows its width, every description finds its line", { tag: "@r-steady" }, async ({ page }) => {
  await page.goto("/#/top-bar");
  await seeTheBarIn(page, "LIVE off");
  const usual = await placesIn(page);
  for (const { name } of barSituations) {
    await seeTheBarIn(page, name);
    const here = await placesIn(page);
    for (const [id, { w }] of Object.entries(here)) expect(w, `${id} in ${name}`).toBe(usual[id]?.w ?? w);
    const rows = await bar(page).locator(".c-bar-row").evaluateAll((all) =>
      all.map((row) => {
        const kids = [...row.querySelectorAll(":scope > *")].map((k) => k.getBoundingClientRect());
        const box = row.getBoundingClientRect();
        const gap = parseFloat(getComputedStyle(row).columnGap);
        return { right: box.right, last: Math.max(...kids.map((k) => k.right)), sum: kids.reduce((n, k) => n + k.width, 0) + gap * (kids.length - 1) };
      }),
    );
    expect(rows[1]?.last ?? Infinity, `Row 2 fits in ${name}`).toBeLessThanOrEqual(rows[1]?.right ?? 0);
    const shown = Number(/Row 1 is ([\d,]+) px/.exec(await page.locator("[data-row-width]").innerText())?.[1]?.replace(/,/g, ""));
    expect(Math.abs(shown - (rows[0]?.sum ?? 0)), `Row 1 says ${shown} px in ${name}`).toBeLessThanOrEqual(1);
    const unsaid = await bar(page).locator("[aria-describedby]").evaluateAll((all) =>
      all.flatMap((el) => (el.getAttribute("aria-describedby") ?? "").split(" ").filter((id) => !document.getElementById(id)?.textContent?.trim())),
    );
    expect(unsaid, name).toEqual([]);
  }
});

test("#433 without the engine the bar says it once, in the banner. Every off control points there, Blackout and the lamps stay where they are", { tag: ["@r-why", "@r-steady"] }, async ({ page }) => {
  await page.goto("/#/top-bar");
  await seeTheBarIn(page, "LIVE off");
  const usual = await placesIn(page);
  await seeTheBarIn(page, "Engine not connected");
  expect((await bar(page).innerText()).split("Engine not connected").length - 1).toBe(1);
  await expect(bar(page).locator(".c-bar-end")).toContainText("Engine not connected");
  const offs = bar(page).locator('[aria-disabled="true"]');
  expect(await offs.count()).toBeGreaterThan(5);
  for (const off of await offs.all()) await expect(off).toHaveAccessibleDescription("Engine not connected");
  const here = await placesIn(page);
  for (const id of ["top.blackout", "top.indicator.dj", "top.indicator.recording", "top.indicator.autopilot", "top.indicator.lock"]) expect(here[id], id).toEqual(usual[id]);
});

// [situation, what the trouble chip at the end of Row 2 says: nothing when it is not there]
const troubles = [
  ["LIVE off", ""],
  ["Engine not connected", "Engine not connected"],
  ["Nothing patched", "No lights connected"],
  ["An output lost", "Output lost"],
] as const;
for (const [name, says] of troubles) {
  test(`#433 the trouble chip in "${name}" ${says ? `says "${says}"` : "is not there"}`, { tag: "@r-visible" }, async ({ page }) => {
    await page.goto("/#/top-bar");
    await seeTheBarIn(page, name);
    const chip = bar(page).locator('.c-bar-end [data-control="top.trouble"]');
    if (says) await expect(chip).toContainText(says);
    else await expect(chip).toHaveCount(0);
  });
}

test("#433 the Learn bar says the step, the Learn button keeps its width", { tag: ["@f-midi", "@r-steady"] }, async ({ page }) => {
  await page.goto("/#/top-bar");
  await seeTheBarIn(page, "LIVE off");
  const learnBar = bar(page).locator(".c-bar-learn");
  const learn = bar(page).locator('[data-control="top.learn"] button');
  const width = await learn.evaluate((b) => b.getBoundingClientRect().width);
  await expect(learnBar).toHaveCount(0);
  await seeTheBarIn(page, "Learn mode");
  await expect(learnBar).toHaveText("Pick a control");
  await seeTheBarIn(page, "LIVE off");
  // Held, Learn picks itself and waits for the hardware.
  const box = await learn.boundingBox();
  if (!box) throw new Error("Learn is not on screen");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(500);
  await page.mouse.up();
  await expect(learnBar).toHaveText("Move a control on the hardware");
  expect(await learn.evaluate((b) => b.getBoundingClientRect().width)).toBe(width);
  await learn.click();
  await expect(learnBar).toHaveCount(0);
});

const press = {
  Blackout: '[data-control="top.blackout"] button',
  Tap: '[data-control="top.tap"] button',
  "a tab": '[data-control="top.workspaces"] [role="tab"] >> nth=1',
  Learn: '[data-control="top.learn"] button',
} as const;
// [the presses in Learn mode, what the Learn bar says after them: nothing when Learn has ended] (the learn machine: pick, wait, off)
const learnPicks: [readonly (keyof typeof press)[], string][] = [
  [["Blackout"], "Move a control on the hardware"],
  [["a tab"], "Move a control on the hardware"],
  [["Blackout", "Tap"], "Move a control on the hardware"],
  [["Learn", "Blackout"], ""],
];
for (const [presses, says] of learnPicks) {
  test(`#433 in Learn mode, after a press on ${presses.join(", then ")}, the Learn bar ${says ? `says "${says}"` : "is not there"}`, { tag: "@f-midi" }, async ({ page }) => {
    await page.goto("/#/top-bar");
    await seeTheBarIn(page, "Learn mode");
    const learnBar = bar(page).locator(".c-bar-learn");
    await expect(learnBar).toHaveText("Pick a control");
    for (const name of presses) await bar(page).locator(press[name]).click();
    if (!says) return expect(learnBar).toHaveCount(0);
    await expect(learnBar).toHaveText(says);
    await expect(bar(page).locator(press.Learn)).toContainText("Step 2 of 2");
  });
}

test("#433 top.tempo.source from the feed: the box of the button under the words is not seen, holds the words, and is no button", { tag: ["@f-tempo", "@r-steady"] }, async ({ page }) => {
  await page.goto("/#/top.tempo.source");
  const stage = frame(page, "state:from the feed").locator(".c-stage");
  await expect(stage).toContainText("from VirtualDJ");
  await expect(stage.locator("button")).toBeHidden();
  await expect(stage.getByRole("button")).toHaveCount(0);
  const [words, box] = [await stage.locator(".k-status").boundingBox(), await stage.locator("button").boundingBox()];
  expect((words?.y ?? -1) >= (box?.y ?? 0) && (words?.y ?? 0) + (words?.height ?? Infinity) <= (box?.y ?? 0) + (box?.height ?? 0), "the words are on the box").toBe(true);
});

test("#433 in Row 1 each control is as wide as alone on its own page: the page does not shrink or clip it", { tag: "@r-steady" }, async ({ page }) => {
  await page.goto("/#/top-bar");
  await seeTheBarIn(page, "LIVE off");
  const onBar = await placesIn(page);
  const first = await bar(page).locator('[data-row="1"] [data-control]').evaluateAll((all) => all.map((el) => el.getAttribute("data-control") ?? ""));
  expect(first.length).toBeGreaterThan(5);
  for (const id of first) {
    await page.goto(`/#/${id}`);
    const alone = await frame(page, "alone").locator(".c-stage > *").first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
    expect(onBar[id]?.w, id).toBe(alone);
  }
});

// [window width in px, the index is there]: below 1,381 px the index folds, so the bar starts at the left edge of the window.
const windows = [
  [1024, false],
  [1380, false],
  [1400, true],
] as const;
for (const [width, index] of windows) {
  test(`#433 in a window of ${width} px the bar is whole on screen, the index is ${index ? "there" : "folded"}, the banner ends Row 2, the lamps are on screen`, { tag: "@r-visible" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 });
    await page.goto("/#/top-bar");
    await seeTheBarIn(page, "Engine not connected");
    await expect(page.locator(".c-index")).toBeVisible({ visible: index });
    const box = await bar(page).boundingBox();
    expect({ x: box?.x, width: box?.width }).toEqual({ x: index ? 324 : 0, width: 1024 });
    expect((box?.y ?? 0) + (box?.height ?? Infinity), "the bar is above the bottom of the window").toBeLessThanOrEqual(768);
    const row = await bar(page).locator('[data-row="2"]').boundingBox();
    const banner = await bar(page).locator('[data-control="top.trouble"]').boundingBox();
    expect(Math.round((banner?.x ?? 0) + (banner?.width ?? 0)), "the banner ends Row 2").toBe(Math.round((row?.x ?? 0) + (row?.width ?? 0)));
    for (const id of ["top.trouble", "top.indicator.dj", "top.indicator.recording", "top.indicator.autopilot", "top.indicator.lock"]) {
      const it = await bar(page).locator(`[data-control="${id}"]`).boundingBox();
      expect((it?.x ?? -1) >= 0 && (it?.x ?? 0) + (it?.width ?? Infinity) <= width, `${id} is on screen`).toBe(true);
    }
  });
}

test("#433 with the index folded, the crumb of the Top bar page goes back to the index", { tag: "@r-catalog" }, async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/#/top-bar");
  await page.locator("[data-top-bar-page] .c-crumb").getByRole("link", { name: "Every screen" }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator(".c-index")).toBeVisible();
});
