import { createSignal, For, onCleanup, Show } from "solid-js";
import type { Engine, SaveRequest } from "./engine";
import type { ShowFile } from "./engine-api";
import { Button } from "./kit/index";
import { Unread } from "./PlaybackControls";
import { copyTime, nativeShowPath, saveError, showTrouble, type Picture } from "./picture";

/** This window can pick a local file for its own desktop engine. A browser names a file on its engine's machine. */
type PickerWindow = Window & { __BOSSYLIGHTS_PICK_SHOW__?: (open: boolean, title: string) => Promise<string | null> };
type Choice = "Open" | "New" | "Save as" | { copy: number };

function request(choice: Choice, path: string): SaveRequest {
  switch (choice) {
    case "Open": return { OpenShow: { path } };
    case "New": return { NewShow: { path } };
    case "Save as": return { SaveShowAs: { path } };
    default: return { RecoverCopy: { copy: choice.copy, path } };
  }
}

/** The words of the button that the choice comes from. */
const words = (choice: Choice) => (typeof choice === "object" ? "Open copy" : choice);

/** The words that tell the operator which copy opens: the newest copy moves all others of the list by one place. */
const copyWords = (time: number) => `New file for the copy of ${copyTime(time)}`;

/** The title of the file chooser of the app. */
function title(choice: Choice): string {
  if (typeof choice === "object") return copyWords(choice.copy);
  return choice === "Open" ? "Open a show file" : "Save a new show file";
}

const fileName = (path: string) => path.split(/[\\/]/).at(-1) ?? path;

