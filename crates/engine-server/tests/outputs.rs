//! An output is a thing of the show: a name, a device or none, and its universes. The devices follow the
//! show. Each test reads the DMX values at fake devices, from a request of a client.

mod common;

use common::{Socket, advance, answer, command, connect, send, serve_virtual};
use engine_core::{Outcome, OutputKind, Universes};
use engine_server::{Virtual, serve_on, show};
use futures_util::future::join_all;
use outputs::Device;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use tokio::net::UdpSocket;

const A: &str = "10.0.0.1:4048";
const B: &str = "10.0.0.2:4048";
const C: &str = "10.0.0.3:4048";

/// The frames that each device got, by its address, and the devices that do not open.
#[derive(Clone, Default)]
struct Devices {
    frames: Arc<Mutex<BTreeMap<String, Vec<Vec<u8>>>>>,
    broken: Arc<Mutex<BTreeSet<String>>>,
}

struct Fake(String, Devices);

impl Device for Fake {
    fn reconnects_itself(&self) -> bool {
        true
    }
    fn take(&mut self, stream: &[u8]) -> Outcome {
        let mut frames = self.1.frames.lock().unwrap();
        frames
            .entry(self.0.clone())
            .or_default()
            .push(stream.to_vec());
        drop(frames);
        common::changed();
        Outcome::Accepted
    }
}

impl Devices {
    fn count(&self, at: &str) -> usize {
        self.frames.lock().unwrap().get(at).map_or(0, Vec::len)
    }
    /// The first 3 channels of the last frame.
    fn last(&self, at: &str) -> Option<[u8; 3]> {
        let frames = self.frames.lock().unwrap();
        frames.get(at)?.last()?.first_chunk().copied()
    }
}

async fn start(universes: u16) -> (SocketAddr, Socket, Devices) {
    let devices = Devices::default();
    let open = devices.clone();
    let (engine, sender, clock) = Virtual::start_with(
        Universes::new(universes).unwrap(),
        Box::new(move |kind| {
            let OutputKind::Ddp { address, .. } = kind else {
                return Err(io::Error::other("no such device"));
            };
            if open.broken.lock().unwrap().contains(&address.to_string()) {
                return Err(io::Error::other("it does not open"));
            }
            Ok(Box::new(Fake(address.to_string(), open.clone())) as Box<dyn Device>)
        }),
    )
    .unwrap();
    let address = serve_virtual(engine, sender, clock, None).await;
    let mut client = connect(address).await;
    let light = json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": 200}});
    assert_eq!(command(&mut client, light).await, "Accepted");
    (address, client, devices)
}

fn ddp(address: &str) -> Value {
    json!({"Ddp": {"address": address, "color": "Rgb"}})
}

fn put(new: u32, fields: Value) -> Value {
    json!({"Put": {"new": new, "is": {"Output": fields}}})
}

fn set(id: u64, to: Value) -> Value {
    json!({"Set": {"of": {"kind": "Output", "id": id}, "to": to}})
}

/// The ids of the outputs that these edits make, as 1 change.
async fn change(client: &mut Socket, edits: Value) -> Vec<u64> {
    send(client, &json!({"Change": {"edits": edits}})).await;
    let reply = answer(client).await;
    let made = reply["Made"]["made"].as_array();
    let made = made.unwrap_or_else(|| panic!("{reply}"));
    made.iter().map(|of| of["id"].as_u64().unwrap()).collect()
}

/// The records of the outputs of the show, for a client of its own: a client that asked for them also
/// gets each change.
async fn records(address: SocketAddr) -> Vec<Value> {
    let mut client = connect(address).await;
    send(&mut client, &json!("Things")).await;
    let all = answer(&mut client).await["Things"]["things"].take();
    let all = all.as_array().unwrap().iter();
    all.filter_map(|thing| thing["is"].get("Output").cloned())
        .collect()
}

async fn states(client: &mut Socket) -> Vec<(Value, Value)> {
    send(client, &json!("Query")).await;
    let devices = answer(client).await["Picture"]["devices"].take();
    let used = devices
        .as_array()
        .unwrap()
        .iter()
        .filter(|each| !each["output"].is_null());
    used.map(|each| (each["output"].clone(), each["state"].clone()))
        .collect()
}

const LIT: Option<[u8; 3]> = Some([200, 0, 0]);
const DARK: Option<[u8; 3]> = Some([0, 0, 0]);

