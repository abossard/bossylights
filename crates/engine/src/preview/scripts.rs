//! The scripts of the FX in the previews. Each one draws on a thread of its own, so a slow one makes no
//! other light late. This file alone decides which FX gets a thread, and which script does not answer.
//!
//! A thread has 1 script and at most 1 ask, and a script that does not answer keeps its thread: nobody
//! can stop it. So the threads that work have a limit ([`Painters::has_room`]), and all of them are at most
//! [`THREADS`]. The topics that move keep their threads, and take turns when they need more. A topic that
//! does not move always gets one of [`STILL`].
//! The heap of a script has at most 64 MiB (`Limits` in `fx-script`): 1 GiB for all of them.

#![expect(
    clippy::disallowed_types,
    reason = "the output thread never touches the previews"
)]

use crate::fx_lane::{Ask, FxPicture, LoadDraw, RunningFx};
use cue_stacks::FxDrawing;
use cue_stacks::light::{FxFrame, ScriptOf, Scripts};
use cue_stacks::preview::{ScriptShown, ScriptShows};
use engine_core::{Cue, Text};
use std::collections::BTreeMap;
use std::io;
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread::{self, Thread};
use std::time::Duration;

/// The threads that work at one time: the scripts of a full cue.
const DRAW: usize = Cue::FX;
/// The threads that a topic that does not move can have when those that move have all of [`DRAW`].
const STILL: usize = 2;
/// How long a script of a topic that moves draws, in engine time, before it gives its thread to one that waits.
const TURN: Duration = Duration::from_secs(2);
/// All threads, with those whose script does not answer. With no room, an FX waits.
const THREADS: usize = 2 * DRAW;
/// The stack of a thread, of which a script takes 512 KiB (`Limits` in `fx-script`).
const STACK: usize = 2 * 1024 * 1024;
/// A script with an ask that is open for this engine time does not answer.
const ANSWERS: Duration = Duration::from_secs(1);

/// The number of a topic, the place of a time in it, and the place of the FX in this light.
type Key = (u64, usize, usize);

/// The scripts of all topics, for the thread of the previews.
pub(super) struct Painters {
    load: LoadDraw,
    /// The thread that this value belongs to: a picture wakes it.
    previews: Thread,
    tell: Sender<(u64, FxPicture)>,
    pictures: Receiver<(u64, FxPicture)>,
    /// The threads, by their number.
    painters: BTreeMap<u64, Painter>,
    views: BTreeMap<Key, View>,
    /// The engine time of the newest stage.
    now: Duration,
    /// The last number that a thread or a turn got.
    count: u64,
}

/// A thread with the script `file`. Without its ask it ends as soon as it is done.
struct Painter {
    asks: Sender<Ask>,
    file: Text,
    /// Whether its topic does not move.
    still: bool,
    /// The engine time at which it got the thread.
    since: Duration,
    /// The start of the script ([`Ask::start`]).
    start: u64,
    asked: Option<FxFrame>,
    /// The rest of the ask of a still picture, which comes in parts ([`Ask::parts`]).
    rest: Option<Ask>,
    /// The engine time of the ask that it did not answer yet.
    open: Option<Duration>,
    /// `None` when nobody needs its picture any more.
    serves: Option<Key>,
}

/// An FX with a script in the light of a topic.
struct View {
    /// The newest one.
    ask: Ask,
    is: Asked,
    /// Whether the topic does not move: 1 picture is all that it needs.
    still: bool,
    /// The lowest one is the next that gets a thread.
    turn: u64,
    shown: Option<FxPicture>,
    /// Whether `shown` came after the last light.
    is_new: bool,
    /// What the last light says of it.
    said: Option<ScriptShows>,
    /// Whether the last light has this FX.
    is_lit: bool,
}

/// Where the newest ask is.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Asked {
    Waits,
    Open,
    Answered,
}

impl Painters {
    pub(super) fn new(load: LoadDraw) -> Self {
        let (tell, pictures) = mpsc::channel();
        Self {
            load,
            previews: thread::current(),
            tell,
            pictures,
            painters: BTreeMap::new(),
            views: BTreeMap::new(),
            now: Duration::ZERO,
            count: 0,
        }
    }

