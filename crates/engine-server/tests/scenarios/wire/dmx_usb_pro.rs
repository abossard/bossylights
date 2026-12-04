//! The engine with a DMX USB Pro on a fake serial port (a pseudo terminal): the output
//! runs, goes to reconnecting when its port is "unplugged", and runs again by itself,
//! while another output never fails. An adapter plugged in after its output was set is
//! not found until then, and runs by itself once it is there.

use crate::output_common as common;
use crate::wire_common::HANG_GUARD;

use common::{ASKED, Fake};
use engine::{
    Adapter, ChannelNumbers, Command, Device, Engine, Event, Open, Outcome, OutputKind,
    OutputNumber, Rate, Refusal, RunNumbers, Sender, Status, Universes, Wakes,
};
use outputs::dmx_usb_pro::{DmxUsbPro, Find, MESSAGE, never_wait};
use serialport::{SerialPort, TTYPort};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, mpsc};
use std::thread;
use std::time::{Duration, Instant};

struct Nowhere;

impl Device for Nowhere {
    fn take(&mut self, _frame: &[u8]) -> Outcome {
        Outcome::Accepted
    }
}

/// Reads every message on the test's ends of the fake ports; drops the current end when
/// told to unplug.
fn reader(mut fake: Fake, unplug: Arc<AtomicBool>, stop: Arc<AtomicBool>) {
    let mut end: Option<TTYPort> = None;
    let mut message = [0; MESSAGE];
    while !stop.load(Ordering::Relaxed) {
        if let Some(new) = fake.new_end() {
            end = Some(new);
        }
        if unplug.swap(false, Ordering::Relaxed) {
            end = None;
        }
        match &mut end {
            Some(port) => {
                let _ = port.read(&mut message);
            }
            None => thread::sleep(Duration::from_millis(5)), // poll
        }
    }
}

fn status_until(engine: &mut Engine, done: impl Fn(Status) -> bool) -> Status {
    let started = Instant::now();
    let one = OutputNumber::try_from(1).unwrap();
    loop {
        // Output 1 is in the state from the wake after it was attached.
        let status = engine.latest().output(one).map(|o| o.connection());
        if let Some(status) = status.filter(|s| done(*s)) {
            return status;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: stuck at {status:?}"
        );
        thread::sleep(Duration::from_millis(10)); // poll
    }
}

// proves: f-usbdmx
#[test]
fn unplugged_it_reconnects_and_runs_again_by_itself() {
    let (find, fake) = Fake::new(true);
    let (unplug, stop) = (
        Arc::new(AtomicBool::new(false)),
        Arc::new(AtomicBool::new(false)),
    );
    let reading = {
        let (unplug, stop) = (Arc::clone(&unplug), Arc::clone(&stop));
        thread::spawn(move || reader(fake, unplug, stop))
    };

    let (mut engine, mut sender) = Engine::start(Universes::ONE).unwrap();
    let run = RunNumbers { first: 1, count: 1 }
        .check(Universes::ONE)
        .unwrap();
    let pro = Box::new(DmxUsbPro::open(find).unwrap());
    let one = OutputNumber::try_from(1).unwrap();
    let two = OutputNumber::try_from(2).unwrap();
    sender.attach(one, pro, run, Rate::FortyFour).unwrap();
    sender
        .attach(two, Box::new(Nowhere), run, Rate::Sixty)
        .unwrap();

    status_until(&mut engine, |s| s == Status::Running);
    unplug.store(true, Ordering::Relaxed);
    let lost = status_until(&mut engine, |s| s != Status::Running);
    assert!(
        matches!(lost, Status::Reconnecting { .. }),
        "lost: {lost:?}"
    );
    status_until(&mut engine, |s| s == Status::Running);

    let picture = engine.fresh().unwrap();
    let pro = picture.output(one).unwrap().counters;
    let other = picture.output(two).unwrap().counters;
    assert!(pro.failed > 0 && pro.accepted > 0, "{pro:?}");
    assert_eq!(other.failed, 0, "the other output never failed");
    stop.store(true, Ordering::Relaxed);
    reading.join().unwrap();
}

