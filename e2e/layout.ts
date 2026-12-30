// The bar and the layouts of the desk (DESK-BAR, A 66, A 67).
// The bar holds Blackout, the layout buttons, Release and the Grand Master. The line under the bar holds Arrange and Lock (ARRANGE-SIZE). A layout button shows its layout and has `aria-pressed`.
// `showLayout` and `useLayout` read the layout that shows (LAYOUT-READ): one check in one page evaluation, so each workflow test checks each layout that it uses.
import { expect, type Locator, type Page } from "@playwright/test";
import { framePeriod, query, send } from "./api";
import type { Clock } from "./engine";
import { afterTransitions, fitted, settled } from "./settled";

/** The layouts of the desk, in the order of their buttons in the bar. */
export const LAYOUTS = ["Show", "Programmer", "Patch", "Outputs", "Stage"] as const;
export type Layout = (typeof LAYOUTS)[number];

/** The window of the app as it opens (`shell/src/main.rs`). */
export const APP_WINDOW = { width: 1280, height: 800 };
/** A small window beside another app. The bar has 2 rows in it (UI-FRAME). */
export const SMALL_WINDOW = { width: 640, height: 420 };
/** The windows in which the bar has another shape: one row, 2 rows on the half of a wide screen, 2 rows with 2 lines of layout buttons, and 2 rows with one line of them (UI-FRAME). */
export const BAR_WINDOWS = [APP_WINDOW, { width: 864, height: 800 }, { width: 640, height: 800 }, SMALL_WINDOW];

/** The bar of the desk. */
export const barOf = (page: Page) => page.getByTestId("bar");

/** The line under the bar: it holds the tools of the layout, Arrange and Lock (ARRANGE-SIZE). */
export const toolsOf = (page: Page) => page.getByTestId("tools");

/** The button Lock in the line under the bar. */
export const lockOf = (page: Page) => toolsOf(page).getByRole("button", { name: "Lock", exact: true });

/** The button Undo in the line under the bar. */
export const undoOf = (page: Page) => toolsOf(page).getByRole("button", { name: "Undo", exact: true });

/** The values of the programmer are steps of Undo too. Takes back those that came after the last change of the show. */
export async function undoValues(page: Page) {
  const engine = new URL(page.url()).searchParams.get("engine")!.replace(/^ws:\/\/|\/api$/g, "");
  while ((await query(engine)).steps.undo?.of === "Values") expect(["Accepted", "Kept"]).toContain(await send(engine, "Undo"));
}

/** Presses Undo, which has a change to take back: the desk gives no refusal. The caller then checks what came back. */
export async function pressUndo(page: Page) {
  await expect(undoOf(page), "Undo has a change to take back").not.toHaveAttribute("aria-disabled", "true");
  await undoOf(page).click();
  await expect(toolsOf(page).getByRole("alert")).toHaveCount(0);
}

/** What the operator presses, moves or types in. */
const CONTROLS = 'button, input:not([type="hidden"]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

/** A field with a value of one line. */
const FIELDS = 'select, input:not([type="hidden"], [type="range"], [type="checkbox"], [type="radio"], [type="color"], [type="file"], [type="button"], [type="submit"])';

/**
 * The faults of the layout that shows, in words, with no fault when the list is empty. One page evaluation reads the page:
 * - each view is in its region of the layout, and no view covers another view or the bar;
 * - each control in the bar and the line under it is in the window and not covered. A scroll reaches each layout button and each group master, and Blackout, Release, the Grand Master and the lit layout button need no scroll (UI-FRAME);
 * - each group master below 100% has its button in full in the bar with no scroll, or the bar says how many of them there are, for example "6 below 100%" (MASTERS-SEEN);
 * - the parts of the bar, Blackout, the layout buttons, Release and the Grand Master, are in one row. The bar is as high as its tallest part, and the layout buttons are on 2 lines at most. So the bar takes little room from the views (BAR-ROW). A bar narrower than 60rem has 2 rows: one with Blackout, Release and the Grand Master, and one with the layout buttons (UI-FRAME);
 * - the layout buttons start at the left of their place, and each control in the bar, in the line under it and in the Layout options is at least `--target` high and wide (UI-FRAME);
 * - no text is under the frame at the edge of the window that shows the tool that is on (UI-FRAME);
 * - each control in a view can be reached in its region with a scroll, and no view overflows to the side. While Arrange is on, a cover on each view takes the press on purpose, so the check presses the cover and not the controls under it;
 * - each group master fader in Masters shows in full in the region of its view, and so does each control and each text of a strip, a view with 1 row, in Masters, Running and Execute, with no scroll (REGION-FIT). In each other strip that is built from the parts of the kit, they are in full in the height of the row (UI-PARTS);
 * - each view shows one head. Each head has the same height, and the first item in each slot of a view has the same inset. Only the drawing in the body of a canvas has no inset: its empty text and its other slots have it. Each set of choices shows its name (UI-PARTS, UI-EXECUTE);
 * - the refusal of a canvas lies over it, as in each view (UI-EXECUTE);
 * - the tools, the body, the side and the foot of a view lie beside or under each other, also in a low region (UI-EXECUTE);
 * - a line of a view that scrolls to the side has room for the ring of the focus over and under its press places, so no edge cuts the ring (UI-EXECUTE);
 * - each button and each choice of a view and of the region at the right edge is at least `--target` high and wide, except in a place with the mark `data-compact` and in a strip. In Execute the mark is only on a place where press places share one cell, for example Go and Back or the palettes of a group, and not on the cell (UI-EXECUTE);
 * - the region at the right edge, with the options of the tool that is on, is in the window, covers no view and no bar, and each control in it is reached as a control in a view is (ARRANGE-READ). Each content of it is a view: its head shows, and its body is the one part that scrolls (UI-PARTS);
 * - each part of a view is a part of the kit, so no view has a layout rule of its own. A canvas and a drawing have classes of their own (UI-PARTS);
 * - each free cell, while Arrange is on, is in the window and not covered, so a press on it takes it (ARRANGE-READ);
 * - each text shows in full. A hidden text is not read. A text that ends with an ellipsis on purpose is not cut to its side. The name that the desk gives to a cue stack, for example "Cue stack 1", and the value of a fader in Execute never end with an ellipsis (STACK-LABEL-FIT). A note that the operator types does;
 * - each text on a control, on or off, can be read: its colour has a contrast of 4.5 to 1 with its ground (WCAG 2.2, 1.4.3), also on a filled control (UI-BASE) and on the colour of a cue stack (STACK-COLOUR). So can each text in the cell of a fader in Execute, also when Cue stack options or Move select the cell (STACK-LABEL-FIT);
 * - each text, and the value of each field, is in one of the 2 fonts and in one of the 4 sizes of the desk (UI-BASE). The tokens come from the root of the page. A text in a cell of Execute may also have a size between 10 px (A 95) and the smallest text that the operator reads, `--text-md` (UI-EXECUTE);
 * - each list with dots has room for them at its side, so no edge cuts them (UI-BASE);
 * - each control has its border in its width and height, and a field is as high as a button, `--target` (UI-BASE). A field with the mark `data-compact` and a field of a strip may be lower.
 */
