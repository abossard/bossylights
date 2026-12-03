//! A device that ends for good gets `terminate` once (#546): its output is removed, the
//! engine stops, or a reroute to another kind replaces it. A real sACN device for the DDP
//! kind shows the bytes; a counting device shows the calls where no socket can.

use crate::output_sacn as receiver;
use crate::output_stream as stream;
use crate::wire_common::HANG_GUARD;

use engine::{
    Begun, Color, Command, Device, Engine, Outcome, OutputKind, OutputNumber, RunNumbers, Sender,
    Universes, Wakes,
};
use outputs::sacn::{self, Destination, Universe};
use std::io;
use std::mem;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const CID: [u8; 16] = [
    0x6B, 0xA7, 0xB8, 0x10, 0x9D, 0xAD, 0x11, 0xD1, 0x80, 0xB4, 0x00, 0xC0, 0x4F, 0xD4, 0x30, 0xC8,
];

const TERMINATED: u8 = 0x40;

fn output() -> OutputNumber {
    OutputNumber::try_from(1).unwrap()
}

fn set(kind: OutputKind, count: u16) -> Command {
    Command::SetOutput {
        output: output(),
        kind,
        universes: RunNumbers { first: 1, count },
        rate: None,
    }
}

/// A real sACN device, from universe 1, that sends to the address of the DDP kind.
fn sacn_device(kind: OutputKind) -> io::Result<Box<dyn Device>> {
    let OutputKind::Ddp { address, .. } = kind else {
        panic!("the test sets DDP outputs only");
    };
    sacn::open(
        Destination::Unicast(address),
        Universe::new(1).unwrap(),
        CID,
        OutputNumber::try_from(1).unwrap(),
    )
}

/// The next packets at the socket: universe, sequence, options, slots.
fn packets(socket: &UdpSocket, count: usize) -> Vec<(u16, u8, u8, usize)> {
    (0..count)
        .map(|_| {
            let mut packet = [0; 1000];
            let size = socket.recv(&mut packet).expect("hang: no packet came");
            let data = receiver::decode(&packet[..size]);
            (data.universe, data.sequence, data.options, data.slots.len())
        })
        .collect()
}

/// Sends a marker from another socket: the next packet the socket reads proves that
/// nothing else came before it, without waiting for a time.
fn nothing_more(socket: &UdpSocket) {
    let SocketAddr::V4(address) = socket.local_addr().unwrap() else {
        panic!("IPv4");
    };
    let to = SocketAddrV4::new(Ipv4Addr::LOCALHOST, address.port());
    UdpSocket::bind("127.0.0.1:0")
        .unwrap()
        .send_to(b"marker", to)
        .unwrap();
    let mut packet = [0; 1000];
    let size = socket.recv(&mut packet).unwrap();
    assert_eq!(
        &packet[..size],
        b"marker",
        "a packet came before the marker"
    );
}

type Packet = (u16, u8, u8, usize);

/// Two frames of 2 universes.
const TWO_FRAMES: [[Packet; 2]; 2] = [
    [(1, 0, 0, 512), (2, 0, 0, 512)],
    [(1, 1, 0, 512), (2, 1, 0, 512)],
];

/// Wakes the engine for each of [`TWO_FRAMES`], and reads the packets of a frame before
/// the next wake: an output thread that sends late passes over an older frame. Returns
/// the frame time of the last wake.
fn two_frames(wakes: &Wakes, socket: &UdpSocket) -> Duration {
    let mut at = Duration::ZERO;
    for frame in TWO_FRAMES {
        at = wakes.wake().unwrap();
        assert_eq!(packets(socket, frame.len()), frame);
    }
    at
}

/// After [`TWO_FRAMES`], three rounds of "stream terminated" (E1.31-2025 6.2.6).
const THEN_TERMINATED: [Packet; 6] = [
    (1, 2, TERMINATED, 0),
    (2, 2, TERMINATED, 0),
    (1, 3, TERMINATED, 0),
    (2, 3, TERMINATED, 0),
    (1, 4, TERMINATED, 0),
    (2, 4, TERMINATED, 0),
];

#[derive(Clone, Copy, Debug)]
enum End {
    Removed,
    EngineStops,
}

