// The page of the new window. It gives the tables of the widgets, the actions and the layouts to the fabric.
import { createEffect, createMemo, ErrorBoundary, on, onCleanup } from "solid-js";
import { render } from "solid-js/web";
import { connectEngine, engineAddress } from "./engine";
import { Desk } from "./fabric/Desk";
import type { Tables } from "./fabric/tables";
import { Button, Note } from "./kit/index";
import { createStay, type Stay } from "./stay";
import { ACTIONS } from "./widgets/actions";
import { WIDGETS } from "./widgets/index";
import { DOCK, LAYOUTS } from "./widgets/layouts";
import { TOURS } from "./widgets/tours";

const TABLES: Tables = { widgets: WIDGETS, actions: ACTIONS, layouts: LAYOUTS, dock: DOCK, tours: TOURS };

function Connected(props: { stay: Stay }) {
  const engine = connectEngine(engineAddress());
  onCleanup(engine.close);
  /** No engine answers. It is false during the first try. */
  const lost = createMemo<boolean>((was) => !engine.ready() && (was || (engine.connection() !== "connecting" && engine.connection() !== "connected")), false);
  const show = createMemo(() => engine.picture()?.show_id ?? 0);
  createEffect(() => { document.title = engine.picture()?.show_name ? `${engine.picture()?.show_name} - Bossylights` : "Bossylights"; });
  const drawn = createMemo(() => engine.picture() !== undefined);
  createEffect(() => drawn() && props.stay.keep({ show_id: show(), layout: "Show", page: 1 }));
  // A new show starts with a new fabric: the numbers of its fixtures can be those of the show before it.
  const desk = createMemo(on(show, (id) => <Desk engine={engine.forShow(id)} tables={TABLES} lost={lost()} />));
  return <>{desk()}</>;
}

/** The new window. After a fault outside the widgets it loads itself again, and after some faults in a row it shows the fault. */
function Page() {
  const address = engineAddress();
  const stay = createStay("url" in address ? address.url.href : address.unusable);
  const fault = () => (
    <main class="f-desk">
      <Note colour="danger" role="alert">The desk stopped again after each start. This does not stop the output.</Note>
      <Button label="Show the desk again" onPress={stay.again} />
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
