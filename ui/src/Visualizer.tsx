import { createEffect, createMemo, createSignal, createUniqueId, For, on, onCleanup, Show, untrack, type Accessor } from "solid-js";
import { createForeground, type Engine } from "./engine";
import type { Body, Patched, PlaceAct, RoomEdit, RoomPicture, StripAct } from "./engine-api";
import type { Draws } from "./layouts";
import type { FixtureLight } from "./lights";
import { NO_ROOM } from "./picture";
import { commandError } from "./refusals";
import { program, UNSELECTED } from "./selection";
import type { Hit } from "./stage-3d";
import { estimatedIn, rateOf, rateText, type DrawRate } from "./stage-rows";
import { angleFault, angleIn, angleText, askedAct, askedFault, askedText, ASKS, AXES, columnsFault, coordinateFault, distanceFault, edited, hazeFault, hazeIn, hazeText, lengthIn, lengthText, measureText, ROOM_SIDES, roomHeightFault, rowSpacingFault, segmentLengthFault, segmentLengthIn, segmentLengthText, segmentsFault, shifted, stripLengthFault, thingLengthFault } from "./stage-text";
import { type HandAct, type Picture3D, Visualizer3D } from "./Visualizer3D";
import { createFullScreen, openOwnWindow, type Turn } from "./visualizer-window";
import { type Asked, Button, Field, type HandEvent, handKey, handStep, LivePicture, LivePictures, Note, offWith, Row, Stack, View, WATCHING, type RoomAxis, type RoomPart, samePart } from "./kit/index";

/** The time over which the view counts its draws, in ms. */
const SPAN_MS = 1000;
const NO_POINTS = [] as const;
const NO_DRAW: DrawRate = { frames_per_second: 0, frame_time: 0 };

/**
 * Counts the draws of the Visualizer while it shows: `drew` hears the time of each one in ms, and `rate` is that of the last second.
 * While the session log is on, the engine gets each rate, and it gets `null` when the view does not show.
 */
function createDrawRate(engine: Engine, draws: Accessor<Draws>, shows: Accessor<boolean>): { rate: Accessor<DrawRate>; drew: (time: number) => void } {
  const [rate, setRate] = createSignal({ draws: untrack(draws), ...NO_DRAW });
  let times: number[] = [];
  createEffect(() => {
    if (!shows()) return;
    let from = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      setRate((before) => ({ ...before, ...rateOf(times, now - from, before) }));
      [times, from] = [[], now];
    }, SPAN_MS);
    onCleanup(() => {
      clearInterval(timer);
      times = [];
      setRate((before) => ({ ...before, ...rateOf([], SPAN_MS, before) }));
    });
  });
  // The numbers of 2D say nothing about 3D.
  createEffect(on(draws, (now) => {
    times = [];
    setRate({ draws: now, ...NO_DRAW });
  }));
  const logs = createMemo(() => shows() && engine.ready() && (engine.picture()?.session_log.choice ?? "Off") !== "Off");
  createEffect(() => {
    if (!logs()) return;
    createEffect(() => void engine.visualizerDrew(rate()));
    onCleanup(() => void engine.visualizerDrew(null));
  });
  return { rate, drew: (time) => times.push(time) };
}

/** What the two pictures of the rig need. `drew` hears the time of each draw in ms. */
interface PictureProps {
  room: Accessor<RoomPicture>;
  lights: Accessor<ReadonlyMap<number, FixtureLight>>;
  shows: Accessor<boolean>;
  drew: (time: number) => void;
}

/** The rig in 2D: a disc or lines of pixels for each fixture. */
function Visualizer2D(props: PictureProps & { patch: Accessor<readonly Patched[]> }) {
  const names = createMemo(() => new Map(props.patch().map(({ fixture, name }) => [fixture, name])));
  const [lights, setLights] = createSignal<ReadonlyMap<number, FixtureLight>>(new Map());
  /** Puts the light on the pictures after the page has its new values, so the time is that of the draw alone. */
  const draw = () => {
    if (!untrack(props.shows)) return;
    const from = performance.now();
    setLights(() => untrack(props.lights));
    props.drew(performance.now() - from);
  };
  createEffect(on([props.lights, props.shows], () => queueMicrotask(draw)));
  return (
    <For each={props.room().rows.map(({ group }) => group)}>
      {(group) => (
        <Stack title={group ?? "No group"}>
          <LivePictures label={group ?? "No group"}>
            <For each={props.room().rows.find((row) => row.group === group)?.fixtures}>
              {(fixture) => <Show when={lights().get(fixture)}>{(light) => <LivePicture pixels={light().pixels} columns={light().columns} fixture={names().get(fixture) ?? ""} named={light().percent === undefined} />}</Show>}
            </For>
          </LivePictures>
        </Stack>
      )}
    </For>
  );
}

