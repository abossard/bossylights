import { KEYS } from "../fabric/keys";
import { Press } from "../fabric/Press";
import { useFabric } from "../fabric/store";
import { WORDS } from "../refusals";

/** Takes the last change of the show back, and does it again. Each button says what the change did, and Undo says when it changes the light now. */
export function Undo() {
  const { live, act } = useFabric();
  return (
    <div class="w-slot w-undo">
      <Press label={live().undo ?? "Nothing"} says="Undo" sub={`${live().undoLive ? "Undo live" : "Undo"} ${KEYS.Undo}`} title={live().undoLive ? `${live().undo}. This changes the DMX output now` : live().undo ?? WORDS.NothingToUndo} off={live().off("Undo")} onPress={() => act("Undo")} />
      <Press label={KEYS.Redo} says="Redo" sub="Redo" title={live().redo ?? WORDS.NothingToRedo} off={live().off("Redo")} onPress={() => act("Redo")} />
    </div>
  );
}
