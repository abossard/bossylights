//! The scripts of the FX in the previews. They draw on threads of their own, so a slow one makes no
//! other light late. This file alone decides which FX draws next, and which script does not answer.
//!
//! The computer gives the number of the threads ([`threads`]), and any number of FX shares them. Each FX has a
//! script of its own, which goes to the thread that is free. The FX whose last turn is the longest ago draws
//! next. So with more work than the threads can do, each picture moves with fewer frames in a second. Nobody
//! can stop a script that does not answer: another thread takes the place of its thread.
//! The heap of a script has at most 64 MiB (`Limits` in `fx-script`).

#![expect(
    clippy::disallowed_types,
    reason = "the output thread never touches the previews"
)]

use crate::fx_lane::{ANSWERS, Ask, FxPicture, LoadDraw, RunningFx};
use cue_stacks::FxDrawing;
use cue_stacks::light::{FxFrame, ScriptOf, Scripts};
use cue_stacks::preview::{ScriptShown, ScriptShows};
use engine_core::Text;
use std::collections::BTreeMap;
use std::io;
use std::num::NonZero;
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread::{self, Thread};
use std::time::Duration;

/// The stack of a thread, of which a script takes 512 KiB (`Limits` in `fx-script`).
const STACK: usize = 2 * 1024 * 1024;

/// The number of a topic, the place of a time in it, and the place of the FX in this light.
type Key = (u64, usize, usize);

/// The scripts of all topics, for the thread of the previews.
pub(super) struct Painters {
    load: LoadDraw,
    /// The thread that this value belongs to: a picture wakes it.
    previews: Thread,
    tell: Sender<(u64, RunningFx, FxPicture)>,
    pictures: Receiver<(u64, RunningFx, FxPicture)>,
    /// The threads that wait for work.
    free: Vec<Sender<Work>>,
    /// The threads that work, by the number of the work.
    painters: BTreeMap<u64, Painter>,
    /// The most of the threads that work and whose script answers.
    threads: usize,
    views: BTreeMap<Key, View>,
    /// The engine time of the newest stage.
    now: Duration,
    /// The last number that a work or a turn got.
    count: u64,
}

/// 1 ask for a thread, with its number and the script. `None` for a script that starts.
type Work = (u64, Ask, Option<RunningFx>);

/// A thread that works.
struct Painter {
    asks: Sender<Work>,
    /// The FX that it draws for.
    key: Key,
    file: Text,
    /// Whether the rest of the ask comes after it ([`Ask::parts`]).
    is_part: bool,
    /// The engine time at which it began.
    since: Duration,
}

/// An FX with a script in the light of a topic.
struct View {
    /// The newest one.
    ask: Ask,
    is: Asked,
    /// Whether the topic does not move: 1 picture is all that it needs.
    still: bool,
    /// The lowest one is the next that draws.
    turn: u64,
    /// The work that goes on for it.
    open: Option<u64>,
    /// Its script between 2 asks.
    script: Option<RunningFx>,
    /// The newest frame that its script drew.
    asked: Option<FxFrame>,
    /// The rest of an ask that comes in parts ([`Ask::parts`]).
    rest: Option<Ask>,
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
            free: Vec::new(),
            painters: BTreeMap::new(),
            threads: threads(),
            views: BTreeMap::new(),
            now: Duration::ZERO,
            count: 0,
        }
    }

    /// Before the lights: takes the pictures that came. `now` is the engine time of the newest stage.
    pub(super) fn take_pictures(&mut self, now: Option<Duration>) {
        self.now = now.unwrap_or(self.now);
        while let Ok((number, script, picture)) = self.pictures.try_recv() {
            let Some(painter) = self.painters.remove(&number) else {
                continue;
            };
            // another thread can have its place when it did not answer before
            if self.free.len() + self.at_work() < self.threads {
                self.free.push(painter.asks);
            }
            let view = (self.views.get_mut(&painter.key)).filter(|view| view.open == Some(number));
            let Some(view) = view else {
                continue;
            };
            view.open = None;
            // a picture that does not move needs its script only up to its last part
            if !view.still || view.rest.is_some() {
                view.script = Some(script);
            }
            if painter.is_part {
                continue;
            }
            if view.is == Asked::Open {
                view.is = Asked::Answered;
            }
            view.shown = Some(picture);
            view.is_new = true;
        }
    }

    /// Whether a script in the last light of `topic` did not give its picture for it yet.
    pub(super) fn work(&self, topic: u64) -> bool {
        self.views_of(topic).any(|view| view.is != Asked::Answered)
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

    /// After the lights: the FX that need a picture draw, while a thread is free.
    pub(super) fn take_turns(&mut self, is_watched: impl Fn(u64) -> bool) {
        (self.views).retain(|(topic, ..), view| view.is_lit && is_watched(*topic));
        while self.at_work() < self.threads && self.draws_next() {}
    }

    fn views_of(&self, topic: u64) -> impl Iterator<Item = &View> {
        let views = self.views.range((topic, 0, 0)..(topic + 1, 0, 0));
        views.map(|(_, view)| view)
    }

    fn is_silent(&self, painter: &Painter) -> bool {
        self.now.saturating_sub(painter.since) >= ANSWERS
    }

    /// The file of each thread whose script does not answer, also of a topic that nobody watches any
    /// more.
    pub(super) fn silent(&self) -> impl Iterator<Item = Text> {
        let painters = self.painters.values();
        painters
            .filter(|one| self.is_silent(one))
            .map(|one| one.file)
    }

    /// The threads that work, without those whose script does not answer.
    fn at_work(&self) -> usize {
        let painters = self.painters.values();
        painters.filter(|one| !self.is_silent(one)).count()
    }

    /// Why `view` has no good picture.
    fn says(&self, view: &View) -> Option<ScriptShows> {
        let painter = view.open.and_then(|number| self.painters.get(&number));
        if view.is != Asked::Answered && painter.is_some_and(|one| self.is_silent(one)) {
            return Some(ScriptShows::NoAnswer);
        }
        match &view.shown {
            Some(picture) => picture.fault.map(ScriptShows::Fault),
            None => Some(ScriptShows::Waits),
        }
    }

    /// Gives a thread the next FX that needs a picture. Whether there was one, and a thread. The computer can
    /// refuse a thread: then the FX waits for the next turn.
    fn draws_next(&mut self) -> bool {
        let next = (self.views.iter_mut())
            .filter(|(_, view)| {
                view.open.is_none() && (view.is == Asked::Waits || view.rest.is_some())
            })
            .min_by_key(|(_, view)| view.turn);
        let Some((key, view)) = next else {
            return false;
        };
        let asks = self.free.pop().map_or_else(
            || {
                let tell = (self.tell.clone(), self.previews.clone());
                start(Arc::clone(&self.load), tell)
            },
            Ok,
        );
        let Ok(asks) = asks else {
            return false;
        };
        self.count += 1;
        let (ask, script) = view.next(self.now);
        view.turn = self.count;
        view.open = Some(self.count);
        let painter = Painter {
            key: *key,
            file: ask.drawing.file,
            is_part: view.rest.is_some(),
            since: self.now,
            asks,
        };
        // a thread that is gone gives no answer
        drop(painter.asks.send((self.count, ask, script)));
        self.painters.insert(self.count, painter);
        true
    }
}

