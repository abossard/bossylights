// The 3D picture of the Visualizer as the operator sees it, and when the window draws it (VISUALIZER-LIVE).
import { type Locator } from "@playwright/test";
import { boxOf, pixelsAt } from "./layout";

/** The distance in px between 2 points that the test reads of the 3D picture. */
const STEP = 5;

/** The colours of the 3D picture, at points that are `step` px apart, from a screenshot of the window. */
export async function pictureOf(canvas: Locator, step = STEP) {
  const { x, y, width, height } = await boxOf(canvas);
  const along = (from: number, length: number) => Array.from({ length: Math.floor(length / step) }, (_, at) => Math.floor(from + at * step + step / 2));
  return pixelsAt(canvas.page(), along(y, height).flatMap((top) => along(x, width).map((left): [number, number] => [left, top])));
}

export const isRed = ([red, green, blue]: number[]) => red > 60 && red > 2 * green && red > 2 * blue;
/** The page time in which the window draws a new light in 3D, with room: it draws at most each 33 ms. */
export const DRAWN_MS = 100;
