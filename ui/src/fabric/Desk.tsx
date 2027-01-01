import { createEffect, createMemo, on, Show, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import type { Engine } from "../engine";
import { Button, DeskContext, type Desk as Asked } from "../kit/index";
import { engineGone, ENGINE_GONE } from "../kit/situations";
import { AddWidget, Caught, EditBar } from "./EditLayout";
import { FileMenu, ShowName } from "./FileMenu";
import { LayoutList } from "./LayoutList";
import { createLit } from "./lit";
import { PlayAgain } from "./PlayAgain";
import { FileGone } from "./FileGone";
import { Said } from "./Said";
import { Settings } from "./Settings";
import { SliderNumber } from "./SliderNumber";
import { ToAccept } from "./ToAccept";
import { SongSound } from "./SongSound";
import type { Place } from "../stay";
import { createFabric, FabricContext } from "./store";
import type { Tables } from "./tables";
import { createShow } from "./today-show";
import { Start, GuideBar, GuideMarks } from "./Guides";
import { Collapsed, Widgets } from "./Widgets";
import "./fabric.css";

/** What each control of the kit asks. */
const deskOf = (engine: Engine, isFramed: () => boolean): Asked => ({ off: () => (engine.ready() ? undefined : ENGINE_GONE), unread: () => undefined, isFramed });

/** The new window for 1 show: the line at the top, the layout and the dock. A red line is around it while Blackout is on. `lost`: no engine answers. `first`: the layout and the page that show at the start, and `onPlace` hears each one that shows. */
export function Desk(props: { engine: Engine; tables: Tables; lost: boolean; first?: Place | undefined; onPlace: (place: Place) => void }): JSX.Element {
  const { engine } = props;
  const fabric = createFabric(engine, props.tables, props.first);
  const isDrawn = createMemo(() => engine.picture() !== undefined);
  createEffect(() => isDrawn() && props.onPlace({ layout: String(fabric.layouts.now().key), page: fabric.part(createShow).number() }));
  // Highlight ends with the layout.
  createEffect(on(() => fabric.layouts.now().key, () => fabric.part(createLit).endHighlight(), { defer: true }));
  const live = fabric.live();
  const { edit } = fabric;
  const isMenu = () => { const mode = edit.mode(); return mode.is === "menu" && mode.widget === undefined; };
  /** The list of changes opens under its button at the top. */
  const isTop = () => { const mode = edit.mode(); return mode.is === "menu" && mode.widget === "changes"; };
  /** The widget that a button of the dock opened, over that button. */
  const opened = createMemo(() => { const mode = edit.mode(); const row = mode.is === "menu" && mode.widget !== undefined ? props.tables.widgets[mode.widget] : undefined; return mode.is === "menu" && row ? { at: mode.at, row } : undefined; });
  return (
    <DeskContext.Provider value={deskOf(engine, fabric.frame.isFramed)}>
      <FabricContext.Provider value={fabric}>
        <main class="f-desk" data-blackout={live.blackout ? "" : undefined}>
          <header class="f-top" data-editing={edit.editing() ? "" : undefined}>
            <Show when={edit.editing()} fallback={
              <>
                <b>Bossylights</b>
                <Caught><FileMenu /></Caught>
                <Caught><ShowName /></Caught>
                <Caught><ToAccept /></Caught>
                <span class="f-guides"><Button local label="Guides" onPress={fabric.guide.open} /></span>
                <Show when={fabric.places() === 0}><Said /></Show>
              </>
            }>
              <Caught><EditBar /></Caught>
            </Show>
            <Show when={props.lost}><b id={ENGINE_GONE.by} role="alert">{engineGone(engine.stopped())}</b></Show>
            <span data-testid="status" data-status={engine.connection()} data-frame={fabric.drawnFrame()}>{engine.connection()}</span>
          </header>
          <div class="f-lines">
            <Caught><GuideBar /></Caught>
            <Caught><PlayAgain /></Caught>
            <Caught><FileGone /></Caught>
          </div>
          <div class="g-room">
            <div class="f-main" inert={fabric.guide.isOpen()}>
              <Collapsed side="left" />
              <Widgets where="layout" />
              <Collapsed side="right" />
            </div>
            <Caught><Start /></Caught>
          </div>
          <Widgets where="dock" />
          <Show when={edit.mode().is === "add" && !edit.dragging()}><Caught><AddWidget /></Caught></Show>
          <SliderNumber />
          <Caught><SongSound /></Caught>
          <Show when={fabric.settings.isOpen()}><Caught><Settings engine={engine} /></Caught></Show>
          <Show when={isMenu()}><Caught><LayoutList /></Caught></Show>
          <Show when={opened()} keyed>{({ at, row }) => <section class="f-over f-opened" data-top={isTop() ? "" : undefined} aria-label={row.name} style={{ "--at": at }}><Caught><Dynamic component={row.view} /></Caught></section>}</Show>
          <Caught><Dynamic component={props.tables.dragLabel} /></Caught>
          <Caught><GuideMarks /></Caught>
        </main>
      </FabricContext.Provider>
    </DeskContext.Provider>
  );
}