#[tokio::test(flavor = "multi_thread")]
async fn the_devices_follow_the_outputs_of_the_show_and_undo_gives_each_one_back() {
    let (address, mut client, devices) = start(4).await;
    let made = change(
        &mut client,
        json!([
            put(
                1,
                json!({"name": "Truss", "device": ddp(A), "universes": [1]})
            ),
            put(2, json!({"device": ddp(C), "universes": [1]}))
        ]),
    )
    .await;
    advance(address, 100).await;
    assert_eq!((devices.last(A), devices.last(C)), (LIT, LIT));

    // a new name changes no frame and opens nothing
    change(
        &mut client,
        json!([set(made[0], json!({"name": "Front truss"}))]),
    )
    .await;
    let now = records(address).await;
    assert_eq!(
        (&now[0]["name"], &now[0]["number"]),
        (&json!("Front truss"), &json!(1))
    );
    let before = devices.count(A);
    advance(address, 100).await;
    assert!(devices.count(A) > before);

    // another address: A ends, B has the light, and C goes on
    change(
        &mut client,
        json!([set(made[0], json!({"device": ddp(B)}))]),
    )
    .await;
    advance(address, 100).await;
    let (ended, others) = (devices.count(A), devices.count(C));
    advance(address, 100).await;
    assert_eq!((devices.last(B), devices.last(C)), (LIT, LIT));
    assert_eq!(devices.count(A), ended, "A gets no more frames");
    assert!(devices.count(C) > others);

    // Undo: the address, the name, then both outputs of the 1 change
    assert_eq!(command(&mut client, json!("Undo")).await, "Accepted");
    advance(address, 100).await;
    let ended = devices.count(B);
    advance(address, 100).await;
    assert_eq!((devices.last(A), devices.count(B)), (LIT, ended));
    assert_eq!(command(&mut client, json!("Undo")).await, "Accepted");
    assert_eq!(command(&mut client, json!("Undo")).await, "Accepted");
    advance(address, 100).await;
    // the last frame of a removed output comes after the answer
    common::until(|| (devices.last(A), devices.last(C)) == (DARK, DARK));
    assert_eq!(records(address).await, Vec::<Value>::new());
    assert_eq!(command(&mut client, json!("Redo")).await, "Accepted");
    advance(address, 100).await;
    assert_eq!((devices.last(A), devices.last(C)), (LIT, LIT));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_output_can_have_no_device_and_a_device_that_does_not_open_stops_no_other_output() {
    let (address, mut client, devices) = start(4).await;
    devices.broken.lock().unwrap().insert(B.to_owned());
    let made = change(
        &mut client,
        json!([
            put(1, json!({"universes": [1]})),
            put(2, json!({"device": ddp(B), "universes": [1]})),
            put(3, json!({"device": ddp(A), "universes": [1]}))
        ]),
    )
    .await;
    advance(address, 100).await;
    assert_eq!((devices.last(A), devices.count(B)), (LIT, 0));
    assert!(
        states(&mut client)
            .await
            .contains(&(json!(2), json!("Lost")))
    );
    // the output with no device gets one
    change(
        &mut client,
        json!([set(made[0], json!({"device": ddp(C)}))]),
    )
    .await;
    advance(address, 100).await;
    assert_eq!(devices.last(C), LIT);

    // 2 changes with no wait between them: the later one is at the device
    for to in [B, A, C] {
        send(
            &mut client,
            &json!({"Change": {"edits": [set(made[2], json!({"device": ddp(to)}))]}}),
        )
        .await;
    }
    for _ in 0..3 {
        assert!(answer(&mut client).await.get("Made").is_some());
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_opens_for_1_output_and_goes_to_the_other_one_with_no_dark_frame() {
    let (address, mut client, devices) = start(4).await;
    let made = change(
        &mut client,
        json!([put(1, json!({"device": ddp(A), "universes": [1]}))]),
    )
    .await;
    change(
        &mut client,
        json!([put(1, json!({"device": ddp(A), "universes": [2]}))]),
    )
    .await;
    advance(address, 200).await;
    let all_lit = |devices: &Devices| {
        devices.frames.lock().unwrap()[A]
            .iter()
            .skip(1)
            .all(|frame| frame[0] == 200)
    };
    assert!(all_lit(&devices), "only the first output sends");
    assert_eq!(
        states(&mut client).await,
        [(json!(1), json!("Opening")), (json!(2), json!("InUse"))]
    );
    // the second output sends universe 1 too, and gets the device when the first one goes
    let second = records(address).await.len();
    assert_eq!(second, 2);
    let universes =
        json!({"SetOutput": {"output": 2, "kind": ddp(A), "universes": [1], "rate": null}});
    assert_eq!(command(&mut client, universes).await, "Accepted");
    change(
        &mut client,
        json!([{"Remove": {"kind": "Output", "id": made[0]}}]),
    )
    .await;
    advance(address, 200).await;
    assert!(all_lit(&devices), "no dark frame between the 2 outputs");
    assert_eq!(
        command(&mut client, json!({"RemoveOutput": {"output": 2}})).await,
        "Accepted"
    );
    advance(address, 100).await;
    common::until(|| devices.last(A) == DARK);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_show_has_as_many_outputs_as_the_operator_adds() {
    let (address, mut client, devices) = start(1).await;
    let at = |n: u32| format!("10.0.{}.{}:4048", n / 200, n % 200 + 1);
    for n in 0..40 {
        let add = json!({"AddOutput": {"kind": ddp(&at(n)), "universes": [1]}});
        assert_eq!(
            command(&mut client, add).await,
            "Accepted",
            "output {}",
            n + 1
        );
    }
    advance(address, 100).await;
    for n in 0..40 {
        assert_eq!(devices.last(&at(n)), LIT, "output {}", n + 1);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_universe_goes_from_1_output_to_another_one_in_1_change() {
    let (address, mut client, devices) = start(4).await;
    let made = change(
        &mut client,
        json!([
            put(1, json!({"device": ddp(A), "universes": [1, 2]})),
            put(2, json!({"device": ddp(B)}))
        ]),
    )
    .await;
    advance(address, 100).await;
    assert_eq!((devices.last(A), devices.last(B)), (LIT, DARK));
    let to = |a: Value, b: Value| {
        json!([
            set(made[1], json!({"universes": b})),
            set(made[0], json!({"universes": a}))
        ])
    };
    change(&mut client, to(json!([2]), json!([1]))).await;
    advance(address, 100).await;
    assert_eq!((devices.last(A), devices.last(B)), (DARK, LIT));
    change(&mut client, to(json!([1]), json!([2]))).await;
    advance(address, 100).await;
    assert_eq!((devices.last(A), devices.last(B)), (LIT, DARK));
}

/// The next change comes before the last switch is at the device, because no engine frame runs between
/// them.
#[tokio::test(flavor = "multi_thread")]
async fn quick_changes_of_an_output_all_get_to_its_device() {
    let (address, mut client, devices) = start(4).await;
    let made = change(&mut client, json!([put(1, json!({"device": ddp(A)}))])).await;
    for universes in [
        json!([1]),
        json!([]),
        json!([2, 1]),
        json!([]),
        json!([1, 2]),
    ] {
        let to = set(made[0], json!({"universes": universes}));
        change(&mut client, json!([to])).await;
    }
    let second = change(&mut client, json!([put(1, json!({"device": ddp(B)}))])).await;
    for _ in 0..3 {
        for (of_a, of_b) in [(json!([2]), json!([1])), (json!([1, 2]), json!([]))] {
            let edits = json!([
                set(second[0], json!({"universes": of_b})),
                set(made[0], json!({"universes": of_a}))
            ]);
            change(&mut client, edits).await;
        }
    }
    change(
        &mut client,
        json!([set(second[0], json!({"universes": [1]}))]),
    )
    .await;
    advance(address, 100).await;
    assert_eq!((devices.last(A), devices.last(B)), (LIT, LIT));
}

/// A device on the network that keeps the last value of each channel, as an LED controller and an Art-Net
/// node do.
struct Receiver {
    socket: UdpSocket,
    channels: Vec<u8>,
}

impl Receiver {
    async fn new() -> Self {
        Self {
            socket: UdpSocket::bind("127.0.0.1:0").await.unwrap(),
            channels: vec![0; 3 * 512],
        }
    }

    fn kind(&self, protocol: &str) -> Value {
        let address = self.socket.local_addr().unwrap();
        match protocol {
            "DDP" => json!({"Ddp": {"address": address, "color": "Rgb"}}),
            _ => json!({"ArtNet": {"address": address, "first": 0}}),
        }
    }

    /// Channel 1 of each of its 3 universes.
    fn first_channels(&self) -> [u8; 3] {
        [0, 512, 1024].map(|at| self.channels[at])
    }

    /// Takes packets until channel 1 of each universe is `wanted`. A universe that has its value before
    /// keeps it. When `loses`, the network loses the first frame that changes a value.
    async fn until(&mut self, wanted: [u8; 3], mut loses: bool) {
        let before = self.first_channels();
        let mut lost = None;
        let mut packet = [0; 2048];
        while self.first_channels() != wanted {
            let size = self.socket.recv(&mut packet).await.unwrap();
            let (frame, at, data) = if packet.starts_with(b"Art-Net") {
                (packet[12], usize::from(packet[14]) * 512, &packet[18..size])
            } else {
                let at = u32::from_be_bytes(packet[4..8].try_into().unwrap());
                (packet[1], at as usize, &packet[10..size])
            };
            let channels = &mut self.channels[at..at + data.len()];
            if loses && channels != data {
                (loses, lost) = (false, Some(frame));
            }
            if lost == Some(frame) {
                continue;
            }
            lost = None;
            channels.copy_from_slice(data);
            for ((was, now), wanted) in before.iter().zip(self.first_channels()).zip(wanted) {
                assert!(*was != wanted || now == wanted, "{was} changed to {now}");
            }
        }
    }
}

/// The first output has the universes 1 to 3, and the second one has none. The operator does `reason`, and
/// the receivers of both outputs get to the values `first` and `second`, also when 1 frame is lost.
async fn loses_universes(protocol: &str, reason: &str, first: [u8; 3], second: [u8; 3]) {
    let folder = tempfile::tempdir().unwrap();
    let file = |name: &str| folder.path().join(name).with_extension("bossylights");
    let (engine, sender, clock) = Virtual::start(Universes::new(4).unwrap()).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let locator = show::Source::Locator(folder.path().join("show-location"));
    let server = tokio::spawn(serve_on(
        listener,
        engine,
        sender,
        Some(clock),
        None,
        Some(locator),
    ));
    let mut client = connect(address).await;
    let (mut a, mut b) = (Receiver::new().await, Receiver::new().await);
    let made = change(
        &mut client,
        json!([
            put(1, json!({"device": a.kind(protocol), "universes": [1]})),
            put(2, json!({"device": b.kind(protocol)}))
        ]),
    )
    .await;
    for name in ["One", "Three"] {
        send(&mut client, &json!({"SaveShowAs": {"path": file(name)}})).await;
        assert_eq!(answer(&mut client).await, "Accepted");
    }
    for universe in 1..=3 {
        let light = json!({"SetChannel": {
            "channel": {"universe": universe, "address": 1}, "value": 10 * universe,
        }});
        assert_eq!(command(&mut client, light).await, "Accepted");
    }
    change(
        &mut client,
        json!([set(made[0], json!({"universes": [1, 2, 3]}))]),
    )
    .await;
    advance(address, 100).await;
    a.until([10, 20, 30], false).await;

    let edits = match reason {
        "Disconnect" => json!([set(made[0], json!({"universes": []}))]),
        "Disconnect universe 2" => json!([set(made[0], json!({"universes": [1, 3]}))]),
        "Universe 3 to the other output" => json!([
            set(made[0], json!({"universes": [1, 2]})),
            set(made[1], json!({"universes": [3]}))
        ]),
        "Another address" => json!([
            {"Remove": {"kind": "Output", "id": made[1]}},
            set(made[0], json!({"device": b.kind(protocol)}))
        ]),
        "Remove output" => json!([{"Remove": {"kind": "Output", "id": made[0]}}]),
        _ => Value::Null,
    };
    match reason {
        _ if !edits.is_null() => drop(change(&mut client, edits).await),
        "Quit" => {
            send(&mut client, &json!("Stop")).await;
            assert_eq!(answer(&mut client).await, "Stopping");
            drop(client);
            drop(server.await.unwrap().unwrap());
        }
        _ => {
            let request = match reason {
                "Undo" => json!({"Send": {"command": "Undo", "show_id": null}}),
                "New show" => json!({"NewShow": {"path": file("New")}}),
                _ => json!({"OpenShow": {"path": file("One")}}),
            };
            send(&mut client, &request).await;
            assert_eq!(answer(&mut client).await, "Accepted", "{reason}");
        }
    }
    if reason != "Quit" {
        advance(address, 500).await;
    }
    a.until(first, true).await;
    b.until(second, true).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_output_sends_0_to_each_universe_that_it_loses() {
    const DARK: [u8; 3] = [0; 3];
    for protocol in ["DDP", "Art-Net"] {
        let rows = [
            ("Disconnect", DARK, DARK),
            ("Disconnect universe 2", [10, 30, 0], DARK),
            ("Universe 3 to the other output", [10, 20, 0], [30, 0, 0]),
            ("Another address", DARK, [10, 20, 30]),
            ("Remove output", DARK, DARK),
            ("Undo", [10, 0, 0], DARK),
            ("New show", DARK, DARK),
            ("Another show with fewer universes", DARK, DARK),
            ("Quit", DARK, DARK),
        ];
        join_all(rows.map(|(reason, a, b)| loses_universes(protocol, reason, a, b))).await;
    }
}