// proves: f-reroute
#[test]
fn a_removed_output_and_a_stopping_engine_terminate_every_universe() {
    for end in [End::Removed, End::EngineStops] {
        let (socket, kind) = stream::receiver(Color::Rgbw);
        let (engine, mut sender, wakes) =
            Engine::start_stepped(Universes::new(2).unwrap(), Box::new(sacn_device)).unwrap();
        wakes.hold().unwrap();
        sender.send(set(kind, 2)).unwrap();
        two_frames(&wakes, &socket);
        let running = match end {
            End::Removed => {
                sender
                    .send(Command::RemoveOutput { output: output() })
                    .unwrap();
                wakes.wake().unwrap();
                Some(engine)
            }
            End::EngineStops => {
                drop(engine);
                None
            }
        };
        assert_eq!(
            packets(&socket, THEN_TERMINATED.len()),
            THEN_TERMINATED,
            "{end:?}"
        );
        drop(running);
        nothing_more(&socket);
    }
}

// proves: f-reroute
#[test]
fn a_shorter_reused_route_terminates_only_the_universe_it_leaves() {
    let (socket, kind) = stream::receiver(Color::Rgbw);
    let mut opened = false;
    let (_engine, mut sender, wakes) = Engine::start_stepped(
        Universes::new(2).unwrap(),
        Box::new(move |kind| {
            if mem::replace(&mut opened, true) {
                return Err(io::Error::other("a second open"));
            }
            sacn_device(kind)
        }),
    )
    .unwrap();
    wakes.hold().unwrap();
    sender.send(set(kind, 2)).unwrap();
    let at = two_frames(&wakes, &socket);
    let Begun::Opening(opening) = sender.begin(set(kind, 1), &[]).unwrap() else {
        panic!("the shorter route needs a new lane");
    };
    wakes.wake_at(at).unwrap(); // Let the reuse probe reach the reclaimer.
    sender
        .finish(opening.open())
        .expect("the reuse probe came late: the engine opened a second device");
    // (universe, sequence, options, slots) of each packet, frame by frame
    let frames: [&[Packet]; 4] = [
        &[(1, 2, 0, 512), (2, 2, TERMINATED, 0)],
        &[(1, 3, 0, 512), (2, 3, TERMINATED, 0)],
        &[(1, 4, 0, 512), (2, 4, TERMINATED, 0)],
        &[(1, 5, 0, 512)],
    ];
    for frame in frames {
        wakes.wake().unwrap();
        assert_eq!(packets(&socket, frame.len()), frame);
    }
    nothing_more(&socket);
}

/// A real device that writes its first take and the end of its terminate to one log.
struct Logged {
    name: &'static str,
    device: Box<dyn Device>,
    taken: bool,
    log: Arc<Mutex<Vec<String>>>,
}

impl Device for Logged {
    fn take(&mut self, stream: &[u8]) -> Outcome {
        if !mem::replace(&mut self.taken, true) {
            self.log
                .lock()
                .unwrap()
                .push(format!("first take {}", self.name));
        }
        self.device.take(stream)
    }

    fn terminate(&mut self) {
        self.device.terminate();
        self.log
            .lock()
            .unwrap()
            .push(format!("terminate {} done", self.name));
    }
}

// proves: f-reroute
#[test]
fn another_kind_starts_after_the_old_stream_ended() {
    let (x, x_kind) = stream::receiver(Color::Rgbw);
    let (y, y_kind) = stream::receiver(Color::Rgbw);
    let log = Arc::new(Mutex::new(Vec::new()));
    let logs = Arc::clone(&log);
    let (_engine, mut sender, wakes) = Engine::start_stepped(
        Universes::new(2).unwrap(),
        Box::new(move |kind| {
            Ok(Box::new(Logged {
                name: if kind == x_kind { "X" } else { "Y" },
                device: sacn_device(kind)?,
                taken: false,
                log: Arc::clone(&logs),
            }))
        }),
    )
    .unwrap();
    wakes.hold().unwrap();
    sender.send(set(x_kind, 2)).unwrap();
    two_frames(&wakes, &x);
    let Begun::Opening(opening) = sender.begin(set(y_kind, 2), &[]).unwrap() else {
        panic!("another kind needs a new lane");
    };
    sender.finish(opening.open()).unwrap();
    wakes.wake().unwrap();
    assert_eq!(packets(&y, 1), [(1, 0, 0, 512)]);
    assert_eq!(
        *log.lock().unwrap(),
        ["first take X", "terminate X done", "first take Y"]
    );
    assert_eq!(packets(&x, THEN_TERMINATED.len()), THEN_TERMINATED);
    nothing_more(&x);
}

