// The 3D picture of the Visualizer as the operator sees it, and when the window draws it (VISUALIZER-LIVE).
import { expect, type Locator, type Page } from "@playwright/test";
import { boxOf, pixelsAt } from "./layout";
import { settled } from "./settled";

type Own = { draws3d: { calls: number; frames: Set<number> } };

/** Counts, in each document that `page` opens from now, the calls that draw in 3D. Call it before the page opens. */
export const countDraws = (page: Page) =>
  page.addInitScript(() => {
    const draws: Own["draws3d"] = { calls: 0, frames: new Set() };
    (window as unknown as Own).draws3d = draws;
    for (const context of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const calls = context.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
      for (const name of ["clear", "drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
        const call = calls[name];
        if (!call) continue;
        calls[name] = function (...args) {
          draws.calls += 1;
          draws.frames.add(performance.now());
          return call.apply(this, args);
        };
      }
    }
  });

/** How many calls drew in 3D since the document opened, and in how many frames of the page. The time of the page moves only when the test moves it, so the frames are the same on each computer. */
export const drawsOf = (page: Page): Promise<{ calls: number; frames: number }> => page.evaluate(() => {
  const { calls, frames } = (window as unknown as Own).draws3d;
  return { calls, frames: frames.size };
});

/** The canvas of the Visualizer `view` in 3D. It shows when the 3D part is loaded. */
export const canvasOf3D = (view: Locator) => view.getByRole("img", { name: "3D", exact: true });

/** The distance in px between 2 points that the test reads of the 3D picture. */
const STEP = 5;

/** The colours of the 3D picture, at points that are close together, from a screenshot of the window. */
export async function pictureOf(canvas: Locator) {
  const { x, y, width, height } = await boxOf(canvas);
  const along = (from: number, length: number) => Array.from({ length: Math.floor(length / STEP) }, (_, at) => Math.floor(from + at * STEP + STEP / 2));
  return pixelsAt(canvas.page(), along(y, height).flatMap((top) => along(x, width).map((left): [number, number] => [left, top])));
}

/** How many points of the 3D picture are red. */
export const redOf = (picture: Awaited<ReturnType<typeof pictureOf>>) => picture.filter(([red, green, blue]) => red > 60 && red > 2 * green && red > 2 * blue).length;

/** The page time in which the window draws a new light in 3D, with room: it draws at most each 33 ms. */
export const DRAWN_MS = 100;

/** Waits until the window has the light of the last frame, and moves the time of the page until the window has drawn it, then checks that the 3D picture on `canvas` is as `holds` says, and gives the picture. */
export async function drawnAs(canvas: Locator, what: string, holds: (picture: Awaited<ReturnType<typeof pictureOf>>) => boolean) {
  const page = canvas.page();
  await settled(page);
  await page.clock.runFor(DRAWN_MS);
  const picture = await pictureOf(canvas);
  expect(holds(picture), `the 3D picture shows ${what}: ${redOf(picture)} of ${picture.length} points are red`).toBe(true);
  return picture;
}
