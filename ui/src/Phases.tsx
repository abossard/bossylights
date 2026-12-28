import { createEffect, createSignal, createUniqueId, For, Index, on, onCleanup, onMount, Show, type Accessor, type Signal } from "solid-js";
import type { Engine } from "./engine";
import type { Command } from "./engine-api";
import type { Mode } from "./Execute";
import { Button, Note, offWith, Row, Stack, View } from "./kit/index";
import { isTyping } from "./PlaybackControls";
import { commandError } from "./refusals";
import { openSongOf, type PhaseStacks, type Song, type SongStack } from "./picture";
import type { Placed } from "./time-scale";

type Data = Song["data"];
type Parts = Extract<Data, { Read: unknown }>["Read"];
export type Phase = Parts["phases"][number];
type LeftOut = Parts["left_out"][number];
type Label = Phase["label"];

const partsOf = (data: Data | undefined) => (typeof data === "object" ? data.Read : undefined);

/** The phases of a song in the order of the song. None while it has no data. */
export const phasesIn = (data: Data | undefined): Phase[] => partsOf(data)?.phases ?? [];

/** What the desk says while no song is open. */
export const NO_SONG = "No song is open. Press a song of the Song list.";

/** What the desk says about a song until it read its data. */
export const STILL_READS = "The desk still reads the song data.";

/** Why the corrections of a song have no place in its song data, for each data that has none. */
const NO_PLACE: Record<Extract<Data, string>, string> = {
  Reading: STILL_READS,
  None: "This song has no song data. The show file keeps the changes.",
  NewForm: "The song data has a new form. Update Bossylights.",
  Unread: "The desk cannot read the song data.",
};

/** Why a song has no phases. `undefined` while it has them. */
export function noPhases(data: Data): string | undefined {
  if (partsOf(data)?.phases.length) return undefined;
  if (data === "Reading") return STILL_READS;
  return data === "NewForm" || data === "Unread" ? `No phases. ${NO_PLACE[data]}` : "No phases";
}

/** Who says where a phase starts: the confidence of the analysis, or the program that corrected it. `undefined` when the analysis gives no confidence. */
function phaseSource(phase: Phase): [string, string] | undefined {
  if (phase.from !== "Analysis") return ["Corrected in", phase.from];
  if (phase.confidence === null) return undefined;
  return ["Confidence", phase.confidence === 50 ? "unknown" : `${phase.confidence} %`];
}

/** What the desk says about a phase: its label, its first bar counted from 1, and who says it. */
function phaseText(phase: Phase): string {
  const source = phaseSource(phase);
  return `${phase.label}, bar ${phase.start_bar + 1}${source ? `, ${source[0].toLowerCase()} ${source[1]}` : ""}`;
}

const phasesWith = (phases: Phase[], label: Label): Phase[] => phases.filter((each) => each.label === label);

/** The key of a phase on the Timeline. It stays with another beat grid, which can give the phase another first bar. */
export const phaseKey = (phase: Phase): string => `phase ${phase.label} ${phase.number}`;

/** The phases of a song on the Timeline. A correction whose time the analysis changed has a mark, and says it. */
export const phasePlaces = (data: Data): Placed[] =>
  phasesIn(data).map((phase) => {
    const source = phaseSource(phase);
    const facts: [string, string][] = source ? [source] : [];
    if (phase.changed) facts.push(["Analysis", "changed"]);
    return { key: phaseKey(phase), name: phase.label, start: phase.start, end: phase.end, word: phase.label, changed: phase.changed, facts };
  });

/** The key that is selected after the phases changed from `before` to `now`: the same one while its phase has a part of its old time, else the phase at its old middle. The key of no phase stays. */
export function selectedAfter(key: string | undefined, before: Placed[], now: Placed[]): string | undefined {
  const was = before.find((each) => each.key === key);
  if (!was) return key;
  if (now.some((each) => each.key === key && each.start < was.end && was.start < each.end)) return key;
  const middle = (was.start + was.end) / 2;
  return now.find((each) => each.start <= middle && middle < each.end)?.key;
}

/** The phases of a song as one strip on the time of the whole song: the last phase ends with the song. The words come from CSS, so a list item reads only its title and its length. */
export function PhaseStrip(props: { data: Data }) {
  const phases = () => phasesIn(props.data);
  /** The time from the end of the phase before the phase `at` to its start, in percent of the song: some bars can have no phase. */
  const gapBefore = (at: number) => (100 * (phases()[at].start - (phases()[at - 1]?.end ?? 0))) / phases().at(-1)!.end;
  return (
    <div role="img" class="phase-strip" aria-label={noPhases(props.data) ?? `Phases: ${phases().map((phase) => phase.label).join(", ")}`} data-word={noPhases(props.data)}>
      <For each={phases()}>{(phase, at) => <span data-word={phase.label} style={{ flex: `${phase.end - phase.start} 1 0`, "margin-inline-start": `${gapBefore(at())}%` }} />}</For>
    </div>
  );
}

