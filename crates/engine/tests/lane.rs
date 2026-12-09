//! From the unit tests of the output lanes: what a reroute does with the old device and
//! the new one, through the engine. Expected values from the `Device` docs (`outputs`)
//! and output-cutover.md, "Lane recovery".

mod mock;

use engine::*;
use engine_core::health::HealthSample;
use engine_core::{TEST_KIND, TEST_STREAM_KIND};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

#[expect(
    clippy::disallowed_types,
    reason = "a test log, written by the output threads and the opener"
)]
type Log = Arc<std::sync::Mutex<Vec<String>>>;

/// Writes each take, with the first channel it took, and its terminate to one log.
struct Logged {
    name: &'static str,
    log: Log,
}

impl Device for Logged {
    fn take(&mut self, frame: &[u8]) -> Outcome {
        let first = frame.first().copied().unwrap_or_default();
        let entry = format!("take {} {first}", self.name);
        self.log.lock().unwrap().push(entry);
        Outcome::Accepted
    }

    fn terminate(&mut self) {
        let entry = format!("terminate {}", self.name);
        self.log.lock().unwrap().push(entry);
    }
}

/// The log, each run of equal entries as one.
fn runs(log: &Log) -> Vec<String> {
    let mut runs = log.lock().unwrap().clone();
    runs.dedup();
    runs
}

fn output(number: u8) -> OutputNumber {
    OutputNumber::try_from(number).unwrap()
}

/// The first channel of `universe`.
fn first_channel(universe: u16, value: u8) -> Command {
    Command::SetChannel {
        channel: ChannelNumbers {
            universe,
            address: 1,
        },
        value,
    }
}

/// Output 1 as `kind` on the one universe `first`.
fn set_output(kind: OutputKind, first: u16) -> Command {
    Command::SetOutput {
        output: output(1),
        kind,
        universes: RunNumbers { first, count: 1 },
        rate: None,
    }
}

fn run(first: u16) -> Run {
    RunNumbers { first, count: 1 }
        .check(Universes::new(2).unwrap())
        .unwrap()
}

/// Opens `first` on the first call, then a `Logged` device named "new" on each call.
fn opener(first: Box<dyn Device>, log: &Log, opens: &Arc<AtomicUsize>) -> Open {
    let (log, opens) = (Arc::clone(log), Arc::clone(opens));
    let mut first = Some(first);
    Box::new(move |_| {
        opens.fetch_add(1, Ordering::AcqRel);
        Ok(first.take().unwrap_or_else(|| {
            Box::new(Logged {
                name: "new",
                log: Arc::clone(&log),
            })
        }))
    })
}

#[derive(Clone, Copy, Debug)]
enum Reroute {
    /// `SetOutput` of the same kind on another run: the device is kept.
    SameKind,
    /// A test device attached in place of the old one.
    Attach,
    /// `SetOutput` of another kind: a new device.
    OtherKind,
}

#[test]
fn only_a_reroute_to_another_kind_terminates_the_old_device_before_the_new_one_sends() {
    use Reroute::{Attach, OtherKind, SameKind};
    // Universe 1 sends 11 and universe 2 sends 22: a take shows the run of its frame.
    for (reroute, opens, expected) in [
        (SameKind, 1, &["take old 11", "take old 22"][..]),
        (Attach, 0, &["take old 11", "take new 22"]),
        (
            OtherKind,
            2,
            &["take old 11", "terminate old", "take new 22"],
        ),
    ] {
        let log = Log::default();
        let opened = Arc::new(AtomicUsize::new(0));
        let logged = |name| {
            Box::new(Logged {
                name,
                log: Arc::clone(&log),
            })
        };
        let open = opener(logged("old"), &log, &opened);
        let (_engine, mut sender) = Engine::start_with(Universes::new(2).unwrap(), open).unwrap();
        sender.send(first_channel(1, 11)).unwrap();
        sender.send(first_channel(2, 22)).unwrap();
        match reroute {
            Attach => sender
                .attach(output(1), logged("old"), run(1), Rate::Sixty)
                .unwrap(),
            SameKind | OtherKind => sender.send(set_output(TEST_KIND, 1)).unwrap(),
        }
        mock::wait_until("the old device took no frame", || {
            runs(&log).contains(&"take old 11".to_owned())
        });
        match reroute {
            SameKind => sender.send(set_output(TEST_KIND, 2)).unwrap(),
            Attach => sender
                .attach(output(1), logged("new"), run(2), Rate::Sixty)
                .unwrap(),
            OtherKind => sender.send(set_output(TEST_STREAM_KIND, 2)).unwrap(),
        }
        let last = expected.last().unwrap().to_string();
        mock::wait_until("the reroute sent no frame", || runs(&log).contains(&last));
        // Two more takes: a terminate that comes late shows.
        let taken = log.lock().unwrap().len();
        mock::wait_until("no more frames", || log.lock().unwrap().len() >= taken + 2);
        let runs: Vec<String> = runs(&log)
            .into_iter()
            .filter(|entry| !entry.ends_with(" 0"))
            .collect();
        assert_eq!(runs, expected, "{reroute:?}");
        assert_eq!(opened.load(Ordering::Acquire), opens, "{reroute:?}");
    }
}

