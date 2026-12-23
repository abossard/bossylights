// What a test waits for, so that the report of a run can name each long wait (`report.ts`).
// It is a report and no limit: no test reads it.

/** The waits of one kind: how many, their sum and the longest one, in milliseconds. */
export type Waited = { count: number; total: number; longest: number };
/** The kinds of a wait, in the words of the report. */
export const KINDS = {
  browser: "Calls to the browser",
  answer: "Answers of the engine",
  connection: "New connections to the engine",
  start: "Starts of an engine",
  file: "Changes of a file",
};
type Kind = keyof typeof KINDS;
export type Waits = Partial<Record<Kind, Waited>>;

let waits: Waits = {};

/** Runs `wait` and adds its time to the waits of `kind`. */
export async function waited<T>(kind: Kind, wait: () => Promise<T>): Promise<T> {
  const from = performance.now();
  try {
    return await wait();
  } finally {
    const took = performance.now() - from;
    const { count, total, longest } = waits[kind] ?? { count: 0, total: 0, longest: 0 };
    waits[kind] = { count: count + 1, total: total + took, longest: Math.max(longest, took) };
  }
}

/** The waits since the last call. */
export function takeWaits(): Waits {
  const taken = waits;
  waits = {};
  return taken;
}
