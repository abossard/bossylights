// A robot that does the checks of Doctor as a person does them (DOCTOR). It reads the text beside Do and presses that control of the desk, or it moves the cable.
// It answers a question from the last frame that each fake device got, as a person answers from the light. It never reads the check, its rules or the values that the desk says.
import type { Locator, Page } from "@playwright/test";
import { stack } from "./cue-stacks";
import { DMX_LIGHTS, LIGHTS, plugAgain, USB_GONE } from "./devices";
import type { DdpDevice } from "./ddp";
import { CLICK_GAP_MS } from "./click-track";
import { type Clock, expect, type Frames } from "./engine";
import { barOf, useLayout } from "./layout";
import type { Widget } from "./widget";

export type Rig = { page: Page; engine: string; clock: Clock; adapters: string; devices: { strips: DdpDevice; usb: Widget }; frames: Frames };

/** What is wrong in the room or at the desk while the person works. */
export type Trouble = {
  /** Whether the lamp gives light. `glows` is the answer of a lamp with no fault, and `cut` says that the cable of the adapter was out. */
  lamp?: (light: string, glows: boolean, cut: boolean) => boolean;
  /** What happens before the person does the step whose Do text fits `step`. */
  before?: { step: RegExp; act: (rig: Rig) => Promise<unknown> };
  /** The adapter that the person puts in again. By default it has no fault. A `silent` one never answers the desk. */
  plug?: (rig: Rig) => Promise<{ usb: Widget; silent: boolean }>;
  /** The light in percent that the person sees at strips that shine with `percent`. By default he sees what the strip got. */
  bright?: (percent: number) => number;
  /** The person presses the answer of a picture 2 times, faster than the next picture of the desk. */
  twice?: true;
  /** An answer that only the person knows. By default the show needs no part that is not there. */
  needs?: boolean;
};

/** Long enough for some frames of each output, so the desk has the bytes after each press. */
export const FRAMES_MS = 200;

/** The channels of each fixture that gives light, from the first channel of its device. The Haze gives none. The line N of the LED Matrix is the universe N of its device. */
export const CHANNELS: Record<string, [from: number, count: number]> = {
  Mover: [1, 23],
  "UV wash": [27, 4],
  Ball: [31, 49],
  Strobe: [81, 7],
  ...Object.fromEntries([0, 1, 2, 3].map((line) => [`LED Matrix line ${line + 1}`, [line * 512 + 1, 320]])),
};
/** The colour macro of the Mover, which rests at 5 and gives no light. */
const MACRO = 21;

/** What a person sees of the LED strip `line` (1 to 4) in the frame `channels` of the strips: its colour, and its light in percent. Its 80 pixels are the same, or it has no colour of its own. */
export function stripIn(channels: number[], line: number): { colour: string; percent: number } {
  const from = (line - 1) * 512;
  const pixels = Array.from({ length: 80 }, (_, pixel) => channels.slice(from + 4 * pixel, from + 4 * pixel + 4));
  const [red, green, blue, white] = pixels[0];
  const percent = Math.round((Math.max(...pixels[0]) / 255) * 100);
  if (pixels.some((pixel) => String(pixel) !== String(pixels[0]))) return { colour: "mixed", percent };
  if (percent === 0) return { colour: "dark", percent };
  const colours = [white > 0 || (red > 0 && red === green && red === blue) ? "White" : "", red > 0 && green + blue + white === 0 ? "Red" : "", green > 0 && red + blue + white === 0 ? "Green" : "", blue > 0 && red + green + white === 0 ? "Blue" : ""];
  return { colour: colours.find(Boolean) ?? "mixed", percent };
}

/** The line under the bar, which has the buttons Doctor and Keep this. */
const toolsOf = (page: Page) => page.getByTestId("tools");
/** The button Doctor in the line under the bar. */
export const doctorButton = (page: Page) => toolsOf(page).getByRole("button", { name: /^Doctor\b/ });
/** The operator marks this moment for later. */
export const keepThis = (page: Page) => press(toolsOf(page), "Keep this");
export const doctorOf = (page: Page) => page.getByRole("region", { name: "Doctor", exact: true });
export const press = (within: Locator, name: string | RegExp) => within.getByRole("button", { name, exact: true }).click();

