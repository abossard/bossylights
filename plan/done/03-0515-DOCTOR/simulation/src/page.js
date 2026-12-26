import * as rules from "./rules.js";
import * as room from "./room.js";

const el = (id) => document.getElementById(id);
const { checks, limits } = parse(el("checks").textContent);
/** Checks that the simulation shows in the list only. */
const seeds = [
  ["evening", "The full evening", "Missed frames, late frames, lost records and the last save", [], "Right", "24 Dec", "19:39", "The desk alone"],
  ["engine-again", "The engine ends and starts again", "The app starts the engine again", ["rehearsal"], "Good enough", "21 Dec", "18:02", "The lights went dark. You accepted it"],
  ["strips-power", "Power and network of the strips", "The strips are an output of their own", ["rehearsal"], "Right", "21 Dec", "18:06", "Up to the light"],
  ["virtualdj", "VirtualDJ and its decks", "The desk connects again alone", ["rehearsal"], "Right", "21 Dec", "18:10", "Up to the light"],
  ["song-follows", "The show follows the song that you hear", "The Playhead follows the deck", ["rehearsal"], "Right", "21 Dec", "18:12", "Up to the light"],
  ["blackout-key", "Blackout on the controller", "Blackout has a button on the controller", ["rehearsal"]],
];
for (const [id, name, what, when] of seeds) checks.push({ id, name, when, for: [{ item: id, what, asks: when.length ? ["seen"] : [] }], takes: [], after: [], steps: [], rules: [], gear: id === "blackout-key" ? "APC mini mk2" : undefined, harm: 0 });
const checkOf = (id) => checks.find((check) => check.id === id);

const faultNames = { glow: "Ball glows in Blackout", late: "Some presses reach the strips late", silent: "The adapter stays silent", turned: "Strips in reverse order", swap: "2 lights changed places", music: "The light comes after the music" };
const HAND = 40; // ms: taps that are farther from each other decide nothing
const state = {
  open: false, view: "home", picked: null, run: null, live: false, collect: true, build: "5a17a37", rebuilt: false, patch: 1, rehearsal: undefined, wants: null,
  results: Object.fromEntries(seeds.filter(([, , , , said]) => said).map(([id, , what, , said, day, time, line]) => [id, { day, time, build: "38c82c8", guided: line !== "The desk alone", for: [`${id} ${what}`], said, line }])),
  tonight: {}, touched: [], dark: null, presses: [], count: 0, set: {}, good: {}, words: {}, photo: {}, later: [], away: ["APC mini mk2"], show: [], marks: [], note: "",
  faults: { glow: true, late: true, silent: false, turned: false, swap: false, music: false }, faultsOpen: false,
  say: false, text: false, pressed: [], times: [], hand: "", flip: 0, square: 60,
};
const desk = { stacks: ["Warm"], flash: false, blackout: false, usb: true, net: true, usbLive: true, netLive: true };
let clock = Date.UTC(2026, 11, 24, 19, 40);
let from = performance.now();

const time = () => new Date(clock + performance.now() - from).toISOString().slice(11, 19);
const setClock = (hour, minute) => ([clock, from] = [Date.UTC(2026, 11, 24, hour, minute), performance.now()]);
const now = () => ({ day: "24 Dec", time: time().slice(0, 5), build: state.build, patch: state.patch, away: state.away });
const outputs = () => [...(desk.usbLive ? ["DMX USB Pro"] : []), ...(desk.netLive ? ["LED strips"] : [])];
/** The state of each part that a check compares at its end. */
const truth = () => ({ Blackout: desk.blackout ? "on" : "off", "DMX USB Pro": desk.usbLive ? "ok" : "lost", "LED strips": desk.netLive ? "ok" : "lost" });
const lightsOn = (stacks) => LIGHTS.filter((name) => sent({ stacks }, 0)[name].level > 0);
/** The result of a check. A check that the desk decides alone has its result from the last presses. */
const resultOf = (id) => (checkOf(id).last ? stored(checkOf(id), recent(checkOf(id), state.presses, { output: outputs() }), now(), false) : state.results[id]);
const dueNow = (check) => due(check, resultOf(check.id), now());
const judged = (id) => {
  const { run, said } = resultOf(id);
  return run ? judge(checkOf(id), run, limits, state.set, state.good[id]) : { state: said, rows: [], missing: [], unused: [] };
};
const lightOf = (run) => (run?.phase === "ask" ? (run.steps[run.at].light === "it" ? run.steps[run.at].it : run.steps[run.at].light) : undefined);
const later = () => leftBy(state.show, checks);
/** The lights that nobody saw in Blackout. */
const notSeen = () => LIGHTS.filter((name) => !state.results.blackout?.run.facts.some((fact) => fact.name === "glow" && fact.part === name));
/** The button of the open show that lights the most lights with no answer. */
const stackFor = () => ["Purple", "Warm"].find((name) => notSeen().every((light) => lightsOn([name]).includes(light))) ?? "Purple";
/** What is open for tonight: 1 thing, or Ready. */
const evening = () => {
  const parts = [["DMX USB Pro", desk.usbLive], ["LED strips", desk.netLive]].map(([name, connected]) => ({ name, connected, need: "needed", was: true }));
  const show = tonight([...parts, { name: "APC mini mk2", need: "optional", was: false, connected: !state.away.includes("APC mini mk2") }], state.tonight, notSeen());
  if (show.is !== "Ready") return show;
  if (state.dark || dueNow(checkOf("blackout")).is !== "done") return { is: "open", part: "Blackout" };
  return judged("blackout").state === "Not right" ? { is: "Not right", part: "Blackout", says: "Blackout on each light is not right.", check: "blackout" } : show;
};
/** What a check changed, and what is still not as before. */
const stillOpen = () => [...new Set(state.touched)].filter((id) => id !== state.run?.check).flatMap((id) => left(checkOf(id), truth()));

// Actions of the desk