impl View {
    /// The next ask for its script, at the engine time `now`, and the script when it goes on. A picture that
    /// does not move needs each frame since the start of its script, which comes a part at a time: so the
    /// others draw between the parts.
    fn next(&mut self, now: Duration) -> (Ask, Option<RunningFx>) {
        let script = (self.script.take()).filter(|script| script.goes_on(&self.ask));
        let rest = self.rest.take().filter(|_| script.is_some());
        let begins = self.still && rest.is_none();
        let ask = rest.unwrap_or_else(|| {
            self.is = Asked::Open;
            let last = self.asked.replace(self.ask.to);
            Ask {
                start: self.ask.start,
                item: self.ask.item,
                drawing: Arc::clone(&self.ask.drawing),
                from: last.filter(|_| script.is_some()).or(self.ask.from),
                // a still picture can be later than the stage, and no sound is there yet
                to: FxFrame {
                    sound: now,
                    ..self.ask.to
                },
            }
        });
        let (ask, rest) = ask.parts(begins);
        self.rest = rest;
        (ask, script)
    }
}

/// The threads that draw: the cores of the computer without 2, which the output and the window use.
fn threads() -> usize {
    let cores = thread::available_parallelism().map_or(0, NonZero::get);
    cores.saturating_sub(2).max(2)
}

/// A thread that draws. It loads a script that starts with `load`, and ends without the sender of its work.
fn start(
    load: LoadDraw,
    (tell, previews): (Sender<(u64, RunningFx, FxPicture)>, Thread),
) -> io::Result<Sender<Work>> {
    let (asks, asked) = mpsc::channel::<Work>();
    let paint = move || {
        for (number, ask, script) in asked {
            let mut script = script.unwrap_or_else(|| RunningFx::new(&ask, &load));
            script.draw(&ask);
            let picture = script.picture(&ask, Duration::ZERO, Duration::ZERO);
            if tell.send((number, script, picture)).is_err() {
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
            Some(mut view) => {
                // another file is another script, also while this one does not answer. A picture that does not
                // move starts again
                let is_other = view.ask.drawing.file != drawing.file;
                if is_other || still {
                    (view.script, view.rest) = (None, None);
                }
                View {
                    ask,
                    is: Asked::Waits,
                    open: view.open.filter(|_| !is_other),
                    ..view
                }
            }
            None => {
                painters.count += 1;
                View {
                    ask,
                    is: Asked::Waits,
                    still,
                    turn: painters.count,
                    open: None,
                    script: None,
                    asked: None,
                    rest: None,
                    shown: None,
                    is_new: false,
                    said: None,
                    is_lit: true,
                }
            }
        };
        view.still = still;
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
