import { createEffect, createSignal, on, onCleanup, Show } from "solid-js";
import type { Engine, SaveRequest } from "./engine";
import type { ShowFile } from "./engine-api";
import { Button } from "./kit/index";
import { Unread } from "./PlaybackControls";
import { nativeShowPath, saveError, showTrouble } from "./picture";

/** This window can pick a local file for its own desktop engine. A browser names a file on its engine's machine. */
type PickerWindow = Window & { __BOSSYLIGHTS_PICK_SHOW__?: () => Promise<string | null> };

function ConnectedShowFile(props: { show: ShowFile; save: Engine["save"] }) {
  const trouble = () => showTrouble(props.show);
  const [activity, setActivity] = createSignal<"ready" | "picking" | "saving">("ready");
  const [path, setPath] = createSignal<string>(); // defined while the browser file form is open
  const [error, setError] = createSignal<string>();
  const busy = () => ({ ready: undefined, picking: "Choosing a file…", saving: "Saving…" })[activity()];
  // Autosave after a later edit can recover without another press here.
  createEffect(on(() => props.show === "Kept", (kept) => { if (kept) setError(undefined); }, { defer: true }));
  // A chooser can outlive its socket. Its result belongs to the engine that opened it.
  let connected = true;
  onCleanup(() => { connected = false; });

  async function save(request: SaveRequest) {
    if (!connected || activity() === "saving") return;
    setActivity("saving");
    setError(undefined);
    const reply = await props.save(request);
    if (!connected) return;
    setActivity("ready");
    setError(saveError(reply));
    if (reply === "Accepted") setPath(undefined);
  }

  async function choose() {
    if (activity() !== "ready") return;
    setError(undefined);
    const picker = (window as PickerWindow).__BOSSYLIGHTS_PICK_SHOW__;
    if (!picker || new URLSearchParams(location.search).has("engine")) {
      setPath("");
      return;
    }
    setActivity("picking");
    let selected: string | null;
    try {
      selected = await picker();
    } catch {
      if (connected) {
        setError("Could not open the file chooser. Try Save as again.");
        setActivity("ready");
      }
      return;
    }
    if (!connected) return;
    setActivity("ready");
    if (selected !== null) await save({ SaveShowAs: { path: nativeShowPath(selected) } });
  }

  function cancel() {
    setPath(undefined);
    setError(undefined);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const file = path();
    if (file !== undefined) void save({ SaveShowAs: { path: file } });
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
            <Button label="Save as…" off={busy()} onPress={() => void choose()} />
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
            <span class="k-field-label">New file on the engine</span>
            <input id="show-file-path" class="k-input" type="text" required autofocus
              aria-describedby="show-file-hint" value={path() ?? ""} disabled={!!busy()}
              onInput={(event) => { setPath(event.currentTarget.value); setError(undefined); }} />
          </label>
          <small class="label" id="show-file-hint">Enter a full path ending in .bossylights.</small>
          <div class="save-actions">
            <button type="submit" class="k-btn is-filled" data-kind="action" data-colour="plain" disabled={!!busy()}>
              {activity() === "saving" ? "Saving…" : "Save here"}
            </button>
            <Button label="Cancel" off={busy()} onPress={cancel} />
          </div>
        </form>
      </Show>
      <Show when={error()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
    </>
  );
}

export function ShowFileControls(props: { engine: Engine }) {
  return (
    <section class="show-file" aria-label="Show file">
      <Show when={props.engine.ready() && props.engine.picture()?.show} fallback={<p class="save-status" role="status">Save status unknown</p>}>
        {(show) => <ConnectedShowFile show={show()} save={props.engine.save} />}
      </Show>
      <Unread engine={props.engine} place="Show file" />
    </section>
  );
}
