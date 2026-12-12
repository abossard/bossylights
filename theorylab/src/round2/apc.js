import { fixtureOf, GROUPS, PALETTES, paletteSwatch, POSITIONS } from "../concepts/engine.js";
import { garagePatch } from "../data/garage.js";

// The fixture selection of the Programmer, in the order of the screen. The 8 buttons below the pads
// of the APC mini mk2 and its faders 1 to 8 take the first 8.
export const SELECTION = [
  ...GROUPS.map((g) => ({ name: g.name, ids: g.fixtures })),
  ...[1, 2, 3, 4].map((n) => ({ name: `Line ${n}`, ids: [`strip${n}`] })),
];
export const ATTRIBUTES = ["Intensity", "Colour", "Position", "Beam", "FX", "Channels", "Palettes"];
export const COLOUR_FX = ["tide", "run", "sparkle", "split"];
export const POSITION_FX = ["eight", "sweep"];
export const BEATS = [1, 2, 4, 8, 16, 32];

// The QXF capabilities of one channel of a fixture: what the fixture does at a DMX value.
export const capabilitiesOf = (id, offset) => garagePatch.fixtures.find((f) => f.id === id)?.channels[offset]?.capabilities ?? [];
export const capabilityAt = (id, offset, value) => capabilitiesOf(id, offset).find((c) => value >= c.min && value <= c.max)?.name ?? "";

// The Beam of the Mover: the channel offsets and the 8 choices of each, from the QXF capabilities.
const first = (offset, test, count = 8) => capabilitiesOf("hero", offset).filter(test).slice(0, count).map((c) => ({ name: c.name, value: c.min }));
const plain = (c) => !/,|shake|rotation|Rotation/.test(c.name);
export const BEAM = [
  { key: "wheel", name: "Colour wheel", offset: 7, choices: () => first(7, (c) => plain(c) && c.min < 131) },
  { key: "rgobo", name: "Gobo wheel", offset: 9, choices: () => first(9, plain) },
  { key: "spin", name: "Gobo rotation", offset: 10, choices: () => [{ name: "Stop", value: 0 }, ...[1, 2, 3, 4].map((n) => ({ name: `Right ${n}`, value: 8 + n * 30 })), ...[1, 2, 3].map((n) => ({ name: `Left ${n}`, value: 134 + n * 40 }))] },
  { key: "prism", name: "Prism", offset: 12, choices: () => [{ name: "Open", value: 0 }, { name: "Prism", value: 60 }, ...[1, 2, 3, 4, 5, 6].map((n) => ({ name: `Turn ${n}`, value: 131 + n * 20 }))] },
];

const level8 = (r) => (7 - r) / 7;
const near = (v) => Math.round((1 - v) * 7);
const tint = (on) => (on ? "var(--paper)" : "#3a3631");

// The ring: the pad that the last change on the screen maps to. Each change gives a key, as the pad that does the same.
export function ringOf(attribute, data) {
  const col = Math.max(0, SELECTION.findIndex((s) => s.ids.includes(data.id)));
  if (attribute === "Intensity") return `Intensity:${col}:${near(data.value)}`;
  if (attribute === "Colour") return `Colour:${col}:${Object.keys(PALETTES).indexOf(data.palette)}`;
  if (attribute === "Position") return `Position:${Math.round(data.pan * 7)}:${near(data.tilt)}`;
  if (attribute === "Beam") return `Beam:${data.col}:${data.row}`;
  if (attribute === "FX") return `FX:${data.col}:${data.row}`;
  if (attribute === "Channels") return `Channels:${data.offset % 8}:${near(data.value / 255)}`;
  if (attribute === "Palettes") return `Palettes:${data.index % 8}:${Math.floor(data.index / 8)}`;
  return "";
}

