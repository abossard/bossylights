//! From the unit tests of the tick: output health through the stepped engine.

use engine::*;
use engine_core::health::HealthSample;
use engine_core::{LATENCY_BUCKETS, bucket};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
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

/// The scorecard of the benchmark: the timing stream stamps the admission of each command
/// and the device handoff of each frame, and the press health measures the time between.
#[test]
fn scorecard_stamps_the_admission_and_the_device_handoff() {
    struct Gated {
        // Each frame carries a different first byte. Hold its take until
        // the driver permits it to finish, including during a later wake.
        byte: Arc<AtomicU64>,
        permits: Arc<AtomicU64>,
        calls: u64,
    }
    impl Device for Gated {
        fn take(&mut self, frame: &[u8]) -> Outcome {
            self.calls += 1;
            let level = frame.first().copied().unwrap();
            self.byte.store(u64::from(level), Ordering::Release);
            let started = Instant::now();
            while self.permits.load(Ordering::Acquire) < self.calls {
                if started.elapsed() > Duration::from_secs(10) {
                    return Outcome::Failed;
                }
                thread::yield_now();
            }
            Outcome::Accepted
        }
    }

    let (mut engine, mut sender, wakes, mut timings) =
        Engine::start_stepped_measured(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let byte = Arc::new(AtomicU64::new(u64::MAX));
    let permits = Arc::new(AtomicU64::new(0));
    let heard = |value| {
        let started = Instant::now();
        while byte.load(Ordering::Acquire) != value {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "device never saw {value}"
            );
            thread::yield_now();
        }
    };
    let device = Gated {
        byte: byte.clone(),
        permits: permits.clone(),
        calls: 0,
    };
    let output = OutputNumber::try_from(1).unwrap();
    let run = RunNumbers { first: 1, count: 1 }
        .check(Universes::ONE)
        .unwrap();
    let rate = Rate::Sixty;
    let first = timings.now() + Duration::from_secs(1);
    wakes.set_time(first);
    sender.attach(output, Box::new(device), run, rate).unwrap();
    let attached = sender.sent();
    wakes.wake_at(first).unwrap();
    heard(0);
    let due = first + rate.period();
    let send = |sender: &mut Sender, value| {
        sender
            .send(Command::SetChannel {
                channel: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
                value,
            })
            .unwrap();
        sender.sent()
    };

    let admitted = first + Duration::from_millis(3);
    wakes.set_time(admitted);
    let pressed = send(&mut sender, 91);
    assert_eq!(wakes.cut().unwrap(), due);
    let after_cut = due + Duration::from_millis(1);
    wakes.set_time(after_cut);
    let late = send(&mut sender, 17);
    wakes.finish().unwrap();

    // Frame two waits behind the first device call. Its own device
    // handoff, completion and the next tick poll each have a distinct stamp.
    let handed = due + Duration::from_millis(5);
    wakes.set_time(handed);
    permits.store(1, Ordering::Release);
    heard(91);
    wakes.set_time(due + Duration::from_millis(8));
    permits.store(u64::MAX, Ordering::Release);
    let poll = due + rate.period();
    wakes.wake_at(poll).unwrap();
    heard(17); // frame two's result has been returned before this take
    engine.latest();
    wakes.wake_at(poll).unwrap();
    let mut health = HealthSample::new(poll, 0, Status::NotFound);
    assert!(engine.latest().health_sample(output, &mut health));
    let latency = handed - admitted;
    assert_eq!(
        health.press.get(bucket::<LATENCY_BUCKETS>(latency)),
        Some(&1)
    );
    assert_eq!(health.press_worst, latency);

    let (mut commands, mut due_frames, mut finished) = (vec![], vec![], vec![]);
    while let Some(event) = timings.pop().unwrap() {
        match event {
            Timing::Applied { number, at } => commands.push((number, at)),
            Timing::Due {
                output,
                due,
                applied,
            } => due_frames.push((output, due, applied)),
            Timing::Finished {
                output,
                due,
                at,
                outcome,
            } if due < poll => {
                finished.push((output, due, at, outcome));
            }
            Timing::Finished { .. } => {}
        }
    }
    assert_eq!(
        commands,
        [(attached, first), (pressed, admitted), (late, after_cut)]
    );
    assert_eq!(
        due_frames,
        [
            (output, first, attached),
            (output, due, pressed),
            (output, poll, late)
        ]
    );
    assert_eq!(
        finished,
        [
            (output, first, first, Outcome::Accepted),
            (output, due, handed, Outcome::Accepted),
        ]
    );
}
