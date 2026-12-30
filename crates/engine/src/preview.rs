//! The light that a client watches before the press: which topics each client watches, and when each
//! one is calculated. The output thread is not a part of it.
//!
//! ```text
//! Previews::stage, watch --> inbox: the newest stage and lists --> thread "previews": `light` --> inbox: the
//! newest light of each topic --> Previews::light
//! ```
//!
//! Each topic is an [`Arc`]. It stays the same one in the next list while its values stay, so a light
//! goes only to the topic for which it was calculated.

#![expect(
    clippy::disallowed_types,
    reason = "the output thread never touches the inbox"
)]

use crate::front::Hand;
use crate::tick::channels;
use cue_stacks::light::{Frame, FxFrame, Live, Plans, ScriptOf, Scripts, Version, light};
use cue_stacks::preview::{At, LightAt, Of, ScriptShown, ScriptShows, Topic, TopicLight};
use cue_stacks::{FxDrawing, Plan, Show};
use engine_core::{
    ChannelSet, EngineCommand, FxPlaces, LEVELS, Levels, PlayId, Priority, PriorityLevel, State,
    Universes, When, update,
};
use rig::Patch;
use std::collections::BTreeMap;
use std::io;
use std::mem;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// Tells a client that [`Previews::light`] has a light for it.
pub type Wake = Arc<dyn Fn() + Send + Sync>;

/// The play of the cue of a topic.
const PLAY: PlayId = PlayId {
    slot: 0,
    generation: 1,
};

/// The show, the patch and the state of 1 moment.
pub struct Stage {
    pub show: Arc<Show>,
    pub patch: Arc<Patch>,
    pub state: State,
}

/// The previews of all clients, on a thread of their own. It ends with this value.
pub struct Previews {
    inbox: Arc<Mutex<Inbox>>,
    thread: Option<JoinHandle<()>>,
}

#[derive(Default)]
struct Inbox {
    /// The newest one. `None` before the first one that comes while somebody watches.
    stage: Option<Arc<Stage>>,
    clients: BTreeMap<Hand, Client>,
    over: bool,
}

struct Client {
    /// By the id.
    topics: BTreeMap<u32, Watched>,
    wake: Wake,
}

struct Watched {
    topic: Arc<Topic>,
    /// The newest light that the client did not take yet.
    light: Option<TopicLight>,
}

impl Inbox {
    fn is_watched(&self) -> bool {
        self.clients
            .values()
            .any(|client| !client.topics.is_empty())
    }

    /// Takes the stage away when nobody watches: it gets old then.
    fn old_stage(&mut self) -> Option<Arc<Stage>> {
        if self.is_watched() {
            None
        } else {
            self.stage.take()
        }
    }
}

impl Previews {
    pub fn start(universes: Universes) -> io::Result<Self> {
        let inbox = Arc::new(Mutex::new(Inbox::default()));
        let frame = Frame::new(channels()?);
        let thread = thread::Builder::new()
            .name("previews".into())
            // a debug build passes some copies of the state through the stack
            .stack_size(4 * size_of::<State>() + 2 * 1024 * 1024)
            .spawn({
                let inbox = Arc::clone(&inbox);
                move || Previewer::new(universes, frame).run(&inbox)
            })?;
        Ok(Self {
            inbox,
            thread: Some(thread),
        })
    }

    /// The topics are calculated on the stage `now` from now on. Does not ask for it while nobody
    /// watches.
    pub fn stage(&self, now: impl FnOnce() -> Stage) {
        let mut inbox = lock(&self.inbox);
        if inbox.is_watched() {
            let old = inbox.stage.replace(Arc::new(now()));
            drop(inbox);
            drop(old);
            self.unpark();
        }
    }

    /// `hand` can watch until [`Self::close`].
    pub fn open(&self, hand: Hand, wake: Wake) {
        let topics = BTreeMap::new();
        lock(&self.inbox)
            .clients
            .insert(hand, Client { topics, wake });
    }

