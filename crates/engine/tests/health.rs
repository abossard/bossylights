//! From the unit tests of the tick: output health through the stepped engine.

use engine::*;
use engine_core::health::{HealthSample, press_target};
use engine_core::{LATENCY_BUCKETS, LATENESS_BUCKETS, bucket};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

// The outcome is selected by the DMX byte that actually reaches the device.
struct ByLevel;

impl Device for ByLevel {
    fn take(&mut self, frame: &[u8]) -> Outcome {
        match frame.first() {
            Some(253) => Outcome::Dropped,
            Some(254) => Outcome::Failed,
            _ => Outcome::Accepted,
        }
    }
}

struct Desk {
    wakes: Wakes,
    engine: Engine,
    sender: Sender,
    start: Duration,
}

impl Desk {
    fn new() -> Self {
        Self::with_open(Universes::ONE, Box::new(outputs::open))
    }

    fn with_open(universes: Universes, open: Open) -> Self {
        let (engine, sender, wakes) = Engine::start_stepped(universes, open).unwrap();
        wakes.hold().unwrap();
        let start = wakes.wake().unwrap();
        Self {
            wakes,
            engine,
            sender,
            start,
        }
    }

    fn attach(&mut self, number: u8, rate: Rate) {
        let run = RunNumbers { first: 1, count: 1 }
            .check(Universes::ONE)
            .unwrap();
        self.sender
            .attach(number.try_into().unwrap(), Box::new(ByLevel), run, rate)
            .unwrap();
    }

    fn press(&mut self, level: u8) {
        self.sender
            .send(Command::SetChannel {
                channel: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
                value: level,
            })
            .unwrap();
    }

    // Keep the simulated time still until the tick has received every result.
    fn frames(&mut self, at: Duration, count: usize) {
        let started = Instant::now();
        let mut came = 0;
        while came < count {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "{came} of {count} frames came back"
            );
            self.wakes.wake_at(at).unwrap();
            came += self
                .wakes
                .events()
                .iter()
                .filter(|e| matches!(e, Event::Came { .. }))
                .count();
        }
        assert_eq!(came, count);
    }

    fn sample(&mut self, at: Duration, number: u8) -> HealthSample {
        self.engine.latest(); // ask for the next wake
        self.wakes.wake_at(at).unwrap();
        let mut sample = HealthSample::new(Duration::MAX, u64::MAX, Status::NotFound);
        assert!(
            self.engine
                .latest()
                .health_sample(number.try_into().unwrap(), &mut sample)
        );
        sample
    }
}

#[test]
fn an_accepted_frame_counts_just_its_prefix_on_its_output() {
    let mut desk = Desk::new();
    let start = desk.start;
    desk.attach(1, Rate::Thirty);
    desk.attach(2, Rate::Sixty);
    desk.frames(start, 2);
    let slow = desk.sample(start, 1);
    let fast = desk.sample(start, 2);

    let at = start + Rate::Sixty.period();
    let latency = Duration::from_millis(3);
    desk.wakes.set_time(at - latency);
    desk.press(91);
    desk.wakes.wake_at(at).unwrap(); // the frame carrying 91 is now in the lane
    desk.press(17); // applied before that frame's result is collected
    desk.frames(at, 1);
    for (number, mut expected, added) in [(1, slow, 0), (2, fast, 1)] {
        *expected
            .press
            .get_mut(bucket::<LATENCY_BUCKETS>(latency))
            .unwrap() += added;
        let sample = desk.sample(at, number);
        assert_eq!(sample.press, expected.press, "output {number}");
        assert_eq!(sample.press_worst, latency * added as u32);
        assert_eq!(
            sample.press_under_target,
            expected.press_under_target + added
        );
    }
}

