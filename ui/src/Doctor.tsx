import { createEffect, createMemo, createSignal, For, Index, Match, on, onCleanup, onMount, Show, Switch, type JSX } from "solid-js";
import type { DoctorAct, Engine } from "./engine";
import type { Doctor } from "./picture";
import { isTyping } from "./PlaybackControls";
import { commandError } from "./refusals";
import { engineGone } from "./kit/situations";
import { Button, Facts, Fader, Field, List, Note, offWith, Preview, Row, Stack, View } from "./kit/index";

type Step = Extract<Doctor["now"], { Step: unknown }>["Step"];
type Question = NonNullable<Step["question"]>;
type Check = Doctor["checks"][number];
type Result = NonNullable<Check["result"]>;
type Rule = Result["rules"][number];
type Limit = Rule["limits"][number];
type Later = Doctor["later"][number];

/** What the window shows while no check runs: the show of tonight, the list, the check with this `id`, or the press on Keep this at this time. */
type Page = "tonight" | "list" | { id: string } | { mark: number };

/**
 * Doctor (DOCTOR) does the checks of the real rig with the operator. The engine has the step, each result and each sentence.
 * This window keeps only whether Doctor is open, and the page that shows while no check runs.
 */
export function createDoctor({ engine }: { engine: Engine }) {
  const [open, setOpen] = createSignal(false);
  const [page, setPage] = createSignal<Page>("tonight");
  /** Why the engine did not take the last press. */
  const [reason, setReason] = createSignal("");
  /** What Doctor says after No to the question of the rehearsal. */
  const [note, setNote] = createSignal("");
  const doctor = createMemo(() => engine.picture()?.doctor ?? undefined);
  const act = async (what: DoctorAct) => {
    setNote("");
    setReason("");
    setReason(commandError(await engine.doctor(what)) ?? "");
  };
  return {
    doctor,
    /** Whether the operator opened Doctor, and the engine has it. */
    on: () => open() && doctor() !== undefined,
    press: () => {
      if (setOpen((was) => !was)) void act("Look");
    },
    page,
    show: (to: Page) => {
      setNote("");
      setPage(to);
    },
    reason,
    note,
    act: (what: DoctorAct) => void act(what),
    /** Bossylights quit: all lights are dark, so no step and no result of Doctor is about them. */
    stopped: engine.stopped,
    /** The time of the press that the page works on now. */
    pressedAt: engine.pressedAt,
    /** Starts a check. Its result shows after its end. */
    start: (id: string) => {
      setPage({ id });
      void act({ Start: { check: id } });
    },
    /** The questions of a check, from the memory of the operator. */
    remember: (id: string) => {
      setPage({ id });
      void act({ Remember: { check: id } });
    },
    /** The answer to "Is this a rehearsal?". */
    permit: (yes: boolean) => {
      void act({ Rehearsal: { yes } });
      if (!yes) setNote("This check is for a rehearsal. Doctor starts nothing now.");
    },
  };
}

export type DoctorView = ReturnType<typeof createDoctor>;

/** The buttons in the line under the bar: Keep this, and Doctor with the 1 thing that is open. */
export function DoctorButton(props: { doctor: DoctorView }) {
  return (
    <Show when={props.doctor.doctor()}>
      {(doctor) => (
        <>
          <Button label="Keep this" onPress={() => props.doctor.act("Keep")} />
          <Button kind="toggle" label={props.doctor.stopped() ? "Doctor" : `Doctor: ${doctor().open}`} state={props.doctor.on() ? "on" : "off"} onPress={props.doctor.press} />
        </>
      )}
    </Show>
  );
}

/** Doctor in the region at the right edge, beside the desk that each step uses. `show` shows a layout. After a quit it says only that. */
export function DoctorOptions(props: { doctor: DoctorView; show: (layout: string) => void }) {
  return (
    <Show when={!props.doctor.stopped()} fallback={<View name="Doctor"><Note role="status">{engineGone(true)}</Note></View>}>
      <Show when={props.doctor.doctor()}>{(doctor) => <Pages doctor={doctor()} view={props.doctor} show={props.show} />}</Show>
    </Show>
  );
}