/** The run after an event or an answer: a finished one gives its result. */
const go = (run) => {
  const same = run && state.run && ["at", "phase", "ask"].every((each) => run[each] === state.run[each]);
  Object.assign(state, { run, ...(!same && { pressed: [], times: [], hand: "", say: false, text: false }) }); // an event during a question keeps his answer
  if (run?.phase !== "result") return;
  state.note = "";
  const check = checkOf(run.check);
  state.results[check.id] = stored(check, merged(check, state.results[check.id]?.run, run), now(), true);
  Object.assign(state, { run: null, view: "result", picked: check.id });
};
const emit = (part, word, facts = []) => {
  const event = { part, word, facts, at: performance.now(), time: time() };
  if (state.live) state.show.push(event);
  else if (state.run) go(hear(state.run, event));
  if (word === "press" && state.collect) state.presses.push(event);
  if (part === "Blackout" && !state.live && state.run?.check !== "blackout" && state.view !== "result") keepDark(event);
  render();
};
/** A Blackout of the normal work: the desk keeps its facts, and asks later only what the light did. */
const keepDark = (event) => {
  state.note = "";
  if (event.word === "on") state.dark = desk.before.some((name) => notSeen().includes(name)) ? { time: event.time, events: [event] } : null;
  else state.dark?.events.push(event);
};
const endsLight = (why) => lightOf(state.run) && go(stop(state.run, why));
const pressed = (count, late) => {
  const apart = late && count % 3 === 0 ? 61 : 3;
  const wobble = [0, 1, -1, 2, 0][count % 5];
  return [
    ...(desk.usbLive ? [{ name: "after", part: "DMX USB Pro", value: 12 + wobble, usual: 13 }] : []),
    ...(desk.netLive ? [{ name: "after", part: "LED strips", value: 12 + apart, usual: 16 }] : []),
    ...(desk.usbLive && desk.netLive ? [{ name: "apart", part: "LED strips", value: apart }] : []),
  ];
};
const flash = (on) => {
  if (desk.flash === on) return;
  desk.flash = on;
  if (!on) return render();
  emit("Flash", "press", pressed(state.count++, state.faults.late));
};
const waits = {};
const plug = (cable) => {
  const [part, live, back] = cable === "usb" ? ["DMX USB Pro", "usbLive", 580] : ["LED strips", "netLive", 900];
  desk[cable] = !desk[cable];
  clearTimeout(waits[cable]);
  if (!desk[cable]) {
    if (desk[live]) waits[cable] = setTimeout(() => ((desk[live] = false), emit(part, "lost")), 120);
  } else if (!desk[live] && !(cable === "usb" && state.faults.silent)) {
    waits[cable] = setTimeout(() => ((desk[live] = true), emit(part, "ok", [{ name: "back", part, value: back / 1000 }])), back);
  }
  render();
};
/** Starts a check. `takes` waits for the answer to "Is this a rehearsal?". */
const begin = (id) => {
  const check = checkOf(id);
  if (check.takes.length && !state.rehearsal) return Object.assign(state, { view: "rehearsal", wants: { do: "start", id }, picked: id });
  Object.assign(state, { note: "", flip: Math.random() < 0.5 ? 0 : 1, square: 60, dark: null });
  state.words[id] = "";
  delete state.photo[id];
  state.good[id] = [];
  if (check.after.length) state.touched.push(id);
  const order = [...TRUSS].sort(() => Math.random() - 0.5);
  const kept = [...(lightsOn(desk.stacks).length && !desk.blackout ? [{ part: "Light", word: "on" }] : []), ...desk.stacks.map((part) => ({ part, word: "runs", time: time(), at: 0 }))];
  go(start(asNow(check), { order, kept, ...expected(id) }));
  state.view = "run";
};
/** The check without the step that puts light on, when light is on. */
const asNow = (check) => (lightsOn(desk.stacks).length ? { ...check, steps: check.steps.filter(({ until }) => until?.part !== "Light") } : check);
const expected = (id) => ({ expects: { light: id === "blackout" ? LIGHTS : TRUSS, output: outputs() }, why: id === "blackout" ? Object.fromEntries(LIGHTS.map((name) => [name, "it was dark before Blackout"])) : {} });

