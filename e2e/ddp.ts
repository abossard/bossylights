// A fake network with devices for DDP and Art-Net for a test, on 127.0.0.1.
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
/** The operation of an Art-Net packet with the channels of 1 universe. */
const ART_DMX = 0x5000;

export type DdpDevice = {
  /** The IP address of the device, with its port: the source of its status reply, for example 127.0.0.1:50123. */
  address: string;
  /** The name of the device in the frame log, for example "ddp 127.0.0.1:50123". */
  name: string;
  /** The last frame that the device shows: the data type of its packets, then the channels from offset 0. */
  last: () => { type: number; channels: number[] } | undefined;
  /** The last channels of each Art-Net universe that the device got. */
  artNet: ReadonlyMap<number, number[]>;
  /** How many frames the device got. */
  frames: () => number;
  /** Removes the device from the network: it gets no more frames. */
  unplug: () => Promise<void>;
};

export type Network = {
  /** The address that stands for the broadcast address of the network. */
  broadcast: string;
  /** Connects a new device to the network. With `artNet` it is an Art-Net node, and its first port has this universe. Else it is a DDP device, which with no `model` does not answer the query, as a WLED. */
  plug: (model?: string, artNet?: number) => Promise<DdpDevice>;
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

/** The answer of an Art-Net node to `ArtPoll`: its short name at byte 26, and 1 port that gets the universe `first` from the network. */
const pollReply = (name: string, first: number) => {
  const reply = Buffer.alloc(207);
  reply.write("Art-Net\0\x00\x21", 0, "latin1");
  reply[18] = first >> 8;
  reply[19] = (first >> 4) & 0x0f;
  reply.write(name.slice(0, 17), 26, "latin1");
  reply[174] = 0x80;
  reply[190] = first & 0x0f;
  return reply;
};

/** Opens a network whose devices write each frame into the frame log `log`. */
export async function openNetwork(log: string): Promise<Network> {
  const broadcast = await open();
  const devices: { name: string; socket: Socket; answer: (query: Buffer, from: RemoteInfo) => void }[] = [];
  const names: string[] = [];
  broadcast.on("message", (packet, from) => devices.forEach((device) => device.answer(packet, from)));
  return {
    broadcast: `127.0.0.1:${broadcast.address().port}`,
    plug: async (model, first) => {
      const socket = await open();
      const mac = `02:00:00:00:00:${(devices.length + 1).toString(16).padStart(2, "0")}`;
      const address = `127.0.0.1:${socket.address().port}`;
      const name = `ddp ${address}`;
      names.push(name);
      const record = recordFrames(log, name);
      const answer = (packet: Buffer, from: RemoteInfo) => {
        if (model === undefined) return;
        if (first === undefined && isStatusQuery(packet)) socket.send(statusReply(packet, model, mac), from.port, from.address);
        if (first !== undefined && packet.toString("latin1", 0, 10) === "Art-Net\0\x00\x20") socket.send(pollReply(model, first), from.port, from.address);
      };
      const device = { name, socket, answer };
      devices.push(device);
      // A frame can come in more than one packet. Push marks the last packet of a frame.
      const shown: number[] = [];
      let type = 0;
      let last: { type: number; channels: number[] } | undefined;
      let frames = 0;
      const artNet = new Map<number, number[]>();
      let sequence = 0;
      socket.on("message", (packet, from) => {
        const received = now();
        if (packet.toString("latin1", 0, 8) === "Art-Net\0") {
          if (packet.readUInt16LE(8) !== ART_DMX) return;
          const channels = [...packet.subarray(18, 18 + packet.readUInt16BE(16))];
          artNet.set(packet.readUInt16LE(14), channels);
          // Each universe is a packet of its own, and the packets of 1 frame have the same sequence number. The first one stands for the frame.
          if (packet[12] !== sequence) record({ received, channels });
          sequence = packet[12];
          return;
        }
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
      return { address, name, last: () => last, artNet, frames: () => frames, unplug };
    },
    names: () => [...names],
    plugged: () => devices.map((device) => device.name),
    close: async () => {
      await Promise.all([broadcast, ...devices.map((device) => device.socket)].map((socket) => new Promise<void>((closed) => socket.close(() => closed()))));
    },
  };
}
