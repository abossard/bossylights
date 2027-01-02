//! The light that a client watches before the press: which topics each client watches, and when each
//! one is calculated. The output thread is not a part of it.
//!
//! ```text
//! Previews::stage, watch --> inbox: the newest stage and lists --> thread "previews": `light` --> inbox: the
//! newest light of each topic --> Previews::light
//!
//! "previews": an FX with a script --> `scripts`: the threads of the FX --> a picture wakes "previews"
//! ```
//!
//! Each topic is an [`Arc`]. It stays the same one in the next list while its values stay, so a light
//! goes only to the topic for which it was calculated. The number of its id stays while the id is in
//! each list, so a topic with other values keeps its clock.

#![expect(
    clippy::disallowed_types,
    reason = "the output thread never touches the inbox"
)]

mod scripts;

use crate::draw_threads;
use crate::engine::Engine;
use crate::front::Hand;
use crate::fx_lane::LoadDraw;
use crate::output_wait::OutputWaits;
use cue_stacks::light::{Frame, Live, Next, Plans, Size, Version, Wheels, light, run_all_fx};
use cue_stacks::preview::{At, LightAt, Topic, TopicLight};
use cue_stacks::{Plan, Show};
use engine_core::{
    EngineCommand, FxPlaces, LEVELS, Play, PlayId, Priority, PriorityLevel, RawHolds, Since, State,
    Text, When,
};
use measure::{Summary, Times};
use rig::Patch;
use scripts::{Painters, Starts};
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

/// The time between 2 frames that a still topic goes through up to its time.
const FRAME: Duration = Duration::from_nanos(1_000_000_000 / 60);
/// The most of these frames. A client can ask for each time: a later one has a longer time between 2 frames.
const FRAMES: u32 = 60 * 60;

/// The show, the patch and the state of 1 moment. The state needs only what [`State::beside`] has.
pub struct Stage {
    pub show: Arc<Show>,
    pub patch: Arc<Patch>,
    pub state: State,
}

/// What the previews report about their work. A `Summary` is `None` before its first count.
pub struct PreviewLoad {
    /// The topics that all clients watch now.
    pub watched: usize,
    /// The time of each round that calculated a light: all topics, one after the other.
    pub round: Option<Summary>,
    /// How old each light was when its client took it: the time since the engine frame that it is
    /// calculated from.
    pub age: Option<Summary>,
    /// The scripts that wait for a thread now.
    pub waiting: usize,
    /// The scripts that did not answer in the last round, and their files.
    pub no_answer: usize,
    pub silent: Vec<Text>,
}

/// A light that a client takes.
pub struct TakenLight {
    pub light: TopicLight,
    /// For the first light of a topic.
    pub way: Option<LightWay>,
}

/// The way of the first light of a topic. Each time is one of the engine clock.
#[derive(Clone, Copy)]
pub struct LightWay {
    /// The client gave the topic.
    pub asked: Duration,
    /// The calculation of the light started.
    pub begun: Duration,
    pub made: Duration,
    /// The client took the light.
    pub taken: Duration,
}

/// The previews of all clients, on a thread of their own. It ends with this value.
pub struct Previews {
    /// It has the engine clock.
    clock: Arc<OutputWaits>,
    inbox: Arc<Mutex<Inbox>>,
    threads: draw_threads::Scripts,
    thread: Option<JoinHandle<()>>,
}

#[derive(Default)]
struct Inbox {
    /// The newest one. `None` before the first one that comes while somebody watches.
    stage: Option<Arc<Stage>>,
    clients: BTreeMap<Hand, Client>,
    /// The last number that an id or a turn got.
    count: u64,
    over: bool,
    /// The time of each round that calculated a light.
    rounds: Times,
    /// The age of each light that a client took.
    ages: Times,
    /// The scripts that did not answer in the last round.
    silent: Vec<Text>,
}

struct Client {
    /// By the id.
    topics: BTreeMap<u32, Watched>,
    wake: Wake,
}