const act = {
  plug,
  stack: (name) => {
    endsLight("You started a cue stack. The light of Doctor ended.");
    const runs = desk.stacks.includes(name);
    desk.stacks = runs ? desk.stacks.filter((each) => each !== name) : [...desk.stacks, name];
    if (runs) return;
    if (state.run?.phase === "do" && state.run.steps[state.run.at].until.part === "Light") emit("Light", "on");
    else emit(name, "runs");
  },
  release: () => (desk.stacks = []),
  blackout: () => {
    endsLight("You pressed Blackout. The light of Doctor ended.");
    if (!desk.blackout) desk.before = lightsOn(desk.stacks);
    desk.blackout = !desk.blackout;
    emit("Blackout", desk.blackout ? "on" : "off", desk.before.map((part) => ({ name: desk.blackout ? "level" : "moved", part, value: 0 })));
  },
  live: (on) => {
    if (state.live === (on === "on")) return;
    Object.assign(state, { live: on === "on", note: "", rehearsal: undefined });
    if (state.live) Object.assign(state, { show: [], marks: [], dark: null });
    if (state.live) desk.blackout = false;
    if (lightOf(state.run)) state.run = null;
    if (!state.live && !state.run) state.view = "home";
    setClock(...(state.live ? [22, 14] : [23, 50]));
  },
  build: () => {
    Object.assign(state, { rebuilt: true, build: "7c20e1b", presses: [] });
    state.faults.late = false;
    checkOf("press-to-output").for.push({ item: "STRIPS-TIME", what: "Repaired: the strips come at the same time", asks: [] });
    checkOf("virtualdj").for.push({ item: "VDJ-AGAIN", what: "New: the light holds when VirtualDJ comes back", asks: ["return"] });
    if (!state.run) state.view = "list";
  },
  faults: () => (state.faultsOpen = !state.faultsOpen),
  fault: (name) => {
    state.faults[name] = !state.faults[name];
    if (name !== "silent" || state.faults.silent || !desk.usb || desk.usbLive) return;
    desk.usbLive = true;
    emit("DMX USB Pro", "ok", [{ name: "back", part: "DMX USB Pro", value: 0.58 }]);
  },
  keep: () => {
    state.marks.push({ time: time(), light: structuredClone(reached) });
    state.note = `Kept at ${time()}: the last 20 s.`;
  },
  collect: () => (state.collect = !state.collect),

  // Doctor
  doctor: () => (state.open = !state.open),
  home: () => Object.assign(state, { view: "home", picked: null, note: "" }),
  list: () => Object.assign(state, { view: "list", picked: null, note: "" }),
  need: (value) => (state.tonight[evening().part] = value),
  rehearse: () => {
    if (!state.rehearsal) return Object.assign(state, { view: "rehearsal", wants: { do: "rehearse" } });
    const next = nextOf(checks, state.results, now(), state.later);
    Object.assign(state, next ? { view: "check", picked: next.id, note: "" } : { view: "home", note: "The rehearsal has no more checks." });
  },
  yes: () => {
    state.rehearsal = true;
    if (state.wants.do === "start") begin(state.wants.id);
    else act.rehearse();
  },
  no: () => Object.assign(state, { rehearsal: false, view: "home", note: "This check is for a rehearsal. Doctor starts nothing now." }),
  pick: (id) => {
    state.away = state.away.filter((gear) => gear !== checkOf(id).gear);
    Object.assign(state, { view: checkOf(id).last || dueNow(checkOf(id)).is === "done" ? "result" : "check", picked: id, text: false, say: false });
  },
  start: begin,
  answerDark: () => {
    const { events } = state.dark;
    state.dark = null;
    go(start(asNow(checkOf("blackout")), { kept: [{ part: "Light", word: "on" }, ...events], memory: !desk.blackout, ...expected("blackout") }));
    if (state.run) state.view = "run";
  },
  memory: (place) => {
    const { check, events } = later()[place];
    state.show = state.show.filter((event) => !events.includes(event));
    go(start(asNow(checkOf(check)), { kept: [{ part: "Light", word: "on" }, ...events], memory: true, ...expected(check) }));
    state.view = "run";
  },
  wrong: (said) => {
    const { time: at } = state.marks.shift();
    Object.assign(state, { note: `Kept: ${at}, ${said}. A repair can read it.`, view: "home" });
  },
  marked: () => (state.view = "marked"),
  notNow: (id) => (state.later.push(id), (state.view = "home")),
  noGear: (id) => {
    state.away.push(checkOf(id).gear);
    Object.assign(state, { run: null, view: "home", note: `Doctor asks again when ${checkOf(id).gear} is here.` });
  },
  permit: () => go(permit(state.run)),
  nothing: () => (state.run = nothing(state.run)),
  again: () => (state.run = { ...state.run, stuck: false }),
  never: () => go(never(state.run)),
  unseen: () => go(unseen(state.run)),
  end: () => Object.assign(state, { run: null, view: "home" }),
  say: () => (state.say = !state.say),
  text: () => {
    state.text = !state.text;
    if (state.text) requestAnimationFrame(() => document.querySelector("pre")?.scrollIntoView());
  },
  answer: (value) => go(answer(state.run, value, askNow().kind === "compare" ? { sent: `Picture ${state.flip + 1}` } : {})),
  light: (name) => {
    if (askNow().shows === "one") return go(answer(state.run, name));
    state.pressed = state.pressed.includes(name) ? state.pressed.filter((each) => each !== name) : [...state.pressed, name];
  },
  lights: () => go(answer(state.run, askNow().shows === "one" ? "none" : Object.fromEntries(shownIn(askNow()).map((name) => [name, state.pressed.includes(name) ? "yes" : "no"])))),
  square: () => go(answer(state.run, state.square, { seen: state.square })),
  good: (place) => {
    const { rule, part, value } = judged(state.picked).rows[place];
    (state.good[state.picked] ??= []).push({ rule, part, value });
  },
  allow: (text) => setLimit(...text.split(" ").map((each, i) => (i ? +each : each))),
  less: (name) => setLimit(name, limitNow(name) - stepOf(name)),
  more: (name) => setLimit(name, limitNow(name) + stepOf(name)),
  openPatch: () => (state.note = "On the desk this opens Patch at the light. The simulation has no Patch."),
};
const askNow = () => state.run.steps[state.run.at].asks[state.run.ask];
/** The lights of a picture. Blackout shows only the lights that were on before the press. */
const shownIn = ({ shows }) => (shows === "lit" ? desk.before : TRUSS);
const allowNow = (name) => limits.find((each) => each.name === name);
const limitNow = (name) => state.set[name] ?? allowNow(name).value;
const stepOf = (name) => (allowNow(name).to <= 10 && allowNow(name).from % 1 ? 0.1 : 1);
/** 1 number for the full desk: each check that uses this limit has the new one. */
const setLimit = (name, value) => {
  const { from: low, to: high } = allowNow(name);
  state.set[name] = Math.min(high, Math.max(low, +(Math.round(value / stepOf(name)) * stepOf(name)).toFixed(1)));
};
const tap = () => {
  if (state.run?.phase !== "ask" || askNow().kind !== "tap" || state.live) return;
  state.times.push(performance.now());
  const { times: needed } = askNow();
  if (state.times.length < needed) return document.querySelectorAll(".pips i").forEach((pip, i) => pip.classList.toggle("on", i < state.times.length));
  const { middle: off, spread } = taps(state.times, 0, BEAT);
  if (spread > HAND) Object.assign(state, { times: [], hand: "Your taps are too far from each other. Tap again, 8 times." });
  else go(answer(state.run, Math.round(off), { period: BEAT }));
  render();
};

// What shows. Each part gives its text from the state.

const button = (does, label, { value = "", reason = "", look = "", off = false, more = "" } = {}) =>
  `<button data-do="${does}" data-value="${value}" class="${look}" ${off ? "disabled" : ""} ${more}>${label}${reason ? `<small>${reason}</small>` : ""}</button>`;
const amount = (value, unit) => `${unit === "s" ? +value.toFixed(1) : Math.round(value)} ${unit}`;
const lamps = { Right: "right", "Not right": "fault", "Good enough": "good" };
const lamp = (word) => `<i class="lamp ${lamps[word] ?? word}"></i>`;
const heading = (title, back = "") => `<div class="top"><h3 tabindex="-1">${title}</h3>${back}</div>`;
/** A text of a check: a name in brackets is a button of the desk. */
const named = (text) => text.replace("{stack}", stackFor()).replace(/\[(.+?)\]/g, "<strong>$1</strong>");
const say = (does, look) => `<dl class="say"><dt>Do</dt><dd class="do">${named(does)}</dd><dt>Look at</dt><dd>${named(look)}</dd></dl>`;
const panel = (top, body, foot = "") => {
  const open = stillOpen();
  return `<h2>Doctor</h2>${top}<div class="body">${open.map(({ says }) => `<div class="box danger"><p>${named(says)}</p></div>`).join("")}${body}</div>${foot ? `<div class="foot">${foot}</div>` : ""}`;
};

const rigPicture = (names, pressed) => {
  const group = (name, inner) => `<g role="button" tabindex="0" data-do="light" data-value="${name}" aria-label="${name}" aria-pressed="${pressed.includes(name)}">${inner}</g>`;
  const lines = names.length > 4;
  const spots = TRUSS.filter((name) => names.includes(name));
  return `<svg class="rig" viewBox="0 0 250 ${lines ? 204 : 72}" role="group" aria-label="Picture of the rig">
    ${spots.map((name, i) => group(name, `<circle class="spot" cx="${33 + i * 61.3}" cy="36" r="29"/><text x="${33 + i * 61.3}" y="40">${name}</text>`)).join("")}
    ${lines ? LINES.map((name, i) => group(name, `<rect class="spot" x="4" y="${74 + i * 32}" width="242" height="28"/><text x="125" y="${92 + i * 32}">${name}</text>`)).join("") : ""}
  </svg>`;
};
const stripPicture = (colours) => `<svg viewBox="0 0 100 78">${colours.map((colour, i) => `<rect x="8" y="${10 + i * 17}" width="84" height="8" fill="rgb(${colour})"/>`).join("")}</svg>`;
const sayMore = (id) =>
  state.say
    ? `<div class="many"><label class="label" for="words">A sentence. It stays on this Mac.</label><textarea id="words" data-id="${id}"></textarea>
       <label class="photo"><input type="file" accept="image/*" data-id="${id}">${state.photo[id] ? `<img src="${state.photo[id]}" alt="Your photo">Another photo` : "Add a photo"}</label></div>`
    : "";

