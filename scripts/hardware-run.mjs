// `npm run hardware:<command>` (#505): the checks for the first day with hardware. Each is a client of the one
// running engine: it never opens the serial port. hardware.mjs decides; this file talks to the engine and prints.
import { parseArgs } from "node:util";
import {
  HELP,
  NAME,
  START,
  adapterReport,
  answerEvent,
  broken,
  dimmed,
  dmxOutStep,
  durationsFor,
  frameStep,
  leftOver,
  leftOverReply,
  libraryStep,
  lightPlan,
  lightStep,
  noEngine,
  notFound,
  notEmpty,
  notRunning,
  outputPlan,
  setReply,
  startStep,
  waitStep,
  widget,
} from "./hardware.mjs";

const cli = {
  allowPositionals: true,
  tokens: true,
  options: {
    engine: { type: "string", default: "127.0.0.1:7744" },
    // A hang guard for what must come: the adapter, its answer, a frame.
    wait: { type: "string" },
    seconds: { type: "string" },
    maker: { type: "string" },
    model: { type: "string" },
    mode: { type: "string" },
    address: { type: "string" },
    help: { type: "boolean", default: false },
  },
};

function readArguments() {
  let parsed;
  let error;
  try {
    parsed = parseArgs(cli);
  } catch (failure) {
    if (failure.code !== "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") throw failure;
    // Strict parsing may reject a missing duration value before it can return the option token.
    parsed = parseArgs({ ...cli, strict: false });
    error = failure;
  }
  const [name] = parsed.positionals;
  const durations = durationsFor(name, parsed.tokens);
  if (error && !durations.invalid) throw error;
  return { name, options: parsed.values, durations };
}

/** One connection to the engine: replies in the order of the requests, and the picture kept up to date. */
function connect(address, wait) {
  return new Promise((ready, fail) => {
    const socket = new WebSocket(`ws://${address}/api`);
    const replies = [];
    const watchers = new Set();
    const engine = {
      picture: null,
      closed: false,
      ask(request) {
        return new Promise((reply) => {
          if (engine.closed) return reply("Closed");
          replies.push(reply);
          socket.send(JSON.stringify(request));
        });
      },
      send(command) {
        return this.ask({ Send: { command } });
      },
      /**
       * Resolves with the first value of `look(picture)` other than "wait", "closed" when the engine is gone, or
       * "guard" after `--wait` seconds when `guarded`.
       */
      until(look, guarded = true) {
        return new Promise((done) => {
          const check = () => {
            if (engine.closed) return finish("closed");
            const seen = engine.picture === null ? "wait" : look(engine.picture);
            if (seen !== "wait") finish(seen);
          };
          const guard = guarded ? setTimeout(() => finish("guard"), wait * 1000) : undefined;
          const finish = (value) => {
            clearTimeout(guard);
            watchers.delete(check);
            done(value);
          };
          watchers.add(check);
          check();
        });
      },
      /** Looks again: a timer of the caller ended. */
      nudge: () => changed(),
      close: () => socket.close(),
    };
    function changed() {
      for (const watcher of [...watchers]) watcher();
    }
    socket.onopen = () => {
      socket.send(JSON.stringify("Subscribe"));
      ready(engine);
    };
    socket.onerror = () => fail(new Error(noEngine(address)));
    socket.onclose = () => {
      engine.closed = true;
      for (const reply of replies.splice(0)) reply("Closed");
      changed();
    };
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      if (message.Picture) engine.picture = message.Picture;
      else if (message.Changed) update(engine.picture, message.Changed);
      else if (message.Health) engine.picture.health = message.Health.health;
      else replies.shift()?.(message);
      changed();
    };
  });
}

/** Puts a `Changed` into the picture: what it always has, what changed since the last one. */
function update(picture, changed) {
  Object.assign(picture, { state: changed.state, project: changed.project, library: changed.library });
  if (changed.patch) picture.patch = changed.patch;
  for (const held of changed.lights) {
    picture.lights = [...picture.lights.filter((light) => light.light !== held.light), held];
  }
  for (const { universe, address, value } of changed.channels) {
    picture.universes[universe - 1] ??= [];
    picture.universes[universe - 1][address - 1] = value;
  }
}

const status = (picture) => picture.state.outputs[0]?.status ?? null;

class Stop extends Error {}
const stop = (text) => {
  throw new Stop(text);
};

/** Output 1 for a check: refused, or set when there is none, then running. Answers its universe. */
async function running(engine) {
  const plan = outputPlan(engine.picture.project);
  if (plan.refusal) stop(plan.refusal);
  if (plan.set) {
    const why = setReply(await engine.send(plan.set));
    if (why) stop(why);
  }
  const seen = await engine.until((picture) => waitStep(status(picture)));
  if (seen === "closed") stop("The engine is gone");
  if (seen === "guard") stop(notRunning(status(engine.picture), engine.picture.state.outputs[0]?.counters));
  if (seen.refusal) stop(seen.refusal);
  return plan.universe;
}

async function adapter(engine) {
  const universe = await running(engine);
  const row = (picture) => picture.health.outputs.find((r) => r.output === 1);
  const seen = await engine.until((picture) => (widget(row(picture)).answered ? "answered" : "wait"));
  if (seen === "closed") stop("The engine is gone");
  const answer = widget(row(engine.picture));
  if (!answer.answered) stop(`Output 1 runs, but the widget ${answer.text}`);
  console.log(adapterReport(universe, answer.text));
}