const faultsOf = (page: Page): Promise<string[]> =>
  page.evaluate(async ({ controls, fields }) => {
    await document.fonts.ready;
    type Box = { left: number; top: number; right: number; bottom: number };
    const SLACK = 1;
    const faults: string[] = [];
    const boxOf = (element: Element): Box => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    /** The box inside the border of an element: the part that it clips to. */
    const innerOf = (element: Element): Box => {
      const { left, top } = boxOf(element);
      return { left: left + element.clientLeft, top: top + element.clientTop, right: left + element.clientLeft + element.clientWidth, bottom: top + element.clientTop + element.clientHeight };
    };
    const overlap = (a: Box, b: Box) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > SLACK && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > SLACK;
    const inside = (a: Box, b: Box) => a.left >= b.left - SLACK && a.top >= b.top - SLACK && a.right <= b.right + SLACK && a.bottom <= b.bottom + SLACK;
    const nameOf = (element: Element | null) =>
      element ? (element.getAttribute("aria-label") || element.getAttribute("data-view") || element.textContent?.trim().replace(/\s+/g, " ") || element.tagName.toLowerCase()).slice(0, 40) : "nothing";
    /** An element is the control, or inside it. */
    const takes = (control: Element, hit: Element | null) => hit !== null && (hit === control || control.contains(hit));
    const controlsIn = (parent: Element) => [...parent.querySelectorAll(controls)].filter((control) => control.checkVisibility({ visibilityProperty: true }));
    const centreOf = (box: Box): [number, number] => [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
    /** The colour as red, green, blue and alpha: the canvas reads each syntax that the page uses, also color-mix. */
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgbaOf = (colour: string): [number, number, number, number] => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
      const [red, green, blue, alpha] = canvas.getImageData(0, 0, 1, 1).data;
      return [red, green, blue, alpha / 255];
    };
    const over = (top: [number, number, number, number], under: [number, number, number]): [number, number, number] => [0, 1, 2].map((at) => top[at] * top[3] + under[at] * (1 - top[3])) as [number, number, number];
    /** The colour of the ground of an element: the layers of background from the element up to the first layer with no alpha. */
    const groundOf = (element: Element): [number, number, number] => {
      const layers: Array<[number, number, number, number]> = [];
      for (let up: Element | null = element; up; up = up.parentElement) {
        const layer = rgbaOf(getComputedStyle(up).backgroundColor);
        if (layer[3] > 0) layers.push(layer);
        if (layer[3] === 1) break;
      }
      return layers.reduceRight((under, layer) => over(layer, under), [255, 255, 255] as [number, number, number]);
    };
    /** The relative luminance of a colour (WCAG 2.2). */
    const lightOf = (colour: [number, number, number]) => {
      const [red, green, blue] = colour.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const contrastOf = (element: Element) => {
      const ground = groundOf(element);
      const [high, low] = [lightOf(over(rgbaOf(getComputedStyle(element).color), ground)), lightOf(ground)].sort((a, b) => b - a);
      return (high + 0.05) / (low + 0.05);
    };

    /** Each part of `root` around `element` that scrolls. */
    const scrollersOf = (element: Element, root: Element) => {
      const scrollers: Element[] = [];
      for (let parent = element.parentElement; parent && parent !== root.parentElement; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (/auto|scroll/.test(style.overflowX + style.overflowY)) scrollers.push(parent);
      }
      return scrollers;
    };
    /** What `read` gives. A scroll that it makes in `scrollers` goes back after it. */
    const scrolling = <T>(scrollers: Element[], read: () => T): T => {
      const before = scrollers.map((scroller) => [scroller, scroller.scrollLeft, scroller.scrollTop] as const);
      const found = read();
      for (const [scroller, left, top] of before) {
        scroller.scrollLeft = left;
        scroller.scrollTop = top;
      }
      return found;
    };
    /** The box of `element` with each part of `root` around it at its start: a scroll that an earlier press made does not count. */
    const atStart = (element: Element, root: Element) => {
      const scrollers = scrollersOf(element, root);
      return scrolling(scrollers, () => {
        for (const scroller of scrollers) {
          scroller.scrollLeft = 0;
          scroller.scrollTop = 0;
        }
        return boxOf(element);
      });
    };
    /** The box of `control` after the operator scrolls to it, and what takes the press in the middle of the part of it that is in `region`: the control goes to the middle of each part of `root` that scrolls. */
    const pressAt = (control: Element, root: Element, region: Box) => {
      const scrollers = scrollersOf(control, root);
      return scrolling(scrollers, () => {
        for (const scroller of scrollers) {
          const [x, y] = centreOf(boxOf(control));
          const [middleX, middleY] = centreOf(innerOf(scroller));
          if (!inside({ left: x, top: y, right: x, bottom: y }, innerOf(scroller))) {
            scroller.scrollLeft += x - middleX;
            scroller.scrollTop += y - middleY;
          }
        }
        const shown = boxOf(control);
        const point = centreOf({ left: Math.max(shown.left, region.left), top: Math.max(shown.top, region.top), right: Math.min(shown.right, region.right), bottom: Math.min(shown.bottom, region.bottom) });
        return { shown, hit: document.elementFromPoint(...point) };
      });
    };

    const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const familyOf = (list: string) => list.split(",")[0].trim().replace(/^["']|["']$/g, "");
    const fonts = ["--font-ui", "--font-display"].map((name) => familyOf(token(name)));
    const sizes = ["--text-sm", "--text-md", "--display-sm", "--display-md"].map((name) => parseFloat(token(name)));
    const [leastInCell, mostInCell] = [10, parseFloat(token("--text-md"))];
    /** The text `words` of `element` has a font and a size of the desk. A text in a cell of Execute gets smaller with its cell, down to 10 px (A 95). */
    const readType = (element: Element, words: string) => {
      const style = getComputedStyle(element);
      const family = familyOf(style.fontFamily);
      const size = parseFloat(style.fontSize);
      if (!fonts.includes(family)) faults.push(`The text "${words.slice(0, 40)}" is in the font ${family}, and the desk has ${fonts.join(" and ")}`);
      const fits = element.closest('[data-view="Execute"] [role="gridcell"]') !== null && size >= leastInCell && size <= mostInCell;
      if (!fits && !sizes.some((each) => Math.abs(each - size) < 0.01)) faults.push(`The text "${words.slice(0, 40)}" has a size of ${size}px, and the desk has ${sizes.join(", ")}px`);
    };
    /** The text `words` of `element` can be read, when it is on a control or in the cell of a fader. A button changes its colour in a transition, so the check takes each transition to its end. */
    const readContrast = (element: Element, words: string) => {
      const control = element.closest('button, [role="radio"], [role="tab"], [role="option"]');
      const cell = element.closest('[data-view="Execute"] [role="gridcell"]');
      if (!control && !cell?.querySelector('[role="slider"]')) return;
      for (const animation of control?.getAnimations() ?? []) animation.finish();
      const contrast = contrastOf(element);
      const where = cell ? (cell.getAttribute("aria-label") ?? "Execute") : (element.closest("[data-view]")?.getAttribute("data-view") ?? "the desk");
      if (contrast < 4.5) faults.push(`The text "${words.slice(0, 40)}" in ${where} has a contrast of ${contrast.toFixed(2)} to 1 with its ground`);
    };

    // The views: each one is in its region of the grid of the layout, and apart from the others and from the bar.
    const layout = document.querySelector('[data-testid="layout"]');
    const panes = [...document.querySelectorAll<HTMLElement>("[data-view]")].filter((pane) => pane.checkVisibility());
    // The region at the right edge shows the options of the tool that is on. It is not a view: it has no region in the grid, and no view is under it.
    const EDGE = "the region at the right edge";
    const edges = [...document.querySelectorAll<HTMLElement>('[data-testid="options-edge"]')].filter((edge) => edge.checkVisibility());
    const bars = [...document.querySelectorAll('[data-testid="bar"], [data-testid="tools"]')].filter((bar) => bar.checkVisibility());
    const regionOf = (pane: Element): Box | undefined => {
      if (!layout) return undefined;
      const grid = getComputedStyle(layout);
      const own = getComputedStyle(pane);
      const [columns, rows] = [grid.gridTemplateColumns, grid.gridTemplateRows].map((list) => list.split(" ").map(parseFloat));
      const [across, down, gapX, gapY] = [parseInt(own.gridColumnEnd.replace("span", "")) || 1, parseInt(own.gridRowEnd.replace("span", "")) || 1, parseFloat(grid.columnGap) || 0, parseFloat(grid.rowGap) || 0];
      const [column, row] = [(parseInt(own.gridColumnStart) || 1) - 1, (parseInt(own.gridRowStart) || 1) - 1];
      const sum = (tracks: number[]) => tracks.reduce((all, track) => all + track, 0);
      const inner = innerOf(layout);
      const left = inner.left + parseFloat(grid.paddingLeft) + sum(columns.slice(0, column)) + gapX * column;
      const top = inner.top + parseFloat(grid.paddingTop) + sum(rows.slice(0, row)) + gapY * row;
      return { left, top, right: left + sum(columns.slice(column, column + across)) + gapX * (across - 1), bottom: top + sum(rows.slice(row, row + down)) + gapY * (down - 1) };
    };
    panes.forEach((pane, at) => {
      const region = regionOf(pane);
      if (region && !inside(boxOf(pane), region)) faults.push(`${nameOf(pane)} is not in its region`);
      for (const other of panes.slice(at + 1)) if (overlap(boxOf(pane), boxOf(other))) faults.push(`${nameOf(pane)} covers ${nameOf(other)}`);
      for (const bar of bars) if (overlap(boxOf(pane), boxOf(bar))) faults.push(`${nameOf(pane)} covers the ${bar.getAttribute("data-testid")}`);
      for (const edge of edges) if (overlap(boxOf(pane), boxOf(edge))) faults.push(`${nameOf(pane)} covers ${EDGE}`);
    });
    for (const edge of edges) {
      if (!inside(boxOf(edge), { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight })) faults.push(`${EDGE} is not in the window`);
      for (const bar of bars) if (overlap(boxOf(edge), boxOf(bar))) faults.push(`${EDGE} covers the ${bar.getAttribute("data-testid")}`);
    }

    // The bar and the line under it: each control is in the window, and the press on it takes it. A part of the bar can scroll when it is full, but Blackout, Release, the Grand Master and the lit layout button show with no scroll (UI-FRAME).
    const screen: Box = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const layoutGroup = document.querySelector('[data-testid="bar"] [role="group"][aria-label="Layouts"]');
    /** Blackout, Release and the Grand Master. */
    const isMain = (control: Element) => !layoutGroup?.contains(control) && /^(Blackout|Release|Grand Master)/.test(nameOf(control));
    for (const bar of bars) {
      const where = bar.getAttribute("data-testid");
      for (const control of controlsIn(bar)) {
        const stays = isMain(control) || (layoutGroup?.contains(control) === true && control.getAttribute("aria-pressed") === "true");
        const { shown, hit } = pressAt(control, bar, screen);
        if (stays && !scrollersOf(control, bar).every((scroller) => inside(boxOf(control), innerOf(scroller)))) faults.push(`${nameOf(control)} in ${where} needs a scroll`);
        else if (!inside(shown, screen)) faults.push(`${nameOf(control)} in ${where} is not in the window`);
        else if (!takes(control, hit)) faults.push(`${nameOf(control)} in ${where} is covered by ${nameOf(hit)}`);
      }
    }

    // The bar keeps its parts in one row: each part shares its height with the part before it. The bar is as high as its tallest part, and the layout buttons are on 2 lines at most, so the views keep their room (BAR-ROW).
    // A bar with less than 60rem of room has 2 rows. Blackout, Release and the Grand Master are in one row, and the layout buttons have a row of their own. More layout buttons than fit on 2 lines scroll (UI-FRAME).
    const main = bars.find((bar) => bar.getAttribute("data-testid") === "bar");
    if (main) {
      // A part has a control: a refusal that lies over the bar is no part.
      const parts = [...main.children].filter((part) => controlsIn(part).length > 0 && part.checkVisibility() && boxOf(part).right - boxOf(part).left > SLACK && boxOf(part).bottom - boxOf(part).top > SLACK);
      /** The name of a part: its own label, or the label of a control in it, or its first text. */
      const partName = (part: Element) => {
        const first = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
        let words = "";
        for (let node = first.nextNode(); node && !words; node = first.nextNode()) words = node.textContent?.trim() ?? "";
        return part.getAttribute("aria-label") ?? part.querySelector("[aria-label]")?.getAttribute("aria-label") ?? (words || nameOf(part));
      };
      const style = getComputedStyle(main);
      const narrow = main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) < 60 * parseFloat(getComputedStyle(document.documentElement).fontSize);
      const row = narrow ? controlsIn(main).filter(isMain) : parts;
      row.slice(1).forEach((part, at) => {
        const [before, now] = [boxOf(row[at]), boxOf(part)];
        if (Math.min(before.bottom, now.bottom) - Math.max(before.top, now.top) <= SLACK) faults.push(`${partName(row[at])} and ${partName(part)} in the bar are not in one row`);
      });
      const heightOf = (part: Element) => boxOf(part).bottom - boxOf(part).top;
      const [own, others] = [true, false].map((layouts) => Math.max(0, ...parts.filter((part) => part.contains(layoutGroup) === layouts).map(heightOf)));
      const room = narrow ? others + (parseFloat(style.rowGap) || 0) + own : Math.max(others, own);
      if (main.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) > room + SLACK) faults.push(`The bar is taller than ${narrow ? "its 2 rows" : "its tallest part"}`);
      const buttons = layoutGroup ? controlsIn(layoutGroup) : [];
      let lines = 0;
      let line = Number.NEGATIVE_INFINITY;
      for (const button of buttons) {
        const at = atStart(button, main);
        if (at.top > line + (at.bottom - at.top) / 2 && scrollersOf(button, main).every((scroller) => overlap(at, innerOf(scroller)))) {
          lines += 1;
          line = at.top;
        }
      }
      if (lines > 2) faults.push(`The layout buttons in the bar are on ${lines} lines: 2 lines at most`);
      // A button of a group master ends with its percent. The words give the number of all group masters below 100%, also of the ones that show.
      const inView = (part: Element) => inside(boxOf(part), screen) && scrollersOf(part, main).every((scroller) => inside(boxOf(part), innerOf(scroller)));
      const low = controlsIn(main).filter((control) => !layoutGroup?.contains(control) && /\d%$/.test(control.getAttribute("aria-label") ?? ""));
      const words = `${low.length} below 100%`;
      const said = [...main.querySelectorAll("*")].some((part) => part.textContent?.trim() === words && part.checkVisibility({ visibilityProperty: true }) && inView(part));
      if (!said) for (const control of low) if (!inView(control)) faults.push(`${nameOf(control)} in bar is out of view, and the bar does not say ${words}`);
      if (layoutGroup && buttons.length > 0 && Math.abs(atStart(buttons[0], main).left - innerOf(layoutGroup).left - parseFloat(getComputedStyle(layoutGroup).paddingLeft)) > SLACK) faults.push("The layout buttons in the bar do not start at the left");
    }

    // A view, and the region at the right edge: no part of it overflows to the side, and a scroll in its region reaches each control.
    for (const pane of [...panes, ...edges]) {
      const view = edges.includes(pane) ? EDGE : nameOf(pane);
      const strip = pane.getAttribute("data-size") === "strip";
      // A strip that is built from the parts of the kit scrolls to the side on purpose.
      for (const part of [pane, ...pane.children, ...(strip ? [] : pane.querySelectorAll(":scope .k-view > :is(.k-view-body, .k-view-side)"))]) {
        const style = getComputedStyle(part);
        if ((style.overflowX === "auto" || style.overflowX === "scroll") && part.scrollWidth > part.clientWidth + SLACK) faults.push(`${view} overflows to the side`);
      }
      // While Arrange is on, a cover on the view takes the press on purpose.
      const covered = pane.querySelector(":scope > .cover") !== null;
      for (const control of controlsIn(pane)) {
        if (covered && !control.matches(".cover")) continue;
        const region = boxOf(pane);
        const { shown, hit } = pressAt(control, pane, region);
        if (!overlap(shown, region)) faults.push(`${nameOf(control)} in ${view} is not reached with a scroll`);
        else if (!takes(control, hit)) faults.push(`${nameOf(control)} in ${view} is covered by ${nameOf(hit)} after a scroll`);
      }
    }

    // A group master fader in Masters shows in full in the region of its view. So does each control and each text of a strip in Masters, Running and Execute, with no scroll (REGION-FIT, A 82).
    // Each control and each text of another strip that is built from the parts of the kit, also its refusal, is in full in the height of its row, and a scroll to the side reaches it (UI-PARTS).
    // A scroll that an earlier press made does not count: each part that scrolls is at its start when the box is read.
    for (const pane of panes) {
      const view = nameOf(pane);
      const whole = ["Masters", "Running", "Execute"].includes(pane.getAttribute("data-view") ?? "");
      if (!whole && !pane.querySelector(":scope > .k-view")) continue;
      const region = whole ? boxOf(pane) : { ...boxOf(pane), left: Number.NEGATIVE_INFINITY, right: Number.POSITIVE_INFINITY };
      for (const slider of pane.getAttribute("data-view") === "Masters" ? pane.querySelectorAll('[role="slider"]') : []) {
        if (!slider.checkVisibility()) continue;
        // The box of a fader gets shorter than its parts when they have no room, so each part counts.
        const fader = slider.closest(".k-fader") ?? slider;
        const parts = [fader, ...fader.children].filter((part) => part.checkVisibility());
        if (!parts.every((part) => inside(atStart(part, pane), region))) faults.push(`The fader "${(slider.getAttribute("aria-label") ?? "").slice(0, 40)}" is not in full in ${view}`);
      }
      if (pane.getAttribute("data-size") !== "strip") continue;
      for (const element of pane.querySelectorAll(":scope *")) {
        if (!element.checkVisibility() || element.closest(".cover")) continue;
        const at = boxOf(element);
        if (at.right - at.left <= SLACK || at.bottom - at.top <= SLACK) continue;
        const words = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "");
        if ((element.matches(controls) || words) && !inside(atStart(element, pane), region)) faults.push(`${nameOf(element)} in ${view} is not in full in its strip`);
      }
    }

    // Each view has the same frame: its head is as high as each other head, and the first item of each of its slots has the same inset. A strip has no head and no inset (UI-PARTS).
    // The drawing in the body of a canvas has no inset. The empty text of a canvas has it, and so have its other slots (UI-EXECUTE).
    const [headHeight, inset] = ["--head", "--sp-2"].map((name) => parseFloat(token(name)));
    const ring = parseFloat(token("--frame")) + parseFloat(token("--rule"));
    for (const pane of [...panes, ...edges]) {
      const view = edges.includes(pane) ? EDGE : nameOf(pane);
      for (const head of pane.querySelectorAll(".k-view-head")) {
        const { top, bottom } = boxOf(head);
        if (head.checkVisibility() && Math.abs(bottom - top - headHeight) > SLACK) faults.push(`The head of ${view} is ${Math.round(bottom - top)}px high, and each head is ${headHeight}px high`);
      }
      for (const alert of pane.querySelectorAll('.k-view[data-canvas] [role="alert"]')) {
        if (alert.checkVisibility() && !alert.closest(".k-view-over")) faults.push(`The refusal "${nameOf(alert)}" does not lie over the canvas ${view}`);
      }
      if (pane.getAttribute("data-size") === "strip") continue;
      // Only the head stays over the other slots while a view scrolls (UI-EXECUTE).
      for (const frame of pane.querySelectorAll(".k-view")) {
        const slots = ["tools", "body", "side", "foot"].flatMap((name) => [...frame.children].filter((slot) => slot.matches(`.k-view-${name}`) && slot.checkVisibility()).map((slot) => ({ name, box: boxOf(slot) })));
        for (const [at, one] of slots.entries())
          for (const other of slots.slice(at + 1)) if (overlap(one.box, other.box)) faults.push(`The ${one.name} and the ${other.name} of ${view} lie over each other`);
      }
      // The ring of the focus is outside of a press place, and a line that scrolls to the side cuts what is over and under it (UI-EXECUTE).
      for (const control of controlsIn(pane))
        for (const line of scrollersOf(control, pane)) {
          const [at, room] = [boxOf(control), innerOf(line)];
          if (getComputedStyle(line).overflowY === "hidden" && Math.min(at.top - room.top, room.bottom - at.bottom) < ring - SLACK) faults.push(`The ring of the focus on ${nameOf(control)} in ${view} is cut`);
        }
      const heads = [...pane.querySelectorAll(".k-view-head")].filter((head) => head.checkVisibility()).length;
      if (panes.includes(pane as HTMLElement) && heads !== 1) faults.push(`${view} shows ${heads} heads, and each view shows one`);
      for (const slot of pane.querySelectorAll(".k-view > :is(.k-view-tools, .k-view-body, .k-view-side, .k-view-foot)")) {
        const first = [...slot.children].find((item) => item.checkVisibility() && boxOf(item).right - boxOf(item).left > SLACK);
        if (!first || (slot.matches("[data-canvas] > .k-view-body") && !first.matches(".k-note"))) continue;
        const [item, edge] = [boxOf(first), innerOf(slot)];
        const [left, top] = [item.left - edge.left + slot.scrollLeft, item.top - edge.top + slot.scrollTop];
        if ([left, top].some((each) => Math.abs(each - inset) > SLACK)) faults.push(`${nameOf(first)} in ${view} has an inset of ${Math.round(left)}px and ${Math.round(top)}px, and each view has ${inset}px`);
      }
    }

    // A set of choices shows its name: over the choices, or in the head that names it. A strip has no room for it (UI-PARTS).
    for (const pane of [...panes, ...edges]) {
      if (pane.getAttribute("data-size") === "strip") continue;
      const own = [...pane.querySelectorAll("*")].filter((element) => element.childElementCount === 0 && element.checkVisibility({ visibilityProperty: true }));
      for (const set of pane.querySelectorAll('[role="radiogroup"]')) {
        const name = set.getAttribute("aria-label") ?? "";
        if (set.checkVisibility() && !own.some((element) => !set.contains(element) && element.textContent?.trim() === name)) faults.push(`The choices "${name}" in ${edges.includes(pane) ? EDGE : nameOf(pane)} show no name`);
      }
    }

    // Each content of the region at the right edge is a view: its head shows, and its body is the one part that scrolls. So the head stays, and one scroll reaches each control. An open list of choices lies over the body and scrolls on its own (UI-PARTS).
    for (const edge of edges) {
      for (const view of edge.querySelectorAll(".k-view")) {
        const head = view.querySelector(":scope > .k-view-head");
        if (!head?.checkVisibility() || !inside(boxOf(head), boxOf(edge))) faults.push(`The head of ${nameOf(view)} does not show in ${EDGE}`);
      }
      for (const control of controlsIn(edge)) {
        if (!control.closest(".k-view")) faults.push(`${nameOf(control.closest("[aria-label]") ?? control)} in ${EDGE} is in no view with a head`);
        for (let part = control.parentElement; part && part !== edge.parentElement; part = part.parentElement) {
          const scrolls = /auto|scroll/.test(getComputedStyle(part).overflowY) && part.scrollHeight > part.clientHeight + SLACK;
          if (scrolls && !part.matches(".k-view-body, .k-list-options")) faults.push(`${nameOf(part)} scrolls in ${EDGE}, and only the body of a view scrolls there`);
        }
      }
    }

    // Each part of a view is a part of the kit, so no view has a layout rule of its own. A canvas has its own classes, and so has a drawing: the channels of a universe, a picture and a meter (UI-PARTS).
    const drawings = '[role="grid"]:has([data-channel]), [data-testid="frame"], [role="img"], [role="meter"]';
    for (const pane of [...panes, ...edges]) {
      for (const part of pane.querySelectorAll(".k-view:not([data-canvas]) [class]")) {
        const own = [...part.classList].filter((name) => !/^(k|is)-/.test(name));
        if (own.length > 0 && !part.closest(drawings)) faults.push(`A part of ${edges.includes(pane) ? EDGE : nameOf(pane)} has the class ${own.join(" ")} of its own`);
      }
    }

    // A free cell, while Arrange is on: it is in the window, and the press on it takes it.
    for (const cell of document.querySelectorAll<HTMLElement>(".free-cell")) {
      if (!cell.checkVisibility()) continue;
      const at = boxOf(cell);
      const hit = document.elementFromPoint(...centreOf(at));
      if (!inside(at, { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight })) faults.push(`${nameOf(cell)} is not in the window`);
      else if (!takes(cell, hit)) faults.push(`${nameOf(cell)} is covered by ${nameOf(hit)}`);
    }

    /** The part of the window that no frame covers: the frame at its edge shows the tool that is on (A 108). */
    const frame = document.querySelector("main[data-edge]") ? parseFloat(/ ([\d.]+)px inset/.exec(getComputedStyle(document.querySelector("main")!, "::after").boxShadow)?.[1] ?? "0") : 0;
    const shown: Box = { left: frame, top: frame, right: window.innerWidth - frame, bottom: window.innerHeight - frame };

    // Each text shows in full: no part of the clip of an element cuts it. An element that ends a text with an ellipsis on purpose cuts it to its side.
    const range = document.createRange();
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const element = node.parentElement;
      const words = node.textContent?.trim();
      if (!element || !words || element.closest("script, style, template, noscript") || !element.checkVisibility({ visibilityProperty: true })) continue;
      // The text that the desk gives, a name like "Cue stack 1" and the value of a fader, has no ellipsis on purpose in a cell of Execute. The note of an active cue and a name that the operator typed have.
      const given = element.closest('[data-view="Execute"] [role="gridcell"]') !== null && /^(Cue stack )?\d+$/.test(words);
      range.selectNodeContents(node);
      const lines = [...range.getClientRects()].filter((line) => line.width > 0 && line.height > 0);
      if (lines.length === 0) continue;
      let seen: Box = { left: Math.min(...lines.map((line) => line.left)), top: Math.min(...lines.map((line) => line.top)), right: Math.max(...lines.map((line) => line.right)), bottom: Math.max(...lines.map((line) => line.bottom)) };
      const high = Math.max(SLACK, 0.1 * parseFloat(getComputedStyle(element).fontSize));
      let cutBy: Element | undefined;
      // A part that scrolls does not cut: the text that lies outside of it is reached with a scroll. So the box of the text goes to the box of that part.
      for (let clip: Element | null = element; clip && !cutBy; clip = clip.parentElement) {
        const style = getComputedStyle(clip);
        if (style.display === "inline" || style.display === "contents") continue;
        const inner = innerOf(clip);
        const clips = (overflow: string) => overflow === "hidden" || overflow === "clip";
        if (style.overflowX !== "visible") {
          if (clips(style.overflowX) && (style.textOverflow !== "ellipsis" || given) && (seen.left < inner.left - SLACK || seen.right > inner.right + SLACK)) cutBy = clip;
          seen = { ...seen, left: Math.max(seen.left, inner.left), right: Math.min(seen.right, inner.right) };
        }
        if (style.overflowY !== "visible") {
          if (clips(style.overflowY) && (seen.top < inner.top - high || seen.bottom > inner.bottom + high)) cutBy = clip;
          seen = { ...seen, top: Math.max(seen.top, inner.top), bottom: Math.min(seen.bottom, inner.bottom) };
        }
      }
      if (cutBy) faults.push(`The text "${words.slice(0, 40)}" is cut by ${cutBy.tagName.toLowerCase()}.${cutBy.classList[0] ?? ""}`);
      if (frame > 0 && !inside(seen, shown)) faults.push(`The text "${words.slice(0, 40)}" is under the frame of the tool that is on`);
      readType(element, words);
      readContrast(element, words);
    }

    // The value of a field is not a text of the page: its type is read at the field.
    for (const field of document.querySelectorAll<HTMLInputElement>(`${fields}, textarea`))
      if (field.checkVisibility({ visibilityProperty: true })) readType(field, field.value || field.placeholder || nameOf(field));

    // The dots of a list are to the left of its lines: the list has room for them, or it has none.
    for (const item of document.querySelectorAll("li")) {
      const { display, listStyleType, listStylePosition, fontSize } = getComputedStyle(item);
      const dots = display === "list-item" && listStyleType !== "none" && listStylePosition === "outside";
      if (dots && item.checkVisibility() && boxOf(item).left - boxOf(item.parentElement!).left < parseFloat(fontSize)) faults.push(`The dots of the list "${item.parentElement!.textContent?.trim().slice(0, 40)}" are outside of it`);
    }

    // Fields and buttons have one box model, and a field is as high as a button.
    const target = parseFloat(token("--target"));
    // The press places of the bar, of the line under it and of the Layout options are as large as a button of the desk (UI-FRAME).
    for (const place of [...bars, ...document.querySelectorAll('[data-testid="options-edge"] [aria-label="Layout options"]')])
      for (const control of controlsIn(place)) {
        const { left, top, right, bottom } = boxOf(control);
        if (Math.min(right - left, bottom - top) < target - SLACK) faults.push(`${nameOf(control)} is ${Math.round(right - left)}px by ${Math.round(bottom - top)}px, and a press place is at least ${target}px high and wide`);
      }
    // So are the buttons and the choices of each view and of the region at the right edge. The drawing of a canvas has press places of its own, for example a phase on the time scale (UI-EXECUTE).
    for (const pane of [...panes, ...edges]) {
      if (pane.getAttribute("data-size") === "strip") continue;
      const view = edges.includes(pane) ? EDGE : nameOf(pane);
      for (const control of controlsIn(pane)) {
        if (!control.matches(".k-btn, .k-pick-opt") || control.closest("[data-compact]")) continue;
        const { left, top, right, bottom } = boxOf(control);
        if (Math.min(right - left, bottom - top) < target - SLACK) faults.push(`${nameOf(control)} in ${view} is ${Math.round(right - left)}px by ${Math.round(bottom - top)}px, and a press place is at least ${target}px high and wide`);
      }
    }
    // The mark in Execute says that some press places share one cell, so they can be lower. A cell with one press place has room for the whole target (UI-EXECUTE).
    const isCell = (element: Element) => element.getAttribute("role") === "gridcell";
    const marks = [...document.querySelectorAll('[data-view="Execute"] [data-compact]')];
    const cells = marks.filter(isCell);
    if (cells.length > 0) faults.push(`The mark data-compact is on ${nameOf(cells[0])} in Execute, and on ${cells.length - 1} more cells`);
    for (const marked of marks.filter((each) => !isCell(each))) {
      // The palettes of a group are a group in the cell, also when the show has only one palette.
      const shares = marked.querySelectorAll("button").length > 1 || marked.closest('[role="group"]') !== null || marked.querySelector('[role="group"]') !== null;
      if (!shares) faults.push(`The mark data-compact is on ${nameOf(marked)} in Execute, and no press places share it`);
    }
    for (const control of controlsIn(document.body)) {
      if (getComputedStyle(control).boxSizing !== "border-box") faults.push(`${nameOf(control)} has another box model: its border is not in its width and height`);
      if (!control.matches(fields) || control.closest('[data-compact], [data-size="strip"]')) continue;
      const { top, bottom } = boxOf(control);
      if (Math.abs(bottom - top - target) > SLACK) faults.push(`The field ${nameOf(control)} is ${Math.round(bottom - top)}px high, and a button is ${target}px high`);
    }
    return [...new Set(faults)];
  }, { controls: CONTROLS, fields: FIELDS });

