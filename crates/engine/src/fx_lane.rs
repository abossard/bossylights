//! The pictures of the scripts of the FX (SCRIPT-FX): each script has a thread that draws them, so a
//! slow script never makes a frame late.
//!
//! ```text
//! tick thread                                        thread of the script
//!   in each frame: the last frame and this one --asks-->  the newest ask: each frame between them
//!                                                         older asks: passed over, missed
//!                                                         rests until shortly before the next frame
//!   shows the newest picture <---------------pictures---- the last frame, complete
//! ```
//!
//! A script draws [`RATE`] frames in a second of engine time, in order, whatever the rate of the
//! tick is. The tick shows a picture in the frame after the one that asked for it. The thread draws
//! as late before that frame as the time of its last pictures lets it, so that the script hears the
//! newest sound. It sleeps until then, and between 2 asks until the tick wakes it.
//!
//! An FX that starts must not be dark until its script is loaded. So the scripts of the FX that can
//! start next are loaded before, and wait with their first picture ([`FxLanes::wait`]): the FX takes
//! the thread with both. A script that waits starts again from time to time, because its file, the
//! step and the sound change. At most [`FX_SCRIPTS`] scripts are loaded. An FX with no thread is
//! dark until its script is loaded, and no FX waits for the script of another one.
//!
//! The thread keeps each picture until nobody else has it, so the tick frees nothing.

use crate::QUEUE;
use crate::wake::Clock;
use cue_stacks::light::{FxFrame, ScriptOf, Scripts};
use cue_stacks::{FxDrawing, FxStart, LeafFx, Show};
use engine_core::{FxFault, FxItem, FxPlaces, Text};
use std::io;
use std::ops::Deref;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread::{self, JoinHandle, Thread};
use std::time::{Duration, Instant};

/// The most scripts that are loaded at one time, each on its own thread: those of the FX that run
/// and of the FX that wait for a place or that can start next.
pub const FX_SCRIPTS: usize = FxPlaces::MOST + 16;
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
pub trait Draw {
    /// Draws the next frame of `drawing` into `cells`: red, green and blue of each cell, row by
    /// row. They hold the picture before it, and after a fault they show as this call left them.
    fn draw(
        &mut self,
        drawing: &FxDrawing,
        frame: FxFrame,
        cells: &mut [[u8; 3]],
    ) -> Result<(), FxFault>;
}

/// Loads the script of a drawing, on the thread that then draws with it: a script cannot leave its
/// thread.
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
    /// The frames of the run that the script did not draw, because it was too slow.
    pub missed: u64,
    /// Why the script did not draw the last frame.
    pub fault: Option<FxFault>,
    took: Duration,
    /// The time of the engine that the thread needed for it, with the load of a script that started.
    needs: Duration,
}

/// The tick asks for the frames of `drawing` after `from`, up to `to`. With no `from` the FX starts.
pub(crate) struct Ask {
    /// The start of the script ([`FxLane::start`]).
    pub(crate) start: u64,
    pub(crate) item: FxItem,
    pub(crate) drawing: Arc<FxDrawing>,
    pub(crate) from: Option<FxFrame>,
    pub(crate) to: FxFrame,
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

/// The tick's end of a thread, which has one script at a time.
struct FxLane {
    asks: rtrb::Producer<Ask>,
    pictures: rtrb::Consumer<Arc<FxPicture>>,
    /// The thread comes once, from [`FxThreads::serve`]. Until then nobody draws, and the tick asks for
    /// nothing.
    comes: rtrb::Consumer<Thread>,
    thread: Option<Thread>,
    clock: Clock,
    /// The asks that the thread got, and those that it is done with.
    handed: u64,
    done: Arc<AtomicU64>,
    /// Whether the thread was done with each ask at the start of the frame.
    free: bool,
    /// The FX that has the thread, and the file of its script. It runs, or it can start next.
    script: Option<(ScriptOf, Text)>,
    /// The place and the run of the FX ([`FxNow`]), while it runs.
    ///
    /// [`FxNow`]: engine_core::FxNow
    serves: Option<(usize, u64)>,
    /// Whether the FX ran in this frame.
    runs: bool,
    /// How many other FX can start before this one. The most for an FX that runs and for no FX.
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
    /// The work of the pictures that came in this frame.
    took: Option<Duration>,
}

/// An FX that can start next, and the frame that its first picture shows.
#[derive(Clone, Copy)]
struct Next<'a> {
    /// The FX of the lowest places wait ([`cue_stacks::Plan::fx_next`]).
    place: usize,
    of: ScriptOf,
    drawing: &'a Arc<FxDrawing>,
    frame: FxFrame,
}