/// Collect one due frame before advancing the engine clock again. The outcome is
/// evidence, not the condition for making progress.
fn completed(wakes: &mut Wakes) -> (Duration, Outcome) {
    let one = OutputNumber::try_from(1).unwrap();
    let started = Instant::now();
    let mut at = wakes.wake().unwrap();
    let mut handed = None;
    loop {
        assert!(
            started.elapsed() < HANG_GUARD,
            "hang: no USB frame returned"
        ); // guard
        for event in wakes.events() {
            match event {
                Event::Handed { output, due, .. } if output == one => {
                    assert_eq!(handed.replace(due), None, "one frame at a time");
                }
                Event::Came {
                    output,
                    due,
                    outcome,
                } if output == one => {
                    assert_eq!(handed, Some(due), "the frame that was handed");
                    return (at, outcome);
                }
                Event::Handed { .. } | Event::Came { .. } | Event::Counted { .. } => {}
            }
        }
        at = if handed.is_some() {
            wakes.wake_at(at).unwrap()
        } else {
            wakes.wake().unwrap()
        };
    }
}

fn open_only(find: Find) -> Open {
    let mut find = Some(find);
    Box::new(move |kind| match (kind, find.take()) {
        (
            OutputKind::DmxUsbPro {
                adapter: Adapter::FIRST,
            },
            Some(find),
        ) => Ok(Box::new(DmxUsbPro::open(find)?) as Box<dyn Device>),
        _ => Err(std::io::Error::other("one adapter in this test")),
    })
}

async fn start_usb(find: Find) -> (crate::wire_common::Socket, Wakes) {
    use crate::wire_common::{answer, command, connect, send, serve};
    use serde_json::json;
    use tokio::task::block_in_place;

    let (engine, sender, wakes) = Engine::start_stepped(Universes::ONE, open_only(find)).unwrap();
    let mut desk = connect(serve(engine, sender, None).await).await;
    block_in_place(|| wakes.hold()).unwrap();
    send(&mut desk, &json!("Subscribe")).await;
    assert!(answer(&mut desk).await["Picture"].is_object());
    assert_eq!(
        command(
            &mut desk,
            json!({"SetOutput": {
                "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
                "universes": {"first": 1, "count": 1}, "rate": "44"
            }})
        )
        .await,
        json!("Accepted")
    );
    (desk, wakes)
}

async fn level_42(socket: &mut crate::wire_common::Socket) {
    use crate::wire_common::{command, taken};
    assert!(taken(
        &command(
            socket,
            serde_json::json!({"SetChannel": {
                "channel": {"universe": 1, "address": 1}, "value": 42
            }})
        )
        .await
    ));
}

fn counts(picture: &serde_json::Value) -> [u64; 3] {
    let output = &picture["state"]["outputs"][0];
    ["accepted", "dropped", "failed"].map(|key| output["counters"][key].as_u64().unwrap())
}

/// Read the reply and report any loss event delivered on the way to it.
async fn query(socket: &mut crate::wire_common::Socket) -> (serde_json::Value, bool) {
    use crate::wire_common::send;
    use futures_util::StreamExt;
    use serde_json::{Value, json};

    send(socket, &json!("Query")).await;
    let mut output_lost = false;
    loop {
        let mut reply: Value = serde_json::from_str(
            tokio::time::timeout(HANG_GUARD, socket.next())
                .await
                .expect("hang: no reply to Query")
                .unwrap()
                .unwrap()
                .to_text()
                .unwrap(),
        )
        .unwrap();
        if reply["Picture"].is_object() {
            return (reply["Picture"].take(), output_lost);
        }
        if let Some(events) = reply["Health"]["events"].as_array() {
            output_lost |= events.iter().any(|event| event["event"] == "OutputLost");
        }
    }
}