/** Reads the layout that shows. It fails with each fault of the layout, and with `where` when it has it. Call it after a change in a view that a layout button does not show again, for example after Cue stack options select a cell. */
export async function checkLayout(page: Page, where?: string) {
  expect(await faultsOf(page), `the layout that shows has no fault${where ? ` in ${where}` : ""}`).toEqual([]);
}

/** A wide window, and a window in which each view is narrow, as high as the window of the test. */
const wideAndNarrow = (page: Page) => [1728, 640].map((width) => ({ width, height: page.viewportSize()!.height }));

/** Each control of the desk that shows: its element, its view, its name and its edges. A scroll that a press of the test made does not count: each part that scrolls is at its start when the edges are read. */
const placesOf = (page: Page) =>
  page.evaluateHandle((controls) => {
    const scrolled = [...document.querySelectorAll("*")].filter((part) => part.scrollLeft !== 0 || part.scrollTop !== 0).map((part) => [part, part.scrollLeft, part.scrollTop] as const);
    for (const [part] of scrolled) part.scrollTo({ left: 0, top: 0, behavior: "instant" });
    const named = new Map<string, number>();
    const places = [...document.querySelectorAll(controls)]
      .filter((control) => control.checkVisibility({ visibilityProperty: true }))
      .map((control) => {
        const { left, top, right, bottom } = control.getBoundingClientRect();
        const part = control.closest("[data-view], [data-testid]");
        const name = `${control.getAttribute("aria-label") ?? control.textContent?.trim()} in ${part?.getAttribute("data-view") ?? part?.getAttribute("data-testid")}`;
        // The same name again in a view gets a number.
        const count = (named.get(name) ?? 0) + 1;
        named.set(name, count);
        return { control, name: count === 1 ? name : `${name} (${count})`, at: [left, top, right, bottom].join(", ") };
      });
    for (const [part, left, top] of scrolled) part.scrollTo({ left, top, behavior: "instant" });
    return places;
  }, CONTROLS);