#[test]
fn attaching_another_output_does_not_count_as_a_press() {
    let mut desk = Desk::new();
    let rate = Rate::Sixty;
    let start = desk.start;
    desk.attach(1, rate);
    desk.frames(start, 1);
    let first = desk.sample(start, 1);
    assert_eq!(
        (first.press.iter().sum::<u64>(), first.press_under_target),
        (0, 0)
    );
    assert_eq!(
        desk.engine.latest().send_to_frame_p95(),
        Some(Duration::ZERO)
    );

    let due = start + rate.period();
    desk.wakes.set_time(due - Duration::from_millis(3));
    desk.press(91);
    desk.attach(2, rate);
    desk.frames(due, 2);

    for (output, presses) in [(1, 1), (2, 0)] {
        let sample = desk.sample(due, output);
        assert_eq!(
            (sample.press.iter().sum::<u64>(), sample.press_under_target),
            (presses, presses),
            "output {output}"
        );
    }
}

#[test]
fn removing_another_output_does_not_count_as_a_press() {
    let mut desk = Desk::new();
    let rate = Rate::Sixty;
    let start = desk.start;
    desk.attach(1, rate);
    desk.attach(2, rate);
    desk.frames(start, 2);

    let due = start + rate.period();
    desk.wakes.set_time(due - Duration::from_millis(3));
    desk.sender
        .send(Command::RemoveOutput {
            output: 2.try_into().unwrap(),
        })
        .unwrap();
    desk.frames(due, 1);
    let sample = desk.sample(due, 1);
    assert_eq!(
        (sample.press.iter().sum::<u64>(), sample.press_under_target),
        (0, 0)
    );
}

#[test]
fn attaching_another_output_is_not_a_press() {
    struct AcceptLevel(u8);
    impl Device for AcceptLevel {
        fn take(&mut self, frame: &[u8]) -> Outcome {
            if frame.first() == Some(&self.0) {
                Outcome::Accepted
            } else {
                Outcome::Failed
            }
        }
    }

    let universes = Universes::new(2).unwrap();
    let mut desk = Desk::with_open(universes, Box::new(outputs::open));
    let start = desk.start;
    let rate = Rate::Sixty;
    let attach = |desk: &mut Desk, number: u8, level| {
        let run = RunNumbers {
            first: u16::from(number),
            count: 1,
        }
        .check(universes)
        .unwrap();
        desk.sender
            .attach(
                number.try_into().unwrap(),
                Box::new(AcceptLevel(level)),
                run,
                rate,
            )
            .unwrap();
    };
    attach(&mut desk, 1, 91);
    desk.press(91);
    desk.frames(start, 1);
    let before = desk.sample(start, 1);
    assert_eq!(
        (before.press.iter().sum::<u64>(), before.press_under_target),
        (1, 1)
    );

    let due = start + rate.period();
    desk.wakes.set_time(due - Duration::from_millis(3));
    attach(&mut desk, 2, 0);
    desk.frames(due, 2);
    let running = desk.sample(due, 1);
    let new = desk.sample(due, 2);
    assert_eq!(
        (running.status, new.status),
        (Status::Running, Status::Connecting)
    );
    assert_eq!(
        (new.press.iter().sum::<u64>(), new.press_under_target),
        (0, 0)
    );
    assert_eq!(
        (
            running.press,
            running.press_worst,
            running.press_under_target
        ),
        (before.press, before.press_worst, before.press_under_target)
    );
}

#[test]
fn dropped_and_failed_frames_leave_the_press_for_the_next_acceptance() {
    let rate = Rate::Sixty;
    for (level, dropped, failed) in [(253, 1, 0), (254, 0, 1)] {
        let mut desk = Desk::new();
        let start = desk.start;
        desk.attach(1, rate);
        desk.frames(start, 1);
        let mut expected = desk.sample(start, 1).press;

        let due = start + rate.period();
        let sent = due - Duration::from_millis(3);
        desk.wakes.set_time(sent);
        desk.press(level);
        desk.frames(due, 1);
        let sample = desk.sample(due, 1);
        assert_eq!(sample.press, expected);
        assert_eq!((sample.dropped, sample.failed), (dropped, failed));
        assert_eq!(sample.frames_handed, 2, "level {level}");

        let next = due + rate.period();
        desk.wakes.set_time(next);
        desk.press(42);
        desk.frames(next, 1);
        for time in [next - sent, Duration::ZERO] {
            *expected.get_mut(bucket::<LATENCY_BUCKETS>(time)).unwrap() += 1;
        }
        let sample = desk.sample(next, 1);
        assert_eq!(sample.press, expected, "level {level}");
        assert_eq!(sample.press_worst, next - sent);
    }
}

