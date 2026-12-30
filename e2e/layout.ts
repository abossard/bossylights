// Reads of the window: the box of an element and the colours of its pixels.
import type { Locator, Page } from "@playwright/test";

/** A colour as red, green and blue. */
type Pixel = [number, number, number];

/** The box of an element in the window. */
export async function boxOf(element: Locator) {
  const box = await element.boundingBox();
  if (box === null) throw new Error(`${element} does not show`);
  return box;
}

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
