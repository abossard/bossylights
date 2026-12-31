//! The threads that draw the scripts of the FX. This file alone decides which script draws next, on which
//! thread, and when it begins.
//!
//! ```text
//! tick thread --asks, ring--> the lead: takes the newest ask of each script, sleeps until they have to begin
//!                               |  gives the first scripts to the free threads
//!                               v
//!                             drawing threads: draw 1 script, then take the next one
//! ```
//!
//! The computer gives the number of the threads ([`threads`]), and any number of scripts shares them. The
//! scripts of a more important [`For`] go first, and a call of a less important one takes no thread from
//! them: a call begins while fewer calls of its own [`For`] and of the more important ones go on than there are
//! threads. Under them the script whose last turn is the longest ago draws next. So with more work than the
//! threads can do, each script draws fewer pictures in a second.
//!
//! The scripts begin as late before the frame that shows them as their last pictures let them, so that they
//! hear the newest sound. Nobody can stop a script that does not answer: another thread takes the place of its
//! thread, so it holds up no other script.

#![expect(
    clippy::disallowed_types,
    reason = "the tick has only the bell, which has no lock"
)]

use crate::fx_lane::ANSWERS;
use crate::wake::Clock;
use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::num::NonZero;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::{self, Thread};
use std::time::Duration;

/// Whom a picture is for, the most important one first.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum For {
    /// An FX that runs on the stage.
    Stage,
    /// An FX of the stage that can start next.
    Next,
    /// An FX that a client watches.
    Preview,
}

/// What a script has to do.
pub(crate) enum Asks {
    /// There was no ask after the last [`Draws::draw`].
    Nothing,
    Draw(Asked),
    /// Nobody needs the script any more: the threads drop its value, so it must have nothing large then.
    Over,
}

/// What a script draws next.
#[derive(Clone, Copy)]
pub(crate) struct Asked {
    pub(crate) by: For,
    /// The engine time of the frame that shows the picture.
    pub(crate) shows: Duration,
    /// How long the script probably draws. `None` for a script that starts: it begins at once.
    pub(crate) needs: Option<Duration>,
}

/// A script with its asks and the way of its pictures. 1 thread at a time has it.
pub(crate) trait Draws: Send {
    /// Takes its newest ask.
    fn asked(&mut self) -> Asks;

    /// Draws for the ask that it took last. This call can take long.
    fn draw(&mut self);
}

/// The threads. Its drop ends them and waits for none: a script that never answers has its thread until the
/// program ends.
pub(crate) struct DrawThreads(Scripts);

impl DrawThreads {
    pub(crate) fn start(clock: &Clock) -> io::Result<Self> {
        let shared = Arc::new(Shared {
            clock: clock.clone(),
            asks: AtomicU64::new(0),
            backs: AtomicU64::new(0),
            over: AtomicBool::new(false),
            all: Mutex::default(),
        });
        // only a thread with this priority wakes in time: macOS wakes the others some milliseconds late
        let (lead, _) = rt_thread::spawn("FX lead", {
            let shared = Arc::clone(&shared);
            move |_| shared.lead()
        })?;
        let lead = lead.thread().clone();
        Ok(Self(Scripts { shared, lead }))
    }

    pub(crate) fn scripts(&self) -> Scripts {
        self.0.clone()
    }
}

impl Drop for DrawThreads {
    fn drop(&mut self) {
        self.0.shared.over.store(true, Ordering::Release);
        self.0.lead.unpark();
    }
}

/// The scripts that missed a frame because no thread was free, and that still wait.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct WaitingScripts {
    pub scripts: usize,
    /// How old the oldest of their pictures is. `None` while each of them has none.
    pub oldest: Option<Duration>,
}

/// The way of a new script to the threads.
#[derive(Clone)]
pub(crate) struct Scripts {
    shared: Arc<Shared>,
    lead: Thread,
}

impl Scripts {
    pub(crate) fn add(&self, script: Box<dyn Draws>) {
        let mut all = self.shared.lock();
        all.count += 1;
        let number = all.count;
        all.scripts.insert(number, Script::new(script));
    }

    pub(crate) fn bell(&self) -> Bell {
        Bell(self.clone())
    }

    /// The scripts that draw for `by` and wait now.
    pub(crate) fn waiting(&self, by: For) -> WaitingScripts {
        let all = self.shared.lock();
        all.waiting(by, self.shared.clock.now())
    }
}

/// Tells the threads that scripts have new asks.
pub(crate) struct Bell(Scripts);

impl Bell {
    /// Wait-free, and allocates nothing.
    pub(crate) fn ring(&self) {
        self.0.shared.asks.fetch_add(1, Ordering::Release);
        self.0.lead.unpark();
    }
}

/// The threads that draw: the cores of the computer without 2, which the output and the window use.
pub(crate) fn threads() -> usize {
    let cores = thread::available_parallelism().map_or(0, NonZero::get);
    cores.saturating_sub(2).max(2)
}

struct Shared {
    clock: Clock,
    /// How often the bell rang.
    asks: AtomicU64,
    /// How often a script came back that has a newer ask.
    backs: AtomicU64,
    over: AtomicBool,
    all: Mutex<All>,
}