/// A Query reads the server's last snapshot, not the tick directly. Wait for the snapshot
/// of the completion, without moving engine time forward.
async fn picture_after(
    socket: &mut crate::wire_common::Socket,
    wakes: &Wakes,
    at: Duration,
) -> (serde_json::Value, bool) {
    let frame = wakes.woke();
    let started = Instant::now();
    let mut output_lost = false;
    loop {
        let (picture, lost) = query(socket).await;
        output_lost |= lost;
        if picture["state"]["frame"].as_u64() >= Some(frame) {
            return (picture, output_lost);
        }
        assert!(
            started.elapsed() < HANG_GUARD,
            "hang: no API picture of frame {frame}"
        ); // guard
        tokio::task::block_in_place(|| wakes.wake_at(at)).unwrap();
    }
}

// proves: f-usbdmx, f-health
#[tokio::test(flavor = "multi_thread")]
async fn an_absent_adapter_does_not_count_failed_frames_but_a_refusal_does() {
    use crate::wire_common::send;
    use nix::errno::Errno;
    use serde_json::json;
    use tokio::task::block_in_place;

    for (reason, failed_per_frame) in [(Errno::ENOENT, 0), (Errno::EACCES, 1), (Errno::EBUSY, 1)] {
        let find: Find = Box::new(move || Err(reason.into()));
        let (mut desk, mut wakes) = start_usb(find).await;
        for frame in 1..=3 {
            let (at, _) = block_in_place(|| completed(&mut wakes));
            let (picture, output_lost) = picture_after(&mut desk, &wakes, at).await;
            assert!(!output_lost, "startup absence or refusal is not port loss");
            assert_eq!(
                picture["state"]["outputs"][0]["status"], "NotFound",
                "{reason:?}, frame {frame}"
            );
            assert_eq!(
                counts(&picture),
                [0, 0, failed_per_frame * frame],
                "{reason:?}, frame {frame}"
            );
        }
        if reason == Errno::ENOENT {
            check_health_without_a_port(&mut desk, &mut wakes).await;
        }
        wakes.run();
        send(&mut desk, &json!("Stop")).await;
    }
}

