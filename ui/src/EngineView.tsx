import { createEffect, createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import type { Engine, LogSetting } from "./engine";
import { EngineTimeline } from "./EngineTimeline";
import { controlLines, curve, HEIGHT, idOf, KINDS, layerOf, layoutOf, lineId, marksOf, marksOfWay, type Layout, type Line, type Marks, type PartNow } from "./enginePicture";
import { cardsOf, causeOf, doesOf, listOf, measureName, measureText, pressSteps, reachOf, readoutOf, samePart, STAGES, stepsOf, timeText, titleOf, wayOf, worstOf, type EngineAnswer, type Incident, type Part } from "./incidents";
import { Button, Facts, Field, LivePicture, Note, offWith, Reading, Row, Stack, Status, type StatusProps } from "./kit/index";
import type { FixtureLight } from "./output-light";
import { NOT_CONNECTED } from "./kit/situations";
import { collectorIn, collectorSays, collectorText, LOG_CHOICES, outputName, type LogChoice } from "./picture";
import { offFor } from "./selection";

/** The address of a collector on this computer. */
const COLLECTOR_EXAMPLE = "http://127.0.0.1:4318";

/** The times that the timeline can show, in ms. */
const SPANS = [
  { name: "30 s", ms: 30_000 },
  { name: "2 min", ms: 120_000 },
];

/** The lamp of a part that the show plays with. A part that is gone is red only when the show needs it. */
function lampOf({ need, connected }: EngineAnswer["needs"][number]): Pick<StatusProps, "colour" | "fill"> {
  if (connected) return { colour: "ok" };
  return need === "needed" ? { colour: "danger" } : { colour: "plain", fill: "outline" };
}

/** A button that is pressed while `on`: a tab, or a switch of the timeline. */
function Tab(props: { name: string; on: boolean; onPress: () => void }) {
  return <Button kind="toggle" size="small" label={props.name} state={props.on ? "on" : "off"} onPress={props.onPress} />;
}

/**
 * Engine: says if all parts of the engine run as usual, what the show needs, how the parts give their data to the lights, and for each incident its cause and what it reaches (ENGINE-VIEW). It asks the engine only while it shows.
 * The title is the open incident that goes farthest, or the one whose card is open. Its colour says how far it goes: a light, the show, or only the desk.
 * A press on a card opens it: what came first, and what came from it, each with its time. A second press closes it.
 * The timeline holds the whole view at an earlier time. Live shows the time of now again.
 * The title line also says how old the data is, and how many records the engine lost. Without the engine the view shows its last answer, and the title says so.
 */
export function EngineView(props: { engine: Engine; shows: () => boolean; lights: () => ReadonlyMap<number, FixtureLight> }) {
  const [tab, setTab] = createSignal("Signal");
  const [low, setLow] = createSignal<"Timeline" | "Rules" | "Session log">("Timeline");
  const [span, setSpan] = createSignal(120_000);
  const [every, setEvery] = createSignal(false);
  const [opened, setOpened] = createSignal<number>();
  const [picked, setPicked] = createSignal<Part>();
  /** The time that the view holds, and the end of the timeline while it does. */
  const [held, setHeld] = createSignal<{ at: number; end: number }>();
  const [past, setPast] = createSignal<EngineAnswer>();
  const newest = props.engine.observeEngine(props.shows, () => ({ part: picked(), text: low() === "Rules" }));
  /** The last answer of the engine. It stays while no new one comes, so no part of the view goes when the engine does. */
  const answer = createMemo<EngineAnswer | undefined>((before) => newest() ?? before);
  createEffect(() => {
    const at = held()?.at;
    const part = picked();
    if (at === undefined) {
      setPast(undefined);
      return;
    }
    let current = true;
    onCleanup(() => (current = false));
    void props.engine.askEngine({ at, part, text: false }).then((then) => {
      if (current && then) setPast(then);
    });
  });
  /** The answer of the time that the view shows. */
  const shown = () => (held() ? (past() ?? answer()) : answer());

  const nameOf = ({ kind, number }: Part): string => {
    const picture = props.engine.picture();
    switch (kind) {
      case "engine": return "Engine";
      case "window": return "Desk window";
      case "controller": return picture?.controller.name ?? picture?.mappings[0]?.profile ?? "MIDI controller";
      case "virtualdj": return "VirtualDJ";
      case "audio": return "Audio input";
      case "press": return "Presses";
      case "tempo": return "Tempo";
      case "playhead": return "Playhead";
      case "programmer": return "Programmer";
      case "cuestack": return picture?.looks.find(({ look }) => look === number)?.name ?? `Cue stack ${number}`;
      case "song": return "Song";
      case "fx": return `FX ${number}`;
      case "frame": return "Engine frame";
      case "output": return outputName(picture?.project.outputs[number - 1]);
      case "light": return picture?.patch.find(({ fixture }) => fixture === number)?.name ?? `Fixture ${number}`;
      case "group": return picture?.groups[number - 1]?.name ?? `Group ${number}`;
    }
  };
  const incidents = createMemo(() => shown()?.incidents ?? []);
  const cards = createMemo(() => cardsOf(answer()?.incidents ?? []));
  const chosen = () => incidents().find(({ id }) => id === opened());
  const worst = () => chosen() ?? worstOf(incidents());
  /** The time of this computer when the engine time was 0, from the newest answer. */
  const started = createMemo(() => Date.now() - (answer()?.at ?? 0));
  /** The time of the day at `ms` of the engine time, and the same with tenths of a second. */
  const clock = (ms: number) => new Date(started() + ms).toTimeString().slice(0, 8);
  const fine = (ms: number) => `${clock(ms)}.${Math.floor(new Date(started() + ms).getMilliseconds() / 100)}`;

  const live = () => setHeld(undefined);
  /** Holds the view at the time `at`, between the ends of the timeline. A finding of `part` at this time opens its card. */
  const hold = (at: number, part?: Part) => {
    const now = answer();
    if (!now) return;
    const end = held()?.end ?? now.as_of;
    setHeld({ at: Math.round(Math.max(0, end - span(), Math.min(end, at))), end });
    const found = part && now.incidents.find(({ findings }) => findings.some((finding) => samePart(finding.part, part) && finding.start <= at && at <= finding.end));
    if (found) setOpened(found.id);
  };
  const press = (incident: Incident) => {
    if (opened() === incident.id) {
      setOpened(undefined);
      live();
      return;
    }
    setOpened(incident.id);
    if (incident.open) return live();
    // The last full reading with the fault. The timeline moves when the incident is before its start.
    const at = Math.max(incident.start + 100, incident.end - 100);
    const now = answer()?.as_of ?? at;
    const end = held()?.end ?? now;
    setHeld({ at, end: at < end - span() ? Math.min(now, at + span() / 2) : end });
  };
  const pick = (part: Part) => void setPicked((before) => (before && samePart(before, part) ? undefined : part));

  const when = ({ open, start, end }: Incident) => {
    const seconds = ((open ? (answer()?.as_of ?? end) : end) - start) / 1000;
    return open ? `now, for ${seconds.toFixed(0)} s` : `${clock(start)}, for ${seconds.toFixed(1)} s`;
  };
  const more = (): string => {
    const now = worst();
    if (now) {
      const others = incidents().filter(({ open, id }) => open && id !== now.id).length;
      return `${reachOf(now, nameOf)}${others === 0 ? "" : ` ${others} more ${others === 1 ? "finding" : "findings"} now.`}`;
    }
    const last = [...incidents()].sort((a, b) => a.end - b.end).at(-1);
    return last ? `The last finding ended at ${clock(last.end)}: ${titleOf(last, nameOf)}.` : "There is no finding in this time.";
  };
  const title = () => {
    if (!props.engine.ready()) return `${NOT_CONNECTED}.`;
    return worst() ? `${titleOf(worst()!, nameOf)}.` : "All parts run as usual.";
  };
  const then = () => {
    const at = held()?.at;
    return at === undefined ? "" : ` This is ${clock(at)}, ${Math.round(((answer()?.as_of ?? at) - at) / 1000)} s ago.`;
  };

  const view = createMemo(() => shown()?.views.find(({ name }) => name === tab()) ?? shown()?.views[0]);
  const parts = createMemo(() => shown()?.parts.filter(({ kind }) => view()?.parts.includes(kind)) ?? []);
  const marked = createMemo(() => (chosen() ? [chosen()!] : incidents().filter(({ open }) => open)));
  /** The way of the last press, in the view Delay. */
  const steps = createMemo(() => {
    const press = view()?.shows === "press" ? shown()?.presses[0] : undefined;
    return press ? pressSteps(press, shown()?.parts ?? [], shown()?.lines ?? []) : [];
  });
  const marks = createMemo(() => (view()?.shows === "press" ? marksOfWay(steps(), shown()?.lines ?? []) : marksOf(view()?.shows === "measure" ? marked() : [], shown()?.lines ?? [], shown()?.as_of ?? 0)));

  const rows = createMemo(() => {
    const found = (answer()?.incidents ?? []).flatMap(({ cause, findings }) => [...cause, ...findings.map(({ part }) => part)]);
    const all = [...found, ...(every() ? (answer()?.parts ?? []) : []), ...(picked() ? [picked()!] : [])];
    const one = [...new Map(all.map(({ kind, number }) => [idOf({ kind, number }), { kind, number }])).values()];
    return one.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.number - b.number);
  });

  return (
    <section class="engine" aria-label="Engine">
      <Show when={answer()} fallback={<p class="engine-none">No new reading</p>}>
        {(now) => (
          <>
            <div class="engine-title" data-reaches={props.engine.ready() ? worst()?.reaches : undefined}>
              <div class="engine-says" aria-live="polite">
                <h3>{title()}</h3>
                <p>{props.engine.ready() ? `${more()}${then()}` : `The last reading is from ${clock(now().as_of)}.`}</p>
              </div>
              <ul class="engine-needs" aria-label="Needs of the show">
                <Index each={shown()?.needs ?? []}>
                  {(each) => (
                    <li>
                      <Status kind="lamp" label={nameOf(each().part)} {...lampOf(each())} />
                      <span class="engine-need">{`${each().need}${each().connected ? "" : ", not connected"}`}</span>
                    </li>
                  )}
                </Index>
              </ul>
              <div class="engine-data">
                <p>{newest() ? `Data ${((now().at - now().as_of) / 1000).toFixed(1)} s old` : "No new reading"}</p>
                <Show when={now().lost > 0}>
                  <p class="engine-lost">{`Records lost: ${now().lost}`}</p>
                </Show>
              </div>
            </div>
            <div class="engine-mid">
              <div class="engine-graphbox">
                <div class="engine-tabs">
                  <For each={now().views.map(({ name }) => name)}>{(name) => <Tab name={name} on={view()?.name === name} onPress={() => setTab(name)} />}</For>
                  <p class="engine-key">
                    <Show when={view()?.shows === "measure"} fallback={<span>{view()?.shows === "control" ? "Each line goes from a part that plays to a light that it controls." : "The way of the last press, with the time of each step."}</span>}>
                      <span data-reaches="light">reaches a light</span>
                      <span data-reaches="show">reaches the show</span>
                      <span data-reaches="desk">stays at the desk</span>
                      <span>Dashed: can get it, and did not change.</span>
                    </Show>
                    <span>{`Other cue stacks: ${shown()?.hidden ?? 0}`}</span>
                  </p>
                </div>
                <Graph
                  parts={parts()}
                  lines={view()?.lines === "control" ? controlLines(shown()?.parts ?? []) : (shown()?.lines ?? [])}
                  marks={marks()}
                  picked={picked()}
                  nameOf={nameOf}
                  onPick={pick}
                  control={view()?.lines === "control"}
                  subOf={(part) => sub(part)}
                  lightOf={({ kind, number }) => (kind === "light" && !held() ? props.lights().get(number) : undefined)}
                />
              </div>
              <div class="engine-side">
                <Show when={picked()}>{(part) => <PartPanel part={part()} />}</Show>
                <Show when={view()?.shows === "control"}>
                  <ControlPanel />
                </Show>
                <Show when={view()?.shows === "press"}>
                  <PressPanel />
                </Show>
                <aside class="engine-findings" aria-label="Findings">
                  <h3>Findings</h3>
                  <Show when={cards().length > 0} fallback={<p class="engine-none">No finding in this time.</p>}>
                    <For each={cards().map(({ id }) => id)}>
                      {(id) => {
                        const incident = createMemo<Incident | undefined>((before) => cards().find((each) => each.id === id) ?? before);
                        const open = () => opened() === id;
                        return (
                          <Show when={incident()}>
                            {(one) => (
                              <div class="engine-incident" data-reaches={one().reaches}>
                                <button type="button" class="engine-card" aria-expanded={open()} onClick={() => press(one())}>
                                  <span class="engine-card-title">
                                    <i class="k-lamp" data-fill={one().open ? "solid" : "outline"} aria-hidden="true" />
                                    {titleOf(one(), nameOf)}
                                  </span>
                                  <span class="engine-when" data-open={one().open}>{when(one())}</span>
                                  <span class="engine-reach">{reachOf(one(), nameOf)}</span>
                                </button>
                                <Show when={open()}>
                                  <ol class="engine-steps">
                                    <Index each={stepsOf(one(), nameOf)}>
                                      {(step) => (
                                        <li>
                                          <span class="engine-after">{step().after}</span>
                                          <div>
                                            <b>{step().names}</b>
                                            <small>{step().says}</small>
                                          </div>
                                        </li>
                                      )}
                                    </Index>
                                  </ol>
                                </Show>
                              </div>
                            )}
                          </Show>
                        );
                      }}
                    </For>
                  </Show>
                </aside>
              </div>
            </div>
            <div class="engine-low">
              <div class="engine-tabs">
                <Tab name="Timeline" on={low() === "Timeline"} onPress={() => setLow("Timeline")} />
                <Tab name="Rules" on={low() === "Rules"} onPress={() => setLow("Rules")} />
                <Tab name="Session log" on={low() === "Session log"} onPress={() => setLow("Session log")} />
                <Show when={low() === "Timeline"}>
                  <div class="engine-times">
                    <Tab name="Live" on={!held()} onPress={() => {
                      setOpened(undefined);
                      live();
                    }} />
                    <For each={SPANS}>
                      {(each) => (
                        <Tab name={each.name} on={span() === each.ms} onPress={() => {
                          setSpan(each.ms);
                          if (held()) hold(held()!.at);
                        }} />
                      )}
                    </For>
                    <Tab name="All parts" on={every()} onPress={() => setEvery(!every())} />
                  </div>
                </Show>
              </div>
              <Show
                when={low() === "Timeline"}
                fallback={
                  <div class="engine-rules">
                    <Show when={low() === "Rules"} fallback={<SessionLogPanel />}>
                      <RulesPanel />
                    </Show>
                  </div>
                }
              >
                <EngineTimeline
                  rows={rows()}
                  others={Math.max(0, now().parts.length - rows().length)}
                  incidents={now().incidents}
                  from={(held()?.end ?? now().as_of) - span()}
                  to={held()?.end ?? now().as_of}
                  at={held()?.at ?? now().as_of}
                  picked={picked()}
                  nameOf={nameOf}
                  clock={clock}
                  fine={fine}
                  readoutOf={(part, at) => readoutOf(part, at, now(), picked(), nameOf)}
                  onPick={pick}
                  onHold={hold}
                  onLive={live}
                />
              </Show>
            </div>
          </>
        )}
      </Show>
    </section>
  );

  /** The line under the name of a part in the picture. */
  function sub(part: PartNow): string {
    const shows = view()?.shows;
    if (shows === "control") {
      if (part.kind === "light" || part.kind === "group") return holdersOf(part) || "nobody";
      return part.controls.length === 0 ? "controls no light" : `controls ${part.controls.length} ${part.controls.length === 1 ? "light" : "lights"}`;
    }
    if (shows === "press") return steps().find(({ parts }) => parts.some((each) => samePart(each, part)))?.says ?? "";
    for (const incident of marked()) {
      const found = incident.findings.find((finding) => samePart(finding.part, part) && finding.end + 300 >= (shown()?.as_of ?? 0));
      if (found) return found.says;
      if (incident.cause.some((cause) => samePart(cause, part))) return causeOf(incident, nameOf) ?? incident.says;
    }
    return doesOf(part);
  }

  /** The names of the parts that control `light` now. */
  function holdersOf(light: Part): string {
    return listOf((shown()?.parts ?? []).filter(({ controls }) => controls.some((each) => samePart(each, light))).map(nameOf));
  }

  /** What a picked part measures, and what it gets its data from and gives it to. */
  function PartPanel(panel: { part: Part }) {
    const near = (to: boolean) => listOf((shown()?.lines ?? []).filter((line) => samePart(to ? line.from : line.to, panel.part) && line.from.kind !== "engine").map((line) => nameOf(to ? line.to : line.from)));
    const need = () => shown()?.needs.find((each) => samePart(each.part, panel.part))?.need;
    const readings = () => shown()?.readings ?? [];
    /** The line of the first measure: its values of the last 2 minutes, each against the highest one. */
    const spark = () => {
      const values = readings()[0]?.values ?? [];
      const [first] = values[0] ?? [0];
      const [last] = values.at(-1) ?? [0];
      const most = Math.max(...values.map(([, value]) => value), Number.MIN_VALUE);
      return values.map(([at, value], n) => `${n === 0 ? "M" : "L"}${((at - first) / Math.max(1, last - first)) * 340} ${43 - (value / most) * 40}`).join("");
    };
    return (
      <section class="engine-part" aria-label={nameOf(panel.part)}>
        <div class="engine-part-head">
          <h3>{nameOf(panel.part)}</h3>
          <Button size="small" label="Close" onPress={() => setPicked(undefined)} />
        </div>
        <table>
          <thead>
            <tr>
              <td />
              <th scope="col">now</th>
              <th scope="col">usual</th>
              <th scope="col">most</th>
            </tr>
          </thead>
          <tbody>
            <Index each={readings()}>
              {(each) => (
                <tr>
                  <th scope="row">{measureName(panel.part.kind, each().measure)}</th>
                  <Index each={[each().now, each().usual, each().most]}>{(value) => <td>{measureText(each().measure, value())}</td>}</Index>
                </tr>
              )}
            </Index>
          </tbody>
        </table>
        <svg class="engine-spark" viewBox="0 0 340 46" preserveAspectRatio="none" role="img" aria-label="The last 2 minutes">
          <path d={spark()} />
        </svg>
        <dl>
          <Show when={near(false)}>
            <dt>Gets its data from</dt>
            <dd>{near(false)}</dd>
          </Show>
          <Show when={near(true)}>
            <dt>Gives its data to</dt>
            <dd>{near(true)}</dd>
          </Show>
          <Show when={need()}>
            <dt>For this show</dt>
            <dd>{need() === "needed" ? "needed: without it a light does not follow" : "optional: the show runs without it"}</dd>
          </Show>
        </dl>
      </section>
    );
  }

  function ControlPanel() {
    const lights = () => (shown()?.parts ?? []).filter(({ kind }) => kind === "light" || kind === "group");
    return (
      <section class="engine-who" aria-label="Who has control">
        <h3>Who has control</h3>
        <table>
          <thead>
            <tr>
              <For each={["Light", "Intensity", "Colour", "Position"]}>{(name) => <th scope="col">{name}</th>}</For>
            </tr>
          </thead>
          <tbody>
            <Index each={lights()}>
              {(light) => (
                <tr>
                  <th scope="row">{nameOf(light())}</th>
                  <Show when={light().holders} fallback={<td colSpan={3}>nobody</td>}>
                    {(holders) => (
                      <Index each={[holders().intensity, holders().colour, holders().position]}>
                        {(parts) => (
                          <td data-colour={parts()[0] && layerOf(parts()[0]!)} data-more={parts().length > 1 ? "" : undefined}>
                            {parts().map(nameOf).join(" / ")}
                          </td>
                        )}
                      </Index>
                    )}
                  </Show>
                </tr>
              )}
            </Index>
          </tbody>
        </table>
      </section>
    );
  }

  function PressPanel() {
    const ways = createMemo(() => (shown()?.presses ?? []).map((each) => ({ at: each.at, ...wayOf(each, shown()?.parts ?? []) })));
    const most = () => Math.max(1, ...ways().map(({ stages }) => stages.reduce((sum, each) => sum + each, 0)));
    const usual = () => {
      const totals = ways().flatMap(({ total }) => (total === null ? [] : [total])).sort((a, b) => a - b);
      return totals.length === 0 ? "" : `Usual: ${timeText(totals[totals.length >> 1])}. This is the real delay. The desk gives no verdict on it.`;
    };
    return (
      <section class="engine-delay" aria-label="Delay">
        <h3>From the press to the light</h3>
        <p class="engine-stages">
          <For each={STAGES}>
            {(stage, at) => (
              <span>
                <i data-stage={at()} />
                {stage}
              </span>
            )}
          </For>
        </p>
        <ul aria-label="From the press to the light">
          <Index each={ways()}>
            {(way) => (
              <li>
                <span>{clock(way().at)}</span>
                <span class="engine-bar">
                  <Index each={way().stages}>{(stage, at) => <i data-stage={at} title={`${STAGES[at]}: ${timeText(stage())}`} style={{ width: `${(stage() / most()) * 100}%` }} />}</Index>
                </span>
                <b data-waits={way().total === null ? "" : undefined}>{way().total === null ? "waits" : timeText(way().total!)}</b>
              </li>
            )}
          </Index>
        </ul>
        <p class="engine-none">{usual()}</p>
      </section>
    );
  }

  /** What the engine writes of this session, the file, and the collector. The reason of a refusal takes the place of the file, so it moves no control. */
  function SessionLogPanel() {
    const [reason, setReason] = createSignal("");
    const log = () => props.engine.picture()?.session_log;
    const facts = () => {
      const now = log();
      return now ? [{ label: "Collector", value: collectorSays(now) }, { label: "File", value: now.file ?? "none in this session" }] : [];
    };
    const choose = async (setting: LogSetting) => {
      const reply = await props.engine.logSession(setting);
      setReason(reply === "Accepted" ? "" : reply === undefined ? "The engine disconnected before answering." : "The engine cannot write a file in the folder of the session logs.");
    };
    return (
      <>
        <Stack>
          <Row label="Session log">
            <For each={Object.entries(LOG_CHOICES) as [LogChoice, string][]}>
              {([choice, name]) => <Button kind="toggle" size="small" label={name} state={log()?.choice === choice ? "on" : "off"} {...offWith(offFor(props.engine))} onPress={() => void choose({ Choice: choice })} />}
            </For>
          </Row>
          <Reading>
            <Show when={reason()} fallback={<Facts items={facts()} />}>
              {(why) => <Note colour="danger" role="alert">{why()}</Note>}
            </Show>
          </Reading>
        </Stack>
        <Stack>
          <Field
            kind="text"
            label="Collector"
            value={collectorText(log()?.collector)}
            placeholder={COLLECTOR_EXAMPLE}
            clears
            saves="enter"
            refuse={(text) => (text.trim() === "" || collectorIn(text) ? undefined : `Type http:// with the IP address and the port, for example ${COLLECTOR_EXAMPLE}`)}
            {...offWith(offFor(props.engine))}
            onText={(text) => void choose({ Collector: collectorIn(text) ?? null })}
          />
          <Note>Metrics writes the load of each part. Metrics and traces also writes the way of each press and each MIDI message. The file has no name of the show, no path and no audio. A collector is a program that uses OpenTelemetry, and it gets the load and the way of each press while the choice is not Off. With no collector, nothing goes over the network. Each start of the engine begins at Off with no collector.</Note>
        </Stack>
      </>
    );
  }

  /** The text of the rules and the views. The field shows the text of the engine while nobody types in it. */
  function RulesPanel() {
    let box: HTMLTextAreaElement | undefined;
    const show = (text: string | null | undefined) => {
      if (box && typeof text === "string" && box.value !== text) box.value = text;
    };
    createEffect(() => {
      const text = answer()?.text;
      if (document.activeElement !== box) show(text);
    });
    const restore = async () => {
      await props.engine.writeRules(null);
      show((await props.engine.askEngine({ text: true }))?.text);
    };
    const count = (rule: string) => (answer()?.incidents ?? []).reduce((sum, incident) => sum + incident.findings.filter((finding) => finding.rule === rule).length, 0);
    return (
      <>
        <textarea ref={(element) => (box = element)} aria-label="Rules and views" spellcheck={false} readOnly={!answer()?.own || !props.engine.ready()} onInput={(event) => void props.engine.writeRules(event.currentTarget.value)} />
        <div>
          <Button size="small" label="Default rules" {...offWith(offFor(props.engine))} onPress={() => void restore()} />
          <ul class="engine-counts">
            <Index each={answer()?.errors ?? []}>{(error) => <li class="engine-wrong">{error().line === 0 ? error().why : `Line ${error().line}: ${error().why}`}</li>}</Index>
            <Index each={answer()?.rules ?? []}>
              {(rule) => (
                <li>
                  {rule()} <b>{count(rule()) === 0 ? "none" : `${count(rule())} ${count(rule()) === 1 ? "finding" : "findings"}`}</b>
                </li>
              )}
            </Index>
          </ul>
        </div>
      </>
    );
  }
}

