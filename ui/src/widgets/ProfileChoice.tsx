import { createMemo, createResource, createSignal, For, onMount, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { Button, Field } from "../kit/index";

const readable = ({ maker, name }: { maker: string; name: string }) => `${maker} ${name}`.trim();
/** The name that a profile file gives itself. The engine reads the file and says what is wrong in it. */
const nameIn = (text: string, file: string): string => {
  try {
    const { name } = JSON.parse(text) as { name?: unknown };
    if (typeof name === "string") return name;
  } catch { /* the engine names the line */ }
  return file;
};

/** The profile of the controller: a search by maker and model, or a file. */
export function ProfileChoice() {
  const { io } = useFabric();
  const [open, setOpen] = createSignal(false);
  const [text, setText] = createSignal("");
  const [profiles] = createResource(open, () => io.profiles());
  const now = () => io.controller()?.profile ?? "";
  const hits = createMemo(() => { const words = text().toLowerCase().split(/\s+/); return (profiles() ?? []).filter((each) => words.every((word) => readable(each).toLowerCase().includes(word))); });
  const pick = (name: string, own?: string) => { setOpen(false); setText(""); void io.setProfile(name, own); };
  let file!: HTMLInputElement;
  const load = async () => {
    const [chosen] = file.files ?? [];
    file.value = "";
    if (!chosen) return;
    const own = await chosen.text();
    pick(nameIn(own, chosen.name), own);
  };
  let search!: HTMLDivElement;
  const Search = () => { onMount(() => search.querySelector("input")?.focus()); return <div ref={(element) => { search = element; }}><Field kind="search" label="Search a manufacturer or a model" value={text()} onText={setText} /></div>; };
  return (
    <div class="w-profile" onKeyDown={(event) => { if (event.key === "Escape" && open()) { event.stopPropagation(); setOpen(false); } }}>
      <div class="w-groups"><span class="k-field-label">Profile</span><Button label={now()} says={`Profile: ${now()}`} state={open() ? "on" : "off"} kind="toggle" onPress={() => setOpen(!open())} /></div>
      <Show when={open()}>
        <Search />
        <div class="w-profiles" role="listbox" aria-label="Profiles">
          <For each={hits()} fallback={<p class="w-none">{profiles.loading ? "Reading the profiles" : "No profile has this name. Generic MIDI works with each controller."}</p>}>
            {(each) => <button type="button" role="option" aria-label={readable(each)} aria-selected={each.name === now()} onClick={() => pick(each.name)}><b>{each.name}</b><small>{each.maker || "The controls that you press"}</small></button>}
          </For>
        </div>
        <Button label="Load a profile" onPress={() => file.click()} />
        <small>The controls of 32 models come from the input profiles of Q Light Controller Plus, copyright the QLC+ authors, Apache License 2.0. Only names, kinds and channels are in use.</small>
      </Show>
      <input ref={(element) => { file = element; }} type="file" accept=".json,application/json" hidden aria-label="Profile file" onChange={() => void load()} />
    </div>
  );
}
