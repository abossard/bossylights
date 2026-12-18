//! `Analyser::push` and `Analyser::set` allocate nothing.
//!
//! The test has its own allocator, which counts each allocation of the process. It is the
//! only test of this file, so no other test allocates while it counts.

#[allow(dead_code, reason = "this test uses only a part of the sounds")]
mod sounds;

use audio::{Analyser, Parameters};
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering};

static ALLOCATIONS: AtomicUsize = AtomicUsize::new(0);

struct Counting;

// SAFETY: each method gives its arguments to the allocator of the system with no change,
// and gives back what that allocator gives. So it keeps the contract of `GlobalAlloc`.
#[expect(
    unsafe_code,
    reason = "a test of allocations needs its own allocator, and the trait of an allocator is unsafe"
)]
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCATIONS.fetch_add(1, Ordering::Relaxed);
        // SAFETY: the caller keeps the contract of `alloc` for `layout`.
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        // SAFETY: the caller got `pointer` from `alloc` with `layout`, which came from `System`.
        unsafe { System.dealloc(pointer, layout) }
    }

    unsafe fn realloc(&self, pointer: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        ALLOCATIONS.fetch_add(1, Ordering::Relaxed);
        // SAFETY: the caller got `pointer` from `alloc` with `layout`, which came from `System`.
        unsafe { System.realloc(pointer, layout, size) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

/// All blocks of the test sounds. `gate_gaps` and `silence_music` close and open the gate.
/// Each 100 blocks, `set` changes the parameters: the kick bands and the gate change.
#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn a_push_and_a_set_allocate_nothing() {
    let sounds = sounds::IDS.map(|id| sounds::blocks(&sounds::samples(id)));
    let mut analyser = Analyser::new(Parameters::default());
    let mut changed = Parameters::default();
    changed.kick.max_hz = 40.0;
    changed.gate_db = -60.0;
    let (mut blocks, mut closed, mut sets) = (0, 0, 0);
    let before = ALLOCATIONS.load(Ordering::Relaxed);
    for sound in &sounds {
        for hop in sound {
            if blocks % 100 == 50 {
                let parameters = if sets % 2 == 0 {
                    changed
                } else {
                    Parameters::default()
                };
                std::hint::black_box(analyser.set(parameters));
                sets += 1;
            }
            closed += usize::from(!std::hint::black_box(analyser.push(hop)).gate_open);
            blocks += 1;
        }
    }
    let allocations = ALLOCATIONS.load(Ordering::Relaxed) - before;
    println!(
        "{blocks} blocks, {closed} with the gate closed, {sets} sets: {allocations} allocations"
    );
    assert_eq!(allocations, 0);
    assert!(closed > 0, "the gate closes in some blocks");
    assert!(
        before > 0,
        "the allocator counts: `Analyser::new` and the sounds allocate"
    );
}
