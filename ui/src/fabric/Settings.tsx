// The dialog Settings: what belongs to this computer and not to the show file.
import { onCleanup, onMount } from "solid-js";
import type { Engine } from "../engine";
import type { Musicky } from "../picture";
import { Button, Field, named, Picker } from "../kit/index";
import { listen } from "./drag";
import { NO_SELECTOR, selectorNow } from "./song";
import { useInside } from "./store";

type Derived = Musicky["analysis"];

/** What a folder below the Musicky folder has, in words. */
const said = ({ songs }: Derived) => {
  if (songs === "NotFound") return "Folder not found";
  if (songs === "Unread") return "Folder: not readable";
  return `Songs: ${songs.Count}`;
};
const NOT_SAVED = "Setting: not saved";

export function Settings(props: { engine: Engine }) {
  const { failed, files, settings, say } = useInside();
  let box: HTMLDivElement | undefined;
  const musicky = () => props.engine.picture()?.musicky;
  /** The control that had the keys before the dialog. */
  const before = document.activeElement;
  onMount(() => box!.querySelector("input")?.select());
  onMount(() => box!.querySelector("input")?.focus());
  onCleanup(() => { if (before instanceof HTMLElement && before.isConnected) before.focus(); });
  listen("pointerdown", ({ target }) => { if (!(target instanceof Node && box!.contains(target))) settings.setOpen(false); });
  const set = async (folder: string | null) => ((await props.engine.setMusickyFolder(folder)) === "Accepted" ? undefined : NOT_SAVED);
  const select = async () => {
    const [folder] = (await selectorNow()!(true, "Select the Musicky folder")) ?? [];
    const why = folder === undefined ? undefined : await set(folder);
    if (why !== undefined) say(why);
  };
  const derived = (name: string, of: () => Derived | undefined) => (
    <div role="group" aria-label={name}>
      <h4>{name}</h4>
      <p>{of()?.path}</p>
      <p role="status" data-fault={typeof of()?.songs === "string" ? "" : undefined}>{of() ? said(of()!) : ""}</p>
    </div>
  );
  return (
    <div class="f-over f-settings" role="dialog" aria-label="Settings" ref={(element) => { box = element; }}>
      <header><h3>Settings</h3><Button local label="Close" onPress={() => settings.setOpen(false)} /></header>
      <Field kind="text" saves="enter or leave" clears label="Musicky folder" value={musicky()?.folder ?? ""} onText={set} />
      <div class="f-settings-do">
        <Button label="Select…" off={selectorNow() ? undefined : NO_SELECTOR} onPress={() => void select().catch(failed)} />
        <Button label="Use the default folder" off={musicky()?.is_default ? "Default folder: in use" : undefined} onPress={() => void set(null).then((why) => why && say(why))} />
      </div>
      {derived("Analysis", () => musicky()?.analysis)}
      {derived("Corrections", () => musicky()?.corrections)}
      <Picker kind="segments" label="Confirm before New, Open and Quit" options={named(["Off", "On"])} picked={files.confirms() ? "On" : "Off"} onPick={(word) => files.setConfirms(word === "On")} />
    </div>
  );
}
