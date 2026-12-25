import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Failure, Problem, Refused } from "./engine-api";
import { List, ListRow, Stack } from "./kit/index";

const counted = (count: number, thing: string) => `${count} ${thing}${count === 1 ? "" : "s"}`;

const refusedMode = ({ mode, line, problem }: Refused) => `Mode ${mode}, line ${line}: ${wordsOf(problem)}`;

/** Why the desk cannot read a definition or a mode of it. */
function wordsOf(problem: Problem): string {
  if (problem === "NotText") return "The file has no text.";
  if (problem === "Declarations") return "The file has its own declarations, and the desk does not read them.";
  if (problem === "NoMode") return "The file has no mode.";
  if ("NotXml" in problem) return `The file is not correct XML: ${problem.NotXml}.`;
  if ("TooLarge" in problem) return `The file has ${counted(problem.TooLarge.bytes, "byte")}. The most is ${problem.TooLarge.most}.`;
  if ("WrongRoot" in problem) return `The file is no fixture definition. It starts with ${problem.WrongRoot}.`;
  if ("Missing" in problem) return `The part ${problem.Missing} is missing.`;
  if ("BadNumber" in problem) return `${problem.BadNumber.what} has the value ${problem.BadNumber.text}, and it must be a number in its range.`;
  if ("UnknownChannel" in problem) return `The mode has the channel ${problem.UnknownChannel}, and the file does not define it.`;
  if ("DuplicateNumber" in problem) return `The mode has 2 channels with the number ${problem.DuplicateNumber}.`;
  if ("SkippedNumber" in problem) return `The mode has the channel number ${problem.SkippedNumber}, but not the number before it.`;
  if ("BackwardsRange" in problem) return `A range goes from ${problem.BackwardsRange.min} down to ${problem.BackwardsRange.max}.`;
  // The file counts the heads and the channels from 0, and the desk counts them from 1.
  if ("HeadPastEnd" in problem) return `Head ${problem.HeadPastEnd.head + 1} uses channel ${problem.HeadPastEnd.channel + 1}, but the mode has only ${counted(problem.HeadPastEnd.channels, "channel")}.`;
  if ("ActsOnPastEnd" in problem) return `A channel acts on channel ${problem.ActsOnPastEnd.channel + 1}, but the mode has only ${counted(problem.ActsOnPastEnd.channels, "channel")}.`;
  if ("CellsShifted" in problem) return `Each cell starts ${counted(Math.abs(problem.CellsShifted.by), "channel")} too ${problem.CellsShifted.by < 0 ? "late" : "early"}.`;
  if ("LayoutTooSmall" in problem) return `The layout is ${problem.LayoutTooSmall.width} by ${problem.LayoutTooSmall.height}, and the mode has ${counted(problem.LayoutTooSmall.heads, "head")}.`;
  return `The desk can read no mode of the file. ${problem.NoModeKept.map(refusedMode).join(" ")}`;
}

/** What the desk cannot read, and why. */
function sayFailure({ file, line, why }: Failure): { name: string; reason: string } {
  const at = line === null ? "" : `Line ${line}: `;
  if (why === "NotAFile") return { name: file, reason: "It is a folder or a device, and not a file." };
  if ("CannotRead" in why) return { name: file, reason: `The computer cannot read it${why.CannotRead.with === null ? "" : `: error ${why.CannotRead.with}`}.` };
  if ("TooLong" in why) return { name: file, reason: `The name of the ${why.TooLong.what === "Maker" ? "maker" : "model"} is too long.` };
  if ("SameModelAs" in why) return { name: file, reason: `The file ${why.SameModelAs.file} has the same maker and model, and the desk uses that file.` };
  if ("ModeRefused" in why) return { name: `${file}, mode ${why.ModeRefused.mode}`, reason: `${at}${wordsOf(why.ModeRefused.problem)}` };
  return { name: file, reason: `${at}${wordsOf(why.Definition.problem)}` };
}

/** The files and the modes of the fixture library that the desk cannot read, each with its reason. It does not show when the desk reads all of them. `shows` is false while its place is in use. The engine reads the library one time, at its start, and it can still read when the window opens. */
export function LibraryFaults(props: { engine: Engine; shows: boolean }) {
  const [failures, setFailures] = createSignal<readonly Failure[]>([]);
  const read = createMemo(() => props.engine.ready() && props.engine.picture()?.library !== "Reading");
  createEffect(() => {
    if (!read()) return;
    void props.engine.failures().then((reply) => {
      if (typeof reply === "object" && "Failures" in reply) setFailures(reply.Failures.failures);
    });
  });
  return (
    <Show when={props.shows && failures().length > 0}>
      <Stack title="Not in the library">
        <List label="Not in the library">
          <For each={failures().map(sayFailure)}>{({ name, reason }) => <ListRow name={name} readings={[reason]} />}</For>
        </List>
      </Stack>
    </Show>
  );
}
