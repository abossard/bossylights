// The page of a test run (Q59): each test that uses the UI, step by step in operator words, with the DMX channels that changed at each step, and a picture in a report run.
// Each step has its time from the start of its test. A `test.step` title is a heading over its steps. Next to the page, one file has the DMX values of each step.
// Under the steps of a test, a small timeline for each fixture that the test checks over time (`checks.ts`) has a mark at each failure.
// The file `load.json` tells a stop of the desk from a stop of the computer: the load report of each engine, the waits between the steps, and what the computer did (`computer.ts`). The page shows the 10 longest waits.
// The run writes its report to `running/`. At the end, `latest/` becomes `previous/`, and `running/` becomes `latest/`. No other report stays.
import type { FullConfig, Reporter, TestCase, TestResult, TestStep } from "@playwright/test/reporter";
import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { seconds, type Checked } from "./checks";
import type { Measure } from "./computer";
import type { Step } from "./steps";
import { KINDS, type Waits } from "./waits";

/** A step in the report. Its heading is the titles of the `test.step` calls around it. Its picture is a file in the report folder. `seconds` is its time from the start of its test. */
type Told = Step & { heading: string; seconds: number };
type Ran = { test: string; status: string; at: [string, number]; steps: Told[]; checks: Checked[] };
/** The wait after a step, until the next step or the end of the test: its start and its length in milliseconds, and what the test waited for in it. */
type Wait = { test: string; step: string; from: number; took: number; waits: Waits };
/** What the report has of the load of a test: the load report of each engine that it started, at the end of that engine, the time in milliseconds until its first step, and its longest waits. */
type Loaded = { test: string; status: string; engines: unknown[]; start: number; longest: Wait[] };

const escaped = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The titles of the `test.step` calls that ran at `time`, outer first. */
const headingAt = (steps: TestStep[], time: number): string[] =>
  steps
    .filter((step) => step.startTime.getTime() <= time && time <= step.startTime.getTime() + step.duration)
    .map((step) => (step.category === "test.step" ? [step.title, ...headingAt(step.steps, time)] : headingAt(step.steps, time)))
    .find((titles) => titles.length > 0) ?? [];

/** The channels of each output that `after` changed from `before`, as the debug mode of an output shows them. */
function changedText(before: Step["outputs"], after: Step["outputs"]): string {
  const lines = after.flatMap(({ output, channels }) => {
    const was = before.find((b) => b.output === output)?.channels ?? {};
    const changed = [...new Set([...Object.keys(was), ...Object.keys(channels)])]
      .filter((channel) => (was[channel] ?? 0) !== (channels[channel] ?? 0))
      .map((channel) => `${channel} ${was[channel] ?? 0} → ${channels[channel] ?? 0}`);
    return changed.length ? [`Output ${output}: ${changed.join(" · ")}`] : [];
  });
  return lines.length ? lines.join("<br>") : "No channel changed.";
}

/** For each fixture of `checks`: a timeline of the time of the test, a bar for the time span of each check, and a mark at each failure. */
function timelines(checks: Checked[]): string {
  // A check can read frames after its `to`, so the time of each failure also sets the start and the end of the timeline.
  const times = checks.flatMap(({ from, to, failures }) => [from, to, ...failures.map(({ t }) => t)]);
  const [first, last] = [times.reduce((a, b) => Math.min(a, b)), times.reduce((a, b) => Math.max(a, b))];
  const x = (t: number) => (10 + (580 * (t - first)) / (last - first || 1)).toFixed(1);
  const fixtures = [...new Set(checks.map(({ fixture }) => fixture))];
  const timeline = (fixture: string) => {
    const own = checks.filter((check) => check.fixture === fixture);
    const failures = own.flatMap(({ failures }) => failures);
    const bars = own.map(({ check, from, to }) => `<rect x="${x(from)}" y="10" width="${(Number(x(to)) - Number(x(from))).toFixed(1)}" height="8" fill="#6a6"><title>${escaped(check)}: ${seconds(from)} to ${seconds(to)}</title></rect>`);
    const marks = failures.map(
      ({ t, channel, address, output, got, want }) =>
        `<line class="failure" x1="${x(t)}" x2="${x(t)}" y1="2" y2="26" stroke="#d22" stroke-width="2"><title>${escaped(`${seconds(t)}: ${channel} at ${address}, output ${output}: got ${got}, want ${want}`)}</title></line>`,
    );
    return `<p>${escaped(fixture)}: ${own.length} checks, ${failures.length} failures</p><svg role="img" aria-label="${escaped(`Timeline of ${fixture}`)}" width="600" height="28"><line x1="10" x2="590" y1="14" y2="14" stroke="#888"/>${bars.join("")}${marks.join("")}</svg>`;
  };
  return `<h3>Checks from ${seconds(first)} to ${seconds(last)}</h3>${fixtures.map(timeline).join("")}`;
}

