// A fake ENTTEC DMX USB Pro for a test: a pseudo terminal that answers as the widget does.
// The engine of the test finds each widget in its folder of test adapters (`e2e/engine.ts`).
// That folder is in the output folder of the test, so each widget writes each "send DMX" message that it gets into the frame log of the test (`frames.ts`).
import { spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { frameLogIn, recordFrames } from "./frames";

/**
 * The widget, in Python: Node cannot open a pseudo terminal. It links its port into the folder, answers
 * "get widget parameters" (label 3) with firmware 1.44, and prints the label, the data and the time in milliseconds since 1970 of each message.
 * With the argument "silent" it does not answer, until its standard input gives data. It prints "answered" after each answer.
 * The process of the test holds the write end of the standard input of the widget. When that process ends, the input closes and the widget ends too.
 */
const WIDGET = `
import os, pty, sys, threading, time, tty
ANSWER = bytes([0x7E, 3, 5, 0, 44, 1, 9, 1, 40, 0xE7])
master, port = pty.openpty()
tty.setraw(port)
os.symlink(os.ttyname(port), sys.argv[1])
answers = sys.argv[2] != "silent"
def end_with_input():
    global answers
    while os.read(0, 65536):
        answers = True
    os._exit(0)
threading.Thread(target=end_with_input, daemon=True).start()
print("plugged", flush=True)
got = b""
while True:
    got += os.read(master, 65536)
    received = time.time() * 1000
    while True:
        start = got.find(0x7E)
        got = got[start:] if start >= 0 else b""
        if len(got) < 4:
            break
        size = 5 + (got[2] | got[3] << 8)
        if len(got) < size:
            break
        message, got = got[:size], got[size:]
        if message[-1] != 0xE7:
            got = message[1:] + got
            continue
        if message[1] == 3 and answers:
            os.write(master, ANSWER)
            print("answered", flush=True)
        print(message[1], message[4:-1].hex(), received, flush=True)
`;

export type Widget = {
  /** The name of the widget in the frame log, for example "usb-pro EN000001". */
  name: string;
  /** The data of the last message with `label` that the widget got. For "send DMX" (label 6): the start code, then the channels. */
  last: (label: number) => number[] | undefined;
  /** The data of the first message with `label` that this widget got, as `last` gives it. */
  first: (label: number) => number[] | undefined;
  /** How many messages with `label` the widget got. */
  count: (label: number) => number;
  /** The event "message": the widget got a message, and `first`, `last` and `count` have it. */
  messages: EventEmitter;
  /** A widget that is silent answers from now on. It ends when the widget answered the first question: the desk asks again for the settings of an adapter that is silent. */
  answer: () => Promise<void>;
  /** Removes the widget from the folder and stops it. */
  unplug: () => Promise<void>;
};

/** The stop of each widget that a test plugged, by the folder of test adapters of the test. */
const plugged = new Map<string, Array<() => Promise<void>>>();

/** Stops each widget that a test plugged into the folder of test adapters `adapters`, also a widget that the test did not unplug. */
export async function unplugAll(adapters: string): Promise<void> {
  const stops = plugged.get(adapters) ?? [];
  plugged.delete(adapters);
  await Promise.all(stops.map((stop) => stop()));
}

/**
 * Plugs a widget with the USB serial number `serial` into the folder of test adapters `adapters`. The `adapters` fixture of the test unplugs it at the end of the test (`unplugAll`).
 * With `answers: false` the widget gets each message and answers none: a cable that goes while the desk opens the adapter, and no error tells the desk.
 */
export async function plugWidget(adapters: string, serial: string, { answers = true } = {}): Promise<Widget> {
  const link = join(adapters, serial);
  const widget = spawn("python3", ["-I", "-c", WIDGET, link, answers ? "answers" : "silent"], { stdio: ["pipe", "pipe", "inherit"] });
  const ended = new Promise((exited) => widget.on("exit", exited));
  const unplug = async () => {
    rmSync(link, { force: true });
    widget.kill();
    await ended;
  };
  plugged.set(adapters, [...(plugged.get(adapters) ?? []), unplug]);
  const first = new Map<number, number[]>();
  const last = new Map<number, number[]>();
  const counts = new Map<number, number>();
  const messages = new EventEmitter();
  const name = `usb-pro ${serial}`;
  const record = recordFrames(frameLogIn(dirname(adapters)), name);
  await new Promise<void>((plugged, failed) => {
    widget.on("error", failed);
    ended.then((code) => failed(new Error(`the widget ${serial} ended with code ${code} before it was plugged`)));
    createInterface({ input: widget.stdout! }).on("line", (line) => {
      if (line === "plugged") return plugged();
      if (line === "answered") return void messages.emit("answered");
      const [label, data, received] = line.split(" ");
      last.set(Number(label), [...Buffer.from(data, "hex")]);
      if (!first.has(Number(label))) first.set(Number(label), last.get(Number(label))!);
      counts.set(Number(label), (counts.get(Number(label)) ?? 0) + 1);
      // A "send DMX" message (label 6) is one frame: the start code, then the channels from address 1.
      if (Number(label) === 6) record({ received: Number(received), channels: last.get(6)!.slice(1) });
      messages.emit("message");
    });
  });
  return {
    name,
    first: (label) => first.get(label),
    last: (label) => last.get(label),
    count: (label) => counts.get(label) ?? 0,
    messages,
    answer: async () => {
      const answered = once(messages, "answered");
      widget.stdin!.write("answer");
      await answered;
    },
    unplug,
  };
}
