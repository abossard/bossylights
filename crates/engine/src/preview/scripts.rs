//! The scripts of the FX in the previews. This file alone decides what each of them draws next, and which one
//! does not answer.
//!
//! They draw on the threads of the FX, after the scripts of the stage (`draw_threads.rs`). Each FX of a light
//! has a script of its own. With more work than the threads can do, each picture moves with fewer frames in a
//! second. The most heap of a script grows with its cells (`Limits` in `fx-script`).

#![expect(
    clippy::disallowed_types,
    reason = "the output thread never touches the previews"
)]

use super::lock;
use crate::draw_threads::{self, Asked, Asks, Bell, Draws, For};
use crate::fx_lane::{ANSWERS, Ask, FxPicture, LoadDraw, RunningFx};
use crate::output_wait::OutputWaits;
use cue_stacks::FxDrawing;
use cue_stacks::light::{FxFrame, ScriptOf, Scripts};
use cue_stacks::preview::{ScriptShown, ScriptShows};
use engine_core::Text;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, Weak};
use std::thread::{self, Thread};
use std::time::Duration;

/// The number of a topic, the place of a time in it, and the place of the FX in this light.
type Key = (u64, usize, usize);

/// The scripts of all topics, for the thread of the previews.
pub(super) struct Painters {
    load: LoadDraw,
    clock: Arc<OutputWaits>,
    threads: draw_threads::Scripts,
    bell: Bell,
    /// The thread that this value belongs to: a picture wakes it.
    previews: Thread,
    views: BTreeMap<Key, View>,
    /// The scripts that no view has any more, while their last call goes on.
    gone: Vec<Gone>,
    /// The engine time of the newest stage.
    now: Duration,
}

/// An FX with a script in the light of a topic.
struct View {
    /// The newest one.
    ask: Ask,
    shared: Arc<Mutex<Shared>>,
    /// Whether the picture of `ask` came.
    is_answered: bool,
    /// The engine time at which the call began that goes on.
    since: Option<Duration>,
    shown: Option<FxPicture>,
    /// Whether `shown` came after the last light.
    is_new: bool,
    /// What the last light says of it.
    said: Option<ScriptShows>,
    /// Whether the last light has this FX.
    is_lit: bool,
}

struct Gone {
    file: Text,
    since: Duration,
    shared: Arc<Mutex<Shared>>,
}

/// What a view shares with the [`Painter`] of its script. The script ends with the view.
#[derive(Default)]
struct Shared {
    /// The newest ask, until a call takes it.
    ask: Option<Ask>,
    /// The rest of an ask that comes in parts ([`Ask::parts`]).
    rest: Option<Ask>,
    /// Whether the topic does not move: 1 picture is all that it needs.
    still: bool,
    /// The engine time at which the call began that goes on.
    since: Option<Duration>,
    /// The script between 2 calls.
    script: Option<RunningFx>,
    /// The newest frame that the script drew.
    asked: Option<FxFrame>,
    /// The picture that came after the last [`Painters::take_pictures`].
    came: Option<FxPicture>,
}

/// The script of a view on the threads of the FX.
struct Painter {
    shared: Weak<Mutex<Shared>>,
    load: LoadDraw,
    clock: Arc<OutputWaits>,
    previews: Thread,
}

impl Painters {
    pub(super) fn new(
        load: LoadDraw,
        clock: Arc<OutputWaits>,
        threads: draw_threads::Scripts,
    ) -> Self {
        Self {
            load,
            clock,
            bell: threads.bell(),
            threads,
            previews: thread::current(),
            views: BTreeMap::new(),
            gone: Vec::new(),
            now: Duration::ZERO,
        }
    }

    /// Before the lights: takes the pictures that came. `now` is the engine time of the newest stage. A picture
    /// that comes later shows in the next lights, so that a topic gets 1 light for each picture.
    pub(super) fn take_pictures(&mut self, now: Option<Duration>) {
        self.now = now.unwrap_or(self.now);
        for view in self.views.values_mut() {
            let mut shared = lock(&view.shared);
            let came = shared.came.take();
            view.since = shared.since;
            view.is_answered = !shared.is_asked() && shared.since.is_none();
            drop(shared);
            if came.is_some() {
                view.shown = came;
                view.is_new = true;
            }
        }
        self.gone.retain(|gone| lock(&gone.shared).since.is_some());
    }

    /// Whether a script in the last light of `topic` did not give its picture for it yet.
    pub(super) fn work(&self, topic: u64) -> bool {
        self.views_of(topic).any(|view| !view.is_answered)
    }

    /// Whether an FX in the last light of `topic` shows something else now.
    pub(super) fn renews(&self, topic: u64) -> bool {
        self.views_of(topic)
            .any(|view| view.is_new || view.said != self.says(view))
    }