function Pages(props: { doctor: Doctor; view: DoctorView; show: (layout: string) => void }) {
  const now = () => props.doctor.now;
  const step = () => {
    const at = now();
    return typeof at === "object" && "Step" in at ? at.Step : undefined;
  };
  const rehearsal = () => {
    const at = now();
    return typeof at === "object" && "Rehearsal" in at ? at.Rehearsal : undefined;
  };
  const checkOf = (id: string | undefined) => props.doctor.checks.find((check) => check.id === id);
  const picked = () => {
    const page = props.view.page();
    return typeof page === "object" && "id" in page ? checkOf(page.id) : undefined;
  };
  const marked = () => {
    const page = props.view.page();
    return typeof page === "object" && "mark" in page ? props.doctor.later.find((each) => "Mark" in each.what && each.at === page.mark) : undefined;
  };
  const toAll = <Button label="All checks" onPress={() => props.view.show("list")} />;
  const toTonight = <Button label="Close" onPress={() => props.view.show("tonight")} />;
  const tools = () => {
    if (props.doctor.reads || rehearsal()) return undefined;
    if (step()) return <Button label="End step" onPress={() => props.view.act("End")} />;
    if (props.view.page() === "list") return toTonight;
    if (marked()) return toTonight;
    return picked() ? [toAll, toTonight] : toAll;
  };
  return (
    <View name="Doctor" tools={tools()} refused={props.view.reason()}>
      <For each={props.doctor.stays}>{(line) => <Note colour="danger" role="status">{line}</Note>}</For>
      <Show when={props.doctor.unwritten}>
        <Note colour="danger" role="status">The desk cannot write the results of Doctor. They go when the engine ends.</Note>
      </Show>
      <Show when={props.view.note()}>{(note) => <Note role="status">{note()}</Note>}</Show>
      <Switch fallback={<Tonight doctor={props.doctor} view={props.view} show={props.show} checkOf={checkOf} />}>
        <Match when={props.doctor.reads}>
          <Note role="status">PERFORM is on. Doctor only reads: it asks nothing and starts nothing.</Note>
          <Note>For later: {props.doctor.later.length}</Note>
          <FactsSwitch doctor={props.doctor} view={props.view} />
          <Show when={step()}>{(waits) => <Note>Your step waits until the show ends: {waits().name}.</Note>}</Show>
        </Match>
        <Match when={rehearsal()}>
          {(asks) => (
            <Stack group title="Is this a rehearsal?">
              <Note>{asks().name}. {asks().can}</Note>
              <Note>{asks().plays}</Note>
              <Button label="Yes, no audience is here" sub="Until the engine ends or PERFORM goes on" onPress={() => props.view.permit(true)} />
              <Button label="No" sub="Doctor starts nothing" onPress={() => props.view.permit(false)} />
            </Stack>
          )}
        </Match>
        <Match when={step()}>{(at) => <StepPage step={at()} view={props.view} />}</Match>
        <Match when={props.view.page() === "list"}>
          <For each={["Before the show", "Rehearsal", "The desk alone"] satisfies Check["group"][]}>
            {(group) => (
              <Stack title={group}>
                <List label={group} empty="No check.">
                  <Index each={props.doctor.checks.filter((check) => check.group === group)}>
                    {(check) => (
                      <li>
                        <Button label={check().name} sub={lineOf(check())} onPress={() => props.view.show(check().does.length > 0 || check().group === "The desk alone" ? { id: check().id } : "tonight")} />
                      </li>
                    )}
                  </Index>
                </List>
              </Stack>
            )}
          </For>
        </Match>
        <Match when={marked()}>{(mark) => <MarkPage mark={mark()} view={props.view} />}</Match>
        <Match when={picked()}>{(check) => <CheckPage check={check()} view={props.view} show={props.show} />}</Match>
      </Switch>
    </View>
  );
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The quiet line of a check in the list: its result with its time, what is new in it, or the output that is not there. */
const lineOf = ({ result, news, away }: Check): string => {
  if (result) return `Result: ${result.verdict}${result.at === null ? "" : `, ${DAY.format(result.at)}`}`;
  return away === null ? (news ?? "") : `Not here now: ${away}`;
};

/** The show of tonight: the question for a part that is not there, the check that is open, or Ready. */
function Tonight(props: { doctor: Doctor; view: DoctorView; show: (layout: string) => void; checkOf: (id: string | undefined) => Check | undefined }) {
  const tonight = () => props.doctor.tonight;
  const asks = () => {
    const at = tonight();
    return "Question" in at ? at.Question : undefined;
  };
  const wrong = () => {
    const at = tonight();
    return "NotRight" in at ? at.NotRight : undefined;
  };
  const open = () => {
    const at = tonight();
    return "Check" in at ? props.checkOf(at.Check) : undefined;
  };
  const remembered = () => {
    const at = tonight();
    return "Remembered" in at ? at.Remembered : undefined;
  };
  const ready = () => {
    const at = tonight();
    return "Ready" in at ? at.Ready : undefined;
  };
  const openLater = ({ at, what }: Later) => ("Check" in what ? props.view.remember(what.Check) : props.view.show({ mark: at }));
  return (
    <>
      <Switch>
        <Match when={ready()}>
          {(at) => (
            <Stack label="Tonight">
              <Row><strong>Ready</strong></Row>
              <Note>{at().says}</Note>
            </Stack>
          )}
        </Match>
        <Match when={asks()}>{(at) => <Ask question={at().question} onAnswer={(value) => typeof value === "string" && props.view.act({ Need: { part: at().part, value } })} />}</Match>
        <Match when={wrong()}>{(result) => <ResultPart id="tonight" result={result()} view={props.view} show={props.show} />}</Match>
        <Match when={remembered()}>
          {(left) => (
            <Stack title="From your normal work">
              <Note>{DAY.format(left().at)} {left().says}</Note>
              <Note>The desk kept what it sent. Only you saw the light.</Note>
              <Button label={left().questions === 1 ? "Answer 1 question" : `Answer ${left().questions} questions`} onPress={() => props.view.remember(left().check)} />
            </Stack>
          )}
        </Match>
        <Match when={open()}>{(check) => <CheckPage check={check()} view={props.view} show={props.show} />}</Match>
      </Switch>
      <Show when={props.doctor.later.length > 0}>
        <Stack group title="From the show">
          <Index each={props.doctor.later}>{(left) => <Button label={`${DAY.format(left().at)} ${left().says}`} onPress={() => openLater(left())} />}</Index>
        </Stack>
      </Show>
      <Show when={props.doctor.found.length > 0}>
        <Stack group title="The desk found">
          <Index each={props.doctor.found}>{(found) => <Button label={found().name} sub={found().says} onPress={() => props.view.show({ id: found().id })} />}</Index>
        </Stack>
      </Show>
      <Show when={props.checkOf(props.doctor.next ?? undefined)}>{(next) => <Button label="Rehearsal" sub={next().name} onPress={() => props.view.show({ id: next().id })} />}</Show>
      <FactsSwitch doctor={props.doctor} view={props.view} />
    </>
  );
}

/** Whether Doctor keeps facts of the normal work. */
function FactsSwitch(props: { doctor: Doctor; view: DoctorView }) {
  return <Button kind="toggle" label="Facts from the show" sub="Doctor keeps them on this Mac" state={props.doctor.facts ? "on" : "off"} onPress={() => props.view.act({ Facts: { on: !props.doctor.facts } })} />;
}

/** A press on Keep this: when it was, what played, and the question. */
function MarkPage(props: { mark: Later; view: DoctorView }) {
  const mark = () => ("Mark" in props.mark.what ? props.mark.what.Mark : undefined);
  return (
    <Show when={mark()}>
      {(at) => (
        <Stack title={`${DAY.format(props.mark.at)} Keep this`}>
          <Note>{at().plays}</Note>
          <Ask question={at().question} onAnswer={(value) => typeof value === "string" && props.view.act({ Say: { at: props.mark.at, value } })} />
        </Stack>
      )}
    </Show>
  );
}

/** A check that does not run: its result, what the operator does, and Start. */
function CheckPage(props: { check: Check; view: DoctorView; show: (layout: string) => void }) {
  const alone = () => props.check.group === "The desk alone";
  return (
    <Stack title={props.check.name}>
      <Show when={props.check.result}>{(result) => <ResultPart id={props.check.id} result={result()} view={props.view} show={props.show} />}</Show>
      <Show when={props.check.news}>{(news) => <Note>{alone() ? "" : "New: "}{news()}.</Note>}</Show>
      <Show when={!props.check.result && !alone()}>
        <Note>Your eyes decide. {props.check.time}.</Note>
        <Index each={props.check.does}>{(does, at) => <Note>{at + 1}. {does()}</Note>}</Index>
      </Show>
      <Show when={!alone()}>
        <Show when={props.check.away === null} fallback={<Note>Not here now: {props.check.away}. This check needs it.</Note>}>
          <Button label={props.check.result ? "Start again" : "Start"} sub={props.check.can} onPress={() => props.view.start(props.check.id)} />
        </Show>
      </Show>
    </Stack>
  );
}

/** The step: what the operator does and looks at, and what the desk waits for. After the event, the question. */
function StepPage(props: { step: Step; view: DoctorView }) {
  const act = (what: DoctorAct) => props.view.act(what);
  const facts = () => [
    ...(props.step.does === null ? [] : [{ label: "Do", value: props.step.does }]),
    props.step.memory === null ? { label: "Look at", value: props.step.look } : { label: "From your memory", value: DAY.format(props.step.memory) },
    ...(props.step.until === null ? [] : [{ label: props.step.question ? "The desk saw" : "The desk waits for", value: props.step.until }]),
  ];
  return (
    <Stack title={props.step.name}>
      <Note>{props.step.place}</Note>
      <Facts items={facts()} />
      <Index each={props.step.others}>{(other) => <Note>Not this one: {other()}</Note>}</Index>
      <Show when={props.step.question} fallback={
        <Show when={props.step.stuck} fallback={
          <Show when={props.step.permit} fallback={<Button label="Nothing changed" onPress={() => act("Nothing")} />}>
            {(permit) => (
              <>
                <Note>{permit().says}</Note>
                <Button label={permit().button} sub="Permits this check 1 time" {...offWith(permit().off ?? undefined)} onPress={() => act("Light")} />
              </>
            )}
          </Show>
        }>
          {(stuck) => (
            <>
              <Note colour="danger" role="status">{stuck().missing}</Note>
              <Show when={stuck().tries}>{(tries) => <Note>{tries()}</Note>}</Show>
              <Button label="Try again" onPress={() => act("Again")} />
              <Button label={`End with ${stuck().ends}`} onPress={() => act("Never")} />
            </>
          )}
        </Show>
      }>
        {(question) => (
          <>
            <Ask question={question()} place={props.step.place} pressedAt={props.view.pressedAt} onAnswer={(value) => act({ Answer: { place: props.step.place, value } })} />
            <Button label={question().unseen} onPress={() => act({ Unseen: { place: props.step.place } })} />
          </>
        )}
      </Show>
    </Stack>
  );
}

type Answer = Extract<DoctorAct, { Answer: unknown }>["Answer"]["value"];

/** The colours that a picture of the lights can have, by their names. */
const LIGHT = { Red: "red", Green: "lime", Blue: "blue", White: "white" } as Record<string, string>;
/** Where the slider starts: it does not say what the desk sent. */
const SQUARE = 60;

/**
 * A question with its answers. In a picture the operator presses lights: the names in the order of the rig, with no colour.
 * `place` is the step or the light that it is about: another one starts the answer again.
 */
function Ask(props: { question: Question; place?: string; pressedAt?: () => number; onAnswer: (value: Answer) => void }) {
  const [pressed, setPressed] = createSignal<ReadonlyArray<string>>([]);
  const [square, setSquare] = createSignal(SQUARE);
  const about = createMemo(() => `${props.place} ${props.question.text}`);
  createEffect(on(about, () => {
    setPressed([]);
    setSquare(SQUARE);
  }, { defer: true }));
  const form = () => props.question.form;
  const of = <Kind extends "Picture" | "Choice" | "Compare" | "Tap">(kind: Kind) => {
    const at = form();
    return typeof at === "object" && kind in at ? (at as Extract<typeof at, Record<Kind, unknown>>)[kind] : undefined;
  };
  /** The pressed lights, in the order of the rig. */
  const sends = () => (of("Picture")?.lights ?? []).filter((light) => pressed().includes(light));
  const toggle = (light: string) => setPressed((was) => (was.includes(light) ? was.filter((each) => each !== light) : [...was, light]));
  return (
    <Stack group title={props.question.text}>
      <Index each={of("Choice") ?? []}>{(answer) => <Button label={answer()[1]} onPress={() => props.onAnswer(answer()[0])} />}</Index>
      <Show when={of("Picture")}>
        {(lights) => (
          <>
            <Row>
              <For each={lights().lights}>{(light) => <Button kind="toggle" label={light} state={pressed().includes(light) ? "on" : "off"} onPress={() => toggle(light)} />}</For>
            </Row>
            <Button label={sends().length > 0 ? `Send: ${sends().join(", ")}` : lights().none} onPress={() => props.onAnswer(sends())} />
          </>
        )}
      </Show>
      <Show when={of("Compare")}>
        {(compare) => (
          <>
            <Row>
              <Index each={compare().pictures}>
                {(picture) => (
                  <Button
                    label={picture()[0]}
                    before={<Preview still label={picture()[1].join(", ")} columns={8} rows={picture()[1].length} paint={(_, row) => LIGHT[picture()[1][row] ?? ""] ?? "black"} />}
                    onPress={() => props.onAnswer(picture()[0])}
                  />
                )}
              </Index>
            </Row>
            <Button label={compare().none} onPress={() => props.onAnswer(compare().none)} />
          </>
        )}
      </Show>
      <Show when={form() === "Slider"}>
        <Row>
          <Preview still label="The square" columns={8} rows={8} paint={() => `rgb(${square()}% ${square()}% ${square()}%)`} />
          <Fader label="Light of the square" most={100} value={square()} onChange={setSquare} />
        </Row>
        <Button label="It is as bright now" onPress={() => props.onAnswer(square())} />
      </Show>
      <Show when={of("Tap")}>{(tap) => <Tap times={tap().times} again={tap().again} at={() => props.pressedAt?.() ?? 0} onTaps={props.onAnswer} />}</Show>
    </Stack>
  );
}

/** The operator taps with the button or the Space key. The answer goes with the last of `times` taps. */
function Tap(props: { times: number; again: string | null; at: () => number; onTaps: (times: number[]) => void }) {
  const [taps, setTaps] = createSignal<number[]>([]);
  const tap = () => {
    const all = [...taps(), props.at()];
    setTaps(all.length < props.times ? all : []);
    if (all.length === props.times) props.onTaps(all);
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== " " || isTyping(event.target)) return;
    // The key is a tap everywhere, also on a button that has the focus.
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) tap();
  };
  onMount(() => window.addEventListener("keydown", key, true));
  onCleanup(() => window.removeEventListener("keydown", key, true));
  return (
    <>
      <Button label="Tap" fires="down" onPress={tap} />
      <Note>{taps().length} of {props.times} taps</Note>
      <Show when={taps().length === 0 && props.again}>{(again) => <Note colour="danger" role="status">{again()}</Note>}</Show>
    </>
  );
}