#[derive(Default)]
struct All {
    scripts: BTreeMap<u64, Script>,
    /// The scripts with an ask that do not begin yet, by the time at which they begin.
    rest: BTreeSet<(Duration, u64)>,
    /// Those that wait for a thread, by their turn: the first one draws next.
    ready: BTreeSet<(For, u64, u64)>,
    /// The calls that go on, by the number of the script.
    calls: BTreeMap<u64, Call>,
    /// The threads that wait for a script.
    free: Vec<Sender<Job>>,
    /// The last number that a script or a turn got.
    count: u64,
}

struct Script {
    /// `None` while a thread has it.
    draws: Option<Box<dyn Draws>>,
    /// The number of its last turn. A new script has none, so it goes first.
    turn: u64,
    /// Its ask that no thread took yet.
    asked: Option<Asked>,
    /// Whether it waited for a thread up to an ask for a later frame.
    waits: bool,
    /// The engine time of the frame that its newest picture shows.
    shown: Option<Duration>,
}

impl Script {
    fn new(draws: Box<dyn Draws>) -> Self {
        Self {
            draws: Some(draws),
            turn: 0,
            asked: None,
            waits: false,
            shown: None,
        }
    }

    /// What it has to do since the last call.
    fn asks(&mut self) -> Asks {
        (self.draws.as_mut()).map_or(Asks::Nothing, |draws| draws.asked())
    }
}

struct Call {
    by: For,
    /// The engine time of the frame that it draws for.
    shows: Duration,
    /// The engine time at which it began.
    since: Duration,
}

/// A script for a thread, and the way to give this thread the next one.
struct Job {
    number: u64,
    draws: Box<dyn Draws>,
    thread: Sender<Job>,
}

impl All {
    /// Takes the newest ask of each script. A script that did not begin with its ask before begins when that
    /// one had to. The others begin so early that all of them have their pictures in time: `threads` threads
    /// need at most the longest call and the equal part of all calls. It is 2 times as long, and `late` more,
    /// the time by which the lead wakes too late.
    fn take_asks(&mut self, now: Duration, late: Duration, threads: usize) {
        let (mut sum, mut longest) = (Duration::ZERO, Duration::ZERO);
        let (mut new, mut over) = (Vec::new(), Vec::new());
        for (&number, script) in &mut self.scripts {
            let asked = match script.asks() {
                Asks::Nothing => continue,
                Asks::Draw(asked) => asked,
                Asks::Over => {
                    over.push(number);
                    continue;
                }
            };
            let before = script.asked.replace(asked);
            let needs = asked.needs.unwrap_or_default();
            sum += needs;
            longest = longest.max(needs);
            match before {
                None => new.push((number, asked)),
                // an FX that waited can run now
                Some(before) if self.ready.remove(&(before.by, script.turn, number)) => {
                    self.ready.insert((asked.by, script.turn, number));
                    script.waits |= asked.shows > before.shows;
                }
                Some(_) => {}
            }
        }
        let part = sum / u32::try_from(threads).unwrap_or(u32::MAX);
        let lead = late + 2 * (part + longest);
        self.rest.extend(new.into_iter().map(|(number, asked)| {
            let begins = asked.needs.map(|_| asked.shows.saturating_sub(lead));
            (begins.unwrap_or(now).max(now), number)
        }));
        for number in over {
            self.remove(number);
        }
    }

    /// Nobody needs the script `number` any more.
    fn remove(&mut self, number: u64) {
        let Some(script) = self.scripts.remove(&number) else {
            return;
        };
        self.rest.retain(|(_, one)| *one != number);
        if let Some(asked) = script.asked {
            self.ready.remove(&(asked.by, script.turn, number));
        }
    }

    /// The time at which the next script begins, and that of the frame which shows it.
    fn begins(&self) -> Option<(Duration, Duration)> {
        let &(begins, number) = self.rest.first()?;
        let asked = self.scripts.get(&number)?.asked?;
        Some((begins, asked.shows))
    }

    /// The scripts that begin up to `now` wait for a thread.
    fn begin(&mut self, now: Duration) {
        while let Some(&(begins, number)) = self.rest.first()
            && begins <= now
        {
            self.rest.pop_first();
            if let Some(script) = self.scripts.get(&number)
                && let Some(asked) = script.asked
            {
                self.ready.insert((asked.by, script.turn, number));
            }
        }
    }

    fn waiting(&self, by: For, now: Duration) -> WaitingScripts {
        let ready = self.ready.iter().filter(|(of, ..)| *of == by);
        let scripts = ready.filter_map(|(.., number)| self.scripts.get(number));
        let waits = scripts.filter(|script| script.waits);
        waits.fold(WaitingScripts::default(), |all, script| WaitingScripts {
            scripts: all.scripts + 1,
            // a script that starts has the picture of the FX before it
            oldest: (script.shown)
                .filter(|_| script.asked.is_some_and(|asked| asked.needs.is_some()))
                .map(|shown| now.saturating_sub(shown))
                .max(all.oldest),
        })
    }

