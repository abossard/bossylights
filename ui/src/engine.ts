// The only file that talks to the engine: the ports and timers live here.
// The UI sees one port (port.ts), whichever engine is behind it.
// What happens next is decided by the state machine in connection.ts; what the
// engine reported is kept by picture.ts.
import { batch, createEffect, createMemo, createSignal, onCleanup, untrack, type Accessor, on } from "solid-js";
import { pickEngine, start, transition, type Address, type Connection, type ConnectionEvent, type Effect } from "./connection";
import type { ChannelNumbers, Command, ButtonFunction, MappingAction, NewFixture, Reply, Request, SongDetail, SongLight, Waveform } from "./engine-api";
import { decode, outputWaits, receive, type Picture } from "./picture";
import { engineAnswer, type EngineAnswer, type EngineAsks } from "./incidents";
import type { OpenPort, Port } from "./port";
import type { OtherTake } from "./take";
import type { Choices } from "./fabric/things";
import { watchPresses } from "./press-time";
import { socketPort } from "./socket-port";

/** What the operator changes of the session log. */
export type DoctorAct = Extract<Request, { Doctor: unknown }>["Doctor"];
/** The times and the numbers that each running part of the engine reports. */
export type EngineLoad = Extract<Reply, { Load: unknown }>["Load"];
export type LogSetting = Extract<Request, { SessionLog: unknown }>["SessionLog"];
export type SaveRequest = Extract<Request, "RetrySave" | { SaveShowAs: unknown } | { NewShow: unknown } | { OpenShow: unknown } | { RecoverCopy: unknown } | { RenameShow: unknown }>;

/** What a window watches, and the message for 1 of its topics (`Watch`). `Choices` is a local type until the engine has it (harness/out/b4/values/slice2/CONTRACT.md). */
export type Topics = (Extract<Request, { Watch: unknown }>["Watch"]["topics"][number] | { id: number; choices: { kind: "Fixture" | "Group"; id: number }[] })[];
/** The cue stacks and the cues, as the engine tells them, and the edits of them. */
export type ShowThings = Extract<Reply, { Things: unknown }>["Things"];
export type ShowEdits = Extract<Request, { Change: unknown }>["Change"]["edits"];
export type TopicAnswer = Extract<Reply, { Light: unknown }> | { Choices: Choices };

/** What the hand did with a control of the programmer. The engine finds the selected fixtures and the other parts of the value (INTENT-ONLY). */
export type Act = Extract<Request, { Program: unknown }>["Program"]["act"];

/** A press in the programmer. The engine has the rules of a press: they are the same for each window and the MIDI controller (APC-PROGRAMMER). */
export type SelectPress = Extract<Request, { Select: unknown }>["Select"]["press"];

