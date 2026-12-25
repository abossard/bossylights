//! The pictures of the scripts of the FX (SCRIPT-FX): each place of a running FX has a thread that
//! draws them, so a slow script never makes a frame late.
//!
//! ```text
//! tick thread                                        thread of the place
//!   in each frame: the last frame and this one --asks-->  the newest ask: each frame between them
//!                                                         older asks: passed over, missed
//!                                                         rests until shortly before the next frame
//!   shows the newest picture <---------------pictures---- the last frame, complete
//! ```
//!
//! A script draws [`RATE`] frames in a second of engine time, in order, whatever the rate of the
//! tick is. The tick shows a picture in the frame after the one that asked for it, so an FX that
//! starts is dark for 1 frame. The thread draws as late before that frame as the time of its last
//! pictures lets it, so that the script hears the newest sound. It sleeps until then, and between
//! 2 asks until the tick wakes it.
//!
//! The thread keeps each picture until nobody else has it, so the tick frees nothing.

use crate::wake::Clock;
use engine_core::{Cue, FxFault, FxItem, Text};
use looks::FxDrawing;
use std::io;
use std::sync::Arc;
use std::thread::{self, JoinHandle, Thread};
use std::time::{Duration, Instant};

/// The frames that a script draws in a second of engine time.
const RATE: u128 = 60;
const SECOND: u128 = 1_000_000_000;
/// The most frames that a script draws for one ask, the newest ones: a second of them. The tick asks
/// in each frame, so this is for a computer that slept.
const MOST: u64 = RATE as u64;
/// The asks that wait while a script draws. With no room the frame is missed.
const ASKS: usize = 16;

/// A frame of a script.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FxFrame {
    /// The engine time.
    pub time: Duration,
    /// The beat grid: a whole number is a beat, a multiple of 4 is a bar.
    pub beat: f64,
    /// The beats that the FX counted at its own speed.
    pub count: f64,
    /// The tempo of the desk.
    pub bpm: f64,
    /// The engine time up to which the script hears the sound: that of the frame which shows the
    /// picture.
    pub sound: Duration,
}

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
    run: u64,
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
}

/// The tick asks for the frames of `drawing` after `from`, up to `to`. With no `from` the FX starts.
struct Ask {
    run: u64,
    item: FxItem,
    drawing: Arc<FxDrawing>,
    from: Option<FxFrame>,
    to: FxFrame,
}

/// The tick's end of the thread of a place.
pub(crate) struct FxLane {
    asks: rtrb::Producer<Ask>,
    pictures: rtrb::Consumer<Arc<FxPicture>>,
    /// The thread comes once, from [`FxThreads::serve`]. Until then nobody draws, and the tick asks for
    /// nothing.
    comes: rtrb::Consumer<Thread>,
    thread: Option<Thread>,
    clock: Clock,
    /// The run of the last ask, and its frame.
    asked: Option<(u64, FxFrame)>,
    /// What the tick asks at the end of this wake.
    wants: Option<Ask>,
    shown: Option<Arc<FxPicture>>,
    /// Whether an FX with a script has this place in this frame.
    runs: bool,
    /// The work of the pictures that came in this frame.
    took: Option<Duration>,
}

impl FxLane {
    /// The FX `item` runs in the frame `now`, which shows the newest picture of its run `run`: none in
    /// its first frame. When its beats jump, the FX has a new run of the same drawing, and the last
    /// picture stays until the first one of this run. Wait-free, and allocates nothing.
    pub(crate) fn frame(
        &mut self,
        (run, item): (u64, FxItem),
        drawing: &Arc<FxDrawing>,
        now: FxFrame,
    ) {
        if self.thread.is_none() {
            self.thread = self.comes.pop().ok();
        }
        if self.thread.is_none() {
            return;
        }
        self.runs = true;
        self.shown = (self.shown.take())
            .filter(|picture| picture.run == run || Arc::ptr_eq(&picture.drawing, drawing));
        while let Ok(picture) = self.pictures.pop() {
            if picture.run == run {
                // the work of the script before this one is not the load of this one
                if picture.drawing.script.file == drawing.script.file {
                    *self.took.get_or_insert_default() += picture.took;
                }
                self.shown = Some(picture);
            }
        }
        let before = self.asked.replace((run, now));
        self.wants = Some(Ask {
            run,
            item,
            drawing: Arc::clone(drawing),
            from: before
                .filter(|(asked, _)| *asked == run)
                .map(|(_, from)| from),
            to: now,
        });
    }

    /// At the end of a wake: asks for the frames up to the one of this wake. The next wake, at
    /// `next`, shows the picture. Wait-free, and allocates nothing.
    pub(crate) fn ask(&mut self, next: Duration) {
        let (Some(mut ask), Some(thread)) = (self.wants.take(), &self.thread) else {
            return;
        };
        ask.to.sound = next;
        if !self.asks.is_abandoned() && self.asks.push(ask).is_ok() {
            self.clock.handed();
            thread.unpark();
        }
    }

    /// The picture that shows in this frame.
    pub(crate) fn shown(&self) -> Option<&Arc<FxPicture>> {
        self.shown.as_ref()
    }

