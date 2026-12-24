// The rules of Doctor: data in, data out. No clock, no page, no random value.

const strings = (line) => [...line.matchAll(/"([^"]*)"/g)].map(([, text]) => text);
const must = (line, pattern) => {
  const found = line.match(pattern);
  if (!found) throw new Error(`Doctor cannot read: ${line}`);
  return found;
};

const askOf = (rest) => {
  const [, name, kind, how, because, text] = must(rest, /^(\S+) (picture|choice|compare|slider|tap) (.*?) ?because (\S+) "(.*)"$/);
  const answers = strings(how);
  const ask = { name, kind, because, text };
  if (kind === "picture") return { ...ask, shows: how.split(" ", 1)[0], none: answers[0] };
  if (kind === "slider") {
    const [, from, to, unit, sent] = must(how, /^(\S+) (\S+) (\S+) sent (\S+)$/);
    return { ...ask, from: +from, to: +to, unit, sent: +sent };
  }
  return kind === "tap" ? { ...ask, times: +how } : { ...ask, answers };
};
const ruleOf = (rest) => {
  const [, name, place, measure, is, limit, except, of, says, open] = must(rest, /^(.+?) at (it|light|output|tempo) when (\S+(?: - \S+)?) (>|is not|is) (.+?)(?: except (\S+) of (\d+))? says "(.*?)"(?: open (\w+))?$/);
  return { name, place, measure, is, limit: limit.replace(/"/g, ""), except, of: +(of ?? 1), says, open };
};
const limitLine = (rest) => {
  const [, name, value, unit, from, to] = must(rest, /^(\S+) (\S+) (\S+) from (\S+) to (\S+)$/);
  return { name, value: +value, unit, from: +from, to: +to };
};
const forOf = (rest) => {
  const [, item, names, what] = must(rest, /^(\S+) (robot|asks [\w ]+?) "(.*)"$/);
  return { item, what, asks: names === "robot" ? [] : names.split(" ").slice(1) };
};
const untilOf = (rest, on) => {
  const [, part, word] = must(rest, /^(.+) (lost|ok|press|runs|on|off)$/);
  return { part: part === "it" ? on : part, word };
};

/** The limits and the checks in a text of Doctor. An unknown line is an error, and a rule with an unknown limit too. */
export const parse = (text) => {
  const limits = [];
  const checks = [];
  for (const part of text.trim().split(/\n\s*\n/)) {
    const check = { for: [], when: [], takes: [], after: [], breaks: [], steps: [], rules: [], text: part.trim() };
    const step = () => check.steps.at(-1);
    const words = {
      check: (rest) => ([check.id, check.name] = [rest.split(" ", 1)[0], strings(rest)[0]]),
      for: (rest) => check.for.push(forOf(rest)),
      when: (rest) => (check.when = rest.split(" ")),
      takes: (rest) => (check.takes = rest.split(" ")),
      on: (rest) => (check.on = rest),
      gear: (rest) => (check.gear = rest),
      time: (rest) => (check.time = strings(rest)[0]),
      harm: (rest) => (check.harm = +rest),
      permit: (rest) => ([check.permit, check.permits] = strings(rest)),
      last: (rest) => (check.last = +rest.split(" ", 1)[0]),
      by: () => (check.byLight = true),
      each: () => (check.eachLight = true),
      allow: (rest) => limits.push(limitLine(rest)),
      after: (rest) => check.after.push({ ...untilOf(rest.split(' "', 1)[0], check.on), says: strings(rest)[0] }),
      breaks: (rest) => {
        const [, fault, rules] = must(rest, /^(\S+) finds (.+)$/);
        check.breaks.push({ fault, rules: rules.split(", ") });
      },
      do: (rest) => check.steps.push({ do: strings(rest)[0], asks: [] }),
      look: (rest) => (step().look = strings(rest)[0]),
      until: (rest) => (step().until = untilOf(rest, check.on)),
      never: (rest) => (step().never = strings(rest)[0]),
      else: (rest) => (step().else = strings(rest)[0]),
      light: (rest) => (step().light = rest),
      ask: (rest) => step().asks.push(askOf(rest)),
      rule: (rest) => check.rules.push(ruleOf(rest)),
    };
    for (const line of check.text.split("\n")) {
      const word = line.split(" ", 1)[0];
      if (!words[word]) throw new Error(`Doctor cannot read: ${line}`);
      words[word](line.slice(word.length + 1));
    }
    if (check.id) checks.push(check);
  }
  const names = limits.map(({ name }) => name);
  for (const { rules } of checks)
    for (const { is, limit, except, name } of rules)
      for (const each of [...(is === ">" && !/^\d/.test(limit) ? [limit.replace(/ x usual$/, "")] : []), ...(except ? [except] : [])]) if (!names.includes(each)) throw new Error(`Doctor cannot read: ${each} is no limit of the rule ${name}`);
  return { limits, checks };
};

/** What an event is in words. */
export const inWords = ({ part, word }) =>
  ({ lost: `${part}: not connected`, ok: `${part}: connected`, press: `${part}: press`, runs: `Cue stack ${part}: runs`, on: `${part}: on`, off: `${part}: off` })[word];

// One run of a check. Its phase is permit, do, ask or result.

const forward = (run) => enter({ ...run, at: run.at + 1 });
const fits = (run, event) => {
  const { until } = run.steps[run.at];
  return event.part === until.part && event.word === until.word;
};
/** The run at the start of its step. An event that the desk kept can end the step at once. */
const enter = (run) => {
  const step = run.steps[run.at];
  if (!step) return { ...run, phase: "result" };
  const fresh = { ...run, kept: [], ask: 0, heard: [], stuck: false };
  if (!step.until) return { ...fresh, phase: "ask" };
  return run.kept.reduce((next, event) => (next.phase !== "do" || fits(next, event) ? hear(next, event) : next), { ...fresh, phase: "do" });
};
/**
 * `order` are the lights of an `each light`. `kept` are the events from before the start.
 * `expects` names the parts that must have a fact: the lights and the outputs. `why` says why a part can have none.
 */
export const start = (check, { order = [], kept = [], memory = false, expects = {}, why = {} } = {}) => {
  const steps = check.eachLight ? order.flatMap((it) => check.steps.map((step) => ({ ...step, it }))) : check.steps.map((step) => ({ ...step, it: check.on }));
  const run = { check: check.id, steps, at: 0, facts: [], missing: [], failed: [], kept, memory, expects, why };
  return check.permit ? { ...run, phase: "permit", heard: [] } : enter(run);
};
export const permit = (run) => (run.phase === "permit" ? enter(run) : run);
/** The run after an event of the desk. A step takes only its own event. During a question the desk keeps only the newest state of each part, so an old event cannot end the next step. */
export const hear = (run, event) => {
  if (run.phase === "ask") return { ...run, kept: [...run.kept.filter(({ part, word }) => part !== event.part || word === "press"), event] };
  if (run.phase !== "do") return run;
  const own = fits(run, event);
  const heard = { ...run, heard: [...run.heard, { ...event, own }] };
  if (!own) return heard;
  const next = { ...heard, stuck: false, facts: [...run.facts, ...(event.facts ?? []).map((fact) => ({ ...fact, by: "desk" }))] };
  return run.steps[run.at].asks.length ? { ...next, phase: "ask" } : forward(next);
};
const answered = (run, more) => {
  const next = { ...run, ...more, ask: run.ask + 1 };
  return next.ask < run.steps[run.at].asks.length ? next : forward(next);
};
/** An answer: a word, a number, or one value for each light. */
export const answer = (run, value, extra = {}) => {
  const { asks, it } = run.steps[run.at];
  const { name, sent } = asks[run.ask];
  const facts = typeof value === "object" ? Object.entries(value).map(([part, each]) => ({ name, part, value: each })) : [{ name, part: it, value: sent === undefined ? value : Math.abs(value - sent), ...extra }];
  return answered(run, { facts: [...run.facts, ...facts.map((fact) => ({ ...fact, by: "operator" }))] });
};
export const unseen = (run) => answered(run, { missing: [...run.missing, "You did not see it."] });
/** "Nothing changed": first the step shows what is missing, and the operator can try again. */
export const nothing = (run) => ({ ...run, stuck: true });
/** The end of a run with no more facts. */
export const stop = (run, why) => ({ ...run, phase: "result", missing: [...run.missing, why] });
export const missingNow = (run) => `The desk did not see: ${inWords(run.steps[run.at].until)}.`;
/** The end of a step whose event did not come. A step that waits for a return says that this is a fault. */
export const never = (run) => {
  const { never: says, it } = run.steps[run.at];
  return says ? { ...run, phase: "result", failed: [{ part: it, says }] } : stop(run, missingNow(run));
};
/** What is still not as it was, after the end of a check. `now` gives the state of each part. */
export const left = (check, now) => check.after.filter(({ part, word }) => now[part] !== word);

export const middle = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};
/** `value` in a circle of `period`, from minus a half to a half. */
const around = (value, period) => ((((value + period / 2) % period) + period) % period) - period / 2;
/** The facts of a measure. `a - b` is the difference of 2 facts of the same part, inside 1 beat. */
const factsOf = (measure, facts) => {
  const [first, second] = measure.split(" - ");
  const all = facts.filter(({ name }) => name === first);
  if (!second) return all;
  return all.flatMap((fact) => {
    const other = facts.findLast(({ name, part }) => name === second && part === fact.part);
    return other ? [{ ...fact, name: measure, value: Math.abs(around(fact.value - other.value, fact.period)) }] : [];
  });
};
const faulty = { ">": (value, limit) => value > limit, is: (value, limit) => value === limit, "is not": (value, limit) => value !== limit };

/**
 * The result of a run. It is calculated each time from the facts, so a new Allowed or a new rule changes it at once.
 * `set` has the limits of the operator, one number for the full desk. `good` has the answers that he accepted.
 */
export const judge = ({ rules }, run, limits, set = {}, good = []) => {
  const valueOf = (name) => set[name] ?? limits.find((each) => each.name === name)?.value;
  const limitOf = ({ limit, is }, { usual, sent, part }) => {
    const times = limit.match(/^(\S+) x usual$/)?.[1];
    if (times) return (valueOf(times) ?? +times) * usual;
    if (limit === "sent") return sent ?? part;
    return is === ">" ? (valueOf(limit) ?? +limit) : limit;
  };
  const silent = [];
  const unused = [];
  const rows = rules.flatMap((rule) => {
    const facts = factsOf(rule.measure, run.facts);
    const between = rule.measure === "apart"; // it compares the outputs, so it has 1 fact for all of them
    if (between && run.expects.output?.length === 1) return unused.push(`${rule.name}: the rig has 1 output`), [];
    const expected = between ? undefined : run.expects[rule.place];
    if (!facts.length && !expected) silent.push(`The desk got no fact for the rule ${rule.name}.`);
    for (const part of expected ?? []) if (!facts.some((fact) => fact.part === part)) silent.push(`${part}: ${run.why[part] ?? "no fact"}.`);
    return Object.values(Object.groupBy(facts, ({ part }) => part)).map((same) => {
      const last = same.at(-1);
      const over = same.filter((fact) => faulty[rule.is](fact.value, limitOf(rule, fact)));
      const may = rule.except ? valueOf(rule.except) : 0;
      const wrong = rule.except ? over.length > may : faulty[rule.is](last.value, limitOf(rule, last));
      const numbers = same.map(({ value }) => value);
      const allow = limits.find(({ name }) => name === rule.limit);
      const accepted = rule.is !== ">" && good.some((each) => each.rule === rule.name && each.part === last.part && each.value === last.value);
      return {
        rule: rule.name, says: rule.says, open: rule.open, part: last.part, is: rule.is, value: rule.except ? Math.max(...numbers) : last.value, limit: limitOf(rule, last), allow, first: allow && set[allow.name] === undefined,
        ...(rule.except && { over: over.length, of: same.length, middle: middle(numbers), except: limits.find(({ name }) => name === rule.except) }),
        times: limits.find(({ name }) => `${name} x usual` === rule.limit), usual: last.usual, standing: !wrong ? "right" : accepted ? "good" : "fault",
      };
    });
  });
  const failed = run.failed.map(({ part, says }) => ({ rule: "never", part, says, standing: "fault", never: true }));
  const all = [...failed, ...rows];
  const missing = [...new Set([...run.missing, ...(run.missing.length || run.failed.length ? [] : silent)])];
  const has = (standing) => all.some((row) => row.standing === standing);
  return { state: has("fault") ? "Not right" : missing.length ? "Not known" : has("good") ? "Good enough" : "Right", rows: all, missing, unused };
};
/** How far the proof goes. */
export const reach = (run) =>
  run.facts.some(({ by }) => by === "operator") ? (run.memory ? "Up to the light, from your memory." : "Up to the light. You looked at it.") : "Up to the output. Nobody looked at the lights.";

/** A check that the desk decides alone: the last presses of normal work, each with its facts. */
export const recent = (check, presses, expects) => ({
  check: check.id, steps: [], failed: [], memory: false, expects, why: {},
  facts: presses.slice(-check.last).flatMap(({ facts }) => facts.map((fact) => ({ ...fact, by: "desk" }))),
  missing: presses.length < check.last ? [`${presses.length} of ${check.last} presses came on this build.`] : [],
});
/** The facts of a run with the older ones of each light that the new run says nothing of. */
export const merged = (check, before, run) => {
  if (!check.byLight || !before) return run;
  const old = before.facts.filter(({ part, name }) => !run.facts.some((fact) => fact.part === part && fact.name === name));
  return { ...run, facts: [...old, ...run.facts] };
};

/** 8 taps against a circle of 1 beat: where their middle is, and how far they are from each other. */
export const taps = (times, first, period) => {
  const off = times.map((time) => around(time - times[0], period));
  const mid = middle(off);
  return { middle: around(times[0] - first + mid, period), spread: middle(off.map((each) => Math.abs(each - mid))) * 1.5 };
};

/**
 * The show of tonight: what the show needs, and what is not there. `was` says that the part was there today.
 * The desk asks only for an optional part that was never there.
 */
export const tonight = (parts, answers, dark) => {
  const gone = parts.filter(({ connected }) => !connected);
  const lost = gone.find(({ was, need, name }) => was || need === "needed" || answers[name] === "Needed");
  if (lost) return { is: "Not right", part: lost.name, says: `${lost.name} ${lost.was ? "was there and is gone" : "is necessary tonight, and it is not there"}.` };
  const open = gone.find(({ name }) => !answers[name]);
  if (open) return { is: "ask", part: open.name, says: `Do you need ${open.name} tonight?` };
  return { is: "Ready", says: `Ready.${dark.length ? ` Not seen: ${dark.join(", ")}.` : ""}` };
};

// The list.

const askedOf = (check) => check.steps.flatMap(({ do: does, look, until, light, asks }) => [does, look, light, until && inWords(until), ...asks.map((ask) => JSON.stringify(ask))]).join("|");
const lines = (check) => check.for.map(({ item, what }) => `${item} ${what}`);
/** What a stored result has, so that the desk can see later that it is old. */
export const stored = (check, run, { day, time, build, patch }, guided) => ({ run, day, time, build, patch, guided, for: lines(check), asked: askedOf(check) });
/** New, old, away or done, and why. Only a new thing that he must see makes his answer old. */
export const due = (check, result, { away, patch }) => {
  if (away.includes(check.gear)) return { is: "away", why: `Not here today: ${check.gear}` };
  const asks = check.for.filter(({ asks: names }) => names.length);
  if (!result) return { is: "new", why: asks.at(-1)?.what ?? "" };
  const fresh = asks.filter(({ item, what }) => !result.for.includes(`${item} ${what}`)).at(-1);
  if (fresh) return { is: "old", why: fresh.what };
  if (result.asked !== undefined && result.asked !== askedOf(check)) return { is: "old", why: "The step or its question changed" };
  if (result.patch !== undefined && result.patch !== patch && (check.byLight || check.eachLight)) return { is: "old", why: "Patch changed" };
  const facts = result.run?.facts;
  if (facts && !result.run.missing.length && !result.run.failed.length && check.rules.some(({ measure }) => !factsOf(measure, facts).length)) return { is: "old", why: "A new rule has no fact" };
  return { is: "done", why: "" };
};
/** The next check of a rehearsal, by harm. `later` is what the operator does not want now. */
export const nextOf = (checks, results, now, later = []) =>
  checks
    .filter((check) => check.steps.length && check.when.includes("rehearsal") && !later.includes(check.id) && ["new", "old"].includes(due(check, results[check.id], now).is))
    .sort((a, b) => b.harm - a.harm)[0];
/** What a show left for later: each output that went away, with the events of it. */
export const leftBy = (events, checks) =>
  events
    .filter(({ word }) => word === "lost")
    .flatMap((lost) => {
      const check = checks.find(({ on, when, steps }) => on === lost.part && when.includes("memory") && steps.some(({ until }) => until?.word === "lost"));
      const back = events.find(({ part, word, at }) => part === lost.part && word === "ok" && at > lost.at);
      return check ? [{ check: check.id, at: lost.at, time: lost.time, events: [lost, ...(back ? [back] : [])] }] : [];
    });
