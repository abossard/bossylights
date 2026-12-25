// The film strips of the FX scripts for the owner (SCRIPT-FX): the moments of an animation one below the other, each with the FX preview of the real page above the lights at the output.
import type { Browser } from "@playwright/test";

/** One moment: its place in the bar, the FX preview as an image, and the light of each cell at the output, as red, green and blue, row by row. */
export type Moment = { at: string; preview: string; columns: number; lights: number[] };

/** The lights as an operator sees them on the stage: a disc for each one. */
function discs({ columns, lights }: Moment): string {
  const rows = lights.length / 3 / columns;
  const disc = (at: number) => `<circle cx="${(at % columns) + 0.5}" cy="${Math.floor(at / columns) + 0.5}" r="0.42" fill="rgb(${lights.slice(3 * at, 3 * at + 3).join(" ")})"/>`;
  return `<svg viewBox="0 0 ${columns} ${rows}">${Array.from({ length: columns * rows }, (_, at) => disc(at)).join("")}</svg>`;
}

/** Writes the film strip of `moments` as the image `path`. */
export async function writeFilm(browser: Browser, path: string, title: string, moments: Moment[]) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 200 } });
  await page.setContent(`<style>
    body { margin: 0; padding: 20px; background: #14151a; color: #d8dae0; font: 14px system-ui; }
    h1 { margin: 0; font-size: 18px; } p { margin: 4px 0 16px; }
    div { display: grid; grid-template-columns: 120px 900px; gap: 6px 20px; align-items: center; margin-top: 14px; }
    b { grid-row: span 2; } img, svg { display: block; width: 900px; } img { image-rendering: pixelated; }
  </style><h1>${title}</h1><p>1 bar at the tempo 120. In each moment, the picture at the top is the FX preview of the desk. The discs below it are the lights, from the DMX values at the output.</p>
  ${moments.map((moment) => `<div><b>${moment.at}</b><img src="${moment.preview}">${discs(moment)}</div>`).join("")}`);
  await page.screenshot({ path, fullPage: true });
  await page.close();
}
