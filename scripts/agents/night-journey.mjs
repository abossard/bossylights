// One journey from plans/632.md. Expected bytes come from the hand table, not the engine.
import { chromium, expect } from "@playwright/test";
import { join } from "node:path";

const ROW_BYTES = 80 * 4;
const DDP_HEADER = 10;
const UNIVERSE_BYTES = 512;
const blueByte = (at) => at % 4 === 2 ? 255 : 0;

/** Read one complete RGBW PUSH from the loopback route that carries universe 2. */
export function ddpRow(packet) {
  if (packet.length < DDP_HEADER) throw new Error("DDP header is incomplete");
  if (packet[0] !== 0x41) throw new Error("DDP flags: expected version 1 and PUSH only");
  if (packet[1] > 15) throw new Error("DDP sequence uses reserved bits");
  if (packet[2] !== 0x1b) throw new Error("DDP data type: expected RGBW with 8 bits per channel");
  if (packet[3] !== 1) throw new Error("DDP display: expected ID 1");
  if (packet.readUInt32BE(4) !== 0) throw new Error("DDP offset: expected 0");
  const length = packet.readUInt16BE(8);
  if (packet.length !== DDP_HEADER + length) throw new Error("DDP length does not match datagram");
  if (length !== UNIVERSE_BYTES) throw new Error("DDP does not carry the complete RGBW row and its universe");
  const spill = packet.subarray(DDP_HEADER + ROW_BYTES).findIndex((value) => value !== 0);
  if (spill !== -1) throw new Error(`Unpatched address ${ROW_BYTES + spill + 1} is not zero`);
  return packet.subarray(DDP_HEADER, DDP_HEADER + ROW_BYTES);
}

/** The first different channel, numbered as on the desk. */
export function rowMismatch(row, blue) {
  for (let at = 0; at < ROW_BYTES; at++) {
    const expected = blue ? blueByte(at) : 0;
    if (row[at] !== expected) return { channel: at + 1, expected, got: row[at] };
  }
  return null;
}

/** No match is null; a colour leak, wrong byte or reversion is an assertion failure. */
export function transition(frames, inputMs, old, next) {
  const entered = BigInt(inputMs) * 1_000_000n;
  let change = null;
  let oldFrames = 0;
  let lastNs = null;
  let clockReversed = false;
  for (const { unixNs, row } of frames) {
    const ns = BigInt(unixNs);
    if (lastNs !== null && ns < lastNs) clockReversed = true;
    lastNs = ns;
    if (ns < entered) continue;
    const mismatch = rowMismatch(row, next);
    if (!mismatch) {
      // Compare the bytes even if this packet is in the input clock's uncertain millisecond.
      change ??= { latencyMs: old === next || ns < entered + 1_000_000n ? null : Number(ns - entered) / 1e6, oldFrames };
    } else if (!change && old !== next && !rowMismatch(row, old)) {
      oldFrames++;
    } else {
      throw new Error(`Row 1 channel ${mismatch.channel}: expected ${mismatch.expected}, got ${mismatch.got}`);
    }
  }
  if (clockReversed && change) change.latencyMs = null;
  return change;
}

// The two Blackout releases reveal the result of each separate hidden pad press.
export const ROUTE = [
  // id, press, look remains active, Blackout active
  ["A1P", "pad", true, false],
  ["A2B", "blackout", true, true],
  ["A4P", "pad", false, true],
  ["A3B", "blackout", false, false],
  ["A1B", "blackout", false, true],
  ["A3P", "pad", true, true],
  ["A4B", "blackout", true, false],
  ["A2P", "pad", false, false],
];
export const WIDTHS = [
  { width: 1280, height: 800, hasTouch: false },
  { width: 390, height: 844, hasTouch: true },
];

class NoEvidence extends Error {
  name = "NoEvidence";
}

/** Read the wire evidence for one press. Missing packets are not a wrong wire state. */
export function inspectPress(frames, inputMs, before, next, expired) {
  const entered = BigInt(inputMs) * 1_000_000n;
  const prior = frames.findLast((f) => BigInt(f.unixNs) < entered);
  if (prior && rowMismatch(prior.row, before)) throw new Error("The wire did not have the previous state before the press");
  const change = transition(frames, inputMs, before, next);
  if (prior && change) return change;
  if (!expired) return null;
  const after = frames.findLast((f) => BigInt(f.unixNs) >= entered);
  if (prior && after) {
    const { channel, expected, got } = rowMismatch(after.row, next);
    throw new Error(`The wire still had the wrong value after the press. Row 1 channel ${channel}: expected ${expected}, got ${got}`);
  }
  throw new NoEvidence("No usable before and after packets for this press");
}