    /// `hand` watches `topics` and nothing else. The later one of 2 topics with 1 id counts.
    pub fn watch(&self, hand: Hand, topics: Vec<Topic>) {
        let topics: BTreeMap<u32, Topic> = topics.into_iter().map(|t| (t.id, t)).collect();
        let mut inbox = lock(&self.inbox);
        let Some(client) = inbox.clients.get_mut(&hand) else {
            return;
        };
        let mut before = mem::take(&mut client.topics);
        let watched = topics.into_iter().map(|(id, topic)| {
            let same = before.remove(&id).filter(|last| *last.topic == topic);
            let new = || Watched {
                topic: Arc::new(topic),
                light: None,
            };
            (id, same.unwrap_or_else(new))
        });
        client.topics = watched.collect();
        let old = inbox.old_stage();
        drop(inbox);
        drop(old);
        self.unpark();
    }

    /// A light that `hand` did not take yet, of a topic of its newest list.
    pub fn light(&self, hand: Hand) -> Option<TopicLight> {
        let mut inbox = lock(&self.inbox);
        let client = inbox.clients.get_mut(&hand)?;
        (client.topics.values_mut()).find_map(|watched| watched.light.take())
    }

    /// `hand` is gone.
    pub fn close(&self, hand: Hand) {
        let mut inbox = lock(&self.inbox);
        inbox.clients.remove(&hand);
        let old = inbox.old_stage();
        drop(inbox);
        drop(old);
        self.unpark();
    }

    fn unpark(&self) {
        if let Some(thread) = &self.thread {
            thread.thread().unpark();
        }
    }
}

impl Drop for Previews {
    fn drop(&mut self) {
        lock(&self.inbox).over = true;
        self.unpark();
        if let Some(thread) = self.thread.take() {
            drop(thread.join());
        }
    }
}

fn lock(inbox: &Mutex<Inbox>) -> MutexGuard<'_, Inbox> {
    inbox.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Gives `hand` the light `at` of `topic`, unless its list has another topic now.
fn tell(inbox: &Mutex<Inbox>, hand: Hand, topic: &Arc<Topic>, at: Vec<LightAt>) {
    let mut inbox = lock(inbox);
    if let Some(client) = inbox.clients.get_mut(&hand)
        && let Some(watched) = client.topics.get_mut(&topic.id)
        && Arc::ptr_eq(&watched.topic, topic)
    {
        watched.light = Some(TopicLight { id: topic.id, at });
        let wake = Arc::clone(&client.wake);
        drop(inbox);
        wake();
    }
}

/// The thread: 1 calculation for all topics, one after the other.
struct Previewer {
    plans: Plans,
    live: Live,
    frame: Frame,
    raw: (Vec<Levels>, Vec<ChannelSet>),
    /// The patch whose field table is in `plans`.
    patch: Option<Arc<Patch>>,
    known: BTreeMap<(Hand, u32), Known>,
}

/// A topic with its last light, and what this light was made from.
struct Known {
    topic: Arc<Topic>,
    from: Option<MadeFrom>,
    /// The plan of its cue alone, with the cue of each row of Go and Back.
    alone: Option<(Arc<Plan>, [u16; LEVELS])>,
    light: Vec<LightAt>,
}

struct MadeFrom {
    /// The plan of the cue stack in the show.
    saved: Option<Arc<Plan>>,
    patch: Arc<Patch>,
    bpm: f64,
}

impl Previewer {
    fn new(universes: Universes, frame: Frame) -> Self {
        let count = usize::from(universes.count());
        Self {
            plans: Plans::new(universes),
            live: Live::new(Priority::RealTime),
            frame,
            raw: (vec![Levels::ZERO; count], vec![ChannelSet::NONE; count]),
            patch: None,
            known: BTreeMap::new(),
        }
    }

    fn run(mut self, inbox: &Mutex<Inbox>) {
        loop {
            let (stage, topics) = {
                let inbox = lock(inbox);
                if inbox.over {
                    return;
                }
                let topics: Vec<(Hand, Arc<Topic>)> = (inbox.clients.iter())
                    .flat_map(|(hand, client)| {
                        let topics = client.topics.values();
                        topics.map(|watched| (*hand, Arc::clone(&watched.topic)))
                    })
                    .collect();
                (inbox.stage.clone(), topics)
            };
            let mut before = mem::take(&mut self.known);
            if let Some(stage) = stage {
                for (hand, topic) in topics {
                    let mut known = (before.remove(&(hand, topic.id)))
                        .filter(|known| Arc::ptr_eq(&known.topic, &topic))
                        .unwrap_or_else(|| Known {
                            topic: Arc::clone(&topic),
                            from: None,
                            alone: None,
                            light: Vec::new(),
                        });
                    if self.renews(&stage, &mut known) {
                        tell(inbox, hand, &topic, known.light.clone());
                    }
                    self.known.insert((hand, topic.id), known);
                }
            }
            drop(before);
            thread::park();
        }
    }