/** The result of a check: its word, how far the proof goes, each fault, and each part with no fact. */
function ResultPart(props: { id: string; result: Result; view: DoctorView; show: (layout: string) => void }): JSX.Element {
  return (
    <Stack label="Result">
      <Row><strong>{props.result.verdict}</strong></Row>
      <Note>{props.result.reach}</Note>
      <Note>{props.result.at === null ? "" : `${DAY.format(props.result.at)}. `}{props.result.build}</Note>
      <Index each={props.result.rules}>
        {(rule) => (
          <Stack group title={rule().name}>
            <Index each={rule().parts}>
              {(part) => (
                <>
                  <Note {...(part().standing === "Fault" ? { colour: "danger" as const } : {})}>{part().says}</Note>
                  <Show when={part().accept}>
                    <Button label={`Good enough: ${part().part}`} onPress={() => props.view.act({ Accept: { check: props.id, rule: rule().name, part: part().part } })} />
                  </Show>
                </>
              )}
            </Index>
            <Index each={rule().limits}>{(limit) => <Allowed limit={limit()} act={props.view.act} />}</Index>
            <Show when={rule().open}>{(layout) => <Button label={`Open ${layout()}`} onPress={() => props.show(layout())} />}</Show>
          </Stack>
        )}
      </Index>
      <Index each={props.result.missing}>{(missing) => <Note>{missing()}</Note>}</Index>
      <Index each={props.result.unused}>{(unused) => <Note>Not used here. {unused()}</Note>}</Index>
    </Stack>
  );
}

/** The number of this check and the allowed number, which counts for each check with this limit. */
function Allowed(props: { limit: Limit; act: (act: DoctorAct) => void }) {
  /** A small number has 2 decimals, and a large one 1. */
  const amount = (value: number) => `${Number(value.toFixed(value < 10 ? 2 : 1))} ${props.limit.unit}`;
  const allow = (value: number) => props.act({ Allow: { limit: props.limit.name, value: Number(value.toFixed(4)) } });
  return (
    <>
      <Show when={props.limit.measured}>{(measured) => <Facts items={[{ label: "This check", value: amount(measured()) }]} />}</Show>
      <Field kind="steps" label="Allowed" value={amount(props.limit.value)} less="Less" more="More" onStep={(by) => allow(props.limit.value + by * props.limit.step)} />
      <Note>{props.limit.first ? "first value" : "your value, for the full desk"}</Note>
      <Show when={props.limit.allow}>{(value) => <Button label={`Allow ${amount(value())}`} onPress={() => allow(value())} />}</Show>
    </>
  );
}