async fn check_health_without_a_port(desk: &mut crate::wire_common::Socket, wakes: &mut Wakes) {
    use serde_json::json;
    use tokio::task::block_in_place;

    level_42(desk).await;
    let mut handed = Vec::new();
    let started = Instant::now();
    loop {
        assert!(
            started.elapsed() < HANG_GUARD,
            "hang: no covered USB Health window"
        ); // guard
        let (at, _) = block_in_place(|| completed(wakes));
        handed.push(at);
        let (picture, output_lost) = picture_after(desk, wakes, at).await;
        assert!(!output_lost, "an absent adapter cannot report a lost port");
        let row = &picture["health"]["outputs"][0];
        let window = &row["measurement"]["Window"];
        let Some(end) = window["end_ms"].as_u64() else {
            continue;
        };
        if Duration::from_millis(end - 4_000) < handed[0] {
            continue; // the trace starts after the first window's baseline
        }
        let in_window = handed
            .iter()
            .filter(|&&at| {
                Duration::from_millis(end - 4_000) < at && at <= Duration::from_millis(end)
            })
            .count();
        assert!(
            in_window >= 20,
            "only {in_window} handoffs in a covered window"
        );
        assert_eq!(window["frames_handed"], in_window);
        assert_eq!(window["lateness"]["samples"], in_window);
        assert_eq!(window["press_to_light"], serde_json::Value::Null);
        assert_eq!(window["failed"], 0);
        assert_eq!(window["dropped"], 0);
        assert_eq!(row["status"], "NotFound");
        assert_eq!(row["state"], "Measuring");
        assert_eq!(counts(&picture), [0, 0, 0]);
        let parts = row["after_handoff"].as_array().unwrap();
        for (stage, low_us, high_us, source) in [
            ("AdapterFrame", 0, 25_000, "AdapterDefault"),
            ("DmxWire", 194, 22_679, "Dmx512AdapterDefaultNothingPatched"),
        ] {
            assert!(parts.contains(&json!({"stage": stage, "span": {"Computed": {"low_us": low_us, "high_us": high_us, "source": source}}})), "{stage}: {parts:?}");
        }
        break;
    }
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn an_adapter_plugged_in_after_set_output_can_lose_and_restore_its_port() {
    use crate::wire_common::send;
    use tokio::task::block_in_place;

    let (mut find, mut fake) = Fake::new(false);
    let plugged = fake.plugged();
    let watch = Arc::new(AtomicBool::new(false));
    let (miss, missed) = mpsc::channel();
    let finder: Find = {
        let watch = Arc::clone(&watch);
        Box::new(move || {
            let result = find();
            if result.is_err() && watch.swap(false, Ordering::AcqRel) {
                let _ = miss.send(());
            }
            result
        })
    };
    let (mut desk, mut wakes) = start_usb(finder).await;
    level_42(&mut desk).await;
    let mut absent = Duration::ZERO;
    for _ in 0..3 {
        absent = block_in_place(|| completed(&mut wakes)).0;
    }
    let (picture, output_lost) = picture_after(&mut desk, &wakes, absent).await;
    assert!(!output_lost);
    assert_eq!(picture["state"]["outputs"][0]["status"], "NotFound");
    assert_eq!(counts(&picture), [0, 0, 0]);

    plugged.store(true, Ordering::Release);
    let mut port = block_in_place(|| fake.next_end());
    let mut at = block_in_place(|| take_messages(&mut wakes, &mut port, 2));
    let (picture, _) = picture_after(&mut desk, &wakes, at).await;
    assert_eq!(picture["state"]["outputs"][0]["status"], "Running");
    let [before, _, failed] = counts(&picture);
    assert_eq!((before, failed), (2, 0));

    watch.store(true, Ordering::Release);
    plugged.store(false, Ordering::Release);
    drop(port);
    // Nothing else is queued. This handoff triggers a write against the closed port.
    assert_eq!(
        block_in_place(|| completed(&mut wakes)).1,
        Outcome::Accepted
    );
    block_in_place(|| missed.recv_timeout(HANG_GUARD))
        .expect("hang: no retry after losing the port"); // guard
    for failures in 1..=4 {
        let (now, outcome) = block_in_place(|| completed(&mut wakes));
        assert_eq!(outcome, Outcome::Failed);
        let (picture, _) = picture_after(&mut desk, &wakes, now).await;
        assert_eq!(
            picture["state"]["outputs"][0]["status"]["Reconnecting"]["failures"],
            failures
        );
        assert_eq!(counts(&picture)[0], before + 1);
        assert_eq!(counts(&picture)[2], failures);
    }

    plugged.store(true, Ordering::Release);
    let mut port = block_in_place(|| fake.next_end());
    at = block_in_place(|| take_messages(&mut wakes, &mut port, 1));
    let (picture, _) = picture_after(&mut desk, &wakes, at).await;
    assert_eq!(picture["state"]["outputs"][0]["status"], "Running");
    assert_eq!(counts(&picture)[0], before + 2);
    assert_eq!(counts(&picture)[2], 4);
    wakes.run();
    send(&mut desk, &serde_json::json!("Stop")).await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_refused_adapter_then_absent_adds_no_more_failed_frames() {
    use crate::wire_common::send;
    use nix::errno::Errno;
    use tokio::task::block_in_place;

    let missing = Arc::new(AtomicBool::new(false));
    let (published, absence_seen) = mpsc::channel();
    let find: Find = {
        let missing = Arc::clone(&missing);
        let mut before = false;
        Box::new(move || {
            if !missing.load(Ordering::Acquire) {
                return Err(Errno::EBUSY.into());
            }
            if before {
                // The previous change from refused to missing has been published.
                let _ = published.send(());
            }
            before = true;
            Err(Errno::ENOENT.into())
        })
    };
    let (mut desk, mut wakes) = start_usb(find).await;
    for reports_failure in [true, false] {
        if !reports_failure {
            missing.store(true, Ordering::Release);
            block_in_place(|| absence_seen.recv_timeout(HANG_GUARD))
                .expect("hang: no look after absence"); // guard
        }
        for n in 1..=3 {
            let (at, _) = block_in_place(|| completed(&mut wakes));
            let (picture, output_lost) = picture_after(&mut desk, &wakes, at).await;
            assert!(!output_lost, "startup absence or refusal is not port loss");
            assert_eq!(picture["state"]["outputs"][0]["status"], "NotFound");
            assert_eq!(
                counts(&picture),
                [0, 0, if reports_failure { n } else { 3 }]
            );
        }
    }
    wakes.run();
    send(&mut desk, &serde_json::json!("Stop")).await;
}

// proves: f-health, f-usbdmx
#[test]
fn a_usb_reopen_before_the_next_frame_does_not_hide_a_single_loss() {
    use engine_core::health::{HealthEvent, HealthSample, RecoveredReason, status_events};

    let (find, mut fake) = Fake::new(true);
    let (mut engine, mut sender, mut wakes) =
        Engine::start_stepped(Universes::ONE, open_only(find)).unwrap();
    wakes.hold().unwrap();
    sender
        .send(Command::SetChannel {
            channel: ChannelNumbers {
                universe: 1,
                address: 1,
            },
            value: 42,
        })
        .unwrap();
    sender.send(set_output(1, None)).unwrap();
    let mut port = fake.next_end();
    let at = take_messages(&mut wakes, &mut port, 2);
    let one = OutputNumber::try_from(1).unwrap();
    let sample = |engine: &mut Engine, wakes: &Wakes, at| {
        let target = wakes.woke();
        let started = Instant::now();
        loop {
            let newest = engine.latest();
            if newest.frame() >= target {
                let mut health = HealthSample::new(at, 0, Status::NotFound);
                assert!(newest.health_sample(one, &mut health));
                return health;
            }
            assert!(
                started.elapsed() < HANG_GUARD,
                "hang: no snapshot for wake {target}"
            ); // guard
            wakes.wake_at(at).unwrap();
        }
    };
    let before = sample(&mut engine, &wakes, at);
    assert_eq!((before.status, before.failed), (Status::Running, 0));
    drop(port);
    assert_eq!(
        completed(&mut wakes).1,
        Outcome::Accepted,
        "queue the write that fails"
    );
    let mut reopened = fake.next_end(); // The lane has not observed the failure yet.
    assert_eq!(completed(&mut wakes).1, Outcome::Failed);
    let at = take_messages(&mut wakes, &mut reopened, 1);
    let after = sample(&mut engine, &wakes, at);
    assert_eq!((after.status, after.failed), (Status::Running, 1));
    assert_eq!(
        status_events(Some(&before), Some(&after)),
        [
            Some(HealthEvent::OutputLost),
            Some(HealthEvent::Recovered(RecoveredReason::OutputAvailable)),
        ]
    );
}

fn take_messages(wakes: &mut Wakes, port: &mut TTYPort, count: usize) -> Duration {
    let mut accepted = 0;
    let started = Instant::now();
    loop {
        let (at, outcome) = completed(wakes);
        match outcome {
            Outcome::Accepted => {
                let mut bytes = [0; MESSAGE];
                bytes[..6].copy_from_slice(&[0x7E, 6, 0x01, 0x02, 0, 42]);
                bytes[MESSAGE - 1] = 0xE7;
                assert_eq!(common::read_message(port), bytes);
                accepted += 1;
                if accepted == count {
                    return at;
                }
            }
            Outcome::Dropped => {}
            other @ (Outcome::Failed | Outcome::AdapterAbsent) => {
                panic!("{other:?} on the open port")
            }
        }
        assert!(started.elapsed() < HANG_GUARD, "hang: no accepted frames"); // guard
    }
}

/// A fake adapter 1 that only one opener may hold, like the real port: a pseudo
/// terminal opened by its name, exclusive. Returns the engine's `open`, the test's end
/// and the port's name.
pub(crate) fn exclusive_adapter() -> (Open, TTYPort, String) {
    let (ours, theirs) = TTYPort::pair().unwrap();
    let name = theirs.name().unwrap();
    let ours = common::end(ours).unwrap();
    let path = name.clone();
    let open: Open = Box::new(move |kind| match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::FIRST,
        } => {
            let path = path.clone();
            let find: Find = Box::new(move || {
                // Baud 0: a pseudo terminal takes no speed. Exclusive is the default.
                let port = serialport::new(&path, 0).open_native()?;
                never_wait(&port)?;
                Ok(port)
            });
            Ok(Box::new(DmxUsbPro::open(find)?) as Box<dyn Device>)
        }
        OutputKind::Ddp { .. } | OutputKind::DmxUsbPro { .. } => outputs::open(kind),
    });
    (open, ours, name)
}

