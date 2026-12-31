// What each part of the desk does now, for the Engine map and its details. It looks 1 time in each second, and what costs more it asks only while somebody looks. The parts and their names are in architecture.json.
import { createEffect, createRoot, createSignal, on } from "solid-js";
import { createStore, reconcile, unwrap } from "solid-js/store";
import { FRAME, framesNow, loadNow, setSlow } from "./load.js";
import { channels, universes } from "./model.js";
import { pictures } from "./Picture.jsx";
import * as grid from "./grid.js";
import { answers, faults, hear, holding, inputOf, layoutNow, logged, misfits, nameOfWidget, pending, plugged, ready, rateOf, running, s, selected, show } from "./store.js";

const KEEP = 300;
/** Which part does this work of load.js. The scripts are inside of the light. */
const DOES = { Light: "light", "Light of the preview": "preview", "Pictures on buttons": "preview" }, partOf = (x) => (x.script ? "light" : DOES[x.name] ?? "widgets");
/** What the curve of each part shows. */
export const CURVES = { widgets: "Time to draw, in % of a second", fabric: "Time to answer a press, in ms", controls: "Messages in 1 second", desk: "Commands in 1 second", show: "Size of the show, in KB", values: "Channels", preview: "Time to draw, in % of a second", light: "Time for 1 frame, in ms", output: "Frames in 1 second", devices: "Frames in 1 second, all outputs" };

// ---- the presses and the commands: who sent it, and which way it goes through the parts
const IN = { controls: ["controls>desk"], window: ["widgets>fabric", "fabric>desk"], desk: [] }, LIGHT = ["output>light", "output>devices", "stage"];
const WAYS = { show: ["desk>show", "show>values", "values>output", ...LIGHT], live: ["desk>output", ...LIGHT], layout: ["desk>show"] }, NOBODY = { name: "the desk itself", from: "desk" };
let hand = NOBODY, clear, sent = 0, came = 0, waited = null, acts = 0, number = 0;
const watchers = new Set(), [run, setRun] = createSignal(null);
/** The last press: { id, way }. */
export { run };
export const [last, setLast] = createSignal(null);
const flow = (way) => { if (watchers.size) setRun({ id: ++number, way }); };
/** Whose hand is on the desk. It ends with this event, or when he lets the mouse go. */
const hold = (name, from, long) => { hand = { name, from }; clearTimeout(clear); if (!long) clear = setTimeout(() => { hand = NOBODY; }); };
const act = (text, way) => { sent++; acts++; setLast({ text, by: hand.name }); flow([...IN[hand.from], ...WAYS[way]]); };
hear("act", act); createRoot(() => createEffect(on(() => s.blackout, (yes) => { const text = `Blackout ${yes ? "on" : "off"}`; logged(text); act(text, "live"); }, { defer: true })));
hear("message", (c) => { came++; hold(inputOf(c.input).name, "controls"); });
/** From the event to the picture after it. */
const time = (e) => { if (e.isTrusted) requestAnimationFrame(() => setTimeout(() => { waited = performance.now() - e.timeStamp; })); };
/** A press that sends no command stays in the window. */
const quiet = () => { const n = acts; setTimeout(() => n === acts && flow(IN.window.slice(0, 1)), 80); };
addEventListener("pointerdown", (e) => { time(e); hold("mouse", "window", true); quiet(); }, true); addEventListener("pointerup", () => hold("mouse", "window"), true);
addEventListener("keydown", (e) => { if (!e.repeat) time(e); hold("keys", "controls"); }, true);

