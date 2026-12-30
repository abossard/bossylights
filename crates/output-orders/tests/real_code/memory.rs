//! The memory of the tick thread. What it needs is made before, on other threads, and freed there
//! after it: so it allocates and frees nothing while it runs.

use real::alloc::{GlobalAlloc, Layout, System};
use real::backtrace::Backtrace;
use real::cell::{Cell, RefCell};

thread_local! {
    static WATCHED: Cell<bool> = const { Cell::new(false) };
    /// Where the watched thread first asked for memory or gave it back.
    static FIRST: RefCell<Option<Backtrace>> = const { RefCell::new(None) };
}

/// Runs the product code of the tick thread.
pub fn watch<T>(run: impl FnOnce() -> T) -> T {
    WATCHED.set(true);
    let value = run();
    WATCHED.set(false);
    if let Some(at) = FIRST.take() {
        panic!("the tick thread allocates memory or frees it:\n{at}");
    }
    value
}

/// Runs code of the test on a thread that can be watched.
pub fn aside<T>(run: impl FnOnce() -> T) -> T {
    let watched = WATCHED.replace(false);
    let value = run();
    WATCHED.set(watched);
    value
}

fn uses() {
    if WATCHED.get() && FIRST.with_borrow(Option::is_none) {
        aside(|| FIRST.set(Some(Backtrace::force_capture())));
    }
}

struct Watching;

// SAFETY: each method gives its arguments to the allocator of the system with no change,
// and gives back what that allocator gives. So it keeps the contract of `GlobalAlloc`.
#[expect(
    unsafe_code,
    reason = "a test of allocations needs its own allocator, and the trait of an allocator is unsafe"
)]
unsafe impl GlobalAlloc for Watching {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        uses();
        // SAFETY: the caller keeps the contract of `alloc` for `layout`.
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        uses();
        // SAFETY: the caller got `pointer` from `alloc` with `layout`, which came from `System`.
        unsafe { System.dealloc(pointer, layout) }
    }
}

#[global_allocator]
static ALLOCATOR: Watching = Watching;
