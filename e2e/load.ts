// The load report of the link to VirtualDJ (VDJ-LINK-LATENCY, A 186), as the picture, the request `Load` and `GET /load` give it.
// The tests read counts and the shape of the times, and no time value: a time of the engine depends on the computer, and in virtual time the latency is the timing that the test gives.
import { expect } from "@playwright/test";
import { query, request } from "./api";

/** A time as the engine sends it: `{ secs, nanos }`. */
type Span = { secs: number; nanos: number };

/** What a running part reports as its load: the `Summary` of the crate `measure`. */
type Summary = { count: number; mean: Span; median: Span; p95: Span; p99: Span; worst: Span };

const isSpan = (span: unknown) => typeof span === "object" && span !== null && Number.isInteger((span as Span).secs) && Number.isInteger((span as Span).nanos);

/** `report` as the count of a `Summary`, or `null` for a part that has not run. A report of another shape fails the test at once, with `name` in its message. */
function countOf(report: unknown, name: string): number | null {
  if (report === null || report === undefined) return null;
  const found = report as Partial<Summary>;
  expect(
    Number.isInteger(found.count) && [found.mean, found.median, found.p95, found.p99, found.worst].every(isSpan),
    `${name} is null or a Summary: a count, and the mean, the median, p95, p99 and the worst as { secs, nanos } (the engine sent ${JSON.stringify(report)})`,
  ).toBe(true);
  return found.count!;
}

/**
 * The counts of the report of the link (A 186): `latency` is the count of the messages whose beat or tempo an engine frame used, `work` is the count of the messages that the decoder read to their end,
 * and `refused` is the number of messages that the grammar of JSON stopped. `latency` and `work` are `null` until their first count.
 */
export type LinkCounts = { latency: number | null; work: number | null; refused: number };

/** The counts of the field `link` in `load`, which the picture, the request `Load` or `GET /load` gave under `name`. A `load` with no field `link`, or with another shape of it, fails the test at once. */
function linkOf(load: unknown, name: string): LinkCounts {
  const link = (load as { link?: { latency?: unknown; work?: unknown; refused?: unknown } | null } | null | undefined)?.link;
  expect(typeof link === "object" && link !== null, `${name} has the field link, an object with latency, work and refused (the engine sent ${JSON.stringify(load)})`).toBe(true);
  const { refused } = link!;
  expect(Number.isInteger(refused) && (refused as number) >= 0, `${name}: link.refused is a whole number (the engine sent ${JSON.stringify(refused)})`).toBe(true);
  return { latency: countOf(link!.latency, `${name}: link.latency`), work: countOf(link!.work, `${name}: link.work`), refused: refused as number };
}

/**
 * The counts of the report of the link in the picture of the engine, in the request `Load` on `/api` and in `GET /load`. The 3 give the same counts, and the test gets them.
 * `where` says when the test reads them.
 */
export async function linkCounts(engine: string, where: string): Promise<LinkCounts> {
  const picture = linkOf((await query(engine)).load, `the picture ${where}`);
  const answered = await fetch(`http://${engine}/load`);
  expect(answered.status, `GET /load answers 200 ${where}`).toBe(200);
  const answers = { "the request Load": (await request(engine, "Load")) as unknown, "GET /load": (await answered.json()) as unknown };
  for (const [name, answer] of Object.entries(answers)) {
    const load = (answer as { Load?: unknown } | null)?.Load;
    expect(load, `${name} answers with the key Load ${where}: ${JSON.stringify(answer)}`).toBeDefined();
    expect(linkOf(load, `${name} ${where}`), `${name} gives the counts of the link that the picture has ${where}`).toEqual(picture);
  }
  return picture;
}