/** The picture: a button for each part, and a line from each part to each part that gets its data. A line from the engine shows only while a finding marks it, because the engine carries all parts. */
function Graph(props: {
  parts: PartNow[];
  lines: Line[];
  marks: Marks;
  picked: Part | undefined;
  nameOf: (part: Part) => string;
  subOf: (part: PartNow) => string;
  /** The light of a part now. */
  lightOf: (part: Part) => FixtureLight | undefined;
  onPick: (part: Part) => void;
  /** The lines of the view Control. */
  control: boolean;
}) {
  let box: HTMLDivElement | undefined;
  const [width, setWidth] = createSignal(0);
  onMount(() => {
    const wrap = box;
    if (!wrap) return;
    // Now, and not at the next frame: each part stands in its place as soon as it shows.
    setWidth(wrap.clientWidth);
    const watch = new ResizeObserver(() => setWidth(wrap.clientWidth));
    watch.observe(wrap);
    onCleanup(() => watch.disconnect());
  });
  const layout = createMemo<Layout>((before) => layoutOf(props.parts, width(), before));
  const lines = createMemo(
    () =>
      new Map(
        props.lines
          .filter((line) => layout().places.has(idOf(line.from)) && layout().places.has(idOf(line.to)) && (line.from.kind !== "engine" || props.marks.lines.has(lineId(line.from, line.to))))
          .map((line) => [lineId(line.from, line.to), line]),
      ),
  );
  const parts = createMemo(() => new Map((width() > 0 ? props.parts : []).map((part) => [idOf(part), part])));
  return (
    <div class="engine-wrap" ref={(element) => (box = element)} style={{ height: `${HEIGHT}px` }}>
      <div class="engine-graph" role="group" aria-label="Graph" data-lines={props.control ? "control" : undefined} data-focus={props.marks.parts.size > 0 ? "" : undefined} style={{ height: `${layout().height}px` }}>
        <svg aria-hidden="true">
          <For each={[...lines().keys()]}>
            {(id) => {
              const line = createMemo<Line>((before) => lines().get(id) ?? before!);
              const mark = () => props.marks.lines.get(id);
              const d = () => {
                const [from, to] = [layout().places.get(idOf(line().from)), layout().places.get(idOf(line().to))];
                return from && to ? curve(from, to) : "";
              };
              return <path d={d()} data-from={props.nameOf(line().from)} data-to={props.nameOf(line().to)} data-colour={props.control ? layerOf(line().from) : undefined} data-level={mark()?.level} data-through={mark()?.through ? "" : undefined} data-way={mark()?.way ? "" : undefined} />;
            }}
          </For>
        </svg>
        <Index each={layout().columns}>{(column) => <h4 style={{ left: `${column().x}px`, width: `${column().w}px` }}>{column().name}</h4>}</Index>
        <For each={[...parts().keys()]}>
          {(id) => {
            const part = createMemo<PartNow>((before) => parts().get(id) ?? before!);
            const place = () => layout().places.get(id);
            const mark = () => props.marks.parts.get(id);
            return (
              <button
                type="button"
                class="engine-node"
                data-role={mark()?.role}
                data-reaches={mark()?.level}
                data-idle={part().runs ? undefined : ""}
                aria-pressed={props.picked !== undefined && samePart(props.picked, part())}
                style={{ left: `${place()?.x ?? 0}px`, top: `${(place()?.y ?? 0) - 23}px`, width: `${place()?.w ?? 0}px` }}
                onClick={() => props.onPick({ kind: part().kind, number: part().number })}
              >
                <Show when={props.lightOf(part())}>{(light) => <LivePicture pixels={light().pixels} columns={light().columns} />}</Show>
                <span class="engine-node-text">
                  <b>{props.nameOf(part())}</b>
                  <small>{props.subOf(part())}</small>
                </span>
              </button>
            );
          }}
        </For>
      </div>
    </div>
  );
}
