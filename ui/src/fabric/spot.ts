// The light of a beam where it lands: the gobo with the iris and a sharp or a soft edge, in the colour of the beam.
import { createSignal } from "solid-js";
import type { Aim, Body } from "../engine-api";

/** The form of the light, with no colour. */
export interface Form {
  /** The picture in the fixture library, for example "Robe/gobo00036.svg". `undefined`: an open beam. */
  gobo: string | undefined;
  /** How far the iris is open, and how soft the picture is from the focus and the frost: 0 to 1. */
  open: number;
  soft: number;
}

/** The form of the light of a head now, and how far its gobo turned, in radians. */
export interface Look extends Form {
  turned: number;
}
/** How soft the picture is at the ends of the focus. The fixture file does not say where it is sharp, so the desk assumes the middle. */
const OUT_OF_FOCUS = 0.35;
/** What each picture of the light shows of the beam `aim` at `now` ms. */
export function lookOf({ gobos }: Pick<Body, "gobos">, { gobo: now, iris, soft, focus, spin }: Aim, time: number): Look {
  return {
    gobo: gobos.find(({ gobo }) => gobo.wheel === now?.wheel && gobo.slot === now.slot)?.picture,
    open: Math.max(LEAST_OPEN, iris / 100),
    soft: Math.max(soft / 100, focus === null ? 0 : Math.abs(focus / 50 - 1) * OUT_OF_FOCUS),
    turned: (((spin * time) / 1e6) % 1) * 2 * Math.PI,
  };
}

/** The points of a side. The open beam fills this part of it, and the rest is room for a soft edge. */
const SIDE = 160;
export const FILLS = 0.7;
/** The smallest iris still shows some light. */
const LEAST_OPEN = 0.08;
/** The steps of `open`, `soft` and each colour. A fade then makes only this many pictures. */
const STEPS = 24;
/** How many pictures stay ready. The oldest one goes. */
const KEPT = 200;
const stepped = (value: number) => Math.round(value * STEPS) / STEPS;

/** The address of the picture of a gobo. */
export const addressOf = (gobo: string) => `gobos/${gobo.replace(/\.\w+$/, "")}.webp`;

const [arrived, setArrived] = createSignal(0);
/** Changes when the picture of a gobo comes, so that a drawing that reads it draws again. */
export const gobosHere = arrived;

const images = new Map<string, HTMLImageElement>();
/** The picture of `gobo`, or `undefined` until it is here. A gobo with no picture stays an open beam. */
function imageOf(gobo: string) {
  let image = images.get(gobo);
  if (!image) {
    image = new Image();
    image.onload = () => setArrived((count) => count + 1);
    image.src = addressOf(gobo);
    images.set(gobo, image);
  }
  return image.complete && image.naturalWidth > 0 ? image : undefined;
}

function canvasOf(side: number) {
  const context = Object.assign(document.createElement("canvas"), { width: side, height: side }).getContext("2d")!;
  context.imageSmoothingQuality = "high";
  return context;
}

const ready = new Map<string, HTMLCanvasElement>();
function kept(key: string, make: () => HTMLCanvasElement) {
  const found = ready.get(key) ?? make();
  ready.delete(key);
  ready.set(key, found);
  if (ready.size > KEPT) ready.delete(ready.keys().next().value!);
  return found;
}

/** The form in white on black. A soft one is drawn small and then enlarged. */
function white(image: HTMLImageElement | undefined, open: number, soft: number) {
  const side = Math.max(8, Math.round(SIDE / (1 + 14 * soft)));
  const small = canvasOf(side);
  small.fillRect(0, 0, side, side);
  small.beginPath();
  small.arc(side / 2, side / 2, (side / 2) * FILLS * open, 0, 2 * Math.PI);
  small.clip();
  const [first, wide] = [(side * (1 - FILLS)) / 2, side * FILLS];
  if (image) small.drawImage(image, first, first, wide, wide);
  else {
    const lamp = small.createRadialGradient(side / 2, side / 2, 0, side / 2, side / 2, wide / 2);
    lamp.addColorStop(0, "#fff");
    lamp.addColorStop(1, "#b4b4b4");
    small.fillStyle = lamp;
    small.fillRect(0, 0, side, side);
  }
  const full = canvasOf(SIDE);
  full.drawImage(small.canvas, 0, 0, SIDE, SIDE);
  return full.canvas;
}

/** The picture of `form` in the colour `rgb`, from 0 to 255, on black. Its open beam has the radius `FILLS` of half a side. */
export function spotOf(form: Form, rgb: readonly number[]): HTMLCanvasElement {
  const image = form.gobo === undefined ? undefined : imageOf(form.gobo);
  const [open, soft] = [stepped(form.open), stepped(form.soft)];
  const colour = rgb.map((part) => Math.round(stepped(part / 255) * 255)).join(" ");
  const key = `${image ? form.gobo : ""}|${open}|${soft}`;
  return kept(`${key}|${colour}`, () => {
    const lit = canvasOf(SIDE);
    lit.drawImage(kept(key, () => white(image, open, soft)), 0, 0);
    lit.globalCompositeOperation = "multiply";
    lit.fillStyle = `rgb(${colour})`;
    lit.fillRect(0, 0, SIDE, SIDE);
    return lit.canvas;
  });
}
