//! The pictures of the scripts of the FX (SCRIPT-FX): other threads draw them, so a slow script never makes a
//! frame late.
//!
//! ```text
//! tick thread                                        drawing threads
//!   in each frame: the last frame and this one --asks-->  the newest ask: each frame between them
//!                                                         older asks: passed over, missed
//!                                                         they rest until shortly before the next frame
//!   shows the newest picture <---------------pictures---- the last frame, complete
//! ```
//!
//! A script draws [`RATE`] frames in a second of engine time, in order, whatever the rate of the
//! tick is. The tick shows a picture in the frame after the one that asked for it, so the ask has the
//! time and the beat of that next frame ([`FxFrame::at`]). All scripts share the threads that the computer has
//! for them (`draw_threads.rs`).
//!
//! An FX that starts must not be dark until its script is loaded. So the scripts of the FX that can
//! start next are loaded before, and wait with their first picture ([`FxLanes::wait`]): the FX takes
//! the lane with both. A script that waits starts again from time to time, because its file, the
//! step and the sound change. The FX of the first cue of each cue stack and of the next cues of each play
//! always wait, and [`FX_SCRIPTS`] or more in all, beside those that run. An FX with no lane is
//! dark until its script is loaded, and no FX waits for the script of another one.
//!
//! There is no limit for the FX that run. The front makes the memory for more FX before they start, and the
//! tick goes on in this [`FxRoom`], so it allocates nothing.
//!
//! The [`Drawer`] keeps each picture until nobody else has it, so the tick frees nothing.

use crate::QUEUE;
use crate::draw_threads::{
    self, Asked, Asks, Bell, DrawThreads, Draws, For, WaitingScripts, needed,
};
use crate::publication::BOXES;
use crate::snapshot::FxShown;
use crate::wake::Clock;
use cue_stacks::light::{FxFrame, RunningFx as FxNow, ScriptOf, Scripts};
use cue_stacks::{FxDrawing, FxStart, LeafFx, Show};
use engine_core::{FxFault, FxItem, FxPlaces, Text};
use measure::{SharedSum, SharedTimes};
use std::io;
use std::ops::Deref;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

/// The scripts that wait with their first picture when fewer than these must wait ([`SURE`]), beside the scripts
/// of the FX that run. A script needs memory, so not each one of a large show is loaded.
pub const FX_SCRIPTS: usize = 32;
/// The cues of a play that come next and whose scripts always wait: the next step of a chase and the next Go.
const SURE: usize = 2;
/// The FX that have their memory at the start of the engine.
const FIRST: usize = 16;
/// The rooms that can be on their way to the tick and back.
const ROOMS: usize = 16;
/// A script that waits starts again only this many times the time later that it needs to start, so a
/// slow or broken one fills a small part of a core.
const PAUSE: u32 = 16;
/// The frames that a script draws in a second of engine time.
const RATE: u128 = 60;
const SECOND: u128 = 1_000_000_000;
/// The most frames that a script draws for one ask, the newest ones: a second of them. The tick asks
/// in each frame, so this is for a computer that slept.
const MOST: u64 = RATE as u64;
/// The most frames that a script draws for a picture with no run before it: a minute of them.
const LONGEST: u64 = 60 * RATE as u64;
/// The asks that wait while a script draws. With no room the frame is missed.
const ASKS: usize = 16;

/// A script that draws the pictures of one run of an FX.
#[expect(
    clippy::result_large_err,
    reason = "a fault has its text in place, because the tick hands it on"
)]
pub trait Draw: Send {
    /// Draws the next frame of `drawing` into `cells`: red, green and blue of each cell, row by
    /// row. They hold the picture before it, and after a fault they show as this call left them.
    fn draw(
        &mut self,
        drawing: &FxDrawing,
        frame: FxFrame,
        cells: &mut [[u8; 3]],
    ) -> Result<(), FxFault>;
}

/// Loads the script of a drawing. Any thread can draw with it. Nobody can stop a script that does not come back
/// from a call, so the load must refuse its text while this call goes on. Then the engine can start the script
/// again on another thread, because the file can be another one now.
pub type LoadDraw = Arc<dyn Fn(&FxDrawing) -> Result<Box<dyn Draw>, FxFault> + Send + Sync>;

/// A complete picture of a script, as the tick showed it in a frame.
#[derive(Debug)]
pub struct FxPicture {
    /// The start of the script that drew it ([`FxLane::start`]).
    start: u64,
    pub item: FxItem,
    /// What it shows. Its size is the size of the picture.
    pub drawing: Arc<FxDrawing>,
    /// Red, green and blue of each cell, row by row.
    pub cells: Box<[[u8; 3]]>,
    /// The engine time that it shows.
    pub at: Duration,
    /// The frames of the run that the script did not draw, because it was too slow.
    pub missed: u64,
    /// Why the script did not draw the last frame.
    pub fault: Option<FxFault>,
    took: Duration,
    /// The time of the engine that the thread needed for it, with the load of a script that started.
    needs: Duration,
}

/// The script of an FX that runs, for the load.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScriptNow {
    pub file: Text,
    pub stack: Option<u16>,
    /// The frames in 1 second that it did not draw, measured over the last second or a little more.
    pub missed: u32,
    /// `false` when it gave no picture for [`ANSWERS`].
    pub answers: bool,
    /// Why it did not draw the last frame.
    pub fault: Option<FxFault>,
}

/// A script misses at most each frame of a second.
const MOST_MISSED: u32 = RATE as u32;

