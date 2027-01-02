// What the open cue does: a block for each kind with its lines. A line has a picture, what it sets, and whom.
import { createMemo, For, Match, Show, Switch, untrack } from "solid-js";
import { createCueLines, KINDS, ofValue, refsOf, releaseOf, type Contained, type Entry, type Kind, type Line } from "../fabric/cue-lines";
import type { Fx } from "../fabric/fx";
import { Rows } from "../fabric/Rows";
import { useFabric, useInside } from "../fabric/store";
import { createPalettes } from "../fabric/today-cues";
import { createShow } from "../fabric/today-show";
import { useDoes } from "./Running";
import { createFx } from "../fabric/today-fx";
import type { Control, PercentColour, Taker } from "../fabric/things";
import { wordsOf } from "../fabric/value-words";
import { HiddenSelected, named, Picker } from "../kit/index";
import { FxFilm } from "./FxFilm";
import { counted } from "../counted.ts";

type Value = Extract<Line["is"], { Value: unknown }>["Value"];
const percent = ({ red, green, blue }: PercentColour) => `rgb(${red}% ${green}% ${blue}%)`;
/** With more places than this, a line says how many it has. */
const NAMED = 3;

const ADVANCE: Record<Contained["advance"], string> = { AsCues: "As the cues say", Automatic: "Automatic", Go: "Go" };
const ORDER: Record<Contained["order"], string> = { Loop: "Loop", OneTime: "Once", PingPong: "Ping-pong", Random: "Random" };

/** 1 value in words. `control`: how the fixtures of the line have it. */
function wordsFor(what: Value["what"], control: Control | undefined): string {
  if ("Release" in what) return "Release";
  if ("Position" in what) return `Pan ${Math.round(what.Position.Angles.pan)}°, tilt ${Math.round(what.Position.Angles.tilt)}°`;
  if ("Amount" in what && what.Amount.of === "Intensity") return `${Math.round(what.Amount.at)}%`;
  if ("Raw" in what) return `Channel ${what.Raw.channel}: ${what.Raw.value}`;
  return control ? wordsOf(control, what as unknown as NonNullable<Control["now"]>) : "";
}

/** The fixtures and the groups of a line in words. */
function useWho() {
  const { named } = useFabric();
  return (places: Line["on"] | readonly Taker[]) => {
    const refs = refsOf(places as Line["on"]);
    const head = (places as readonly { part?: number; parts?: readonly number[] }[]).some(({ part, parts }) => (part ?? parts) !== undefined) ? ", a part" : "";
    if (refs.length <= NAMED) return `${named(refs)}${head}`;
    const count = (kind: "Group" | "Fixture", word: string) => { const n = refs.filter((ref) => ref.kind === kind).length; return n === 0 ? [] : [counted(n, word)]; };
    return [...count("Group", "group"), ...count("Fixture", "fixture")].join(", ") + head;
  };
}

/** What a line says that it sets. The search reads the same words. `control`: how the fixtures of the line have a value. */
function useWords() {
  const { part } = useFabric();
  const show = part(createShow);
  const { wordsOf, stored } = part(createFx);
  /** The palette of the patch that a value links. */
  const linked = ({ what }: Value) => ("PatchPalette" in what ? part(createPalettes).of(what.PatchPalette.kind)[what.PatchPalette.number - 1] : undefined);
  const value = (is: Value, control: Control | undefined) => {
    const { what, to, palette, colour } = is;
    if ((palette ?? colour) !== undefined) return (palette ?? colour)!;
    if ("PatchPalette" in what) return linked(is)?.name ?? "Palette";
    if ("Palette" in what) return part(createPalettes).of("Beam").find(({ id }) => id === what.Palette)?.name ?? "Palette";
    const [from, end] = [wordsFor(what, control), to && wordsFor(to, control)];
    return end && end !== from ? `${from} to ${end}` : from;
  };
  const fxIn = (is: Line["is"]) => {
    if (!("Fx" in is) || typeof is.Fx.fx !== "object") return undefined;
    const now = is.Fx.fx;
    return "Own" in now ? (now.Own as Fx) : stored().find(({ id }) => id === now.Stored)?.fx;
  };
  const fx = (is: Line["is"]) => wordsOf("Fx" in is ? is.Fx.fx : "Off");
  /** A gobo or another control has its name only with its fixtures. The search finds such a line by what it sets. */
  const of = (entry: Entry) => entry.kind === "Cue stacks" ? show.stackOf(entry.contained.stack)?.name ?? ""
    : "Fx" in entry.is ? fx(entry.is) : value(entry.is.Value, undefined) || JSON.stringify(entry.is.Value.what);
  return { linked, value, fxIn, fx, of };
}