/**
 * Runs `change`, for example a press that the engine refuses, and checks that it moves no control of the desk in each of `windows`: a wide and a narrow window, or the ones that the test gives (UI-PARTS).
 * Each control that shows before the change has the same place and the same size after it. A control that comes is no fault, and a control that goes is one, but each of `goes` must go: a control that only the selected fixture has. A control that the page draws again is the same control when it has the same name in the same view.
 */
export async function expectStill(page: Page, change: () => Promise<void>, where: string, windows = wideAndNarrow(page), goes: readonly string[] = []) {
  const size = page.viewportSize()!;
  const read = async () => {
    const places: Array<Awaited<ReturnType<typeof placesOf>>> = [];
    for (const window of windows) {
      await page.setViewportSize(window);
      await fitted(page);
      places.push(await placesOf(page));
    }
    await page.setViewportSize(size);
    return places;
  };
  const before = await read();
  await change();
  const after = await read();
  const moved: string[] = [];
  for (const [at, { width }] of windows.entries())
    moved.push(
      ...(await page.evaluate(
        ({ before, after, width }) =>
          before.flatMap(({ control, name, at }) => {
            const now = after.find((each) => each.control === control) ?? after.find((each) => each.name === name);
            if (!now) return [`${name} is gone at ${width} wide`];
            return now.at === at ? [] : [`${name} moved at ${width} wide from ${at} to ${now.at}`];
          }),
        { before: before[at], after: after[at], width },
      )),
    );
  expect(moved, `no control moves: ${where}`).toEqual(windows.flatMap(({ width }) => goes.map((name) => `${name} is gone at ${width} wide`)));
}

