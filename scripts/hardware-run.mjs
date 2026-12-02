// `npm run hardware:<command>` (#505): the checks for the first day with hardware. Each is a client of the one
// running engine: it never opens the serial port. hardware.mjs decides; this file talks to the engine and prints.
import { parseArgs } from "node:util";
import {
  HELP,
  adapterReport,
  dmxOutStep,
  noEngine,
  notEmpty,
  notRunning,
  outputPlan,
  setReply,
  startStep,
  waitStep,
  widget,
} from "./hardware.mjs";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    engine: { type: "string", default: "127.0.0.1:7744" },
    // A hang guard for what must come: the adapter, its answer, a frame.
    wait: { type: "string", default: "20" },
    seconds: { type: "string", default: "10" },
    help: { type: "boolean", default: false },
  },
});

/** One connection to the engine: replies in the order of the requests, and the picture kept up to date. */
function connect(address) {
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
          const guard = guarded ? setTimeout(() => finish("guard"), Number(options.wait) * 1000) : undefined;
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

async function dmxOut(engine) {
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
    guard = setTimeout(next("hung"), Number(options.wait) * 1000);
  }, Number(options.seconds) * 1000);
  const seen = await engine.until((picture) => dmxOutStep(before, counters(), status(picture), phase), false);
  clearTimeout(timer);
  clearTimeout(guard);
  if (seen === "closed") stop("The engine is gone");
  if (seen.code !== 0) stop(seen.text);
  console.log(`${seen.text} in ${options.seconds} s`);
}

const COMMANDS = { adapter, "dmx-out": dmxOut };

const [name] = positionals;
const run = COMMANDS[name];
if (!run || options.help) {
  console.log(run ? HELP[name] : Object.values(HELP).join("\n\n"));
  process.exitCode = run || options.help ? 0 : 1;
} else {
  let engine = null;
  try {
    engine = await connect(options.engine);
    const why = startStep(await engine.until(() => "ready"));
    if (why) stop(why);
    await run(engine);
  } catch (error) {
    if (!(error instanceof Stop) && engine !== null) throw error;
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    engine?.close();
  }
}
