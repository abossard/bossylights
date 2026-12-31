// The sample cues of the Garage, to try the contents of a cue: 4 Sharpys, 4 MAC Auras and 4 Generic RGBs, and the cue stack "Demo looks" with
// a cue of 3 rows, a cue that plays the cue stack Colour chase with 1 row of its own, a cue with 12 rows, and 1 more cue.
import { change, freeCell, hear, set, show, showStack, stackOf, thing } from "../store.js";
import { fxStart, pack, TYPES, valuesFor } from "../model.js";
import { spotOf } from "../room.js";

const RIG = [["Clay Paky", "Sharpy", "Sharpy", "Sharpys", [-1.9, -1.45, 1.45, 1.9], 2.5, -1.5], ["Martin", "MAC Aura", "MAC Aura", "MAC Auras", [-1.5, -0.5, 0.5, 1.5], 2.5, -1.5], ["Generic", "Generic RGB", "Generic RGB", "Generic RGBs", [-1.8, -0.6, 0.6, 1.8], 0.1, 1.4]];

function sample(what) {
  const list = RIG.flatMap(([maker, type, name]) => { const t = TYPES.find((x) => x.maker === maker && x.name === type); return [1, 2, 3, 4].map((n) => ({ name: `${name} ${n}`, type: t.key, mode: t.modes[maker === "Martin" ? t.modes.length - 1 : 0].name })); });
  change(what, (d) => {
    const placed = pack(list, d.fixtures).map((f, i) => { const [, , , , across, y, z] = RIG[Math.floor(i / 4)]; return { ...f, id: d.next++, no: d.fixtures.length + i + 1, spot: spotOf(d.room, [across[i % 4], y, z]) }; });
    d.fixtures.push(...placed);
    for (const [i, [, , , group]] of RIG.entries()) d.groups.push({ id: `g${d.next++}`, name: group, ids: placed.slice(i * 4, i * 4 + 4).map((f) => f.id) });
  });
  const group = (name) => thing(show.groups.find((g) => g.name === name).id), id = (name) => String(show.fixtures.find((f) => f.name === name).id);
  const tint = (palette) => show.palettes.find((p) => p.name === palette), colour = (t, name) => ({ ...valuesFor(t, tint(name).rgb), "@Colour": tint(name).id });
  const fx = (column, shape, beats) => ({ [`!${column}`]: { ...fxStart(column, shape), beats, one: false } });
  const sharpys = group("Sharpys"), auras = group("MAC Auras"), rgbs = group("Generic RGBs");
  const rows = (list) => ({ values: Object.fromEntries(list.map(([key, part]) => [key, part])), sets: list.map(([key]) => [key]) });
  const one = (name, part) => { const t = thing(Number(id(name))); return [id(name), part(t)]; };
  const cues = [
    { name: "Sparkle, wave and red", ...rows([[sharpys.id, { d: 100, P: 40, T: 70, ...fx("Intensity", "Sparkle", 1) }], [auras.id, { d: 100, ...colour(auras, "Violet"), ...fx("Intensity", "Wave", 4) }], [rgbs.id, { d: 100, ...colour(rgbs, "Red") }]]) },
    { name: "Chase, blue floor", plays: [{ stack: show.stacks.find((x) => x.name === "Colour chase").id }], ...rows([[rgbs.id, { d: 100, ...colour(rgbs, "Blue") }]]) },
    { name: "Busy mix", ...rows([
      one("Sharpy 1", () => ({ d: 100, P: 30, T: 65, ...fx("Intensity", "Sparkle", 1) })), one("Sharpy 2", (t) => ({ d: 100, ...colour(t, "Blue") })), one("Sharpy 3", (t) => ({ d: 75, ...colour(t, "Amber") })), one("Sharpy 4", () => ({ d: 100, P: 70, T: 65, ...fx("Position", "Circle", 8) })),
      one("MAC Aura 1", (t) => ({ d: 100, ...colour(t, "Cyan") })), one("MAC Aura 2", () => ({ d: 100, ...fx("Colour", "Rainbow", 8) })), one("MAC Aura 3", (t) => ({ d: 50, ...colour(t, "Magenta") })), one("MAC Aura 4", (t) => ({ d: 100, ...colour(t, "Green"), ...fx("Intensity", "Pulse", 2) })),
      one("Generic RGB 1", (t) => ({ d: 100, ...colour(t, "Orange") })), one("Generic RGB 2", (t) => ({ d: 100, ...colour(t, "Blue"), ...fx("Intensity", "Chase", 2) })), one("Mover", (t) => ({ d: 100, P: 50, T: 40, ...colour(t, "Warm white") })), one("UV wash", () => ({ d: 100, u: 100 }))]) },
    { name: "All blue", ...rows([["all", { d: 100, ...colour(thing("all"), "Blue") }]]) },
  ];
  let stack;
  change(what, (d) => {
    stack = d.next++; d.stacks.push({ id: stack, name: "Demo looks", level: 100, unit: "Seconds", cues: cues.map((c) => ({ id: d.next++, fade: 1, time: 0, ...c })) });
    const cell = freeCell(); if (cell !== undefined) d.pages[0].cells[cell] = { stack };
  });
  showStack(stackOf(stack).id); set("played", false);
}
hear("garage", sample);