/** Presses the layout button `layout` in the bar. Its layout shows, and the button is pressed. Then it reads the layout. */
export async function showLayout(page: Page, layout: Layout | "Song" | "Engine") {
  const button = barOf(page).getByRole("button", { name: layout, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await checkLayout(page);
}

/**
 * For the tests of other items: shows `layout` when the desk shows another layout, and reads the layout that shows, also when it shows already. A desk with no bar has no layouts, and each view is on the page.
 * Call it before the first use of a view of `layout`, and again after a view of another layout.
 */
export async function useLayout(page: Page, layout: Layout) {
  if ((await barOf(page).count()) === 0) return;
  const button = barOf(page).getByRole("button", { name: layout, exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await showLayout(page, layout);
  else await checkLayout(page);
}

/** Presses a button that stays pressed. */
export async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/**
 * For the tests of other items: runs `check` with `layout` shown, then shows the layout that the desk showed before, so the next step finds the views that it found before.
 * A desk with no bar has no layouts: it runs `check` only.
 */
export async function inLayout(page: Page, layout: Layout, check: () => Promise<void>) {
  if ((await barOf(page).count()) === 0) return check();
  let before = layout;
  for (const each of LAYOUTS) if ((await barOf(page).getByRole("button", { name: each, exact: true }).getAttribute("aria-pressed")) === "true") before = each;
  await useLayout(page, layout);
  await check();
  if (before !== layout) await useLayout(page, before);
}

/** The views with the controls of the programmer (PROGRAMMER-LAYOUT): the Programmer, and the Fixture selection with the groups and the fixtures. Each control is in one of the two. */
export const programmerOf = (page: Page) => page.getByRole("region", { name: /^(Programmer|Fixture selection)$/ });

/** Presses the button of a fixture that is not selected. The engine holds the selection (APC-PROGRAMMER), so a value goes to the fixture only after the button is pressed on the screen. */
export async function selectFixture(button: Locator) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/** The attributes of the view Attribute, in their order. The Programmer shows the one that is selected. */
export const ATTRIBUTES = ["Intensity", "Colour", "Position", "Beam", "FX", "Channels", "Palettes"] as const;
export type Attribute = (typeof ATTRIBUTES)[number];
export const attributesOf = (page: Page) => page.getByRole("region", { name: "Attribute", exact: true }).getByRole("tablist", { name: "Attribute", exact: true }).getByRole("tab");

/** Shows `attribute` in the layout Programmer. The operator presses it in the view Attribute when the Programmer shows another one. */
export async function showAttribute(page: Page, attribute: Attribute) {
  await useLayout(page, "Programmer");
  const tab = attributesOf(page).and(page.getByRole("tab", { name: attribute, exact: true }));
  if ((await tab.getAttribute("aria-selected")) === "true") return;
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await checkLayout(page, `the attribute ${attribute}`);
}

const COLOURS = ["Red", "Green", "Blue", "White", "Cold white", "Warm white", "Amber", "Lime", "Cyan", "Indigo", "UV", "Colour temperature", "Hue", "Saturation"];
/** The attribute of each fader of the programmer. All others are in Beam. */
const ATTRIBUTE_OF: Record<string, Attribute> = { Intensity: "Intensity", Pan: "Position", Tilt: "Position", ...Object.fromEntries(COLOURS.map((name) => [name, "Colour"])) };

/** Shows the attribute of the fader `name` in the layout Programmer. */
export const showFader = (page: Page, name: string) => showAttribute(page, ATTRIBUTE_OF[name] ?? "Beam");

/** The place of the channel `channel` of the fixture in the attribute Channels: its number to press, its fader with the name of the channel, and the name of the capability at its value. */
export const channelOf = (page: Page, channel: number) => programmerOf(page).getByRole("group", { name: `Channel ${channel}`, exact: true });

/** The Programmer shows Channels. The operator types `channels` in the field "Channels", for example "1 to 4, 7", and then `value` in the field "Value". */
export async function setChannels(page: Page, channels: string, value?: number) {
  await showAttribute(page, "Channels");
  for (const [name, text] of [["Channels", channels], ...(value === undefined ? [] : [["Value", String(value)]])]) {
    const field = programmerOf(page).getByRole("textbox", { name, exact: true });
    await field.fill(text);
    await field.press("Enter");
    await expect(field, `the field ${name} takes ${text}`).not.toHaveAttribute("aria-invalid", "true");
  }
}

/** Runs `change` with Arrange on. Arrange is off at the end. */
export async function arranging(page: Page, change: () => Promise<void>) {
  const arrange = toolsOf(page).getByRole("button", { name: "Arrange", exact: true });
  await arrange.click();
  await expect(arrange).toHaveAttribute("aria-pressed", "true");
  await change();
  await arrange.click();
  await expect(arrange).toHaveAttribute("aria-pressed", "false");
}

/** The reading in the head of the Visualizer: its frames per second and its frame time (VISUALIZER-LIVE). */
export const DRAWING = /^\d+ frames\/s, \d+(\.\d+)? ms$/;

/** Puts `view` in the region of the view `of` in the layout that shows, as the operator does it with Arrange: a press on `of`, then on `view` in the list "View in this region". */
export async function putInRegion(page: Page, of: string, view: string) {
  await arranging(page, async () => {
    await page.getByRole("button", { name: `Arrange: ${of}`, exact: true }).click();
    await page.getByTestId("options-edge").getByRole("button", { name: view, exact: true }).click();
  });
  await expect(page.getByRole("region", { name: view, exact: true })).toBeVisible();
}

/** Shows the layout Show with Masters in the region of the Visualizer, and reads the layout. The desk starts with no layout that has Masters (VISUALIZER-LIVE). It stores no layout, so call it again after another layout showed or the page loaded. Lock is off. */
export async function showMasters(page: Page) {
  await useLayout(page, "Show");
  if (await page.getByRole("region", { name: "Masters", exact: true }).isVisible()) return;
  await putInRegion(page, "Visualizer", "Masters");
  await checkLayout(page);
}

/**
 * Runs `check` with the region of `view` in the layout Show smaller, down to 1 row: a strip (A 82). With Arrange, the operator presses "Fewer rows" and "Fewer columns" of the view as many times as `fewer` says, and stores the layout,
 * so that it is the same after the desk showed another layout. At the end the operator presses Reset layout, and Show has its first regions again.
 */
export async function inStrip(page: Page, view: string, fewer: { rows: number; columns: number }, check: () => Promise<void>) {
  await useLayout(page, "Show");
  await arranging(page, async () => {
    await page.getByRole("button", { name: `Arrange: ${view}`, exact: true }).click();
    for (const axis of ["rows", "columns"] as const) for (let press = 0; press < fewer[axis]; press += 1) await page.getByRole("button", { name: `Fewer ${axis} of ${view}`, exact: true }).click();
  });
  await toolsOf(page).getByRole("button", { name: "Store layout", exact: true }).click();
  const pane = page.locator(`[data-view="${view}"]`);
  await expect(pane, `${view} has 1 row`).toHaveAttribute("data-size", "strip");
  await check();
  await expect(pane, `${view} has 1 row until the end`).toHaveAttribute("data-size", "strip");
  await arranging(page, () => page.getByRole("button", { name: "Reset layout", exact: true }).click());
  await expect(pane, `${view} has its first region again`).not.toHaveAttribute("data-size", "strip");
}

/** The button "Tempo" in the line of the tools of Execute (EXECUTE-FILL). It shows the tempo in charge after its name, for example "Tempo 124". */
export const tempoOf = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Tempo\b/ });

/** The controls of the tempo, and the list "Control in this cell" of the free cell that the operator selected. They show in the region at the right edge and not on the grid (EXECUTE-FILL): the test of STACK-COLOUR in `workflows/exec-grid.spec.ts` checks the place. */
export const tempoControlsOf = (page: Page) => page.getByRole("group", { name: "Tempo", exact: true });
export const cellControlsOf = (page: Page) => page.getByRole("group", { name: "Control in this cell", exact: true });

/** The cell of the grid of Execute at `column` and `row`, for example "Column 1, row 1" (A 22). */
export const cellOf = (page: Page, column: number, row: number) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true });