    /// `topic` gets a new light, with [`Self::at`] for each of its times.
    pub(super) fn begin(&mut self, topic: u64) {
        for (_, view) in self.views.range_mut((topic, 0, 0)..(topic + 1, 0, 0)) {
            view.is_lit = false;
        }
    }

    /// The scripts of the time `at` of `topic`. A topic that does not move has their `starts`.
    pub(super) fn at<'a>(
        &'a mut self,
        topic: u64,
        at: usize,
        starts: Option<&'a Starts>,
    ) -> Painting<'a> {
        Painting {
            painters: self,
            topic,
            at,
            starts,
            says: Vec::new(),
        }
    }

    /// After the lights: the FX that need a picture draw. The threads look again at each call while one waits,
    /// because a script that does not answer makes room for the next one.
    pub(super) fn end(&mut self, is_watched: impl Fn(u64) -> bool) {
        let Self { views, gone, .. } = self;
        views.retain(|(topic, ..), view| {
            let stays = view.is_lit && is_watched(*topic);
            if !stays {
                gone.extend(view.leave());
            }
            stays
        });
        if self.views.values().any(|view| !view.is_answered) {
            self.bell.ring();
        }
    }

    fn views_of(&self, topic: u64) -> impl Iterator<Item = &View> {
        let views = self.views.range((topic, 0, 0)..(topic + 1, 0, 0));
        views.map(|(_, view)| view)
    }

    /// Whether a script whose call goes on since `since` does not answer.
    fn is_silent(&self, since: Duration) -> bool {
        self.now.saturating_sub(since) >= ANSWERS
    }

    /// The file of each script that does not answer, also of a topic that nobody watches any more.
    pub(super) fn silent(&self) -> impl Iterator<Item = Text> {
        let views =
            (self.views.values()).filter_map(|view| Some((view.since?, view.ask.drawing.file)));
        let gone = self.gone.iter().map(|gone| (gone.since, gone.file));
        (views.chain(gone))
            .filter(|(since, _)| self.is_silent(*since))
            .map(|(_, file)| file)
    }

    /// Why `view` has no good picture.
    fn says(&self, view: &View) -> Option<ScriptShows> {
        if view.since.is_some_and(|since| self.is_silent(since)) {
            return Some(ScriptShows::NoAnswer);
        }
        match &view.shown {
            Some(picture) => picture.fault.map(ScriptShows::Fault),
            None => Some(ScriptShows::Waits),
        }
    }

    /// `view` gets a new ask, or a new view does. Another file is another script, also while the one before does
    /// not answer.
    fn view(&mut self, before: Option<View>, ask: Ask, still: bool) -> View {
        let is_same = |view: &View| view.ask.drawing.file == ask.drawing.file;
        let (shared, since) = match &before {
            Some(view) if is_same(view) => (Arc::clone(&view.shared), view.since),
            other => {
                self.gone.extend(other.as_ref().and_then(View::leave));
                (self.start(), None)
            }
        };
        let old = lock(&shared).take(ask.clone(), still);
        drop(old);
        View {
            ask,
            shared,
            is_answered: false,
            since,
            shown: before.and_then(|view| view.shown),
            is_new: false,
            said: None,
            is_lit: true,
        }
    }

    /// A new script on the threads.
    fn start(&self) -> Arc<Mutex<Shared>> {
        let shared = Arc::<Mutex<Shared>>::default();
        self.threads.add(Box::new(Painter {
            shared: Arc::downgrade(&shared),
            load: Arc::clone(&self.load),
            clock: Arc::clone(&self.clock),
            previews: self.previews.clone(),
        }));
        shared
    }
}

impl View {
    /// Its script draws nothing more. Gives its call when one goes on.
    fn leave(&self) -> Option<Gone> {
        let mut shared = lock(&self.shared);
        (shared.ask, shared.rest) = (None, None);
        Some(Gone {
            file: self.ask.drawing.file,
            since: shared.since?,
            shared: Arc::clone(&self.shared),
        })
    }
}

impl Shared {
    fn is_asked(&self) -> bool {
        self.ask.is_some() || self.rest.is_some()
    }

    /// Takes a new ask. A picture that does not move starts again: gives its old script, which the caller drops
    /// after the lock.
    fn take(&mut self, ask: Ask, still: bool) -> Option<RunningFx> {
        self.ask = Some(ask);
        self.still = still;
        if !still {
            return None;
        }
        self.rest = None;
        self.script.take()
    }

