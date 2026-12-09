//! The engine with a DMX USB Pro on a fake serial port (a pseudo terminal): an output that
//! is set again, replaced or moved sends its level on the port.

use crate::output_common as common;
use crate::wire_common::HANG_GUARD;

use common::ASKED;
use engine::{
    Adapter, ChannelNumbers, Command, Device, Engine, Open, OutputKind, OutputNumber, Rate,
    Refusal, RunNumbers, Sender, Universes,
};
use outputs::dmx_usb_pro::{DmxUsbPro, Find, MESSAGE, never_wait};
use serialport::{SerialPort, TTYPort};
use std::io::{Read, Write};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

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