/// A script that gives no picture for this engine time does not answer.
pub const ANSWERS: Duration = Duration::from_secs(1);

/// The tick asks for the frames of `drawing` after `from`, up to `to`. With no `from` the FX starts.
#[derive(Clone)]
pub(crate) struct Ask {
    /// The start of the script ([`FxLane::start`]).
    pub(crate) start: u64,
    pub(crate) item: FxItem,
    pub(crate) drawing: Arc<FxDrawing>,
    pub(crate) from: Option<FxFrame>,
    pub(crate) to: FxFrame,
    pub(crate) by: For,
}

impl Ask {
    /// The next part of this ask for a picture that needs each frame since `from`, and the rest of it. The
    /// script draws the frame `from` first when it did not `begin` yet. Of a long time it draws only the
    /// last [`LONGEST`] frames.
    pub(crate) fn parts(self, begins: bool) -> (Self, Option<Self>) {
        let Some(from) = self.from else {
            return (self, None);
        };
        let last = number(self.to.time);
        let next = (number(from.time) + MOST).max(last.saturating_sub(LONGEST));
        let (part, to) = if begins {
            (None, from)
        } else if next < last {
            (Some(from), between(from, self.to, next))
        } else {
            return (self, None);
        };
        let part = Self {
            from: part,
            to: FxFrame {
                sound: self.to.sound,
                ..to
            },
            drawing: Arc::clone(&self.drawing),
            ..self
        };
        let rest = Self {
            from: Some(to),
            ..self
        };
        (part, Some(rest))
    }
}

/// The tick's end of a [`Drawer`], which has one script at a time.
struct FxLane {
    asks: rtrb::Producer<Ask>,
    pictures: rtrb::Consumer<Arc<FxPicture>>,
    clock: Clock,
    /// The asks that the drawer got, and those that it is done with.
    handed: u64,
    done: Arc<AtomicU64>,
    /// Whether the drawer was done with each ask at the start of the frame.
    free: bool,
    /// The FX that has the lane, and the file of its script. It runs, or it can start next.
    script: Option<(ScriptOf, Text)>,
    /// The place and the run of the FX ([`FxNow`]), while it runs.
    ///
    /// [`FxNow`]: engine_core::FxNow
    serves: Option<(usize, u64)>,
    /// Whether the FX ran in this frame.
    runs: bool,
    /// [`Next::place`]. The most for an FX that runs and for no FX.
    rank: usize,
    /// The number of the last start of the script.
    start: u64,
    /// Whether an FX ran with this start: another FX needs a new one.
    ran: bool,
    /// The frame of the last ask.
    asked: Option<FxFrame>,
    /// What the tick asks at the end of this wake.
    wants: Option<Ask>,
    shown: Option<Arc<FxPicture>>,
    /// The engine time since which its drawer has an ask and gives no picture.
    open: Option<Duration>,
    /// When the second of `missed` began, and the frames that the script had missed then.
    second: (Duration, u64),
    /// [`ScriptNow::missed`].
    missed: u32,
    /// The work of the pictures that came in this frame.
    took: Option<Duration>,
    load: Arc<ScriptTimes>,
    all: Arc<AllScriptTimes>,
}

/// The load of a script since the FX that it draws for started.
#[derive(Debug, Default)]
pub struct ScriptTimes {
    /// How long each picture took.
    pub took: SharedSum,
    /// How old the picture was in each frame that showed it.
    pub age: SharedSum,
}

/// [`ScriptTimes`] of all scripts together, since the engine started.
#[derive(Debug, Default)]
pub struct AllScriptTimes {
    /// How long each picture took.
    pub took: SharedTimes,
    /// How old the picture was in each frame that showed it.
    pub age: SharedTimes,
}

/// An FX that can start next, and the frame that its first picture shows.
struct Next {
    /// The FX of the lowest places wait ([`cue_stacks::Plan::fx_next`]), and each one below [`SURE`].
    place: usize,
    of: ScriptOf,
    drawing: Arc<FxDrawing>,
    frame: FxFrame,
    /// The lane with its script.
    lane: Option<usize>,
}

impl FxLane {
    /// Whether it has no FX that runs.
    fn waits(&self) -> bool {
        self.serves.is_none()
    }

    fn at_place(&self, place: usize) -> bool {
        self.serves.is_some_and(|(at, _)| at == place)
    }

    fn begin_frame(&mut self, places: &FxPlaces) {
        // a press can end an FX and start it again at another place
        self.serves = (self.serves).filter(|(place, run)| places.holds(*place, *run));
        // before the pictures: then each picture of a drawer that is done is here
        self.free = self.done.load(Ordering::Acquire) == self.handed;
        while let Ok(picture) = self.pictures.pop() {
            if picture.start == self.start {
                // the work of the script before this one is not the load of this one
                if (self.script).is_some_and(|(_, file)| file == picture.drawing.file) {
                    *self.took.get_or_insert_default() += picture.took;
                    self.load.took.count(picture.took);
                    self.all.took.count(picture.took);
                }
                self.shown = Some(picture);
                self.open = None;
            }
        }
        if self.free {
            self.open = None;
        }
        self.count_missed();
    }

