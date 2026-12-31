// What the engine tells the window with no question for each change: the light of a cue, and what the selected fixtures can do. The engine keeps 1 list of topics for each window, so only this file sends it.
import { batch, createEffect, createMemo, createRoot, createSignal, on, onCleanup, untrack, type Accessor } from "solid-js";
import type { Engine, TopicAnswer } from "../engine";
import { eachPart } from "./selection";
import { wireTopic, type Topic } from "./today";

/** Gives the function for 1 topic: its last answer, until the topic goes. 2 equal topics are 1 topic for the engine. With another topic, the answer before shows until the new one comes. */
export function createWatch(engine: Engine) {
  /** The topics on the screen by their text, each with its id and how many parts show it. */
  const [topics, setTopics] = createSignal<ReadonlyMap<string, { id: number; topic: Topic; users: number }>>(new Map());
  const [answers, setAnswers] = createSignal<ReadonlyMap<number, TopicAnswer>>(new Map());
  let last = 0;
  const count = (key: string, topic: Topic, by: 1 | -1) => batch(() => {
    const { id, users } = untrack(topics).get(key) ?? { id: ++last, users: 0 };
    const isGone = users + by === 0;
    setTopics((before) => { const now = new Map(before); if (isGone) now.delete(key); else now.set(key, { id, topic, users: users + by }); return now; });
    if (isGone) setAnswers((before) => { const now = new Map(before); now.delete(id); return now; });
  });

  engine.onTopic((answer) => {
    const { id } = "Light" in answer ? answer.Light : "Choices" in answer ? answer.Choices : answer.CueContents;
    // An answer to an older topic can still come.
    if ([...untrack(topics).values()].some((topic) => topic.id === id)) setAnswers((before) => new Map(before).set(id, answer));
  });
  /** The list as the engine takes it. It goes out again when a group goes. */
  const list = createMemo(() => (engine.ready() ? [...topics().values()].flatMap(({ id, topic }) => { const wire = wireTopic(topic, engine.picture()?.groups ?? []); return wire ? [{ id, ...("choices" in topic ? { choices: eachPart(topic.choices) } : wire) }] : []; }) : undefined), undefined, { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  /** The engine refuses the full list when 1 cue is not in the show. So the list also goes out again when the cues change. */
  const cues = createMemo(() => engine.picture()?.cues);
  createEffect(on([list, cues], ([now], before) => {
    if (now && (now.length > 0 || (before?.[0]?.length ?? 0) > 0)) void engine.watch(now);
  }));

  /** With a `name`, a changed topic keeps its id, so the scripts of an FX go on while he changes a setting. 1 part of the window has the name. */
  const watch = (topic: Accessor<Topic | undefined>, name?: string): Accessor<TopicAnswer | undefined> => {
    if (name !== undefined) {
      createEffect(() => {
        const now = topic();
        setTopics((before) => { const next = new Map(before); if (now) next.set(name, { id: before.get(name)?.id ?? ++last, topic: now, users: 1 }); else next.delete(name); return next; });
      });
      onCleanup(() => setTopics((before) => { const next = new Map(before); next.delete(name); return next; }));
      return createMemo(() => (topic() ? answers().get(topics().get(name)?.id ?? 0) : undefined));
    }
    const key = createMemo(() => { const now = topic(); return now && JSON.stringify(now); });
    createEffect(() => {
      const now = key();
      if (now === undefined) return;
      const what = JSON.parse(now) as Topic;
      count(now, what, 1);
      onCleanup(() => count(now, what, -1));
    });
    return createMemo<TopicAnswer | undefined>((was) => {
      const now = key();
      return now === undefined ? undefined : (answers().get(topics().get(now)?.id ?? 0) ?? was);
    });
  };
  /** Asks 1 time. Undefined: the engine is gone. */
  const once = (topic: Topic) => new Promise<TopicAnswer | undefined>((resolve) => createRoot((dispose) => {
    const answer = watch(() => topic);
    createEffect(() => {
      if (!answer() && engine.ready()) return;
      resolve(answer());
      dispose();
    });
  }));
  return { watch, once };
}
export type Topics = ReturnType<typeof createWatch>;
export type Watch = Topics["watch"];