impl FxLane {
    /// Whether its thread has no FX that runs.
    fn waits(&self) -> bool {
        self.thread.is_some() && self.serves.is_none()
    }

    fn at_place(&self, place: usize) -> bool {
        self.serves.is_some_and(|(at, _)| at == place)
    }

    fn begin_frame(&mut self, places: &FxPlaces) {
        if self.thread.is_none() {
            self.thread = self.comes.pop().ok();
        }
        // a press can end an FX and start it again at another place
        self.serves = (self.serves).filter(|(place, run)| places.holds(*place, *run));
        // before the pictures: then each picture of a thread that is done is here
        self.free = self.done.load(Ordering::Acquire) == self.handed;
        while let Ok(picture) = self.pictures.pop() {
            if picture.start == self.start {
                // the work of the script before this one is not the load of this one
                if (self.script).is_some_and(|(_, file)| file == picture.drawing.script.file) {
                    *self.took.get_or_insert_default() += picture.took;
                }
                self.shown = Some(picture);
            }
        }
    }

    /// `of` with the script `file` gets the thread, with no picture of another script.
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
        let file = drawing.script.file;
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
        }
        self.ran = true;
        self.runs = true;
        self.rank = usize::MAX;
        let from = self.asked.filter(|_| goes_on);
        self.want(of, drawing, from, frame);
    }

    /// Whether the picture of its script, which waits, is not the one of `next`: the script starts
    /// again at once, also when its beat is another one. A script with a fault has no step.
    fn is_old(&self, next: &Next<'_>) -> bool {
        let (Some(picture), Some(asked), false) = (&self.shown, self.asked, self.ran) else {
            return true;
        };
        let steps = (asked.count.floor() - next.frame.count.floor()).abs() >= 1.0;
        // the beat stands still for an FX that comes in a song, and else it goes on with the tempo
        let moved = next.frame.beat - asked.beat;
        let since = next.frame.time.saturating_sub(asked.time).as_secs_f64();
        let jumps = moved.abs().min((moved - since * asked.bpm / 60.0).abs()) >= 1.0;
        !picture.drawing.draws_as(next.drawing) || ((steps || jumps) && picture.fault.is_none())
    }

    /// The time since its script, which waits, started. `None` while the script has to wait longer
    /// before it starts again.
    fn rested(&self, now: Duration) -> Option<Duration> {
        let since = now.saturating_sub(self.asked?.time);
        (since >= self.shown.as_ref()?.needs * PAUSE).then_some(since)
    }

    /// The script starts again and waits with the picture of `next`.
    fn start(&mut self, next: &Next<'_>) {
        self.start += 1;
        self.ran = false;
        self.want(next.of, next.drawing, None, next.frame);
    }

    fn want(&mut self, of: ScriptOf, drawing: &Arc<FxDrawing>, from: Option<FxFrame>, to: FxFrame) {
        self.asked = Some(to);
        self.wants = Some(Ask {
            start: self.start,
            item: of.item(),
            drawing: Arc::clone(drawing),
            from,
            to,
        });
    }

    fn ask(&mut self, next: Duration) {
        let (Some(mut ask), Some(thread)) = (self.wants.take(), &self.thread) else {
            return;
        };
        ask.to.sound = next;
        if !self.asks.is_abandoned() && self.asks.push(ask).is_ok() {
            self.handed += 1;
            self.clock.handed();
            thread.unpark();
        }
    }
}

/// The scripts that are loaded: the tick's end of each thread. It alone decides which FX has which
/// thread. Each call is wait-free and allocates nothing.
pub(crate) struct FxLanes {
    lanes: Vec<FxLane>,
    /// What a press can start, from [`LiveShow::set`], and the newest one.
    starts: rtrb::Consumer<Arc<[FxStart]>>,
    listed: Option<Arc<[FxStart]>>,
}

impl FxLanes {
    /// Before the FX of a frame, which run in `places`: takes the pictures that came.
    pub(crate) fn begin_frame(&mut self, places: &FxPlaces) {
        while let Ok(starts) = self.starts.pop() {
            self.listed = Some(starts);
        }
        for lane in &mut self.lanes {
            lane.begin_frame(places);
        }
    }

