//! The computer that the product code runs on in a test: its threads take turns, and the
//! test decides who runs at each point where one thread can see another. No order depends
//! on the real computer, so each run can be repeated.

use real::cell::RefCell;
use real::hash::{DefaultHasher, Hash, Hasher};
use real::panic::Location;
use real::sync::atomic::{AtomicBool, Ordering};
use real::sync::{Arc, Mutex};
use real::time::Duration;

use super::memory::aside;
use super::port::Cable;

type Ready = Box<dyn Fn() -> bool + Send>;

struct Task {
    name: String,
    /// Waits until this holds. `None`: it can run.
    ready: Option<Ready>,
    /// The wait also ends at this time.
    until: Option<Duration>,
    /// Only the clock ends this wait, never a switch.
    whole: bool,
    over: bool,
    /// Where it waits for its turn, and the last value that it saw.
    at: Option<&'static Location<'static>>,
    saw: u64,
    /// The newest word that it read was written after this many events. And the same when it
    /// put its last message into a queue.
    heard: usize,
    knew: usize,
    turn: Arc<AtomicBool>,
    thread: Option<real::thread::Thread>,
}

/// One point of a run.
pub struct Choice {
    /// Equal situations have the same threads at the same places of the code, with the same
    /// last value in hand, after the same events.
    pub situation: u64,
    /// Who could run in place of the one that goes on.
    pub others: Vec<usize>,
}

/// At point `at` the test lets `task` run in place of the one that would go on.
pub type Switch = (usize, usize);

#[derive(Default)]
struct State {
    tasks: Vec<Task>,
    now: Duration,
    plan: Vec<Switch>,
    choices: Vec<Choice>,
    /// The points and the events before the story.
    begin: (usize, usize),
    stuck: Option<String>,
    /// The past of the cable, as a number.
    events: u64,
}

#[derive(Default)]
pub struct Computer {
    cable: Cable,
    state: Mutex<State>,
    over: Mutex<Option<real::thread::Thread>>,
}

/// A run with more points than this does not end.
const ENDLESS: usize = 50_000;

thread_local! {
    static ME: RefCell<Option<(Arc<Computer>, usize)>> = const { RefCell::new(None) };
}

fn me() -> Option<(Arc<Computer>, usize)> {
    ME.with_borrow(Clone::clone)
}

pub struct Run {
    /// The number of the first point and of the first event of the story.
    pub begin: (usize, usize),
    pub choices: Vec<Choice>,
    /// Who waits without end.
    pub stuck: Option<String>,
}

/// Runs `main` and every thread that it starts, in the order that `plan` says.
pub fn run(plan: &[Switch], cable: Cable, main: impl FnOnce() + Send + 'static) -> Run {
    let computer = Arc::new(Computer {
        cable,
        ..Computer::default()
    });
    computer.state.lock().unwrap().plan = plan.to_vec();
    *computer.over.lock().unwrap() = Some(real::thread::current());
    let first = computer.start("test".into(), main);
    computer.wake(first);
    loop {
        {
            let mut state = computer.state.lock().unwrap();
            if state.stuck.is_some() || state.tasks.iter().all(|task| task.over) {
                return Run {
                    begin: state.begin,
                    choices: real::mem::take(&mut state.choices),
                    stuck: state.stuck.take(),
                };
            }
        }
        real::thread::park();
    }
}

impl Computer {
    fn wake(&self, task: usize) {
        let state = self.state.lock().unwrap();
        let task = &state.tasks[task];
        task.turn.store(true, Ordering::Release);
        if let Some(thread) = &task.thread {
            thread.unpark();
        }
    }

    fn end(&self) {
        if let Some(thread) = &*self.over.lock().unwrap() {
            thread.unpark();
        }
    }