/// Takes every byte on the test's end, as a real adapter does, until `keep` is let go of.
/// A pseudo terminal holds less than two messages (1024 bytes on macOS), and a port that
/// takes no byte for half a second counts as lost: the next output that looks would get
/// the adapter (#314). Says on `heard` once a frame with `level` on channel 1 arrived.
/// Answers each opener's label 3 request with the API's defaults, as a widget does.
pub(crate) fn take_all(
    mut end: TTYPort,
    level: u8,
    heard: &mpsc::Sender<()>,
    keep: &mpsc::Receiver<()>,
) {
    let wanted = [0x7E, 6, 0x01, 0x02, 0, level];
    let mut seen = Vec::new();
    let mut tail = Vec::new();
    let mut chunk = [0; MESSAGE];
    end.set_timeout(Duration::from_millis(10)).unwrap();
    while keep.try_recv() == Err(mpsc::TryRecvError::Empty) {
        let Ok(read) = end.read(&mut chunk) else {
            // No port open on the other side fails at once.
            thread::sleep(Duration::from_millis(5)); // poll
            continue;
        };
        tail.extend_from_slice(chunk.get(..read).unwrap_or_default());
        if tail.windows(ASKED.len()).any(|w| w == ASKED) {
            let [break_steps, mark_steps, rate] = crate::wire_common::DEFAULTS;
            let answer = [0x7E, 3, 5, 0, 44, 1, break_steps, mark_steps, rate, 0xE7];
            end.write_all(&answer).unwrap();
            tail.clear();
        }
        tail.drain(..tail.len().saturating_sub(ASKED.len()));
        if !seen.windows(wanted.len()).any(|w| w == wanted) {
            seen.extend_from_slice(chunk.get(..read).unwrap_or_default());
            if seen.windows(wanted.len()).any(|w| w == wanted) {
                let _ = heard.send(());
            }
        }
    }
}

