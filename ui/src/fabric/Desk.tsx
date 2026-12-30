import { Show, type JSX } from "solid-js";
import type { Engine } from "../engine";
import { DeskContext, type Desk as Asked } from "../kit/index";
import { engineGone, ENGINE_GONE } from "../kit/situations";
import { Said } from "./Said";
import { createFabric, FabricContext, type Tables } from "./store";
import { Widgets } from "./Widgets";
import "./fabric.css";

/** What each control of the kit asks. */
const deskOf = (engine: Engine): Asked => ({ off: () => (engine.ready() ? undefined : ENGINE_GONE), unread: () => undefined });

/** The new window for 1 show: the line at the top, the layout and the dock. A red line is around it while Blackout is on. `lost`: no engine answers. */
export function Desk(props: { engine: Engine; tables: Tables; lost: boolean }): JSX.Element {
  const { engine } = props;
  const fabric = createFabric(engine, props.tables);
  const live = fabric.live();
  return (
    <DeskContext.Provider value={deskOf(engine)}>
      <FabricContext.Provider value={fabric}>
        <main class="f-desk" data-blackout={live.blackout ? "" : undefined}>
          <header class="f-top">
            <b>Bossylights</b>
            <span>{live.show}</span>
            <Show when={fabric.places() === 0}><Said /></Show>
            <Show when={props.lost}><b id={ENGINE_GONE.by} role="alert">{engineGone(engine.stopped())}</b></Show>
            <span data-testid="status" data-status={engine.connection()} data-frame={engine.picture()?.state.frame}>{engine.connection()}</span>
          </header>
          <Widgets class="f-layout" layout={fabric.layout()} />
          <Widgets class="f-dock" layout={fabric.dock()} />
        </main>
      </FabricContext.Provider>
    </DeskContext.Provider>
  );
}