// The 64 pads of the attribute that shows. A pad: its name, its LED colour, and what a press does.
// `p` holds what the Programmer centre does: the same calls as the screen.
export function padsOf(attribute, d, p) {
  const pads = Array.from({ length: 64 }, (_, i) => ({ col: i % 8, row: Math.floor(i / 8), name: "", led: "#1f1c19", press: null }));
  const at = (c, r) => pads[r * 8 + c];
  const ids = () => d.state.selection;
  if (attribute === "Intensity")
    SELECTION.slice(0, 8).forEach((s, c) => {
      const now = d.state.programmer[s.ids[0]]?.intensity;
      for (let r = 0; r < 8; r += 1) Object.assign(at(c, r), { name: `${Math.round(level8(r) * 100)}`, led: now !== undefined && now >= level8(r) - 0.01 ? "var(--layer-manual)" : tint(false), press: () => p.intensity(level8(r), s.ids) });
    });
  if (attribute === "Colour") {
    const names = Object.keys(PALETTES).slice(0, 8);
    SELECTION.slice(0, 8).forEach((s, c) => names.forEach((name, r) => Object.assign(at(c, r), { name, led: paletteSwatch(name), press: () => p.palette(name, s.ids) })));
  }
  if (attribute === "Position")
    for (let c = 0; c < 8; c += 1) for (let r = 0; r < 8; r += 1) Object.assign(at(c, r), { name: `${c + 1}·${8 - r}`, led: "#4a4540", press: () => p.position(c / 7, level8(r)) });
  if (attribute === "Beam")
    BEAM.forEach((b, c) => b.choices().forEach((choice, r) => Object.assign(at(c, r), { name: choice.name, led: d.state.programmer.hero?.beam?.[b.key] === choice.value ? "var(--layer-manual)" : tint(true), press: () => p.beam(b.key, choice.value, c, r) })));
  if (attribute === "FX") {
    [...COLOUR_FX, ...POSITION_FX, "Off"].forEach((kind, r) => Object.assign(at(0, r), { name: kind, led: p.fx().kind === kind ? "var(--layer-manual)" : tint(true), press: () => p.setFx({ kind }, 0, r) }));
    Object.keys(PALETTES).slice(0, 8).forEach((name, r) => {
      Object.assign(at(1, r), { name, led: paletteSwatch(name), press: () => p.setFx({ a: name }, 1, r) });
      Object.assign(at(2, r), { name, led: paletteSwatch(name), press: () => p.setFx({ b: name }, 2, r) });
    });
    BEATS.forEach((beats, r) => Object.assign(at(3, r), { name: `${beats} b`, led: p.fx().beats === beats ? "var(--layer-manual)" : tint(true), press: () => p.setFx({ beats }, 3, r) }));
    for (let r = 0; r < 8; r += 1) Object.assign(at(4, r), { name: `${Math.round(level8(r) * 100)}%`, led: tint(p.fx().size >= level8(r) - 0.01), press: () => p.setFx({ size: Math.max(0.05, level8(r)) }, 4, r) });
  }
  if (attribute === "Channels") {
    const f = fixtureOf(ids()[0]);
    if (f)
      for (let c = 0; c < 8; c += 1) {
        const offset = p.channelPage() * 8 + c;
        if (offset >= f.channels) continue;
        const now = d.state.programmer[f.id]?.channels?.[offset];
        for (let r = 0; r < 8; r += 1) {
          const value = Math.round(level8(r) * 255);
          Object.assign(at(c, r), { name: `${value}`, led: now !== undefined && now >= value ? "var(--layer-manual)" : tint(false), press: () => p.channel(f.id, offset, value) });
        }
      }
  }
  if (attribute === "Palettes") {
    Object.keys(PALETTES).slice(0, 32).forEach((name, i) => Object.assign(pads[i], { name, led: paletteSwatch(name), press: () => p.palette(name, ids(), i) }));
    Object.keys(POSITIONS).slice(0, 32).forEach((name, i) => Object.assign(pads[32 + i], { name, led: "#8a8f99", press: () => p.positionPalette(name, 32 + i) }));
  }
  return pads.map((pad) => ({ ...pad, key: `${attribute}:${pad.col}:${pad.row}` }));
}