    /// The picture that the FX at `place` shows in this frame.
    pub(crate) fn picture(&self, place: usize) -> Option<&Arc<FxPicture>> {
        let lane = self.lanes.iter().find(|lane| lane.at_place(place))?;
        lane.shown.as_ref()
    }

    /// After each FX of the frame. Gives for each place the work of the pictures that came in it.
    pub(crate) fn end_frame(&mut self) -> [Option<Duration>; FxPlaces::MOST] {
        let mut work = [None; FxPlaces::MOST];
        for lane in &mut self.lanes {
            let took = lane.took.take();
            if !std::mem::take(&mut lane.runs) {
                lane.serves = None;
            }
            let place = lane.serves.and_then(|(place, _)| work.get_mut(place));
            if let Some(work) = place {
                *work = took;
            }
        }
        work
    }

    /// After [`Self::end_frame`]: the scripts of the FX that can start next get the threads of which
    /// no FX runs, and load and draw there before their FX starts. `next` has these FX with their
    /// places ([`cue_stacks::Plan::fx_next`]) and the frame of their first picture. After them come those
    /// that a press can start, in the frame `desk`, without those of a cue stack that `plays`: they
    /// are in `next`. An FX that runs can be one of them, because another play can start it too, as
    /// the hand does with a cue stack of a take.
    pub(crate) fn wait<'a>(
        &mut self,
        next: impl Iterator<Item = (usize, ScriptOf, &'a LeafFx, FxFrame)>,
        desk: FxFrame,
        plays: impl Fn(u16) -> bool,
    ) {
        let Self { lanes, listed, .. } = self;
        let next = next.filter_map(|(place, of, fx, frame)| {
            Some(Next {
                place,
                of,
                drawing: fx.drawing()?,
                frame,
            })
        });
        let pressed = (listed.iter().flat_map(|starts| starts.iter()))
            .filter(|start| !start.item.stack.is_some_and(&plays));
        let pressed = pressed.map(|FxStart { item, drawing }| Next {
            place: usize::MAX,
            of: ScriptOf::of_a_stack(*item),
            drawing,
            frame: desk,
        });
        let room = lanes.iter().filter(|lane| lane.waits()).count();
        let wanted = first_of(next.chain(pressed), room);
        let wanted = || wanted.iter().flatten().enumerate();

        for lane in lanes.iter_mut().filter(|lane| lane.waits()) {
            lane.rank = usize::MAX;
        }
        for (rank, next) in wanted() {
            // a thread that works for the file before is not the thread of the FX any more
            let own = |lane: &FxLane| {
                lane.script.is_some_and(|(of, file)| {
                    of == next.of && (lane.free || file == next.drawing.script.file)
                })
            };
            // a script that no FX ran has its first picture
            let own = (lanes.iter_mut())
                .filter(|lane| lane.waits() && own(lane))
                .min_by_key(|lane| lane.ran);
            if let Some(lane) = own {
                lane.rank = rank;
            }
        }
        for lane in lanes.iter_mut().filter(|lane| lane.waits()) {
            if lane.rank == usize::MAX {
                lane.script = None;
                lane.shown = None;
            }
        }
        let mut turn: Option<(Duration, usize, &Next<'_>)> = None;
        for (rank, next) in wanted() {
            let find = |is: &dyn Fn(&FxLane) -> bool| {
                (lanes.iter()).position(|lane| lane.waits() && is(lane))
            };
            let at = find(&|lane| lane.rank == rank)
                .or_else(|| find(&|lane| lane.rank == usize::MAX && lane.free));
            let Some((at, lane)) = at.and_then(|at| Some((at, lanes.get_mut(at)?))) else {
                continue;
            };
            lane.rank = rank;
            lane.give(next.of, next.drawing.script.file);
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
    }

    /// At the end of a wake: asks for the frames up to the one of this wake. The next wake, at
    /// `next`, shows the picture.
    pub(crate) fn ask(&mut self, next: Duration) {
        for lane in &mut self.lanes {
            lane.ask(next);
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
        let script = Some((of, drawing.script.file));
        for lane in self.lanes.iter_mut().filter(|lane| lane.at_place(place)) {
            let same = lane.script.is_some_and(|(before, _)| before == of);
            lane.serves = (lane.serves).filter(|(_, before)| *before == run || same);
        }
        let find = |is: &dyn Fn(&FxLane) -> bool| self.lanes.iter().position(is);
        // a thread that still works would hold up the FX
        let spare = || {
            (self.lanes.iter().enumerate())
                .filter(|(_, lane)| lane.waits() && lane.free)
                .max_by_key(|(_, lane)| lane.rank)
                .map(|(at, _)| at)
        };
        let lane = find(&|lane| lane.at_place(place))
            .or_else(|| find(&|lane| lane.waits() && lane.script == script))
            .or_else(spare);
        if let Some(lane) = lane.and_then(|at| self.lanes.get_mut(at)) {
            lane.run((place, run), of, drawing, frame);
        }
    }

    /// The picture that the FX at `place` shows in this frame.
    fn shown(&self, place: usize) -> &[[u8; 3]] {
        self.picture(place).map_or(&[], |picture| &picture.cells)
    }
}

/// The `room` FX of `next` with the lowest places, each once at its lowest one. At the same place the
/// one that comes first is first.
fn first_of<'a>(
    next: impl Iterator<Item = Next<'a>>,
    room: usize,
) -> [Option<Next<'a>>; FX_SCRIPTS] {
    let mut first = [None; FX_SCRIPTS];
    let list = first.get_mut(..room).unwrap_or_default();
    for next in next {
        let stays = |one: &Option<Next<'_>>| one.is_some_and(|one| one.place <= next.place);
        let from = list.partition_point(stays);
        // the ones after it move up to where it was, to the first free place, or over the end
        let was = |one: &Option<Next<'_>>| one.is_none_or(|one| one.of == next.of);
        let to = list.iter().position(was).map_or(room, |at| at + 1);
        let moves = list.get_mut(from..to).unwrap_or_default();
        moves.rotate_right(moves.len().min(1));
        if let Some(place) = moves.first_mut() {
            *place = Some(next);
        }
    }
    first
}

/// The saved cue stacks. Only [`Self::set`] changes them, and it tells the tick which scripts a press can
/// start.
pub(crate) struct LiveShow {
    show: Arc<Show>,
    starts: rtrb::Producer<Arc<[FxStart]>>,
    /// The tick must never be the last one that has a list, because then it frees it.
    made: Vec<Arc<[FxStart]>>,
}

impl LiveShow {
    pub(crate) fn set(&mut self, show: Arc<Show>) {
        let starts: Arc<[FxStart]> = show.fx_starts(FX_SCRIPTS).into();
        self.show = show;
        self.made.retain(|made| Arc::strong_count(made) > 1);
        self.made.push(Arc::clone(&starts));
        let _ = self.starts.push(starts); // full only when the tick stands still
    }
}

impl Deref for LiveShow {
    type Target = Arc<Show>;

    fn deref(&self) -> &Arc<Show> {
        &self.show
    }
}

/// The other end of a [`FxLane`]: what the thread owns, and the way to tell the tick
/// this thread.
struct End {
    worker: Worker,
    comes: rtrb::Producer<Thread>,
}

struct Worker {
    asks: rtrb::Consumer<Ask>,
    pictures: rtrb::Producer<Arc<FxPicture>>,
    /// The asks that it is done with, for the tick.
    done: Arc<AtomicU64>,
    clock: Clock,
}

/// The threads of the scripts. Its drop ends them, and comes after the end of the tick, which has
/// the other ends.
pub(crate) struct FxThreads {
    /// Until [`FxThreads::serve`].
    ends: Vec<End>,
    threads: Vec<JoinHandle<()>>,
}

impl FxThreads {
    /// Starts the threads, which draw with the scripts that `load` gives. Only the first call
    /// counts.
    pub(crate) fn serve(&mut self, load: &LoadDraw) -> io::Result<()> {
        for (at, End { worker, mut comes }) in self.ends.drain(..).enumerate() {
            let load = Arc::clone(load);
            let thread = thread::Builder::new()
                .name(format!("FX {}", at + 1))
                .spawn(move || worker.run(&load))?;
            let _ = comes.push(thread.thread().clone()); // there is room for this one
            self.threads.push(thread);
        }
        Ok(())
    }
}

impl Drop for FxThreads {
    fn drop(&mut self) {
        for thread in self.threads.drain(..) {
            thread.thread().unpark();
            drop(thread.join());
        }
    }
}

/// The tick's end of the threads, the threads, and the saved cue stacks, which are empty.
pub(crate) fn lanes(clock: &Clock) -> (FxLanes, FxThreads, LiveShow) {
    let lane = |_| {
        let (asks, asked) = rtrb::RingBuffer::new(ASKS);
        // room for the picture of each ask that waits and of the one that is drawn
        let (drawn, pictures) = rtrb::RingBuffer::new(ASKS + 1);
        let (starts, comes) = rtrb::RingBuffer::new(1);
        let done = Arc::new(AtomicU64::new(0));
        (
            FxLane {
                asks,
                pictures,
                comes,
                thread: None,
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
                took: None,
            },
            End {
                worker: Worker {
                    asks: asked,
                    pictures: drawn,
                    done,
                    clock: clock.clone(),
                },
                comes: starts,
            },
        )
    };
    let (lanes, ends) = (0..FX_SCRIPTS).map(lane).unzip();
    let (told, starts) = rtrb::RingBuffer::new(QUEUE);
    let lanes = FxLanes {
        lanes,
        starts,
        listed: None,
    };
    let show = LiveShow {
        show: Arc::default(),
        starts: told,
        made: Vec::new(),
    };
    let threads = Vec::new();
    (lanes, FxThreads { ends, threads }, show)
}

impl Worker {
    fn run(mut self, load: &LoadDraw) {
        let mut last: Option<RunningFx> = None;
        // The tick must never be the last one that has a picture, because then it frees it.
        let mut made: Vec<Arc<FxPicture>> = Vec::new();
        while !self.asks.is_abandoned() {
            let mut newest = None;
            while let Ok(ask) = self.asks.pop() {
                if newest.replace(ask).is_some() {
                    self.is_done();
                }
            }
            let Some(ask) = newest else {
                thread::park();
                continue;
            };
            let before = last.take().filter(|running| running.goes_on(&ask));
            // how long a script that starts needs is not known, so it starts at once
            let lead = before
                .as_ref()
                .map_or(Duration::MAX, |running| running.needs * 2);
            let wakes = self.clock.now().max(ask.to.sound.saturating_sub(lead));
            (self.clock).rest((wakes, ask.to.sound), || self.asks.is_abandoned());
            let began = Instant::now();
            // the time of the load does not tell when the next picture has to start
            let (mut running, draws) = match before {
                Some(running) => (running, wakes),
                None => (RunningFx::new(&ask, load), self.clock.now()),
            };
            let drew = running.draw(&ask);
            let now = self.clock.now();
            running.needs = needed(running.needs, now.saturating_sub(draws));
            if drew {
                made.retain(|picture| Arc::strong_count(picture) > 1);
                let picture = running.picture(&ask, began.elapsed(), now.saturating_sub(wakes));
                let picture = Arc::new(picture);
                made.push(Arc::clone(&picture));
                let _ = self.pictures.push(picture); // there is room for the picture of each ask
            }
            last = Some(running);
            self.is_done();
        }
    }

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
    /// The time from the end of its rest to its picture ([`needed`]).
    needs: Duration,
}

impl RunningFx {
    /// A script that starts with `ask`.
    pub(crate) fn new(ask: &Ask, load: &LoadDraw) -> Self {
        Self {
            start: ask.start,
            file: ask.drawing.script.file,
            script: load(&ask.drawing),
            drawn: None,
            cells: Box::default(),
            missed: 0,
            fault: None,
            needs: Duration::ZERO,
        }
    }

    /// Whether `ask` is for the same start of the same script.
    fn goes_on(&self, ask: &Ask) -> bool {
        self.start == ask.start && self.file == ask.drawing.script.file
    }

    /// Draws the frames of `ask`, or only its last one when the running FX starts. Whether there was
    /// one: a fast tick can ask again in the same frame.
    pub(crate) fn draw(&mut self, ask: &Ask) -> bool {
        let last = number(ask.to.time);
        match self.drawn.zip(ask.from) {
            None => self.draw_one(ask, ask.to),
            Some((drawn, from)) => {
                let first = (number(from.time) + 1).max((last + 1).saturating_sub(MOST));
                self.missed += first.saturating_sub(drawn + 1);
                for number in first..=last {
                    let mut frame = between(from, ask.to, number);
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

/// The time that the thread needs from the end of its rest to its picture: the longest of the last
/// ones. `before` is this time up to the last picture, and `now` is that of the last picture.
fn needed(before: Duration, now: Duration) -> Duration {
    now.max(before - before / 64)
}
