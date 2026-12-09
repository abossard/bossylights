//! From the unit tests of the tick: output health through the stepped engine.

use engine::*;
use engine_core::health::HealthSample;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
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
