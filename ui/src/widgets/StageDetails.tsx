import { createMemo, createSignal, For, Show } from "solid-js";
import { LIMITS, type PlaceAct, type RoomPicture, type StripAct } from "../engine-api";
import { useFabric } from "../fabric/store";
import { bring } from "../fabric/bring";
import { createPalettes } from "../fabric/today-cues";
import { createStage, FACE, heightOf, type Heads, type PanelForm } from "../fabric/today-stage";
import { View } from "../fabric/View";
import { Button, Empty, Fader, Field } from "../kit/index";
import { angleFault, angleIn, angleText, coordinateFault, hazeFault, hazeIn, hazeText, lengthBetween, lengthIn, lengthText, isPanel, roomHeightFault, sameSurface, stripLengthFault, surfacesOf, thingLengthFault } from "../stage-text";
import { BeamOf } from "./BeamOnWall";
import { headsIn, spacingOff } from "./stage-actions";
import "./stage.css";

type Thing = RoomPicture["things"][number];
type Why = Promise<string | undefined>;

/** The value that all of them have, or nothing. */
const same = (values: readonly number[]) => (values.every((value) => value === values[0]) ? values[0] : undefined);

interface Kind { says: (value: number) => string; reads: (text: string) => number | undefined }
const LENGTH: Kind = { says: lengthText, reads: lengthIn };
const ANGLE: Kind = { says: angleText, reads: angleIn };
const PERCENT: Kind = { says: hazeText, reads: hazeIn };
/** A number of the room as a text with its unit. With no value, the selected fixtures have more than one. */
function Measure(props: { label: string; value: number | undefined; kind?: Kind; fault: (text: string) => string | undefined; onSet: (to: number) => Why }) {
  const { say } = useFabric();
  const kind = props.kind ?? LENGTH;
  return <Field kind="text" saves="enter or leave" label={props.label} value={props.value === undefined ? "" : kind.says(props.value)} placeholder="Mixed" refuse={props.fault} reads={(text) => kind.says(kind.reads(text) ?? 0)} onText={(text) => props.onSet(kind.reads(text) ?? 0)} onRefused={say} />;
}

/** How high over the floor the heads look when he presses the floor. */
function AimAt() {
  const stage = useFabric().part(createStage);
  return (
    <>
      <h4>Aim at</h4>
      <div class="w-stage-buttons">
        <Button kind="toggle" label="Floor level" state={stage.high() === 0 ? "on" : "off"} onPress={() => stage.setHigh(0)} />
        <Button kind="toggle" label="Head height" state={stage.high() > 0 ? "on" : "off"} onPress={() => stage.setHigh(FACE)} />
      </div>
      <Show when={stage.high() > 0}><div class="w-fields"><Measure label="Height of the point" value={stage.high()} fault={lengthBetween(100, stage.size().height)} onSet={(mm) => { stage.setHigh(mm); return Promise.resolve(undefined); }} /></div></Show>
    </>
  );
}

/** The position palettes for what is selected, and Store. */
function Positions() {
  const palettes = useFabric().part(createPalettes);
  return (
    <>
      <header><h4>Position palettes</h4><Button label="Store" says="Store Position" off={palettes.off("Position") === undefined ? undefined : { by: palettes.off("Position")! }} onPress={() => void palettes.store("Position")} /></header>
      <div class="w-stage-buttons"><For each={palettes.of("Position")}>{(palette) => {
        let place: HTMLSpanElement | undefined;
        const stored = () => palettes.storedAs("Position", palette.name);
        bring(() => place, stored);
        return <span data-stored={stored() ? "" : undefined} ref={(element) => { place = element; }}><Button label={palette.name} before={<i style={{ background: palette.colour }} aria-hidden="true" />} onPress={() => void palettes.apply("Position", palette)} /></span>;
      }}</For></div>
    </>
  );
}

/** The groups with no fixture that he aims. */
function StandIns(props: { heads: Heads }) {
  const { named, select } = useFabric();
  return (
    <>
      <header><h3>{named(props.heads.groups.map(({ id }) => ({ kind: "Group", id })))}</h3><Button label="Clear selection" onPress={() => select("Group", [])} /></header>
      <p>No fixtures</p>
      <AimAt />
      <Positions />
    </>
  );
}

