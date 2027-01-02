import { Show } from "solid-js";
import { createEngineDesk } from "../fabric/engine";
import { useInside } from "../fabric/store";
import { Status } from "../kit/index";

/** "LED bar: Not connected": a long name is cut, and the error stays complete. In a narrow widget the error comes first. */
const Says = (props: { says: string }) => {
  const end = () => Math.max(props.says.lastIndexOf(": "), 0);
  return <><span class="w-rig-of">{props.says.slice(0, end())}<span class="w-rig-colon">{end() > 0 ? ": " : ""}</span></span><span>{props.says.slice(end() > 0 ? end() + 2 : 0)}</span></>;
};

/** The first error of the rig, or OK. A press opens Doctor over the button. A controller that VirtualDJ also uses has its own line, and a press on it opens I/O. */
export function RigState() {
  const { edit, part } = useInside();
  const { rig, shared } = part(createEngineDesk);
  const isOpen = () => { const mode = edit.mode(); return mode.is === "menu" && mode.widget === "doctor"; };
  return (
    <div class="w-rig-state">
      <Show when={rig().says !== shared()?.name}>
        <button type="button" class="w-rig" data-opens aria-expanded={isOpen()} title={rig().says} onClick={({ currentTarget }) => edit.toggleMenu(currentTarget.getBoundingClientRect().left / document.body.clientWidth, "doctor")}>
          <Status kind="lamp" name={rig().more ? `Rig: ${rig().more}` : "Rig"} colour={rig().lamp} label={<Says says={rig().says} />} />
        </button>
      </Show>
      <Show when={shared()}>{(error) => <button type="button" class="w-rig" title={error().name} onClick={() => error().press()}><Status kind="lamp" colour="warn" label={<Says says={error().name} />} /></button>}</Show>
    </div>
  );
}
