// A fake network with DDP devices for a test, on 127.0.0.1.
// The engine of the test sends its DDP discovery query to the broadcast socket of the network (`e2e/engine.ts`).
// The network gives each query to each device that is on it, as a broadcast does. Each device answers from its own address.
// Each device writes each frame that it gets into the frame log of the test (`frames.ts`).
import { createSocket, type RemoteInfo, type Socket } from "node:dgram";
import { now, recordFrames } from "./frames";

/** Byte 0 of a DDP header: version 1, and the flags. */
const VERSION = 0x40;
const REPLY = 0x04;
const QUERY = 0x02;
const PUSH = 0x01;
/** Byte 3 of a DDP header: the default output device, and the JSON status. */
const OUTPUT = 1;
const STATUS = 251;

export type DdpDevice = {
  /** The IP address of the device, with its port: the source of its status reply, for example 127.0.0.1:50123. */
  address: string;
  /** The name of the device in the frame log, for example "ddp 127.0.0.1:50123". */
  name: string;
  /** The last frame that the device shows: the data type of its packets, then the channels from offset 0. */
  last: () => { type: number; channels: number[] } | undefined;
  /** How many frames the device got. */
  frames: () => number;
  /** Removes the device from the network: it gets no more frames. */
  unplug: () => Promise<void>;
};

export type Network = {
  /** The address that stands for the broadcast address of the network. */
  broadcast: string;
  /** Connects a new DDP device to the network. */
  plug: (model: string) => Promise<DdpDevice>;
  /** The name of each device that was plugged into the network, also of a device that is unplugged now. */
  names: () => string[];
  /** The name of each device that is on the network now. */
  plugged: () => string[];
  /** Stops each device and the network. */
  close: () => Promise<void>;
};

const open = async (): Promise<Socket> => {
  // the default buffer of a Mac holds about 500 frames, and a busy test process then loses the next ones
  const socket = createSocket({ type: "udp4", recvBufferSize: 4 << 20 });
  await new Promise<void>((bound) => socket.bind(0, "127.0.0.1", bound));
  return socket;
};

const isStatusQuery = (packet: Buffer) =>
  packet.length >= 10 && (packet[0] & 0xc0) === VERSION && (packet[0] & QUERY) !== 0 && (packet[0] & REPLY) === 0 && packet[3] === STATUS;

/** The status reply of a device: version 1 with Reply and Push, the sequence of the query, ID 251, then the JSON status. */
const statusReply = (query: Buffer, model: string, mac: string) => {
  const json = Buffer.from(JSON.stringify({ status: { man: "Bossylights test", mod: model, ver: "1.0", mac, push: true, ntp: false } }));
  const header = Buffer.from([VERSION | REPLY | PUSH, query[1] & 0x0f, 0, STATUS, 0, 0, 0, 0, json.length >> 8, json.length & 0xff]);
  return Buffer.concat([header, json]);
};

/** Opens a network whose devices write each frame into the frame log `log`. */
export async function openNetwork(log: string): Promise<Network> {
  const broadcast = await open();
  const devices: { name: string; socket: Socket; answer: (query: Buffer, from: RemoteInfo) => void }[] = [];
  const names: string[] = [];
  broadcast.on("message", (packet, from) => devices.forEach((device) => device.answer(packet, from)));
  return {
    broadcast: `127.0.0.1:${broadcast.address().port}`,
    plug: async (model) => {
      const socket = await open();
      const mac = `02:00:00:00:00:${(devices.length + 1).toString(16).padStart(2, "0")}`;
      const address = `127.0.0.1:${socket.address().port}`;
      const name = `ddp ${address}`;
      names.push(name);
      const record = recordFrames(log, name);
      const answer = (packet: Buffer, from: RemoteInfo) => {
        if (isStatusQuery(packet)) socket.send(statusReply(packet, model, mac), from.port, from.address);
      };
      const device = { name, socket, answer };
      devices.push(device);
      // A frame can come in more than one packet. Push marks the last packet of a frame.
      const shown: number[] = [];
      let type = 0;
      let last: { type: number; channels: number[] } | undefined;
      let frames = 0;
      socket.on("message", (packet, from) => {
        const received = now();
        if (packet.length < 10 || (packet[0] & 0xc0) !== VERSION) return;
        if ((packet[0] & (QUERY | REPLY)) !== 0) return answer(packet, from);
        if (packet[3] !== OUTPUT) return;
        type = packet[2];
        const offset = packet.readUInt32BE(4);
        const data = packet.subarray(10, 10 + packet.readUInt16BE(8));
        data.forEach((value, at) => (shown[offset + at] = value));
        if ((packet[0] & PUSH) === 0) return;
        last = { type, channels: [...shown] };
        frames += 1;
        record({ seq: packet[1] & 0x0f, received, channels: last.channels });
      });
      const unplug = async () => {
        devices.splice(devices.indexOf(device), 1);
        await new Promise<void>((closed) => socket.close(() => closed()));
      };
      return { address, name, last: () => last, frames: () => frames, unplug };
    },
    names: () => [...names],
    plugged: () => devices.map((device) => device.name),
    close: async () => {
      await Promise.all([broadcast, ...devices.map((device) => device.socket)].map((socket) => new Promise<void>((closed) => socket.close(() => closed()))));
    },
  };
}
