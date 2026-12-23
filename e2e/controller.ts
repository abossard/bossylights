// A fake APC mini mk2 or Launchpad Mini MK3 for a test, on a Unix socket: the engine of the test never opens a real controller.
// The engine finds each MIDI port in its folder of test ports (`engine.ts`): the name of an entry is the name of the port, and the entry is a Unix socket.
// The bytes on the socket are MIDI in both directions, as a stream: one read can hold a part of a message or more than one message. The end of the stream is the USB cable that goes.
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The note of the pad at `column` and `row`, counted from the top left, as the cells of a page of Execute. */
export const padAt = (column: number, row: number) => 8 * (8 - row) + column - 1;
/** The note of the button `n` below the pads, and of the button `n` at the right of them. */
export const lowerKey = (n: number) => 0x64 + n - 1;
export const rightKey = (n: number) => 0x70 + n - 1;
export const SHIFT = 0x7a;
/** The number of the fader `n` from the left. The fader 9 is the last one. */
const faderAt = (n: number) => 0x30 + n - 1;
/** How many LEDs the engine sets on each model: 64 pads and 2 rows of 8 buttons. The APC mini mk2 has them below and at the right, and Shift has no LED. The Launchpad Mini MK3 has them at the top and at the right, and the test has no LED for its logo. */
export const LEDS = 80;

/** The places of the colours of the controller that the tests use, and the brightness of a pad. The controller has some colours at two places: the first place counts. */
export const RED = 5;
export const WHITE = 3;
const BRIGHTNESS: Record<number, string> = { 0x92: "50%", 0x96: "100%" };
const KEY_LED = ["off", "on", "blinks"];

/** What the LED of a message shows. The controller has no other LED message: the engine must not send one. */
function shown(status: number, note: number, value: number): string {
  const known = note < 64 ? (value === 0 ? "off" : BRIGHTNESS[status] && `${value} at ${BRIGHTNESS[status]}`) : status === 0x90 && [...Array(8).keys()].some((n) => note === lowerKey(n + 1) || note === rightKey(n + 1)) ? KEY_LED[value] : undefined;
  if ((status & 0xf0) !== 0x90 || known === undefined) throw new Error(`the controller has no LED message ${[status, note, value].map((byte) => byte.toString(16)).join(" ")}`);
  return known;
}

/**
 * The numbers of the Launchpad Mini MK3 in its programmer mode (Novation, Launchpad Mini [MK3] Programmer's reference manual, pages 6, 7, 10 and 14): the pad at `column` and `row`, counted from the top left,
 * the button `n` at the top from the left, and the button `n` at the right from the top. A pad sends and takes a note, and a button a controller change.
 */
export const launchpad = {
  padAt: (column: number, row: number) => 10 * (9 - row) + column,
  topKey: (n: number) => 90 + n,
  rightKey: (n: number) => 99 - 10 * n,
  /** The message that the engine sends before the first LED, the programmer mode, and the one that it sends at its end, the live mode. */
  open: "f0002029020d0e01f7",
  close: "f0002029020d0e00f7",
};
const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8];
const LAUNCHPAD_LEDS = EIGHT.flatMap((row) => [...EIGHT.map((column) => launchpad.padAt(column, row)), launchpad.topKey(row), launchpad.rightKey(row)]);

/** What a model of the fake does with MIDI. */
type Device = {
  /** The name of its port for its controls and its LEDs. */
  port: string;
  /** The message of a press on the control with this number, or of its release. */
  key: (number: number, down: boolean) => number[];
  /** How many bytes the first message in `got` has, 0 while it is not whole. */
  length: (got: number[]) => number;
  /** A reader of the messages of one engine. For a message that sets an LED it gives the number of the LED and what it shows. A message that the controller does not have is an error. */
  reader: () => (message: number[]) => [led: number, shows: string] | undefined;
};

const MODELS = {
  "APC mini mk2": {
    port: "APC mini mk2 Control",
    key: (note, down) => (down ? [0x90, note, 0x7f] : [0x80, note, 0]),
    length: (got) => (got.length >= 3 ? 3 : 0),
    reader: () => (message) => [message[1], shown(message[0], message[1], message[2])],
  },
  "Launchpad Mini MK3": {
    port: "LPMiniMK3 MIDI",
    key: (number, down) => [number > 90 || number % 10 === 9 ? 0xb0 : 0x90, number, down ? 0x7f : 0],
    length: (got) => got.indexOf(0xf7) + 1,
    reader: () => {
      let opened = false;
      return (message) => {
        const text = Buffer.from(message).toString("hex");
        if (text === launchpad.open || text === launchpad.close) {
          opened = text === launchpad.open;
          return undefined;
        }
        // The RGB colour of one LED: the header, the command 3, the type 3, the number of the LED and its red, green and blue from 0 to 127.
        const [led, ...rgb] = message.slice(8, -1);
        if (!opened || !text.startsWith("f0002029020d0303") || message.length !== 13 || !LAUNCHPAD_LEDS.includes(led) || rgb.some((part) => part > 127)) throw new Error(`the controller has no LED message ${text}${opened ? "" : " before the message that opens it"}`);
        const shows = rgb.map((part) => part.toString(16).padStart(2, "0")).join(" ");
        return [led, shows === "00 00 00" ? "off" : shows];
      };
    },
  },
} satisfies Record<string, Device>;

