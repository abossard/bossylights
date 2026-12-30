import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { createDrag } from "../fabric/drag";
import type { Place, Stand } from "../fabric/drawn";
import { useLightOf } from "../fabric/light-of";
import { RigPicture } from "../fabric/RigPicture";
import { useInside } from "../fabric/store";
import { createCues } from "../fabric/today-cues";
import { apart } from "../fabric/apart";
import { createStage } from "../fabric/today-stage";
import { View } from "../fabric/View";
import { Button } from "../kit/index";
import { BeamOnWall } from "./BeamOnWall";

/** The rig with the light that the outputs send. In a layout with no widget Preview, it shows the light of the cue that he selected in the widget Cue stack and that does not show. A press on a fixture selects it, and a press beside all of them selects nothing. */
export function Rig() {
  const { all, guarded, hold, light, live, isOpen, offer, part, reach, say, select, selected } = useInside();
  const { bodies, lights, drew } = light();
  const { preview, stack } = part(createCues);
  const previewed = createMemo(() => { const [cue, of] = [preview(), stack()]; return cue && of && isOpen("cues") && !isOpen("preview") ? { name: `Preview of ${of.name}, cue ${cue.number}`, light: { Cue: { stack: of.id, cue: cue.number } } } : undefined; });
  const cueLights = useLightOf(() => previewed()?.light);
  /** A memo, because the picture reads it in each frame: a ternary at the property would make a new computation at each read. */
  const shown = createMemo(() => (previewed() ? cueLights() : lights()));
  let list: HTMLDivElement | undefined;
  const refOf = (id: number) => ({ kind: "Fixture" as const, id });
  const row = () => all("Fixture").map(({ id }) => refOf(id));
  offer({ kind: "Fixture", element: () => list, row });
  const chosen = createMemo(() => new Set(selected("Fixture").map(({ id }) => id)));
  const stage = part(createStage);
  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  /** A drag moves a fixture to its place on the stage. */
  const [arranges, setArranges] = createSignal(false);
  let standAt: (x: number, y: number) => Stand;
  const arrange = (id: number, event: PointerEvent, thing: HTMLElement) => {
    const [box, own] = [list!.getBoundingClientRect(), thing.getBoundingClientRect()];
    /** From the mouse to the middle of the fixture. */
    const [dx, dy] = [own.left + own.width / 2 - event.clientX - box.left, own.top + own.height / 2 - event.clientY - box.top];
    const form = bodies().find(({ fixture }) => fixture === id)?.form;
    select("Fixture", [id]);
    drag.start(event, {
      within: list,
      onMove: ({ clientX, clientY }) => stage.drag([id], stage.standing(id, standAt(clientX + dx, clientY + dy), form === "Panel" || form === "Bar")),
      onDrop: () => void stage.drop().then(say),
      onCancel: () => stage.drag([], undefined),
    });
  };
  /** The size of a letter and of a line of the names, in px. */
  const NAME = { letter: 6, high: 14 };
  /** Where each name stands: below its fixture, or at its left where the picture keeps room for it. */
  const namesOf = (placeOf: (id: number) => Place | undefined) => createMemo(() => {
    const [across, down] = [list?.clientWidth ?? 0, list?.clientHeight ?? 0];
    const names = all("Fixture").flatMap(({ id, name }) => {
      const place = placeOf(id);
      if (!place?.name) return [];
      const isLeft = place.name.at === "left" && !stage.isPlaced(id);
      const wide = Math.min(name.length * NAME.letter, isLeft ? place.name.room - 8 : Math.max(place.name.room, 40));
      const x = isLeft ? place.x - 8 - wide / 2 : place.x + place.wide / 2;
      return [{ id, wide, x: Math.max(wide / 2, Math.min(across - wide / 2, x)), y: isLeft ? place.y + place.high / 2 : place.y + place.high + 3 + NAME.high / 2 }];
    });
    return new Map(apart(names, NAME.high, down).map((each) => [each.id, each]));
  });
  const down = (event: PointerEvent) => {
    const thing = event.target instanceof Element && event.target.closest<HTMLElement>("[data-fixture]");
    if (arranges() && thing && event.button === 0) return arrange(Number(thing.dataset.fixture), event, thing);
    const id = event.target instanceof Element && event.target.closest<HTMLElement>("[data-fixture]")?.dataset.fixture;
    if (id) hold(refOf(Number(id)), event, { row: row() });
    else if (event.button === 0 && !event.shiftKey && !event.metaKey) select("Fixture", []);
  };
  return (
    <View name="Rig" reading={live().blackout ? "Blackout" : arranges() ? "Drag a fixture to its place on the stage" : ""} tools={<><Show when={previewed()}>{(now) => <span class="c-previewed">{now().name}</span>}</Show><Button local label="Arrange fixtures" filled={arranges()} onPress={() => setArranges(!arranges())} /></>}>
      <div class="w-rig">
      <RigPicture label="Picture of the rig" bodies={bodies()} lights={shown()} drew={drew} stands={arranges() ? stage.standsNow() : stage.stands()}>
        {(placeOf, toStand) => { standAt = toStand; const names = namesOf(placeOf); return (
          <div class="w-fixtures" role="listbox" aria-label="Fixtures" aria-multiselectable="true" ref={(element) => { list = element; }} onPointerDown={down}>
            <For each={all("Fixture")}>
              {(fixture) => (
                <Show when={placeOf(fixture.id)}>
                  {(place) => (
                    <div role="option" aria-label={fixture.name} aria-selected={chosen().has(fixture.id)} tabindex={-1} title={fixture.name} data-fixture={fixture.id} onFocus={() => reach(refOf(fixture.id))} style={{ left: `${place().x}px`, top: `${place().y}px`, width: `${place().wide}px`, height: `${place().high}px` }}>
                      <Show when={names().get(fixture.id)}>{(name) => <span style={{ left: `${name().x - place().x}px`, top: `${name().y - place().y}px`, "max-width": `${name().wide + 8}px` }}>{fixture.name}</span>}</Show>
                    </div>
                  )}
                </Show>
              )}
            </For>
          </div>
        ); }}
      </RigPicture>
      <BeamOnWall />
      </div>
    </View>
  );
}
