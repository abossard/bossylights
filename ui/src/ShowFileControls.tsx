import { createSignal, For, onCleanup, Show } from "solid-js";
import type { Engine, SaveRequest } from "./engine";
import type { ShowFile } from "./engine-api";
import { Button, Confirm, Field, Form, Note, offWith, Row, View } from "./kit/index";
import { copyTime, LOST_AT_QUIT, nativeShowPath, saveError, showTrouble, type Picture } from "./picture";
import { refusalWords } from "./refusals";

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

/** The line that says how the show file is, and while the desk works on it, what the desk does. */
const STATUS = "show-file-status";

function ConnectedShowFile(props: { show: ShowFile; name: string | null | undefined; save: Engine["save"]; quit: Engine["quit"]; lost: Picture["lost_at_quit"]; recent: string[]; copies: Picture["copies"] }) {
  const trouble = () => showTrouble(props.show);
  const [activity, setActivity] = createSignal<"ready" | "picking" | "saving" | "opening">("ready");
  const [choice, setChoice] = createSignal<Choice>("Save as");
  const [path, setPath] = createSignal<string>(); // defined while the browser file form is open
  const [refusal, setRefusal] = createSignal<{ reason?: string; of?: SaveRequest }>({});
  /** The reason of the last refusal. An autosave after a failed Retry save can recover without another press here. */
  const reason = () => (refusal().of === "RetrySave" && props.show === "Kept" ? undefined : refusal().reason);
  /** What the desk does now. The status line says it one time for all controls, so no control changes its size. */
  const busy = () => ({ ready: undefined, picking: "Choosing a file…", saving: "Saving…", opening: "Opening…" })[activity()];
  const off = () => offWith(busy() === undefined ? undefined : { by: STATUS });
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
    setRefusal({ reason: refusalWords(reply) ?? saveError(reply), of: request });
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

  function submit() {
    const file = path();
    if (!file) return setRefusal({ reason: "Type the path" });
    void save(request(choice(), file));
  }

  return (
    <View
      name="Show file"
      refused={reason() ?? (props.copies?.failed && props.show === "Kept" ? "Could not write a copy of the show. The show file is saved." : undefined)}
    >
      <Row>
        <Show when={path() === undefined}>
          <Button label="New…" {...off()} onPress={() => void choose("New")} />
          <Button label="Open…" {...off()} onPress={() => void choose("Open")} />
          <Button label="Save as…" {...off()} onPress={() => void choose("Save as")} />
          <Show when={props.show === "NotSaved"}>
            <Button label="Retry save" {...off()} onPress={() => void save("RetrySave")} />
          </Show>
        </Show>
        <ShowName name={props.name} />
        <Note role="status" id={STATUS} {...(busy() === undefined && { colour: trouble() === undefined ? "ok" : "danger" })}>{busy() ?? trouble() ?? "Autosave on"}</Note>
      </Row>
      <Show
        when={path() !== undefined}
        fallback={
          <>
            <Show when={props.recent.length > 0}>
              <Row label="Recent files">
                <Note>Recent files</Note>
                <For each={props.recent}>{(file) => {
                  const name = fileName(file);
                  const repeated = () => props.recent.some((other) => other !== file && fileName(other) === name);
                  return <Button label={name} sub={repeated() ? file : undefined} {...off()} onPress={() => void save({ OpenShow: { path: file } })} />;
                }}</For>
              </Row>
            </Show>
            <Show when={props.copies?.times.length}>
              <Row label="Copies">
                <Note>Copies</Note>
                <For each={props.copies?.times}>{(time) => <Button label={copyTime(time)} {...off()} onPress={() => void choose({ copy: time })} />}</For>
              </Row>
            </Show>
          </>
        }
      >
        <Form send={submitted()} hint="Enter a full path ending in .bossylights." {...off()} onSend={submit} onCancel={cancel}>
          <Field kind="text" label={field()} value={path() ?? ""} clears saves="each letter" {...off()} onText={(text) => { setPath(text); setRefusal({}); }} />
        </Form>
      </Show>
      <Row>
        <Confirm colour="danger" label="Quit Bossylights" again="Press again to quit: all outputs go dark" says={props.lost ? LOST_AT_QUIT[props.lost] : undefined} onPress={() => void props.quit()} />
      </Row>
    </View>
  );
}

/** The name of the open show. */
function ShowName(props: { name: string | null | undefined }) {
  return <Show when={props.name}>{(name) => <b data-testid="open-show">{name()}</b>}</Show>;
}

/** The view Show file. With no show from the engine it says only that the desk does not know the state of the show file. */
export function ShowFileControls(props: { engine: Engine }) {
  const name = () => props.engine.picture()?.show_name;
  return (
    <Show
      when={props.engine.ready() && props.engine.picture()?.show}
      fallback={
        <View name="Show file">
          <Row>
            <ShowName name={name()} />
            <Note role="status">Save status unknown</Note>
          </Row>
        </View>
      }
    >
      {(show) => <ConnectedShowFile show={show()} name={name()} save={props.engine.save} quit={props.engine.quit} lost={props.engine.picture()?.lost_at_quit} recent={props.engine.picture()?.recent_files ?? []} copies={props.engine.picture()?.copies} />}
    </Show>
  );
}