fn set_output(output: u8, rate: Option<Rate>) -> Command {
    Command::SetOutput {
        output: OutputNumber::try_from(output).unwrap(),
        kind: OutputKind::DmxUsbPro {
            adapter: Adapter::FIRST,
        },
        universes: RunNumbers { first: 1, count: 1 },
        rate,
    }
}

fn remove(output: u8) -> Command {
    Command::RemoveOutput {
        output: OutputNumber::try_from(output).unwrap(),
    }
}

fn send_all(sender: &mut Sender, commands: &[Command]) -> Vec<Result<(), Refusal>> {
    commands
        .iter()
        .map(|command| {
            sender.send(*command).map_err(|unsent| match unsent {
                engine::Unsent::Refused(reason) => reason,
                engine::Unsent::Stopping => panic!("the outputs never stop here"),
            })
        })
        .collect()
}

// proves: f-usbdmx
#[test]
fn a_dmx_usb_pro_output_is_set_again_replaced_and_moved_through_send() {
    let ok = Ok(());
    // (commands sent back to back, the answers, the output that drives the adapter)
    let cases = [
        (vec![set_output(1, None)], vec![ok], 1_u8),
        (
            vec![set_output(1, None), set_output(1, Some(Rate::Thirty))],
            vec![ok, ok],
            1,
        ),
        (
            vec![set_output(1, None), remove(1), set_output(1, None)],
            vec![ok, ok, ok],
            1,
        ),
        (
            vec![set_output(1, None), remove(1), set_output(2, None)],
            vec![ok, ok, ok],
            2,
        ),
        (
            vec![set_output(1, None), set_output(2, None)],
            vec![ok, ok], // one adapter drives one output: 2 waits for it, not found
            1,
        ),
    ];
    for (level, (commands, answers, drives)) in (1..).zip(cases) {
        let (open, end, _) = exclusive_adapter();
        let (mut engine, mut sender) = Engine::start_with(Universes::ONE, open).unwrap();
        let (heard, hearing) = mpsc::channel();
        let (_keep, reading) = mpsc::channel();
        thread::spawn(move || take_all(end, level, &heard, &reading));
        assert_eq!(send_all(&mut sender, &commands), answers, "{commands:?}");
        let set = Command::SetChannel {
            channel: ChannelNumbers {
                universe: 1,
                address: 1,
            },
            value: level,
        };
        assert_eq!(sender.send(set), Ok(()), "{commands:?}");
        assert!(
            hearing.recv_timeout(HANG_GUARD).is_ok(),
            "hang: never heard {level}"
        );
        // The level is heard above; the status may come a wake later: what came of a frame is
        // counted when its box comes back from the output's thread (#174).
        let started = Instant::now();
        let running = loop {
            let picture = engine.latest();
            let running = (0..engine::MAX_OUTPUTS).find(|slot| {
                OutputNumber::from_slot(*slot)
                    .and_then(|output| picture.output(output))
                    .is_some_and(engine::Output::is_running)
            });
            if running.is_some() {
                break running;
            }
            assert!(
                started.elapsed() < HANG_GUARD,
                "hang: no output runs: {commands:?}"
            ); // guard
            thread::sleep(Duration::from_millis(1)); // poll
        };
        assert_eq!(running, Some(usize::from(drives) - 1), "{commands:?}");
    }
}