const prompts = {
  choice: ({ answers }) => `<div class="many">${answers.map((each) => button("answer", each, { value: each, look: "wide" })).join("")}</div>`,
  picture: ({ shows, none }) => {
    const names = shownIn({ shows });
    return `${rigPicture(names, state.pressed)}${button("lights", state.pressed.length ? `Send: ${state.pressed.length === 1 ? state.pressed[0] : `these ${state.pressed.length} lights`}` : none, { look: `wide ${shows === "one" ? "" : "go"}` })}`;
  },
  compare: ({ answers }) => {
    const right = stripPicture(FOUR);
    const other = stripPicture([...FOUR].reverse());
    const pictures = state.flip ? [other, right] : [right, other];
    return `<div class="pair">${pictures.map((picture, i) => `<button class="pick" data-do="answer" data-value="${answers[i]}">${picture}${answers[i]}</button>`).join("")}</div>${button("answer", answers[2], { value: answers[2], look: "wide" })}`;
  },
  slider: ({ from: low, to: high }) => `<div class="square"><i id="square" style="background:${grey(state.square)}"></i></div><input type="range" id="bright" min="${low}" max="${high}" value="${state.square}" aria-label="Light of the square">${button("square", "It is as bright now", { look: "wide go" })}`,
  tap: ({ times }) => `<button class="tap" data-tap>Tap</button><div class="pips">${Array.from({ length: times }, (_, i) => `<i class="${i < state.times.length ? "on" : ""}"></i>`).join("")}</div>${state.hand ? `<p class="box danger">${state.hand}</p>` : ""}`,
};
const grey = (percent) => `rgb(${[percent, percent, percent].map((each) => Math.round(each * 2.55))})`;

const heardLines = (heard) =>
  heard.length
    ? `<div class="many"><p class="label">The desk saw</p><ul class="heard" aria-live="polite">${heard.slice(-5).map((event) => `<li class="${event.own ? "" : "other"}"><span>${event.time ?? ""}</span>${inWords(event)}${event.own ? "" : ". Not this one"}</li>`).join("")}</ul></div>`
    : "";

const runView = () => {
  const { run } = state;
  const check = checkOf(run.check);
  const step = run.steps[run.at];
  const end = button("end", "End step");
  const place = `<p class="label">${run.memory ? "From your memory. " : ""}${check.eachLight ? "Light" : "Step"} ${run.at + 1} of ${run.steps.length}</p>`;
  if (run.phase === "permit") {
    const plays = desk.stacks.length > 0;
    return panel(heading(check.name, end), `${say(plays ? "Press [Release all] in Execute. Then Doctor can light the lights." : `Press [${check.permit}].`, "The lights, not this screen.")}
      <div class="box"><p>${check.permits} Blackout ends this light at once.</p>${button("permit", check.permit, { look: "wide go", off: plays, reason: plays ? `Off: ${desk.stacks.join(" and ")} play${desk.stacks.length > 1 ? "" : "s"}` : "Permits this check 1 time" })}</div>`);
  }
  if (run.phase === "do") {
    const stuck = run.stuck
      ? `<div class="box danger"><b>${missingNow(run)}</b><p>${run.heard.length ? `It saw: ${inWords(run.heard.at(-1))}.` : "It saw no change since the start of this step."}</p><p>${named(step.else)}</p>${button("again", "Try again", { look: "wide go" })}${button("never", step.never ? "End with Not right" : "End with Not known", { look: "wide", reason: step.never ? `${step.it} ${step.never}` : "" })}</div>`
      : "";
    return panel(
      heading(check.name, end),
      `${place}${say(step.do, step.look)}<div class="waits"><i class="lamp waits"></i><div><small>The desk waits for</small>${inWords(step.until)}</div></div>${stuck}${heardLines(run.heard)}`,
      run.stuck ? "" : `${button("nothing", "Nothing changed")}${check.gear ? button("noGear", "I have no such gear today", { value: check.id }) : ""}`,
    );
  }
  const ask = askNow();
  const seen = run.heard.findLast(({ own }) => own);
  const saw = step.until ? `<div class="waits">${lamp("right")}<div><small>The desk saw${seen?.time ? `, ${seen.time}` : ""}</small>${inWords(step.until)}</div></div>` : "";
  return panel(
    heading(check.name, end),
    `${place}${step.until ? `${saw}<dl class="say"><dt>${run.memory ? "Think" : "Look at"}</dt><dd>${run.memory ? "Of that moment. You see it no more now." : named(step.look)}</dd></dl>` : say(step.do, step.look)}
    <p class="q">${ask.text}</p>${prompts[ask.kind](ask)}${sayMore(check.id)}`,
    `${button("unseen", ask.kind === "tap" && ask.because === "room-sound" ? "I did not hear this" : "I did not see this")}${button("say", state.say ? "Close the words" : "Say more")}`,
  );
};

const verdict = (id) => {
  const { state: word, missing, unused } = judged(id);
  const { run, day, time: at, line, guided, build } = resultOf(id);
  const older = build !== state.build ? ` This is build ${state.build}.` : "";
  return `<div class="verdict">${lamp(word)}<b>${word}</b><p>${run ? reach(run) : line}</p><p>${day} ${at}, on build ${build}.${older}${guided ? "" : " The desk alone, from your normal work."}</p></div>${missing.length ? `<div class="box"><p class="label">Not known</p>${missing.map((each) => `<p>${each}</p>`).join("")}</div>` : ""}${unused.map((each) => `<p>Not used here. ${each}.</p>`).join("")}`;
};
const spot = (value, { from: low, to: high }) => (Math.log(value / low) / Math.log(high / low)) * 100;
const rowHead = ({ part, value, allow, says, standing, over, of, middle: mid }) =>
  `<div class="waits">${lamp(standing)}<div class="number">${amount(value, allow.unit)}</div></div><p><b>${part}</b>: ${standing === "fault" ? says : "inside the limit"}.${of ? ` This is the worst of ${of} presses. ${over} came later than Allowed. The middle is ${amount(mid, allow.unit)}.` : ""}</p>`;
const limiter = (name, words, of) =>
  `<div class="limit"><span>${words} <b data-part="${name}">${of ? `${limitNow(name)} of ${of}` : amount(limitNow(name), allowNow(name).unit)}</b><small>${state.set[name] === undefined ? "first value" : "your value, for the full desk"}</small></span>${button("less", "−", { value: name, more: 'aria-label="Allow less"' })}${button("more", "+", { value: name, more: 'aria-label="Allow more"' })}</div>`;