    /// Counts the missed frames of each full second. A script that starts counts from 0 again.
    fn count_missed(&mut self) {
        let (Some(asked), Some(picture)) = (self.asked, &self.shown) else {
            return;
        };
        let (from, before) = self.second;
        let Some(more) = picture.missed.checked_sub(before) else {
            self.second = (asked.time, 0);
            self.missed = 0;
            return;
        };
        // the pictures of a slow script come late, so the time between 2 counts can be longer than 1 second
        let took = asked.time.saturating_sub(from).as_secs_f64();
        if took >= 1.0 {
            self.second = (asked.time, picture.missed);
            self.missed = ((more as f64 / took).round() as u32).min(MOST_MISSED);
        }
    }

    /// Whether its script answers at the engine time `now` ([`ANSWERS`]). No FX that starts gets the lane
    /// of a script that does not.
    fn answers(&self, now: Duration) -> bool {
        self.open
            .is_none_or(|since| now.saturating_sub(since) < ANSWERS)
    }

    fn script_now(&self) -> Option<ScriptNow> {
        let (of, file) = self.script?;
        let now = self.asked?.time;
        Some(ScriptNow {
            file,
            stack: of.item().stack,
            missed: self.missed,
            answers: self.answers(now),
            fault: self.shown.as_ref().and_then(|picture| picture.fault),
        })
    }

    /// `of` with the script `file` gets the lane, with no picture of another script.
    fn give(&mut self, of: ScriptOf, file: Text) {
        if self.script.replace((of, file)) != Some((of, file)) {
            self.shown = None;
            self.ran = true;
        }
    }

    /// The FX `of` runs at the place and with the run `serves`.
    fn run(
        &mut self,
        serves: (usize, u64),
        of: ScriptOf,
        drawing: &Arc<FxDrawing>,
        frame: FxFrame,
    ) {
        let file = drawing.file;
        if self.serves.is_none() {
            self.give(of, file);
        }
        let before = self.script.replace((of, file));
        let goes_on = self.serves.replace(serves) == Some(serves);
        if !goes_on {
            self.shown = (self.shown.take())
                .filter(|picture| !of.is_of_a_song() || picture.drawing.draws_as(drawing));
            self.start += u64::from(self.ran);
        }
        if !goes_on || before.is_none_or(|(_, before)| before != file) {
            self.took = None;
            self.load.took.clear();
            self.load.age.clear();
        }
        if let Some(picture) = &self.shown {
            let age = frame.time.saturating_sub(picture.at);
            self.load.age.count(age);
            self.all.age.count(age);
        }
        self.ran = true;
        self.runs = true;
        self.rank = usize::MAX;
        let from = self.asked.filter(|_| goes_on);
        self.want(of, drawing, from, frame);
    }

    /// Whether the picture of its script, which waits, is not the one of `next`: the script starts
    /// again at once, also when its beat is another one. A script with a fault has no step.
    fn is_old(&self, next: &Next) -> bool {
        let (Some(picture), Some(asked), false) = (&self.shown, self.asked, self.ran) else {
            return true;
        };
        let steps = next.drawing.follows_steps()
            && (asked.count.floor() - next.frame.count.floor()).abs() >= 1.0;
        // the beat stands still for an FX that comes in a song, and else it goes on with the tempo
        let moved = next.frame.beat - asked.beat;
        let since = next.frame.time.saturating_sub(asked.time).as_secs_f64();
        let jumps = moved.abs().min((moved - since * asked.bpm / 60.0).abs()) >= 1.0;
        !picture.drawing.draws_as(&next.drawing) || ((steps || jumps) && picture.fault.is_none())
    }

    /// The time since its script, which waits, started. `None` while the script has to wait longer
    /// before it starts again.
    fn rested(&self, now: Duration) -> Option<Duration> {
        let since = now.saturating_sub(self.asked?.time);
        (since >= self.shown.as_ref()?.needs * PAUSE).then_some(since)
    }

    /// The script starts again and waits with the picture of `next`.
    fn start(&mut self, next: &Next) {
        self.start += 1;
        self.ran = false;
        self.want(next.of, &next.drawing, None, next.frame);
    }

    fn want(&mut self, of: ScriptOf, drawing: &Arc<FxDrawing>, from: Option<FxFrame>, to: FxFrame) {
        self.asked = Some(to);
        self.wants = Some(Ask {
            start: self.start,
            item: of.item(),
            drawing: Arc::clone(drawing),
            from,
            to,
            by: self.serves.map_or(For::Next, |_| For::Stage),
        });
    }

    /// Whether there was an ask, and room for it.
    fn ask(&mut self, next: Duration) -> bool {
        let Some(mut ask) = self.wants.take() else {
            return false;
        };
        let time = ask.to.time;
        ask.to.sound = next;
        if ask.by == For::Stage {
            // the picture shows the beat of the frame that shows it
            ask.to = ask.to.at(next, ask.drawing.rate());
            self.asked = Some(ask.to);
        }
        let is_asked = !self.asks.is_abandoned() && self.asks.push(ask).is_ok();
        if is_asked {
            self.handed += 1;
            self.open.get_or_insert(time);
            self.clock.handed();
        }
        is_asked
    }
}

