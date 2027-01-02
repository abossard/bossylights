// The page of the new window. It gives the tables of the widgets, the actions and the layouts to the fabric.
import { createEffect, createMemo, ErrorBoundary, on, onCleanup } from "solid-js";
import { render } from "solid-js/web";
import { connectEngine, engineAddress } from "./engine";
import { Desk } from "./fabric/Desk";
import type { Tables } from "./fabric/tables";
import { Button, Notice } from "./kit/index";
import { createStay, type Stay } from "./stay";
import { ACTIONS } from "./widgets/actions";
import { WIDGETS } from "./widgets/index";
import { DOCK, LAYOUTS } from "./widgets/layouts";
import { GUIDES } from "./widgets/guides";
import { DragLabel } from "./widgets/DragLabel";

const TABLES: Tables = { widgets: WIDGETS, actions: ACTIONS, layouts: LAYOUTS, dock: DOCK, guides: GUIDES, dragLabel: DragLabel };

function Connected(props: { stay: Stay }) {
  const engine = connectEngine(engineAddress());
  onCleanup(engine.close);
  /** No engine answers. It is false during the first try. */
  const lost = createMemo<boolean>((was) => !engine.ready() && (was || (engine.connection() !== "connecting" && engine.connection() !== "connected")), false);
  const name = createMemo(() => engine.picture()?.show_name ?? undefined);
  // After Open, the name of a show can come after its number. The desk starts again with it, for its place from before.
  const show = createMemo<{ id: number; name: string | undefined }>((was) => { const id = engine.picture()?.show_id ?? 0; return id === was.id && was.name !== undefined ? was : { id, name: name() }; }, { id: 0, name: undefined }, { equals: (was, now) => was.id === now.id && was.name === now.name });
  const title = createMemo(() => { const now = engine.picture(); return now?.show_name && typeof now.show !== "object" ? `${now.show_name} - Bossylights` : "Bossylights"; });
  createEffect(() => { document.title = title(); });
  // A new show starts with a new fabric: the numbers of its fixtures can be those of the show before it.
  const desk = createMemo(on(show, (of) => <Desk engine={engine.forShow(of.id)} tables={TABLES} lost={lost()} first={of.name === undefined ? undefined : props.stay.place(of.name)} onPlace={(place) => props.stay.keep(name(), place)} />));
  return <>{desk()}</>;
}

/** The new window. After a fault outside the widgets it loads itself again, and after some faults in a row it shows the fault. */
function Page() {
  const address = engineAddress();
  const stay = createStay("url" in address ? address.url.href : address.unusable);
  const fault = () => (
    <main class="f-desk">
      <div class="f-window" role="alert"><Notice thing="Window" wrong="stopped again"><Button label="Reload the window" onPress={stay.again} /></Notice></div>
    </main>
  );
  if (stay.stopped) return fault();
  return (
    <ErrorBoundary fallback={(error) => {
      console.error(error);
      return stay.loadAfterFault() ? undefined : fault();
    }}>
      <Connected stay={stay} />
    </ErrorBoundary>
  );
}

render(() => <Page />, document.getElementById("root")!);
