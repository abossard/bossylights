// The Theory Lab behind the engine port: wire requests in, wire replies out.
// The Lab stays the independent reference model of the Mixer (simulation/). This adapter
// is the only code between the two. It knows the slice: a generic RGB strip, step looks
// of one colour, pad presses, Master, Blackout and raw holds. It refuses the rest.
import { applyCommand } from "../simulation/src/engine/commands.js";
import { computeFrame } from "../simulation/src/engine/frame.js";

const ADDRESSES = 512;

/** A port to a new Lab. `now` gives the time in µs. */
export function labPort(now) {
  return (events) => {
    let state = empty();
    const strips = new Map(); // fixture -> { at: first channel, pixels }
    let open = true;
    queueMicrotask(() => open && events.opened());
    const answer = (reply) => queueMicrotask(() => open && events.reply(JSON.stringify(reply)));
    const lab = (command) => {
      const result = applyCommand({ ...state, performance: { ...state.performance, timeMs: now() / 1000 } }, command);
      if (!result.refused) state = result.state;
      return result.refused;
    };
    const send = (command) => {
      const [kind, body] = typeof command === "string" ? [command, {}] : Object.entries(command)[0];
      switch (kind) {
        case "PatchStrip": {
          const fixture = strips.size + 1;
          const at = channel(body.at);
          strips.set(fixture, { at, pixels: body.pixels });
          const rules = Array.from({ length: body.pixels * 3 }, (_, index) => rule(at + index));
          state = { ...state, project: { ...state.project, channels: [...state.project.channels, ...rules] } };
          return { Patched: { fixture } };
        }
        case "PutStep": {
          const strip = strips.get(body.step.target.Fixture?.fixture);
          const colour = body.step.values.colour;
          if (strip === undefined || colour == null) return { Refused: { reason: "NotACommand" } };
          const bytes = [colour.red, colour.green, colour.blue].map((word) => word >> 8);
          const values = Array.from({ length: strip.pixels * 3 }, (_, index) => ({ channel: strip.at + index, value: bytes[index % 3] }));
          const look = { id: String(body.look), name: body.name, plan: { kind: "step", values } };
          const looks = [...state.project.looks.filter((other) => other.id !== look.id), look];
          state = { ...state, project: { ...state.project, looks } };
          return "Accepted";
        }
        case "StartLook": {
          const before = state.performance.plays.length;
          if (lab({ type: "StartLook", lookId: String(body.look), rank: "manual" })) return { Refused: { reason: "NoSuchLook" } };
          return { Started: { play: { slot: before, generation: state.performance.nextId - 1 } } };
        }
        case "SetMaster":
          return lab({ type: "SetMaster", value: body.level }) ? { Refused: { reason: "NotACommand" } } : "Accepted";
        case "Blackout":
          lab({ type: "Blackout", on: body.on, holder: "port" });
          return "Accepted";
        case "SetBlackoutLatch":
          lab({ type: "SetBlackoutLatch", on: body.on });
          return "Accepted";
        case "SetChannel":
          return lab({ type: "HoldChannel", channel: channel(body.channel), value: body.value }) ? { Refused: { reason: "NotACommand" } } : "Accepted";
        default:
          return { Refused: { reason: "NotACommand" } };
      }
    };
    return {
      send(request) {
        if (!open) return;
        if (request === "Query" || request === "Subscribe") answer(picture(state));
        else if (request === "Stop") answer("Stopping");
        else if (typeof request === "object" && "Send" in request) answer(send(request.Send.command));
        else answer({ Refused: { reason: "NotACommand" } });
      },
      close() {
        open = false;
      },
    };
  };
}

/** The Lab counts channels from 0 over every universe. */
const channel = ({ universe, address }) => (universe - 1) * ADDRESSES + address - 1;

const rule = (channel) => ({ channel, rest: 0, dark: 0, tie: "latest", jump: false, follows: ["master", "blackout"] });

function empty() {
  return {
    project: { looks: [], channels: [], pairs: [] },
    performance: {
      timeMs: 0,
      beat: 0,
      nextId: 1,
      master: 255,
      modifiers: [],
      blackout: { latched: false, holders: [] },
      identify: { active: false, channels: [] },
      plays: [],
      manualOffers: [],
      activeScripts: [],
      recording: { enabled: false, startedAtMs: 0, commands: [] },
      replay: { active: false, startedAtMs: 0, cursor: 0, commands: [] },
      commandLog: [],
    },
  };
}

/** The parts of a wire Picture the contract reads: the state, the held levels and the frame of universe 1. */
function picture(state) {
  const { values, blackout } = computeFrame(state);
  const frame = Array.from({ length: ADDRESSES }, (_, at) => values[at] ?? 0);
  const held = Array.from({ length: ADDRESSES }, () => 0);
  for (const offer of state.performance.manualOffers) if (offer.channel < ADDRESSES) held[offer.channel] = offer.value;
  return { Picture: { state: { master: state.performance.master, blackout }, universes: [held], frame: [frame] } };
}