#[derive(Clone, Copy)]
enum Take {
    Accepts,
    /// Reports `Failed` and does not reconnect itself: the engine reopens it.
    Fails,
    Panics,
}

#[derive(Default)]
struct Counts {
    takes: AtomicUsize,
    terminates: AtomicUsize,
}

struct Counting {
    take: Take,
    counts: Arc<Counts>,
}

impl Device for Counting {
    fn take(&mut self, _: &[u8]) -> Outcome {
        self.counts.takes.fetch_add(1, Ordering::AcqRel);
        match self.take {
            Take::Accepts => Outcome::Accepted,
            Take::Fails => Outcome::Failed,
            Take::Panics => panic!("the device unwinds in take"),
        }
    }

    fn terminate(&mut self) {
        self.counts.terminates.fetch_add(1, Ordering::AcqRel);
    }
}

/// Wakes the engine until the device took a frame.
fn until_taken(wakes: &Wakes, counts: &Counts) {
    let started = Instant::now();
    while counts.takes.load(Ordering::Acquire) == 0 {
        assert!(started.elapsed() < HANG_GUARD, "hang: no frame taken"); // guard
        wakes.wake().unwrap();
    }
}

fn remove(sender: &mut Sender, wakes: &Wakes) {
    sender
        .send(Command::RemoveOutput { output: output() })
        .unwrap();
    wakes.wake().unwrap();
}

/// A reroute carries the loss of the first device: the engine reopens it through the opener.
fn reopen_after_a_failure(sender: &mut Sender, wakes: &Wakes, devices: &[Arc<Counts>]) {
    until_taken(wakes, &devices[0]);
    let at = wakes.wake().unwrap();
    let Begun::Opening(opening) = sender.begin(set(COUNTED, 2), &[]).unwrap() else {
        panic!("the longer route needs a new lane");
    };
    wakes.wake_at(at).unwrap(); // Let the reuse probe reach the reclaimer.
    sender.finish(opening.open()).unwrap();
    until_taken(wakes, &devices[1]);
}

fn unwind_then_remove(sender: &mut Sender, wakes: &Wakes, devices: &[Arc<Counts>]) {
    until_taken(wakes, &devices[0]);
    remove(sender, wakes);
}

fn remove_before_the_first_frame(sender: &mut Sender, wakes: &Wakes, _: &[Arc<Counts>]) {
    remove(sender, wakes);
}

/// The counting cases send to no socket.
const COUNTED: OutputKind = OutputKind::Ddp {
    address: SocketAddrV4::new(Ipv4Addr::LOCALHOST, 4048),
    color: Color::Rgbw,
};

type Steps = fn(&mut Sender, &Wakes, &[Arc<Counts>]);

/// The case, the devices the opener gives in order, the steps, and the first device: took a
/// frame, terminate calls.
type Case = (&'static str, &'static [Take], Steps, (bool, usize));

// proves: f-reroute
#[test]
fn only_a_served_device_that_did_not_unwind_or_get_replaced_terminates() {
    // The engine stops after the steps; an open past the list fails.
    let cases: [Case; 3] = [
        (
            "reopen after a failure",
            &[Take::Fails, Take::Accepts],
            reopen_after_a_failure,
            (true, 0),
        ),
        (
            "unwound in take, then removed",
            &[Take::Panics],
            unwind_then_remove,
            (true, 0),
        ),
        (
            "never served",
            &[Take::Accepts],
            remove_before_the_first_frame,
            (false, 1),
        ),
    ];
    for (case, takes, steps, expected) in cases {
        let devices: Vec<Arc<Counts>> = takes.iter().map(|_| Arc::default()).collect();
        let mut opens = takes.iter().copied().zip(devices.clone());
        let (engine, mut sender, wakes) = Engine::start_stepped(
            Universes::new(2).unwrap(),
            Box::new(move |_| match opens.next() {
                Some((take, counts)) => Ok(Box::new(Counting { take, counts })),
                None => Err(io::ErrorKind::NotFound.into()),
            }),
        )
        .unwrap();
        wakes.hold().unwrap();
        sender.send(set(COUNTED, 1)).unwrap();
        steps(&mut sender, &wakes, &devices);
        drop(engine);
        let first = &devices[0];
        assert_eq!(
            (
                first.takes.load(Ordering::Acquire) > 0,
                first.terminates.load(Ordering::Acquire)
            ),
            expected,
            "{case}"
        );
    }
}