/** Why the desk cannot save the corrections: the song has no song data that the desk can read, or the file of Bossylights has corrections that it cannot read. `undefined` while it can. */
export function cannotSave(data: Data): string | undefined {
  if (typeof data === "string") return NO_PLACE[data];
  const file = data.Read.left_out.find(({ of }) => of === "Bossylights");
  return file && leftOutText(file);
}

/** Why the phases go without the corrections of a program. */
const leftOutText = ({ of, new_form }: LeftOut) => (new_form ? `The corrections of ${of} have a new form. Update Bossylights.` : `The desk cannot read the corrections of ${of}.`);

/** The phases of the open song, one text for each, or why it has none. */
export function PhaseList(props: { data: Data }) {
  return (
    <Stack>
      <For each={partsOf(props.data)?.left_out}>{(file) => <Note>{leftOutText(file)}</Note>}</For>
      <Show when={noPhases(props.data) === undefined} fallback={<Note>{noPhases(props.data)}</Note>}>
        <Stack label="Phases" group>
          <For each={phasesIn(props.data)}>{(phase) => <span>{phaseText(phase)}</span>}</For>
        </Stack>
      </Show>
    </Stack>
  );
}

/** What Why and Running call each level of the show of a song. */
export const LEVEL_TEXT: Record<SongStack["level"], string> = {
  ShowFile: "Show file",
  WholeSong: "This song, Whole song",
  EachPhase: "This song",
  OnePhase: "This song, This phase only",
  Hit: "Hit",
  Cues: "Cues",
  Values: "Cues",
  Take: "Take",
  TakeValues: "Take",
};

/** The 2 settings of This song for a phase: the words of their buttons and of the table. */
const INSTEAD = "Instead of the show file";
const NO_HIT = "No hit in this song";

/** The labels of the phases, in the order of the rows of the view Phases. */
export const LABELS: readonly Label[] = ["Intro", "Buildup", "Drop", "Breakdown", "Outro"];

/** A cell of the view Phases: one list of cue stacks, of the show file or of This song. */
type Cell = Extract<Command, { PutPhaseStack: unknown }>["PutPhaseStack"]["cell"];
/** The phases that a change of This song is for. */
type Scope = Extract<Command, { SetInstead: unknown }>["SetInstead"]["of"];

/** The selected cell of the view Phases, a tool of Execute: each press on a cue stack gives it to the cell. The first press sets it (`adds` is false), each later press adds it or takes it out. `phase` is the number of the phase that the operator pressed, from 1. */
export type PhaseTool = { tool: "phase"; cell: Cell; adds: boolean; phase?: number };

const labelOf = (of: Scope): Label | undefined => (of === "Whole" ? undefined : "Each" in of ? of.Each.label : of.One.label);
const numberOf = (of: Scope): number | undefined => (of !== "Whole" && "One" in of ? of.One.number : undefined);
const sameScope = (a: Scope, b: Scope): boolean => labelOf(a) === labelOf(b) && numberOf(a) === numberOf(b);

/** The button of the table that shows the list of `cell`: This song for one phase shows in the cell of its label. */
const placeOf = (cell: Cell): string => ("Show" in cell ? `show ${cell.Show.label} ${cell.Show.hit}` : `song ${labelOf(cell.Song.of)} ${cell.Song.hit}`);

/** What This song has for exactly the phases `of`. */
const recordOf = (stacks: PhaseStacks, of: Scope) => stacks.song.find((each) => sameScope(each.of, of));

/** The cue stacks of the list of `cell`. */
function listOf(stacks: PhaseStacks, cell: Cell): number[] {
  if ("Show" in cell) {
    const row = stacks.show.find((each) => each.label === cell.Show.label);
    return (cell.Show.hit ? row?.hit : row?.cue_stacks) ?? [];
  }
  const row = recordOf(stacks, cell.Song.of);
  return (cell.Song.hit ? row?.hit : row?.cue_stacks) ?? [];
}

/** The command of a press on the cue stack `stack` while `tool` is on. */
export function giveStack(tool: PhaseTool, stacks: PhaseStacks, stack: number): Command {
  const { cell } = tool;
  return tool.adds && listOf(stacks, cell).includes(stack) ? { RemovePhaseStack: { cell, stack } } : { PutPhaseStack: { cell, stack, alone: !tool.adds } };
}

