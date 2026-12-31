//! `std::thread` for the product code.

use super::computer;
use super::sync::Arc;
use real::cell::RefCell;
use real::io;
use real::num::NonZero;
use real::sync::Mutex;
use real::sync::atomic::{AtomicBool, Ordering};
pub use real::thread::panicking;
use real::time::Duration;

/// The wake token of a thread: `unpark` leaves it, `park` takes it.
#[derive(Clone, Default)]
pub struct Thread(Arc<AtomicBool>);

impl Thread {
    #[track_caller]
    pub fn unpark(&self) {
        computer::point();
        self.0.store(true, Ordering::Release);
    }
}

thread_local! {
    static CURRENT: RefCell<Thread> = RefCell::default();
}

pub fn current() -> Thread {
    CURRENT.with_borrow(Clone::clone)
}

/// The computer of the test has 4 cores.
pub fn available_parallelism() -> io::Result<NonZero<usize>> {
    NonZero::new(4).ok_or_else(|| io::ErrorKind::Unsupported.into())
}

#[track_caller]
fn wait(limit: Option<Duration>) {
    let token = current().0;
    let ready = Arc::clone(&token);
    computer::wait(move || ready.load(Ordering::Acquire), limit);
    token.store(false, Ordering::Release);
}

#[track_caller]
pub fn park() {
    wait(None);
}

#[track_caller]
pub fn park_timeout(limit: Duration) {
    if !limit.is_zero() {
        wait(Some(limit));
    }
}

#[track_caller]
pub fn sleep(time: Duration) {
    if !time.is_zero() {
        computer::wait(|| false, Some(time));
    }
}

#[track_caller]
pub fn yield_now() {
    computer::give_way();
}

pub struct JoinHandle<T> {
    thread: Thread,
    over: Arc<AtomicBool>,
    result: Arc<Mutex<Option<T>>>,
}

impl<T> JoinHandle<T> {
    pub fn thread(&self) -> &Thread {
        &self.thread
    }

    #[track_caller]
    pub fn is_finished(&self) -> bool {
        computer::point();
        self.over.load(Ordering::Acquire)
    }

    #[track_caller]
    pub fn join(self) -> real::thread::Result<T> {
        let over = Arc::clone(&self.over);
        computer::wait(move || over.load(Ordering::Acquire), None);
        let result = self.result.lock().unwrap().take();
        result.ok_or_else(|| Box::new("the thread unwound") as Box<_>)
    }
}

pub fn start<T: Send + 'static>(
    name: &str,
    run: impl FnOnce() -> T + Send + 'static,
) -> JoinHandle<T> {
    let handle = JoinHandle {
        thread: Thread::default(),
        over: Arc::default(),
        result: Arc::default(),
    };
    let (thread, over, result) = (
        handle.thread.clone(),
        Arc::clone(&handle.over),
        Arc::clone(&handle.result),
    );
    computer::start(name.into(), move || {
        CURRENT.set(thread);
        let value = run();
        *result.lock().unwrap() = Some(value);
        over.store(true, Ordering::Release);
    });
    handle
}

/// Only the opening of a show and the search for devices use scoped threads, and no run has one of
/// them: one after the other.
pub struct Scope;
pub struct Scoped<T>(T);

impl Scope {
    pub fn spawn<T>(&self, run: impl FnOnce() -> T) -> Scoped<T> {
        Scoped(run())
    }
}

impl<T> Scoped<T> {
    pub fn join(self) -> real::thread::Result<T> {
        Ok(self.0)
    }
}

pub fn scope<T>(run: impl FnOnce(&Scope) -> T) -> T {
    run(&Scope)
}

#[derive(Default)]
pub struct Builder(String);

impl Builder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn name(self, name: String) -> Self {
        Self(name)
    }

    /// A thread of a run keeps the usual stack of a thread.
    pub fn stack_size(self, _: usize) -> Self {
        self
    }

    pub fn spawn_scoped<T>(self, scope: &Scope, run: impl FnOnce() -> T) -> io::Result<Scoped<T>> {
        Ok(scope.spawn(run))
    }

    pub fn spawn<T: Send + 'static>(
        self,
        run: impl FnOnce() -> T + Send + 'static,
    ) -> io::Result<JoinHandle<T>> {
        Ok(start(&self.0, run))
    }
}
