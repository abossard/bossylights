// The open song of Auto-DJ: its phases, the cue stacks that its rules select, and what plays now and next. A hand draws the place of a rule over its bars.
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show } from "solid-js";
import { createDrag } from "../fabric/drag";
import { createSongDesk } from "../fabric/song";
import { useInside } from "../fabric/store";
import { createAutoDj, type Plan } from "../fabric/today-auto-dj";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";
import { Button, named, Picker } from "../kit/index";
import { barsOf, drawn, say, type Place } from "../rules/place";
import { barAt } from "../song-time";
import { createCarried, type Taker } from "./carried";
import "./auto-dj.css";
import { counted } from "../counted.ts";

const percent = (bar: number, of: number) => `${(bar / of) * 100}%`;
export const spanStyle = (from: number, to: number, of: number) => ({ left: percent(from, of), width: percent(to - from, of) });
export const barCount = (bars: number) => counted(bars, "bar");
/** The place of a phase as a whole, for a press on it. */
export const wholeOf = ({ parts }: Plan, at: number) => drawn(parts, at, parts[at]!.from, at, parts[at]!.to);
const nameOfSong = ({ title, artist }: { title: string; artist: string }) => (artist ? `${title}, ${artist}` : title);
/** A rule, or the place for one. */
type Spot = { rule: number } | { place: Place; part: number };

