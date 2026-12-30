// The checks of the rules. Run: node --test rules.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as r from "./src/rules.js";

const text = readFileSync(new URL("./src/checks.txt", import.meta.url), "utf8");
const { checks, limits } = r.parse(text);
const find = (id) => checks.find((check) => check.id === id);
const event = (part, word, facts = [], at = 0) => ({ part, word, facts, at, time: "22:14:00" });
const judge = (id, run, set, good) => r.judge(find(id), run, limits, set, good);
const state = (...all) => judge(...all).state;

const USB = "DMX USB Pro";
const lost = event(USB, "lost", [], 1);
const back = (seconds) => event(USB, "ok", [{ name: "back", part: USB, value: seconds }], 2);
const lit = event("Light", "on");
const TRUSS = ["Mover", "Ball"];
const cable = (more = {}) => r.start(find("adapter-cable"), { kept: [lit], expects: { light: TRUSS }, ...more });
const none = { Mover: "no", Ball: "no" };

test("a line that Doctor cannot read is an error, and an unknown limit too", () => {
  for (const line of ["rule Apart when apart > split", "ask a dance because x \"y\"", "hello", "rule Apart at output when apart > nothing says \"x\""]) assert.throws(() => r.parse(`check a "A"\ndo "B"\n${line}`), /cannot read/);
});

