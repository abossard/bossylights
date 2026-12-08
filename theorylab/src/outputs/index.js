import { packetizeArtNet, nextArtNetSequence } from "./artnet.js";
import { packetizeDdp, nextDdpSequence } from "./ddp.js";
import { packetizeDmxUsbPro } from "./dmx-usb-pro.js";
import { gatherRoute, normalizeRoute } from "./route.js";
import { packetizeSacn, nextSacnSequence } from "./sacn.js";

export * from "./artnet.js";
export * from "./common.js";
export * from "./cutover.js";
export * from "./ddp.js";
export * from "./dmx-usb-pro.js";
export * from "./recovery.js";
export * from "./route.js";
export * from "./sacn.js";
export * from "./schedule.js";

export function outputPackets(frame, output, runtime = {}) {
  const data = gatherRoute(frame, output.route);
  switch (String(output.kind).toLowerCase()) {
    case "usb-dmx":
    case "usb_dmx":
    case "dmx-usb-pro":
    case "dmxusbpro":
      if (normalizeRoute(output.route).length !== 1) {
        throw new RangeError("USB DMX Pro needs exactly one route span.");
      }
      return packetizeDmxUsbPro(data);
    case "ddp": {
      const previous = runtime.sequence ?? output.sequence ?? 0;
      return packetizeDdp(data, {
        ...output,
        sequence: nextDdpSequence(previous),
      });
    }
    case "artnet":
    case "art-net": {
      const count = Math.ceil(data.length / 512);
      const previous = runtime.sequences ??
        output.sequences ?? runtime.sequence ?? output.sequence ?? 0;
      const sequences = Array.from({ length: count }, (_, index) => {
        const current = sequenceAt(previous, index, index, 0);
        return nextArtNetSequence(current);
      });
      return packetizeArtNet(data, {
        ...output,
        firstPortAddress:
          output.firstPortAddress ?? output.portAddress ?? output.universe ?? 1,
        sequences,
      });
    }
    case "sacn":
    case "e1.31": {
      const count = Math.ceil(data.length / 512);
      const previous = runtime.sequences ?? output.sequences;
      const sequences =
        previous === undefined
          ? Array.from({ length: count }, () =>
              runtime.sent > 0
                ? nextSacnSequence(runtime.sequence ?? 0)
                : 0,
            )
          : Array.from({ length: count }, (_, index) =>
              nextSacnSequence(sequenceAt(previous, index, index, 0)),
            );
      return packetizeSacn(data, {
        ...output,
        firstUniverse: output.firstUniverse ?? output.universe ?? 1,
        sequences,
      });
    }
    default:
      throw new RangeError(`Unknown output kind: ${output.kind}`);
  }
}

export function outputFrame(frame, output, runtime = {}) {
  const data = gatherRoute(frame, output.route);
  return {
    id: output.id,
    kind: output.kind,
    data,
    packets: outputPackets(frame, output, runtime),
  };
}

export function advanceProtocolSequences(kind, previous, packetCount) {
  return Array.from({ length: packetCount }, (_, index) => {
    const current = sequenceAt(previous, index, index, 0);
    switch (String(kind).toLowerCase()) {
      case "ddp":
        return nextDdpSequence(current);
      case "artnet":
      case "art-net":
        return nextArtNetSequence(current);
      case "sacn":
      case "e1.31":
        return nextSacnSequence(current);
      default:
        return current;
    }
  });
}

export const packetizeOutput = outputPackets;

function sequenceAt(source, index, address, fallback) {
  if (Array.isArray(source) || ArrayBuffer.isView(source)) {
    return source[index] ?? fallback;
  }
  if (source instanceof Map) {
    return source.get(address) ?? source.get(index) ?? fallback;
  }
  if (source && typeof source === "object") {
    return source[address] ?? source[index] ?? fallback;
  }
  return source ?? fallback;
}