/** The longest waits first, at most `most` of them. */
const longest = (waits: Wait[], most: number) => [...waits].sort((a, b) => b.took - a.took).slice(0, most);

/** A wait of the report, with the longest measure of each kind that the computer made in its time. The load average is the one of the last of them. */
const withComputer = (wait: Wait, measures: Measure[]) => {
  const during = measures.filter(({ from, took }) => from <= wait.from + wait.took && from + took >= wait.from);
  const most = (kind: Measure["what"]) => during.filter(({ what }) => what === kind).reduce<number | undefined>((most, { took }) => Math.max(most ?? 0, took), undefined);
  return { ...wait, computer: { timer: most("timer"), connection: most("connection"), program: most("program"), load: during.at(-1)?.load } };
};

/** The time of each part of the setup of the run in milliseconds (`programs.ts`). A run with no setup has none. */
const setup = (): Record<string, number> => JSON.parse(process.env.E2E_SETUP ?? "{}");

/** The longest waits of the run, each with what the test waited for and what the computer did in its time, and the test with the longest time until its first step. */
function longestText(waits: Array<ReturnType<typeof withComputer>>, tests: Loaded[]): string {
  const time = (ms?: number) => (ms === undefined ? "no measure" : `${(ms / 1000).toFixed(2)} s`);
  const parts = (waits: Waits) =>
    Object.entries(KINDS).map(([kind, name]) => {
      const { count, total, longest } = waits[kind as keyof typeof KINDS] ?? { count: 0, total: 0, longest: 0 };
      return count > 0 ? `<li>${name}: ${count} in ${time(total)}, the longest ${time(longest)}</li>` : "";
    });
  const slowest = tests.reduce((a, b) => (b.start > a.start ? b : a));
  const lines = waits.map(
    ({ test, step, from, took, waits, computer }) => `<li><p>${time(took)} after the step ${escaped(step)}, at ${new Date(from).toLocaleTimeString("en-GB")}, in the test ${escaped(test)}</p>
<ul>${parts(waits).join("")}<li>The computer: a timer was ${time(computer.timer)} late, a new connection took ${time(computer.connection)}, the start of a program took ${time(computer.program)}, load average ${computer.load?.toFixed(0) ?? "no measure"}</li></ul></li>`,
  );
  return `<section><h2>The ${waits.length} longest waits</h2><p>Each wait is the time from a step to the next step, or to the end of the test. The computer has its own measure, with no part of the desk in it. When the computer was late in the same time, the cause is probably not the desk. Time that has no line is a check that waits for the page, or a wait that the test plans. <a href="load.json">The load report of each engine and all measures of the computer</a> are in one file.</p><ol>${lines.join("\n")}</ol><p>The longest time from the start of a test to its first step was ${time(slowest.start)}, in the test ${escaped(slowest.test)}. Before the first test: ${Object.entries(setup()).map(([part, ms]) => `${part} ${time(ms)}`).join(", ") || "no setup"}.</p></section>`;
}

