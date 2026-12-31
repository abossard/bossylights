import { createEngineDesk } from "../fabric/engine";
import { useInside } from "../fabric/store";
import { Status } from "../kit/index";

/** The first error of the rig, or OK. A press opens Doctor over the button. */
export function RigState() {
  const { edit, part } = useInside();
  const { rig } = part(createEngineDesk);
  /** "LED bar: Not connected": a long name is cut, and the error stays complete. */
  const label = () => { const { says } = rig(), end = says.lastIndexOf(": ") + 1; return end === 0 ? says : <><span class="w-rig-of">{says.slice(0, end)}</span>{says.slice(end)}</>; };
  const isOpen = () => { const mode = edit.mode(); return mode.is === "menu" && mode.widget === "doctor"; };
  return (
    <button type="button" class="w-rig" data-opens aria-expanded={isOpen()} title={rig().says} onClick={({ currentTarget }) => edit.toggleMenu(currentTarget.getBoundingClientRect().left / document.body.clientWidth, "doctor")}>
      <Status kind="lamp" name={rig().more ? `Rig: ${rig().more}` : "Rig"} colour={rig().lamp} label={label()} />
    </button>
  );
}
