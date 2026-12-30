// The profiles of the MIDI controllers: which controls one has, what each control sends, and where it is. Only calculations: a controller of the show is { id, name, port, profile }.
// A profile is { id, maker, name, port, rgb: its buttons have each colour, drawn: { rows, columns } or null, grows: its controls are the ones that sent a message, controls }.
// A control is { id, kind: pad, key, shift, fader or knob, n: its number in its kind, name, sends, at: [column, row] in the drawing, start: its function with no mapping }.
import apc from "../../../crates/midi/profiles/apc-mini-mk2.json";
import launchpad from "../../../crates/midi/profiles/launchpad-mini-mk3.json";
import others from "./profiles.json";

const START = { GrandMaster: "Grand Master" }, plain = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const LINE = { fader: "minmax(0, 1.9fr)", pad: "minmax(0, 1fr)" };
/** A profile of the desk, from crates/midi/profiles. Its places make the drawing. */
function ours(p, maker) {
  const controls = p.controls.map(({ name, kind, place: [x, y], address, function: job }) => { const k = kind.toLowerCase(), side = k !== "key" ? k : x === 9 ? "right" : y ? "below" : "top", n = k === "pad" ? (y - 1) * 8 + x - 1 : k === "shift" ? 0 : side === "right" ? y - 1 : x - 1; return { id: `${side} ${n}`, kind: k, n, name, at: [x, y], sends: address.Note === undefined ? `CC ${address.Controller}` : `Note ${address.Note}`, start: job?.Page ? `Page ${job.Page}` : START[job] ?? job }; });
  const ys = controls.map((c) => c.at[1]), top = Math.min(...ys), rows = Array.from({ length: Math.max(...ys) - top + 1 }, (_, i) => LINE[["fader", "pad"].find((k) => controls.some((c) => c.kind === k && c.at[1] === top + i))] ?? "minmax(0, 0.8fr)");
  return { id: plain(p.name), maker, name: p.name, port: p.port, rgb: p.key_led.kind === "Rgb", drawn: { top, rows: rows.join(" "), columns: Math.max(...controls.map((c) => c.at[0])) }, controls };
}
/** The message of a channel of QLC+. */
const message = (n) => { const at = n % 4096, on = n >> 12, [what, from] = [["CC", 0], ["Note", 128], ["Aftertouch", 256], ["Program", 384], ["Channel message", 512]].findLast(([, low]) => at >= low); return `${what} ${at - from}${on ? `, channel ${on + 1}` : ""}`; };
const KIND = { k: "key", f: "fader", n: "knob" };
const theirs = ([maker, name, list]) => { const count = {}; return { id: plain(maker + name), maker, name, port: name, drawn: null, controls: list.map(([name, k, n]) => ({ id: message(n), kind: KIND[k], n: (count[k] = (count[k] ?? -1) + 1), name, sends: message(n) })) }; };
const growing = (id, name, maker) => ({ id, maker, name, drawn: null, grows: true, controls: [] });
export const GENERIC = growing("generic", "Generic MIDI", ""), PROFILES = [ours(apc, "Akai"), ours(launchpad, "Novation"), GENERIC, ...others.map(theirs)];
/** The profile with this id. A file that he loaded has the id "file NAME", and the mockup knows only its name. */
export const profileOf = (id) => PROFILES.find((p) => p.id === id) ?? growing(id, id.replace(/^file (.*?)(\.\w+)?$/, "$1"), "Your file");
/** The profile that fits the name of a port the best. */
export const proposed = (port) => PROFILES.filter((p) => p.port && p.port !== "MIDI" && plain(port).includes(plain(p.port))).sort((a, b) => b.port.length - a.port.length)[0] ?? GENERIC;
/** A control that only its message describes. */
export const byMessage = (sends) => ({ id: sends, kind: sends.startsWith("CC") ? "fader" : "key", n: 0, name: sends, sends });
/** The controls that are on the real device at this port. The device with no profile has 8 buttons and 4 faders. */
export const realControls = (port) => { const p = proposed(port); return p.grows ? [...Array.from({ length: 8 }, (_, i) => `Note ${36 + i}`), ...Array.from({ length: 4 }, (_, i) => `CC ${20 + i}`)].map(byMessage) : p.controls; };
/** The same control in another profile: at the same place when both have a drawing, else the one with the same message. */
export const partner = (c, from, to) => (to.grows ? byMessage(c.sends) : to.controls.find((x) => (from.drawn && to.drawn ? x.id === c.id : x.sends === c.sends)));
/** A show from before there were several controllers: its mappings go to the 1 controller that it had. */
export const withInputs = (d) => (d.inputs ? d : { ...d, inputs: [{ id: "in0", name: apc.name, port: apc.port, profile: PROFILES[0].id }], learn: Object.fromEntries(Object.entries(d.learn).map(([id, job]) => [`in0/${id}`, job])) });