test("each rule and each step that waits for a return has a fault that it finds, each question names its fact, and each step says what to look at", () => {
  for (const { id, rules, steps, breaks, for: lines } of checks) {
    const found = breaks.flatMap(({ rules: names }) => names);
    assert.deepEqual(found.sort(), [...rules.map(({ name }) => name), ...steps.filter((step) => step.never).map(() => "never")].sort(), id);
    const asks = steps.flatMap((step) => step.asks.map(({ name }) => name));
    for (const { asks: names } of lines) for (const name of names) assert.ok(asks.includes(name), `${id} ${name}`);
    for (const { do: does, look } of steps) assert.ok(look && /\[|cable|strips|light|music/.test(does), does);
  }
});

const output = (part, after, usual = 13) => ({ name: "after", part, value: after, usual });
const press = (late) => ({ facts: [output(USB, 12), output("LED strips", 12 + late, 16), { name: "apart", part: "LED strips", value: late }] });
const presses = (...late) => r.recent(find("press-to-output"), late.map(press), { output: [USB, "LED strips"] });
for (const [name, late, set, is] of [
  ["10 presses in time", Array(10).fill(3), {}, "Right"],
  ["1 late press is Allowed", [...Array(9).fill(3), 400], {}, "Right"],
  ["2 late presses show, also when the middle is right", [...Array(8).fill(3), 30, 30], {}, "Not right"],
  ["the limit of the operator counts", [...Array(8).fill(3), 30, 30], { split: 30 }, "Right"],
  ["2 late presses are right when he allows 2", [...Array(8).fill(3), 30, 30], { "late-presses": 2 }, "Right"],
  ["3 x usual finds what a wide limit hides", [...Array(8).fill(3), 40, 40], { split: 200 }, "Not right"],
  ["4 x usual is right when he allows it", [...Array(8).fill(3), 40, 40], { split: 200, slow: 4 }, "Right"],
  ["only the last 10 presses count", [400, 400, ...Array(10).fill(3)], {}, "Right"],
  ["9 presses are too few", Array(9).fill(3), {}, "Not known"],
]) test(`press: ${name}`, () => assert.equal(state("press-to-output", presses(...late), set), is));
test("a rig with 1 output does not use the rule Apart, and it can be right", () => {
  const { state: is, unused } = judge("press-to-output", r.recent(find("press-to-output"), Array.from({ length: 10 }, () => ({ facts: [output(USB, 12)] })), { output: [USB] }));
  assert.deepEqual([is, unused], ["Right", ["Apart: the rig has 1 output"]]);
});

test("a step takes only its own event, and shows each other one", () => {
  const other = r.hear(cable(), event("LED strips", "lost"));
  assert.deepEqual([other.phase, other.at, other.heard.map(({ own }) => own)], ["do", 1, [false]]);
  assert.equal(r.missingNow(r.nothing(other)), "The desk did not see: DMX USB Pro: not connected.");
  assert.equal(r.hear(other, lost).phase, "ask");
});

const after = (lights, seconds, wrong) => r.answer(r.hear(r.answer(r.hear(cable(), lost), lights), back(seconds)), wrong);
for (const [lights, seconds, wrong, set, good, is] of [
  ["They kept their light", 0.6, none, {}, [], "Right"], // the first value of the package decides
  ["They kept their light", 9, none, {}, [], "Not right"],
  ["They kept their light", 9, none, { "back-in": 9 }, [], "Right"],
  ["They went dark", 0.6, none, {}, [], "Not right"],
  ["They went dark", 0.6, none, {}, [{ rule: "Not kept", part: USB, value: "They went dark" }], "Good enough"],
  ["They flickered", 0.6, none, {}, [{ rule: "Not kept", part: USB, value: "They went dark" }], "Not right"],
  ["They kept their light", 0.6, { ...none, Ball: "yes" }, {}, [], "Not right"],
  ["They kept their light", 0.6, { Mover: "no" }, {}, [], "Not known"], // Ball has no answer
]) test(`cable: ${lights}, back in ${seconds} s, wrong ${JSON.stringify(wrong)}, set ${JSON.stringify(set)}, accepted ${good.length}: ${is}`, () => assert.equal(state("adapter-cable", after(lights, seconds, wrong), set, good), is));

test("an adapter that does not come back is Not right, and an answer that nobody saw is Not known", () => {
  const silent = r.never(r.answer(r.hear(cable(), lost), "They kept their light"));
  const result = judge("adapter-cable", silent);
  assert.deepEqual([result.state, result.rows[0].says], ["Not right", "did not come back"]);
  assert.equal(state("adapter-cable", r.never(cable())), "Not known"); // the first step waits for no return
  const blind = r.unseen(r.hear(r.unseen(r.hear(cable(), lost)), back(0.6)));
  assert.deepEqual([blind.phase, state("adapter-cable", blind)], ["result", "Not known"]);
});

const LIGHTS = ["Mover", "Ball", "Strobe"];
const levels = (name, more = {}) => ["Mover", "Ball"].map((part) => ({ name, part, value: more[part] ?? 0 }));
const dark = (more) => event("Blackout", "on", levels("level", more));
const light = (more) => event("Blackout", "off", levels("moved", more));
const blackout = (expects = LIGHTS) => r.start(find("blackout"), { kept: [lit], expects: { light: expects }, why: { Strobe: "it was dark before Blackout" } });
for (const [name, level, glow, moved, is] of [
  ["2 of 3 lights were on", {}, "no", {}, "Not known"],
  ["the desk sends light", { Ball: 5 }, "no", {}, "Not right"],
  ["a light glows", {}, "yes", {}, "Not right"],
  ["a light stays dark", {}, "no", { Ball: 80 }, "Not right"],
]) test(`Blackout: ${name}: ${is}`, () => {
  const run = r.hear(r.answer(r.hear(blackout(), dark(level)), { Mover: "no", Ball: glow }), light(moved));
  const result = judge("blackout", run);
  assert.equal(result.state, is);
  if (is === "Not known") assert.deepEqual(result.missing, ["Strobe: it was dark before Blackout."]);
});
test("a second Blackout with the Strobe on completes the result, and each light keeps its own answer", () => {
  const first = r.hear(r.answer(r.hear(blackout(), dark()), { Mover: "no", Ball: "no" }), light());
  const strobe = (name) => [{ name, part: "Strobe", value: 0 }];
  const second = r.hear(r.answer(r.hear(blackout(), event("Blackout", "on", strobe("level"))), { Strobe: "no" }), event("Blackout", "off", strobe("moved")));
  assert.equal(state("blackout", second), "Not known");
  assert.equal(state("blackout", r.merged(find("blackout"), first, second)), "Right");
});
test("an event of a question ends the next step only while its state is still true", () => {
  const asks = r.hear(blackout(), dark());
  const again = [light(), dark()].reduce(r.hear, asks);
  assert.equal(r.answer(again, none).phase, "do");
  const off = [light(), dark(), light()].reduce(r.hear, asks);
  assert.equal(r.answer(off, none).phase, "result");
});
test("after its end a check names what is still not as before", () => {
  assert.deepEqual(r.left(find("blackout"), { Blackout: "on" }).map(({ says }) => says), ["Blackout is still on. Press [Blackout]."]);
  assert.deepEqual(r.left(find("blackout"), { Blackout: "off" }), []);
  assert.equal(r.left(find("adapter-cable"), { [USB]: "lost" }).length, 1);
});

for (const [seen, is] of [["same", "Right"], ["Strobe", "Not right"], ["none", "Not right"]]) test(`the light that is on: ${seen}`, () => {
  let run = r.permit(r.start(find("rig-lights"), { order: ["Ball", "UV wash"], expects: { light: ["Ball", "UV wash"] } }));
  while (run.phase === "ask") run = r.answer(run, seen === "same" ? run.steps[run.at].it : seen);
  assert.equal(run.facts.length, 2);
  assert.equal(state("rig-lights", run), is);
});
for (const [picture, bright, set, is] of [["Picture 1", 33, {}, "Right"], ["Picture 2", 33, {}, "Not right"], ["Picture 1", 55, {}, "Not right"], ["Picture 1", 55, { dim: 25 }, "Right"]]) test(`strips: ${picture}, ${bright} %, set ${JSON.stringify(set)}: ${is}`, () => {
  const run = r.answer(r.answer(r.permit(r.start(find("strips-order"))), picture, { sent: "Picture 1" }), bright);
  assert.equal(state("strips-order", run, set), is);
});

const tapped = (shift, wobble = 0) => r.taps(Array.from({ length: 8 }, (_, i) => 1000 + i * 500 + shift + (i % 2 ? wobble : -wobble)), 1000, 500);
for (const [shift, wobble, late] of [[0, 0, 0], [80, 0, 80], [-40, 10, -40], [480, 0, -20], [250, 5, -250]]) test(`taps ${shift} ms from the beat give ${late} ms`, () => assert.deepEqual(tapped(shift, wobble), { middle: late, spread: wobble * 1.5 }));
for (const [music, lights, is] of [[30, 40, "Right"], [30, 210, "Not right"], [-240, 230, "Right"], [120, 125, "Right"]]) test(`the hand is ${music} ms from the music and ${lights} ms from the light: ${is}`, () => {
  const run = [music, lights].reduce((next, shift) => r.answer(next, tapped(shift).middle, { period: 500 }), r.start(find("light-on-beat"), { kept: [event("Beat", "runs")] }));
  assert.equal(state("light-on-beat", run), is);
});

const today = { day: "24 Dec", time: "19:40", build: "a", patch: 1, away: [] };
test("only a new thing that he must see makes his answer old", () => {
  const is = (id, change = {}, now = today) => r.due(find(id), { ...r.stored(find(id), undefined, today, true), ...change }, now).is;
  const [seen] = r.stored(find("adapter-cable"), undefined, today, true).for;
  assert.equal(is("adapter-cable"), "done");
  assert.equal(is("adapter-cable", { for: [seen] }), "done"); // the line that is not there is for the robot
  assert.equal(is("adapter-cable", { for: [] }), "old");
  assert.equal(is("adapter-cable", { for: ["RIG-CHECK an older text with the same tag"] }), "old");
  assert.equal(is("adapter-cable", { asked: "Another step" }), "old");
  assert.equal(is("adapter-cable", { day: "21 Dec", build: "b", patch: 0 }), "done");
  assert.equal(is("blackout", { day: "21 Dec" }), "done"); // a new evening asks nothing again
  assert.equal(is("blackout", { patch: 0 }), "old");
  assert.equal(is("adapter-cable", {}, { ...today, away: [USB] }), "away");
  assert.equal(r.due(find("adapter-cable"), undefined, today).is, "new");
});
test("a new rule judges the old facts, and with no fact for it the result is old", () => {
  const run = after("They kept their light", 0.6, none);
  const result = r.stored(find("adapter-cable"), run, today, true);
  const change = (from, to) => r.parse(text.replace(from, to)).checks.find(({ id }) => id === "adapter-cable");
  const stricter = change("back > back-in", "back > 0.5");
  assert.deepEqual([r.due(stricter, result, today).is, r.judge(stricter, run, limits).state], ["done", "Not right"]);
  assert.equal(r.due(change("rule Late back at it when back > back-in", "rule Late back at it when gone > 5"), result, today).why, "A new rule has no fact");
  assert.equal(r.due(change("What did the 4 lights do?", "What did they do?"), result, today).is, "old");
});

test("a rehearsal goes by harm, and never asks what is done, not here, or not for a rehearsal", () => {
  const order = [];
  for (let next; (next = r.nextOf(checks, {}, { ...today, away: ["LED strips"] }, order)); ) order.push(next.id);
  assert.deepEqual(order, ["adapter-cable", "rig-lights", "light-on-beat"]);
});

for (const [name, parts, answers, says] of [
  ["all is there", [{ name: USB, need: "needed", connected: true }], {}, "Ready. Not seen: Strobe."],
  ["an output is not there", [{ name: USB, need: "needed", connected: false }], {}, "DMX USB Pro is necessary tonight, and it is not there."],
  ["a part went away", [{ name: "APC", need: "optional", was: true, connected: false }], { APC: "Not needed tonight" }, "APC was there and is gone."],
  ["an optional part", [{ name: "APC", need: "optional", connected: false }], {}, "Do you need APC tonight?"],
  ["he needs it", [{ name: "APC", need: "optional", connected: false }], { APC: "Needed" }, "APC is necessary tonight, and it is not there."],
  ["he needs it, and it comes", [{ name: "APC", need: "optional", connected: true }], { APC: "Needed" }, "Ready. Not seen: Strobe."],
  ["he does not need it", [{ name: "APC", need: "optional", connected: false }], { APC: "Not needed tonight" }, "Ready. Not seen: Strobe."],
]) test(`tonight: ${name}`, () => assert.equal(r.tonight(parts, answers, ["Strobe"]).says, says));

test("a cable that goes out in a show is a question for later, with its facts", () => {
  const [first, ...more] = r.leftBy([lit, lost, event("LED strips", "lost", [], 1), back(0.6)], checks);
  assert.deepEqual([more.length, first.check, first.events.length], [0, "adapter-cable", 2]);
  const run = cable({ kept: [lit, ...first.events], memory: true });
  assert.deepEqual([run.phase, run.at], ["ask", 1]);
  const end = r.answer(r.answer(run, "They kept their light"), none);
  assert.deepEqual([end.phase, state("adapter-cable", end)], ["result", "Right"]);
});
