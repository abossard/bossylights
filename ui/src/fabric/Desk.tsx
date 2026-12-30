import { Show, type JSX } from "solid-js";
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
          <Show when={edit.mode().is === "menu"}><Caught><LayoutList /></Caught></Show>
        </main>
      </FabricContext.Provider>
    </DeskContext.Provider>
  );
}