/** The place, the rotation and the size of the selected fixtures. */
function Fixtures(props: { ids: readonly number[] }) {
  const { get, light, named, part, say, select } = useFabric();
  const stage = part(createStage);
  const { ids } = props;
  const { lights } = light();
  /** Where the 1 selected head looks now. */
  const looks = () => (ids.length === 1 && stage.headsOf(ids).length === 1 ? lights().get(ids[0]!)?.stage.heads[0] : undefined);
  const names = () => named(ids.map((id) => ({ kind: "Fixture", id })));
  const here = createMemo(() => ids.flatMap((id) => (stage.isPlaced(id) ? [stage.placeOf(id)!] : [])));
  const own = () => here().map(({ fixture }) => fixture);
  const panels = createMemo(() => { const found = here().flatMap(({ fixture }) => stage.shapeOf(fixture) ?? []); return found.length === here().length ? found : []; });
  const place = (act: PlaceAct, step?: number) => stage.place(own(), act, step);
  const surfaces = () => surfacesOf(stage.room());
  /** All are on 1 surface, all are panels or all are lamps, and there are others of this sort to space. */
  const canFill = () => {
    const now = on();
    const flat = here().every(({ sort }) => isPanel(sort));
    return now !== undefined && now !== null && (flat || !here().some(({ sort }) => isPanel(sort))) && stage.room().places.filter((each) => each.own && sameSurface(each.on, now) && isPanel(each.sort) === flat).length > 1;
  };
  /** What carries all of them, or nothing when they are on different ones. */
  const on = () => { const [first, ...others] = here().map((each) => each.on); return others.every((other) => sameSurface(first, other)) ? first : undefined; };
  /** A surface fixes some coordinates. Several fixtures keep their distances along it, so this number is only for 1 fixture. */
  const has = (axis: "X" | "Y" | "Z") => {
    const now = on();
    const [wall, truss] = [now === "Left" || now === "Right", typeof now === "object" && now !== null];
    if (truss ? axis !== "X" : now === "Back" ? axis === "Z" : wall && axis === "X") return false;
    return here().length === 1 || axis !== (wall ? "Z" : "X");
  };
  /** A place as its distance from a side of the room. `from` is the coordinate of the side. */
  const Distance = (field: { label: string; axis: "X" | "Y" | "Z"; from: () => number; long: () => number }) => {
    const at = { X: 0, Y: 1, Z: 2 }[field.axis];
    return <Measure label={field.label} value={same(here().map((each) => each.at[at]! - field.from()))} fault={(text) => lengthBetween(0, field.long())(text)} onSet={(to) => place({ To: { axis: field.axis, mm: to + field.from() } })} />;
  };
  /** All moves of 1 drag of the slider are 1 step of Undo. */
  let step = stage.newStep();
  const Direction = (slide: { label: string; axis: "X" | "Y" | "Z" }) => {
    const at = { X: 0, Y: 1, Z: 2 }[slide.axis];
    const value = () => same(here().map((each) => each.turn[at]!));
    const send = (angle: number) => place({ AngleTo: { axis: slide.axis, angle } }, step);
    return (
      <div class="w-turn" on:pointerdown={{ capture: true, handleEvent: () => { step = stage.newStep(); } }}>
        <Fader across label={slide.label} most={360} value={(value() ?? 0) / 10 + 180} says="" onChange={(to) => void send(Math.round((to - 180) * 10)).then(say)} />
        <Measure label={slide.label} value={value()} kind={ANGLE} fault={angleFault} onSet={(angle) => { step = stage.newStep(); return send(angle); }} />
      </div>
    );
  };
  /** "Truss 1" is a name, and "the floor" is not. */
  const placeName = () => { const [surface, name] = surfaces().find(([each]) => sameSurface(each, on()))!; return typeof surface === "object" ? name : `the ${name.toLowerCase()}`; };
  const size = (of: (form: PanelForm) => number) => same(panels().map(of));
  const shape = (act: StripAct) => stage.shape(own(), act);
  return (
    <>
      <header><h3>{names()}</h3><Button label="Clear selection" onPress={() => select("Fixture", [])} /></header>
      <Show when={stage.headsOf(ids).length > 0}><AimAt /></Show>
      <Show when={here().length > 0} fallback={<Empty words="Not on the stage"><Button label="Add to the stage" onPress={() => void stage.add(ids).then(say)} /></Empty>}>
        <h4>Mounted on</h4>
        <div class="w-stage-buttons">
          <For each={surfaces()}>{([surface, name]) => <Button kind="toggle" label={name} state={sameSurface(surface, on()) ? "on" : "off"} onPress={() => void stage.put(own(), { on: surface, at: null }).then(say)} />}</For>
        </div>
        <div class="w-fields">
          <Show when={has("X")}><Distance label="From the left wall" axis="X" from={() => stage.size().sides[0]} long={() => stage.size().sides[1] - stage.size().sides[0]} /></Show>
          <Show when={has("Y")}><Distance label="Height" axis="Y" from={() => 0} long={() => stage.size().height} /></Show>
          <Show when={has("Z")}><Distance label="From the back wall" axis="Z" from={() => stage.size().sides[2]} long={() => stage.size().sides[3] - stage.size().sides[2]} /></Show>
        </div>
        <div class="w-stage-buttons">
          <Show when={spacingOff(own(), stage) === undefined}><Button label="Space evenly" onPress={() => void stage.spaceEvenly(own()).then(say)} /></Show>
          <Show when={canFill()}><Button label={`Space all fixtures on ${placeName()} evenly`} onPress={() => void stage.spaceEvenly(own(), true).then(say)} /></Show>
        </div>
        <Show when={panels().length > 0}>
          <div class="w-fields">
            <Measure label={panels().length > 1 ? "Width of each panel" : "Width"} value={size(({ length }) => length)} fault={stripLengthFault} onSet={(mm) => shape({ Length: mm })} />
            <Measure label={panels().length > 1 ? "Height of each panel" : "Height of the panel"} value={size(heightOf)} fault={stripLengthFault} onSet={(mm) => shape({ Height: mm })} />
          </div>
        </Show>
        <Show when={stage.headsOf(ids).length > 0}>
          <Positions />
        </Show>
        <BeamOf fixture={ids[0]!} name={get({ kind: "Fixture", id: ids[0]! })?.name ?? ""} />
        <Show when={looks()}>{(now) => <p>Pan <b>{Math.round(now().pan)}°</b> Tilt <b>{Math.round(now().tilt)}°</b> from the middle</p>}</Show>
        <h4>Rotation</h4>
        <Direction label="Turn" axis="Y" />
        <Direction label="Tilt" axis="X" />
        <Direction label="Roll" axis="Z" />
      </Show>
    </>
  );
}

