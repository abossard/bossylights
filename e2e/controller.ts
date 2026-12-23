// A fake APC mini mk2 for a test, on a Unix socket: the engine of the test never opens a real controller.
// The engine finds each MIDI port in its folder of test ports (`engine.ts`): the name of an entry is the name of the port, and the entry is a Unix socket.
// The bytes on the socket are MIDI in both directions, as a stream: one read can hold a part of a message or more than one message. The end of the stream is the USB cable that goes.
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The name of the port of the controller for its keys and its LEDs. */
const PORT = "APC mini mk2 Control";

/** The note of the pad at `column` and `row`, counted from the top left, as the cells of a page of Execute. */
export const padAt = (column: number, row: number) => 8 * (8 - row) + column - 1;
/** The note of the button `n` below the pads, and of the button `n` at the right of them. */
export const lowerKey = (n: number) => 0x64 + n - 1;
export const rightKey = (n: number) => 0x70 + n - 1;
export const SHIFT = 0x7a;
/** The number of the fader `n` from the left. The fader 9 is the last one. */
const faderAt = (n: number) => 0x30 + n - 1;
/** How many LEDs the engine sets: 64 pads, 8 buttons below and 8 at the right. Shift has no LED. */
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

export type Controller = {
  /** The LEDs that are on, by note: the colour and the brightness of a pad, for example "5 at 100%", and "on" or "blinks" for a button. */
  lit: () => Record<number, string>;
  /** How many LEDs the engine set since it opened the port, also to off. */
  told: () => number;
  /** The event "led": the engine set an LED. */
  leds: EventEmitter;
  /** Sends the bytes to the engine in one write. They are not in `log`. */
  send: (...bytes: number[]) => void;
  /** The operator presses, or lets go of, the pad or the button with this note. */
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
  /** Plugs a controller with each LED off. It ends when the engine opened its port. */
  plug: () => Promise<Controller>;
  /** Unplugs each controller and removes the folder. It gives what each controller that was still plugged showed: "no engine opened the port", or the LEDs that were on. */
  close: () => Promise<string[]>;
};

/** Opens a folder of MIDI ports with no controller. It is in the folder for temporary files, because macOS takes at most 104 bytes for the path of a socket. */
export function openMidi(): Midi {
  const folder = mkdtempSync(join(tmpdir(), "midi-"));
  /** The stop of each controller that is plugged, and what it shows. */
  const plugged = new Map<() => Promise<void>, () => string>();
  const plug = async (): Promise<Controller> => {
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
      // An engine that ends by force can reset the connection: the controller then has no engine.
      socket.on("error", () => {});
      socket.on("data", (bytes) => {
        got.push(...bytes);
        for (; got.length >= 3; got = got.slice(3)) {
          const [note, now] = [got[1], shown(got[0], got[1], got[2])];
          if (states.get(note) === now) throw new Error(`the engine set the LED ${note} to "${now}" again`);
          states.set(note, now);
          log.out.push(hex(...got.slice(0, 3)));
        }
        leds.emit("led");
      });
      leds.emit("opened");
    });
    const unplug = async () => {
      if (!plugged.delete(unplug)) return;
      const closed = new Promise((closed) => server.close(closed));
      rmSync(join(folder, PORT), { force: true });
      port?.destroy();
      await closed;
    };
    const lit = () => Object.fromEntries([...states].filter(([, state]) => state !== "off"));
    plugged.set(unplug, () => (port === undefined ? "no engine opened the port" : `the LEDs ${JSON.stringify(lit())}`));
    const opened = new Promise((opened) => leds.once("opened", opened));
    server.listen(join(folder, PORT));
    await opened;
    const send = (...bytes: number[]) => void port!.write(Uint8Array.from(bytes));
    const tell = (...messages: number[][]) => {
      log.in.push(...messages.map((message) => hex(...message)));
      send(...messages.flat());
    };
    const press = (note: number) => tell([0x90, note, 0x7f]);
    const release = (note: number) => tell([0x80, note, 0]);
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