    /// Whether a script waits that can have a thread: a thread whose script does not answer does not count.
    fn has_next(&self, now: Duration, threads: usize) -> bool {
        self.ready.first().is_some_and(|&(by, ..)| {
            let answers = |call: &&Call| now.saturating_sub(call.since) < ANSWERS;
            let calls = self.calls.values().filter(|call| call.by <= by);
            calls.filter(answers).count() < threads
        })
    }

    /// The next script that draws.
    fn next(&mut self, now: Duration, threads: usize) -> Option<(u64, Box<dyn Draws>)> {
        if !self.has_next(now, threads) {
            return None;
        }
        let (by, _, number) = self.ready.pop_first()?;
        let script = self.scripts.get_mut(&number)?;
        let shows = script.asked?.shows;
        let draws = script.draws.take()?;
        self.count += 1;
        script.turn = self.count;
        script.asked = None;
        script.waits = false;
        let since = now;
        self.calls.insert(number, Call { by, shows, since });
        Some((number, draws))
    }

    /// The script `number` comes back from its call. Whether it has a newer ask: it is late, so it begins at
    /// once.
    fn back(&mut self, number: u64, draws: Box<dyn Draws>, now: Duration) -> bool {
        let call = self.calls.remove(&number);
        let Some(script) = self.scripts.get_mut(&number) else {
            return false;
        };
        script.draws = Some(draws);
        script.shown = call.map(|call| call.shows);
        match script.asks() {
            Asks::Nothing => false,
            Asks::Draw(asked) => {
                script.asked = Some(asked);
                self.rest.insert((now, number));
                true
            }
            Asks::Over => {
                self.remove(number);
                false
            }
        }
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, All> {
        self.all.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn is_over(&self) -> bool {
        self.over.load(Ordering::Acquire)
    }

    fn rang(&self) -> [u64; 2] {
        [&self.asks, &self.backs].map(|count| count.load(Ordering::Acquire))
    }

    /// The thread that leads the others.
    fn lead(self: &Arc<Self>) {
        let threads = threads();
        let mut seen = [0; 2];
        let mut late = Duration::ZERO;
        // the time up to which it rested: a stepped clock can stand before it
        let mut rested = Duration::ZERO;
        while !self.is_over() {
            let now = self.clock.now().max(rested);
            let rang = self.rang();
            let mut all = self.lock();
            // before the new asks: with fast frames a script could else rest again and again
            all.begin(now);
            if rang[0] != seen[0] {
                all.take_asks(now, late, threads);
            }
            seen = rang;
            self.give(&mut all, threads);
            let next = all.begins();
            drop(all);
            let stirs = || self.is_over() || self.rang() != seen;
            let Some((begins, shows)) = next else {
                while !stirs() {
                    thread::park();
                }
                continue;
            };
            self.clock.rest((begins, shows), stirs);
            // also with new asks: when it wakes after the next frame, it must begin earlier from then on
            if let Some(over) = self.clock.now().checked_sub(begins) {
                late = needed(late, over);
            }
            if !stirs() {
                rested = begins;
            }
        }
        // the threads that wait end without the sender of their work
        let old = std::mem::take(&mut *self.lock());
        drop(old);
    }

    /// Gives the free threads the next scripts, and starts a thread when none is free. The computer can refuse
    /// it: then the scripts wait for the next frame.
    fn give(self: &Arc<Self>, all: &mut All, threads: usize) {
        let now = self.clock.now();
        while all.has_next(now, threads) {
            let free = all.free.pop().map_or_else(|| self.start(all.count), Ok);
            let (Ok(thread), Some((number, draws))) = (free, all.next(now, threads)) else {
                return;
            };
            let job = Job {
                number,
                draws,
                thread: thread.clone(),
            };
            drop(thread.send(job));
        }
    }

    fn start(self: &Arc<Self>, number: u64) -> io::Result<Sender<Job>> {
        let (jobs, given) = mpsc::channel();
        let shared = Arc::clone(self);
        let lead = thread::current();
        thread::Builder::new()
            .name(format!("FX {number}"))
            .spawn(move || shared.draw(&given, &lead))?;
        Ok(jobs)
    }

    /// A thread that draws: the script that it gets, and then the next ones while there are some.
    fn draw(&self, given: &Receiver<Job>, lead: &Thread) {
        let threads = threads();
        while let Ok(Job {
            mut number,
            mut draws,
            thread,
        }) = given.recv()
        {
            loop {
                draws.draw();
                let mut all = self.lock();
                if self.is_over() {
                    return;
                }
                if all.back(number, draws, self.clock.now()) {
                    self.backs.fetch_add(1, Ordering::Release);
                    lead.unpark();
                }
                let Some(next) = all.next(self.clock.now(), threads) else {
                    // another thread can have its place when its script did not answer before
                    if all.free.len() >= threads {
                        return;
                    }
                    all.free.push(thread);
                    break;
                };
                (number, draws) = next;
            }
        }
    }
}

/// The time that something needs: the longest of the last times. `before` is this time up to the last one, and
/// `now` is the last one.
pub(crate) fn needed(before: Duration, now: Duration) -> Duration {
    now.max(before - before / 64)
}