/**
 * The tool with This song for one phase while `only`, else for each phase with the label. The phase is the one that the operator pressed, else the one at the Playhead, else the first of the label. A cell of the show file and the Whole song stay as they are.
 */
function narrowed(tool: PhaseTool, only: boolean, phases: Phase[], playhead: number): PhaseTool {
  if ("Show" in tool.cell) return tool;
  const { of, hit } = tool.cell.Song;
  const label = labelOf(of);
  if (label === undefined || only === (numberOf(of) !== undefined)) return tool;
  const here = phasesWith(phases, label).find((each) => each.start <= playhead && playhead < each.end);
  const scope: Scope = only ? { One: { label, number: tool.phase ?? here?.number ?? 1 } } : { Each: { label } };
  return { ...tool, cell: { Song: { of: scope, hit } }, adds: false };
}

/** The list of `cell` in words, for the status of the view. */
function cellText(cell: Cell): string {
  if ("Show" in cell) return `Show file, ${cell.Show.hit ? `Hit of ${cell.Show.label}` : cell.Show.label}`;
  const { of, hit } = cell.Song;
  if (of === "Whole") return "This song, Whole song";
  const phases = "Each" in of ? `each ${of.Each.label}` : `${of.One.label} ${of.One.number} only`;
  return `This song, ${hit ? `Hit of ${phases}` : phases}`;
}

/**
 * Phases: the cue stacks and the hit of each phase label, in the show file and in This song (SONG-SHOW). A press on a cell selects it, and it is a tool of Execute: then a press on a cue stack gives the cue stack to the cell.
 * The foot has its place always and is one line of buttons high, so a press on a cell moves nothing. A press on the cell again, or Escape, ends this. A layout with no view Phases ends it too, because nothing there shows the cell. Shift+O sets This song for one phase only, and O for each phase with the label.
 */