// proves: f-usbdmx
#[test]
fn a_removed_dmx_usb_pro_output_frees_its_port_without_another_command() {
    let (open, _end, name) = exclusive_adapter();
    let (_engine, mut sender) = Engine::start_with(Universes::ONE, open).unwrap();
    let answers = send_all(&mut sender, &[set_output(1, None), remove(1)]);
    assert_eq!(answers, vec![Ok(()), Ok(())]);
    let started = Instant::now();
    // A hang guard, not a duration: the port must come free at all.
    while serialport::new(&name, 0).open_native().is_err() {
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: the port stays held"
        );
        thread::sleep(Duration::from_millis(10)); // poll
    }
}

/// theory.md, idea 1: a USB DMX adapter sends at 44, lower only. DDP takes 60.
// proves: f-usbdmx
#[test]
fn usb_dmx_refuses_a_rate_above_44() {
    let (_engine, sender) = engine::Engine::start_with(
        engine::Universes::new(1).unwrap(),
        Box::new(|_| unreachable!("preparing an edit opens no device")),
    )
    .unwrap();
    let base = sender.base();
    let usb = engine::OutputKind::DmxUsbPro {
        adapter: engine_core::Adapter::FIRST,
    };
    let too_fast = Err(engine::Refusal::TooFast {
        most: engine::Rate::FortyFour,
    });
    let cases = [
        (None, Ok(())),
        (Some(engine::Rate::Thirty), Ok(())),
        (Some(engine::Rate::FortyFour), Ok(())),
        (Some(engine::Rate::Sixty), too_fast),
    ];
    for (rate, expected) in cases {
        let prepared = base.prepare(
            engine::Command::SetOutput {
                output: engine::OutputNumber::try_from(1).unwrap(),
                kind: usb,
                universes: engine::RunNumbers { first: 1, count: 1 },
                rate,
            },
            &[],
        );
        assert_eq!(prepared.map(|_| ()), expected, "{rate:?}");
    }
}