function ConnectedShowFile(props: { show: ShowFile; save: Engine["save"]; recent: string[]; copies: Picture["copies"] }) {
  const trouble = () => showTrouble(props.show);
  const [activity, setActivity] = createSignal<"ready" | "picking" | "saving" | "opening">("ready");
  const [choice, setChoice] = createSignal<Choice>("Save as");
  const [path, setPath] = createSignal<string>(); // defined while the browser file form is open
  const [refusal, setRefusal] = createSignal<{ reason?: string; of?: SaveRequest }>({});
  /** The reason of the last refusal. An autosave after a failed Retry save can recover without another press here. */
  const reason = () => (refusal().of === "RetrySave" && props.show === "Kept" ? undefined : refusal().reason);
  const busy = () => ({ ready: undefined, picking: "Choosing a file…", saving: "Saving…", opening: "Opening…" })[activity()];
  // A chooser can outlive its socket. Its result belongs to the engine that opened it.
  let connected = true;
  onCleanup(() => { connected = false; });

  /** Whether the chosen copy is no longer in the list. Then another name does not help, and the operator chooses again. */
  const copyGone = () => {
    const chosen = choice();
    return typeof chosen === "object" && !props.copies?.times.includes(chosen.copy);
  };

  async function save(request: SaveRequest) {
    if (!connected || activity() !== "ready") return;
    setActivity(typeof request === "object" && ("OpenShow" in request || "RecoverCopy" in request) ? "opening" : "saving");
    setRefusal({});
    const reply = await props.save(request);
    if (!connected) return;
    setActivity("ready");
    setRefusal({ reason: saveError(reply), of: request });
    if (reply === "Accepted" || copyGone()) setPath(undefined);
  }

  async function choose(action: Choice) {
    if (activity() !== "ready") return;
    setChoice(action);
    setRefusal({});
    const picker = (window as PickerWindow).__BOSSYLIGHTS_PICK_SHOW__;
    if (!picker || new URLSearchParams(location.search).has("engine")) {
      setPath("");
      return;
    }
    setActivity("picking");
    let selected: string | null;
    try {
      selected = await picker(action === "Open", title(action));
    } catch {
      if (connected) {
        setRefusal({ reason: `Could not open the file chooser. Try ${words(action)} again.` });
        setActivity("ready");
      }
      return;
    }
    if (!connected) return;
    setActivity("ready");
    if (selected !== null) await save(request(action, action === "Open" ? selected : nativeShowPath(selected)));
  }

  const field = () => {
    const chosen = choice();
    if (typeof chosen === "object") return copyWords(chosen.copy);
    return chosen === "Save as" ? "New file on the engine" : "Show file";
  };
  const submitted = () => (choice() === "Save as" ? "Save here" : words(choice()));

  function cancel() {
    setPath(undefined);
    setRefusal({});
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const file = path();
    if (file !== undefined) void save(request(choice(), file));
  }

  return (
    <>
      <div class="save-summary">
        <p class="save-status" classList={{ trouble: !!trouble(), kept: !trouble() }} role="status">{trouble() ?? "Autosave on"}</p>
        <Show when={path() === undefined}>
          <div class="save-actions">
            <Show when={props.show === "NotSaved"}>
              <Button label="Retry save" off={busy()} onPress={() => void save("RetrySave")} />
            </Show>
            <Button label="New…" off={busy()} onPress={() => void choose("New")} />
            <Button label="Open…" off={busy()} onPress={() => void choose("Open")} />
            <Button label="Save as…" off={busy()} onPress={() => void choose("Save as")} />
          </div>
        </Show>
      </div>
      <Show when={path() !== undefined}>
        <form class="save-form" onSubmit={submit} onKeyDown={(event) => {
          if (event.key === "Escape" && activity() === "ready") {
            event.preventDefault();
            cancel();
          }
        }}>
          <label class="k-field" for="show-file-path">
            <span class="k-field-label">{field()}</span>
            <input id="show-file-path" class="k-input" type="text" required autofocus
              aria-describedby="show-file-hint" value={path() ?? ""} disabled={!!busy()}
              onInput={(event) => { setPath(event.currentTarget.value); setRefusal({}); }} />
          </label>
          <small class="label" id="show-file-hint">Enter a full path ending in .bossylights.</small>
          <div class="save-actions">
            <button type="submit" class="k-btn is-filled" data-kind="action" data-colour="plain" disabled={!!busy()}>
              {busy() ?? submitted()}
            </button>
            <Button label="Cancel" off={busy()} onPress={cancel} />
          </div>
        </form>
      </Show>
      <Show when={reason()}>{(text) => <p class="refusal" role="alert">{text()}</p>}</Show>
      <Show when={props.copies?.failed && props.show === "Kept"}><p class="refusal" role="alert">Could not write a copy of the show. The show file is saved.</p></Show>
      <Show when={path() === undefined && props.recent.length > 0}>
        <div role="group" aria-label="Recent files" class="save-actions recent-files">
          <span class="label">Recent files</span>
          <For each={props.recent}>{(file) => {
            const name = fileName(file);
            const repeated = () => props.recent.some((other) => other !== file && fileName(other) === name);
            return <Button label={name} sub={repeated() ? file : undefined} off={busy()} onPress={() => void save({ OpenShow: { path: file } })} />;
          }}</For>
        </div>
      </Show>
      <Show when={path() === undefined && props.copies?.times.length}>
        <div role="group" aria-label="Copies" class="save-actions recent-files">
          <span class="label">Copies</span>
          <For each={props.copies?.times}>{(time) => <Button label={copyTime(time)} off={busy()} onPress={() => void choose({ copy: time })} />}</For>
        </div>
      </Show>
    </>
  );
}

export function ShowFileControls(props: { engine: Engine }) {
  return (
    <section class="show-file" aria-label="Show file">
      <Show when={props.engine.picture()?.show_name}>{(name) => <p class="open-show" data-testid="open-show">{name()}</p>}</Show>
      <Show when={props.engine.ready() && props.engine.picture()?.show} fallback={<p class="save-status" role="status">Save status unknown</p>}>
        {(show) => <ConnectedShowFile show={show()} save={props.engine.save} recent={props.engine.picture()?.recent_files ?? []} copies={props.engine.picture()?.copies} />}
      </Show>
      <Unread engine={props.engine} place="Show file" />
    </section>
  );
}