/** The entry of 1 line, its picture and its words. */
function ValueLine(props: { line: Line & { id: string }; is: Value; row: (picture: unknown, words: () => string, who: () => string) => unknown }) {
  const { watch, part } = useFabric();
  const who = useWho();
  const says = useWords();
  const linked = () => says.linked(props.is);
  const colour = () => {
    const { palette, what } = props.is;
    if ("PatchPalette" in what) return what.PatchPalette.kind === "Colour" ? linked()?.colour : undefined;
    const own = palette === undefined || (props.line.kind !== "Colour" && props.line.kind !== "Position") ? undefined : part(createPalettes).of(props.line.kind).find(({ name }) => name === palette)?.colour;
    return own ?? ("Colour" in what ? percent(what.Colour) : undefined);
  };
  /** Only a value with a name of its own needs the fixtures: a gobo, a control, a position. */
  const answer = watch(() => { const { what } = props.is; const plain = "Colour" in what || "Raw" in what || "Palette" in what || "PatchPalette" in what || ("Amount" in what && what.Amount.of === "Intensity"); return plain ? undefined : { choices: refsOf(props.line.on) }; });
  const control = () => { const now = answer(); return now && "Choices" in now ? now.Choices.controls.find(({ of }) => JSON.stringify(of) === JSON.stringify(ofValue(props.is.what))) : undefined; };
  const words = () => says.value(props.is, control());
  const dot = () => {
    const { what } = props.is;
    const travel = control()?.travel;
    return "Position" in what && travel ? { "--x": `${(what.Position.Angles.pan * 100) / (travel.pan || 1)}%`, "--y": `${100 - (what.Position.Angles.tilt * 100) / (travel.tilt || 1)}%` } : {};
  };
  const level = () => { const { what } = props.is; return "Amount" in what ? { "--level": `${what.Amount.at}%` } : {}; };
  return props.row(<i class="c-look" data-kind={props.line.kind} style={{ "--own": colour(), ...level(), ...dot() }} />, words, () => who(props.line.on)) as never;
}

function FxLine(props: { line: Line & { id: string }; row: (picture: unknown, words: () => string, who: () => string) => unknown }) {
  const who = useWho();
  const says = useWords();
  const fx = () => says.fxIn(props.line.is);
  const words = () => says.fx(props.line.is);
  const picture = <Show when={fx()} fallback={<i class="c-look" data-kind="StopFx" />}>{(now) => <span class="c-look" data-fx><FxFilm layers={now().layers} /></span>}</Show>;
  return props.row(picture, words, () => who(props.line.on)) as never;
}

export function EntryLine(props: { id: string }) {
  const { part, frame } = useInside();
  const lines = part(createCueLines);
  const show = part(createShow);
  const doesOf = useDoes();
  const entry = createMemo<Entry>((was) => lines.byId().get(props.id) ?? was, untrack(() => lines.byId().get(props.id)!));
  /** The cue from which the line comes, when it is not of the open cue. */
  const from = () => (entry() as Partial<Line>).from;
  const releases = () => entry().kind !== "Cue stacks" && releaseOf(entry() as Line) !== undefined;
  const row = (picture: unknown, words: () => string, who: () => string) => {
    const source = () => (from() === undefined ? "" : `From Cue ${lines.numberOf(from()!) ?? ""}`);
    return (
      <div class="c-entry">
        <button type="button" role="option" class="c-line" data-enter data-line={props.id} data-over={lines.aimed()?.line === props.id ? "" : undefined} aria-selected={from() === undefined && lines.isMarked(entry())} tabindex={-1} title={[words(), who(), source()].filter(Boolean).join(", ")}
          onFocus={() => { if (from() === undefined && frame.how() === "row") lines.press(props.id, "row"); }}
          onClick={(event) => (from() === undefined ? lines.press(props.id, event.shiftKey ? "row" : event.metaKey ? "more" : "only") : lines.openEarlier(from()!))}>
          {picture as never}<span><b>{words()}</b><small>{[who(), source()].filter(Boolean).join(" · ")}</small></span>
        </button>
        {/* A line of the cue itself has it while it is selected, and it releases each selected line. */}
        <Show when={releases() && (from() !== undefined || lines.isMarked(entry()))}>
          <button type="button" class="c-release" aria-label={`Release ${words()}, ${who()}`} onClick={() => void lines.release(from() === undefined ? (lines.marked().filter((each) => each.kind !== "Cue stacks") as Line[]) : [entry() as Line])}>Release</button>
        </Show>
      </div>
    );
  };
  return (
    <Switch>
      <Match when={entry().kind === "Cue stacks" && (entry() as Extract<Entry, { kind: "Cue stacks" }>)}>{(stack) => {
        const of = () => show.stackOf(stack().contained.stack);
        const goes = () => { const cues = of()?.cues ?? 0; return [doesOf(stack().contained.stack).words, cues > 1 && counted(cues, "cue")].filter(Boolean).join(" · "); };
        const how = (label: string, words: Readonly<Record<string, string>>, picked: string, set: (value: string) => void) => (
          <Picker kind="list" label={label} options={named(Object.values(words))} picked={words[picked]!} onPick={(word) => set(Object.keys(words).find((key) => words[key] === word)!)} />
        );
        return (<div>
          {row(<i class="c-look" data-kind="Cue stacks" />, () => of()?.name ?? "", goes)}
          <Show when={lines.isMarked(entry())}>
            <div class="c-how">
              {how("Advance", ADVANCE, stack().contained.advance, (advance) => void lines.setHow(stack().contained.stack, { advance: advance as Contained["advance"] }))}
              {how("Order", ORDER, stack().contained.order, (order) => void lines.setHow(stack().contained.stack, { order: order as Contained["order"] }))}
            </div>
          </Show>
        </div>);
      }}</Match>
      <Match when={"is" in entry() && "Value" in (entry() as Line).is}><ValueLine line={entry() as Line & { id: string }} is={(entry() as Line & { is: { Value: Value } }).is.Value} row={row} /></Match>
      <Match when={"is" in entry()}><FxLine line={entry() as Line & { id: string }} row={row} /></Match>
    </Switch>
  );
}

