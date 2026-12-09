// A trace of the simulation harness as TLA+ data for model/SliceTrace.tla: a calculation.
// Each event is one line of `trace`. A Drop event is two lines: Drop, then the take of its let-go.
// `lineOf` gives the event (from 1) of each line, so a refusal names the event of the trace.

const MARK = 77;

const bool = (b) => (b ? "TRUE" : "FALSE");
const str = (s) => JSON.stringify(s);
const seq = (items) => `<<${items.join(", ")}>>`;
const set = (items) => `{${items.join(", ")}}`;
const rec = (fields) => `[${Object.entries(fields).map(([k, v]) => `${k} |-> ${v}`).join(", ")}]`;

function command(c) {
  const [name, body] = Object.entries(c)[0];
  switch (name) {
    case "StartLook": return rec({ kind: str(name), arg: body.look });
    case "SetMaster": return rec({ kind: str(name), arg: body.level });
    case "Blackout":
    case "SetBlackoutLatch": return rec({ kind: str(name), arg: body.on ? 1 : 0 });
    case "SetChannel": if (body.value === MARK) return rec({ kind: str(name), arg: MARK });
  }
  throw new Error(`not a slice command: ${JSON.stringify(c)}`);
}

// A trace slot counts from 0, a Slice slot from 1.
const reply = (r) => rec({
  kind: str(r.kind),
  why: str(r.reason ?? ""),
  play: r.kind === "Started" ? seq([r.slot + 1, r.generation]) : seq([0, 0]),
});

function lines(e) {
  switch (e.event) {
    case "Send": return [rec({ event: str("Send"), hand: e.hand, n: e.n, cmd: command(e.command) })];
    case "TakeHead": return [rec({ event: str("TakeHead"), hand: e.hand, n: e.n, reply: reply(e.reply) })];
    case "Drop": return [rec({ event: str("Drop"), hand: e.hand }), rec({ event: str("TakeDrop"), hand: e.hand })];
    case "Tick": return [rec({
      event: str("Tick"), master: e.master, latched: bool(e.latched), holders: e.holders, dark: bool(e.dark),
      plays: set(e.plays.map((p) => seq([p.slot, p.generation, p.look]))),
      light: seq(e.light),
      marks: set(e.marks.map((m) => rec({ hand: m.hand, held: m.held, byte: m.byte }))),
    })];
  }
  throw new Error(`not a trace event: ${JSON.stringify(e)}`);
}

/** The module TraceData, the config of SliceTrace and the event of each line, for `events`. */
export function traceModel(events) {
  const each = events.map(lines);
  const lineOf = each.flatMap((made, index) => made.map(() => index + 1));
  const sends = events.filter((e) => e.event === "Send");
  const hands = [...new Set(events.filter((e) => "hand" in e).map((e) => e.hand))];
  const pads = [...new Set(sends.flatMap((e) => ("StartLook" in e.command ? [e.command.StartLook.look] : [])))];
  const commands = sends.filter((e) => !("SetChannel" in e.command)).length;
  const data = `---- MODULE TraceData ----
EXTENDS Naturals
TraceHands == ${set(hands.length ? hands : [0])}
TracePads == ${set(pads.length ? pads : [1])}
TraceLevels == 0..255
TracePlays == 32
TraceCommands == ${commands}
Trace == ${seq(each.flat())}
====
`;
  const config = `CONSTANTS
    Hands <- TraceHands
    Pads <- TracePads
    Levels <- TraceLevels
    PLAYS <- TracePlays
    MaxCommands <- TraceCommands
SPECIFICATION TraceSpec
INVARIANTS
    TypeOK
    RepliesInSendOrder
    FrameIsAFunctionOfState
    BlackoutDark
    GenerationNeverZero
    PlayIdsUnique
    MarkerHoldsAllBefore
    LatestPressWins
PROPERTIES
    MasterKeptUnderBlackout
    RefusalChangesNothing
`;
  return { data, config, lineOf };
}