/** The fields of a wall or a booth. */
function ThingFields(props: { of: Thing }) {
  const { part, say } = useFabric();
  const stage = part(createStage);
  const { thing } = props.of;
  const put = (to: Extract<Exclude<Parameters<typeof stage.edit>[0], string>, { Put: unknown }>["Put"]["to"]) => stage.edit({ Put: { thing, to } });
  const Size = (field: { label: string; at: 0 | 1 | 2 }) => <Measure label={field.label} value={props.of.size[field.at]} fault={thingLengthFault} onSet={(mm) => put({ Size: props.of.size.map((each, at) => (at === field.at ? mm : each)) as Thing["size"] })} />;
  const Middle = (field: { label: string; at: 0 | 1 }) => {
    const from = () => stage.size().sides[field.at === 0 ? 0 : 2];
    return <Measure label={field.label} value={props.of.at[field.at] - from()} fault={(text) => coordinateFault(text) ?? coordinateFault(lengthText((lengthIn(text) ?? 0) + from()))} onSet={(mm) => put({ At: props.of.at.map((each, at) => (at === field.at ? mm + from() : each)) as Thing["at"] })} />;
  };
  return (
    <>
      <div class="w-fields">
        <Size label={`Width of ${props.of.kind} ${thing}`} at={0} /><Size label={`Height of ${props.of.kind} ${thing}`} at={1} /><Size label={`Depth of ${props.of.kind} ${thing}`} at={2} />
        <Middle label="Centre from the left wall" at={0} /><Middle label="Centre from the back wall" at={1} />
        <Measure label="Angle" value={props.of.turn} kind={ANGLE} fault={angleFault} onSet={(angle) => put({ Turn: angle })} />
      </div>
      <Button label={`Remove ${props.of.kind} ${thing}`} colour="danger" onPress={() => void stage.edit({ Remove: { thing } }).then(say)} />
    </>
  );
}

