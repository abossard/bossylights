// What the computer did during a test run, measured by a program with no part of the desk in it. When it was late too, a long wait of a test is no stop of the desk.
// `report.ts` starts it for each run. It measures 3 things again and again, with 1 s between: how late a timer ends, how long a new connection to a port of its own takes, and how long the start of a program takes.
// It writes each measure as a line of JSON (`Measure`). It is a report and no limit. It ends with the run: its input closes then.

/** A measure: what it measured, when it started in milliseconds since 1970, how many milliseconds it took, and the load average at its end. For the timer, `from` is its planned end and `took` is how late it was. */
export type Measure = { what: "timer" | "connection" | "program"; from: number; took: number; load: number };

process.stdin.resume().on("end", () => process.exit());