function page(tests: Ran[], waits: string): string {
  const step = ({ step, seconds, picture, outputs }: Told, at: number, steps: Told[]) =>
    `<li><p>${seconds.toFixed(3)} s: ${escaped(step)}</p>${picture ? `<img src="${escaped(encodeURI(picture))}" alt="">` : "<p>No picture in this run.</p>"}<p>${changedText(steps[at - 1]?.outputs ?? [], outputs)}</p></li>`;
  const test = ({ test, status, steps, checks }: Ran) => {
    const groups = steps.reduce<Array<{ heading: string; first: number; steps: Told[] }>>(
      (groups, told, at) => (groups.at(-1)?.heading === told.heading ? groups.at(-1)!.steps.push(told) : groups.push({ heading: told.heading, first: at, steps: [told] }), groups),
      [],
    );
    const group = ({ heading, first, steps: own }: (typeof groups)[number]) =>
      `${heading ? `<h3>${escaped(heading)}</h3>` : ""}<ol start="${first + 1}">${own.map((told, at) => step(told, first + at, steps)).join("")}</ol>`;
    return `<section><h2>${escaped(test)}: ${status}</h2>${groups.map(group).join("")}${checks.length > 0 ? timelines(checks) : ""}</section>`;
  };
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Test run</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem}img{max-width:800px;border:1px solid #888}li{margin-bottom:2rem}</style>
<h1>Test run</h1>
<p>Each test that uses the UI, step by step, with the time of each step from the start of the test. After each step: the channels of each output that the step changed, and in a report run (<code>--pictures</code>) a picture of the UI. <a href="dmx.json">The DMX values of each step</a> are also in one file.</p>
<p>A test that checks the DMX values over time has a timeline for each fixture that it checks. A green bar is the time span of a check. A red mark is a failure.</p>
${tests.map(test).join("\n")}
${waits}
</html>
`;
}

/** Writes `index.html`, `dmx.json`, `load.json` and the pictures into `<outputFolder>/running`, then moves them to `<outputFolder>/latest`, and the report before to `<outputFolder>/previous`. The folder is relative to the configuration file. */
export default class TestReport implements Reporter {
  private folder = "";
  private running = "";
  private readonly tests: Ran[] = [];
  private readonly loaded: Loaded[] = [];
  private readonly waits: Wait[] = [];
  private readonly measures: Measure[] = [];
  private computer?: ChildProcess;

  constructor(private readonly options: { outputFolder: string }) {}

  onBegin(config: FullConfig) {
    this.folder = resolve(dirname(config.configFile ?? ""), this.options.outputFolder);
    this.running = join(this.folder, "running");
    rmSync(this.running, { recursive: true, force: true });
    mkdirSync(this.running, { recursive: true });
    this.computer = spawn(process.execPath, [join(import.meta.dirname, "computer.ts")], { stdio: ["pipe", "pipe", "ignore"] });
    createInterface({ input: this.computer.stdout! }).on("line", (line) => this.measures.push(JSON.parse(line)));
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const attached = <T>(name: string): T[] => result.attachments.filter((attachment) => attachment.name === name).map(({ body, path }) => JSON.parse(String(body ?? readFileSync(path!))));
    const [[steps], [checks], engines] = [attached<Step[]>("steps"), attached<Checked[]>("checks"), attached<unknown>("load")];
    const [, project, ...title] = test.titlePath();
    const name = [...title, ...(project === "theatre" ? ["on the theatre rig"] : [])].join(" › ");
    const waits = (steps ?? []).map(({ step, time, until = time, waits = {} }) => ({ test: name, step, from: time, took: until - time, waits }));
    this.waits.push(...waits);
    this.loaded.push({ test: name, status: result.status, engines, start: (steps?.[0]?.time ?? result.startTime.getTime()) - result.startTime.getTime(), longest: longest(waits, 3) });
    if (!steps && !checks) return;
    const number = this.tests.length + 1;
    this.tests.push({
      test: name,
      status: result.status,
      at: [test.location.file, test.location.line],
      steps: (steps ?? []).map((step, at) => {
        const picture = step.picture && `${number}-${at + 1}.png`;
        if (step.picture && picture) copyFileSync(step.picture, join(this.running, picture));
        return { ...step, picture, heading: headingAt(result.steps, step.time).join(" › "), seconds: (step.time - result.startTime.getTime()) / 1000 };
      }),
      checks: checks ?? [],
    });
  }

  onEnd() {
    const tests = [...this.tests].sort((a, b) => a.at[0].localeCompare(b.at[0]) || a.at[1] - b.at[1]);
    const dmx = tests.map(({ test, steps }) => ({ test, steps: steps.map(({ step, seconds, outputs }) => ({ step, seconds, outputs })) }));
    writeFileSync(join(this.running, "dmx.json"), `${JSON.stringify(dmx, null, 2)}\n`);
    this.computer?.kill();
    const waits = longest(this.waits, 10).map((wait) => withComputer(wait, this.measures));
    writeFileSync(join(this.running, "load.json"), `${JSON.stringify({ longest: waits, setup: setup(), tests: this.loaded, measures: this.measures }, null, 2)}\n`);
    writeFileSync(join(this.running, "index.html"), page(tests, waits.length > 0 ? longestText(waits, this.loaded) : ""));
    const [latest, previous] = [join(this.folder, "latest"), join(this.folder, "previous")];
    for (const entry of readdirSync(this.folder)) if (entry !== "running" && entry !== "latest") rmSync(join(this.folder, entry), { recursive: true, force: true });
    if (existsSync(latest)) renameSync(latest, previous);
    renameSync(this.running, latest);
  }
}
