use super::*;
#[cfg(feature = "test-support")]
use std::time::Instant;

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
