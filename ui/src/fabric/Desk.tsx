import { createMemo, Show, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import type { Engine } from "../engine";
import { DeskContext, type Desk as Asked } from "../kit/index";
import { engineGone, ENGINE_GONE } from "../kit/situations";
import { AddWidget, Caught, EditBar } from "./EditLayout";
import { FileMenu, ShowName } from "./FileMenu";
import { LayoutList } from "./LayoutList";
import { Said } from "./Said";
import { SliderNumber } from "./SliderNumber";
import { SongSound } from "./SongSound";
import { createFabric, FabricContext } from "./store";
import type { Tables } from "./tables";
import { Collapsed, Widgets } from "./Widgets";
import "./fabric.css";

/** What each control of the kit asks. */
const deskOf = (engine: Engine): Asked => ({ off: () => (engine.ready() ? undefined : ENGINE_GONE), unread: () => undefined });

/** The new window for 1 show: the line at the top, the layout and the dock. A red line is around it while Blackout is on. `lost`: no engine answers. */
export function Desk(props: { engine: Engine; tables: Tables; lost: boolean }): JSX.Element {
  const { engine } = props;
  const fabric = createFabric(engine, props.tables);
  const live = fabric.live();
  const { edit } = fabric;
  const isMenu = () => { const mode = edit.mode(); return mode.is === "menu" && mode.widget === undefined; };
  /** The widget that a button of the dock opened, over that button. */
  const opened = createMemo(() => { const mode = edit.mode(); const row = mode.is === "menu" && mode.widget !== undefined ? props.tables.widgets[mode.widget] : undefined; return mode.is === "menu" && row ? { at: mode.at, row } : undefined; });
  return (
    <DeskContext.Provider value={deskOf(engine)}>
      <FabricContext.Provider value={fabric}>
        <main class="f-desk" data-blackout={live.blackout ? "" : undefined}>
          <header class="f-top" data-editing={edit.editing() ? "" : undefined}>
            <Show when={edit.editing()} fallback={
              <>
                <b>Bossylights</b>
                <Caught><FileMenu /></Caught>
                <Caught><ShowName /></Caught>
                <Show when={fabric.places() === 0}><Said /></Show>
              </>
            }>
              <Caught><EditBar /></Caught>
            </Show>
            <Show when={props.lost}><b id={ENGINE_GONE.by} role="alert">{engineGone(engine.stopped())}</b></Show>
            <span data-testid="status" data-status={engine.connection()} data-frame={fabric.drawnFrame()}>{engine.connection()}</span>
          </header>
          <div class="f-main">
            <Collapsed side="left" />
            <Widgets where="layout" />
            <Collapsed side="right" />
          </div>
          <Widgets where="dock" />
          <Show when={edit.mode().is === "add" && !edit.trying()}><Caught><AddWidget /></Caught></Show>
          <SliderNumber />
          <Caught><SongSound /></Caught>
          <Show when={isMenu()}><Caught><LayoutList /></Caught></Show>
          <Show when={opened()} keyed>{({ at, row }) => <section class="f-over f-opened" aria-label={row.name} style={{ "--at": at }}><Caught><Dynamic component={row.view} /></Caught></section>}</Show>
        </main>
      </FabricContext.Provider>
    </DeskContext.Provider>
  );
}
