import { createEngineDesk } from "../fabric/engine";
import { useInside } from "../fabric/store";
import { Status } from "../kit/index";

/** The first fault of the rig, or OK. A press opens Doctor over the button. */
export function RigState() {
  const { edit, part } = useInside();
  const { rig } = part(createEngineDesk);
  const isOpen = () => { const mode = edit.mode(); return mode.is === "menu" && mode.widget === "doctor"; };
  return (
    <button type="button" class="w-rig" aria-expanded={isOpen()} title={rig().says} onClick={({ currentTarget }) => edit.toggleMenu(currentTarget.getBoundingClientRect().left / document.body.clientWidth, "doctor")}>
      <Status kind="lamp" name={rig().more ? `Rig: ${rig().more}` : "Rig"} colour={rig().lamp} label={rig().says} />
    </button>
  );
}