/// The scripts that are loaded: the tick's end of each [`Drawer`]. It alone decides which FX has which
/// lane. Each call is wait-free and allocates nothing.
pub(crate) struct FxLanes {
    lanes: Vec<FxLane>,
    bell: Bell,
    load: SharedLoad,
    /// The lane of the FX at each place, by place.
    seats: Vec<usize>,
    /// The FX that can start next in this frame.
    wanted: Vec<Next>,
    /// The lanes of the scripts that wait, by FX.
    waiting: Vec<(ScriptOf, usize)>,
    /// Whether an FX ended at the start of this frame: its lane is not in `waiting`.
    ended: bool,
    /// No lane before this one is free for an FX whose script did not wait.
    spare: usize,
    /// The rooms for more FX that came from the front, and those that go back to it.
    rooms: rtrb::Consumer<Box<FxRoom>>,
    back: rtrb::Producer<Box<FxRoom>>,
    /// How many scripts do not answer: the front makes a new lane for each one.
    silent: Arc<AtomicUsize>,
    /// What a press can start, from [`LiveShow::set`], and the newest one.
    starts: rtrb::Consumer<Arc<[FxStart]>>,
    listed: Option<Arc<[FxStart]>>,
    pub(crate) all: Arc<AllScriptTimes>,
}

impl FxLanes {
    /// Goes on in the room for more FX that came, when one came. `take` does it for what the tick has beside the
    /// lanes: it moves each list into the larger one and leaves its own.
    pub(crate) fn take_rooms(&mut self, mut take: impl FnMut(&mut FxRoom)) {
        while let Ok(mut room) = self.rooms.pop() {
            take(&mut room);
            let FxRoom {
                lanes,
                more,
                seats,
                wanted,
                waiting,
                ..
            } = &mut *room;
            lanes.append(&mut self.lanes);
            lanes.append(more);
            std::mem::swap(lanes, &mut self.lanes);
            seats.append(&mut self.seats);
            std::mem::swap(seats, &mut self.seats);
            std::mem::swap(wanted, &mut self.wanted);
            waiting.append(&mut self.waiting);
            std::mem::swap(waiting, &mut self.waiting);
            if let Err(rtrb::PushError::Full(room)) = self.back.push(room) {
                // the front takes them back before it sends more than fit, so this does not occur
                std::mem::forget(room);
            }
        }
    }

    /// Before the FX of a frame, which run in `places`: takes the pictures that came.
    pub(crate) fn begin_frame(&mut self, places: &FxPlaces, now: Duration) {
        let silent = self.lanes.iter().filter(|lane| !lane.answers(now)).count();
        self.silent.store(silent, Ordering::Relaxed);
        while let Ok(starts) = self.starts.pop() {
            self.listed = Some(starts);
        }
        self.ended = false;
        self.spare = 0;
        for lane in &mut self.lanes {
            let ran = !lane.waits();
            lane.begin_frame(places);
            self.ended |= ran && lane.waits();
        }
    }

    /// The picture that the FX at `place` shows in this frame.
    pub(crate) fn picture(&self, place: usize) -> Option<&Arc<FxPicture>> {
        self.lane_at(place)?.shown.as_ref()
    }

    /// The load of the script of the FX at `place`.
    pub(crate) fn load(&self, place: usize) -> Option<&Arc<ScriptTimes>> {
        self.lane_at(place).map(|lane| &lane.load)
    }

    /// The script of the FX that runs at `place`.
    pub(crate) fn script(&self, place: usize) -> Option<ScriptNow> {
        self.lane_at(place)?.script_now()
    }

    fn lane_at(&self, place: usize) -> Option<&FxLane> {
        let lane = self.lanes.get(*self.seats.get(place)?);
        lane.filter(|lane| lane.at_place(place))
    }

    /// After each FX of the frame.
    pub(crate) fn end_frame(&mut self) {
        for lane in &mut self.lanes {
            if !std::mem::take(&mut lane.runs) {
                lane.serves = None;
                lane.took = None;
            }
        }
    }

    /// The work of the pictures that came for the FX at `place` since the last call.
    pub(crate) fn work(&mut self, place: usize) -> Option<Duration> {
        let lane = self.lanes.get_mut(*self.seats.get(place)?);
        lane.filter(|lane| lane.at_place(place))?.took.take()
    }