    /// Before the lights: takes the pictures that came. `now` is the engine time of the newest stage.
    pub(super) fn take_pictures(&mut self, now: Option<Duration>) {
        self.now = now.unwrap_or(self.now);
        while let Ok((number, picture)) = self.pictures.try_recv() {
            let Some(mut painter) = self.painters.remove(&number) else {
                continue;
            };
            painter.open = None;
            let view = painter.serves.and_then(|key| self.views.get_mut(&key));
            let Some(view) = view else {
                continue;
            };
            if let Some(rest) = painter.rest.take() {
                painter.send(rest, false, self.now);
                self.painters.insert(number, painter);
                continue;
            }
            if view.is == Asked::Open {
                view.is = Asked::Answered;
            }
            view.shown = Some(picture);
            view.is_new = true;
            // others can have its place when it did not answer before
            if !view.still && self.at_work(false) < DRAW {
                self.painters.insert(number, painter);
            }
        }
    }

    /// Whether a script in the last light of `topic` did not give its picture for it yet.
    pub(super) fn work(&self, topic: u64) -> bool {
        self.views_of(topic)
            .any(|(_, view)| view.is != Asked::Answered)
    }

    /// Whether an FX in the last light of `topic` shows something else now.
    pub(super) fn renews(&self, topic: u64) -> bool {
        self.views_of(topic)
            .any(|(key, view)| view.is_new || view.said != self.says(*key, view))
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

    /// After the lights: each thread that is free gets its next ask, and goes when it has none, or when its
    /// turn is over and another FX that moves waits. Then the FX that wait get a thread, first those that
    /// move, while there is room.
    pub(super) fn take_turns(&mut self, is_watched: impl Fn(u64) -> bool) {
        (self.views).retain(|(topic, ..), view| view.is_lit && is_watched(*topic));
        let free = DRAW.saturating_sub(self.at_work(true) + self.at_work(false));
        let mut wait = (self.views.iter())
            .filter(|(key, view)| !view.still && self.painter_of(**key).is_none())
            .count()
            .saturating_sub(free);
        let (views, count, now) = (&mut self.views, &mut self.count, self.now);
        self.painters.retain(|_, painter| {
            let view = painter.serves.and_then(|key| views.get_mut(&key));
            if view.is_none() {
                painter.serves = None;
            }
            if painter.open.is_some() {
                return true;
            }
            let Some(view) = view.filter(|view| !view.still && view.ask.start == painter.start)
            else {
                return false;
            };
            if view.is == Asked::Waits {
                if wait > 0 && now.saturating_sub(painter.since) >= TURN {
                    wait -= 1;
                    // the others that wait come before it
                    *count += 1;
                    view.turn = *count;
                    return false;
                }
                painter.draw(view, now);
            }
            true
        });
        while self.starts_next() {}
    }

    fn views_of(&self, topic: u64) -> impl Iterator<Item = (&Key, &View)> {
        self.views.range((topic, 0, 0)..(topic + 1, 0, 0))
    }

    fn is_silent(&self, painter: &Painter) -> bool {
        (painter.open).is_some_and(|since| self.now.saturating_sub(since) >= ANSWERS)
    }

    /// The threads whose script does not answer, also of a topic that nobody watches any more.
    pub(super) fn no_answer(&self) -> usize {
        let painters = self.painters.values();
        painters.filter(|one| self.is_silent(one)).count()
    }

    /// The threads that work for the topics that do not move, or for those that move.
    fn at_work(&self, still: bool) -> usize {
        let painters = self.painters.values();
        painters
            .filter(|one| one.still == still && !self.is_silent(one))
            .count()
    }

    /// Whether a thread can start for a topic that is `still`, or for one that moves.
    fn has_room(&self, still: bool) -> bool {
        let own = self.at_work(still);
        own + self.at_work(!still) < DRAW || (still && own < STILL)
    }

    fn painter_of(&self, key: Key) -> Option<&Painter> {
        self.painters.values().find(|one| one.serves == Some(key))
    }

    /// Whether the script of `view` does not answer: on its own thread, and with no thread on any one,
    /// because no other thread starts with this file then.
    fn has_no_answer(&self, key: Key, view: &View) -> bool {
        let file = view.ask.drawing.script.file;
        match self.painter_of(key) {
            Some(painter) => self.is_silent(painter),
            None => (self.painters.values()).any(|one| one.file == file && self.is_silent(one)),
        }
    }

    /// Why `view` has no good picture.
    fn says(&self, key: Key, view: &View) -> Option<ScriptShows> {
        if view.is != Asked::Answered && self.has_no_answer(key, view) {
            return Some(ScriptShows::NoAnswer);
        }
        match &view.shown {
            Some(picture) => picture.fault.map(ScriptShows::Fault),
            None => Some(ScriptShows::Waits),
        }
    }

    /// Starts a thread for the next FX that waits. Whether there was one, and room for it. The computer
    /// can refuse a thread: then the FX waits for the next turn.
    fn starts_next(&mut self) -> bool {
        if self.painters.len() >= THREADS {
            return false;
        }
        let [moving, still] = [false, true].map(|still| self.has_room(still));
        let next = (self.views.iter())
            .filter(|(key, view)| {
                view.is == Asked::Waits
                    && (if view.still { still } else { moving })
                    && self.painter_of(**key).is_none()
                    && !self.has_no_answer(**key, view)
            })
            .min_by_key(|(_, view)| (view.still, view.turn))
            .map(|(key, _)| *key);
        let Some((key, view)) = next.and_then(|key| Some((key, self.views.get_mut(&key)?))) else {
            return false;
        };
        self.count += 1;
        let tell = (self.tell.clone(), self.previews.clone());
        let Ok(asks) = start(self.count, Arc::clone(&self.load), tell) else {
            return false;
        };
        let mut painter = Painter {
            asks,
            file: view.ask.drawing.script.file,
            still: view.still,
            since: self.now,
            start: view.ask.start,
            asked: None,
            rest: None,
            open: None,
            serves: Some(key),
        };
        painter.draw(view, self.now);
        view.turn = self.count;
        self.painters.insert(self.count, painter);
        true
    }
}

impl Painter {
    /// Asks for the picture of `view`, at the engine time `now`.
    fn draw(&mut self, view: &mut View, now: Duration) {
        let Ask {
            start,
            item,
            from,
            to,
            ..
        } = view.ask;
        let ask = Ask {
            start,
            item,
            drawing: Arc::clone(&view.ask.drawing),
            from: self.asked.replace(to).or(from),
            // a still picture can be later than the stage, and no sound is there yet
            to: FxFrame { sound: now, ..to },
        };
        view.is = Asked::Open;
        self.send(ask, view.still, now);
    }