#[test]
fn exact_press_target_and_existing_frame_counters_reach_the_snapshot() {
    for rate in [Rate::Thirty, Rate::FortyFour, Rate::Sixty] {
        let mut desk = Desk::new();
        let start = desk.start;
        desk.attach(1, rate);
        desk.frames(start, 1);
        let target = press_target(rate);
        let late = Duration::from_millis(7);
        let at = start + rate.period() + late;
        let ns = Duration::from_nanos(1);
        let mut expected = HealthSample::new(at, 1, Status::Running);
        for latency in [target + ns, target, target - ns] {
            desk.wakes.set_time(at - latency);
            desk.press(90);
            *expected
                .press
                .get_mut(bucket::<LATENCY_BUCKETS>(latency))
                .unwrap() += 1;
        }
        desk.frames(at, 1);
        // The attach is no press: only target minus one nanosecond is under it.
        expected.press_under_target = 1;
        expected.press_worst = target + ns;
        expected.frames_handed = 2;
        expected.off_beat = 1;
        expected.lateness_worst = late;
        for latency in [Duration::ZERO, late] {
            *expected
                .lateness
                .get_mut(bucket::<LATENESS_BUCKETS>(latency))
                .unwrap() += 1;
        }
        assert_eq!(desk.sample(at, 1), expected, "{rate:?}");
    }
}

#[test]
fn only_entries_into_reconnecting_count_as_outages() {
    let mut desk = Desk::new();
    let mut at = desk.start;
    let rate = Rate::Sixty;
    desk.attach(1, rate);
    for (level, status, outages) in [
        (0, Status::Connecting, 0),
        (254, Status::Reconnecting { failures: 1 }, 1),
        (254, Status::Reconnecting { failures: 2 }, 1),
        (91, Status::Running, 1),
        (254, Status::Reconnecting { failures: 1 }, 2),
        (254, Status::Reconnecting { failures: 2 }, 2),
        (91, Status::Running, 2),
    ] {
        desk.wakes.set_time(at);
        desk.press(level);
        desk.frames(at, 1);
        let sample = desk.sample(at, 1);
        assert_eq!((sample.status, sample.outages), (status, outages));
        at += rate.period();
    }
}

#[test]
fn a_returned_failure_counts_an_outage_only_in_its_own_generation() {
    #[derive(Clone, Default)]
    struct HoldFirst {
        entered: Arc<AtomicBool>,
        release: Arc<AtomicBool>,
    }

    impl Device for HoldFirst {
        fn take(&mut self, frame: &[u8]) -> Outcome {
            if frame.first() == Some(&91) {
                self.entered.store(true, Ordering::Release);
                let began = Instant::now();
                while !self.release.load(Ordering::Acquire) {
                    if began.elapsed() > Duration::from_secs(10) {
                        return Outcome::Failed;
                    }
                    thread::yield_now();
                }
            }
            ByLevel.take(frame)
        }
    }

    let rate = engine_core::TEST_KIND.default_rate();
    let set_output = |rate| Command::SetOutput {
        output: 1.try_into().unwrap(),
        kind: engine_core::TEST_KIND,
        universes: RunNumbers { first: 1, count: 1 },
        rate,
    };
    for (reconfigure, generation, outages) in [(true, 2, 0), (false, 1, 1)] {
        let gate = HoldFirst::default();
        let device = gate.clone();
        let mut desk = Desk::with_open(
            Universes::new(2).unwrap(),
            Box::new(move |_| Ok(Box::new(device.clone()))),
        );
        desk.sender.send(set_output(None)).unwrap();
        desk.press(91);
        desk.wakes.wake_at(desk.start).unwrap();
        let began = Instant::now();
        while !gate.entered.load(Ordering::Acquire) {
            assert!(began.elapsed() < Duration::from_secs(10), "first frame");
            thread::yield_now();
        }

        // Queue the failure behind the held acceptance. Both return in order
        // after the optional reconfigure: NotFound -> Connecting -> Reconnecting.
        let due = desk.start + rate.period();
        desk.press(254);
        desk.wakes.wake_at(due).unwrap();
        if reconfigure {
            desk.sender.send(set_output(Some(rate))).unwrap();
        }
        let before = desk.sample(due, 1);
        assert_eq!(
            (before.generation, before.status),
            (generation, Status::NotFound)
        );
        gate.release.store(true, Ordering::Release);
        desk.frames(due, 2);
        let sample = desk.sample(due, 1);
        assert_eq!(
            (sample.status, sample.failed, sample.outages),
            (Status::Reconnecting { failures: 1 }, 1, outages),
            "generation {generation}"
        );
    }
}