/// Takes every frame, counts them, and unwinds in `terminate`, which it counts too.
struct EndsInPanic {
    frames: Arc<AtomicUsize>,
    ends: Arc<AtomicUsize>,
}

impl Device for EndsInPanic {
    fn take(&mut self, _: &[u8]) -> Outcome {
        self.frames.fetch_add(1, Ordering::AcqRel);
        Outcome::Accepted
    }

    #[expect(clippy::panic, reason = "this device unwinds in terminate")]
    fn terminate(&mut self) {
        self.ends.fetch_add(1, Ordering::AcqRel);
        panic!("terminate unwinds");
    }
}

#[test]
fn a_device_that_unwinds_in_terminate_leaves_the_engine_sending() {
    // Where terminate runs: the output is removed, or rerouted to another kind.
    for removed in [true, false] {
        let log = Log::default();
        let (frames, ends) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
        let device = Box::new(EndsInPanic {
            frames: Arc::clone(&frames),
            ends: Arc::clone(&ends),
        });
        let open = opener(device, &log, &Arc::default());
        let universes = Universes::new(2).unwrap();
        let (_engine, mut sender) = Engine::start_with(universes, open).unwrap();
        let other = RunNumbers { first: 2, count: 1 };
        let heard = mock::attach(&mut sender, universes, 2, other, Rate::Sixty);
        sender.send(set_output(TEST_KIND, 1)).unwrap();
        mock::wait_until("output 1 took no frame", || {
            frames.load(Ordering::Acquire) > 0
        });
        let change = if removed {
            Command::RemoveOutput { output: output(1) }
        } else {
            set_output(TEST_STREAM_KIND, 1)
        };
        sender.send(change).unwrap();
        mock::wait_until("terminate never ran", || ends.load(Ordering::Acquire) > 0);
        heard.two_more_frames();
        if !removed {
            mock::wait_until("the new device took no frame", || {
                !log.lock().unwrap().is_empty()
            });
        }
        assert_eq!(ends.load(Ordering::Acquire), 1, "removed {removed}");
    }
}

#[derive(Clone, Copy, Debug)]
enum Sends {
    Accepted,
    Failed,
    /// Unwinds in each take: the adapter lost its worker.
    Unwinds,
    /// Fails its first frame, then drops each one.
    FailsThenDrops,
    /// Fails each frame, and has its own worker that reopens it.
    FailsAndReconnectsItself,
}

/// Sends as its row says, and keeps the first channel of its last frame.
struct Old {
    sends: Sends,
    takes: Arc<AtomicUsize>,
    last: Arc<AtomicU8>,
}

impl Device for Old {
    #[expect(clippy::panic, reason = "this adapter unwinds inside a write")]
    fn take(&mut self, frame: &[u8]) -> Outcome {
        let first = self.takes.fetch_add(1, Ordering::AcqRel) == 0;
        self.last.store(
            frame.first().copied().unwrap_or_default(),
            Ordering::Release,
        );
        match self.sends {
            Sends::Accepted => Outcome::Accepted,
            Sends::Failed | Sends::FailsAndReconnectsItself => Outcome::Failed,
            Sends::Unwinds => panic!("adapter lost its worker"),
            Sends::FailsThenDrops if first => Outcome::Failed,
            Sends::FailsThenDrops => Outcome::Dropped,
        }
    }

    fn reconnects_itself(&self) -> bool {
        matches!(self.sends, Sends::FailsAndReconnectsItself)
    }
}

#[test]
fn a_kept_device_carries_its_loss_and_the_engine_opens_it_again() {
    // The same kind on another run keeps the device (T8 carry). A lost one is watched,
    // and the recovery worker opens a new one, unless it reconnects itself. A healthy one
    // is kept.
    for (sends, reopened) in [
        (Sends::Accepted, false),
        (Sends::Failed, true),
        (Sends::Unwinds, true),
        (Sends::FailsThenDrops, true),
        (Sends::FailsAndReconnectsItself, false),
    ] {
        let log = Log::default();
        let opened = Arc::new(AtomicUsize::new(0));
        let (takes, last) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicU8::new(0)));
        let old = Box::new(Old {
            sends,
            takes: Arc::clone(&takes),
            last: Arc::clone(&last),
        });
        let open = opener(old, &log, &opened);
        let (mut engine, mut sender) =
            Engine::start_with(Universes::new(2).unwrap(), open).unwrap();
        sender.send(first_channel(1, 11)).unwrap();
        sender.send(first_channel(2, 22)).unwrap();
        sender.send(set_output(TEST_KIND, 1)).unwrap();
        let mut sample = HealthSample::new(Duration::ZERO, 0, Status::NotFound);
        mock::wait_until("the engine saw no frame of the old device", || {
            engine.latest().health_sample(output(1), &mut sample)
                && (sample.failed > 0 || sample.status != Status::NotFound)
        });
        sender.send(set_output(TEST_KIND, 2)).unwrap();
        if reopened {
            mock::wait_until("no new device took a frame", || {
                runs(&log).contains(&"take new 22".to_owned())
            });
        } else {
            mock::wait_until("the kept device took no frame of the new run", || {
                last.load(Ordering::Acquire) == 22
            });
            let taken = takes.load(Ordering::Acquire);
            mock::wait_until("no more frames", || {
                takes.load(Ordering::Acquire) >= taken + 2
            });
        }
        let opens = 1 + usize::from(reopened);
        assert_eq!(opened.load(Ordering::Acquire), opens, "{sends:?}");
    }
}