/**
 * Execute: press the free cell at `column` and `row`: the cell is selected, and the list "Control in this cell" shows. Press `name` in the list:
 * the list closes, no cell is selected, and the cell holds the control. It gives the cell.
 */
export async function putControl(page: Page, column: number, row: number, name: string) {
  await useLayout(page, "Show");
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const cell = cellOf(page, column, row);
  await cell.click();
  await expect(cell).toHaveAttribute("aria-selected", "true");
  const list = cellControlsOf(page);
  const choice = list.getByRole("button", { name, exact: true });
  expect(await choice.count(), `the list Control in this cell has the button ${name}`).toBe(1);
  await choice.click();
  await expect(list).toHaveCount(0);
  await expect(execute.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(0);
  await expect(cell.locator("> *")).toHaveCount(1);
  return cell;
}

/** Execute: puts "Tap tempo" on the free cell at `column` and `row`: the cell holds the button Tap (A 140). It gives the cell. */
export async function putTapTempo(page: Page, column: number, row: number) {
  const cell = await putControl(page, column, row, "Tap tempo");
  await expect(cell.getByRole("button", { name: "Tap", exact: true })).toHaveCount(1);
  return cell;
}

/**
 * The beat that the Beat marks of `root` show, 1 to 4: beside the Tap of a cell of Execute, or of the controls of the tempo (BEAT-MARKS). Of the 4 marks only the mark of the current beat has the fill of paper,
 * and the name of the image has the same number. It reads the page one time: read it in `afterTransitions`.
 */
export async function beatMarkOf(root: Locator): Promise<number> {
  const image = root.getByRole("img", { name: /^Beat \d of 4$/ });
  expect(await image.count(), "Beat marks show beside Tap").toBe(1);
  const lit = (await coloursOf(image.locator("i"))).map(({ ground }) => String(ground) === String(PAPER_FILL));
  const beat = lit.indexOf(true) + 1;
  expect({ name: await image.getAttribute("aria-label"), lit }, "one of the 4 marks is lit, and the name has its number").toEqual({ name: `Beat ${beat} of 4`, lit: [1, 2, 3, 4].map((mark) => mark === beat) });
  return beat;
}

/** The beat that comes `count` beats after the beat `beat` of a bar of 4 beats. */
export const beatAfter = (beat: number, count = 1) => ((beat - 1 + count) % 4) + 1;

/** Checks that the text "No beat" shows in the controls of the tempo, or not: the Tempo source VirtualDJ or Audio sends no beat (BEAT-MARKS). A text that only keeps its room does not show. */
export const expectNoBeat = (page: Page, shows: boolean) => expect(tempoControlsOf(page).getByText("No beat", { exact: true }).filter({ visible: true }), `"No beat" shows: ${shows}`).toHaveCount(shows ? 1 : 0);

/** Checks that "No beat" is beside the choice Tempo source with nothing between them: at its right side, or directly below it in a region that is too narrow for both (BEAT-MARKS). It gives the side. */
export async function sideOfNoBeat(page: Page): Promise<"right" | "below"> {
  const choice = await boxOf(tempoControlsOf(page).getByRole("radiogroup", { name: "Tempo source", exact: true }));
  const text = await boxOf(tempoControlsOf(page).getByText("No beat", { exact: true }));
  const right = text.x - choice.x - choice.width;
  const below = text.y - choice.y - choice.height;
  expect(text.x, '"No beat" is not at the left side of the choice').toBeGreaterThanOrEqual(choice.x);
  expect(Math.max(right, below), '"No beat" does not cover the choice').toBeGreaterThanOrEqual(0);
  expect(Math.max(right, below), '"No beat" is less than its own height away from the choice').toBeLessThan(text.height);
  return right >= 0 ? "right" : "below";
}

/** Checks that the button `tap` says "Number only", or not: a tap has no effect while the Tempo source is not Number (BEAT-MARKS). The button stays on. */
export async function expectNumberOnly(tap: Locator, says: boolean) {
  await expect(tap.getByText("Number only", { exact: true }).filter({ visible: true }), `Tap says "Number only": ${says}`).toHaveCount(says ? 1 : 0);
  await expect(tap).toBeEnabled();
}

/**
 * Shows the controls of the tempo: the operator presses "Tempo" when it is not pressed. The controls show until a second press on "Tempo", also while a tool of Execute is on and after the desk showed another layout.
 * A page that loads again does not show them. A button that is not there fails the test at once.
 */
export async function openTempo(page: Page) {
  const tempo = tempoOf(page);
  expect(await tempo.count(), "Execute has the button Tempo in the line of its tools").toBe(1);
  if ((await tempo.getAttribute("aria-pressed")) !== "true") await tempo.click();
  await expect(tempo).toHaveAttribute("aria-pressed", "true");
}

/** The box of an element in the window. */
export async function boxOf(element: Locator) {
  const box = await element.boundingBox();
  if (box === null) throw new Error(`${element} does not show`);
  return box;
}

/** The operator presses the centre of `element` where it is in the window. Nothing scrolls before the press, so a part that does not show does not get it. */
export async function pressInPlace(element: Locator) {
  const { x, y, width, height } = await boxOf(element);
  await element.page().mouse.click(x + width / 2, y + height / 2);
}

/** Presses the button `button` with the mouse, `part` of its width from its left edge. It gives the place of the press. */
export async function pressOn(button: Locator, part: number) {
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
  const place = { x: box.x + box.width * part, y: box.y + box.height / 2 };
  await button.page().mouse.click(place.x, place.y);
  return place;
}

/** True when a press at `place` in the window lands on `button`. */
export const isAt = (button: Locator, place: { x: number; y: number }) => button.evaluate((element, { x, y }) => element.contains(document.elementFromPoint(x, y)), place);

/**
 * A button that asks for a second press stays under the finger: after the first press on `button`, the button of the second press, `armed`, is at the same place.
 * It checks 3 places on the button in windows of `widths` px. A press on the free cell `free` cancels each first press.
 */
export async function expectUnderFinger(button: Locator, armed: Locator, free: Locator, widths = [1280, 1440, 1920]) {
  const page = button.page();
  const window = page.viewportSize()!;
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const part of [0.1, 0.5, 0.9]) {
      const place = await pressOn(button, part);
      await expect(armed).toHaveCount(1);
      expect(await isAt(armed, place), `the second press at ${part * 100}% of the button lands on it in a window of ${width} px`).toBe(true);
      await free.click();
      await expect(armed).toHaveCount(0);
    }
  }
  await page.setViewportSize(window);
}

/** The button of the second press of a Remove in `view`, after the first press: "Press again to remove Red". */
export const againOf = (view: Locator, what: string) => view.getByRole("button", { name: new RegExp(`^Press again to remove ${what}\\b`) });

/**
 * Removes `what` with the red button `button` in `view`, which asks for a second press under the finger. The first press says `says`. A press on `free` cancels it.
 * While Lock is on, the desk refuses the second press and says why. `expectKept` checks that a press that removes nothing changes nothing: it presses nothing itself, because that cancels the first press.
 */
export async function removeAtSecondPress(view: Locator, { button, what, says, free, expectKept }: { button: string; what: string; says: RegExp; free: Locator; expectKept: () => Promise<void> }) {
  const remove = view.getByRole("button", { name: button, exact: true });
  const again = againOf(view, what);
  const lock = toolsOf(view.page()).getByRole("button", { name: "Lock", exact: true });
  const pressTwice = async () => {
    await remove.click();
    await expect(again).toHaveText(says);
    await expectKept();
    await again.click();
    await expect(again).toHaveCount(0);
  };
  await expect(remove, `the operator can remove ${what}`).toHaveCount(1);
  await expectRedButton(remove, button);
  await expectUnderFinger(remove, again, free, [1280]);
  await lock.click();
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  await pressTwice();
  await expect(view.getByRole("alert")).toContainText("locked");
  await expectKept();
  await lock.click();
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  await pressTwice();
  await expect(remove, `${what} is gone, and its button too`).toHaveCount(0);
  await expect(view.getByRole("alert")).toHaveCount(0);
}

/** Types the name `to` in the field `field` in `view`. First the desk refuses the name `taken`, which is in use. */
export async function renameTo(view: Locator, field: string, { taken, to }: { taken: string; to: string }) {
  const name = view.getByLabel(field, { exact: true });
  await expect(name, `the operator has the field ${field}`).toHaveCount(1);
  await name.fill(taken);
  await name.press("Enter");
  const refusal = view.getByText("Type a name that is not in use");
  await expect(refusal).toHaveCount(1);
  await name.fill(to);
  await name.press("Enter");
  await expect(refusal).toHaveCount(0);
}