#[test]
fn same_device_reconfigure_preserves_existing_return_accounting() {
    let number = OutputNumber::try_from(1).unwrap();
    let rate = engine_core::TEST_KIND.default_rate();
    let set_output = |rate| Command::SetOutput {
        output: number,
        kind: engine_core::TEST_KIND,
        universes: RunNumbers { first: 1, count: 1 },
        rate,
    };
    let mut samples = Vec::new();
    let mut expected = Vec::new();
    for (level, outcome, status, counts) in [
        (91, Outcome::Accepted, Status::Connecting, (1, 0, 0)),
        (253, Outcome::Dropped, Status::NotFound, (0, 1, 0)),
        (254, Outcome::Failed, Status::NotFound, (0, 0, 1)),
    ] {
        let (mut engine, mut sender, mut wakes) = Engine::start_stepped(
            Universes::new(2).unwrap(),
            Box::new(|_| Ok(Box::new(ByLevel))),
        )
        .unwrap();
        wakes.hold().unwrap();
        let start = wakes.wake().unwrap();
        sender.send(set_output(None)).unwrap();

        let wait_for_return = |engine: &mut Engine, wakes: &mut Wakes, at, due, outcome| {
            let began = Instant::now();
            loop {
                engine.latest();
                wakes.wake_at(at).unwrap();
                if wakes.events().contains(&Event::Came {
                    output: number,
                    outcome,
                    due,
                }) {
                    break;
                }
                assert!(began.elapsed() < Duration::from_secs(10), "frame {due:?}");
            }
        };
        wait_for_return(&mut engine, &mut wakes, start, start, Outcome::Accepted);
        sender
            .send(Command::SetChannel {
                channel: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
                value: level,
            })
            .unwrap();
        let due = start + rate.period();
        let late = Duration::from_millis(4);
        let at = due + late;
        wakes.wake_at(at).unwrap();
        sender.send(set_output(Some(rate))).unwrap(); // keeps the lane: a new generation

        wait_for_return(&mut engine, &mut wakes, at, due, outcome);
        let snapshot = engine.latest();
        let output = snapshot.output(number);
        assert!(output.is_some(), "output {number:?} is attached");
        let Some(output) = output else {
            return;
        };
        assert_eq!(
            output.universes,
            RunNumbers { first: 1, count: 1 }
                .check(Universes::new(2).unwrap())
                .unwrap()
        );
        let counters = output.counters;
        samples.push((
            level,
            output.connection(),
            (counters.accepted, counters.dropped, counters.failed),
            snapshot.lateness(number).map(|lateness| lateness.worst),
        ));
        expected.push((level, status, counts, Some(late)));
    }
    assert_eq!(samples, expected);
}