/// Takes every frame. Its `terminate` waits until the test releases it.
#[derive(Clone, Default)]
struct HeldEnd {
    entered: Arc<AtomicBool>,
    release: Arc<AtomicBool>,
}

impl Device for HeldEnd {
    fn take(&mut self, _: &[u8]) -> Outcome {
        Outcome::Accepted
    }

    fn terminate(&mut self) {
        self.entered.store(true, Ordering::Release);
        let started = Instant::now();
        while !self.release.load(Ordering::Acquire) {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "never released"
            ); // guard
            thread::sleep(Duration::from_millis(1)); // poll
        }
    }
}

#[test]
fn a_new_kind_sends_only_its_newest_frame_once_the_old_device_ended() {
    // Even and odd counts of frames made while the old device ends.
    for held in [6, 7] {
        let log = Log::default();
        let end = HeldEnd::default();
        let open = opener(Box::new(end.clone()), &log, &Arc::default());
        let (mut engine, mut sender, mut wakes) =
            Engine::start_stepped(Universes::new(2).unwrap(), open).unwrap();
        wakes.hold().unwrap();
        sender.send(set_output(TEST_KIND, 1)).unwrap();
        let mut wake = |what: &str, done: &mut dyn FnMut(&[Event]) -> bool| {
            let started = Instant::now();
            loop {
                assert!(started.elapsed() < Duration::from_secs(10), "{what}"); // guard
                engine.latest();
                wakes.wake().unwrap();
                if done(&wakes.events()) {
                    break;
                }
            }
        };
        let came =
            |event: &Event| matches!(event, Event::Came { output: o, .. } if *o == output(1));
        wake("the old device took no frame", &mut |events| {
            events.iter().any(came)
        });
        let rerouting = thread::spawn(move || {
            sender.send(set_output(TEST_STREAM_KIND, 1)).unwrap();
            sender
        });
        wake("the old device never ended", &mut |_| {
            end.entered.load(Ordering::Acquire)
        });
        let (mut dues, mut back) = (vec![], vec![]);
        wake("too few frames made", &mut |events| {
            for event in events {
                match *event {
                    Event::Handed { output: o, due, .. } if o == output(1) => dues.push(due),
                    Event::Came {
                        output: o,
                        outcome,
                        due,
                    } if o == output(1) => {
                        back.push((outcome, due));
                    }
                    Event::Handed { .. } | Event::Came { .. } | Event::Counted { .. } => {}
                }
            }
            dues.len() >= held
        });
        assert!(log.lock().unwrap().is_empty(), "the new device sent early");
        end.release.store(true, Ordering::Release);
        let _sender = rerouting.join().unwrap();
        mock::wait_until("the new device took no frame", || {
            !log.lock().unwrap().is_empty()
        });
        let took = log.lock().unwrap().len();
        assert_eq!(took, 1, "{held} frames held");
        let newest = *dues.last().unwrap();
        wake("the newest frame never came back", &mut |events| {
            back.extend(events.iter().filter_map(|event| match *event {
                Event::Came {
                    output: o,
                    outcome,
                    due,
                } if o == output(1) => Some((outcome, due)),
                Event::Handed { .. } | Event::Came { .. } | Event::Counted { .. } => None,
            }));
            back.contains(&(Outcome::Accepted, newest))
        });
        // A frame made as the old device began to end may be held too.
        let mut expected: Vec<_> = dues.iter().map(|due| (Outcome::Dropped, *due)).collect();
        *expected.last_mut().unwrap() = (Outcome::Accepted, newest);
        let held_back: Vec<_> = back.iter().filter(|(_, due)| dues.contains(due)).collect();
        assert_eq!(
            held_back,
            expected.iter().collect::<Vec<_>>(),
            "{held} frames held"
        );
        // Before the held frames, the old device's last ones came back.
        let sent = |(outcome, due): &&(Outcome, Duration)| {
            *outcome == Outcome::Accepted && (dues[0]..=newest).contains(due)
        };
        assert_eq!(
            back.iter().filter(sent).count(),
            1,
            "{held} frames held: {back:?}"
        );
    }
}
