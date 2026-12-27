//! The rigs and the bursts of the benchmark `send_to_frame`, on the engine.

#[path = "../examples/shared/burst.rs"]
mod burst;
#[path = "../examples/shared/rig.rs"]
mod rig;
mod test_text;
mod test_waits;

use burst::{burst_schedule, fill};
use engine::{Engine, Sender};
use engine_core::{
    Command, Outcome, OutputNumber, Press, Rate, Refusal, RunNumbers, Target, Universes,
};
use outputs::Device;
use rig::{RED, Workload, colour, prepare, pulse, send};
use std::time::Duration;
use test_text::{test_names, text_of, words};

/// Takes every frame and sends it nowhere.
struct Nowhere;

impl Device for Nowhere {
    fn take(&mut self, _frame: &[u8]) -> Outcome {
        Outcome::Accepted
    }
}

/// Every universe streamed by each of all 16 outputs: the biggest show admitted.
fn stream(sender: &mut Sender, universes: Universes) {
    let run = RunNumbers {
        first: 1,
        count: universes.count(),
    }
    .check(universes)
    .unwrap();
    for output in 1..=u8::try_from(engine_core::MAX_OUTPUTS).unwrap() {
        sender
            .attach(
                OutputNumber::try_from(output).unwrap(),
                Box::new(Nowhere),
                run,
                Rate::Sixty,
            )
            .unwrap();
    }
}

#[test]
fn a_burst_at_the_limit_fills_one_wake_with_manual_sends_and_thirty_swaps() {
    let universes = Universes::new(64).unwrap();
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
    stream(&mut sender, universes);
    prepare(&mut sender, Workload::Burst).unwrap();
    let looks = sender.looks();
    let picture = engine.fresh().unwrap();
    assert_eq!(picture.active_plays().count(), 32);
    // The reserve of the programmer, a palette store and Record comes out of the work
    // limit of 65,536 (WORK-RESERVE): the roots fill only the room of the cue stacks.
    let playing = picture
        .active_plays()
        .map(|p| 2 * looks.plan(p.stack().unwrap()).unwrap().work())
        .sum::<usize>();
    assert!(playing < 65_536, "the roots book {playing} visits");
    wakes.hold().unwrap();
    // The room of one wake: as many fillers as fit in the empty queue.
    let room = fill(&mut sender).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    let bursts = burst_schedule(Duration::from_secs(5), room);
    let beats = Workload::Burst.beats();
    // The levels of the first 4 channels: the last press that wrote each one.
    let mut levels = [0; 4];
    for burst in &bursts[..2] {
        let before = sender.sent();
        let previous = sender.looks();
        let performance = burst.prepare(&sender).unwrap().admit(&mut sender).unwrap();
        let presses = burst.presses();
        assert_eq!(
            performance.manual,
            (before + 1..=before + presses.len() as u64).collect::<Vec<_>>()
        );
        assert_eq!(performance.events, presses.len() + 1);
        let next = sender.looks();
        assert_eq!(
            (3..3 + beats as u16)
                .filter(|&look| !std::sync::Arc::ptr_eq(
                    &previous.plan(look).unwrap(),
                    &next.plan(look).unwrap()
                ))
                .count(),
            beats
        );
        assert_eq!(sender.sent() - before, room as u64);
        assert_eq!(
            sender.send(Command::Blackout {
                on: true,
                press: Press::Flash
            }),
            Err(engine::Unsent::Refused(Refusal::QueueFull))
        );
        engine.latest();
        wakes.wake().unwrap();
        let applied = engine.latest();
        assert_eq!(applied.applied(), sender.sent());
        for (channel, value) in presses {
            if let Some(level) = levels.get_mut(usize::from(channel.address) - 1) {
                *level = value;
            }
        }
        assert_eq!(applied.universes()[0].0[..4], levels);
    }
}

#[test]
fn measured_rigs_patch_all_the_pixels_and_run_the_expected_roots() {
    let universes = Universes::new(64).unwrap();
    for (mode, pixels, roots) in [
        (Workload::Show, 10_000, 3),
        (Workload::Biggest, 10_922, engine_core::PLAYS),
        (Workload::Idle, 10_000, 0),
    ] {
        let case = mode.name();
        let (mut engine, mut sender) = Engine::start(universes).unwrap();
        stream(&mut sender, universes);
        prepare(&mut sender, mode).unwrap();
        let patch = sender.patch();
        assert_eq!(
            patch
                .fixtures()
                .iter()
                .map(|fixture| fixture.lights)
                .sum::<u16>(),
            pixels,
            "{case}"
        );
        assert_eq!(
            engine.fresh().unwrap().active_plays().count(),
            roots,
            "{case}"
        );
        let target = Target::Light { light: 1 };
        send(&mut sender, colour(target, RED)).unwrap();
        let shown = engine.fresh().unwrap();
        assert_eq!([1, 2, 3].map(|at| shown.sent(1, at)), [255, 0, 0], "{case}");
        send(&mut sender, Command::ReleaseColour { target }).unwrap();
        // Exercise both clients' command paths at the admitted edge.
        send(&mut sender, pulse(true)).unwrap();
        assert_eq!(
            engine.fresh().unwrap().active_plays().count(),
            roots,
            "{case}"
        );
    }
}

/// The burst test and the test of the measured rigs are the successors of the 2 unit tests
/// of the same name in the example. The burst keeps the delta rule: it gives no count of
/// queue places as a number.
#[test]
fn the_successors_of_the_unit_tests_of_the_example_are_here_and_the_burst_counts_no_queue_places() {
    const BURST: &str = "a_burst_at_the_limit_fills_one_wake_with_manual_sends_and_thirty_swaps";
    const RIGS: &str = "measured_rigs_patch_all_the_pixels_and_run_the_expected_roots";
    let source = include_str!("benchmark.rs");
    for name in [BURST, RIGS] {
        assert!(
            test_names(source).contains(&name),
            "tests/benchmark.rs has the test {name}, the successor of the unit test {name} of the example"
        );
    }
    let burst = text_of(source, BURST);
    assert!(!burst.is_empty(), "tests/benchmark.rs has the test {BURST}");
    assert_eq!(
        words(&burst).find(|word| [concat!("QUE", "UE"), "226", "227", "256"].contains(word)),
        None,
        "{BURST}, the successor of the unit test {BURST}, counts queue places"
    );
}
