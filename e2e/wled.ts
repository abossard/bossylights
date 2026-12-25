// The WLED simulator (github.com/abossard/wled-sim), a program outside this repository: a DDP device with pixels that tells the picture that it shows.
// Only a run with `WLED_SIMULATOR`, the folder with its source, uses it. `crates/fx-script/tests/support/wled.rs` starts it in the same way.
import { execFileSync, spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { resolve } from "node:path";
import { waited } from "./waits";

/** The bytes of the last frame of the output, and the count of all frames that it sent. */
type Sent = { bytes: number[]; count: number };

export type Simulator = {
  /** The address of its DDP input. */
  address: string;
  /**
   * Runs `next` until the simulator shows the picture of the 1 frame that it sent, and gives the bytes of both. The simulator shows 1 picture in 15 ms and passes over the frames between.
   * `next` sends 1 or more frames.
   */
  shows: (next: () => Promise<Sent>) => Promise<{ sent: number[]; shown: number[] }>;
  stop: () => Promise<void>;
};

/** The most bytes of pixels in 1 DDP packet. */
const PACKET = 1440;

/** A free TCP port and a free UDP port. */
async function freePorts() {
  const [tcp, udp] = [createServer().listen(0, "127.0.0.1"), createSocket("udp4").bind(0, "127.0.0.1")];
  await Promise.all([once(tcp, "listening"), once(udp, "listening")]);
  const ports = [(tcp.address() as AddressInfo).port, udp.address().port];
  await Promise.all([new Promise((closed) => tcp.close(closed)), new Promise<void>((closed) => udp.close(closed))]);
  return ports;
}

/** Builds the simulator from `source`, and starts it with RGBW pixels in `columns` and `rows`, row by row, and with no window. */
export async function startSimulator(source: string, columns: number, rows: number): Promise<Simulator> {
  const built = resolve("harness/out/wled-sim");
  execFileSync("go", ["build", "-C", source, "-o", built, "./cmd"], { stdio: "inherit" });
  const [http, ddp] = await freePorts();
  const size = ["-cols", String(columns), "-rows", String(rows), "-wiring", "row", "-rgbw=true"];
  const program = spawn(built, ["-headless", "-http", `127.0.0.1:${http}`, "-ddp-port", String(ddp), ...size, "-strict-order=false", "-realtime-timeout-ms=86400000", "-name=Bossylights"], { stdio: "ignore" });
  const ended = once(program, "exit");
  const get = async <T>(path: string): Promise<T> => (await waited("answer", () => fetch(`http://127.0.0.1:${http}/api/inspect/${path}`))).json() as Promise<T>;
  const counts = () => get<{ ddpPackets: number; showCount: number }>("stats");
  // The simulator tells nobody that it listens: a connection before that ends at once with a fault.
  while ((await counts().catch(() => undefined)) === undefined) if (program.exitCode !== null) throw new Error("the WLED simulator ended at its start");
  /** Waits until each packet of the `count` frames of the output arrived, and gives how many pictures the simulator showed until then. */
  const pictures = async ({ bytes, count }: Sent) => {
    let now = await counts();
    while (now.ddpPackets < count * Math.ceil(bytes.length / PACKET)) now = await counts();
    return now.showCount;
  };
  return {
    address: `127.0.0.1:${ddp}`,
    shows: async (next) => {
      let last = await next();
      let before = await pictures(last);
      for (;;) {
        const frame = await next();
        const after = await pictures(frame);
        if (frame.count === last.count + 1 && after > before) return { sent: frame.bytes, shown: [...Buffer.from((await get<{ raw: string }>("framebuffer")).raw, "base64")] };
        [last, before] = [frame, after];
      }
    },
    stop: async () => {
      program.kill();
      await ended;
    },
  };
}
