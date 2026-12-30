import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { createDrag } from "../fabric/drag";
import type { Stand } from "../fabric/drawn";
import { useLightOf } from "../fabric/light-of";
import { RigPicture } from "../fabric/RigPicture";
import { useInside } from "../fabric/store";
import { createCues } from "../fabric/today-cues";
import { createStage } from "../fabric/today-stage";
import { View } from "../fabric/View";
import { Button } from "../kit/index";

/** The rig with the light that the outputs send. In a layout with no widget Preview, it shows the light of the cue that he selected in the widget Cue stack and that does not show. A press on a fixture selects it, and a press beside all of them selects nothing. */
export function Rig() {
  const { all, guarded, hold, light, live, isOpen, offer, part, reach, say, select, selected } = useInside();
  const { bodies, lights, drew } = light();
  const { preview, stack } = part(createCues);
  const previewed = createMemo(() => { const [cue, of] = [preview(), stack()]; return cue && of && isOpen("cues") && !isOpen("preview") ? { name: `Preview of ${of.name}, cue ${cue.number}`, light: { Cue: { stack: of.id, cue: cue.number } } } : undefined; });
  const cueLights = useLightOf(() => previewed()?.light);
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
      onMove: ({ clientX, clientY }) => stage.drag([id], stage.standing(id, standAt(clientX + dx, clientY + dy), form === "Panel" || form === "Bar")),
      onDrop: () => void stage.drop().then(say),
      onCancel: () => stage.drag([], undefined),
    });
  };
  const down = (event: PointerEvent) => {
    const thing = event.target instanceof Element && event.target.closest<HTMLElement>("[data-fixture]");
    if (arranges() && thing && event.button === 0) return arrange(Number(thing.dataset.fixture), event, thing);
    const id = event.target instanceof Element && event.target.closest<HTMLElement>("[data-fixture]")?.dataset.fixture;
    if (id) hold(refOf(Number(id)), event, { row: row() });
    else if (event.button === 0 && !event.shiftKey && !event.metaKey) select("Fixture", []);
  };
  return (
    <View name="Rig" reading={live().blackout ? "Blackout" : arranges() ? "Drag a fixture to its place on the stage" : ""} tools={<><Show when={previewed()}>{(now) => <span class="c-previewed">{now().name}</span>}</Show><Button local label="Arrange fixtures" filled={arranges()} onPress={() => setArranges(!arranges())} /></>}>
      <RigPicture label="Picture of the rig" bodies={bodies()} lights={previewed() ? cueLights() : lights()} drew={drew} stands={arranges() ? stage.standsNow() : stage.stands()}>
        {(placeOf, toStand) => { standAt = toStand; return (
          <div class="w-fixtures" role="listbox" aria-label="Fixtures" aria-multiselectable="true" ref={(element) => { list = element; }} onPointerDown={down}>
            <For each={all("Fixture")}>
              {(fixture) => (
                <Show when={placeOf(fixture.id)}>
                  {(place) => (
                    <div role="option" aria-label={fixture.name} aria-selected={chosen().has(fixture.id)} tabindex={-1} title={fixture.name} data-fixture={fixture.id} onFocus={() => reach(refOf(fixture.id))} style={{ left: `${place().x}px`, top: `${place().y}px`, width: `${place().wide}px`, height: `${place().high}px` }}>
                      <Show when={place().name}>{(name) => <span data-at={name().at} style={{ "--room": `${name().room}px` }}>{fixture.name}</span>}</Show>
                    </div>
                  )}
                </Show>
              )}
            </For>
          </div>
        ); }}
      </RigPicture>
    </View>
  );
}
