//! #572: an output that opens does not refuse the output beside it. Rows S1 to S4, S6,
//! S13 and S16 to S18b of `docs/history/process/plans/572.md`. The device calls wait for each other at the
//! lock of the opener: the hook here holds one call until the test lets it go.
use crate::cutover::Drain;
use crate::dmx_usb_pro::{exclusive_adapter, take_all};
use crate::output_stream as stream;
use crate::wire_common as common;

use engine::{Begun, Engine, Open, Sender, Wakes};
use engine_core::{
    Adapter, ChannelNumbers, Color, Command, OutputKind, OutputNumber, RunNumbers, Status,
    Universes,
};
use outputs::Device;
use serde_json::{Value, json};
use std::io;
use std::net::UdpSocket;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, mpsc};
use std::thread;

/// The device calls of one engine: counted, and the first call for `held` waits until
/// the test lets it go.
struct Hook {
    calls: Arc<AtomicUsize>,
    reached: mpsc::Receiver<()>,
    release: mpsc::Sender<()>,
}

impl Hook {
    /// `wrap` makes the device of a kind: the hook calls it after the hold.
    fn new(
        mut held: Option<OutputKind>,
        mut wrap: impl FnMut(OutputKind) -> io::Result<Box<dyn Device>> + Send + 'static,
    ) -> (Open, Self) {
        let calls = Arc::new(AtomicUsize::new(0));
        let (reach, reached) = mpsc::channel();
        let (release, released) = mpsc::channel();
        let open: Open = Box::new({
            let calls = Arc::clone(&calls);
            move |kind| {
                calls.fetch_add(1, Ordering::Relaxed);
                if held.take_if(|it| *it == kind).is_some() {
                    let _ = reach.send(());
                    let _ = released.recv();
                }
                wrap(kind)
            }
        });
        (
            open,
            Self {
                calls,
                reached,
                release,
            },
        )
    }

    fn calls(&self) -> usize {
        self.calls.load(Ordering::Relaxed)
    }

    /// Returns once the held call is in the hook.
    fn wait_for_the_held_call(&self) {
        self.reached.recv().unwrap();
    }
}

fn route(output: u8, kind: OutputKind, rate: &str) -> Value {
    json!({"SetOutput": {
        "output": output, "kind": kind, "universes": {"first": 1, "count": 1}, "rate": rate
    }})
}

fn press(value: u8) -> Value {
    json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": value}})
}

async fn stop(performer: &mut common::Socket) -> Value {
    common::send(performer, &json!("Stop")).await;
    common::answer(performer).await
}

/// Data byte 0 of the next DDP packet: channel 1 of universe 1. DDP (3waylabs): byte 0
/// `0x41` is version 1 with push, byte 2 `0x0B` is RGB with 8 bits.
fn channel_1(wire: &UdpSocket) -> u8 {
    let mut packet = [0; 1500];
    assert!(wire.recv(&mut packet).expect("hang: no packet came") > 10);
    assert_eq!((packet[0], packet[2]), (0x41, 0x0B));
    packet[10]
}