    /// After [`Self::end_frame`]: the scripts of the FX that can start next get the lanes of which
    /// no FX runs, and load and draw there before their FX starts. `next` has these FX with their
    /// places ([`cue_stacks::Plan::fx_next`]) and the frame of their first picture. After them come those
    /// that a press can start, in the frame `desk`, without those of a cue stack that `plays`: they
    /// are in `next`. An FX that runs can be one of them, because another play can start it too, as
    /// the hand does with a cue stack of a take.
    pub(crate) fn wait<'a, N>(
        &mut self,
        next: impl Fn() -> N,
        desk: FxFrame,
        plays: impl FnOnce() -> StackSet,
    ) where
        N: Iterator<Item = (usize, ScriptOf, &'a LeafFx, FxFrame)>,
    {
        if self.load.get().is_none() {
            return;
        }
        let Self {
            lanes,
            listed,
            wanted,
            waiting,
            ..
        } = self;
        let listed = listed.as_deref().filter(|starts| !starts.is_empty());
        let plays = listed.map(|_| plays());
        let all = || {
            let next = next().filter_map(|(place, of, fx, frame)| {
                Some(Next {
                    place,
                    of,
                    drawing: Arc::clone(fx.drawing()?),
                    frame,
                    lane: None,
                })
            });
            let pressed = (listed.into_iter().flatten()).filter(|start| {
                let runs = |plays: &StackSet| start.item.stack.is_some_and(|of| plays.has(of));
                !plays.as_ref().is_some_and(runs)
            });
            next.chain(pressed.map(|start| Next {
                place: if start.first { 0 } else { usize::MAX - 1 },
                of: ScriptOf::of_a_stack(start.item),
                drawing: Arc::clone(&start.drawing),
                frame: desk,
                lane: None,
            }))
        };
        let room = wanted.capacity();
        wanted.extend(all().filter(|next| next.place < SURE).take(room));
        wanted.sort_unstable_by_key(|next| (next.of, next.place));
        wanted.dedup_by_key(|next| next.of);
        if wanted.len() < FX_SCRIPTS {
            first_of(all(), room.min(FX_SCRIPTS), wanted);
            wanted.sort_unstable_by_key(|next| next.of);
        }

        for (at, lane) in lanes
            .iter_mut()
            .enumerate()
            .filter(|(_, lane)| lane.waits())
        {
            lane.rank = usize::MAX;
            let Some((of, file)) = lane.script.filter(|_| lane.answers(desk.time)) else {
                continue;
            };
            let next = wanted.binary_search_by_key(&of, |next| next.of);
            // a lane that works for the file before is not the lane of the FX any more
            let next = (next.ok().and_then(|next| wanted.get_mut(next)))
                .filter(|next| lane.free || file == next.drawing.file);
            // a script that no FX ran has its first picture
            if let Some(next) = next.filter(|next| next.lane.is_none() || !lane.ran) {
                next.lane = Some(at);
            }
        }
        for next in &*wanted {
            if let Some(lane) = next.lane.and_then(|at| lanes.get_mut(at)) {
                lane.rank = next.place;
            }
        }
        let is_spare = |lane: &FxLane| lane.waits() && lane.rank == usize::MAX;
        for lane in lanes.iter_mut().filter(|lane| is_spare(lane)) {
            lane.script = None;
            lane.shown = None;
        }
        waiting.clear();
        let mut spare = 0;
        let mut turn: Option<(Duration, usize, &Next)> = None;
        for next in &*wanted {
            let at = next.lane.or_else(|| {
                let more = lanes.iter().skip(spare);
                spare += more
                    .take_while(|lane| !(is_spare(lane) && lane.free))
                    .count();
                Some(spare)
            });
            let Some((at, lane)) = at.and_then(|at| Some((at, lanes.get_mut(at)?))) else {
                continue;
            };
            lane.rank = next.place;
            lane.give(next.of, next.drawing.file);
            waiting.push((next.of, at));
            if !lane.free {
                continue;
            }
            if lane.is_old(next) {
                lane.start(next);
            } else if let Some(since) = lane.rested(next.frame.time)
                && turn.is_none_or(|(longest, ..)| since > longest)
            {
                turn = Some((since, at, next));
            }
        }
        // one script in each frame, the one that waits longest, takes its file, its step and the
        // sound again
        if let Some((_, at, next)) = turn
            && let Some(lane) = lanes.get_mut(at)
        {
            lane.start(next);
        }
        // the plans of the plays keep the drawings, so this frees none
        wanted.clear();
    }

    /// At the end of a wake: asks for the frames up to the one of this wake. The next wake, at
    /// `next`, shows the picture.
    pub(crate) fn ask(&mut self, next: Duration) {
        let mut is_asked = false;
        for lane in &mut self.lanes {
            is_asked |= lane.ask(next);
        }
        if is_asked {
            self.bell.ring();
        }
    }
}

impl Scripts for FxLanes {
    /// The FX `of` runs in this frame, `frame`, at `place` with the run `run`. It shows the newest
    /// picture of its script: the first one that waited for it, when the FX starts, and none when
    /// its script did not wait. When its beats jump, the FX has a new run: its script starts again,
    /// and the last picture stays until the first one of this run.
    fn ask(
        &mut self,
        (place, run): (usize, u64),
        of: ScriptOf,
        drawing: &Arc<FxDrawing>,
        frame: FxFrame,
    ) {
        if self.load.get().is_none() {
            return;
        }
        let script = Some((of, drawing.file));
        let seat = self.seats.get(place).copied();
        let seat = seat.filter(|at| self.lanes.get(*at).is_some_and(|lane| lane.at_place(place)));
        if let Some(lane) = seat.and_then(|at| self.lanes.get_mut(at)) {
            let same = lane.script.is_some_and(|(before, _)| before == of);
            lane.serves = (lane.serves).filter(|(_, before)| *before == run || same);
        }
        let seat = seat.filter(|at| self.lanes.get(*at).is_some_and(|lane| lane.at_place(place)));
        let own = |lane: &FxLane| lane.waits() && lane.script == script && lane.answers(frame.time);
        let lane = seat.or_else(|| {
            let at = self.waiting.binary_search_by_key(&of, |(of, _)| *of);
            let at = at
                .ok()
                .and_then(|at| self.waiting.get(at))
                .map(|(_, at)| *at);
            at.filter(|at| self.lanes.get(*at).is_some_and(own))
        });
        let lane = lane.or_else(|| (self.ended.then(|| self.lanes.iter().position(own))).flatten());
        // a script that still works would hold up the FX
        let lane = lane.or_else(|| {
            let is_free = |lane: &FxLane| lane.waits() && lane.free;
            let is_spare = |lane: &FxLane| is_free(lane) && lane.rank == usize::MAX;
            let more = self.lanes.iter().skip(self.spare);
            self.spare += more.take_while(|lane| !is_spare(lane)).count();
            if self.spare < self.lanes.len() {
                return Some(self.spare);
            }
            let all = self.lanes.iter().enumerate();
            let free = all.filter(|(_, lane)| is_free(lane));
            free.max_by_key(|(_, lane)| lane.rank).map(|(at, _)| at)
        });
        if let Some((at, lane)) = lane.and_then(|at| Some((at, self.lanes.get_mut(at)?))) {
            lane.run((place, run), of, drawing, frame);
            if self.seats.len() <= place {
                self.seats.resize(place + 1, usize::MAX);
            }
            if let Some(seat) = self.seats.get_mut(place) {
                *seat = at;
            }
        }
    }

