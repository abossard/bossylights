// The page of a test run (Q59): each test that uses the UI, with a picture and the DMX values after each step.
// Next to the page, one file has the DMX values of each step.
import type { FullConfig, Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { Step } from "./steps";

type Ran = { test: string; status: string; at: [string, number]; steps: Step[] };

const escaped = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** What the outputs send after a step, as the debug mode of an output shows it. */
const outputsText = (outputs: Step["outputs"]): string =>
  outputs.length === 0
    ? "The engine has no output."
    : outputs.map(({ output, channels }) => `Output ${output}: ${Object.entries(channels).map(([channel, value]) => `${channel} ${value}`).join(" · ") || "Every channel at 0"}`).join("<br>");

function page(folder: string, tests: Ran[]): string {
  const step = ({ step, picture, outputs }: Step) =>
    `<li><p><code>${escaped(step)}</code></p>${picture ? `<img src="${escaped(encodeURI(relative(folder, picture)))}" alt="">` : "<p>The page is closed.</p>"}<p>${outputsText(outputs)}</p></li>`;
  const test = ({ test, status, steps }: Ran) => `<section><h2>${escaped(test)}: ${status}</h2><ol>${steps.map(step).join("")}</ol></section>`;
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Test run</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem}img{max-width:800px;border:1px solid #888}li{margin-bottom:2rem}</style>
<h1>Test run</h1>
<p>Each test that uses the UI. After each step: a picture of the UI, and the channels that each output sends and that are not at 0. <a href="dmx.json">The DMX values of each step</a> are also in one file.</p>
${tests.map(test).join("\n")}
</html>
`;
}

/** Writes `index.html` and `dmx.json` into `outputFolder`, relative to the configuration file. */
export default class TestReport implements Reporter {
  private folder = "";
  private readonly tests: Ran[] = [];

  constructor(private readonly options: { outputFolder: string }) {}

  onBegin(config: FullConfig) {
    this.folder = resolve(dirname(config.configFile ?? ""), this.options.outputFolder);
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const steps = result.attachments.find((attachment) => attachment.name === "steps");
    if (!steps) return;
    this.tests.push({
      test: test.titlePath().slice(2).join(" › "),
      status: result.status,
      at: [test.location.file, test.location.line],
      steps: JSON.parse(String(steps.body ?? readFileSync(steps.path!))),
    });
  }

  onEnd() {
    const tests = [...this.tests].sort((a, b) => a.at[0].localeCompare(b.at[0]) || a.at[1] - b.at[1]);
    mkdirSync(this.folder, { recursive: true });
    const dmx = tests.map(({ test, steps }) => ({ test, steps: steps.map(({ step, outputs }) => ({ step, outputs })) }));
    writeFileSync(join(this.folder, "dmx.json"), `${JSON.stringify(dmx, null, 2)}\n`);
    writeFileSync(join(this.folder, "index.html"), page(this.folder, tests));
  }
}