/** The height of a truss and its distance from the back wall. What hangs on it goes with it. */
function Truss(props: { of: number }) {
  const { part, say } = useFabric();
  const stage = part(createStage);
  const { of: truss } = props;
  const now = () => stage.room().trusses.find((each) => each.truss === truss);
  const back = () => stage.size().sides[2];
  const put = (to: Extract<Exclude<Parameters<typeof stage.edit>[0], string>, { PutTruss: unknown }>["PutTruss"]["to"]) => stage.edit({ PutTruss: { truss, to } });
  return (
    <>
      <header><h4>Truss {truss}</h4><Button label={`Remove Truss ${truss}`} colour="danger" onPress={() => void stage.edit({ RemoveTruss: { truss } }).then(say)} /></header>
      <div class="w-fields">
        <Measure label={`Height of Truss ${truss}`} value={now()?.height} fault={lengthBetween(LIMITS.truss_least, stage.size().height)} onSet={(mm) => put({ Height: mm })} />
        <Measure label={`Truss ${truss} from the back wall`} value={(now()?.z ?? 0) - back()} fault={lengthBetween(0, stage.size().sides[3] - back())} onSet={(mm) => put({ Z: mm + back() })} />
      </div>
    </>
  );
}

/** The size of the room, its haze, its trusses, and its walls and booths. */
function Room() {
  const { part, say } = useFabric();
  const stage = part(createStage);
  const sides = () => stage.room().size.sides;
  const things = () => stage.room().things;
  const add = async (kind: Thing["kind"]) => {
    const before = new Set(things().map(({ thing }) => thing));
    const why = await stage.edit({ Add: kind });
    say(why);
    if (why === undefined) setAdded({ before });
  };
  /** The numbers from before a press on Add: the wall or booth that is not among them is the new one, and is then selected. */
  const [added, setAdded] = createSignal<{ before: ReadonlySet<number> }>();
  createMemo(() => {
    const now = added();
    const found = now && things().find(({ thing }) => !now.before.has(thing));
    if (!found) return;
    setAdded(undefined);
    stage.selectThing(found.thing);
  });
  return (
    <>
      <h3>Room</h3>
      <div class="w-fields">
        <Measure label="Width" value={sides()[1] - sides()[0]} fault={roomHeightFault} onSet={(mm) => stage.edit({ Width: mm })} />
        <Measure label="Depth" value={sides()[3] - sides()[2]} fault={roomHeightFault} onSet={(mm) => stage.edit({ Depth: mm })} />
        <Measure label="Height" value={stage.room().size.height} fault={roomHeightFault} onSet={(mm) => stage.edit({ Height: mm })} />
        <Measure label="Haze" value={stage.room().haze} kind={PERCENT} fault={hazeFault} onSet={(percent) => stage.edit({ Haze: percent })} />
      </div>
      <For each={stage.room().trusses.map(({ truss }) => truss)}>{(truss) => <Truss of={truss} />}</For>
      <div class="w-stage-buttons"><Button label="Add truss" onPress={() => void stage.edit("AddTruss").then(say)} /></div>
      <h4>Walls and booths</h4>
      <div class="w-stage-buttons">
        <For each={things()}>{(each) => <Button kind="toggle" label={`${each.kind} ${each.thing}`} state={stage.thing() === each.thing ? "on" : "off"} onPress={() => stage.selectThing(stage.thing() === each.thing ? undefined : each.thing)} />}</For>
        <Button label="Add wall" onPress={() => void add("Wall")} /><Button label="Add booth" onPress={() => void add("Booth")} />
      </div>
      <Show when={stage.thing()} keyed>{(number) => <Show when={things().find((each) => each.thing === number)}>{(of) => <ThingFields of={of()} />}</Show>}</Show>
    </>
  );
}

/** The details of the selected fixtures in the room. With none selected, or after a press on Room, those of the room. */
export function StageDetails() {
  const desk = useFabric();
  const heads = createMemo(() => headsIn(desk));
  const chosen = createMemo(() => desk.selected("Fixture").map(({ id }) => id).join());
  /** He looks at the room while these fixtures are selected. Another selection shows its own details again. */
  const [roomFor, setRoomFor] = createSignal<string>();
  const isRoom = () => chosen() === "" || roomFor() === chosen();
  return (
    <View name="Stage details" reading="" tools={<Show when={chosen()}><Button kind="toggle" label="Room" state={isRoom() ? "on" : "off"} onPress={() => setRoomFor(isRoom() ? undefined : chosen())} /></Show>}>
      <div class="w-details w-stage-details">
        <Show when={!isRoom()} fallback={<Show when={chosen() === "" && heads().groups.length > 0} fallback={<Room />}><StandIns heads={heads()} /></Show>}>
          {/* Other fixtures get new fields, so no text goes to a fixture that he did not type it for. */}
          <Show when={chosen()} keyed>{(ids) => <Fixtures ids={ids.split(",").map(Number)} />}</Show>
        </Show>
      </div>
    </View>
  );
}