/** The operator presses Blackout: it goes on, or off. */
export async function pressBlackout(page: Page, on: boolean) {
  const blackout = barOf(page).getByRole("button", { name: /^Blackout/ });
  await blackout.click();
  await expect(blackout).toHaveAccessibleName(on ? "Blackout on" : "Blackout");
}

/** Doctor of one window. The brackets round a control in a check do not show. */
export function doctorIn(page: Page) {
  const view = doctorOf(page);
  return {
    view,
    /** The text beside Do. Playwright gives a definition no name, so it is the one after its term. */
    does: view.locator("dt").filter({ hasText: /^Do$/ }).locator("xpath=following-sibling::dd[1]"),
    /** The question of a step or of the show of tonight: a group with its answers, and its name is the text of the question. */
    question: view.getByRole("group", { name: /^(?:Press each light|Press the light that is on|What did the lights do|Do you need|Which picture is like your strips|Move the slider|Tap 8 times) ?.*[.?]$/ }),
    /** Which step or which light of a check this is. */
    place: view.getByText(/^(?:Step|Light) \d+ of \d+$/),
    /** The faults that the desk found alone in the normal work, a button for each check. */
    found: view.getByRole("group", { name: "The desk found", exact: true }),
    /** What a show left for later: a button for each thing. */
    later: view.getByRole("group", { name: "From the show", exact: true }),
    /** The question of a press on Keep this. */
    mark: view.getByRole("group", { name: "What was wrong?", exact: true }),
    /** The switch for the facts of the normal work. */
    facts: view.getByRole("button", { name: /^Facts from the show\b/ }),
    /** The rehearsal question, before the first check that can take away light or a connection. */
    rehearsal: view.getByRole("group", { name: "Is this a rehearsal?", exact: true }),
    /** The result: its word, how far the proof goes, a group for each rule that finds a fault, and each part with no fact. */
    result: view.getByRole("region", { name: "Result", exact: true }),
    open: async () => {
      await doctorButton(page).click();
      await expect(view).toBeVisible();
    },
    /** The person selects the check `name` in All checks and presses Start. */
    start: async (name: string) => {
      await press(view, "All checks");
      await press(view, new RegExp(`^${name}`));
      await press(view, /^Start\b/);
    },
    /** The word of the result: Right, Not right, Good enough or Not known. */
    expectResult: (word: "Right" | "Not right" | "Good enough" | "Not known") => expect(view.getByRole("region", { name: "Result", exact: true }).getByText(word, { exact: true })).toHaveCount(1),
  };
}