export interface Engine {
  picture: Accessor<Picture | undefined>;
  connection: Accessor<Connection>;
  /** The current port delivered its first full picture. */
  ready: Accessor<boolean>;
  /** The last engine stopped because of a quit, and not by a fault. It stays true until the first picture of the next engine. */
  stopped: Accessor<boolean>;
  /** Replies follow command order. A lost connection retires its requests with undefined. Edits one after the other with one `step` are one change for Undo. */
  command: (command: Command, step?: number) => Promise<Reply | undefined>;
  /** Stores a screen: its name and its text, which the engine never reads. With no id it is a new one, and the reply has its id. `quiet`: it is no step of Undo. */
  putScreen: (screen: { screen: number | null; name: string; data: string; quiet: boolean }) => Promise<Reply | undefined>;
  removeScreen: (screen: number) => Promise<Reply | undefined>;
  /** A number for the `step` of the edits that are one change for Undo. */
  newStep: () => number;
  /** The number of the drag, the press or the held key of now: the values of 1 gesture are 1 step. */
  gesture: () => number;
  /** For a command that waits for an answer of the engine: call it in the press, and call the function that it gives right before the command. The session log then has the time from the press on. */
  keepPress: () => () => void;
  save: (request: SaveRequest) => Promise<Reply | undefined>;
  /** The engine tries to save the show, makes all outputs dark and ends. A save that fails does not stop it. */
  quit: () => Promise<Reply | undefined>;
  /** One observation for all the output lines, while the view shows. */
  observeOutputs: (visible: Accessor<boolean>) => Accessor<ReadonlyMap<number, string> | undefined>;
  /** The load of each running part of the engine, while a view shows it. */
  observeLoad: (visible: Accessor<boolean>) => Accessor<EngineLoad | undefined>;
  /** What is not as usual in the engine, while the view Engine shows. */
  observeEngine: (visible: Accessor<boolean>, question: Accessor<EngineAsks>) => Accessor<EngineAnswer | undefined>;
  /** The last bytes that the device of this output took. Counts outputs from 1. */
  sent: (output: number) => Promise<Reply | undefined>;
  /** The fixture types of the library that match a text. */
  search: (text: string) => Promise<Reply | undefined>;
  /** All fixture types of the library, each with the mode for a new fixture. */
  types: () => Promise<Reply | undefined>;
  /** The modes of one fixture type of the library, each with the name and the function of its channels. */
  fixtureType: (maker: string, model: string) => Promise<Reply | undefined>;
  /** Each channel of a patched fixture with its rules, in cells. */
  controls: (fixture: number) => Promise<Reply | undefined>;
  /** What gives a channel its value at the output now: the programmer, a cue stack and its cue, or its home value (M1). */
  /** Where `quantity` times `of` would go: the first one at the first free place from `from` on, or with none where the engine selects. */
  places: (of: NewFixture, quantity: number, from?: ChannelNumbers) => Promise<Reply | undefined>;
  why: (channel: ChannelNumbers) => Promise<Reply | undefined>;
  /** The lowest and the highest byte of a channel in each 250 ms of the last 60 s, the newest last. */
  channelHistory: (channel: ChannelNumbers) => Promise<Reply | undefined>;
  /** The files and the modes of the fixture library that the engine cannot read. */
  failures: () => Promise<Reply | undefined>;
  /** The FX scripts of the script folders, as they are at this question. */
  fxScripts: () => Promise<Reply | undefined>;
  /** Stores the text of a script file for the operator. The answer has all scripts, and why this one is not stored. */
  addFxScript: (file: string, text: string) => Promise<Reply | undefined>;
  /** The body of each fixture, which changes only with the patch. */
  bodies: () => Promise<Reply | undefined>;
  /** The light of each fixture in the newest frame. Ask only for a view that shows light (`createLights`). */
  lights: () => Promise<Reply | undefined>;
  /** What a script draws to an example of music: 3 bytes with the columns, the rows and the pictures of 1 second, then red, green and blue of each cell of each picture. */
  fxFilm: (file: string) => Promise<Uint8Array | undefined>;
  /** What this window watches from now on, in place of the topics before. Each answer comes to `onTopic`, and again when it changes. In the new window only fabric/watch.ts calls it: it joins the topics of all widgets. */
  watch: (topics: Topics) => Promise<Reply | undefined>;
  /** Hears each answer to a topic until the owner of the call goes. */
  onTopic: (hear: (answer: TopicAnswer) => void) => void;
  /** This connection draws the Visualizer in its own window until it ends. The engine refuses it while another one does. */
  /** Hears the things of the show with their ids: all of them first, and then each change. */
  onThings: (hear: (things: ShowThings) => void) => void;
  /** Changes cue stacks and cues by their ids: all edits or none. Changes with one `step` are one change for Undo. */
  change: (edits: ShowEdits, step?: number) => Promise<Reply | undefined>;
  /** The MIDI profiles that the operator can select. */
  profiles: () => Promise<Reply | undefined>;
  /** The controls of the MIDI controller with this id in the show. */
  profileControls: (input: number) => Promise<Reply | undefined>;
  /** A press on a button with this function, as a control of a MIDI controller does it. */
  doFunction: (deed: ButtonFunction) => Promise<Reply | undefined>;
  /** Tests the MIDI controller with this id, or ends the tests. */
  testController: (input: number, test: { functions_off: boolean; leds: boolean }) => Promise<Reply | undefined>;
  holdVisualizer: () => Promise<Reply | undefined>;
  /** How this window drew the Visualizer in the last second in 2D or in 3D, for the load. With the rate `null` it does not show in this way. */
  visualizerDrew: (drew: Extract<Request, { VisualizerDrew: unknown }>["VisualizerDrew"]) => Promise<Reply | undefined>;
  /** The picture that the script of an FX shows in the last frame. Counts cues and FX from 1. */
  fxPicture: (fx: { stack: number; cue: number; at: number }) => Promise<Reply | undefined>;
  /** The cue that controls each value that the programmer holds, below the programmer: the list of Update. */
  updateSources: () => Promise<Reply | undefined>;
  /** Adds each audio file of a folder on the engine to the Song list. */
  addFolder: (path: string) => Promise<Reply | undefined>;
  /** Opens the song at a place of the Song list, counted from 0, with its Playhead at the start. */
  openSong: (song: number) => Promise<Reply | undefined>;
  /** New recording: a song with no file goes into the Song list and opens (SONG-CUES). */
  newRecording: () => Promise<Reply | undefined>;
  /** Save: the engine writes the corrected phases of the open song into the file that Musicky reads too (PHASE-SAVE). */
  saveCorrections: () => Promise<Reply | undefined>;
  /** The Musicky folder of this computer, `null` for the default folder (SETTINGS). */
  setMusickyFolder: (folder: string | null) => Promise<Reply | undefined>;
  /** Play: the Playhead of the open song runs, and the show of the song plays its cue at the Playhead. */
  playSong: () => Promise<Reply | undefined>;
  /** Pause: the Playhead of the open song holds. */
  pauseSong: () => Promise<Reply | undefined>;
  /** Stops the song that plays, with its light. The other cue stacks play on. */
  stopSong: () => Promise<Reply | undefined>;
  /** Jump: the Playhead of the open song takes a song time in ms, forward or back, and keeps its state. */
  jumpSong: (at: number) => Promise<Reply | undefined>;
  /** PERFORM: turns on or off. While it is on, the engine refuses Play, Pause and Jump. */
  performSong: (on: boolean) => Promise<Reply | undefined>;
  /** Record live turns on or off (RECORD-LIVE). */
  recordLive: (on: boolean) => Promise<Reply | undefined>;
  /** The address of the file of the song with this audio hash, for the sound. */
  sound: (hash: string) => string | undefined;
  /** The waveform of the song with this audio hash. `undefined` when the song has none. */
  waveform: (hash: string) => Promise<Waveform | undefined>;
  /** The light of the song with this audio hash at `count` times from `from` to `to`, each in ms. */
  songLight: (hash: string, from: number, to: number, count: number) => Promise<SongLight[] | undefined>;
  /** What each source says about the song with this audio hash. `undefined` when the desk has no data of it. */
  detail: (hash: string) => Promise<SongDetail | undefined>;
  /** The take with this number of the song with this audio hash, for Compare. `undefined` when the song has no such take. */
  take: (hash: string, number: number) => Promise<OtherTake | undefined>;
  /** Play again: the cue stacks that played before the engine ended start again. */
  playAgain: () => Promise<Reply | undefined>;
  /** The desk shows Play again no more, and nothing starts. */
  closePlayAgain: () => Promise<Reply | undefined>;
  /** The desk shows this layout and this page of Execute: the MIDI controller mirrors them. */
  showPlace: (place: { layout: string; page: number; turn: number }) => Promise<Reply | undefined>;
  /** Selects an attribute, a fixture, a group or a page of Channels in the programmer. */
  select: (press: SelectPress) => Promise<Reply | undefined>;
  /** Tells the engine what the hand did in the programmer. All stores of one act are one change for Undo. */
  program: (act: Act, step?: number) => Promise<Reply | undefined>;
  /** The next control of the MIDI controller that fits gets this function (Learn), or the engine waits no more. */
  learn: (action: MappingAction | null) => Promise<Reply | undefined>;
  /** Asks the view Engine once, for example about an earlier time. */
  askEngine: (question: EngineAsks & { at?: number }) => Promise<EngineAnswer | undefined>;
  /** Writes the own file of the rules of the view Engine, or removes it with `null`. */
  writeRules: (text: string | null) => Promise<Reply | undefined>;
  /** Selects what the engine writes in the session log from now on, or the collector that gets it. The file has each line up to now when the engine answers. */
  /** Searches the network now. `searching` of the picture is true until the search ends. */
  searchNetwork: () => Promise<Reply | undefined>;
  logSession: (setting: LogSetting) => Promise<Reply | undefined>;
  /** What the hand did in Doctor (DOCTOR). */
  doctor: (act: DoctorAct) => Promise<Reply | undefined>;
  close: () => void;
}