const rowView = (row, place) => {
  const { allow, standing, part, says, open, value, times, usual, over, of, except, never: gone } = row;
  const accept = standing === "fault" && !gone && row.is !== ">" ? button("good", "Good enough", { value: place, reason: "Accepts this answer" }) : "";
  if (!allow)
    return standing === "fault" || standing === "good"
      ? `<div class="row box ${standing === "fault" ? "danger" : ""}"><p><b>${part}</b> ${says}${says.endsWith(".") ? "" : "."}${times ? ` ${over} of ${of} presses. The worst is ${Math.round(value)} ms, usual ${usual} ms.` : ""}</p>${times ? limiter(times.name, "Allowed, times the usual") : ""}<div class="pair">${open ? button("openPatch", `Open ${open}`) : ""}${accept}</div></div>`
      : "";
  const at = Math.min(100, Math.max(0, spot(value, allow)));
  const worst = Math.min(allow.to, Math.ceil(value / stepOf(allow.name)) * stepOf(allow.name));
  return `<div class="row box" data-row="${place}"><div class="many" data-part="head">${rowHead(row)}</div>
    ${limiter(allow.name, "Allowed")}
    <div class="scale"><input type="range" min="0" max="1000" value="${spot(limitNow(allow.name), allow) * 10}" data-limit="${allow.name}" aria-label="Allowed"><i class="mark" style="left:calc(7px + (100% - 14px) * ${at / 100})"></i></div><small>Pink line: ${amount(value, allow.unit)}, the value of this check</small>
    ${except ? limiter(except.name, "Late presses", of) : ""}
    ${standing === "fault" ? button("allow", `Allow ${amount(worst, allow.unit)}`, { value: `${allow.name} ${worst}`, look: "wide" }) : ""}</div>`;
};
const plain = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const factLines = (run) => {
  const text = (name, facts) => {
    const yes = facts.filter(({ value }) => value === "yes").map(({ part }) => part);
    const [fact] = facts;
    if (fact.value === "yes" || fact.value === "no") return `${{ glow: "Glows", wrong: "Wrong" }[name]}: ${yes.join(", ") || `none of ${facts.length} lights`}`;
    const parts = [...new Set(facts.map(({ part }) => part))];
    const mid = (part) => middle(facts.filter((each) => each.part === part).map(({ value }) => value));
    const hand = () => {
      const far = around(fact.value - run.facts.findLast((each) => each.name === "music").value, fact.period);
      return `${Math.abs(far)} ms ${far < 0 ? "before" : "after"} the music`;
    };
    return {
      level: () => `Sends 0 to ${facts.length} lights`,
      moved: () => `${facts.length} lights get their level again`,
      back: () => `First frame ${amount(fact.value, "s")} after the Mac saw the adapter again`,
      after: () => parts.map((part) => `${part}: middle ${mid(part)} ms, usual ${facts.find((each) => each.part === part).usual} ms`).join("<br>"),
      apart: () => `${facts.length} presses in the last minutes`,
      seen: () => facts.map(({ part, value }) => (part === value ? part : `${part} was on, you saw ${value === "none" ? "no light" : value}`)).join("<br>"),
      bright: () => `${fact.seen} %, and the desk sends 30 %`,
      music: () => "8 taps with the music",
      beat: () => `8 taps with the light: ${hand()}`,
      order: () => `${fact.value}. ${fact.sent} has the order of Patch`,
    }[name]?.() ?? fact.value;
  };
  const by = (who) => Object.entries(Object.groupBy(run.facts.filter((fact) => fact.by === who), ({ name }) => name)).map(([name, facts]) => text(name, facts));
  const line = (who, all) => all.map((each, i) => `<li><span>${i ? "" : who}</span><div>${each}</div></li>`).join("");
  return `<ul class="facts">${line("Desk", by("desk"))}${line("You", [...by("operator"), ...(state.words[run.check] ? [`"${plain(state.words[run.check])}"`] : []), ...(state.photo[run.check] ? [`<img src="${state.photo[run.check]}" alt="Your photo">`] : [])])}</ul>`;
};
const rulesButton = () => button("text", state.text ? "Close the rules" : "Show the rules");
const rulesText = (check) => (state.text ? `<pre>${plain(check.text)}</pre>` : "");
const listButton = () => button("list", "All checks");
const note = () => (state.note ? `<p class="box">${state.note}</p>` : "");
const resultView = () => {
  const check = checkOf(state.picked);
  const { run } = resultOf(check.id);
  const next = check.when.includes("rehearsal") && state.rehearsal ? nextOf(checks, state.results, now(), state.later) : undefined;
  const rows = judged(check.id).rows.map((row, place) => rowView(row, place)).join("");
  const body = run ? `${rows}${note()}${factLines(run)}${sayMore(check.id)}<div class="pair">${check.last ? "" : button("say", state.say ? "Close the words" : "Say more")}${rulesButton()}</div>${rulesText(check)}` : `<p class="box">The simulation has no steps for this check. On the desk its facts show here.</p>`;
  return panel(
    heading(check.name, listButton()),
    `<div class="many" id="verdict">${verdict(check.id)}</div>${body}`,
    `${check.steps.length ? button("start", "Do it again", { value: check.id }) : ""}${next ? button("pick", "Next", { value: next.id, reason: next.name, look: "go" }) : button("home", "Close", { look: "go" })}`,
  );
};