/**
 * Types the name `to` in the field `field` in `view` and taps `tapped`. The field saves when the operator leaves it, and on a touch screen the leave and the tap come together.
 * So one task of the page has the two of them, and the engine answers after both.
 */
export async function renameAndTap(view: Locator, field: string, to: string, tapped: Locator) {
  await view.getByLabel(field, { exact: true }).fill(to);
  await tapped.evaluate((button: HTMLElement) => {
    (document.activeElement as HTMLElement).blur();
    button.click();
  });
}

/** Presses `target` for one frame of the engine: the UI gets a new picture while the finger is down. */
export async function pressForOneFrame(target: Locator, engine: string, clock: Clock) {
  const page = target.page();
  await target.hover();
  await page.mouse.down();
  await clock.advance(await framePeriod(engine));
  await settled(page);
  await page.mouse.up();
}

/** Where Blackout, Release and the Grand Master are: the bar, or the whole page on a desk with no bar. */
export async function barControls(page: Page): Promise<Locator> {
  return (await barOf(page).count()) === 0 ? page.locator("body") : barOf(page);
}

// The edge of the desk (TOOL-EDGE, A 108). The operator sees it at the edge of the window, so the tests read the pixels of a screenshot. A style that no one sees does not pass.
// A screenshot is taken with the animations at their end, so a transition does not change a read. The reads do not wait: a state that is not there fails at once.

/** The colours of the kit as red, green and blue: paper is `--paper`, red is `--danger`, pink is `--layer-manual`. */
type Pixel = [number, number, number];
export const PAPER: Pixel = [244, 239, 230];
export const RED: Pixel = [255, 74, 61];
export const PINK: Pixel = [239, 62, 123];
/** The colour of the edge of the desk: paper for a tool, red for Remove and Blackout, and none with no tool on. */
export type Edge = "paper" | "red" | "none";

/** A colour of the page as red, green, blue and alpha, from 0 to 255. */
export type Rgba = number[];

/** The ground and the edge of each element of `elements`, or of the mark before its text. The canvas reads each syntax that the page uses. */
export const coloursOf = (elements: Locator, mark?: "::before"): Promise<Array<{ ground: Rgba; edge: Rgba }>> =>
  elements.evaluateAll((all, mark) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgbaOf = (colour: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    return all.map((element) => {
      const style = getComputedStyle(element, mark);
      return { ground: rgbaOf(style.backgroundColor), edge: rgbaOf(style.borderTopColor) };
    });
  }, mark);

/** The fill of a button that is on or filled, and of the mark in Running, with no colour of its own. */
export const PAPER_FILL: Rgba = [...PAPER, 255];

const isColour = (colour: Pixel) => (pixel: number[]) => colour.every((part, at) => part === pixel[at]);