const RETRY_MS = 1000;
/** The time between 2 looks at whether the engine answers. */
const LOOK_MS = 1000;
/** The page asks at this look with no message, and the engine does not answer when the look SILENT_AT has none either. A page that stood still misses only 1 look. */
const ASK_AT = 2;
const SILENT_AT = 4;
// The time between 2 questions of a view that shows, on the browser clock, even without a picture.
const LOAD_MS = 500;
/** The engine time between 2 messages on a picture that the page drew, at least. */
const DREW_NS = 1e9;

/** The engine's API. `?engine=ws://host:port/api` picks another engine; the desktop shell names its own. */
export function engineAddress(): Address {
  return pickEngine(location.search, (window as { __BOSSYLIGHTS_ENGINE__?: string }).__BOSSYLIGHTS_ENGINE__);
}

/** Gives each message of the MIDI controllers of the engine at `url` to `hear`, on a connection of its own. The result closes it. */
export function hearControllers(url: URL, hear: (text: string) => void): () => void {
  const socket = new WebSocket(new URL("/controller?leds", url));
  socket.onmessage = ({ data }) => hear(String(data));
  return () => socket.close();
}

/** Whether the operator can see the page. */
export function createForeground(): Accessor<boolean> {
  const [foreground, setForeground] = createSignal(!document.hidden);
  const changed = () => setForeground(!document.hidden);
  document.addEventListener("visibilitychange", changed);
  onCleanup(() => document.removeEventListener("visibilitychange", changed));
  return foreground;
}