    /// The picture that the FX at `place` shows in this frame.
    fn shown(&self, place: usize) -> &[[u8; 3]] {
        self.picture(place).map_or(&[], |picture| &picture.cells)
    }
}

/// Some cue stacks, 1 bit for each number.
pub(crate) struct StackSet([u64; 1 << 10]);

impl StackSet {
    pub(crate) fn of(stacks: impl Iterator<Item = u16>) -> Self {
        let mut set = [0; 1 << 10];
        for stack in stacks {
            if let Some(bits) = set.get_mut(usize::from(stack / 64)) {
                *bits |= 1 << (stack % 64);
            }
        }
        Self(set)
    }

    fn has(&self, stack: u16) -> bool {
        (self.0.get(usize::from(stack / 64))).is_some_and(|bits| bits & 1 << (stack % 64) != 0)
    }
}

/// Puts the `room` FX of `next` with the lowest places into `first`, each once at its lowest one. At the same
/// place the one that comes first is first.
fn first_of(next: impl Iterator<Item = Next>, room: usize, first: &mut Vec<Next>) {
    first.clear();
    for next in next {
        let at = first.partition_point(|one| one.place <= next.place);
        match first.iter().position(|one| one.of == next.of) {
            Some(was) if was < at => continue,
            Some(was) => drop(first.remove(was)),
            None if at >= room => continue,
            None => first.truncate(room.saturating_sub(1)),
        }
        first.insert(at, next);
    }
}

/// The memory for more FX. The front makes it, and the tick moves what it has into it.
#[derive(Default)]
pub(crate) struct FxRoom {
    pub(crate) places: FxPlaces,
    /// Each FX of a frame.
    pub(crate) running: Vec<FxNow>,
    pub(crate) took: Vec<Duration>,
    /// The load of the FX at each place, by place. The front keeps each one, so the tick frees none.
    pub(crate) loads: Vec<Arc<SharedSum>>,
    /// For the boxes of the pictures.
    pub(crate) shown: [Vec<FxShown>; BOXES],
    lanes: Vec<FxLane>,
    /// The new lanes.
    more: Vec<FxLane>,
    seats: Vec<usize>,
    wanted: Vec<Next>,
    waiting: Vec<(ScriptOf, usize)>,
}

impl FxRoom {
    /// The room for `count` FX with their `loads`, and with the lanes `more`, of `lanes` in all.
    fn new(count: usize, loads: Vec<Arc<SharedSum>>, lanes: usize, more: Vec<FxLane>) -> Self {
        Self {
            places: FxPlaces::with_room(count),
            running: Vec::with_capacity(count),
            took: Vec::with_capacity(count),
            loads,
            shown: [(); BOXES].map(|()| Vec::with_capacity(count)),
            lanes: Vec::with_capacity(lanes),
            more,
            seats: Vec::with_capacity(count),
            wanted: Vec::with_capacity(lanes),
            waiting: Vec::with_capacity(lanes),
        }
    }
}

/// The saved cue stacks. Only [`Self::set`] changes them, and it tells the tick which scripts a press can
/// start.
pub(crate) struct LiveShow {
    show: Arc<Show>,
    starts: rtrb::Producer<Arc<[FxStart]>>,
    /// The tick must never be the last one that has a list, because then it frees it.
    made: Vec<Arc<[FxStart]>>,
    /// The FX that have room at the tick.
    room: usize,
    /// The scripts that a press can start and that always wait ([`SURE`]).
    sure: usize,
    loads: Vec<Arc<SharedSum>>,
    lanes: usize,
    rooms: rtrb::Producer<Box<FxRoom>>,
    back: rtrb::Consumer<Box<FxRoom>>,
    silent: Arc<AtomicUsize>,
    drawers: draw_threads::Scripts,
    load: SharedLoad,
    clock: Clock,
    all: Arc<AllScriptTimes>,
}

impl LiveShow {
    pub(crate) fn set(&mut self, show: Arc<Show>) {
        let starts: Arc<[FxStart]> = show.fx_starts(FX_SCRIPTS).into();
        self.show = show;
        let sure = starts.iter().filter(|start| start.first).count();
        if sure > self.sure {
            self.sure = sure.next_power_of_two();
            self.reserve(0);
        }
        self.made.retain(|made| Arc::strong_count(made) > 1);
        self.made.push(Arc::clone(&starts));
        let _ = self.starts.push(starts); // full only when the tick stands still
    }

    /// Makes room for `count` FX that run at one time, before they start. More than these still run: then the
    /// tick makes the memory itself, and an FX with a script is dark until it has a lane.
    pub(crate) fn reserve(&mut self, count: usize) {
        while self.back.pop().is_ok() {}
        let room = self.room.max(count.next_power_of_two()).max(FIRST);
        let lanes = room + self.sure + FX_SCRIPTS + self.silent.load(Ordering::Relaxed);
        if room == self.room && lanes <= self.lanes || self.rooms.is_full() {
            return;
        }
        self.room = room;
        let lanes = lanes.max(self.lanes);
        let more = (self.lanes..lanes).map(|_| {
            let (lane, drawer) = lane(&self.clock, &self.all, &self.load);
            self.drawers.add(Box::new(drawer));
            lane
        });
        self.loads.resize_with(self.room, Arc::default);
        let room = FxRoom::new(self.room, self.loads.clone(), lanes, more.collect());
        self.lanes = lanes;
        let _ = self.rooms.push(Box::new(room)); // there is room for this one
    }
}