/** The colour of each point of the window (x, y), read from a screenshot. */
export async function pixelsAt(page: Page, points: Array<[x: number, y: number]>): Promise<Pixel[]> {
  const picture = (await page.screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(
    async ({ picture, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${picture}`;
      await image.decode();
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      context.canvas.width = image.naturalWidth;
      context.canvas.height = image.naturalHeight;
      context.drawImage(image, 0, 0);
      return points.map(([x, y]): [number, number, number] => {
        const [red, green, blue] = context.getImageData(x, y, 1, 1).data;
        return [red, green, blue];
      });
    },
    { picture, points },
  );
}

/** The average colour of each element of `elements`, read from one screenshot of the window: a live picture that no one sees does not pass. */
export async function averagesOf(page: Page, elements: Locator[]): Promise<Pixel[]> {
  for (const element of elements) await element.scrollIntoViewIfNeeded();
  const boxes = await Promise.all(elements.map(boxOf));
  const picture = (await page.screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(
    async ({ picture, boxes }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${picture}`;
      await image.decode();
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      context.canvas.width = image.naturalWidth;
      context.canvas.height = image.naturalHeight;
      context.drawImage(image, 0, 0);
      return boxes.map(({ x, y, width, height }): [number, number, number] => {
        const { data } = context.getImageData(Math.ceil(x), Math.ceil(y), Math.floor(width), Math.floor(height));
        const sum = [0, 0, 0];
        for (let at = 0; at < data.length; at += 4) for (const part of [0, 1, 2]) sum[part] += data[at + part];
        return [sum[0], sum[1], sum[2]].map((each) => (each * 4) / data.length) as [number, number, number];
      });
    },
    { picture, boxes },
  );
}

/** The 3 outer pixels on each side of the window, in the middle of the side's first quarter: it is a place with no text. "paper" or "red" when all 12 have that colour, "none" when none has paper or red, and else the pixels. */
async function frameOf(page: Page): Promise<string> {
  const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [across, down] = [Math.floor(width / 4), Math.floor(height / 4)];
  const depth = [0, 1, 2];
  const sides: Record<string, Array<[number, number]>> = {
    top: depth.map((at) => [across, at]),
    bottom: depth.map((at) => [across, height - 1 - at]),
    left: depth.map((at) => [at, down]),
    right: depth.map((at) => [width - 1 - at, down]),
  };
  const pixels = await pixelsAt(page, Object.values(sides).flat());
  if (pixels.every(isColour(PAPER))) return "paper";
  if (pixels.every(isColour(RED))) return "red";
  if (!pixels.some(isColour(PAPER)) && !pixels.some(isColour(RED))) return "none";
  return `mixed: ${Object.keys(sides).map((side, at) => `${side} ${pixels.slice(at * 3, at * 3 + 3).map((pixel) => pixel.join(",")).join(" ")}`).join("; ")}`;
}

/**
 * The edge of the desk has the colour `edge` on all 4 sides: a frame of 3 px at the outer edge of the window, over the views (A 108).
 * `where` says which tool is on, in words.
 */
export async function expectDeskEdge(page: Page, edge: Edge, where: string) {
  expect(await frameOf(page), `the edge of the desk is ${edge} ${where}`).toBe(edge);
}

/** The region at the right edge has a paper edge of 3 px at its left side, and no other pixel before it, as the options of the Lab have (A 108). */
export async function expectOptionsEdge(page: Page, where: string) {
  const box = await page.getByTestId("options-edge").boundingBox();
  if (!box) throw new Error("The region at the right edge is not on the screen.");
  const left = Math.round(box.x);
  const row = Math.round(box.y + box.height / 2);
  const pixels = await pixelsAt(page, Array.from({ length: 8 }, (_, at): [number, number] => [left - 1 + at, row]));
  const paper = pixels.map(isColour(PAPER));
  const first = paper.indexOf(true);
  let run = 0;
  while (first >= 0 && paper[first + run]) run += 1;
  expect(`${run} paper pixels from ${first < 0 ? "nowhere" : first - 1}`, `the region at the right edge has a paper edge of 3 px at its left side ${where}`).toMatch(/^3 paper pixels from (-1|0)$/);
}

/** The button has the colour `colour`: its border or its ground has it. The kit changes a colour in a transition, so the read takes each transition of the button to its end. */
async function expectButtonColour(button: Locator, colour: Pixel, name: string, where: string) {
  const colours = await button.evaluate((element) => {
    void getComputedStyle(element).borderTopColor;
    for (const animation of element.getAnimations()) animation.finish();
    const style = getComputedStyle(element);
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgbaOf = (colour: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    return { border: rgbaOf(style.borderTopColor), ground: rgbaOf(style.backgroundColor) };
  });
  const has = (rgba: number[]) => rgba[3] === 255 && isColour(colour)(rgba);
  expect(has(colours.border) || has(colours.ground), `${where}: the border is rgba(${colours.border}) and the ground is rgba(${colours.ground}), and one of them is ${name}`).toBe(true);
}

/** The button is red: its border or its ground is `--danger`, as the button Blackout has it (A 108). */
export const expectRedButton = (button: Locator, where: string) => expectButtonColour(button, RED, "red", where);

// Pink shows the programmer (PROGRAMMER-PINK, A 109). The reads do not wait: the test waits for the DMX values of the change in the UI first, and the picture of the engine holds the values and the DMX channels together.

/** The button is pink: its border or its ground is `--layer-manual`, as `Record` and `Release` have it (A 109). */
export const expectPinkButton = (button: Locator, where: string) => expectButtonColour(button, PINK, "pink", where);

/** The ground of the button is `--layer-manual` while it is `filled`, as Release has it while the programmer holds a value (RELEASE-NOTHING), and else it is not. */
export async function expectPinkFill(button: Locator, filled: boolean, where: string) {
  const ground = afterTransitions(button.page(), async () => (await coloursOf(button))[0].ground, `the button is ${filled ? "" : "not "}filled in pink ${where}`);
  await (filled ? ground : ground.not).toEqual([...PINK, 255]);
}

/** The count of pink pixels in a screenshot of `element`. */
async function pinkPixelsIn(element: Locator): Promise<number> {
  const picture = (await element.screenshot({ animations: "disabled" })).toString("base64");
  return element.page().evaluate(
    async ({ picture, pink }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${picture}`;
      await image.decode();
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      context.canvas.width = image.naturalWidth;
      context.canvas.height = image.naturalHeight;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.naturalWidth, image.naturalHeight);
      let count = 0;
      for (let at = 0; at < data.length; at += 4) if (data[at] === pink[0] && data[at + 1] === pink[1] && data[at + 2] === pink[2] && data[at + 3] === 255) count += 1;
      return count;
    },
    { picture, pink: PINK },
  );
}

/**
 * Each fader of `held` in `root` shows what the operator sees (A 109): `true` when its thumb is pink, because the programmer holds its value, also at 0%, and `false` when its thumb is not pink.
 * The test reads the pixels of the fader, so a style that no one sees does not pass. Each fader of `held` is there once.
 */
export async function expectHeldThumbs(root: Locator, held: Record<string, boolean>, where: string) {
  for (const [name, pink] of Object.entries(held)) {
    const fader = root.getByRole("slider", { name, exact: true });
    expect(await fader.count(), `the fader ${name} is there once ${where}`).toBe(1);
    expect((await pinkPixelsIn(fader)) > 0, `the thumb of the fader ${name} is ${pink ? "pink" : "not pink"} ${where}`).toBe(pink);
  }
}

/** `expectHeldThumbs` for faders of more than one attribute: it shows the attribute of each fader first. */
export async function expectHeldFaders(page: Page, held: Record<string, boolean>, where: string) {
  for (const [name, pink] of Object.entries(held)) {
    await showFader(page, name);
    await expectHeldThumbs(programmerOf(page), { [name]: pink }, where);
  }
}

/**
 * Only the faders `names` of the Programmer and of the bar, the Grand Master, have the ring (APC-PROGRAMMER). It marks the control of the last change on the controller.
 * The ring is an outline around the fader with its number and its name. The test reads the pixels in the middle of its left, right and top side, so a ring that no one sees does not pass. In a small window, the bottom side can be below the edge of the view.
 */
export async function expectRings(page: Page, names: string[], where: string) {
  const sliders = programmerOf(page).getByRole("slider").or(barOf(page).getByRole("slider", { name: "Grand Master", exact: true }));
  for (const name of names) await expect(sliders.and(page.getByRole("slider", { name, exact: true })), `the fader ${name} is there once ${where}`).toHaveCount(1);
  const shown = await sliders.evaluateAll((all) => all.map((slider) => slider.getAttribute("aria-label") ?? ""));
  for (const [at, name] of shown.entries()) {
    const fader = sliders.nth(at).locator("..");
    if (!names.includes(name)) {
      await expect(fader, `the fader ${name} has no ring ${where}`).toHaveCSS("outline-style", "none");
      continue;
    }
    await expect(fader, `the fader ${name} has the ring ${where}`).toHaveCSS("outline-style", "solid");
    await fader.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await boxOf(fader);
    const { colour, out } = await fader.evaluate((element) => {
      const { outlineColor, outlineOffset, outlineWidth } = getComputedStyle(element);
      return { colour: outlineColor.match(/[\d.]+/g)!.map(Number), out: Number.parseFloat(outlineOffset) + Number.parseFloat(outlineWidth) / 2 };
    });
    const sides: Array<[number, number]> = [[x - out, y + height / 2], [x + width + out, y + height / 2], [x + width / 2, y - out]];
    expect(await pixelsAt(page, sides), `the sides of the ring of ${name} ${where}`).toEqual(sides.map(() => colour));
  }
}

/** The button of a group or a fixture in the Fixture selection has its pink mark while the programmer holds a value of it (PROGRAMMER-LAYOUT, A 109), and no mark when it holds none. */
export async function expectHeldMark(button: Locator, held: boolean, where: string) {
  const mark = button.getByTestId("held");
  expect((await mark.isVisible()) && (await pinkPixelsIn(mark)) > 0, `the button has ${held ? "the" : "no"} pink mark ${where}`).toBe(held);
}

/** The text of `line` is pink, as the line of Why for the programmer (A 109), or it is not pink. */
export async function expectPinkText(line: Locator, pink: boolean, where: string) {
  const colour = await line.evaluate((element) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    canvas.fillStyle = getComputedStyle(element).color;
    canvas.fillRect(0, 0, 1, 1);
    return [...canvas.getImageData(0, 0, 1, 1).data];
  });
  expect(colour[3] === 255 && isColour(PINK)(colour), `${where}: the text is rgba(${colour}) and it is ${pink ? "pink" : "not pink"}`).toBe(pink);
}

// Green shows an output that runs (OUTPUT-LAMP, A 110). The desk has no colour without a job: the status line and the patched cells have no hue. The reads do not wait: the test waits for the words of the state first.

/** The green of an output that runs: `--ok`. */
export const GREEN: Pixel = [95, 207, 128];
/** The ground of a free cell: `--s1`. */
export const SURFACE: Pixel = [38, 35, 31];

/** What the pixels of a screenshot of an element show: the exact green and its box, the exact red, and the pixels with a cyan hue, a yellow hue, or a light colour with no hue. */
type Colours = { green: number; lamp: { width: number; height: number } | null; red: number; cyan: number; yellow: number; light: number };

async function coloursIn(element: Locator): Promise<Colours> {
  const picture = (await element.screenshot({ animations: "disabled" })).toString("base64");
  return element.page().evaluate(
    async ({ picture, green, red }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${picture}`;
      await image.decode();
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      context.canvas.width = image.naturalWidth;
      context.canvas.height = image.naturalHeight;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.naturalWidth, image.naturalHeight);
      const counts = { green: 0, red: 0, cyan: 0, yellow: 0, light: 0 };
      const box = { left: Infinity, right: -1, top: Infinity, bottom: -1 };
      for (let at = 0; at < data.length; at += 4) {
        const [r, g, b, a] = [data[at], data[at + 1], data[at + 2], data[at + 3]];
        if (a !== 255) continue;
        if (r === green[0] && g === green[1] && b === green[2]) {
          counts.green += 1;
          const [x, y] = [(at / 4) % image.naturalWidth, Math.floor(at / 4 / image.naturalWidth)];
          box.left = Math.min(box.left, x);
          box.right = Math.max(box.right, x);
          box.top = Math.min(box.top, y);
          box.bottom = Math.max(box.bottom, y);
        } else if (r === red[0] && g === red[1] && b === red[2]) counts.red += 1;
        else if (b - r >= 15 && g - r >= 10) counts.cyan += 1;
        else if (r - b >= 60 && g - b >= 40) counts.yellow += 1;
        if (Math.min(r, g, b) >= 150 && Math.max(r, g, b) - Math.min(r, g, b) <= 40) counts.light += 1;
      }
      return { ...counts, lamp: counts.green === 0 ? null : { width: box.right - box.left + 1, height: box.bottom - box.top + 1 } };
    },
    { picture, green: GREEN, red: RED },
  );
}

/**
 * The line of an output has a green lamp that the operator sees: a mark of 8 px or more in each direction, in the exact green. Or it has no green pixel at all.
 * The lamp is green only while the output runs. It is not there while the output connects, reconnects, is not found, or has a state that the desk does not know.
 */
export async function expectLamp(line: Locator, lit: boolean, where: string) {
  const { green, lamp } = await coloursIn(line);
  if (lit) expect(lamp && lamp.width >= 8 && lamp.height >= 8 ? "a green lamp" : `${green} green pixels in a box of ${lamp ? `${lamp.width} x ${lamp.height}` : "nothing"}`, `${where}: the line has a green lamp`).toBe("a green lamp");
  else expect(green, `${where}: the line has no green pixel`).toBe(0);
}

/**
 * Green shows what the desk stored (STORED-GREEN, A 111): the pixels of `element` have the exact green (`--ok`), or none of them has it.
 * With `red`, they also have the exact red (`--danger`), or none of them has it. The reads do not wait: the test waits for the words of the state first.
 */
export async function expectGreen(element: Locator, green: boolean, where: string, red?: boolean) {
  const colours = await coloursIn(element);
  expect(colours.green > 0, `${where}: the element has ${colours.green} exact green pixels, and it has ${green ? "green" : "no green"}`).toBe(green);
  if (red !== undefined) expect(colours.red > 0, `${where}: the element has ${colours.red} exact red pixels, and it has ${red ? "red" : "no red"}`).toBe(red);
}

/**
 * The text of the status line has no cyan, no yellow and no green. It is red (`--danger`) when the desk has no engine: disconnected, unreadable reply or no address.
 * Otherwise it is light and has no hue: connected and connecting (A 110).
 */
export async function expectStatusColour(status: Locator, colour: "neutral" | "red", where: string) {
  const { green, red, cyan, yellow, light } = await coloursIn(status);
  expect({ green, cyan, yellow }, `${where}: the status has no green, no cyan and no yellow pixel`).toEqual({ green: 0, cyan: 0, yellow: 0 });
  if (colour === "red") expect(red > 0, `${where}: the status is red`).toBe(true);
  else expect({ red, light: light > 0 }, `${where}: the status is light and has no hue`).toEqual({ red: 0, light: true });
}

/**
 * Each cell of `cells` is a patched cell with a ground that has no hue (its red, green and blue are within 24 of each other), and that is apart from the ground of a free cell by 24 or more
 * in the sum of the three (A 110). The cells have text over their ground, so the test reads the ground from the style and not from a screenshot.
 */
export async function expectNeutralCells(cells: Locator, where: string) {
  const grounds = await cells.evaluateAll((all) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    return all.map((cell): [number, number, number, number] => {
      for (const animation of cell.getAnimations()) animation.finish();
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = getComputedStyle(cell).backgroundColor;
      canvas.fillRect(0, 0, 1, 1);
      const [red, green, blue, alpha] = canvas.getImageData(0, 0, 1, 1).data;
      return [red, green, blue, alpha];
    });
  });
  const faults = new Set<string>();
  for (const [red, green, blue, alpha] of grounds) {
    const ground = `rgba(${red}, ${green}, ${blue}, ${alpha})`;
    if (alpha !== 255) faults.add(`${ground} is not a solid ground`);
    if (Math.max(red, green, blue) - Math.min(red, green, blue) > 24) faults.add(`${ground} has a hue`);
    if (Math.abs(red - SURFACE[0]) + Math.abs(green - SURFACE[1]) + Math.abs(blue - SURFACE[2]) < 24) faults.add(`${ground} is not apart from the ground of a free cell`);
  }
  expect([...faults], `${where}: each patched cell has a ground with no hue, apart from a free cell`).toEqual([]);
}