async function dmxOut(engine, { seconds, wait }) {
  const plan = outputPlan(engine.picture.project);
  if (plan.refusal) stop(plan.refusal);
  const refusal = notEmpty(engine.picture, plan.universe);
  if (refusal) stop(refusal);
  const universe = await running(engine);
  const before = engine.picture.state.outputs[0].counters;
  const counters = () => engine.picture.state.outputs[0]?.counters ?? before;
  console.log(`Output 1 sends universe ${universe}, each channel 0. The DMX light on the adapter blinks.`);
  // The hang guard runs once the seconds passed, so that any number of seconds can pass first.
  let phase = "counting";
  let guard;
  const next = (to) => () => {
    phase = to;
    engine.nudge();
  };
  const timer = setTimeout(() => {
    next("passed")();
    guard = setTimeout(next("hung"), wait * 1000);
  }, seconds * 1000);
  const seen = await engine.until((picture) => dmxOutStep(before, counters(), status(picture), phase), false);
  clearTimeout(timer);
  clearTimeout(guard);
  if (seen === "closed") stop("The engine is gone");
  if (seen.code !== 0) stop(seen.text);
  console.log(`${seen.text} in ${seconds} s`);
}

async function light(engine, options) {
  const missing = ["maker", "model", "mode", "address"].filter((option) => options[option] === undefined);
  if (missing.length > 0) stop(`Give ${missing.map((option) => `--${option}`).join(", ")}.\n\n${HELP.light}`);
  const { maker, model, mode, seconds } = options;
  const blocked = dimmed(engine.picture.state);
  if (blocked) stop(blocked);
  const output = outputPlan(engine.picture.project);
  if (output.refusal) stop(output.refusal);
  const left = leftOver(engine.picture.patch);
  if (left !== null) {
    console.log(`Fixture ${left} was left by an earlier check: it is removed first.`);
    const why = leftOverReply(left, await engine.send({ Unpatch: { fixture: left } }));
    if (why) stop(why);
  }
  const library = await engine.until((picture) => libraryStep(picture.library));
  if (library === "closed") stop("The engine is gone");
  if (library === "guard") stop("The engine is still reading its fixture library");
  if (library.refusal) stop(`${library.refusal}. Start it: ${START}`);
  const reply = await engine.ask({ Fixture: { maker, model } });
  if (reply === "Closed") stop("The engine is gone");
  if (!reply.Fixture) {
    const found = await engine.ask({ Search: { text: `${maker} ${model}` } });
    if (found === "Closed") stop("The engine is gone");
    stop(notFound(maker, model, found.Found?.fixtures ?? []));
  }
  const plan = lightPlan(reply.Fixture, mode);
  if (plan.refusal) stop(plan.refusal);
  const universe = await running(engine);

  const events = [];
  let wake = () => {};
  const post = (event) => {
    events.push(event);
    wake();
  };
  const perform = (effects, fixture) => {
    for (const effect of effects) {
      if (effect.send) void engine.send(effect.send).then((answer) => post(answerEvent(effect.as, answer)));
      if (effect.say) console.log(effect.say);
      if (effect.timer) setTimeout(() => post({ type: "elapsed" }), seconds * 1000).unref();
      if (effect.watch === "frame") {
        let seen = null;
        void engine
          .until((picture) => {
            const why = broken(picture);
            if (why) return { broken: why };
            const step = frameStep(seen, picture, fixture);
            seen = step.seen;
            return step.given ? "given" : "wait";
          })
          .then((found) => post(typeof found === "string" ? { type: found } : { type: "broken", why: found.broken }));
      }
      if (effect.watch === "light") {
        void engine
          .until((picture) => {
            const why = broken(picture);
            return why ? { broken: why } : "wait";
          }, false)
          .then((found) => post(typeof found === "string" ? { type: found } : { type: "broken", why: found.broken }));
      }
    }
  };
  let state = { name: "patching", fixture: null, code: 0, plan };
  process.on("SIGINT", () => post({ type: "interrupt" }));
  void engine.until(() => "wait", false).then(() => post({ type: "closed" }));
  perform([
    {
      send: { Patch: { name: NAME, maker, model, mode, at: { universe, address: Number(options.address) } } },
      as: "patch",
    },
  ]);
  while (state.name !== "end") {
    if (events.length === 0) await new Promise((woken) => (wake = woken));
    const step = lightStep(state, events.shift());
    state = step.state;
    perform(step.effects, state.fixture);
  }
  process.exitCode = state.code;
}


const COMMANDS = { adapter, "dmx-out": dmxOut, light };

const { name, options, durations } = readArguments();
const run = COMMANDS[name];
if (durations.invalid || !run || options.help) {
  if (durations.invalid) console.error(`--${durations.invalid} needs a finite number of seconds, zero or more.`);
  console.log(Object.hasOwn(HELP, name) ? HELP[name] : Object.values(HELP).join("\n\n"));
  process.exitCode = durations.invalid || (!run && !options.help) ? 1 : 0;
} else {
  let engine = null;
  try {
    engine = await connect(options.engine, durations.wait);
    const why = startStep(await engine.until(() => "ready"));
    if (why) stop(why);
    await run(engine, { ...options, ...durations });
  } catch (error) {
    if (!(error instanceof Stop) && engine !== null) throw error;
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    engine?.close();
  }
}