export function CueContents() {
  const { part } = useFabric();
  const lines = part(createCueLines);
  const who = useWho();
  const says = useWords();
  const doesOf = useDoes();
  /** The search hides rows here: a row that shows stays as it was made. */
  const found = createMemo(() => {
    const sought = lines.query().toLowerCase();
    if (!sought) return lines.entries();
    return lines.entries().filter((entry) => `${KINDS[entry.kind]} ${says.of(entry)} ${entry.kind === "Cue stacks" ? doesOf(entry.contained.stack).words : who(entry.on)}`.toLowerCase().includes(sought));
  });
  const showMarked = () => {
    const kinds = new Set(lines.entries().filter(lines.isMarked).map(({ kind }) => kind));
    lines.setQuery("");
    for (const kind of kinds) if (!lines.isOpen(kind)) lines.toggle(kind);
  };
  const earlier = createMemo(() => {
    const sought = lines.query().toLowerCase();
    return lines.earlier().filter((line) => !sought || `${KINDS[line.kind]} ${says.of({ ...line })} ${who(line.on)}`.toLowerCase().includes(sought));
  });
  const earlierIds = createMemo(() => earlier().map(({ id }) => id), [], { equals: (was, now) => was.join() === now.join() });
  const Block = (props: { kind: Kind }) => {
    const own = createMemo(() => found().filter((entry) => entry.kind === props.kind));
    const ids = createMemo(() => own().map(({ id }) => id), [], { equals: (was, now) => was.join() === now.join() });
    const count = () => own().reduce((sum, entry) => sum + (entry.kind === "Cue stacks" ? 1 : entry.on.length), 0);
    /** The first selected line. A long list keeps its row, so it can scroll to it. */
    const kept = createMemo(() => own().find(lines.isMarked)?.id);
    return (
      <div class="c-kind" role="group" aria-label={KINDS[props.kind]}>
        <Show when={lines.isLong()} fallback={<h4>{KINDS[props.kind]}</h4>}>
          <button type="button" role="option" aria-selected={false} tabindex={-1} class="c-block" data-enter aria-expanded={lines.isOpen(props.kind)} onClick={() => lines.toggle(props.kind)}><b>{KINDS[props.kind]}</b><span>{count()}</span></button>
        </Show>
        <Show when={lines.isOpen(props.kind)}><Rows of={ids()} as="div" keep={kept()}>{(id) => <EntryLine id={id} />}</Rows></Show>
      </div>
    );
  };
  return (
    <div class="c-what">
      <Show when={lines.only()}>{(to) => <p class="c-only">{lines.entries().length + lines.earlier().length === 0 ? "No values for" : "Only for"} {who([...to()])}</p>}</Show>
      <Show when={lines.isLong()}>
        <input type="search" class="c-search" placeholder="Search" aria-label="Search the cue" value={lines.query()} onInput={(event) => lines.setQuery(event.currentTarget.value)} />
      </Show>
      <HiddenSelected search={lines.query()} selected={lines.entries().filter(lines.isMarked).map(({ id }) => id)} shows={(id) => found().some((entry) => entry.id === id)} onClear={showMarked} />
      <For each={(Object.keys(KINDS) as Kind[]).filter((kind) => found().some((entry) => entry.kind === kind))}>{(kind) => <Block kind={kind} />}</For>
      <Show when={earlier().length > 0}>
        <div class="c-kind c-earlier" role="group" aria-label="From earlier cues">
          <Show when={lines.isManyEarlier()}>
            <button type="button" role="option" aria-selected={false} tabindex={-1} class="c-block" data-enter aria-expanded={lines.showsEarlier()} onClick={() => lines.toggle("Earlier")}><b>From earlier cues</b><span>{earlier().reduce((sum, line) => sum + line.on.length, 0)}</span></button>
          </Show>
          <Show when={lines.showsEarlier()}><Rows of={earlierIds()} as="div">{(id) => <EntryLine id={id} />}</Rows></Show>
        </div>
      </Show>
      <Show when={lines.missing().length > 0 && lines.missing()}>{(to) => <button type="button" role="option" aria-selected={false} tabindex={-1} class="c-add" data-enter onClick={() => void lines.add()}>+ Add {who(to())}</button>}</Show>
      <Show when={lines.entries().length + lines.earlier().length === 0 && !lines.only()}><p class="c-none">No values · Select fixtures or a group</p></Show>
    </div>
  );
}