#[test]
fn a_frame_returned_after_a_kept_output_adds_no_press_or_outage() {
    let rate = engine_core::TEST_KIND.default_rate();
    // The same kind on the same run: the output keeps its lane.
    let set_output = Command::SetOutput {
        output: 1.try_into().unwrap(),
        kind: engine_core::TEST_KIND,
        universes: RunNumbers { first: 1, count: 1 },
        rate: None,
    };
    for (old_level, status, failures) in [(91, Status::Connecting, 0), (254, Status::NotFound, 1)] {
        let mut desk = Desk::with_open(Universes::ONE, Box::new(|_| Ok(Box::new(ByLevel))));
        let start = desk.start;
        desk.sender.send(set_output).unwrap();
        desk.frames(start, 1);
        desk.press(254);
        let failed = start + rate.period();
        desk.frames(failed, 1); // an outage in the old generation
        desk.press(old_level);
        let old = failed + rate.period();
        desk.wakes.wake_at(old).unwrap(); // still in flight, or waiting in the return queue
        desk.press(42); // after the old frame's prefix, before the output is kept
        desk.sender.send(set_output).unwrap();
        desk.press(7); // the new generation's first press
        desk.frames(old, 1);
        let sample = desk.sample(old, 1);
        assert_eq!(sample.generation, 2);
        // Status, counters and lateness take the old frame as before.
        assert_eq!(sample.status, status);
        assert_eq!(
            (sample.lateness.iter().sum::<u64>(), sample.failed),
            (1, failures)
        );
        assert_eq!(sample.press.iter().sum::<u64>(), 0);
        assert_eq!(sample.press_worst, Duration::ZERO);
        assert_eq!(
            (
                sample.press_under_target,
                sample.press_missing,
                sample.outages
            ),
            (0, 0, 0)
        );

        let next = old + rate.period();
        desk.frames(next, 1);
        let sample = desk.sample(next, 1);
        assert_eq!(
            sample.press.iter().sum::<u64>(),
            1,
            "only the press after it"
        );
        assert_eq!(sample.press_worst, rate.period());
        assert_eq!(sample.press_under_target, 1);
    }
}

#[test]
fn presses_are_counted_after_every_due_hand_over() {
    // Counts the frames its device took.
    struct Took(Arc<AtomicUsize>);
    impl Device for Took {
        fn take(&mut self, _: &[u8]) -> Outcome {
            self.0.fetch_add(1, Ordering::Release);
            Outcome::Accepted
        }
    }
    let mut desk = Desk::new();
    let rate = Rate::Sixty;
    let took = Arc::new(AtomicUsize::new(0));
    for number in [1, 2] {
        desk.sender
            .attach(
                number.try_into().unwrap(),
                Box::new(Took(Arc::clone(&took))),
                RunNumbers { first: 1, count: 1 }
                    .check(Universes::ONE)
                    .unwrap(),
                rate,
            )
            .unwrap();
    }
    let mut at = desk.start;
    let mut counted = 0;
    for frame in 0..20 {
        // Send and take at the same stepped time: every press goes in bucket zero.
        desk.wakes.set_time(at);
        desk.press(91);
        desk.engine.latest(); // request the snapshot at the end of this wake
        desk.wakes.wake_at(at).unwrap();
        let picture = desk.engine.latest();
        let mut presses = 0;
        for number in [1, 2] {
            let output = OutputNumber::try_from(number).unwrap();
            let mut sample = HealthSample::new(at, 0, Status::NotFound);
            assert!(picture.health_sample(output, &mut sample));
            assert_eq!(sample.frames_handed, frame as u64 + 1);
            presses += sample.press.iter().sum::<u64>();
        }
        let events = desk.wakes.events();
        if presses > counted {
            let handed = events
                .iter()
                .rposition(|e| matches!(e, Event::Handed { .. }))
                .unwrap();
            let first_count = events
                .iter()
                .position(|e| matches!(e, Event::Counted { .. }))
                .unwrap();
            assert!(handed < first_count, "frame {frame}: {events:?}");
        }
        counted = presses;
        // Both devices take this wake's frames, returned to the next wake.
        let started = Instant::now();
        while took.load(Ordering::Acquire) < 2 * (frame + 1) {
            assert!(started.elapsed() < Duration::from_secs(10), "frame {frame}");
            thread::yield_now();
        }
        at += rate.period();
    }
    assert!(counted > 0, "no wake counted a press");
}