/// #318 P1c2: an output removed and set again opens a new device; what follows its handoff
/// counts what the new widget answered, never the old one's. Worked by hand, slots 1 to 50
/// (ENTTEC API p.3, DMX512): break 20, mark 4, rate 30 wait up to 1 s / 30, 33,333.3 µs,
/// and end the wire at 344.08 to 2,500.08 µs; break and mark 127 at rate 40 make the frame on
/// the wire, 2 x 1,355.09 + 513 x 44 = 25,282.18 µs, the longest wait, and the wire 2,798.18
/// to 4,954.18 µs. A message is 518 bytes x 11 bits at 500,000 baud: 11,396 µs.
// proves: f-usbdmx
#[test]
fn an_output_set_again_counts_what_its_new_widget_answered() {
    use crate::wire_common::{Heard, find_answering};
    use engine_core::health::{HandoffPart, HandoffSpan};

    let stop = Arc::new(AtomicBool::new(false));
    // each open of the adapter: a widget that answers the next settings
    let answers = Arc::new(std::sync::Mutex::new(vec![[127, 127, 40], [20, 4, 30]]));
    let open: Open = {
        let (stop, answers) = (Arc::clone(&stop), Arc::clone(&answers));
        Box::new(move |_| {
            let next = answers.lock().unwrap().pop();
            let find = find_answering(Some(Heard::default()), Arc::clone(&stop), next);
            Ok(Box::new(DmxUsbPro::open(find)?) as Box<dyn Device>)
        })
    };
    let (engine, mut sender) = Engine::start_with(Universes::ONE, open).unwrap();
    let part = |stage, span| HandoffPart { stage, span };
    let computed = |low_us, high_us, source| HandoffSpan::Computed {
        low_us,
        high_us,
        source,
    };
    let read = |frame_high, wire_low, wire_high| {
        vec![
            part("HostToAdapter", HandoffSpan::NotKnown),
            part("SerialLink", computed(11_396, 11_396, "Baud")),
            part("AdapterFrame", computed(0, frame_high, "AdapterRead")),
            part(
                "DmxWire",
                computed(wire_low, wire_high, "Dmx512AdapterRead"),
            ),
            part("SlotGap", HandoffSpan::NotKnown),
        ]
    };
    let kind = OutputKind::DmxUsbPro {
        adapter: Adapter::FIRST,
    };
    let until = |expected: Vec<HandoffPart>, case| {
        let started = Instant::now();
        loop {
            let parts = engine.readings().after_handoff(Some(kind), Some(1..=50));
            if parts.parts() == expected {
                return;
            }
            assert!(started.elapsed() < HANG_GUARD, "hang: {case}: {parts:?}"); // guard
            thread::sleep(Duration::from_millis(5)); // poll
        }
    };
    assert_eq!(sender.send(set_output(1, None)), Ok(()));
    until(read(33_334, 344, 2_501), "the first widget");
    assert_eq!(sender.send(remove(1)), Ok(()));
    assert_eq!(sender.send(set_output(1, None)), Ok(()));
    until(read(25_283, 2_798, 4_955), "the new widget");
    stop.store(true, Ordering::Relaxed);
}