    /// Starts a thread. It runs when it gets its first turn.
    fn start(self: &Arc<Self>, name: String, run: impl FnOnce() + Send + 'static) -> usize {
        let turn = Arc::new(AtomicBool::new(false));
        let task = {
            let mut state = self.state.lock().unwrap();
            state.tasks.push(Task {
                name,
                ready: None,
                until: None,
                whole: false,
                over: false,
                at: None,
                saw: 0,
                heard: 0,
                knew: 0,
                turn: Arc::clone(&turn),
                thread: None,
            });
            state.tasks.len() - 1
        };
        let computer = Arc::clone(self);
        let thread = real::thread::spawn(move || {
            ME.set(Some((Arc::clone(&computer), task)));
            wait_for(&turn);
            let done = real::panic::catch_unwind(real::panic::AssertUnwindSafe(run));
            ME.set(None);
            if done.is_err() {
                let mut state = computer.state.lock().unwrap();
                state.stuck = Some(format!("{} unwound", state.tasks[task].name));
                drop(state);
                computer.end();
                return;
            }
            computer.leave(task);
        });
        self.state.lock().unwrap().tasks[task].thread = Some(thread.thread().clone());
        task
    }

    fn leave(&self, task: usize) {
        let next = {
            let mut state = self.state.lock().unwrap();
            state.tasks[task].over = true;
            state.choose(task, true)
        };
        match next {
            Some(next) => self.wake(next),
            None => self.end(),
        }
    }

    /// The running thread `me` reached a point where others can come first. It goes on when
    /// it has the turn again and `ready` holds, or `until` is over.
    #[track_caller]
    fn point(&self, me: usize, ready: Option<Ready>, until: Option<Duration>, last: bool) {
        let events = self.cable.past();
        let at = Location::caller();
        let (next, turn) = aside(|| {
            let mut state = self.state.lock().unwrap();
            state.events = events;
            state.tasks[me].at = Some(at);
            state.tasks[me].ready = ready;
            state.tasks[me].until = until;
            (state.choose(me, last), Arc::clone(&state.tasks[me].turn))
        });
        match next {
            Some(next) if next == me => return,
            Some(next) => self.wake(next),
            None => self.end(),
        }
        wait_for(&turn);
    }
}

fn wait_for(turn: &AtomicBool) {
    while !turn.swap(false, Ordering::AcqRel) {
        real::thread::park();
    }
}

impl State {
    /// Who runs next. Without a word of the plan the running thread goes on; when it waits,
    /// the next one that can run; when all wait, the one whose time comes first.
    fn choose(&mut self, me: usize, last: bool) -> Option<usize> {
        let count = self.tasks.len();
        let can = |task: &Task| !task.over && task.ready.as_ref().is_none_or(|ready| ready());
        let round = (0..count).map(|step| (me + usize::from(last) + step) % count);
        let running: Vec<usize> = round.filter(|&task| can(&self.tasks[task])).collect();
        let mut asleep: Vec<usize> = (0..count)
            .filter(|&task| {
                let sleeps = &self.tasks[task];
                !sleeps.over && sleeps.until.is_some() && !can(sleeps)
            })
            .collect();
        asleep.sort_by_key(|&task| self.tasks[task].until);
        let all: Vec<usize> = running.into_iter().chain(asleep).collect();
        let at = self.choices.len();
        let Some(&usual) = all.first() else {
            let waits = self
                .tasks
                .iter()
                .filter(|task| !task.over)
                .map(|task| task.name.as_str());
            let waits: Vec<&str> = waits.collect();
            if !waits.is_empty() {
                self.stuck = Some(waits.join(", "));
            }
            return None;
        };
        if at >= ENDLESS {
            self.stuck = Some(format!("{} goes round without end", self.tasks[usual].name));
            return None;
        }
        let planned = self
            .plan
            .iter()
            .find(|(point, _)| *point == at)
            .map(|(_, task)| *task);
        let next = planned.filter(|task| all.contains(task)).unwrap_or(usual);
        let mut situation = DefaultHasher::new();
        self.events.hash(&mut situation);
        for task in &self.tasks {
            let place = task.at.map(|at| (at.file(), at.line(), at.column()));
            (place, task.saw, task.over, can(task)).hash(&mut situation);
        }
        usual.hash(&mut situation);
        let others = all
            .into_iter()
            .filter(|&task| task != usual && !self.tasks[task].whole);
        self.choices.push(Choice {
            situation: situation.finish(),
            others: others.collect(),
        });
        let task = &mut self.tasks[next];
        if let Some(until) = task.until.take()
            && !task.ready.as_ref().is_none_or(|ready| ready())
        {
            self.now = self.now.max(until);
        }
        task.ready = None;
        task.whole = false;
        Some(next)
    }
}