export function AutoSong() {
  const desk = useInside();
  const auto = desk.part(createAutoDj);
  const song = desk.part(createSongDesk);
  const show = desk.part(createShow);
  const { takers } = desk.part(createCarried);
  const [width, setWidth] = createSignal(0);
  const [stroke, setStroke] = createSignal<{ place: Place; from: number; to: number }>();
  const [over, setOver] = createSignal<Spot>();
  let lane: HTMLElement | undefined;
  let root: HTMLElement | undefined;
  const measure = (element: HTMLElement) => { lane = element; const seen = new ResizeObserver(() => setWidth(element.clientWidth)); onMount(() => seen.observe(element)); onCleanup(() => seen.disconnect()); };
  const total = () => auto.shown()?.bars || 1;
  const barUnder = ({ clientX }: PointerEvent) => { const box = lane!.getBoundingClientRect(); return Math.max(0, Math.min(total() - 0.01, ((clientX - box.left) / box.width) * total())); };
  const under = ({ clientX, clientY }: PointerEvent, attribute: string) => document.elementsFromPoint(clientX, clientY).map((element) => element.closest(`[${attribute}]`)).find(Boolean)?.getAttribute(attribute) ?? undefined;

  const drag = createDrag(desk.guarded);
  onCleanup(drag.cancel);
  listenToEscape(drag.cancel, drag.isLifted);
  // What he draws belongs to this song and to these rules.
  // With songs and no open song, the first one shows.
  createEffect(() => { const first = song.list()[0]; if (first && !song.open()) song.openSong(first.place); });
  createEffect(on(() => `${auto.shown()?.row.hash} ${JSON.stringify(auto.rules())}`, () => { drag.cancel(); setStroke(undefined); }, { defer: true }));

  const seek = (event: PointerEvent) => {
    const plan = auto.shown();
    if (event.button !== 0 || !plan) return;
    event.preventDefault();
    let last = event;
    const jump = () => void auto.go(plan.row, barUnder(last));
    drag.start(event, { onMove: (now) => { last = now; jump(); }, onPress: jump, onDrop: () => {}, onCancel: () => {} });
  };
  /** A press on a phase or on a piece selects its rule. A drag over bars draws the place of a rule. */
  const draw = (event: PointerEvent) => {
    const plan = auto.shown();
    if (event.button !== 0 || !plan) return;
    event.preventDefault();
    const { parts } = plan;
    const [from, start, pressed] = [barUnder(event), auto.partAt(plan, barUnder(event)), under(event, "data-rule")];
    const strokeTo = (now: PointerEvent) => {
      let [to, end] = [barUnder(now), auto.partAt(plan, barUnder(now))];
      // A hand that goes to the end of a phase often goes a little over it. That is not the next phase yet.
      const border = end > start ? parts[start]!.to : parts[start]!.from;
      if (end !== start && Math.abs(to - border) < Math.max(1.2, (10 / width()) * total())) { to = end > start ? border - 0.01 : border; end = start; }
      const place = drawn(parts, start, from, end, to);
      return { place, ...barsOf(place, parts[end]!) };
    };
    drag.start(event, {
      onMove: (now) => setStroke(strokeTo(now)),
      onDrop: () => { const made = stroke(); setStroke(undefined); if (made) auto.pickPlace(made.place); },
      onPress: () => {
        if (pressed !== undefined) return auto.select(Number(pressed));
        auto.pickPlace(wholeOf(plan, start));
        // While the song stands, it goes to the place, so he sees its light.
        if (!auto.playing()) void auto.go(plan.row, parts[start]!.from);
      },
      onCancel: () => setStroke(undefined),
    });
  };

  const spotAt = (event: PointerEvent): Spot | undefined => {
    const plan = auto.shown();
    if (!plan || !root?.contains(document.elementFromPoint(event.clientX, event.clientY))) return undefined;
    const [rule, part] = [under(event, "data-rule"), under(event, "data-part")];
    return rule !== undefined ? { rule: Number(rule) } : part !== undefined ? { place: wholeOf(plan, Number(part)), part: Number(part) } : undefined;
  };
  const taker: Taker = {
    places: ["a phase of the song"],
    over: (event) => setOver(spotAt(event)),
    end: () => {
      const spot = over();
      setOver(undefined);
      return spot && ((what) => { if (!("stack" in what)) return; const rule = "rule" in spot ? spot.rule : auto.pickPlace(spot.place); auto.select(rule); void auto.addStack(rule, what.stack); });
    },
    isOpen: () => desk.isOpen("autoSong"),
  };
  onMount(() => { takers.add(taker); onCleanup(() => takers.delete(taker)); });

  // A number at the right end shows only when all of it has room.
  const ticks = createMemo(() => { const step = [8, 16, 32, 64].find((each) => (each / total()) * width() > 44) ?? 128; return Array.from({ length: Math.ceil(total() / step) }, (_, at) => at * step).filter((each) => (1 - each / total()) * width() > 30); });
  const at = () => Math.min(total(), auto.bar());
  const partNow = () => { const plan = auto.shown(); return plan ? auto.partAt(plan, auto.bar()) : -1; };
  /** The song that plays while he looks at another one. */
  const other = () => (auto.playing() ? song.other() : undefined);
  const colourOf = (stack: number | null | undefined) => song.colourOf(stack ?? undefined) ?? "transparent";
  const nameOf = (stack: number) => show.stackOf(stack)?.name ?? "";
  const ruleWords = (id: number) => { const rule = auto.ruleOf(id); return rule ? `Rule ${auto.numberOf(id)}: ${say(rule.place)}` : ""; };
  /** The cue of the open song at the Playhead. */
  const cue = () => song.pieces().find(({ cue: own, start, end }) => own !== undefined && start <= song.playhead() + 5 && song.playhead() + 5 < end);
  /** What the rules, or the song, play at the Playhead. */
  const fromSong = (): { big: string; small: string; stack?: number | undefined; hole?: true } => {
    const plan = auto.shown();
    const own = cue();
    const isOwn = plan?.note === "OwnShow";
    if (own) return { big: own.name, stack: own.stack, small: isOwn ? "The rules do not play in this song" : "A cue of this song" };
    if (isOwn && plan.empty.some(({ start, end }) => start <= auto.bar() && auto.bar() < end)) return { big: "Nothing plays", small: "This song has its own cues, and this bar has none", hole: true };
    if (isOwn) return { big: "Own cues", small: "The rules do not play in this song" };
    if (!auto.on()) return { big: "", small: "" };
    const piece = auto.piece();
    const away = other();
    if (!piece || piece.stack === null || piece.rule === null) return { big: "No rule here", small: away ? `Click this phase to make a rule. ${away.title} plays` : "Click this phase to make a rule", hole: true };
    return { big: nameOf(piece.stack), stack: piece.stack, small: ruleWords(piece.rule) };
  };
  /** The cue stacks that he started by hand, the newest one first. */
  const byHand = () => show.running();
  const now = () => {
    const [top, ...more] = byHand();
    const own = fromSong();
    if (!top) return { ...own, hand: undefined };
    const piece = auto.piece();
    const choice = auto.shown()?.note === "OwnShow" ? "the rules do not play in this song" : own.stack !== undefined ? `${own.big}${piece?.rule != null ? `, rule ${auto.numberOf(piece.rule)}` : ""}` : "no rule here";
    return { big: `By hand: ${nameOf(top.id)}${more.length ? ` and ${more.length} more` : ""}`, stack: top.id, small: auto.on() ? `Auto-DJ: ${choice}` : "", hole: undefined, hand: top };
  };
  /** What the engine says that the open song plays next: the next song, or cue stacks, with the rule that selects them. */
  const next = createMemo(() => {
    const coming = auto.shown() ? auto.auto()?.coming : undefined;
    if (!coming) return undefined;
    if ("NextSong" in coming) return { in: coming.NextSong.bars, title: auto.songBeside(1)?.title, stack: undefined, words: "" };
    const { bars, stacks, rule } = coming.Stacks;
    const names = stacks.map(nameOf);
    const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "No cue stack");
    return { in: bars, title: undefined, stack: stacks[0], words: rule === null ? list : `${list}, rule ${auto.numberOf(rule)}` };
  });

  const hint = ({ note, empty }: Plan) => {
    if (note === "OwnShow") return empty.length ? "Add cues on the Song screen to fill the empty bars" : "";
    return note === "NoPhases" ? "This song has no phases" : "Drag over the bars to make a rule";
  };
  const playsHere = () => auto.playing() && !song.other();
  return (
    <View name="Auto-DJ" reading="" tools={<div class="a-transport">
      <Picker kind="segments" label="Auto-DJ" options={named(["Off", "On"])} picked={auto.on() ? "On" : "Off"} onPick={(name) => void auto.setOn(name === "On")} />
      <span class="a-cut"><Button label={!auto.playing() ? "▶ Play" : other() ? `❚❚ Pause ${other()!.title}` : "❚❚ Pause"} title={other() ? `Pause ${other()!.title} (Space)` : "Space"} onPress={auto.play} /></span>
      <Show when={song.list().length > 0}>
        <span class="a-cut" title={song.open() ? nameOfSong(song.open()!) : undefined}><Picker kind="list" label="Song" options={named(song.list().map(nameOfSong))} picked={song.open() ? nameOfSong(song.open()!) : ""} onPick={(name) => { const row = song.list().find((each) => nameOfSong(each) === name); if (row) void auto.go(row, 0); }} /></span>
      </Show>
      <Show when={auto.shown()}>
        <b class="a-figure" title="Bar and beat">{song.placeText(song.playhead())}</b>
        <Show when={auto.shown()!.row.bpm}>{(bpm) => <b class="a-figure"><small>BPM</small>{Math.round(bpm())}</b>}</Show>
      </Show>
      <Show when={auto.shown() && !song.perform()}>
        <Button kind="toggle" state={song.speed() > 1 ? "on" : "off"} label="8× speed" title="8 times as fast, to test the rules" onPress={() => void song.setSpeed(song.speed() > 1 ? 1 : 8).then(desk.say)} />
      </Show>
    </div>}>
      <Show when={auto.shown()} fallback={<Show when={song.list().length === 0}><div class="a-first"><Button label="Add songs" off={song.noSelector()} onPress={() => song.select(false)} /><p class="a-none">No song yet</p></div></Show>}>
        {(plan) => (
          <div class="a-song" ref={(element) => { root = element; }}>
            <div class="a-ruler" ref={measure} onPointerDown={seek} title="Click to jump"><For each={ticks()}>{(each) => <span style={{ left: percent(each, total()) }}>{each + 1}</span>}</For></div>
            <div class="a-lanes" onPointerDown={draw}>
              <div class="a-phases">
                <Index each={plan().parts}>{(part, index) => (
                  <div class="a-phase" data-phase={part().is ?? undefined} data-part={index} data-on={partNow() === index ? "" : undefined} data-over={(over() as { part?: number } | undefined)?.part === index ? "" : undefined} style={spanStyle(part().from, part().to, total())} title={`${part().is ?? "No phase"}, ${barCount(part().to - part().from)}. Click for its rule, or drag over bars`}><s /><b>{part().is ?? ""}</b></div>
                )}</Index>
              </div>
              <div class="a-pieces">
                <Show when={plan().note !== "OwnShow"} fallback={<>
                  <div class="a-piece" data-own="" style={spanStyle(0, total(), total())} title="The rules do not play in this song"><s /><span>Own cues</span></div>
                  <For each={plan().empty}>{({ start, end }) => <div class="a-piece" data-hole="" style={spanStyle(start, end, total())} title="Nothing plays here. Add a cue on the Song screen"><s /><span>Empty</span></div>}</For>
                </>}>
                  <Index each={plan().pieces}>{(piece) => (
                    <Show when={piece().rule} fallback={<div class="a-piece" data-hole="" data-part={piece().phase} style={spanStyle(piece().start_bar, piece().end_bar, total())} title="No rule here. Click to make a rule"><s /><span>No rule</span></div>}>
                      <div class="a-piece" data-rule={piece().rule} data-part={piece().phase} data-sel={piece().rule === auto.selected() ? "" : undefined} data-off={auto.on() ? undefined : ""} data-over={(over() as { rule?: number } | undefined)?.rule === piece().rule ? "" : undefined} style={{ ...spanStyle(piece().start_bar, piece().end_bar, total()), "--ink-of": colourOf(piece().stack) }} title={`Rule ${auto.numberOf(piece().rule!)}: ${nameOf(piece().stack!)}, ${barCount(piece().end_bar - piece().start_bar)}`}><s /><em>{auto.numberOf(piece().rule!)}</em><span>{nameOf(piece().stack!)}</span></div>
                    </Show>
                  )}</Index>
                </Show>
              </div>
              <Show when={stroke()}>{(made) => <><i class="a-drawn" style={spanStyle(made().from, made().to, total())} /><em class="a-tip" style={{ left: `${Math.min((made().from / total()) * 100, 55)}%` }}>{say(made().place)}</em></>}</Show>
              <i class="a-head" style={{ left: percent(at(), total()) }} />
            </div>
            <div class="a-cues">
              <For each={song.pieces().filter((piece) => piece.cue !== undefined)}>{(piece) => <i style={spanStyle(barAt(plan(), piece.start), barAt(plan(), piece.end), total())} title={`Cue of this song: ${piece.name}`} />}</For>
            </div>
            <div class="a-now">
              <div class="a-what" data-hole={now().hole ? "" : undefined} data-hand={now().hand ? "" : undefined}>
                <Show when={now().big}>
                  <span class="a-lamp" style={{ "--ink-of": colourOf(now().stack) }} />
                  <span><b><small>{playsHere() ? "Now" : "Here"}</small>{now().big}</b><i>{now().small}</i></span>
                </Show>
                <Show when={now().hand}>{(top) => <Button label={`Stop ${nameOf(top().id)}`} title="Then Auto-DJ selects the cue stacks again" onPress={() => void show.stop(top().id)} />}</Show>
              </div>
              <div class="a-notes">
                <Show when={!now().hand}><span>{hint(plan())}</span></Show>
                <Show when={other()}>{(plays) => <>
                  <Button label={`Playing: ${plays().title}`} title="Show the song that plays" onPress={() => song.openSong(plays().place)} />
                  <Button label="Play this song" title="This song plays now, from the bar that shows" onPress={() => void auto.go(plan().row, auto.bar(), true)} />
                </>}</Show>
              </div>
              <Show when={next()}>{(coming) => (
                <div class="a-next">
                  <small>In {counted(coming().in!, "bar")}:</small>
                  <b><Show when={coming().title === undefined} fallback={coming().title}><span class="a-lamp" style={{ "--ink-of": colourOf(coming().stack) }} />{coming().words}</Show></b>
                </div>
              )}</Show>
            </div>
          </div>
        )}
      </Show>
    </View>
  );
}

/** Escape ends a drag with no change. */
export function listenToEscape(cancel: () => void, isLifted: () => boolean) {
  const escape = (event: KeyboardEvent) => { if (event.key !== "Escape" || !isLifted()) return; event.preventDefault(); event.stopPropagation(); cancel(); };
  window.addEventListener("keydown", escape, true);
  onCleanup(() => window.removeEventListener("keydown", escape, true));
}