async function sample(witness, start, before, inputMs, next) {
  const deadline = performance.now() + 10_000; // hang guard, not a performance limit
  for (;;) {
    const change = inspectPress(witness.slice(start), inputMs, before, next, performance.now() >= deadline);
    if (change) return change;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function ready(page, url) {
  await page.goto(url);
  await expect(page.getByRole("button", { name: "Blackout", exact: true })).toBeEnabled({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: /^Row 1 blue/ })).toBeEnabled({ timeout: 10_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Use a fresh browser context at each width; the caller starts and resets the real stack. */
export async function runNight({ address, ui, artifacts, repeats, witness, reset, writeAttempt }) {
  const browser = await chromium.launch();
  try {
    for (const { width, height, hasTouch } of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch });
      try {
        await context.addInitScript(() => {
          // Passive observation only. No simulated event or engine timestamp.
          globalThis.nightInputs = [];
          document.addEventListener("pointerdown", (event) => {
            if (event.isTrusted) globalThis.nightInputs.push({ unixMs: Date.now(), pointer: event.pointerType });
          }, { capture: true, passive: true });
        });
        const page = await context.newPage();
        for (let attempt = 1; attempt <= repeats; attempt++) {
          let error;
          try {
            await reset();
            await ready(page, `${ui}/?engine=ws://${address}/api`);
          } catch (cause) {
            error = cause;
          }
          let wasBlue = false;
          for (const [id, press, playing, dark] of ROUTE) {
            const name = `${width}-${attempt}-${id}`;
            const result = { width, height, attempt, id, status: "no evidence" };
            if (error) {
              writeAttempt({ ...result, reason: `Cannot start this step: ${error.message}` });
              continue;
            }
            try {
              const control = press === "pad" ? page.getByRole("button", { name: /^Row 1 blue/ }) : page.getByRole("button", { name: /^Blackout(?: on)?$/ });
              const start = Math.max(0, witness.count() - 1);
              const count = await page.evaluate(() => globalThis.nightInputs.length);
              if (hasTouch) await control.tap();
              else await control.click();
              const inputs = await page.evaluate((start) => globalThis.nightInputs.slice(start), count);
              if (inputs.length !== 1 || inputs[0].pointer !== (hasTouch ? "touch" : "mouse")) {
                throw new NoEvidence("Expected one trusted input of the selected type");
              }
              result.input = inputs[0];
              result.fromPacket = start;
              await expect(page.getByRole("button", { name: dark ? "Blackout on" : "Blackout", exact: true })).toBeVisible();
              await expect(page.getByRole("button", { name: /^Row 1 blue/ })).toHaveAttribute("data-state", playing ? "manual" : "idle");
              const blue = playing && !dark;
              await sample(witness, start, wasBlue, result.input.unixMs, blue);
              if (attempt === 1) {
                await page.screenshot({ path: join(artifacts, `${name}.png`), animations: "disabled", timeout: 10_000 });
                result.screenshot = `${name}.png`;
              }
              // Check the rest of the recorded action window too, not just the first good packet.
              const end = witness.count();
              result.timing = transition(witness.slice(start, end), result.input.unixMs, wasBlue, blue);
              result.timingAmbiguous = blue !== wasBlue && result.timing.latencyMs === null;
              result.throughPacket = end - 1;
              result.status = "pass";
              wasBlue = blue;
            } catch (cause) {
              error = cause;
              result.status = cause instanceof NoEvidence ? "no evidence" : "fail";
              result.reason = cause.message;
              const end = witness.count() - 1;
              if (result.fromPacket !== undefined && end >= result.fromPacket) result.throughPacket = end;
              await page.screenshot({ path: join(artifacts, `${name}-failure.png`), animations: "disabled", timeout: 5000 }).then(
                () => { result.screenshot = `${name}-failure.png`; },
                () => {},
              );
            }
            writeAttempt(result);
          }
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