struct Watched {
    topic: Arc<Topic>,
    /// When the client gave the topic. `None` after its first light.
    asked: Option<Duration>,
    /// The newest light that the client did not take yet.
    light: Option<Made>,
    /// The number of its id, which is a new one after a list without the id.
    id: u64,
    /// A new number each time that the client takes a light of it. The lowest one is the next.
    turn: u64,
}

/// A light with its times on the engine clock.
struct Made {
    light: TopicLight,
    /// The engine frame that it is calculated from.
    frame: Duration,
    begun: Duration,
    made: Duration,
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

impl Engine {
    /// The previews on the clock of this engine. The scripts of their FX, from `load`, share the threads with
    /// those of the stage, which always go before them.
    pub fn previews(&self, load: &LoadDraw) -> io::Result<Previews> {
        Previews::start(load, self.output_waits(), self.fx.scripts())
    }
}

impl Previews {
    /// The scripts of the FX draw with those that `load` gives, on `threads`.
    fn start(
        load: &LoadDraw,
        clock: Arc<OutputWaits>,
        threads: draw_threads::Scripts,
    ) -> io::Result<Self> {
        let inbox = Arc::new(Mutex::new(Inbox::default()));
        let thread = thread::Builder::new().name("previews".into()).spawn({
            let inbox = Arc::clone(&inbox);
            let load = Arc::clone(load);
            let clock = Arc::clone(&clock);
            let threads = threads.clone();
            move || {
                let painters = Painters::new(load, Arc::clone(&clock), threads);
                Previewer::new(painters).run(&clock, &inbox);
            }
        })?;
        Ok(Self {
            clock,
            inbox,
            threads,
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
        let asked = Some(self.clock.now());
        let mut inbox = lock(&self.inbox);
        let Inbox { clients, count, .. } = &mut *inbox;
        let Some(client) = clients.get_mut(&hand) else {
            return;
        };
        let mut before = mem::take(&mut client.topics);
        let watched = topics.into_iter().map(|(id, topic)| {
            let watched = match before.remove(&id) {
                Some(last) if *last.topic == topic => last,
                Some(last) => Watched {
                    topic: Arc::new(topic),
                    asked,
                    light: None,
                    ..last
                },
                None => {
                    *count += 1;
                    Watched {
                        topic: Arc::new(topic),
                        asked,
                        light: None,
                        id: *count,
                        turn: *count,
                    }
                }
            };
            (id, watched)
        });
        client.topics = watched.collect();
        let old = inbox.old_stage();
        drop(inbox);
        drop(old);
        self.unpark();
    }

    /// A light that `hand` did not take yet, of the topic of its newest list that waits longest for
    /// its turn.
    pub fn light(&self, hand: Hand) -> Option<TakenLight> {
        let mut inbox = lock(&self.inbox);
        let Inbox {
            clients,
            count,
            ages,
            ..
        } = &mut *inbox;
        let next = (clients.get_mut(&hand)?.topics.values_mut())
            .filter(|watched| watched.light.is_some())
            .min_by_key(|watched| watched.turn)?;
        *count += 1;
        next.turn = *count;
        let made = next.light.take()?;
        let taken = self.clock.now();
        ages.count(taken.saturating_sub(made.frame));
        Some(TakenLight {
            light: made.light,
            way: next.asked.take().map(|asked| LightWay {
                asked,
                begun: made.begun,
                made: made.made,
                taken,
            }),
        })
    }

    pub fn load(&self) -> PreviewLoad {
        let inbox = lock(&self.inbox);
        PreviewLoad {
            watched: (inbox.clients.values())
                .map(|client| client.topics.len())
                .sum(),
            round: inbox.rounds.summary(),
            age: inbox.ages.summary(),
            waiting: self.threads.waiting(draw_threads::For::Preview).scripts,
            no_answer: inbox.silent.len(),
            silent: inbox.silent.clone(),
        }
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

fn lock<T>(shared: &Mutex<T>) -> MutexGuard<'_, T> {
    shared.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Gives `hand` the light `made` of `topic`, unless its list has another topic now.
fn tell(inbox: &Mutex<Inbox>, hand: Hand, topic: &Arc<Topic>, made: Made) {
    let mut inbox = lock(inbox);
    if let Some(client) = inbox.clients.get_mut(&hand)
        && let Some(watched) = client.topics.get_mut(&topic.id)
        && Arc::ptr_eq(&watched.topic, topic)
    {
        watched.light = Some(made);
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
    /// What they have memory for.
    size: Size,
    /// The patch whose field table is in `plans`.
    patch: Option<Arc<Patch>>,
    /// By the number of the id.
    known: BTreeMap<u64, Known>,
    painters: Painters,
}

/// A topic with its last light.
struct Known {
    topic: Arc<Topic>,
    /// The stage of this light. The light with a new picture is made from it again, so the script gets
    /// no new ask then.
    from: Option<Arc<Stage>>,
    /// The plan of its cue alone, with the cue of each row of Go and Back.
    alone: Option<(Arc<Plan>, [u16; LEVELS])>,
    sets_intensity: bool,
    light: Vec<LightAt>,
    run: Option<Run>,
}

/// What a topic that moves keeps between 2 lights.
struct Run {
    /// The play at its last light. When it ended after it, it ends again in each light.
    play: Play,
    /// Its moment when it stopped and its values stayed.
    frozen: Option<Since>,
    places: FxPlaces,
    wheels: Wheels,
    /// The plan whose FX have the `places`.
    plan: Arc<Plan>,
}

impl Previewer {
    fn new(painters: Painters) -> Self {
        let size = Size::of(&Default::default(), 1);
        let none = Size::default();
        Self {
            plans: Plans::new(size.plays),
            live: Live::new(Priority::RealTime, &size, &none),
            frame: Frame::new(&size, &none),
            size,
            patch: None,
            known: BTreeMap::new(),
            painters,
        }
    }

    fn run(mut self, clock: &OutputWaits, inbox: &Mutex<Inbox>) {
        loop {
            let started = clock.now();
            let mut calculated = false;
            let (stage, topics) = {
                let inbox = lock(inbox);
                if inbox.over {
                    return;
                }
                let topics: Vec<(Hand, u64, Arc<Topic>)> = (inbox.clients.iter())
                    .flat_map(|(hand, client)| {
                        let topics = client.topics.values();
                        topics.map(|watched| (*hand, watched.id, Arc::clone(&watched.topic)))
                    })
                    .collect();
                (inbox.stage.clone(), topics)
            };
            (self.painters).take_pictures(stage.as_ref().map(|stage| stage.state.now));
            let mut before = mem::take(&mut self.known);
            if let Some(stage) = stage {
                for (hand, id, topic) in topics {
                    let mut known = match before.remove(&id) {
                        Some(known) if Arc::ptr_eq(&known.topic, &topic) => known,
                        last => Known {
                            topic: Arc::clone(&topic),
                            from: None,
                            alone: None,
                            sets_intensity: false,
                            light: Vec::new(),
                            run: last.and_then(|known| known.run),
                        },
                    };
                    let begun = clock.now();
                    if let Some(is_other) = self.renews(id, &stage, &mut known) {
                        calculated = true;
                        if is_other {
                            let light = TopicLight {
                                id: topic.id,
                                sets_intensity: known.sets_intensity,
                                at: known.light.clone(),
                            };
                            let made = Made {
                                light,
                                frame: (known.from.as_ref()).map_or(begun, |from| from.state.now),
                                begun,
                                made: clock.now(),
                            };
                            tell(inbox, hand, &topic, made);
                        }
                    }
                    self.known.insert(id, known);
                }
            }
            drop(before);
            (self.painters).end(|id| self.known.contains_key(&id));
            {
                let mut inbox = lock(inbox);
                if calculated {
                    inbox.rounds.count(clock.now().saturating_sub(started));
                }
                inbox.silent = self.painters.silent().collect();
            }
            thread::park();
        }
    }

    /// Calculates the light of `known`, which has the number `id`, again when the stage or a script has
    /// something else for it. A topic that moves has that in each frame. Whether it shows something else,
    /// and `None` with no calculation.
    /// A topic that had no light yet and is not in the show has none: an edit can be accepted before the
    /// stage has it.
    fn renews(&mut self, id: u64, newest: &Arc<Stage>, known: &mut Known) -> Option<bool> {
        let of = &known.topic.light;
        // a cue changes with the plan of its cue stack, and values with each change of the show and the patch
        let saved = |stage: &Stage| match of.first() {
            Some((stack, _)) => {
                let plan = stage.show.plan(stack).ok();
                (plan.map(|plan| Arc::as_ptr(&plan).cast::<()>()), None)
            }
            None => (
                Some(Arc::as_ptr(stage.show.things()).cast()),
                Some(Arc::as_ptr(&stage.patch)),
            ),
        };
        let bpm = |stage: &Stage| stage.state.clock().reading().bpm;
        let was_set = known.sets_intensity;
        let stage = match &known.from {
            Some(from) if saved(from) == saved(newest) => {
                let same_time = match known.topic.at {
                    // An audio source changes the tempo all the time. A new tempo starts each script again
                    // only after its picture for the last one, so there is always a next picture.
                    At::After(_) => bpm(from) == bpm(newest) || self.painters.work(id),
                    At::Now => from.state.frame == newest.state.frame,
                };
                if !(Arc::ptr_eq(&from.patch, &newest.patch) && same_time) {
                    Arc::clone(newest)
                } else if self.painters.renews(id) {
                    Arc::clone(from)
                } else {
                    return None;
                }
            }
            _ => {
                known.alone = (newest.show.plan_alone(of, &newest.patch)).ok();
                known.sets_intensity = newest.show.sets_intensity(of, &newest.patch);
                Arc::clone(newest)
            }
        };
        self.painters.begin(id);
        let light = self.lights(id, &stage, known);
        known.from = Some(stage);
        let shows = light.iter().map(LightAt::shows);
        let other =
            !shows.eq(known.light.iter().map(LightAt::shows)) || was_set != known.sets_intensity;
        known.light = light;
        Some(other)
    }

    /// The light of `known` at each of its times. Empty when the show does not have it.
    fn lights(&mut self, id: u64, stage: &Stage, known: &mut Known) -> Vec<LightAt> {
        let Some((plan, cues)) = &known.alone else {
            return Vec::new();
        };
        let Some(stack) = plan.stack() else {
            return Vec::new();
        };
        self.follow(&stage.patch);
        let Some(version) = self.plans.plays.first_mut() else {
            return Vec::new();
        };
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
        self.live.state = (stage.state.clone()).with_room(self.size.plays, 0, self.size.masters, 0);
        self.apply(start);
        self.apply(shows);
        let press = self.live.state.now;
        match &known.topic.at {
            At::After(times) => {
                let mut times: Vec<(u32, usize)> = times.iter().copied().zip(0..).collect();
                times.sort_unstable();
                let last = times.last().map_or(0, |(ms, _)| *ms);
                let step = (plan.needs_frames())
                    .then(|| FRAME.max(Duration::from_millis(last.into()) / FRAMES));
                let mut starts = Starts::default();
                self.live.places = FxPlaces::FREE;
                self.live.wheels.clear();
                run_all_fx(&self.plans, &mut self.live, &mut starts);
                let mut lights: Vec<(usize, LightAt)> = (times.into_iter())
                    .map(|(ms, at)| {
                        self.go_to(press + Duration::from_millis(ms.into()), step, &mut starts);
                        (at, self.light_at(stage, ms, (id, at, Some(&starts))))
                    })
                    .collect();
                lights.sort_unstable_by_key(|(at, _)| *at);
                lights.into_iter().map(|(_, light)| light).collect()
            }
            At::Now => {
                self.live.wheels = known
                    .run
                    .as_ref()
                    .map(|run| run.wheels.clone())
                    .unwrap_or_default();
                self.live.places = match &known.run {
                    Some(run) if Arc::ptr_eq(&run.plan, plan) => {
                        self.live.frozen.fill(run.frozen);
                        self.live.state.go_on(&run.play);
                        run.places.clone()
                    }
                    Some(run) => {
                        let mut places = run.places.clone();
                        places.moved(PLAY.slot(), |item| run.plan.fx_after(item, plan));
                        self.live.state.start_as(&run.play);
                        places
                    }
                    None => FxPlaces::FREE,
                };
                let Some(play) = self.live.state.play_at(PLAY.slot()).copied() else {
                    return Vec::new();
                };
                self.settle();
                let ms = self.live.state.since(play.begun).as_millis();
                let light = self.light_at(stage, ms.try_into().unwrap_or(u32::MAX), (id, 0, None));
                let frozen = self.live.frozen.first().copied().flatten();
                known.run = Some(Run {
                    play: *self.live.state.play_at(PLAY.slot()).unwrap_or(&play),
                    frozen,
                    places: std::mem::take(&mut self.live.places),
                    wheels: std::mem::take(&mut self.live.wheels),
                    plan: Arc::clone(plan),
                });
                vec![light]
            }
        }
    }

    /// The play in `live` goes on to `to`, in frames that are `step` apart: `starts` gets the first frame of
    /// each script that starts. With no `step` it goes there at once, and its FX go on since the press.
    fn go_to(&mut self, to: Duration, step: Option<Duration>, starts: &mut Starts) {
        loop {
            let next = step.map(|step| self.live.state.now.saturating_add(step));
            let now = next.map_or(to, |next| next.min(to));
            self.apply(EngineCommand::Tick { now });
            self.apply(EngineCommand::Settle { at: now });
            self.settle();
            if step.is_some() {
                run_all_fx(&self.plans, &mut self.live, starts);
            } else {
                // the FX get the places and the runs that they got at the press
                self.live.places = FxPlaces::FREE;
            }
            if now >= to {
                return;
            }
        }
    }

    /// The play in `live` does what it does in this frame with no press, as on the stage.
    fn settle(&mut self) {
        let Some(play) = self.live.state.play_at(PLAY.slot()) else {
            return;
        };
        let command = match self.plans.next_of(&self.live.state, play) {
            Some(Next::Ends) => EngineCommand::Release { play: PLAY },
            Some(Next::Stops(stop)) => {
                self.live
                    .frozen
                    .fill(Some(self.live.state.sample_since(play)));
                EngineCommand::Stop(stop)
            }
            Some(Next::Starts(active)) => {
                self.live.state.set_active(PLAY, active);
                return;
            }
            None => return,
        };
        self.apply(command);
    }

    /// The light of the play in `live` at its time, which is `ms` after the press. It is the time `at` of
    /// the topic `id`. A topic that does not move has the `starts` of its scripts.
    fn light_at(
        &mut self,
        stage: &Stage,
        ms: u32,
        (id, at, starts): (u64, usize, Option<&Starts>),
    ) -> LightAt {
        let mut scripts = self.painters.at(id, at, starts);
        light(
            &self.plans,
            &mut self.live,
            &RawHolds::default(),
            (&mut scripts, &mut ()),
            &mut self.frame,
        );
        LightAt {
            ms,
            fixtures: stage
                .patch
                .lights(|universe| self.frame.channels.values(universe)),
            scripts: scripts.says,
        }
    }

    /// `command` changes the state in `live`.
    fn apply(&mut self, command: EngineCommand) {
        self.live
            .state
            .apply(&mut RawHolds::default(), &mut self.live.grabs, command);
    }

    fn follow(&mut self, patch: &Arc<Patch>) {
        if !(self.patch.as_ref()).is_some_and(|last| Arc::ptr_eq(last, patch)) {
            let table = patch.prepare();
            let size = self.size.with(&Size::of(&table, 1));
            if !self.size.covers(&size) {
                self.live
                    .take_room(&mut Live::new(Priority::RealTime, &size, &self.size));
                self.frame.take_room(&mut Frame::new(&size, &self.size));
                self.size = size;
            }
            let old = mem::replace(&mut self.plans.table, table);
            self.frame.follow(&old, &self.plans.table);
            self.patch = Some(Arc::clone(patch));
        }
    }
}
