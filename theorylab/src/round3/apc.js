import { fixtureOf, hasColour, PALETTES, POSITIONS } from "../concepts/engine.js";
import { BEAM, padsOf } from "../round2/apc.js";
import { hsToRgb } from "../round2/views.jsx";

// Round 3 of the APC mini mk2 as the control surface of the Programmer.
// Faders 1 to 8 set the linear values of the attribute that shows. Fader 9 is the Grand Master.
// In Colour, the pads are a field of colours: the columns are the hue, the rows are the saturation.

const css = ([r, g, b]) => `rgb(${[r, g, b].map((v) => Math.round(v * 255)).join(",")})`;
const colourAt = (col, row) => hsToRgb((col / 8) * 100, 1 - row / 8);

export function padsOf3(attribute, d, p) {
  if (attribute !== "Colour") return padsOf(attribute, d, p);
  return Array.from({ length: 64 }, (_, i) => {
    const [col, row] = [i % 8, Math.floor(i / 8)];
    const rgb = colourAt(col, row);
    return { col, row, key: `Colour:${col}:${row}`, name: "", led: css(rgb), press: () => { p.colour([...rgb, 0]); d.set("ring", `Colour:${col}:${row}`); } };
  });
}

// The 8 faders of the attribute that shows: the name, the value from 0 to `most`, and what a move does.
export function fadersOf(attribute, d, p) {
  const first = d.state.selection[0];
  const hand = (key) => d.state.programmer[first]?.[key];
  const colour = () => { const c = hand("colour"); return Array.isArray(c) ? c : c?.palette ? PALETTES[c.palette] : [0, 0, 0, 0]; };
  const mover = () => d.state.selection.map(fixtureOf).find((f) => f.pan);
  const position = () => { const at = mover() && d.state.programmer[mover().id]?.position; return at?.palette ? POSITIONS[at.palette] : at ?? { pan: 0.5, tilt: 0.3 }; };
  if (attribute === "Intensity")
    return [
      { name: "Intensity", most: 100, value: Math.round(100 * (hand("intensity") ?? 0)), set: (v) => p.intensity(v / 100) },
      { name: "Strobe", most: 100, value: Math.round(100 * (hand("strobe") ?? 0)), set: (v) => (d.state.selection.length ? d.setValue("strobe", v / 100) : d.refuse("Select a fixture")) },
    ];
  if (attribute === "Colour")
    return ["Red", "Green", "Blue", "White"].map((name, i) => ({ name, most: 100, value: Math.round(100 * colour()[i]), set: (v) => (first && hasColour(fixtureOf(first)) ? p.colour(colour().map((x, j) => (j === i ? v / 100 : x))) : d.refuse("Select a fixture with colour")) }));
  if (attribute === "Position")
    return [
      { name: "Pan", most: 100, value: Math.round(100 * position().pan), set: (v) => p.position(v / 100, position().tilt) },
      { name: "Tilt", most: 100, value: Math.round(100 * position().tilt), set: (v) => p.position(position().pan, v / 100) },
    ];
  if (attribute === "Beam") return BEAM.map((b, col) => ({ name: b.name.replace("Colour wheel", "Wheel").replace("Gobo wheel", "Gobo").replace("Gobo rotation", "Rotation"), most: 255, value: d.state.programmer.hero?.beam?.[b.key] ?? 0, set: (v) => p.beam(b.key, v, col, 0) }));
  if (attribute === "FX") return [{ name: "Size", most: 100, value: Math.round(p.fx().size * 100), set: (v) => p.setFx({ size: Math.max(5, v) / 100 }) }];
  if (attribute === "Channels") {
    const f = fixtureOf(first);
    if (!f) return [];
    return Array.from({ length: 8 }, (_, i) => p.channelPage() * 8 + i).filter((offset) => offset < f.channels).map((offset) => ({ name: `${offset + 1}`, most: 255, value: d.state.programmer[f.id]?.channels?.[offset] ?? d.frame().universes.get(f.universe)[f.address - 1 + offset], set: (v) => p.channel(f.id, offset, v) }));
  }
  return [];
}