/** The person at the desk `rig`, with `trouble`. */
export function personAt(rig: Rig, trouble: Trouble = {}) {
  const { page, clock, devices, frames } = rig;
  const doctor = doctorIn(page);
  let usb = devices.usb;
  let gone: string | undefined;
  let cut = false;
  let remembered: Record<string, boolean> = {};
  /** How long the time went on for the person, and the engine time less this time at the first tap. */
  let passed = 0;
  let apart: number | undefined;
  /** The time goes on by `ms`, in the engine and in the page. */
  const wait = (ms: number) => {
    passed += ms;
    return clock.advance(ms, gone);
  };

  /** The last frame of the device `name`. */
  const lastOf = (name: string) => frames().filter(({ device }) => device === name).at(-1)?.channels ?? [];

  /** Which lights glow now: the last frame of the device, which a lamp holds when no new frame comes. */
  const looks = () => {
    const [dmx, strips] = [lastOf(usb.name), lastOf(devices.strips.name)];
    return Object.fromEntries(
      LIGHTS.map((light) => {
        const span = CHANNELS[light];
        const channels = DMX_LIGHTS.includes(light) ? dmx : strips;
        const glows = span !== undefined && channels.slice(span[0] - 1, span[0] - 1 + span[1]).some((value, at) => value > 0 && span[0] + at !== MACRO);
        return [light, trouble.lamp?.(light, glows, cut) ?? glows];
      }),
    );
  };

  /** The USB cable comes out, and the person remembers the lights before it. */
  const pullOut = async () => {
    remembered = looks();
    await usb.unplug();
    [gone, cut] = [USB_GONE, true];
  };

  /** The page and the engine have 1 time, as in the room: a command runs an engine frame, and the clock of the page does not go on with it. It gives the engine time. */
  const sameTime = async () => {
    const now = await clock.now();
    apart ??= now - passed;
    const behind = Math.round(now - passed - apart);
    if (behind > 0) await page.clock.runFor(behind);
    passed += Math.max(0, behind);
    return now;
  };

  /** The engine time of the beat that the person taps next. The music has a beat at each whole count of beats (`playSong`), and a light where its light comes up most. */
  const nextBeat = async (inTheLight: boolean) => {
    const now = await sameTime();
    const seen = frames().filter(({ device, t }) => device === usb.name && t !== undefined && t > now - 2 * CLICK_GAP_MS);
    const light = ({ channels }: { channels: number[] }) => channels.reduce((sum, value) => sum + value, 0);
    const rises = seen.slice(1).map((frame, at) => ({ t: frame.t!, by: light(frame) - light(seen[at]) }));
    const beat = inTheLight ? rises.reduce((most, rise) => (rise.by > most.by ? rise : most)).t : 0;
    return beat + Math.ceil((now + 1 - beat) / CLICK_GAP_MS) * CLICK_GAP_MS;
  };

  /** The person taps 8 times, 1 time for each beat. `off` is how late the tap `n` comes. */
  const tap = async (inTheLight: boolean, hand: () => Promise<unknown>, off: (n: number) => number = () => 0) => {
    const first = await nextBeat(inTheLight);
    for (let n = 0; n < 8; n++) {
      await wait(Math.max(0, Math.round(first + n * CLICK_GAP_MS + off(n) - (await clock.now()))));
      await sameTime();
      await hand();
    }
  };

  /** What a person does for each Do text. */
  const HANDS: Array<[RegExp, (control: string) => Promise<unknown>]> = [
    // This press permits the light of Doctor 1 time. The button names the lights.
    [/^Press (Light \d+ (?:lights|strips))\.$/, (name) => press(doctor.view, new RegExp(`^${name}\\b`))],
    [/^Press Cue stack (\d+) in Execute\.$/, async (control) => {
      await useLayout(page, "Show");
      const button = stack(page, Number(control));
      await expect(button, "Doctor asks for light only when there is none").toHaveAttribute("aria-pressed", "false");
      await button.click();
      // A cue stack can start on the next beat.
      await wait(2 * CLICK_GAP_MS);
    }],
    [/^Press Blackout\.$/, () => pressBlackout(page, true)],
    [/^Press Blackout again\.$/, () => pressBlackout(page, false)],
    [/^Pull the USB cable\b.*\.$/, () => pullOut()],
    [/^Put the USB cable in again\.$/, async () => {
      const back = (await trouble.plug?.(rig)) ?? { usb: await plugAgain(rig), silent: false };
      usb = back.usb;
      gone = back.silent ? usb.name : undefined;
    }],
  ];

  /** What a person answers to each question. */
  const answerTo = async (question: Locator, text: string, now: Record<string, boolean>) => {
    if (text.startsWith("Do you need")) return press(question, trouble.needs ? "Needed" : "Not needed tonight");
    if (text.startsWith("What did the lights do")) {
      const kept = DMX_LIGHTS.every((light) => now[light] === remembered[light]);
      return press(question, kept ? /kept their light$/i : /went dark$/i);
    }
    if (text.startsWith("Which picture")) {
      const strips = [1, 2, 3, 4].map((line) => stripIn(lastOf(devices.strips.name), line).colour).join(", ");
      for (const name of ["Picture 1", "Picture 2"]) {
        const picture = question.getByRole("button", { name: new RegExp(`\\b${name}$`) });
        const shows = await picture.getByRole("img").getAttribute("aria-label");
        expect(shows, `${name} says its colours from the top to the bottom`).toMatch(/^(?:(?:Red|Green|Blue|White)(?:, |$)){4}$/);
        if (shows === strips) return picture.click();
      }
      return press(question, "None of them");
    }
    if (text.startsWith("Move the slider")) {
      const { percent } = stripIn(lastOf(devices.strips.name), 1);
      const slider = question.getByRole("slider");
      await slider.press("Home");
      for (let at = 1; at <= (trouble.bright?.(percent) ?? percent); at++) await slider.press("ArrowUp");
      await expect(slider).toHaveAttribute("aria-valuenow", String(trouble.bright?.(percent) ?? percent));
      return press(question, "It is as bright now");
    }
    if (text.startsWith("Tap 8 times")) {
      // Music with the button, and the light with the Space key.
      const inTheLight = /with the light\b/.test(text);
      return tap(inTheLight, () => (inTheLight ? page.keyboard.press("Space") : press(question, "Tap")));
    }
    const isOn = text.startsWith("Press the light that is on");
    const wrong = LIGHTS.filter((light) => (isOn || /glows/.test(text) ? now[light] : now[light] !== remembered[light]));
    for (const light of wrong) {
      const toggle = question.getByRole("button", { name: light, exact: true });
      await expect(toggle, `the picture has ${light}`).toHaveCount(1);
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
    }
    const answer = question.getByRole("button", { name: wrong.length > 0 ? /^Send: / : /^(?:All dark|None is wrong|No light is on)$/ });
    if (!trouble.twice) return answer.click();
    return answer.evaluate((button: HTMLElement) => {
      button.click();
      button.click();
    });
  };

  const person = {
    doctor,
    looks,
    /** The time goes on by some frames. */
    frames: (ms = FRAMES_MS) => wait(ms),
    /** The text beside Do. */
    asked: async () => (await doctor.does.innerText()).trim(),
    /** The person does what the step says and looks. It ends when the step has its event, or at once for a silent adapter. */
    act: async () => {
      const text = await person.asked();
      if (trouble.before?.step.test(text)) await trouble.before.act(rig);
      const hand = HANDS.find(([does]) => does.test(text));
      if (!hand) throw new Error(`the person does not know what to do: ${text}`);
      await hand[1](hand[0].exec(text)?.[1] ?? "");
      await person.frames();
      if (gone === usb.name) return;
      await expect(doctor.does.filter({ hasText: text }), `the desk saw: ${text}`).toHaveCount(0);
    },
    /** The person answers from the lights now, or from `seen`, the lights of a moment that he remembers. */
    answer: async (seen = looks()) => {
      await expect(doctor.question).toHaveCount(1);
      const text = (await doctor.question.getAttribute("aria-label"))!;
      // Doctor asks the same for each light, so only the number of the light changes.
      const answered = text.startsWith("Press the light") ? doctor.view.getByText((await doctor.place.innerText()).trim(), { exact: true }) : doctor.view.getByRole("group", { name: text, exact: true });
      await answerTo(doctor.question, text, seen);
      await expect(answered, `the desk has the answer: ${text}`).toHaveCount(0);
    },
    /** The person taps with the music, and his taps are too far from each other. */
    tapBadly: () => tap(false, () => press(doctor.question, "Tap"), (n) => (n % 2) * 200),
    /** Starts the check `name` in a rehearsal. */
    begin: async (name: string) => {
      await doctor.start(name);
      await press(doctor.rehearsal, /^Yes\b/);
      await expect(doctor.does).toHaveCount(1);
    },
    /** Does each step and answers each question, until the result shows or the adapter stays silent. It gives the Do text of each step. */
    follow: async () => {
      const steps: string[] = [];
      for (;;) {
        await expect(doctor.does.or(doctor.question).or(doctor.result)).not.toHaveCount(0);
        if ((await doctor.result.count()) > 0 || gone === usb.name) return steps;
        if ((await doctor.question.count()) > 0) {
          // A step with no event has its question at once: the person looks at the lights first, for 2 beats.
          if ((await doctor.does.count()) > 0) await person.frames(2 * CLICK_GAP_MS);
          await person.answer();
        } else {
          steps.push(await person.asked());
          await person.act();
        }
      }
    },
    /** The cable of the adapter comes out in the normal work. */
    pullOut: async () => {
      await pullOut();
      await person.frames();
    },
    /** The adapter of the check is well again. */
    plugIn: async () => {
      if (gone === usb.name) await usb.unplug();
      usb = await plugAgain(rig);
      gone = undefined;
      await person.frames();
    },
  };
  return person;
}