impl Deref for LiveShow {
    type Target = Arc<Show>;

    fn deref(&self) -> &Arc<Show> {
        &self.show
    }
}

/// What loads the scripts, from [`FxThreads::serve`] on. Until then nobody draws, and the tick asks for nothing.
#[expect(clippy::disallowed_types, reason = "the tick only looks into it")]
type SharedLoad = Arc<OnceLock<LoadDraw>>;

/// The threads of the scripts, and what loads them. Its drop ends the threads ([`DrawThreads`]).
pub(crate) struct FxThreads {
    load: SharedLoad,
    threads: DrawThreads,
}

impl FxThreads {
    /// The scripts draw with those that `load` gives. Only the first call counts.
    pub(crate) fn serve(&self, load: &LoadDraw) {
        let _ = self.load.set(Arc::clone(load));
    }

    /// The scripts of the stage that wait for a thread.
    pub(crate) fn waiting(&self) -> impl Fn() -> WaitingScripts + Send + Sync + use<> {
        let scripts = self.threads.scripts();
        move || scripts.waiting(For::Stage)
    }

    /// The way of the scripts of the previews to the same threads.
    pub(crate) fn scripts(&self) -> draw_threads::Scripts {
        self.threads.scripts()
    }
}

/// The other end of a [`FxLane`], which 1 drawing thread at a time has.
struct Drawer {
    asks: rtrb::Consumer<Ask>,
    pictures: rtrb::Producer<Arc<FxPicture>>,
    /// The asks that it is done with, for the tick.
    done: Arc<AtomicU64>,
    clock: Clock,
    load: SharedLoad,
    /// The newest ask, up to its picture.
    ask: Option<Ask>,
    last: Option<RunningFx>,
    /// The tick must never be the last one that has a picture, because then it frees it.
    made: Vec<Arc<FxPicture>>,
}

/// The 2 ends of a new lane.
fn lane(clock: &Clock, all: &Arc<AllScriptTimes>, load: &SharedLoad) -> (FxLane, Drawer) {
    let (asks, asked) = rtrb::RingBuffer::new(ASKS);
    // room for the picture of each ask that waits and of the one that is drawn
    let (drawn, pictures) = rtrb::RingBuffer::new(ASKS + 1);
    let done = Arc::new(AtomicU64::new(0));
    let lane = FxLane {
        asks,
        pictures,
        clock: clock.clone(),
        handed: 0,
        done: Arc::clone(&done),
        free: true,
        script: None,
        serves: None,
        runs: false,
        rank: usize::MAX,
        start: 0,
        ran: true,
        asked: None,
        wants: None,
        shown: None,
        open: None,
        second: (Duration::ZERO, 0),
        missed: 0,
        took: None,
        load: Arc::default(),
        all: Arc::clone(all),
    };
    let drawer = Drawer {
        asks: asked,
        pictures: drawn,
        done,
        clock: clock.clone(),
        load: Arc::clone(load),
        ask: None,
        last: None,
        made: Vec::new(),
    };
    (lane, drawer)
}

/// The tick's end of the drawers, the threads, and the saved cue stacks, which are empty.
pub(crate) fn lanes(clock: &Clock) -> io::Result<(FxLanes, FxThreads, LiveShow)> {
    let (told, starts) = rtrb::RingBuffer::new(QUEUE);
    let (sent, rooms) = rtrb::RingBuffer::new(ROOMS);
    let (returned, back) = rtrb::RingBuffer::new(ROOMS);
    let threads = DrawThreads::start(clock)?;
    let load = SharedLoad::default();
    let silent = Arc::new(AtomicUsize::new(0));
    let all = Arc::<AllScriptTimes>::default();
    let drawers = threads.scripts();
    let lanes = FxLanes {
        lanes: Vec::new(),
        bell: drawers.bell(),
        load: Arc::clone(&load),
        seats: Vec::new(),
        wanted: Vec::new(),
        waiting: Vec::new(),
        ended: false,
        spare: 0,
        rooms,
        back: returned,
        silent: Arc::clone(&silent),
        starts,
        listed: None,
        all: Arc::clone(&all),
    };
    let mut show = LiveShow {
        show: Arc::default(),
        starts: told,
        made: Vec::new(),
        room: 0,
        sure: 0,
        loads: Vec::new(),
        lanes: 0,
        rooms: sent,
        back,
        silent,
        drawers,
        load: Arc::clone(&load),
        all,
        clock: clock.clone(),
    };
    show.reserve(FIRST);
    let threads = FxThreads { load, threads };
    Ok((lanes, threads, show))
}

impl Draws for Drawer {
    fn asked(&mut self) -> Asks {
        let mut is_new = false;
        while let Ok(ask) = self.asks.pop() {
            is_new = true;
            if self.ask.replace(ask).is_some() {
                self.is_done();
            }
        }
        let Some(ask) = self.ask.as_ref().filter(|_| is_new) else {
            return Asks::Nothing;
        };
        let running = self.last.as_ref().filter(|last| last.goes_on(ask));
        Asks::Draw(Asked {
            by: ask.by,
            shows: ask.to.sound,
            needs: running.map(|running| running.needs),
        })
    }