    /// Calculates the light of `known` again when the stage has something else for it. Whether it is
    /// another light. A topic that had no light yet and is not in the show has none: an edit can be
    /// accepted before the stage has it.
    fn renews(&mut self, stage: &Stage, known: &mut Known) -> bool {
        let Of::Cue { stack, .. } = known.topic.light;
        let saved = stage.show.plan(stack).ok();
        let bpm = stage.state.clock().reading().bpm;
        let place = |plan: &Option<Arc<Plan>>| plan.as_ref().map(Arc::as_ptr);
        match &known.from {
            Some(from) if place(&from.saved) == place(&saved) => {
                if Arc::ptr_eq(&from.patch, &stage.patch) && from.bpm == bpm {
                    return false;
                }
            }
            _ => known.alone = (stage.show.plan_alone(known.topic.light, &stage.patch)).ok(),
        }
        known.from = Some(MadeFrom {
            saved,
            patch: Arc::clone(&stage.patch),
            bpm,
        });
        let light = (known.alone.as_ref())
            .map(|alone| self.lights(stage, alone, &known.topic))
            .unwrap_or_default();
        let other = light != known.light;
        known.light = light;
        other
    }

    /// The light of `plan` at each time of `topic`, from a start now with `cues`.
    fn lights(
        &mut self,
        stage: &Stage,
        (plan, cues): &(Arc<Plan>, [u16; LEVELS]),
        topic: &Topic,
    ) -> Vec<LightAt> {
        let Some(stack) = plan.stack() else {
            return Vec::new();
        };
        self.follow(&stage.patch);
        let [version, ..] = &mut self.plans.plays;
        *version = Some(Version {
            play: PLAY,
            sent: 0,
            plan: Arc::clone(plan),
        });
        let start = EngineCommand::Start {
            play: PLAY,
            stack,
            priority: PriorityLevel::Normal,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        };
        let shows = EngineCommand::ShowCues {
            play: PLAY,
            cues: *cues,
        };
        let started = self.after(stage.state.beside(), [start, shows]);
        let At::After(times) = &topic.at;
        (times.iter())
            .map(|&ms| {
                let now = started.now + Duration::from_millis(ms.into());
                let settle = EngineCommand::Settle { at: now };
                self.live.state = self.after(started, [EngineCommand::Tick { now }, settle]);
                self.live.places = FxPlaces::FREE;
                let mut scripts = NoPictures(Vec::new());
                let (levels, holds) = &self.raw;
                light(
                    &self.plans,
                    &mut self.live,
                    (levels, holds),
                    (&mut scripts, &mut ()),
                    &mut self.frame,
                );
                LightAt {
                    ms,
                    fixtures: stage.patch.lights(self.frame.channels.values()),
                    scripts: scripts.0,
                }
            })
            .collect()
    }

    /// `state` after `commands`.
    fn after(&mut self, state: State, commands: [EngineCommand; 2]) -> State {
        let (levels, holds) = &mut self.raw;
        (commands.into_iter()).fold(state, |state, command| {
            update(state, levels, holds, &mut self.live.grabs, command)
        })
    }

    fn follow(&mut self, patch: &Arc<Patch>) {
        if !(self.patch.as_ref()).is_some_and(|last| Arc::ptr_eq(last, patch)) {
            let old = mem::replace(&mut self.plans.table, patch.prepare());
            self.frame.follow(&old, &self.plans.table);
            self.patch = Some(Arc::clone(patch));
        }
    }
}

/// No script draws here, so each FX with a script waits for its picture.
struct NoPictures(Vec<ScriptShown>);

impl Scripts for NoPictures {
    fn ask(&mut self, _: (usize, u64), of: ScriptOf, _: &Arc<FxDrawing>, _: FxFrame) {
        let item = of.item();
        if let (Some(stack), Ok(cue), Ok(at)) = (
            item.stack,
            (item.cue + 1).try_into(),
            (item.at + 1).try_into(),
        ) {
            self.0.push(ScriptShown {
                stack,
                cue,
                at,
                shows: ScriptShows::Waits,
            });
        }
    }

    fn shown(&self, _: usize) -> &[[u8; 3]] {
        &[]
    }
}