// ---- 1 look in each second
export const past = Object.fromEntries(Object.keys(CURVES).map((id) => [id, []]));
export const [now, setNow] = createStore({}), [ticks, setTicks] = createSignal(0);
const worst = [], say = (x, digits = 0) => x.toLocaleString("en", { maximumFractionDigits: digits }), many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
export const ms = (x) => (x < 0.1 ? "< 0.1" : x.toFixed(x < 100 ? 1 : 0));
let size = 0, sized = null, lost = [], begin = performance.now(), rates = { frames: 0, slowest: 0, sent: 0, came: 0 };
/** The size of the show and what gets lost cost more, so they wait for somebody who looks. */
function weigh() { if (sized === s.story[0] && size) return; sized = s.story[0]; size = JSON.stringify(unwrap(show)).length / 1024; lost = misfits(show.fixtures); }
/** Each part: [its main number, its unit, a second line, the number for its curve, the rows of its details]. */
function numbers(load) {
  const { frames, slowest, sent, came } = rates, part = (id) => load.filter((x) => partOf(x) === id && !x.script).reduce((t, x) => t + (x.median * x.runs) / 10, 0), light = load.find((x) => x.name === "Light")?.median ?? 0, scripts = load.filter((x) => x.script).length;
  const used = show.outputs.filter((o) => o.unis.length), sum = used.filter(answers).reduce((t, o) => t + rateOf(o), 0), on = show.inputs.filter(plugged).length, opened = grid.opened(layoutNow()), [near, move] = pictures(), acted = last(), wide = show.fixtures.reduce((t, f) => t + channels(f), 0), message = s.log[0] ? `${s.log[0].c.name}: ${s.log[0].value}` : "", hand = holding().length;
  return {
    widgets: [opened.length, "in view", `Drawing ${say(part("widgets"))} %`, part("widgets"), [["In view", opened.map((x) => nameOfWidget(x.widget)).join(", ") || "None"]]],
    fabric: [waited === null ? "–" : say(waited), "ms to answer", "", waited ?? 0, [["Screen", s.layout], ["Selected", many(selected().length, "fixture")]]],
    controls: [on, on === 1 ? "controller" : "controllers", message || "No message yet", came, [["Last message", message || "None"], ...show.inputs.map((i) => [i.name, plugged(i) ? "Connected" : "Not connected"])]],
    desk: [sent, sent === 1 ? "command/s" : "commands/s", "", sent, [["Last command", acted?.text ?? "None"], ["Sent by", acted?.by ?? "–"], ["Steps to undo", s.undo], ["Changes to accept", pending().length]]],
    show: [say(size, size < 10 ? 1 : 0), "KB", "All changes stored", size, [["Fixtures", show.fixtures.length], ["Groups", show.groups.length], ["Cue stacks", show.stacks.length], ["Pages", show.pages.length], ["Songs", Object.keys(show.songs.all).length]]],
    values: [say(wide), "channels", `${hand} in the Programmer`, wide, [["Values in the Programmer", hand], ["Not possible on the fixture", lost.length ? `${lost.slice(0, 3).join(". ")}${lost.length > 3 ? `. ${lost.length - 3} more` : ""}` : "None"]]],
    preview: [near, near === 1 ? "picture" : "pictures", `${move} moving`, part("preview"), [["Time to draw", `${say(part("preview"))} % of a second`]]],
    light: [ms(light), "ms", scripts ? many(scripts, "FX script") : "For 1 frame", light, [["Part of a frame", `${say((light / FRAME) * 100)} %`]]],
    output: [frames, "frames/s", `Longest ${say(slowest)} ms`, frames, [["Longest frame of the last minute", `${say(slowest)} ms`], ["Cue stacks running", running().length], ["Grand Master", s.master]]],
    devices: [used.length, used.length === 1 ? "output" : "outputs", "", sum, []],
  };
}
/** The light that takes longer than a frame, and the FX scripts that miss frames. */
const tooSlow = (load) => load.filter((x) => (x.script ? x.missed > 2 : x.name === "Light" && x.median > FRAME)).map((x) => (x.script ? { name: `${x.name} is too slow`, why: "This FX script misses frames. Use it on fewer pixels, or use another script.", soft: true } : { name: "The light comes late", why: "The calculation takes longer than 1 frame. Use fewer pixels or fewer FX." }));
function publish(got, load) {
  setNow(reconcile(Object.fromEntries(Object.entries(got).map(([id, [main, unit, more, , rows]]) => [id, { main: `${main}`, unit, more, rows: rows.map(([name, value]) => ({ name, value: `${value}` })), work: load.filter((x) => partOf(x) === id).map((x) => ({ name: x.name, time: ms(x.median), worst: ms(x.worst), missed: x.script ? x.missed : null })) }])))); setTicks((n) => n + 1);
}
function look() {
  const at = performance.now(), dt = (at - begin) / 1000, load = loadNow(), [frames, longest] = framesNow(), per = (n) => Math.round(n / dt); begin = at; tellFaults(); setSlow(tooSlow(load));
  if (!document.hidden) { worst.push(longest); if (worst.length > 60) worst.shift(); } rates = { frames: per(frames), slowest: Math.max(0, ...worst), sent: per(sent), came: per(came) }; sent = came = 0; if (document.hidden) return;
  if (watchers.size) weigh(); const got = numbers(load); for (const id in got) { past[id].push(got[id][3]); if (past[id].length > KEEP) past[id].shift(); } if (watchers.size) publish(got, load);
}
/** A fault goes in the session log when it starts and when it ends. What he did himself, and a controller that he plugs in or out, is there already. */
let known = new Map();
function tellFaults() {
  const list = new Map(faults().filter((x) => !x.soft && x.at !== "controls").map((x) => [x.name, x.at])); for (const [name, at] of list) if (!known.has(name)) logged(name, at); for (const [name, at] of known) if (!list.has(name)) logged(`Solved: ${name}`, at); known = list;
}
setInterval(look, 1000);
/** Somebody looks at the parts: the numbers come at once, and then each second. Gives the function that ends it. */
export function watch() { const me = {}, load = loadNow(); watchers.add(me); weigh(); publish(numbers(load), load); return () => watchers.delete(me); }

/** The state of a part: "fault", "near" its limit or something that he did himself, "off" or "good", and its first fault. `all`: the faults that the Doctor shows. */
export function stateOf(id, all) {
  const mine = all.filter((x) => x.at === id), hard = mine.find((x) => !x.soft); if (hard) return ["fault", hard.name]; if (mine.length) return ["near", mine[0].name];
  if (id === "light" && past.light.at(-1) > FRAME / 2) return ["near", "Near its limit"]; if (id === "devices" && !show.outputs.some((o) => o.unis.length)) return ["off", "No output in use"]; if (id === "controls" && !show.inputs.length) return ["off", "No controller in use"]; return ["good", ""];
}
/** The outputs in use, and those with no universe after them. */
export const outputs = () => [...show.outputs].sort((a, b) => !!b.unis.length - !!a.unis.length).map((o) => ({ o, name: o.name, unis: universes(o.unis), rate: ready(o) && answers(o) ? rateOf(o) : 0, fault: !!o.unis.length && !(ready(o) && answers(o)) }));
