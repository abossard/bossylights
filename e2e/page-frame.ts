// The event "the page shows the picture of frame N" (POLL-TO-EVENT).
// The status of the connection, `[data-testid="status"]`, has the attribute `data-frame`: the number of the engine frame of the picture that the page shows.
// The page sets it when its picture of that frame is final, the debug cells of the outputs included. So a test waits for the event and reads the page one time.
import { expect, type Locator, type Page } from "@playwright/test";
import type { Lit } from "./delta";

/** The page at the moment that it showed the picture of `frame`: the debug cells of one output, each channel that is not 0. */
export type Shown = { frame: number; lit: Lit };

type Own = { pictures?: Shown[]; waiting?: Array<{ frame: number; shown: (found: Shown) => void }> };

/**
 * Keeps, from now on, what the page shows at each moment that it shows a new frame: the frame and the debug cells of `debug`, read in the same task as the change of `data-frame`.
 * Call it after the debug mode of the output is on. A second call changes nothing. It fails when the page has no `data-frame` on its status: a web-first check, the one wait for a page that has no frame yet.
 */
export async function recordPictures(debug: Locator) {
  await expect(debug.page().getByTestId("status"), "the page shows the frame of its picture").toHaveAttribute("data-frame", /^\d+$/);
  await debug.evaluate((cells) => {
    const own = window as unknown as Own;
    if (own.pictures !== undefined) return;
    const pictures: Shown[] = [];
    const waiting: NonNullable<Own["waiting"]> = [];
    own.pictures = pictures;
    own.waiting = waiting;
    const status = document.querySelector('[data-testid="status"]')!;
    const read = (): Shown => ({
      frame: Number(status.getAttribute("data-frame")),
      lit: Object.fromEntries([...cells.querySelectorAll("[data-channel]")].map((span) => [span.getAttribute("data-channel")!, Number(span.getAttribute("data-value"))])),
    });
    const record = () => {
      const shown = read();
      pictures.push(shown);
      for (const wait of waiting.filter((each) => shown.frame >= each.frame)) {
        waiting.splice(waiting.indexOf(wait), 1);
        wait.shown(shown);
      }
    };
    new MutationObserver(record).observe(status, { attributes: true, attributeFilter: ["data-frame"] });
    record();
  });
}

/**
 * What the page showed at the first moment that it showed a frame of `frame` or later, after `recordPictures`. It waits for that event: it has no time and no loop.
 * The test then checks the value one time.
 */
export function shownAt(page: Page, frame: number): Promise<Shown> {
  return page.evaluate(
    (wanted) =>
      new Promise<Shown>((shown) => {
        const own = window as unknown as Own;
        const found = own.pictures!.find((each) => each.frame >= wanted);
        if (found) shown(found);
        else own.waiting!.push({ frame: wanted, shown });
      }),
    frame,
  );
}
