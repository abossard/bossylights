//! `Analyser::push` and `Analyser::set` allocate the same for a run of the sounds and for a run 2 times as long.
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

/// All blocks of the test sounds, `passes` times. `gate_gaps` and `silence_music` close and open the gate.
/// Each 100 blocks, `set` changes the parameters: the kick bands and the gate change.
/// It gives the count of blocks, of blocks with the gate closed, of sets and of allocations.
fn run(sounds: &[Vec<[f32; audio::HOP]>], passes: usize) -> (usize, usize, usize, usize) {
    let mut analyser = Analyser::new(Parameters::default());
    let mut changed = Parameters::default();
    changed.kick.max_hz = 40.0;
    changed.gate_db = -60.0;
    let (mut blocks, mut closed, mut sets) = (0, 0, 0);
    let before = ALLOCATIONS.load(Ordering::Relaxed);
    for _ in 0..passes {
        for hop in sounds.iter().flatten() {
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
    (blocks, closed, sets, allocations)
}

/// A run of the test sounds and a run 2 times as long give the same count of allocations.
#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn a_longer_run_allocates_as_often_as_a_short_run() {
    let sounds = sounds::IDS.map(|id| sounds::blocks(&sounds::samples(id)));
    let before = ALLOCATIONS.load(Ordering::Relaxed);
    let (blocks, closed, sets, allocations) = run(&sounds, 1);
    let (blocks_twice, closed_twice, sets_twice, allocations_twice) = run(&sounds, 2);
    println!(
        "{blocks} blocks, {closed} with the gate closed, {sets} sets: {allocations} allocations; \
         2 times: {blocks_twice} blocks, {closed_twice} with the gate closed, {sets_twice} sets: {allocations_twice} allocations"
    );
    assert_eq!(blocks_twice, 2 * blocks);
    assert_eq!(allocations_twice, allocations);
    assert!(closed > 0, "the gate closes in some blocks");
    assert!(
        before > 0,
        "the allocator counts: `Analyser::new` and the sounds allocate"
    );
}