export type Model = keyof typeof MODELS;

export type Controller = {
  /** The LEDs that are on, by number. On the APC mini mk2 the colour and the brightness of a pad, for example "5 at 100%", and "on" or "blinks" for a button. On the Launchpad Mini MK3 the red, green and blue of each one as hex, for example "7f 00 00". */
  lit: () => Record<number, string>;
  /** How many LEDs the engine set since it opened the port, also to off. */
  told: () => number;
  /** The event "led": the engine set an LED. */
  leds: EventEmitter;
  /** Sends the bytes to the engine in one write. They are not in `log`. */
  send: (...bytes: number[]) => void;
  /** The operator presses, or lets go of, the pad or the button with this number. */
  press: (note: number) => void;
  release: (note: number) => void;
  tap: (note: number) => void;
  /** The operator moves the fader `n` over `positions`, each from 0 to 127. The engine gets them in one write. */
  move: (n: number, ...positions: number[]) => void;
  /** Each message that the engine got from the controller ("in") and each message that the controller got from the engine ("out"), as hex, for example "90387f". */
  log: { in: string[]; out: string[] };
  /** The USB cable goes. */
  unplug: () => Promise<void>;
};

export type Midi = {
  /** The folder of the MIDI ports of the test. */
  folder: string;
  /** Plugs a controller of this model with each LED off. It ends when the engine opened its port. */
  plug: (model?: Model) => Promise<Controller>;
  /** Unplugs each controller and removes the folder. It gives what each controller that was still plugged showed: "no engine opened the port", or the LEDs that were on. */
  close: () => Promise<string[]>;
};

/** Opens a folder of MIDI ports with no controller. It is in the folder for temporary files, because macOS takes at most 104 bytes for the path of a socket. */
export function openMidi(): Midi {
  const folder = mkdtempSync(join(tmpdir(), "midi-"));
  /** The stop of each controller that is plugged, and what it shows. */
  const plugged = new Map<() => Promise<void>, () => string>();
  const plug = async (model: Model = "APC mini mk2"): Promise<Controller> => {
    const device: Device = MODELS[model];
    const leds = new EventEmitter();
    const states = new Map<number, string>();
    const log: Controller["log"] = { in: [], out: [] };
    const hex = (...bytes: number[]) => Buffer.from(bytes).toString("hex");
    let got: number[] = [];
    let port: Socket | undefined;
    const server = createServer((socket) => {
      port = socket;
      // Each engine that opens the port sets each LED, and then only an LED that changes.
      states.clear();
      got = [];
      const read = device.reader();
      // An engine that ends by force can reset the connection: the controller then has no engine.
      socket.on("error", () => {});
      socket.on("data", (bytes) => {
        got.push(...bytes);
        for (let length = device.length(got); length > 0; length = device.length(got)) {
          const message = got.splice(0, length);
          const set = read(message);
          if (set !== undefined) {
            const [led, now] = set;
            if (states.get(led) === now) throw new Error(`the engine set the LED ${led} to "${now}" again`);
            states.set(led, now);
          }
          log.out.push(hex(...message));
        }
        leds.emit("led");
      });
      leds.emit("opened");
    });
    const unplug = async () => {
      if (!plugged.delete(unplug)) return;
      const closed = new Promise((closed) => server.close(closed));
      rmSync(join(folder, device.port), { force: true });
      port?.destroy();
      await closed;
    };
    const lit = () => Object.fromEntries([...states].filter(([, state]) => state !== "off"));
    plugged.set(unplug, () => (port === undefined ? "no engine opened the port" : `the LEDs ${JSON.stringify(lit())}`));
    const opened = new Promise((opened) => leds.once("opened", opened));
    server.listen(join(folder, device.port));
    await opened;
    const send = (...bytes: number[]) => void port!.write(Uint8Array.from(bytes));
    const tell = (...messages: number[][]) => {
      log.in.push(...messages.map((message) => hex(...message)));
      send(...messages.flat());
    };
    const press = (note: number) => tell(device.key(note, true));
    const release = (note: number) => tell(device.key(note, false));
    return {
      lit,
      told: () => states.size,
      leds,
      send,
      press,
      release,
      tap: (note) => {
        press(note);
        release(note);
      },
      move: (n, ...positions) => tell(...positions.map((position) => [0xb0, faderAt(n), position])),
      log,
      unplug,
    };
  };
  return {
    folder,
    plug,
    close: async () => {
      const shows = [...plugged.values()].map((shows) => shows());
      for (const unplug of plugged.keys()) await unplug();
      rmSync(folder, { recursive: true, force: true });
      return shows;
    },
  };
}
