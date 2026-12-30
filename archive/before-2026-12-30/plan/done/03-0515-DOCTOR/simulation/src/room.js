// The invented rig: what the desk sends, and what the room shows. Data in, data out.
export const TRUSS = ["Mover", "UV wash", "Ball", "Strobe"];
export const LINES = ["LED Matrix line 1", "LED Matrix line 2", "LED Matrix line 3", "LED Matrix line 4"];
export const LIGHTS = [...TRUSS, ...LINES];
export const BEAT = 500; // ms, 120 BPM
export const FOUR = [[255, 60, 50], [70, 220, 110], [80, 130, 255], [255, 255, 255]];
const WHITE = [255, 255, 255];
const WARM = [255, 170, 80];
const PURPLE = [165, 80, 255];
const LIVE = [[239, 62, 123], [80, 150, 255], [255, 170, 80], [70, 220, 170]];

const all = (level, colour) => Object.fromEntries(LIGHTS.map((name) => [name, { level, colour }]));
/** `light` is the light of Doctor: one name, `order` or `dim`. */
export const sent = ({ stacks, flash, blackout, light, live, late = 0 }, now) => {
  if (blackout) return all(0, WHITE);
  if (light === "order") return { ...all(0, WHITE), ...Object.fromEntries(LINES.map((name, i) => [name, { level: 1, colour: FOUR[i] }])) };
  if (light === "dim") return { ...all(0, WHITE), ...Object.fromEntries(LINES.map((name) => [name, { level: 0.3, colour: WHITE }])) };
  if (light) return { ...all(0, WHITE), [light]: { level: 1, colour: WHITE } };
  if (flash) return all(1, WHITE);
  if (live) return Object.fromEntries(LIGHTS.map((name, i) => [name, { level: 0.45 + 0.4 * Math.sin(now / 900 + i * 1.3), colour: LIVE[(Math.floor(now / 4000) + (i >> 1)) % LIVE.length] }]));
  const base = stacks.includes("Purple") ? all(0.75, PURPLE) : stacks.includes("Warm") ? { ...all(0.8, WARM), Strobe: { level: 0, colour: WARM } } : all(0, WHITE);
  return stacks.includes("Beat") ? { ...Object.fromEntries(LIGHTS.map((name) => [name, { ...base[name], level: base[name].level * 0.25 }])), Ball: { level: Math.max(0, 1 - ((((now - late) % BEAT) + BEAT) % BEAT / BEAT) * 2.2), colour: WHITE } } : base;
};
/** What a person sees: the faults of the rig are in it. `reached` is the last light that came to each fixture. */
export const shown = (reached, faults, blackout) => {
  const seen = { ...reached };
  if (faults.swap) [seen["UV wash"], seen.Strobe] = [seen.Strobe, seen["UV wash"]];
  if (faults.turned) for (const [i, name] of LINES.entries()) seen[name] = reached[LINES[3 - i]];
  if (faults.glow && blackout) seen.Ball = { level: 0.16, colour: WARM };
  return seen;
};
