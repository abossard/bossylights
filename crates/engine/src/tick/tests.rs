use super::*;
#[cfg(feature = "test-support")]
use std::time::Instant;

#[cfg(feature = "test-support")]
#[expect(
    clippy::unwrap_used,
    reason = "test inputs and stepped wakes must succeed"
)]
mod health {
    use super::*;
    use engine_core::health::HealthSample;

    // The outcome is selected by the DMX byte that actually reaches the device.
    pub(super) struct ByLevel;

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
    fn overwritten_presses_count_as_missing_once_and_reset_on_attach() {
        // Hold the frame carrying 91 while later commands overwrite its prefix.
        struct Hold(Arc<AtomicBool>);
        impl Device for Hold {
            fn take(&mut self, frame: &[u8]) -> Outcome {
                if frame.first() == Some(&91) {
                    let started = Instant::now();
                    while !self.0.load(Ordering::Acquire) {
                        if started.elapsed() > Duration::from_secs(10) {
                            return Outcome::Failed;
                        }
                        thread::yield_now();
                    }
                }
                Outcome::Accepted
            }
        }
        let mut desk = Desk::new();
        let start = desk.start;
        let rate = Rate::Sixty;
        let release = Arc::new(AtomicBool::new(false));
        desk.sender
            .attach(
                1.try_into().unwrap(),
                Box::new(Hold(Arc::clone(&release))),
                RunNumbers { first: 1, count: 1 }
                    .check(Universes::ONE)
                    .unwrap(),
                rate,
            )
            .unwrap();
        desk.frames(start, 1);
        desk.press(91);
        let held = start + rate.period();
        desk.wakes.wake_at(held).unwrap();
        for press in 1..=CARRY + 3 {
            desk.press(42);
            if press % QUEUE == 0 {
                desk.wakes.wake_at(held).unwrap();
            }
        }
        desk.wakes.wake_at(held).unwrap();
        release.store(true, Ordering::Release);
        desk.frames(held, 1);
        let early = desk.sample(held, 1);
        assert_eq!(early.press_missing, 1, "only 91 was in the accepted frame");
        assert_eq!(early.press.iter().sum::<u64>(), 0, "the attach is no press");
        let at = held + rate.period();
        desk.frames(at, 1);
        let next = at + rate.period();
        desk.frames(next, 1); // the same prefix a second time
        let sample = desk.sample(next, 1);
        assert_eq!(sample.press_missing, 4);
        assert_eq!(
            sample.press.get(bucket::<LATENCY_BUCKETS>(at - held)),
            Some(&(CARRY as u64))
        );
        assert_eq!(sample.press_under_target, CARRY as u64);
        desk.sender
            .send(Command::RemoveOutput {
                output: 1.try_into().unwrap(),
            })
            .unwrap();
        desk.attach(1, rate);
        let replacement = desk.sample(next, 1);
        assert_eq!(replacement.generation, 2, "only attaches advance the slot");
        assert_eq!(replacement.press_missing, 0);
        assert_eq!(replacement.press_worst, Duration::ZERO);
    }

    #[test]
    fn an_in_flight_frame_counts_only_its_partially_retained_prefix() {
        struct Hold(Arc<AtomicBool>);

        impl Device for Hold {
            fn take(&mut self, frame: &[u8]) -> Outcome {
                if frame.first() == Some(&91) {
                    let started = Instant::now();
                    while !self.0.load(Ordering::Acquire) {
                        if started.elapsed() > Duration::from_secs(10) {
                            return Outcome::Failed;
                        }
                        thread::yield_now();
                    }
                }
                Outcome::Accepted
            }
        }

        let mut desk = Desk::new();
        let start = desk.start;
        let rate = Rate::Sixty;
        let release = Arc::new(AtomicBool::new(false));
        desk.sender
            .attach(
                1.try_into().unwrap(),
                Box::new(Hold(Arc::clone(&release))),
                RunNumbers { first: 1, count: 1 }
                    .check(Universes::ONE)
                    .unwrap(),
                rate,
            )
            .unwrap();
        desk.frames(start, 1);

        let held = start + rate.period();
        for (level, milliseconds) in [(11, 6), (22, 4), (33, 2), (91, 0)] {
            desk.wakes
                .set_time(held - Duration::from_millis(milliseconds));
            desk.press(level);
        }
        desk.wakes.wake_at(held).unwrap();
        // The ring now has two stamps from the held frame and CARRY - 2
        // from commands that were applied after that frame.
        for press in 1..=CARRY - 2 {
            desk.press(42);
            if press % QUEUE == 0 {
                desk.wakes.wake_at(held).unwrap();
            }
        }
        desk.wakes.wake_at(held).unwrap();
        release.store(true, Ordering::Release);
        desk.frames(held, 1);

        let sample = desk.sample(held, 1);
        let mut expected = [0; LATENCY_BUCKETS];
        for milliseconds in [0, 2] {
            *expected
                .get_mut(bucket::<LATENCY_BUCKETS>(Duration::from_millis(
                    milliseconds,
                )))
                .unwrap() += 1;
        }
        assert_eq!(sample.press_missing, 2);
        assert_eq!(sample.press, expected);
        assert_eq!(sample.press_worst, Duration::from_millis(2));
        assert_eq!(sample.press_under_target, 2);
    }
}