/**
 * The view Visualizer: each patched fixture with its light at the output, in 2D in rows by group and in 3D at its place in the room (VISUALIZER-LIVE). `draws` says if the layout has it in 2D or in 3D.
 * It draws only while it shows and while `turn` is drawing. `own` says that this is the own window of the Visualizer, and not the desk. A fixture that gives no light is dark, and in 2D its name stands beside it.
 */
export function Visualizer(props: { engine: Engine; shows: Accessor<boolean>; draws: Accessor<Draws>; turn: Accessor<Turn>; own?: boolean; lights: Accessor<ReadonlyMap<number, FixtureLight>>; bodies: Accessor<readonly Body[]> }) {
  const foreground = createForeground();
  const shows = createMemo(() => foreground() && props.shows() && props.turn() === "drawing");
  /** A layout without the view says nothing about it, so the picture stays for the next layout that has it. */
  const draws = createMemo<Draws>((was) => (props.shows() ? props.draws() : was), "2D");
  const { rate, drew } = createDrawRate(props.engine, draws, shows);
  const patch = createMemo(() => props.engine.picture()?.patch ?? []);
  const room = createMemo(() => props.engine.picture()?.room ?? NO_ROOM);
  const size = createMemo(() => room().size);
  const picture = { room, shows, drew, lights: () => props.lights() };
  /** The fixtures with the estimate, as a sentence. In 2D a strobe is steady, so its flash is no estimate there. */
  const estimates = createMemo(() =>
    (draws() === "3D" ? (["Travel", "Flash"] as const) : (["Travel"] as const)).flatMap((estimate) => {
      const names = estimatedIn(estimate, props.bodies(), patch());
      return names.length > 0 ? [` ${estimate}: ${names.join(", ")}.`] : [];
    }),
  );
  const [hand, setHand] = createSignal(WATCHING);
  const [reason, setReason] = createSignal("");
  /** The desk waits for an axis or a value. */
  const asked = createMemo((): Asked | undefined => {
    const now = hand();
    return now.is === "asking" ? now : undefined;
  });
  let picture3D: Picture3D | undefined;
  const move = (event: HandEvent) => {
    setReason("");
    setHand((now) => handStep(now, event));
  };
  const selected = createMemo(() => props.engine.picture()?.programmer.fixtures ?? [], undefined, { equals: (was, now) => was.join() === now.join() });
  /** Edit room ends when the 3D picture goes, also to its own window, or the engine is lost. Another show makes a new view. An act that the hand did not send goes to no other fixture. */
  const edits = createMemo(() => props.shows() && draws() === "3D" && props.engine.ready() && props.turn() === "drawing");
  /** Whether the computer gives the 3D. */
  const [works, setWorks] = createSignal(true);
  let view: HTMLElement | undefined;
  /** The own window takes the full page, so its messages show too, and it stays in full screen while it connects again. On the desk full screen ends with the 3D picture, also when the computer takes the 3D away: else its button is gone and it covers Blackout. */
  const screen = createFullScreen(() => (props.own ? document.documentElement : view), () => props.own === true || (edits() && works()));
  const ends = (event: HandEvent) => () => {
    picture3D?.stop();
    move(event);
  };
  createEffect(on(edits, ends("gone"), { defer: true }));
  createEffect(on(selected, ends("selection"), { defer: true }));

  /** The wall, booth or side that is selected. */
  const marked = createMemo((): RoomPart | undefined => {
    const now = hand();
    return now.is === "watching" ? undefined : now.marked;
  }, undefined, { equals: samePart });
  const markedThing = createMemo(() => {
    const now = marked();
    return now && "thing" in now ? now.thing : undefined;
  });
  const measured = createMemo(() => {
    const now = hand();
    return now.is === "measuring" ? now.points : undefined;
  });

  /** The act of a drag that is not dropped. */
  const [dragged, setDragged] = createSignal<HandAct>();
  /** The room as the hand sent it, until the engine shows it or refuses it. */
  const [sent, setSent] = createSignal<RoomPicture>();
  /** The numbers of the walls and booths from before a press on Add, until the new one is there. */
  const [before, setBefore] = createSignal<readonly number[]>();
  createEffect(on(room, ({ things }) => {
    setSent(undefined);
    const [known, mark] = [before(), markedThing()];
    // A wall or booth that is gone, also by another window, is selected no more.
    if (mark !== undefined && !things.some(({ thing }) => thing === mark)) setHand((now) => handStep(now, { mark: { thing: mark } }));
    const added = known && things.find(({ thing }) => !known.includes(thing));
    if (!added) return;
    setBefore(undefined);
    if (markedThing() !== added.thing) move({ mark: { thing: added.thing } });
  }, { defer: true }));
  const placed = (act: PlaceAct): RoomPicture => ({ ...room(), places: room().places.map((each) => ({ ...each, ...(selected().includes(each.fixture) ? shifted(each, act) : undefined) })) });
  /** Only the engine knows the form of a strip after an act. */
  const previewOf = (act: HandAct | { Strip: StripAct }) => ("Place" in act ? placed(act.Place) : "Strip" in act ? room() : edited(room(), act.EditRoom));
  /** The room with the selected things where the hand has them now. */
  const shown = createMemo<RoomPicture>(() => {
    const now = asked();
    const asks = now && askedAct(now);
    const act = dragged() ?? (asks && { Place: asks });
    return act ? previewOf(act) : (sent() ?? room());
  });
  const send = async (act: HandAct | { Strip: StripAct }) => {
    setReason("");
    setSent(previewOf(act));
    const why = "EditRoom" in act ? (commandError(await props.engine.command(act)) ?? "") : await program(props.engine, act);
    setReason(why);
    if (why === "") return;
    setSent(undefined);
    setBefore(undefined);
  };
  const place = (act: PlaceAct) => send({ Place: act });
  const shapeStrip = (act: StripAct) => send({ Strip: act });
  const edit = (change: RoomEdit) => send({ EditRoom: change });
  const drop = () => {
    const act = dragged();
    setDragged(undefined);
    if (act === undefined) return;
    move("sent");
    void send(act);
  };
  /** What a press in the picture means: a point of Measure, a fixture, or in Edit room a wall, a booth or a side. */
  const press = (on: Hit["on"] | undefined, point: Hit["point"] | undefined) => {
    if (measured()) {
      if (point) move({ point });
    } else if (on && "fixture" in on) void props.engine.select({ Fixture: on });
    else if (on && hand().is === "ready") move({ mark: on });
  };
  /** Measure drags only the eye. While the desk asks for a value, a drag moves only fixtures. */
  const drags = () => {
    const now = hand();
    if (now.is === "ready") return { act: "place", axis: undefined, marked: now.marked } as const;
    return now.is === "asking" ? { act: now.act, axis: now.axis, marked: undefined } : undefined;
  };
  /** What the desk waits for, or the distance of Measure. */
  const says = () => {
    const [now, points] = [asked(), measured()];
    return now ? askedText(now) : points && measureText(points);
  };
  const enter = (now: Asked) => {
    const act = askedAct(now);
    if (act === undefined) {
      setReason(askedFault(now) ?? "");
      return;
    }
    move("sent");
    void place(act);
  };
  const ask = (act: Asked["act"]) => {
    move({ ask: act });
    picture3D?.focus();
  };
  /** The keys of the picture. A key that means something here goes to no other view. */
  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const [now, event] = [asked(), handKey(hand(), e.key)];
    if (e.key === "Enter" && now) enter(now);
    else if (event !== undefined && typeof event === "object" && "ask" in event && selected().length === 0) setReason(UNSELECTED);
    else if (event !== undefined) move(event);
    else if (e.key.toLowerCase() === "f") picture3D?.frame();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const why = createUniqueId();
  const off = () => offWith(selected().length === 0 ? { by: why } : undefined);
  /** The one value of `values` as a text, or an empty one while they are not equal. */
  const commonOf = (values: readonly number[], says: (value: number) => string) => {
    const [value, ...others] = new Set(values);
    return value === undefined || others.length > 0 ? "" : says(value);
  };
  /** The value of all selected fixtures as a text, or an empty one while they have more than one. */
  const valueOf = (of: "at" | "turn", axis: RoomAxis, says: (value: number) => string) => {
    const among = new Set(selected());
    return commonOf(room().places.flatMap((each) => (among.has(each.fixture) ? [each[of][AXES.indexOf(axis)] ?? 0] : [])), says);
  };
  const PlaceField = (field: { of: "at" | "turn"; axis: RoomAxis; label: string }) => {
    const [fault, reads, says] = field.of === "at" ? [coordinateFault, lengthIn, lengthText] : [angleFault, angleIn, angleText];
    const value = createMemo(() => valueOf(field.of, field.axis, says));
    const send = (text: string) => {
      const to = reads(text);
      if (to !== undefined) void place(field.of === "at" ? { To: { axis: field.axis, mm: to } } : { AngleTo: { axis: field.axis, angle: to } });
    };
    return <Field kind="text" label={field.label} value={value()} placeholder={selected().length > 1 ? "Various" : ""} refuse={fault} reads={(text) => says(reads(text) ?? 0)} {...off()} onText={send} />;
  };
  /** The forms of the selected strips and panels. */
  const shapes = createMemo(() => room().shapes.filter(({ fixture }) => selected().includes(fixture)));
  const LENGTH = { says: lengthText, reads: lengthIn };
  type Form = RoomPicture["shapes"][number];
  /** A field of the form of the selected strips and panels: its text is a length or a number. */
  const StripField = (field: { label: string; of: (form: Form) => number; says: (value: number) => string; reads: (text: string) => number | undefined; fault: (text: string) => string | undefined; act: (to: number) => StripAct }) => {
    const value = createMemo(() => commonOf(shapes().map(field.of), field.says));
    const send = (text: string) => {
      const to = field.reads(text);
      if (to !== undefined) void shapeStrip(field.act(to));
    };
    return <Field kind="text" label={field.label} value={value()} placeholder={shapes().length > 1 ? "Various" : ""} refuse={field.fault} reads={(text) => field.says(field.reads(text) ?? 0)} onText={send} />;
  };
  /** It is on when all selected strips and panels have it on, and a press gives all of them the other one. */
  const StripToggle = (button: { label: string; of: (form: Form) => boolean; act: (on: boolean) => StripAct }) => {
    const on = createMemo(() => shapes().every(button.of));
    return <Button kind="toggle" label={button.label} state={on() ? "on" : "off"} onPress={() => void shapeStrip(button.act(!on()))} />;
  };
  const COUNT = { says: String, reads: Number, fault: segmentsFault };
  const StripFields = () => {
    const all = (of: (form: Form) => number) => shapes().reduce((sum, form) => sum + of(form), 0);
    return (
      <Stack title="Strip" group>
        <Row>
          <StripField label="Length" of={({ length }) => length} {...LENGTH} fault={stripLengthFault} act={(mm) => ({ Length: mm })} />
          <StripField label="Segment length" of={({ segment_length }) => segment_length} says={segmentLengthText} reads={segmentLengthIn} fault={segmentLengthFault} act={(um) => ({ SegmentLength: um })} />
          <StripField label="Segments" of={({ segments }) => segments} {...COUNT} act={(count) => ({ Segments: count })} />
          <StripField label="Rows" of={({ rows }) => rows} {...COUNT} act={(count) => ({ Rows: count })} />
          <StripField label="Width" of={({ width }) => width} {...LENGTH} fault={stripLengthFault} act={(mm) => ({ Width: mm })} />
          <StripField label="Row spacing" of={({ row_spacing }) => row_spacing} {...LENGTH} fault={rowSpacingFault} act={(mm) => ({ RowSpacing: mm })} />
        </Row>
        <Row>
          <StripToggle label="Starts right" of={({ start }) => start === "Right"} act={(on) => ({ Start: on ? "Right" : "Left" })} />
          <StripToggle label="Zigzag" of={({ zigzag }) => zigzag} act={(on) => ({ Zigzag: on })} />
          <Button label="Back to general form" onPress={() => void shapeStrip("General")} />
        </Row>
        <Note>{`${all(({ segments, rows }) => segments * rows)} segments. ${all(({ unused }) => unused)} heads with no segment. ${all(({ unpatched }) => unpatched)} segments with no head.`}</Note>
      </Stack>
    );
  };
  const Act = (button: { label: string; act: () => PlaceAct }) => <Button label={button.label} onPress={() => void place(button.act())} {...off()} />;
  const Ask = (button: { act: Asked["act"] }) => <Button kind="toggle" label={ASKS[button.act]} state={asked()?.act === button.act ? "on" : "off"} onPress={() => ask(button.act)} {...off()} />;

  /** A field of the room: its text is a length, an angle or a percent. */
  const RoomField = (field: { label: string; value: number; says: (value: number) => string; reads: (text: string) => number | undefined; fault: (text: string) => string | undefined; edit: (to: number) => RoomEdit }) => (
    <Field
      kind="text"
      label={field.label}
      value={field.says(field.value)}
      refuse={field.fault}
      reads={(text) => field.says(field.reads(text) ?? 0)}
      onText={(text) => {
        const to = field.reads(text);
        if (to !== undefined) void edit(field.edit(to));
      }}
    />
  );
  const numbers = createMemo(() => room().things.map(({ thing }) => thing), undefined, { equals: (was, now) => was.join() === now.join() });
  const RoomFields = () => (
    <Stack title="Room" group>
      <Row>
        <For each={ROOM_SIDES}>{(side, at) => <RoomField label={`${side} side`} value={room().size.sides[at()] ?? 0} {...LENGTH} fault={coordinateFault} edit={(to) => ({ Side: { side, to } })} />}</For>
        <RoomField label="Height" value={room().size.height} {...LENGTH} fault={roomHeightFault} edit={(to) => ({ Height: to })} />
        <RoomField label="Haze" value={room().haze} says={hazeText} reads={hazeIn} fault={hazeFault} edit={(to) => ({ Haze: to })} />
      </Row>
      <Row>
        <For each={["Wall", "Booth"] as const}>
          {(kind) => (
            <Button
              label={`Add ${kind.toLowerCase()}`}
              onPress={() => {
                setBefore(numbers());
                void edit({ Add: kind });
              }}
            />
          )}
        </For>
        <For each={numbers()}>{(thing) => <Button local kind="toggle" label={nameOf(thing)} state={markedThing() === thing ? "on" : "off"} onPress={() => move({ mark: { thing } })} />}</For>
      </Row>
    </Stack>
  );
  const thingOf = (number: number) => room().things.find(({ thing }) => thing === number);
  const nameOf = (number: number) => `${thingOf(number)?.kind ?? ""} ${number}`;
  /** The fields of the wall or booth `thing`. */
  const ThingFields = (part: { thing: number }) => {
    const { thing } = part;
    const now = createMemo<RoomPicture["things"][number]>((was) => thingOf(thing) ?? was, thingOf(thing)!);
    const to = (change: Extract<RoomEdit, { Put: unknown }>["Put"]["to"]): RoomEdit => ({ Put: { thing, to: change } });
    return (
      <Stack title={nameOf(thing)} group opens>
        <Row>
          <RoomField label="X" value={now().at[0]} {...LENGTH} fault={coordinateFault} edit={(x) => to({ At: [x, now().at[1]] })} />
          <RoomField label="Z" value={now().at[1]} {...LENGTH} fault={coordinateFault} edit={(z) => to({ At: [now().at[0], z] })} />
          <RoomField label="Angle" value={now().turn} says={angleText} reads={angleIn} fault={angleFault} edit={(turn) => to({ Turn: turn })} />
          <RoomField label="Width" value={now().size[0]} {...LENGTH} fault={thingLengthFault} edit={(width) => to({ Size: [width, now().size[1], now().size[2]] })} />
          <RoomField label="Height" value={now().size[1]} {...LENGTH} fault={thingLengthFault} edit={(height) => to({ Size: [now().size[0], height, now().size[2]] })} />
          <RoomField label="Depth" value={now().size[2]} {...LENGTH} fault={thingLengthFault} edit={(depth) => to({ Size: [now().size[0], now().size[1], depth] })} />
        </Row>
        <Row>
          <Button label={`Remove ${now().kind.toLowerCase()}`} onPress={() => void edit({ Remove: { thing } })} />
        </Row>
      </Stack>
    );
  };

  // How Grid and As group put the fixtures. This window keeps it while it shows this show.
  const [columns, setColumns] = createSignal(10);
  const [apart, setApart] = createSignal({ across: 1000, down: 1000, upright: false });
  const [zigzag, setZigzag] = createSignal(false);
  const ApartField = (field: { label: string; of: "across" | "down" }) => (
    <Field kind="text" label={field.label} value={lengthText(apart()[field.of])} refuse={distanceFault} reads={(text) => lengthText(lengthIn(text) ?? 0)} onText={(text) => setApart((now) => ({ ...now, [field.of]: lengthIn(text) ?? now[field.of] }))} />
  );
  const EditFields = () => (
    <>
      <Stack title="Place" group>
        <Note id={why}>{selected().length === 0 ? UNSELECTED : `Selected fixtures: ${selected().length}`}</Note>
        <Row>
          <For each={AXES}>
            {(axis) => (
              <>
                <PlaceField of="at" axis={axis} label={axis} />
                <PlaceField of="turn" axis={axis} label={`Angle ${axis}`} />
              </>
            )}
          </For>
        </Row>
        <Row>
          <Ask act="place" />
          <Ask act="angle" />
          <Act label="Hang" act={() => "Hang"} />
          <Act label="Stand" act={() => "Stand"} />
          <Act label="Back to row" act={() => "BackToRow"} />
        </Row>
      </Stack>
      <Show when={shapes().length > 0}><StripFields /></Show>
      <Stack title="Rows and columns" group>
        <Row>
          <Field kind="text" label="Columns" value={String(columns())} refuse={columnsFault} reads={(text) => String(Number(text))} onText={(text) => setColumns(Number(text))} />
          <ApartField label="Across" of="across" />
          <ApartField label="Down" of="down" />
        </Row>
        <Row>
          <Button local kind="toggle" label="Zigzag" state={zigzag() ? "on" : "off"} onPress={() => setZigzag(!zigzag())} />
          <Button local kind="toggle" label="Upright" state={apart().upright ? "on" : "off"} onPress={() => setApart((now) => ({ ...now, upright: !now.upright }))} />
          <Act label="Grid" act={() => ({ Grid: { columns: columns(), ...apart(), zigzag: zigzag() } })} />
          <Act label="As group" act={() => ({ AsGroup: apart() })} />
        </Row>
      </Stack>
      <RoomFields />
      <Show when={markedThing()} keyed>{(thing) => <ThingFields thing={thing} />}</Show>
    </>
  );
  const Tools = () => (
    <Row>
      <Button local kind="toggle" label="Edit room" state={hand().is === "watching" ? "off" : "on"} onPress={ends("edit")} />
      <Show when={hand().is !== "watching"}><Button local kind="toggle" label="Measure" state={measured() ? "on" : "off"} onPress={ends("measure")} /></Show>
      <Button local label="Frame" onPress={() => picture3D?.frame()} />
      <For each={["Front", "Side", "Top"] as const}>{(side) => <Button local label={side} onPress={() => picture3D?.from(side)} />}</For>
      <Show when={props.own || works()}><Button local kind="toggle" label="Full screen" state={screen.full() ? "on" : "off"} onPress={() => void screen.press().then(setReason)} /></Show>
      <Show when={!props.own}><Button label="Own window" onPress={() => setReason(openOwnWindow())} /></Show>
    </Row>
  );
  return (
    <View
      name="Visualizer"
      ref={(section) => (view = section)}
      reading={rateText(rate())}
      refused={reason()}
      tools={draws() === "3D" && props.turn() !== "waiting" ? <Tools /> : undefined}
      side={hand().is === "watching" ? undefined : <EditFields />}
    >
      <Show when={props.turn() !== "waiting"} fallback={<Note>{props.own ? "The Visualizer is open in another window." : "The Visualizer is in its own window. Close that window to show it here."}</Note>}>
        <Show when={room().rows.length > 0} fallback={<Note>The show has no fixture.</Note>}>
          <Show when={draws() === "3D"} fallback={<Visualizer2D {...picture} patch={patch} />}>
            <Visualizer3D
              {...picture}
              ref={(shows) => (picture3D = shows)}
              room={shown}
              selected={selected}
              size={size}
              marked={marked}
              points={() => measured() ?? NO_POINTS}
              press={press}
              onKey={key}
              drags={drags}
              onDrag={setDragged}
              onDrop={drop}
              bodies={() => props.bodies()}
              onWorks={setWorks}
            />
          </Show>
          <Stack tall>
            <Show when={says()} fallback={<Note>Estimates: size and beam of each fixture.{estimates()}</Note>}>
              {(text) => <Note role="status">{text()}</Note>}
            </Show>
          </Stack>
        </Show>
      </Show>
    </View>
  );
}