/** Connects to the engine, subscribes to its state and keeps reconnecting until closed. */
export function connectEngine(address: Address): Engine & { forShow: (id: number) => Engine } {
  /** The address of the file of the song with this audio hash. */
  const sound = (hash: string) => ("url" in address ? new URL(`/song/${hash}`, address.url.href.replace(/^ws/, "http")).href : undefined);
  /** The JSON of `part` of a song, or `undefined` when the engine has none. */
  const ofSong = async <T>(hash: string, part: "waveform" | "detail" | `take/${number}` | `light/${number}/${number}/${number}`) => {
    const at = sound(hash);
    const answer = at === undefined ? undefined : await fetch(`${at}/${part}`);
    return answer?.ok ? ((await answer.json()) as T) : undefined;
  };
  const presses = watchPresses();
  const topicEars = new Set<(answer: TopicAnswer) => void>();
  const thingEars = new Set<(things: ShowThings) => void>();
  const [first, startEffects] = start(address);
  const [picture, setPicture] = createSignal<Picture>();
  const [ready, setReady] = createSignal(false);
  const [stopped, setStopped] = createSignal(false);
  const pending: ((reply: Reply | undefined) => void)[] = [];
  const [connection, setConnection] = createSignal<Connection>(first);
  const open: OpenPort | undefined = "url" in address ? socketPort(address.url) : undefined;
  let port: Port | undefined;
  let opened = false;
  /** The newest request with an answer. Each request before it has its answer when this one has it. */
  let newest: Promise<unknown> = Promise.resolve();
  /** Each request that uses a file and has no answer yet, by what ends it. */
  const filing = new Set<() => void>();
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** The looks since the last message of the engine, and when the page asked. This time is that of the drawing: a test that moves the timers of the page does not move it. */
  let silent = 0;
  let askedAt = 0;
  const drawTime = () => Number(document.timeline.currentTime ?? 0);
  /** The engine time of the last picture that the page told the engine it drew. */
  let drew = -DREW_NS;

  const request = (message: Request) => {
    if (opened) port?.send(message);
  };

  const answered = (message: Request): Promise<Reply | undefined> => {
    if (!ready() || !opened) return Promise.resolve(undefined);
    // The time in the window is only for the traces.
    const ago = untrack(picture)?.session_log.choice === "Traces" ? presses.since() : undefined;
    const answer = new Promise<Reply | undefined>((resolve) => {
      pending.push(resolve);
      request(ago === undefined ? message : { Pressed: { ago, request: message } });
    });
    newest = answer;
    return answer;
  };

  /** A request that uses a file has a connection of its own, because a connection gives its answers in the order of its requests, and macOS can ask the operator about the file for minutes. The changes of the show before it come first. */
  const answeredOfFile = async (message: Request): Promise<Reply | undefined> => {
    await newest;
    if (!ready() || !open) return undefined;
    return new Promise((resolve) => {
      const end = (reply?: Reply) => {
        filing.delete(end);
        files.close();
        resolve(reply);
      };
      const files = open({ opened: () => files.send(message), lost: () => end(), reply: (text) => end(decode(text)) });
      filing.add(end);
    });
  };

  const disconnected = () => {
    opened = false;
    setReady(false);
    for (const answer of pending.splice(0)) answer(undefined);
    for (const end of filing) end();
  };

  /** An engine that works sends pictures all the time. After a look with no message, the page asks whether it works: the engine answers this at once, also when an earlier answer takes long. A connection that does not open counts as silent too. */
  const looks = setInterval(() => {
    if (++silent === ASK_AT) {
      askedAt = drawTime();
      request("Alive");
    } else if (silent >= SILENT_AT && drawTime() - askedAt > LOOK_MS) send("silent");
  }, LOOK_MS);

  const send = (event: ConnectionEvent) => {
    const [next, effects] = transition(connection(), event);
    setConnection(next);
    effects.forEach(perform);
  };

  /** Tells the engine that the page drew the picture of the engine time `at`, so the engine knows how late the page is. */
  const drawn = (at: number) => {
    if (!ready() || at - drew < DREW_NS) return;
    drew = at;
    void answered({ Drew: { at } });
  };

  const perform = (effect: Effect) => {
    if (open === undefined) return;
    switch (effect) {
      case "open": {
        silent = 0;
        const current = open({
          opened: () => {
            opened = true;
            // Another engine can answer: its time starts again.
            drew = -DREW_NS;
            send("opened");
            request("Subscribe");
          },
          lost: (stops) => {
            if (port !== current) return;
            port = undefined;
            // A later try that finds no engine does not change why it is gone.
            if (stops)
              batch(() => {
                setStopped(true);
                // All outputs are dark: no view shows the last frame as light.
                setPicture((before) => before && { ...before, frame: [] });
              });
            disconnected();
            send("lost");
          },
          reply: (text) => {
            // A delayed message must not consume the new connection's first answer.
            if (port !== current) return;
            silent = 0;
            const reply = decode(text);
            if (reply === "Alive") return; // It answers no other request.
            if (reply === undefined) send("garbled");
            else if (typeof reply === "object" && ("Picture" in reply || "Changed" in reply)) {
              // Together, so that a view that asks at each new picture can also ask at the first one.
              batch(() => {
                setPicture((before) => receive(before, reply));
                if ("Picture" in reply) {
                  setReady(true);
                  setStopped(false);
                }
              });
              if ("Changed" in reply) drawn(reply.Changed.at);
            } else if (typeof reply === "object" && ("Light" in reply || "Choices" in reply)) {
              // It answers no request.
              batch(() => topicEars.forEach((hear) => hear(reply as TopicAnswer)));
            } else if (typeof reply === "object" && "Things" in reply) {
              // The first one answers the request, and the later ones answer none. Both go the same way.
              thingEars.forEach((hear) => hear(reply.Things));
            } else {
              pending.shift()?.(reply);
            }
          },
        });
        port = current;
        return;
      }
      case "wait":
        retry = setTimeout(() => send("retry"), RETRY_MS);
        return;
      case "shut":
        disconnected();
        clearTimeout(retry);
        port?.close();
        port = undefined;
        return;
    }
  };

  /** One observation for a view that shows: `ask` gets the last answer, or nothing at the start. */
  const observer = <T,>(ask: (before: T | undefined) => Promise<T | undefined>) => {
    // A change of view or show can retire the observer before the port returns its reply.
    // Keep the pending request with the connection, not with the view.
    let loading = false;
    /** `question` changed while an observation was on its way: ask again when it arrives. */
    let due = false;
    return (visible: Accessor<boolean>, question?: Accessor<unknown>): Accessor<T | undefined> => {
      const [answer, setAnswer] = createSignal<T>();
      const show = (next: T | undefined) => void setAnswer(() => next);
      const foreground = createForeground();
      const watching = createMemo(() => ready() && foreground() && visible());
      createEffect(() => {
        if (!watching()) return;
        let active = true;
        const observe = () => {
          if (loading) {
            // Another observation is due, but the previous one did not arrive.
            show(undefined);
            return;
          }
          loading = true;
          void ask(untrack(answer)).then((next) => {
            loading = false;
            if (active) show(next);
            if (active && due) {
              due = false;
              observe();
            }
          });
        };
        observe();
        // A new question does not wait for the next time.
        createEffect(on(() => question?.(), () => (loading ? (due = true) : observe()), { defer: true }));
        const timer = setInterval(observe, LOAD_MS);
        onCleanup(() => {
          active = false;
          clearInterval(timer);
          show(undefined);
        });
      });
      return answer;
    };
  };
  const observeOutputs = observer<ReadonlyMap<number, string>>(() => answered("Load").then(outputWaits));
  const observeLoad = observer<EngineLoad>(() => answered("Load").then((reply) => (typeof reply === "object" && "Load" in reply ? reply.Load : undefined)));
  /** What the view Engine asks for, besides what changed. */
  let asks: Accessor<EngineAsks> = () => ({ text: false });
  const askEngine = (question: EngineAsks & { at?: number; since?: number }, before?: EngineAnswer) => answered({ Engine: question }).then((reply) => engineAnswer(reply, before));
  const engineObserver = observer<EngineAnswer>((before) => askEngine({ since: before?.as_of, ...untrack(asks) }, before));
  const observeEngine = (visible: Accessor<boolean>, question: Accessor<EngineAsks>) => {
    asks = question;
    return engineObserver(visible, question);
  };

  startEffects.forEach(perform);
  let steps = 0;
  /** The step of the gesture of now: 1 drag, 1 press or 1 key that he holds down. */
  let ofGesture = { press: 0, step: 0 };
  const gesture = () => {
    const press = presses.count();
    if (ofGesture.step === 0 || press !== ofGesture.press) ofGesture = { press, step: ++steps };
    return ofGesture.step;
  };
  // Bind the show to the controls, not to the latest reply. A callback can outlive a view.
  const controls = (show_id?: number): Engine => ({
    picture, connection, ready, stopped, observeOutputs, observeLoad, observeEngine, askEngine, writeRules: (text) => answered({ EngineRules: { text } }),
    searchNetwork: () => answered("SearchNetwork"),
    logSession: (SessionLog) => answered({ SessionLog }),
    doctor: (Doctor) => answered({ Doctor }),
    command: (command, step) => answered({ Send: { command, show_id, step } }),
    putScreen: (screen) => answered({ PutScreen: { ...screen, show_id } }),
    removeScreen: (screen) => answered({ RemoveScreen: { screen, show_id } }),
    newStep: () => ++steps,
    gesture,
    keepPress: presses.keep,
    save: (request) => {
      if (request === "RetrySave") return answeredOfFile(request);
      if ("OpenShow" in request) return answeredOfFile({ OpenShow: { ...request.OpenShow, show_id } });
      if ("NewShow" in request) return answeredOfFile({ NewShow: { ...request.NewShow, show_id } });
      if ("RecoverCopy" in request) return answeredOfFile({ RecoverCopy: { ...request.RecoverCopy, show_id } });
      if ("RenameShow" in request) return answeredOfFile({ RenameShow: { ...request.RenameShow, show_id } });
      return answeredOfFile({ SaveShowAs: { ...request.SaveShowAs, show_id } });
    },
    quit: () => answered("Stop"),
    sent: (output) => answered({ Sent: { output } }),
    search: (text) => answered({ Search: { text } }),
    types: () => answered("Types"),
    fixtureType: (maker, model) => answered({ Fixture: { maker, model } }),
    controls: (fixture) => answered({ Controls: { fixture } }),
    places: (of, quantity, from) => answered({ Places: { of, quantity, ...(from && { from }) } }),
    why: (channel) => answered({ Why: { channel } }),
    channelHistory: (channel) => answered({ ChannelHistory: { channel } }),
    failures: () => answered("Failures"),
    fxScripts: () => answered("FxScripts"),
    addFxScript: (file, text) => answered({ AddFxScript: { file, text } }),
    fxPicture: (fx) => answered({ FxPicture: fx }),
    bodies: () => answered("Bodies"),
    lights: () => answered("Lights"),
    fxFilm: async (file) => {
      if (!("url" in address)) return undefined;
      const answer = await fetch(new URL(`/fx/${encodeURIComponent(file)}/film`, address.url.href.replace(/^ws/, "http")));
      return answer.ok ? new Uint8Array(await answer.arrayBuffer()) : undefined;
    },
    watch: (topics) => answered({ Watch: { topics } } as Request),
    onTopic: (hear) => {
      topicEars.add(hear);
      onCleanup(() => topicEars.delete(hear));
    },
    onThings: (hear) => {
      thingEars.add(hear);
      onCleanup(() => thingEars.delete(hear));
      createEffect(() => { if (ready()) request("Things"); });
    },
    change: (edits, step) => answered({ Change: { edits, show_id, step } }),
    profiles: () => answered("Profiles"),
    profileControls: (input) => answered({ ProfileControls: { input } }),
    doFunction: (deed) => answered({ Do: { function: deed, show_id } }),
    testController: (input, test) => answered({ TestController: { input, ...test } }),
    holdVisualizer: () => answered("HoldVisualizer"),
    visualizerDrew: (drew) => answered({ VisualizerDrew: drew }),
    updateSources: () => answered("UpdateSources"),
    addFolder: (path) => answeredOfFile({ AddFolder: { path, show_id } }),
    openSong: (song) => answered({ OpenSong: { song, show_id } }),
    saveCorrections: () => answered("SaveCorrections"),
    setMusickyFolder: (folder) => answered({ MusickyFolder: { folder } }),
    newRecording: () => answered({ NewRecording: { show_id } }),
    playSong: () => answered("PlaySong"),
    pauseSong: () => answered("PauseSong"),
    stopSong: () => answered("StopSong"),
    jumpSong: (at) => answered({ JumpSong: { at } }),
    performSong: (on) => answered({ PerformSong: { on } }),
    recordLive: (on) => answered({ RecordLive: { on } }),
    sound,
    waveform: (hash) => ofSong<Waveform>(hash, "waveform"),
    songLight: (hash, from, to, count) => ofSong<SongLight[]>(hash, `light/${from}/${to}/${count}`),
    detail: (hash) => ofSong<SongDetail>(hash, "detail"),
    take: (hash, number) => ofSong<OtherTake>(hash, `take/${number}`),
    playAgain: () => answered({ PlayAgain: { show_id } }),
    closePlayAgain: () => answered({ ClosePlayAgain: { show_id } }),
    showPlace: (place) => answered({ ShowPlace: place }),
    select: (press) => answered({ Select: { press, show_id } }),
    program: (act, step = gesture()) => answered({ Program: { act, show_id, step } }),
    learn: (action) => answered({ Learn: { action, show_id } }),
    close: () => { clearInterval(looks); send("close"); },
  });
  return { ...controls(), forShow: controls };
}