export function PhaseTable(props: { engine: Engine; mode: Signal<Mode | undefined>; shows: Accessor<boolean> }) {
  const [mode, setMode] = props.mode;
  /** Why the engine did not take the last press on a button of the foot. */
  const [reason, setReason] = createSignal("");
  const noSong = createUniqueId();
  const open = () => openSongOf(props.engine.picture());
  /** This song is off while no song is open. */
  const cellOff = (cell: Cell) => ("Song" in cell && open() === undefined ? { by: noSong } : undefined);
  const selected = (): PhaseTool | undefined => {
    const current = mode();
    return current?.tool === "phase" ? current : undefined;
  };
  createEffect(() => {
    if (selected() && !props.shows()) setMode(undefined);
  });
  createEffect(on(selected, () => setReason(""), { defer: true }));
  const stacks = (): PhaseStacks => props.engine.picture()?.phase_stacks ?? { show: [], song: [] };
  const phases = () => phasesIn(open()?.data);
  const nameOf = (stack: number) => props.engine.picture()?.cues.find((each) => each.stack === stack)?.name ?? "";
  const names = (cues: number[]) => cues.map(nameOf).join(", ");
  /** What This song has in one record. "Instead of the show file" also shows without a cue stack, because then the phase is dark. */
  const recordText = (record: PhaseStacks["song"][number], hit: boolean): string => {
    const says = hit ? record.hit?.length === 0 && NO_HIT : record.instead && INSTEAD;
    return [says, names((hit ? record.hit : record.cue_stacks) ?? [])].filter(Boolean).join(", ");
  };
  /** The text of a button of This song: the list for each phase with the label, then the list of each phase that has its own. */
  const thisSong = (label: Label | undefined, hit: boolean): string =>
    stacks()
      .song.filter((each) => labelOf(each.of) === label)
      .sort((a, b) => (numberOf(a.of) ?? 0) - (numberOf(b.of) ?? 0))
      .flatMap((each) => {
        const text = recordText(each, hit);
        if (!text) return [];
        const number = numberOf(each.of);
        return [number === undefined ? text : `${label} ${number} only: ${text}`];
      })
      .join("; ");

  const select = (cell: Cell, phase?: number) => setMode({ tool: "phase", cell, adds: false, phase });
  const only = (on: boolean) => {
    const tool = selected();
    if (tool) setMode(narrowed(tool, on, phases(), props.engine.picture()?.open_song.playhead ?? 0));
  };
  const key = (event: KeyboardEvent) => {
    if (!selected()) return;
    if (event.key === "Escape") return setMode(undefined);
    if (!isTyping(event.target) && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "o") only(event.shiftKey);
  };
  onMount(() => window.addEventListener("keydown", key));
  onCleanup(() => window.removeEventListener("keydown", key));

  /** The button of one cell: its name says the column and the row, and it shows the cue stacks. */
  const CellButton = (button: { name: string; text: string; cell: Cell }) => {
    const on = () => {
      const tool = selected();
      return tool !== undefined && placeOf(tool.cell) === placeOf(button.cell);
    };
    return <Button kind="toggle" says={button.name} label={button.text || "No cue stack"} state={on() ? "on" : "off"} {...offWith(cellOff(button.cell))} onPress={() => (on() ? setMode(undefined) : select(button.cell))} />;
  };

  /** What the operator can do with the selected cell. */
  const Tools = (tools: { tool: PhaseTool }) => {
    const song = () => ("Song" in tools.tool.cell ? tools.tool.cell.Song : undefined);
    const record = () => {
      const of = song()?.of;
      return of === undefined ? undefined : recordOf(stacks(), of);
    };
    const noHit = () => record()?.hit?.length === 0;
    const instead = () => record()?.instead === true;
    const send = async (command: Command) => setReason(commandError(await props.engine.command(command), "song") ?? "");
    return (
      <>
        <Show when={song() !== undefined && song()?.of !== "Whole"}>
          <Button kind="toggle" label="This phase only" state={numberOf(song()!.of) === undefined ? "off" : "on"} onPress={() => only(numberOf(song()!.of) === undefined)} />
        </Show>
        <Show when={song()?.hit === false}>
          <Button kind="toggle" label={INSTEAD} state={instead() ? "on" : "off"} onPress={() => void send({ SetInstead: { of: song()!.of, on: !instead() } })} />
        </Show>
        <Show when={song()?.hit === true}>
          <Button kind="toggle" label={NO_HIT} state={noHit() ? "on" : "off"} onPress={() => void send({ SetNoHit: { of: song()!.of, on: !noHit() } })} />
        </Show>
        <For each={listOf(stacks(), tools.tool.cell)}>
          {(stack) => <Button label={`Remove ${nameOf(stack)}`} onPress={() => void send({ RemovePhaseStack: { cell: tools.tool.cell, stack } })} />}
        </For>
      </>
    );
  };

  return (
    <View
      name="Phases"
      canvas
      refused={reason()}
      foot={
        <Stack>
          <Show when={open() === undefined}>
            <Note id={noSong}>{NO_SONG}</Note>
          </Show>
          <Show when={selected()} fallback={<Note>Press a cell to give it a cue stack.</Note>}>
            {(tool) => <Note role="status">{`${cellText(tool().cell)}. Press a cue stack in Execute.`}</Note>}
          </Show>
          <Row kind="line">
            <Show when={selected()}>{(tool) => <Tools tool={tool()} />}</Show>
          </Row>
        </Stack>
      }
    >
      <table class="phase-table">
        <thead>
          <tr>
            <th scope="col">Phase</th>
            <th scope="col">Show file</th>
            <th scope="col">This song</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Whole song</th>
            <td />
            <td>
              <CellButton name="This song, Whole song" text={thisSong(undefined, false)} cell={{ Song: { of: "Whole", hit: false } }} />
            </td>
          </tr>
          <For each={LABELS}>
            {(label) => (
              <>
                <tr>
                  <th scope="row">
                    {label}
                    <Index each={phasesWith(phases(), label)}>
                      {(phase) => <Button label={`${label} ${phase().number}`} onPress={() => select({ Song: { of: { Each: { label } }, hit: false } }, phase().number)} />}
                    </Index>
                  </th>
                  <td>
                    <CellButton name={`Show file, ${label}`} text={names(listOf(stacks(), { Show: { label, hit: false } }))} cell={{ Show: { label, hit: false } }} />
                  </td>
                  <td>
                    <CellButton name={`This song, ${label}`} text={thisSong(label, false)} cell={{ Song: { of: { Each: { label } }, hit: false } }} />
                  </td>
                </tr>
                <tr>
                  <th scope="row">Hit</th>
                  <td>
                    <CellButton name={`Show file, Hit of ${label}`} text={names(listOf(stacks(), { Show: { label, hit: true } }))} cell={{ Show: { label, hit: true } }} />
                  </td>
                  <td>
                    <CellButton name={`This song, Hit of ${label}`} text={thisSong(label, true)} cell={{ Song: { of: { Each: { label } }, hit: true } }} />
                  </td>
                </tr>
              </>
            )}
          </For>
        </tbody>
      </table>
    </View>
  );
}