    fn draw(&mut self) {
        let (Some(ask), Some(load)) = (self.ask.take(), self.load.get()) else {
            return;
        };
        let begins = self.clock.now();
        let began = Instant::now();
        let before = self.last.take().filter(|running| running.goes_on(&ask));
        // the time of the load does not tell when the next picture has to start
        let (mut running, draws) = match before {
            Some(running) => (running, begins),
            None => (RunningFx::new(&ask, load), self.clock.now()),
        };
        let drew = running.draw(&ask);
        let now = self.clock.now();
        running.needs = needed(running.needs, now.saturating_sub(draws));
        if drew {
            (self.made).retain(|picture| Arc::strong_count(picture) > 1);
            let picture = running.picture(&ask, began.elapsed(), now.saturating_sub(begins));
            let picture = Arc::new(picture);
            self.made.push(Arc::clone(&picture));
            let _ = self.pictures.push(picture); // there is room for the picture of each ask
        }
        self.last = Some(running);
        self.is_done();
    }
}

impl Drawer {
    /// Done with an ask: its picture went to the tick before.
    fn is_done(&self) {
        self.done.fetch_add(1, Ordering::Release);
        self.clock.done();
    }
}

/// A script that draws, and its last picture.
pub(crate) struct RunningFx {
    start: u64,
    file: Text,
    /// `Err` when the script did not load or needed too much: then the picture is black.
    script: Result<Box<dyn Draw>, FxFault>,
    /// The number of the last frame that it drew ([`number`]).
    drawn: Option<u64>,
    cells: Box<[[u8; 3]]>,
    missed: u64,
    fault: Option<FxFault>,
    /// How long it draws ([`needed`]).
    needs: Duration,
}

impl RunningFx {
    /// A script that starts with `ask`.
    pub(crate) fn new(ask: &Ask, load: &LoadDraw) -> Self {
        Self {
            start: ask.start,
            file: ask.drawing.file,
            script: load(&ask.drawing),
            drawn: None,
            cells: Box::default(),
            missed: 0,
            fault: None,
            needs: Duration::ZERO,
        }
    }

    /// Whether `ask` is for the same start of the same script.
    pub(crate) fn goes_on(&self, ask: &Ask) -> bool {
        self.start == ask.start && self.file == ask.drawing.file
    }

    /// Draws the frames of `ask`, or only its last one when the running FX starts. Whether there was
    /// one: a fast tick can ask again in the same frame.
    pub(crate) fn draw(&mut self, ask: &Ask) -> bool {
        let last = number(ask.to.time);
        match self.drawn.zip(ask.from) {
            None => self.draw_one(ask, ask.to),
            Some((drawn, from)) => {
                // 2 asks for 1 frame have this frame in `from` too
                let first = (number(from.time) + 1)
                    .min(last)
                    .max(drawn + 1)
                    .max((last + 1).saturating_sub(MOST));
                self.missed += first - (drawn + 1);
                for number in first..=last {
                    let mut frame = if from.time < ask.to.time {
                        between(from, ask.to, number)
                    } else {
                        ask.to
                    };
                    if number == last {
                        frame.sound = ask.to.sound;
                    }
                    self.draw_one(ask, frame);
                }
                if first > last {
                    return false;
                }
            }
        }
        self.drawn = Some(last);
        true
    }

    fn draw_one(&mut self, ask: &Ask, frame: FxFrame) {
        let size = usize::from(ask.drawing.columns) * usize::from(ask.drawing.rows);
        if self.cells.len() != size {
            self.cells = vec![[0; 3]; size].into();
        }
        let drawn = match &mut self.script {
            Ok(script) => script.draw(&ask.drawing, frame, &mut self.cells),
            Err(fault) => Err(*fault),
        };
        self.fault = drawn.err();
        if self.fault == Some(FxFault::Limit) {
            self.script = Err(FxFault::Limit);
            self.cells.fill([0; 3]);
        }
    }

    /// The picture for `ask`, with its work and the time that the thread needed for it.
    pub(crate) fn picture(&self, ask: &Ask, took: Duration, needs: Duration) -> FxPicture {
        FxPicture {
            start: self.start,
            item: ask.item,
            drawing: Arc::clone(&ask.drawing),
            cells: self.cells.clone(),
            at: ask.to.time,
            missed: self.missed,
            fault: self.fault,
            took,
            needs,
        }
    }
}

/// The number of the newest frame of a script at the engine time `time`: frame 0 is at the start of
/// the engine.
fn number(time: Duration) -> u64 {
    u64::try_from(time.as_nanos() * RATE / SECOND).unwrap_or(u64::MAX)
}

/// The frame `number` of a script, on the straight line from the frame `from` of the tick to its
/// next frame `to`.
fn between(from: FxFrame, to: FxFrame, number: u64) -> FxFrame {
    let nanos = (u128::from(number) * SECOND).div_ceil(RATE);
    let time = Duration::from_nanos(u64::try_from(nanos).unwrap_or(u64::MAX));
    let since = |time: Duration| time.saturating_sub(from.time).as_secs_f64();
    let part = since(time) / since(to.time);
    let on_line = |from: f64, to: f64| from + (to - from) * part;
    FxFrame {
        time,
        beat: on_line(from.beat, to.beat),
        count: on_line(from.count, to.count),
        bpm: to.bpm,
        sound: time.min(to.sound),
    }
}
