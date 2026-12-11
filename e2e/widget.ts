// A fake ENTTEC DMX USB Pro for a test: a pseudo terminal that answers as the widget does.
// The engine of the test finds each widget in its folder of test adapters (`e2e/engine.ts`).
// That folder is in the output folder of the test, so each widget writes each "send DMX" message that it gets into the frame log of the test (`frames.ts`).
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { frameLogIn, recordFrames } from "./frames";

/**
 * The widget, in Python: Node cannot open a pseudo terminal. It links its port into the folder, answers
 * "get widget parameters" (label 3) with firmware 1.44, and prints the label, the data and the time in milliseconds since 1970 of each message.
 */
const WIDGET = `
import os, pty, sys, time, tty
ANSWER = bytes([0x7E, 3, 5, 0, 44, 1, 9, 1, 40, 0xE7])
master, port = pty.openpty()
tty.setraw(port)
os.symlink(os.ttyname(port), sys.argv[1])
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
        if message[1] == 3:
            os.write(master, ANSWER)
        print(message[1], message[4:-1].hex(), received, flush=True)
`;

export type Widget = {
  /** The name of the widget in the frame log, for example "usb-pro EN000001". */
  name: string;
  /** The data of the last message with `label` that the widget got. For "send DMX" (label 6): the start code, then the channels. */
  last: (label: number) => number[] | undefined;
  /** How many messages with `label` the widget got. */
  count: (label: number) => number;
  /** Removes the widget from the folder and stops it. */
  unplug: () => Promise<void>;
};

/** Plugs a widget with the USB serial number `serial` into the folder of test adapters `adapters`. */
export async function plugWidget(adapters: string, serial: string): Promise<Widget> {
  const link = join(adapters, serial);
  const widget = spawn("python3", ["-I", "-c", WIDGET, link], { stdio: ["ignore", "pipe", "inherit"] });
  const ended = new Promise((exited) => widget.on("exit", exited));
  const last = new Map<number, number[]>();
  const counts = new Map<number, number>();
  const name = `usb-pro ${serial}`;
  const record = recordFrames(frameLogIn(dirname(adapters)), name);
  await new Promise<void>((plugged, failed) => {
    widget.on("error", failed);
    ended.then((code) => failed(new Error(`the widget ${serial} ended with code ${code} before it was plugged`)));
    createInterface({ input: widget.stdout! }).on("line", (line) => {
      if (line === "plugged") return plugged();
      const [label, data, received] = line.split(" ");
      last.set(Number(label), [...Buffer.from(data, "hex")]);
      counts.set(Number(label), (counts.get(Number(label)) ?? 0) + 1);
      // A "send DMX" message (label 6) is one frame: the start code, then the channels from address 1.
      if (Number(label) === 6) record({ received: Number(received), channels: last.get(6)!.slice(1) });
    });
  });
  return {
    name,
    last: (label) => last.get(label),
    count: (label) => counts.get(label) ?? 0,
    unplug: async () => {
      rmSync(link, { force: true });
      widget.kill();
      await ended;
    },
  };
}