/// The running thread saw this value.
pub fn saw(value: u64) {
    if let Some((computer, me)) = me() {
        computer.state.lock().unwrap().tasks[me].saw = value;
    }
}

/// How many events there are so far.
pub fn events() -> usize {
    me().map_or(0, |(computer, _)| computer.cable.count())
}

/// The running thread read a word that was written after this many events.
pub fn hears(events: usize) {
    if let Some((computer, me)) = me() {
        let task = &mut computer.state.lock().unwrap().tasks[me];
        task.heard = task.heard.max(events);
    }
}

/// The running thread puts a message into a queue.
pub fn sends() {
    if let Some((computer, me)) = me() {
        let task = &mut computer.state.lock().unwrap().tasks[me];
        task.knew = task.heard;
    }
}

/// How many events there were when the newest word was written that the running thread had
/// read before its last message. It decided on this message with nothing newer.
pub fn knew() -> usize {
    me().map_or(0, |(computer, me)| {
        computer.state.lock().unwrap().tasks[me].knew
    })
}

/// A step that another thread can see.
#[track_caller]
pub fn point() {
    if let Some((computer, me)) = me() {
        computer.point(me, None, None, false);
    }
}

/// The same, and another thread comes first if one can run.
#[track_caller]
pub fn give_way() {
    if let Some((computer, me)) = me() {
        computer.point(me, None, None, true);
    }
}

/// The story begins: what came before is the same in each run.
pub fn begin() {
    if let Some((computer, _)) = me() {
        let events = computer.cable.seen().len();
        let mut state = computer.state.lock().unwrap();
        state.begin = (state.choices.len(), events);
    }
}

/// The cable of this run.
pub fn cable() -> Cable {
    me().expect("a thread of a run").0.cable.clone()
}

pub fn now() -> Duration {
    me().map_or(Duration::ZERO, |(computer, _)| {
        computer.state.lock().unwrap().now
    })
}

/// A thread sleeps at least this long: a system may always wake it late. The output thread
/// looks every 200 us for a frame that is due, and most of these looks see nothing new.
const NAP: Duration = Duration::from_millis(5);

/// No healthy wait of the product takes this long. A longer limit is there for what hangs, so
/// no switch ends it early: that would stop every other thread for as long.
const HEALTHY: Duration = Duration::from_secs(1);

/// The running thread works for this time.
pub fn spend(time: Duration) {
    if let Some((computer, _)) = me() {
        computer.state.lock().unwrap().now += time;
    }
}

/// Waits until `ready`, at most `limit`.
#[track_caller]
pub fn wait(ready: impl Fn() -> bool + Send + 'static, limit: Option<Duration>) {
    if let Some((computer, me)) = me() {
        let until = limit.map(|limit| now().saturating_add(limit.max(NAP)));
        if limit.is_some_and(|limit| limit >= HEALTHY) {
            computer.state.lock().unwrap().tasks[me].whole = true;
        }
        let ready: Ready = aside(|| Box::new(ready) as _);
        computer.point(me, Some(ready), until, false);
    }
}

/// Starts a thread of the product or of the test.
#[track_caller]
pub fn start(name: String, run: impl FnOnce() + Send + 'static) {
    let from = Location::caller();
    let (computer, _) = me().unwrap_or_else(|| panic!("{from}: a thread outside of a run"));
    computer.start(name, run);
}