/** What a check can take away, and what plays now: the button names it. */
const warning = ({ takes }) => {
  if (!takes.length) return "";
  const can = { light: "The light changes", connection: "Lights can go dark", sound: "The music stops" }[takes[0]];
  return `${desk.stacks.length ? `${desk.stacks.join(" and ")} play${desk.stacks.length > 1 ? "" : "s"}. ` : ""}${can}`;
};
const card = (check) => {
  const { is, why } = dueNow(check);
  const word = { new: "New", old: "Again", away: "Not today", done: "Done" }[is];
  const does = [...(check.permit ? [check.permits] : []), ...(check.eachLight ? [] : asNow(check).steps.map((step) => step.do)), ...(check.eachLight ? ["Press each light that you see."] : [])];
  const dark = check.id === "blackout" && desk.stacks.length ? notSeen().filter((name) => !lightsOn(desk.stacks).includes(name)) : [];
  return `<div class="many"><p class="label">${word}. ${why}</p><h3>${check.name}</h3><p>${check.gear ? `You need: ${check.gear}` : "Your eyes decide"}. ${check.time}.</p></div>
    <ol class="many" style="margin:0;padding-left:20px">${does.map((each) => `<li>${named(each)}</li>`).join("")}</ol>
    ${dark.length ? `<p>${desk.stacks.join(" and ")} does not light ${dark.join(", ")}. ${named("[{stack}]")} lights each light.</p>` : ""}${button("start", "Start", { value: check.id, look: "wide go", reason: check.id === "blackout" ? `${desk.stacks.join(" and ") || "Nothing"} plays. The lights go dark` : warning(check) })}<div class="pair">${button("notNow", "Not now", { value: check.id })}${check.gear ? button("noGear", "I have no such gear today", { value: check.id }) : ""}</div>`;
};
const laterLines = () => {
  const lines = [...later().map(({ time: at, events }, i) => button("memory", `${at} ${inWords(events[0])}`, { value: i, reason: "1 minute, from your memory", look: "wide" })), ...(state.marks.length ? [button("marked", `${state.marks[0].time} You pressed Keep this`, { reason: `${state.marks.length} to answer`, look: "wide" })] : [])];
  return lines.length ? `<div class="group"><p class="label">From the show</p>${lines.join("")}</div>` : "";
};
const eveningView = () => {
  const open = evening();
  const blackout = checkOf("blackout");
  if (open.is === "ask") return `<p class="q">${open.says}</p><p>The desk checked all other parts.</p><div class="pair">${button("need", "Needed", { value: "Needed" })}${button("need", "Not needed tonight", { value: "Not needed tonight" })}</div>`;
  if (open.is === "Not right") return `<div class="box danger"><b>${open.says}</b>${open.check ? button("pick", "Show the result", { value: open.check, look: "wide" }) : `<p>Look at its cable and its power. Outputs shows its state.</p>`}</div>`;
  if (state.dark) return `<p class="label">From your normal work</p><h3>You pressed Blackout at ${state.dark.time}</h3><p>The desk sent 0. Only you saw the light.</p>${button("answerDark", "Answer 1 question", { look: "wide go" })}`;
  if (open.is === "open") return card(blackout);
  return `<div class="verdict">${lamp("right")}<b>Ready</b><p>${notSeen().length ? `Not seen in Blackout: ${notSeen().join(", ")}. Press <strong>Blackout</strong> when it is on.` : "All parts are there. You saw each light in Blackout."}</p></div>`;
};
const homeView = () => {
  const found = checks.filter(({ last }) => last).filter(({ id }) => judged(id).state === "Not right");
  const rehearsal = checks.filter((check) => check.when.includes("rehearsal") && check.steps.length && ["new", "old"].includes(dueNow(check).is)).length;
  return panel(
    `<div class="top"><p class="label">Before the show</p>${listButton()}</div>`,
    `${note()}${state.run ? button("back", `Your step waits: ${checkOf(state.run.check).name}`, { look: "wide go" }) : eveningView()}${laterLines()}
     ${found.length ? `<div class="group"><p class="label">The desk found</p>${found.map(({ id, name }) => button("pick", name, { value: id, look: "wide", reason: `${judged(id).rows.find(({ standing }) => standing === "fault").over} of 10 presses came late` })).join("")}</div>` : ""}`,
    button("rehearse", "Rehearsal", { reason: rehearsal ? `${rehearsal} checks with a cable, a light or music. 1 at a time` : "No check is open" }),
  );
};
const rehearsalView = () =>
  panel(
    heading("Is this a rehearsal?", button("home", "Close")),
    `<p class="q">${state.wants.do === "start" ? `${checkOf(state.wants.id).name}: this check can take away the light.` : "Its checks can take away the light, the sound or a connection."}</p>
     <p>${desk.stacks.length ? `${desk.stacks.join(" and ")} play${desk.stacks.length > 1 ? "" : "s"} now.` : "No cue stack plays now."}</p>
     <div class="many">${button("yes", "Yes, no audience is here", { look: "wide go", reason: "Until you close the desk or PERFORM goes on" })}${button("no", "No", { look: "wide", reason: "Doctor starts nothing" })}</div>`,
  );
const listView = () => {
  const line = (check) => {
    const { is, why } = dueNow(check);
    const result = resultOf(check.id);
    const none = !check.steps.length && !result;
    return `<button class="item" data-do="pick" data-value="${check.id}" ${none ? "disabled" : ""}>${lamp(is === "done" || check.last ? judged(check.id).state : "")}<span>${check.name}</span><small>${is === "done" || check.last ? `${judged(check.id).state}, ${result.day} ${result.time}` : is === "away" && check.steps.length ? `Press it when ${check.gear} is here` : why}</small></button>`;
  };
  const group = (title, some) => (some.length ? `<div class="group"><p class="label">${title}</p>${some.map(line).join("")}</div>` : "");
  const here = checks.filter((check) => dueNow(check).is !== "away");
  const rehearsal = here.filter(({ when }) => when.includes("rehearsal")).sort((a, b) => (dueNow(a).is === "done") - (dueNow(b).is === "done"));
  return panel(heading("All checks", button("home", "Close")), `${group("Before the show", here.filter(({ when }) => when.includes("show")))}${group("Rehearsal", rehearsal)}${group("The desk alone", here.filter(({ when }) => !when.length))}${group("Not here today", checks.filter((check) => dueNow(check).is === "away"))}`);
};
const checkView = () => panel(heading("", listButton()), `${card(checkOf(state.picked))}${rulesButton()}${rulesText(checkOf(state.picked))}`);
const markedView = () => {
  const { time: at, light } = state.marks[0];
  const colour = ({ level, colour: rgb }) => `rgb(${rgb.map((each) => Math.round(each * Math.max(0, level)))})`;
  return panel(
    heading(`${at} Keep this`, button("home", "Close")),
    `${say("Say what was wrong.", "This picture. The desk sent it when you pressed Keep this.")}
     <svg class="rig" viewBox="0 0 250 150">${TRUSS.map((name, i) => `<circle cx="${33 + i * 61.3}" cy="36" r="22" fill="${colour(light[name])}"/>`).join("")}${LINES.map((name, i) => `<rect x="20" y="${76 + i * 17}" width="210" height="8" fill="${colour(light[name])}"/>`).join("")}</svg>
     <p class="q">What was wrong?</p><div class="many">${["Too dark", "Late", "Wrong light", "My mistake"].map((each) => button("wrong", each, { value: each, look: "wide" })).join("")}</div>`,
  );
};
const liveView = () => {
  const kept = later();
  return panel(
    heading("Doctor only reads"),
    `<p>PERFORM is on. Doctor asks nothing and lights nothing.</p>
    <ul class="facts"><li><span>Reads</span><div>Outputs, presses, missed frames, sound, tempo</div></li><li><span>Never</span><div>Opens itself, starts a check, changes the show</div></li></ul>
    ${state.run ? `<p class="box">Your step waits until the show ends: ${checkOf(state.run.check).name}.</p>` : ""}
    <div class="group"><p class="label">For later: ${kept.length + state.marks.length}</p>${kept.map(({ time: at, events }) => `<p class="box">${at} ${inWords(events[0])}. ${events[1] ? `Back at ${events[1].time}.` : "It is not back."}</p>`).join("")}${state.marks.map(({ time: at }) => `<p class="box">${at} You pressed Keep this.</p>`).join("")}${kept.length + state.marks.length ? "" : "<p>Nothing until now.</p>"}</div>
    ${heardLines(state.show.map((event) => ({ ...event, own: true })))}
    ${button("collect", state.collect ? "Facts from the show: on" : "Facts from the show: off", { look: `wide ${state.collect ? "on" : ""}`, reason: "Doctor keeps them on this Mac" })}`,
  );
};
act.back = () => (state.view = "run");
const views = { home: homeView, list: listView, check: checkView, rehearsal: rehearsalView, run: () => (state.run ? runView() : homeView()), result: resultView, marked: markedView };
/** The 1 thing that is open, for the button Doctor. */
const oneThing = () => {
  const open = evening();
  const waiting = later().length + state.marks.length;
  if (state.run && !state.live) return `Step ${state.run.at + 1} of ${state.run.steps.length}`;
  if (stillOpen().length) return "Not as before";
  if (open.is === "Not right") return `Not right: ${open.part}`;
  if (waiting) return `From the show: ${waiting}`;
  return open.is === "Ready" ? "Ready" : `Open: ${open.part}`;
};

