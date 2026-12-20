// The page of a test run (Q59): each test that uses the UI, step by step in operator words, with the DMX channels that changed at each step, and a picture in a report run.
// Each step has its time from the start of its test. A `test.step` title is a heading over its steps. Next to the page, one file has the DMX values of each step.
// Under the steps of a test, a small timeline for each fixture that the test checks over time (`checks.ts`) has a mark at each failure.
// The run writes its report to `running/`. At the end, `latest/` becomes `previous/`, and `running/` becomes `latest/`. No other report stays.
import type { FullConfig, Reporter, TestCase, TestResult, TestStep } from "@playwright/test/reporter";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { seconds, type Checked } from "./checks";
import type { Step } from "./steps";

/** A step in the report. Its heading is the titles of the `test.step` calls around it. Its picture is a file in the report folder. `seconds` is its time from the start of its test. */
type Told = Step & { heading: string; seconds: number };
type Ran = { test: string; status: string; at: [string, number]; steps: Told[]; checks: Checked[] };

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

function page(tests: Ran[]): string {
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
</html>
`;
}

/** Writes `index.html`, `dmx.json` and the pictures into `<outputFolder>/running`, then moves them to `<outputFolder>/latest`, and the report before to `<outputFolder>/previous`. The folder is relative to the configuration file. */
export default class TestReport implements Reporter {
  private folder = "";
  private running = "";
  private readonly tests: Ran[] = [];

  constructor(private readonly options: { outputFolder: string }) {}

  onBegin(config: FullConfig) {
    this.folder = resolve(dirname(config.configFile ?? ""), this.options.outputFolder);
    this.running = join(this.folder, "running");
    rmSync(this.running, { recursive: true, force: true });
    mkdirSync(this.running, { recursive: true });
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const attached = <T>(name: string): T | undefined => {
      const attachment = result.attachments.find((attachment) => attachment.name === name);
      return attachment && JSON.parse(String(attachment.body ?? readFileSync(attachment.path!)));
    };
    const [steps, checks] = [attached<Step[]>("steps"), attached<Checked[]>("checks")];
    if (!steps && !checks) return;
    const number = this.tests.length + 1;
    this.tests.push({
      test: test.titlePath().slice(2).join(" › "),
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
    writeFileSync(join(this.running, "index.html"), page(tests));
    const [latest, previous] = [join(this.folder, "latest"), join(this.folder, "previous")];
    for (const entry of readdirSync(this.folder)) if (entry !== "running" && entry !== "latest") rmSync(join(this.folder, entry), { recursive: true, force: true });
    if (existsSync(latest)) renameSync(latest, previous);
    renameSync(this.running, latest);
  }
}