#[cfg(feature = "test-support")]
#[test]
#[expect(
    clippy::unwrap_used,
    reason = "a missing frame or command fails this test"
)]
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

    let slot = engine_slot::take().unwrap();
    let (clock, trace, wakes) = wake::stepped();
    let (writer, mut timings) = timing::TimingWriter::new(clock.clone());
    let (mut engine, mut sender) = Engine::start_on(
        slot,
        Universes::ONE,
        Box::new(outputs::open),
        clock,
        trace,
        Some(writer),
    )
    .unwrap();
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
            .unwrap()
    };

    let admitted = first + Duration::from_millis(3);
    wakes.set_time(admitted);
    send(&mut sender, 91);
    assert_eq!(wakes.cut().unwrap(), due);
    let after_cut = due + Duration::from_millis(1);
    wakes.set_time(after_cut);
    send(&mut sender, 17);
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
    let mut health = engine_core::health::HealthSample::new(poll, 0, Status::NotFound);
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
    assert_eq!(commands, [(1, first), (2, admitted), (3, after_cut)]);
    assert_eq!(
        due_frames,
        [(output, first, 1), (output, due, 2), (output, poll, 3)]
    );
    assert_eq!(
        finished,
        [
            (output, first, first, Outcome::Accepted),
            (output, due, handed, Outcome::Accepted),
        ]
    );
}

/// C7: the life flag stops sends before the front stops each lane (T13).
#[cfg(feature = "test-support")]
#[test]
#[expect(
    clippy::unwrap_used,
    reason = "the stepped engine and its devices must start"
)]
fn a_queued_reroute_can_reach_its_cutoff_after_sends_stop() {
    struct Sink;
    impl Device for Sink {
        fn take(&mut self, _: &[u8]) -> Outcome {
            Outcome::Accepted
        }
    }
    let (mut engine, mut sender, mut wakes) =
        Engine::start_stepped(Universes::new(2).unwrap(), Box::new(|_| Ok(Box::new(Sink))))
            .unwrap();
    wakes.hold().unwrap();
    let output = OutputNumber::from_slot(0).unwrap();
    let set = |first| Command::SetOutput {
        output,
        kind: engine_core::TEST_STREAM_KIND,
        universes: RunNumbers { first, count: 1 },
        rate: Some(Rate::Sixty),
    };
    sender.send(set(1)).unwrap();
    wakes.wake().unwrap();
    let begun = sender.begin(set(2), &[]).unwrap();
    let opening = if let Begun::Opening(opening) = begun {
        Some(opening)
    } else {
        None
    }
    .unwrap();
    wakes.wake().unwrap();
    let handoff = sender.publish_output(opening.open()).unwrap().unwrap();
    wakes.events();

    // Pause stop_outputs between its two steps, without waiting for that race.
    engine.shared.life.apply(LifeEvent::StopOutputs);
    wakes.wake().unwrap();
    assert!(
        wakes
            .events()
            .iter()
            .all(|event| !matches!(event, Event::Handed { .. }))
    );
    assert!(!handoff.wait(), "stop cancels the handoff");
    engine.shared.life.apply(LifeEvent::Drop);
    let ticker = engine.tick.take().unwrap().join().unwrap();
    assert!(
        ticker
            .switching
            .get(output.slot())
            .is_some_and(Option::is_some),
        "the queued switch reached T6 before the lane stopped"
    );
}