let place = "";
const render = () => {
  const { run } = state;
  const { do: does, value, limit, flash: isFlash } = document.activeElement.dataset;
  const key = does ? `[data-do="${does}"][data-value="${value}"]` : limit ? `[data-limit="${limit}"]` : isFlash === undefined ? null : "[data-flash]";
  const inDoctor = el("doctor").contains(document.activeElement);
  const wants = !state.open || state.live || state.view !== "run" ? null : run?.phase === "do" ? run.steps[run.at].until.part === "Light" ? stackFor() : run.steps[run.at].until.part : run?.phase === "permit" && desk.stacks.length ? "Release all" : null;
  const here = (name) => (wants === name ? "here" : "");
  el("tip").textContent = !state.open ? "Start here: press Doctor at the bottom right." : state.live ? "The show plays. Pull a cable, press Flash, or press Keep this. Doctor asks nothing." : "This is what you see in the club. Press a cable to pull it out. Press it again to put it in.";
  el("sim").innerHTML = `<p>Only in the simulation</p>${button("live", state.live ? "End the live show" : "Start a live show", { value: state.live ? "off" : "on", look: state.live ? "on" : "" })}${button("build", state.rebuilt ? "The new build is here" : "Get a new build", { off: state.rebuilt })}${button("faults", state.faultsOpen ? "Close the faults" : "Faults of the rig")}${state.faultsOpen ? Object.entries(faultNames).map(([id, name]) => button("fault", name, { value: id, look: state.faults[id] ? "on" : "", more: `aria-pressed="${state.faults[id]}"` })).join("") : ""}`;
  const pad = (name) => button("stack", name, { value: name, reason: "Toggle", look: `${desk.stacks.includes(name) ? "on" : ""} ${here(name)}` });
  el("pads").innerHTML = `${pad("Warm")}${pad("Purple")}${pad("Beat")}<button data-flash class="${desk.flash ? "on" : ""} ${here("Flash")}">Flash<small>Flash</small></button>${button("release", "Release all", { look: `go ${here("Release all")}` })}`;
  const output = (name, live, frames) => `<div class="output">${lamp(live ? "right" : "fault")}<b>${name}</b><span>${live ? `connected, ${frames} frames each second` : "not connected"}</span></div>`;
  el("outputs").innerHTML = output("DMX USB Pro", desk.usbLive, 44) + output("LED strips", desk.netLive, 40) + `<div class="output"><i></i><b>Tempo</b><span>120 BPM</span></div>`;
  el("bar").innerHTML = `${button("blackout", "Blackout", { look: `danger ${desk.blackout ? "on" : ""} ${here("Blackout")}`, more: `aria-pressed="${desk.blackout}"` })}<div>${["Show", "Programmer", "Patch", "Outputs", "Stage", "Song", "Engine"].map((name, i) => `<button class="${i ? "" : "on"}" ${i ? 'disabled title="Not in the simulation"' : ""}>${name}</button>`).join("")}</div><div class="grand"><b>100</b>Grand Master</div>`;
  el("line").innerHTML = `<p><b>CONNECTED</b>garage, saved. Engine: simulated${state.live ? ". PERFORM is on" : ""}</p>${button("keep", "Keep this", { reason: "The last 20 s, for later" })}${button("doctor", "Doctor", { look: state.open ? "on" : "here", reason: oneThing() })}`;

  const box = el("doctor");
  box.hidden = !state.open;
  const scroll = box.querySelector(".body")?.scrollTop ?? 0;
  box.innerHTML = (state.live ? liveView : views[state.view])();
  const words = el("words");
  if (words) words.value = state.words[words.dataset.id] ?? "";
  const next = `${state.live} ${state.view} ${state.picked} ${run?.at} ${run?.phase}`;
  if (next === place) box.querySelector(".body").scrollTop = scroll;
  if (key) (document.querySelector(key) ?? (inDoctor ? box.querySelector("h3") : null))?.focus();
  place = next;
  drawPlugs();
};

// The room