    /// Sends `ask`. A script that `begins` with it draws each frame since its start, a part at a time: so its
    /// thread is free again soon after the topic is gone.
    fn send(&mut self, ask: Ask, begins: bool, now: Duration) {
        let (ask, rest) = ask.parts(begins);
        self.rest = rest;
        self.open = Some(now);
        // a thread that is gone gives no answer
        drop(self.asks.send(ask));
    }
}

/// A thread for 1 script, which `load` gives for the first ask. It ends without the sender of its asks.
fn start(
    number: u64,
    load: LoadDraw,
    (tell, previews): (Sender<(u64, FxPicture)>, Thread),
) -> io::Result<Sender<Ask>> {
    let (asks, asked) = mpsc::channel::<Ask>();
    let paint = move || {
        let mut running = None;
        for ask in asked {
            let script = running.get_or_insert_with(|| RunningFx::new(&ask, &load));
            script.draw(&ask);
            let picture = script.picture(&ask, Duration::ZERO, Duration::ZERO);
            if tell.send((number, picture)).is_err() {
                return;
            }
            previews.unpark();
        }
    };
    thread::Builder::new()
        .name("preview script".into())
        .stack_size(STACK)
        .spawn(paint)?;
    Ok(asks)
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
        let still = starts.is_some();
        let key = (self.topic, self.at, place);
        let item = of.item();
        let ask = Ask {
            start: run,
            item,
            drawing: Arc::clone(drawing),
            from: starts.and_then(|starts| starts.0.get(&(place, run)).copied()),
            to: frame,
        };
        let is_same = |last: &Ask| {
            last.start == run && last.to.time == frame.time && Arc::ptr_eq(&last.drawing, drawing)
        };
        let mut view = match painters.views.remove(&key) {
            Some(view) if is_same(&view.ask) => view,
            Some(view) => View {
                ask,
                is: Asked::Waits,
                ..view
            },
            None => {
                painters.count += 1;
                View {
                    ask,
                    is: Asked::Waits,
                    still,
                    turn: painters.count,
                    shown: None,
                    is_new: false,
                    said: None,
                    is_lit: true,
                }
            }
        };
        // another script needs another thread, also while this one does not answer
        for painter in painters.painters.values_mut() {
            if painter.serves == Some(key) && painter.file != drawing.script.file {
                painter.serves = None;
            }
        }
        view.still = still;
        view.is_new = false;
        view.is_lit = true;
        view.said = painters.says(key, &view);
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