    /// A call begins at the engine time `now`: its ask, the script before it, and whether the rest of the ask
    /// comes after it. A picture that does not move needs each frame since the start of its script, which comes a
    /// part at a time: so the others draw between the parts.
    fn next(&mut self, now: Duration) -> Option<(Ask, Option<RunningFx>, bool)> {
        let newest = self.ask.as_ref().or(self.rest.as_ref())?;
        let script = self.script.as_ref();
        let goes_on = script.is_some_and(|script| script.goes_on(newest));
        let rest = self.rest.take().filter(|_| goes_on);
        let begins = self.still && rest.is_none();
        let ask = match rest {
            Some(rest) => rest,
            None => {
                let ask = self.ask.take()?;
                let last = self.asked.replace(ask.to).filter(|_| goes_on);
                Ask {
                    from: last.or(ask.from),
                    ..ask
                }
            }
        };
        let (ask, rest) = ask.parts(begins);
        self.rest = rest;
        self.since = Some(now);
        Some((ask, self.script.take(), self.rest.is_some()))
    }

    /// The call ends. Gives the script when nobody needs it any more: a picture that does not move needs it only
    /// up to its last part.
    fn back(&mut self, script: RunningFx, picture: Option<FxPicture>) -> Option<RunningFx> {
        self.since = None;
        self.came = picture.or_else(|| self.came.take());
        if self.still && self.rest.is_none() {
            return Some(script);
        }
        self.script.replace(script)
    }
}

impl Draws for Painter {
    fn asked(&mut self) -> Asks {
        let Some(shared) = self.shared.upgrade() else {
            return Asks::Over;
        };
        let shared = lock(&shared);
        let Some(ask) = shared.ask.as_ref().or(shared.rest.as_ref()) else {
            return Asks::Nothing;
        };
        Asks::Draw(Asked {
            by: ask.by,
            shows: ask.to.sound,
            // it begins at once, in the time that the stage leaves
            needs: None,
        })
    }

    fn draw(&mut self) {
        let now = self.clock.now();
        let next = (self.shared.upgrade()).and_then(|shared| lock(&shared).next(now));
        let Some((ask, script, is_part)) = next else {
            return;
        };
        let mut script = (script.filter(|script| script.goes_on(&ask)))
            .unwrap_or_else(|| RunningFx::new(&ask, &self.load));
        script.draw(&ask);
        let picture = (!is_part).then(|| script.picture(&ask, Duration::ZERO, Duration::ZERO));
        let old = (self.shared.upgrade()).and_then(|shared| lock(&shared).back(script, picture));
        self.previews.unpark();
        drop(old);
    }
}

/// The first frame of each script in the frames that a still topic goes through, by the place and the run of
/// its FX.
#[derive(Default)]
pub(super) struct Starts(BTreeMap<(usize, u64), FxFrame>);

impl Scripts for Starts {
    fn ask(&mut self, at: (usize, u64), _: ScriptOf, _: &Arc<FxDrawing>, frame: FxFrame) {
        self.0.entry(at).or_insert(frame);
    }

    fn shown(&self, _: usize) -> &[[u8; 3]] {
        &[]
    }
}

/// The scripts of a topic at one of its times.
pub(super) struct Painting<'a> {
    painters: &'a mut Painters,
    topic: u64,
    at: usize,
    /// For a topic that does not move.
    starts: Option<&'a Starts>,
    /// Each FX whose script gives no good picture.
    pub(super) says: Vec<ScriptShown>,
}

impl Scripts for Painting<'_> {
    fn ask(
        &mut self,
        (place, run): (usize, u64),
        of: ScriptOf,
        drawing: &Arc<FxDrawing>,
        frame: FxFrame,
    ) {
        let Self {
            painters, starts, ..
        } = self;
        let key = (self.topic, self.at, place);
        let item = of.item();
        let is_same = |last: &Ask| {
            last.start == run && last.to.time == frame.time && Arc::ptr_eq(&last.drawing, drawing)
        };
        let mut view = match painters.views.remove(&key) {
            Some(view) if is_same(&view.ask) => view,
            before => {
                let ask = Ask {
                    start: run,
                    item,
                    drawing: Arc::clone(drawing),
                    from: starts.and_then(|starts| starts.0.get(&(place, run)).copied()),
                    // a still picture can be later than the stage, and no sound is there yet
                    to: FxFrame {
                        sound: painters.now,
                        ..frame
                    },
                    by: For::Preview,
                };
                painters.view(before, ask, starts.is_some())
            }
        };
        view.is_new = false;
        view.is_lit = true;
        view.said = painters.says(&view);
        if let (Some(shows), Some(stack), Ok(cue), Ok(at)) = (
            view.said,
            item.stack,
            (item.cue + 1).try_into(),
            (item.at + 1).try_into(),
        ) {
            self.says.push(ScriptShown {
                stack,
                cue,
                at,
                shows,
            });
        }
        painters.views.insert(key, view);
    }

    fn shown(&self, place: usize) -> &[[u8; 3]] {
        let view = self.painters.views.get(&(self.topic, self.at, place));
        view.and_then(|view| view.shown.as_ref())
            .map_or(&[], |picture| &picture.cells)
    }
}