const svg = el("stage");
const plugPart = (cable, out) => `<path id="${cable}Cable" fill="none" stroke="#c4bbad" stroke-width="4"/><g class="plug" role="button" tabindex="0" data-do="plug" data-value="${cable}" id="${cable}"><rect class="head" width="26" height="16" fill="#f4efe6"/><text></text><rect class="edge" ${out} /></g>`;
svg.innerHTML = `
  <defs>${LIGHTS.map((name, i) => `<radialGradient id="glow${i}"><stop offset="0" stop-color="currentColor"/><stop offset="0.35" stop-color="currentColor" stop-opacity="0.55"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient><linearGradient id="beam${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity="0.45"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient>`).join("")}</defs>
  <path d="M350 14H960M350 22H960" stroke="#46413a" stroke-width="3"/>
  ${TRUSS.map((_, i) => `<g data-light="${i}"><g class="lit"><path d="M${425 + i * 150} 50L${375 + i * 150} 200H${475 + i * 150}Z" fill="url(#beam${i})"/><circle cx="${425 + i * 150}" cy="48" r="64" fill="url(#glow${i})"/><circle cx="${425 + i * 150}" cy="48" r="20" fill="currentColor"/></g><circle cx="${425 + i * 150}" cy="48" r="20" fill="none" stroke="#756e62" stroke-width="2"/></g>`).join("")}
  ${LINES.map((_, i) => `<g data-light="${i + 4}"><rect x="440" y="${206 + i * 23}" width="420" height="9" fill="#26231f"/><g class="lit"><rect x="434" y="${201 + i * 23}" width="432" height="19" fill="currentColor" opacity="0.22"/><rect x="440" y="${206 + i * 23}" width="420" height="9" fill="currentColor"/></g></g>`).join("")}
  <path d="M166 40H350V18" stroke="#756e62" stroke-width="3" fill="none"/>
  <path d="M376 254H440" stroke="#756e62" stroke-width="3"/>
  <rect x="24" y="22" width="142" height="44" fill="#26231f" stroke="#756e62" stroke-width="2"/><circle id="usbLamp" cx="42" cy="44" r="6"/><text x="58" y="49">DMX USB Pro</text>
  <rect x="266" y="232" width="110" height="44" fill="#26231f" stroke="#756e62" stroke-width="2"/><circle id="netLamp" cx="282" cy="254" r="6"/><text x="296" y="259">LED strips</text>
  <rect x="24" y="150" width="120" height="112" fill="#36322c" stroke="#756e62" stroke-width="2"/><rect x="34" y="160" width="100" height="74" fill="#0f0e0c"/><text x="70" y="202">Mac</text>
  <g id="speaker" style="opacity:0"><rect x="896" y="196" width="56" height="76" fill="#26231f" stroke="#756e62" stroke-width="2"/><circle id="cone" cx="924" cy="234" r="9" fill="#c4bbad"/><text x="904" y="290">Music</text></g>
  ${plugPart("usb", 'x="140" y="140" width="170" height="60"')}${plugPart("net", 'x="140" y="206" width="126" height="68"')}`;
const drawPlugs = () => {
  const draw = (id, path, head, words, label) => {
    const group = el(id);
    el(`${id}Cable`).setAttribute("d", path);
    group.querySelector(".head").setAttribute("transform", `translate(${head})`);
    const text = group.querySelector("text");
    text.setAttribute("x", words[0]);
    text.setAttribute("y", words[1]);
    text.textContent = label;
    group.setAttribute("aria-label", label);
  };
  if (desk.usb) draw("usb", "M95 66V110C95 128 200 100 200 140C200 172 190 172 170 172", "144 164", [204, 192], "Pull USB cable");
  else draw("usb", "M95 66V110C95 128 200 96 214 128C224 150 216 156 210 158", "184 150", [204, 192], "Put USB cable in");
  if (desk.net) draw("net", "M266 254C240 262 210 244 170 244", "144 236", [150, 226], "Pull network");
  else draw("net", "M266 254C250 254 240 262 222 262", "196 254", [150, 226], "Put network in");
  el("usbLamp").setAttribute("fill", desk.usbLive ? "#5fcf80" : "#ff4a3d");
  el("netLamp").setAttribute("fill", desk.netLive ? "#5fcf80" : "#ff4a3d");
};
/** The music of the simulation: a click on each beat, and a loudspeaker that moves. It plays while the check of the beat runs. */
let audio;
let beat = 0;
const music = (at) => {
  const on = state.run?.check === "light-on-beat" && !state.live;
  el("speaker").style.opacity = on ? 1 : 0;
  if (!on) return;
  el("cone").setAttribute("r", 9 + 7 * Math.max(0, 1 - ((at % BEAT) / BEAT) * 3));
  if (Math.floor(at / BEAT) === beat) return;
  beat = Math.floor(at / BEAT);
  audio ??= new AudioContext();
  const tone = audio.createOscillator();
  const level = audio.createGain();
  tone.frequency.value = 160;
  level.gain.setValueAtTime(0.4, audio.currentTime);
  level.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.12);
  tone.connect(level).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + 0.13);
};
const lit = [...svg.querySelectorAll("[data-light] .lit")];
let reached = sent(desk, 0);
const frame = (at) => {
  const levels = sent({ ...desk, light: lightOf(state.run), live: state.live, late: state.faults.music ? 180 : 0 }, at);
  music(at);
  reached = Object.fromEntries(LIGHTS.map((name, i) => [name, (i < 4 ? desk.usbLive : desk.netLive) ? levels[name] : reached[name]]));
  const seen = shown(reached, state.faults, desk.blackout);
  for (const [i, name] of LIGHTS.entries()) {
    lit[i].style.opacity = Math.max(0, seen[name].level);
    const colour = `rgb(${seen[name].colour})`;
    lit[i].style.color = colour;
    el(`glow${i}`).style.color = colour;
    el(`beam${i}`).style.color = colour;
  }
  requestAnimationFrame(frame);
};

// Presses

const press = (target) => {
  const from = target.closest?.("[data-do]");
  if (!from || from.disabled) return false;
  act[from.dataset.do](from.dataset.value);
  render();
  return true;
};
document.addEventListener("click", (event) => press(event.target));
document.addEventListener("pointerdown", (event) => {
  if (event.target.closest("[data-flash]")) flash(true);
  if (event.target.closest("[data-tap]")) tap();
});
document.addEventListener("pointerup", () => flash(false));
document.addEventListener("pointercancel", () => flash(false));
document.addEventListener("keydown", (event) => {
  if (event.target.matches("textarea, input")) return;
  const key = event.key === " " || event.key === "Enter";
  if (key && event.target.closest("[data-flash]")) return event.preventDefault(), event.repeat || flash(true);
  if (event.key === " " && state.run?.phase === "ask" && askNow().kind === "tap") return event.preventDefault(), event.repeat || tap();
  if (key && event.target.closest("g[data-do]") && press(event.target)) event.preventDefault();
});
document.addEventListener("keyup", () => flash(false));
document.addEventListener("input", ({ target }) => {
  if (target.id === "words") state.words[target.dataset.id] = target.value;
  if (target.id === "bright") [state.square, el("square").style.background] = [+target.value, grey(target.value)];
  if (target.dataset.limit) {
    const { from: low, to: high, unit } = allowNow(target.dataset.limit);
    setLimit(target.dataset.limit, low * (high / low) ** (target.value / 1000));
    el("verdict").innerHTML = verdict(state.picked);
    const row = target.closest("[data-row]");
    row.querySelector('[data-part="head"]').innerHTML = rowHead(judged(state.picked).rows[row.dataset.row]);
    row.querySelector(`[data-part="${target.dataset.limit}"]`).textContent = amount(limitNow(target.dataset.limit), unit);
  }
});
document.addEventListener("change", ({ target }) => {
  if (target.dataset.limit) render();
  if (target.type !== "file" || !target.files[0]) return;
  const reader = new FileReader();
  reader.onload = () => ((state.photo[target.dataset.id] = reader.result), render());
  reader.readAsDataURL(target.files[0]);
});
for (; state.count < 10; ) state.presses.push({ facts: pressed(state.count++, true) });
render();
requestAnimationFrame(frame);
window.simulation = { state, desk };