/// Reads packets until channel 1 is `level`.
fn until(wire: &UdpSocket, level: u8) {
    while channel_1(wire) != level {}
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Beside {
    /// S1 and S6: B is a new output.
    ANewOutput,
    /// S2 and S6: B replaces its kind.
    AReplacement,
    /// S3
    SameLaneAnotherRate,
    /// S4
    Remove,
    /// S13
    StopWhileBothOpen,
    /// S18a: the old device of A comes back last.
    AReturnsLast,
    /// S18b
    BReturnsLast,
}

// proves: f-reroute
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn two_outputs_open_side_by_side() {
    use Beside::*;
    for case in [
        ANewOutput,
        AReplacement,
        SameLaneAnotherRate,
        Remove,
        StopWhileBothOpen,
        AReturnsLast,
        BReturnsLast,
    ] {
        walk(case).await;
    }
}

#[expect(clippy::too_many_lines, reason = "one walk, a branch for each row")]
async fn walk(case: Beside) {
    use Beside::*;
    let (old_1, kind_1) = stream::receiver(Color::Rgb);
    let (new_1, next_1) = stream::receiver(Color::Rgb);
    let (old_2, kind_2) = stream::receiver(Color::Rgb);
    let (new_2, next_2) = stream::receiver(Color::Rgb);
    let returns = match case {
        AReturnsLast => Some(kind_1),
        BReturnsLast => Some(kind_2),
        ANewOutput | AReplacement | SameLaneAnotherRate | Remove | StopWhileBothOpen => None,
    };
    let held = returns.is_none().then_some(next_1);
    let (entered, returning) = mpsc::channel();
    let (let_go, wait) = mpsc::channel();
    let mut gate = Some((entered, wait));
    let live = Arc::new(AtomicUsize::new(0));
    let (open, hook) = Hook::new(held, move |kind| {
        let device = outputs::open(kind)?;
        if Some(kind) == returns {
            live.fetch_add(1, Ordering::Release);
            return Ok(Box::new(Drain {
                device,
                live: Arc::clone(&live),
                gate: gate.take(),
            }));
        }
        Ok(device)
    });
    let (engine, sender, wakes) = Engine::start_stepped(Universes::ONE, open).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let server = tokio::spawn(engine_server::serve(listener, engine, sender, None, None));
    let mut a = common::connect(address).await;
    let mut b = common::connect(address).await;
    let mut performer = common::connect(address).await;
    wakes.hold().unwrap();
    let accepted = json!("Accepted");
    assert_eq!(
        common::command(&mut a, route(1, kind_1, "60")).await,
        accepted
    );
    if case != ANewOutput {
        assert_eq!(
            common::command(&mut b, route(2, kind_2, "60")).await,
            accepted
        );
    }
    wakes.wake().unwrap();
    let calls = hook.calls();

    common::send(
        &mut a,
        &json!({"Send": {"command": route(1, next_1, "60")}}),
    )
    .await;
    if held.is_some() {
        tokio::task::block_in_place(|| hook.wait_for_the_held_call());
    }
    match case {
        ANewOutput | AReplacement => {
            common::send(
                &mut b,
                &json!({"Send": {"command": route(2, next_2, "60")}}),
            )
            .await;
            // S6: a press goes out in the very next frame on the old lanes
            common::arrived(&old_1);
            common::arrived(&old_2);
            assert_eq!(common::command(&mut performer, press(91)).await, accepted);
            wakes.wake().unwrap();
            assert_eq!(channel_1(&old_1), 91, "{case:?}");
            if case == AReplacement {
                assert_eq!(channel_1(&old_2), 91, "{case:?}");
            }
            hook.release.send(()).unwrap();
            wakes.run();
            assert_eq!(common::answer(&mut a).await, accepted, "{case:?}");
            assert_eq!(common::answer(&mut b).await, accepted, "{case:?}");
            assert_eq!(common::command(&mut performer, press(92)).await, accepted);
            until(&new_1, 92);
            until(&new_2, 92);
        }
        SameLaneAnotherRate | Remove => {
            let edit = if case == Remove {
                json!({"RemoveOutput": {"output": 2}})
            } else {
                route(2, kind_2, "30")
            };
            assert_eq!(common::command(&mut b, edit).await, accepted, "{case:?}");
            hook.release.send(()).unwrap();
            wakes.run();
            assert_eq!(common::answer(&mut a).await, accepted, "{case:?}");
        }
        StopWhileBothOpen => {
            common::send(
                &mut b,
                &json!({"Send": {"command": route(2, next_2, "60")}}),
            )
            .await;
            // the press behind it is on the wire: the server has read the route of B,
            // so B gets a reply before its connection closes
            common::send(&mut b, &json!({"Send": {"command": press(93)}})).await;
            wakes.run();
            until(&old_2, 93);
            assert_eq!(stop(&mut performer).await, "Stopping");
            hook.release.send(()).unwrap();
            assert_eq!(common::answer(&mut a).await, "Stopping", "{case:?}");
            assert_eq!(common::answer(&mut b).await, "Stopping", "{case:?}");
            assert_eq!(hook.calls(), calls + 1, "only the held call opens");
        }
        AReturnsLast | BReturnsLast => {
            common::send(
                &mut b,
                &json!({"Send": {"command": route(2, next_2, "60")}}),
            )
            .await;
            wakes.run();
            tokio::task::block_in_place(|| returning.recv()).unwrap();
            let (first, last) = if case == AReturnsLast {
                (&mut b, &mut a)
            } else {
                (&mut a, &mut b)
            };
            assert_eq!(common::answer(first).await, accepted, "{case:?}");
            let_go.send(()).unwrap();
            assert_eq!(common::answer(last).await, accepted, "{case:?}");
        }
    }
    if case != StopWhileBothOpen {
        assert_eq!(stop(&mut performer).await, "Stopping");
    }
    // the next case waits for the one engine slot of the machine
    drop(server.await.unwrap().unwrap());
}

fn dmx_usb_pro_1() -> OutputKind {
    OutputKind::DmxUsbPro {
        adapter: Adapter::FIRST,
    }
}

fn set(output: u8, kind: OutputKind) -> Command {
    Command::SetOutput {
        output: OutputNumber::try_from(output).unwrap(),
        kind,
        universes: RunNumbers { first: 1, count: 1 },
        rate: None,
    }
}

fn admit(sender: &mut Sender, command: Command) -> engine::Opening {
    let Ok(Begun::Opening(opening)) = sender.begin(command, &[]) else {
        panic!("admitted");
    };
    opening
}

/// Wakes the engine until `output` is `status`.
fn wait_for(engine: &mut Engine, wakes: &Wakes, output: u8, status: Status) {
    let output = OutputNumber::try_from(output).unwrap();
    while !engine
        .latest()
        .output(output)
        .is_some_and(|it| it.has_status(status))
    {
        wakes.wake().unwrap();
    }
}

fn press_dmx(level: u8) -> Command {
    Command::SetChannel {
        channel: ChannelNumbers {
            universe: 1,
            address: 1,
        },
        value: level,
    }
}

/// S16: A and B ask for the same adapter: 1 of them gets it. S17: A gives it up for DDP while
/// B asks for it: B does not wait for the old device of A, and runs once the port is free.
// proves: f-usbdmx
#[test]
fn two_outputs_open_one_adapter_side_by_side() {
    // (case, A runs on the adapter before and gives it up)
    let cases = [
        ("S16 the same adapter", false),
        ("S17 the adapter that A gives up", true),
    ];
    for (case, gives_up) in cases {
        let (_wire, ddp) = stream::receiver(Color::Rgb);
        let (adapter, end, opens) = exclusive_adapter();
        let a_next = if gives_up { ddp } else { dmx_usb_pro_1() };
        let (open, hook) = Hook::new(Some(a_next), adapter);
        let (mut engine, mut sender, wakes) = Engine::start_stepped(Universes::ONE, open).unwrap();
        wakes.hold().unwrap();
        // After the engine: a failed assert drops the gate first, and the engine can stop.
        let hook = hook;
        // the port hears this level only from B: A gives up the port before it
        let level = 78;
        let (heard, hearing) = mpsc::channel();
        thread::spawn(move || take_all(end, level, &heard, &opens));
        sender.send(press_dmx(77)).unwrap();
        if gives_up {
            sender.send(set(1, dmx_usb_pro_1())).unwrap();
            wait_for(&mut engine, &wakes, 1, Status::Running);
        }
        let a = admit(&mut sender, set(1, a_next));
        let a = thread::spawn(move || a.open());
        hook.wait_for_the_held_call();
        let b = admit(&mut sender, set(2, dmx_usb_pro_1()));
        let b = thread::spawn(move || b.open());
        hook.release.send(()).unwrap();
        assert_eq!(sender.finish(a.join().unwrap()), Ok(()), "{case}: A");
        assert_eq!(sender.finish(b.join().unwrap()), Ok(()), "{case}: B");
        if gives_up {
            sender.send(press_dmx(level)).unwrap();
            wait_for(&mut engine, &wakes, 2, Status::Running);
            hearing.recv().unwrap();
        } else {
            // An adapter that answers late loses A its port, and the first look after that gets it:
            // so 1 of them has the adapter, and the other finds none.
            let holder = loop {
                let picture = engine.latest();
                let running = |output| {
                    let output = OutputNumber::try_from(output).unwrap();
                    (picture.output(output)).is_some_and(|it| it.has_status(Status::Running))
                };
                match (running(1), running(2)) {
                    (false, false) => wakes.wake().unwrap(),
                    (true, true) => panic!("{case}: 2 outputs have 1 adapter"),
                    (true, false) => break 1,
                    (false, true) => break 2,
                };
            };
            wait_for(&mut engine, &wakes, 3 - holder, Status::NotFound);
            let holder = OutputNumber::try_from(holder).unwrap();
            assert!(
                (engine.latest().output(holder)).is_some_and(|it| it.has_status(Status::Running)),
                "{case}: the holder keeps the adapter"
            );
        }
    }
}