    /// After each FX of the frame: a place with no script forgets its picture. Gives the work of
    /// the pictures that came in the frame.
    pub(crate) fn end_frame(&mut self) -> Option<Duration> {
        if !std::mem::take(&mut self.runs) {
            self.asked = None;
            self.shown = None;
        }
        self.took.take()
    }
}

/// The other end of a [`FxLane`]: what the thread of the place owns, and the way to tell the tick
/// this thread.
struct End {
    worker: Worker,
    comes: rtrb::Producer<Thread>,
}

struct Worker {
    asks: rtrb::Consumer<Ask>,
    pictures: rtrb::Producer<Arc<FxPicture>>,
    clock: Clock,
}

/// The threads of the places. Its drop ends them, and comes after the end of the tick, which has
/// the other ends.
pub(crate) struct FxThreads {
    /// Until [`FxThreads::serve`].
    ends: Vec<End>,
    threads: Vec<JoinHandle<()>>,
}

impl FxThreads {
    /// Starts a thread for each place, which draws with the scripts that `load` gives. Only the
    /// first call counts.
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

/// The tick's end of each place, and the threads.
pub(crate) fn lanes(clock: &Clock) -> (Vec<FxLane>, FxThreads) {
    let lane = |_| {
        let (asks, asked) = rtrb::RingBuffer::new(ASKS);
        // room for the picture of each ask that waits and of the one that is drawn
        let (drawn, pictures) = rtrb::RingBuffer::new(ASKS + 1);
        let (starts, comes) = rtrb::RingBuffer::new(1);
        (
            FxLane {
                asks,
                pictures,
                comes,
                thread: None,
                clock: clock.clone(),
                asked: None,
                wants: None,
                shown: None,
                runs: false,
                took: None,
            },
            End {
                worker: Worker {
                    asks: asked,
                    pictures: drawn,
                    clock: clock.clone(),
                },
                comes: starts,
            },
        )
    };
    let (lanes, ends) = (0..Cue::FX).map(lane).unzip();
    let threads = Vec::new();
    (lanes, FxThreads { ends, threads })
}

impl Worker {
    fn run(mut self, load: &LoadDraw) {
        let mut last: Option<Scene> = None;
        let mut needs = Duration::ZERO;
        // The tick must never be the last one that has a picture, because then it frees it.
        let mut made: Vec<Arc<FxPicture>> = Vec::new();
        while !self.asks.is_abandoned() {
            let mut newest = None;
            while let Ok(ask) = self.asks.pop() {
                if newest.replace(ask).is_some() {
                    self.clock.done();
                }
            }
            let Some(ask) = newest else {
                thread::park();
                continue;
            };
            let before = last.take().filter(|scene| scene.goes_on(&ask));
            // how long a script that starts needs is not known, so it starts at once
            let lead = before.as_ref().map_or(Duration::MAX, |_| needs * 2);
            let wakes = self.clock.now().max(ask.to.sound.saturating_sub(lead));
            (self.clock).rest((wakes, ask.to.sound), || self.asks.is_abandoned());
            let began = Instant::now();
            let mut scene = before.unwrap_or_else(|| Scene::new(&ask, load));
            if scene.draw(&ask) {
                made.retain(|picture| Arc::strong_count(picture) > 1);
                let picture = Arc::new(scene.picture(&ask, began));
                made.push(Arc::clone(&picture));
                let _ = self.pictures.push(picture); // there is room for the picture of each ask
            }
            last = Some(scene);
            needs = needed(needs, self.clock.now().saturating_sub(wakes));
            self.clock.done();
        }
    }
}

/// A script that draws, and its last picture.
struct Scene {
    run: u64,
    file: Text,
    /// `Err` when the script did not load or needed too much: then the picture is black.
    script: Result<Box<dyn Draw>, FxFault>,
    /// The number of the last frame that it drew ([`number`]).
    drawn: Option<u64>,
    cells: Box<[[u8; 3]]>,
    missed: u64,
    fault: Option<FxFault>,
}

impl Scene {
    /// A script that starts with `ask`.
    fn new(ask: &Ask, load: &LoadDraw) -> Self {
        Self {
            run: ask.run,
            file: ask.drawing.script.file,
            script: load(&ask.drawing),
            drawn: None,
            cells: Box::default(),
            missed: 0,
            fault: None,
        }
    }

    /// Whether `ask` is for the same run of the same script.
    fn goes_on(&self, ask: &Ask) -> bool {
        self.run == ask.run && self.file == ask.drawing.script.file
    }

    /// Draws the frames of `ask`, or only its last one when the scene starts. Whether there was
    /// one: a fast tick can ask again in the same frame.
    fn draw(&mut self, ask: &Ask) -> bool {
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

    /// The picture for `ask`, which it began to draw at `began`.
    fn picture(&self, ask: &Ask, began: Instant) -> FxPicture {
        FxPicture {
            run: self.run,
            item: ask.item,
            drawing: Arc::clone(&ask.drawing),
            cells: self.cells.clone(),
            missed: self.missed,
            fault: self.fault,
            took: began.elapsed(),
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
        sound: time,
    }
}

/// The time that the thread needs from the end of its rest to its picture: the longest of the last
/// ones. `before` is this time up to the last picture, and `now` is that of the last picture.
fn needed(before: Duration, now: Duration) -> Duration {
    now.max(before - before / 64)
}
