//! #197: the outputs on the wire, checked against real DMX. The tick runs on a clock the
//! test steps one 30 Hz wake at a time (`engine/src/wake.rs`); a fake DMX USB Pro writes
//! each frame to a fake serial port the test decodes, and fails while told to.

use crate::wire_common as common;

use common::{Heard, Socket, command, connect, send, serve};
use engine::{Engine, Event, Open, Wakes};
use engine_core::{Adapter, Outcome, OutputKind, Universes};
use futures_util::StreamExt;
use outputs::Device;
use outputs::Reading;
use outputs::dmx_usb_pro::DmxUsbPro;
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;
use tokio::task::block_in_place;

const PERIOD: Duration = Duration::from_nanos(1_000_000_000 / 30);
const LATE: Duration = Duration::from_millis(2);
const ON_TIME: Duration = Duration::ZERO;
const LEVEL: u8 = 91;
/// The most wakes until the view Engine has what a test waits for: 3 s of engine time.
const WAKES: usize = 90;

/// What every fake adapter did, by output slot, and whether they all fail now.
#[derive(Default)]
struct Devices {
    fail: AtomicBool,
    fail_only: AtomicUsize,
    took: [AtomicUsize; 16],
    accepted: [AtomicUsize; 16],
}

/// A fake DMX USB Pro for output `slot + 1`: adapter 1 writes to the fake port the test
/// reads, the others to nothing. Fails every frame while `fail` is set.
struct Flaky {
    port: Option<DmxUsbPro>,
    slot: usize,
    devices: Arc<Devices>,
}

impl Device for Flaky {
    fn reading(&self) -> Reading {
        self.port
            .as_ref()
            .map_or_else(Reading::default, Device::reading)
    }

    fn take(&mut self, frame: &[u8]) -> Outcome {
        let fails = self.devices.fail.load(Ordering::SeqCst)
            || self.devices.fail_only.load(Ordering::SeqCst) == self.slot + 1;
        let outcome = if fails {
            Outcome::Failed
        } else {
            self.port
                .as_mut()
                .map_or(Outcome::Accepted, |port| port.take(frame))
        };
        if outcome == Outcome::Accepted {
            self.devices.accepted[self.slot].fetch_add(1, Ordering::SeqCst);
        }
        self.devices.took[self.slot].fetch_add(1, Ordering::SeqCst);
        common::changed();
        outcome
    }
}

/// Adapter 1's widget `answers` label 3 with this break, mark and rate, or never.
fn open(heard: Heard, devices: Arc<Devices>, answers: Option<[u8; 3]>) -> Open {
    Box::new(move |kind| {
        let OutputKind::DmxUsbPro { adapter } = kind else {
            return outputs::open(kind);
        };
        let find = || common::find_answering(Some(heard.clone()), answers);
        let port = (adapter == Adapter::FIRST)
            .then(|| DmxUsbPro::open(find()))
            .transpose()?;
        if let Some(pro) = &port {
            crate::output_common::until_answered(pro);
        }
        Ok(Box::new(Flaky {
            port,
            slot: usize::from(adapter.number() - 1),
            devices: Arc::clone(&devices),
        }) as Box<dyn Device>)
    })
}

/// The DMX wire's source: over the patched slots, or the whole universe with none. The
/// widget answered the API's defaults (#293: a widget that never answers is refused).
const PATCHED: &str = "Dmx512AdapterRead";

/// What follows a DMX USB Pro's handoff (#318 P1c), worked by hand: 518 bytes x 11 bits
/// at 500,000 baud, 11,396 µs; the widget answered the default 40 frames a second, 25,000 µs; the
/// light's slot n ends at 96.03 + 10.67 + (n + 1) x 44 µs (DMX512, ENTTEC API p.3):
/// slot 1 at 194.7, slot 50 at 2,350.7, slot 102 at 4,638.7, slot 512 at 22,678.7.
fn usb_after_handoff(wire_low: u32, wire_high: u32, wire: &str) -> Value {
    usb_parts((25_000, "AdapterRead"), (wire_low, wire_high, wire))
}

/// The parts of a DMX USB Pro: the wait for the widget's frame (its high end, source) and
/// the DMX wire (low, high, source).
fn usb_parts(
    (frame_high, frame): (u32, &str),
    (wire_low, wire_high, wire): (u32, u32, &str),
) -> Value {
    let computed = |low: u32, high: u32, source| json!({"Computed": {"low_us": low, "high_us": high, "source": source}});
    json!([
        {"stage": "HostToAdapter", "span": "NotKnown"},
        {"stage": "SerialLink", "span": computed(11_396, 11_396, "Baud")},
        {"stage": "AdapterFrame", "span": computed(0, frame_high, frame)},
        {"stage": "DmxWire", "span": computed(wire_low, wire_high, wire)},
        {"stage": "SlotGap", "span": "NotKnown"},
    ])
}

fn status(state: &Value, output: usize) -> &Value {
    &state["outputs"][output]["status"]
}

fn reconnecting(status: &Value) -> bool {
    status.get("Reconnecting").is_some()
}

/// A subscribed connection: the newest frame it was shown, and each kind of status of output 1.
struct Watcher {
    socket: Socket,
    frame: u64,
    state: Value,
    /// Each kind that is not the one before.
    statuses: Vec<String>,
}

impl Watcher {
    /// Subscribes `socket`. Its first `Picture`.
    async fn subscribe(mut socket: Socket) -> (Self, Value) {
        send(&mut socket, &json!("Subscribe")).await;
        let mut watcher = Self {
            socket,
            frame: 0,
            state: Value::Null,
            statuses: vec![],
        };
        loop {
            let reply = watcher.next().await;
            if reply.get("Picture").is_some() {
                return (watcher, reply);
            }
        }
    }

    async fn next(&mut self) -> Value {
        self.read().await.expect("the connection ended")
    }

    /// The next message, or `None` when the connection ended.
    async fn read(&mut self) -> Option<Value> {
        let message = self.socket.next().await?.unwrap();
        let reply: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
        if let Some(shown) = reply.get("Picture").or_else(|| reply.get("Changed")) {
            self.frame = shown["state"]["frame"].as_u64().unwrap();
            self.state = shown["state"].clone();
            let status = &self.state["outputs"][0]["status"];
            let named = status.as_object().and_then(|object| object.keys().next());
            if let Some(kind) = status.as_str().or(named.map(String::as_str))
                && self.statuses.last().map(String::as_str) != Some(kind)
            {
                self.statuses.push(kind.into());
            }
        }
        Some(reply)
    }

    /// Reads until `done`.
    async fn until(&mut self, what: &str, done: impl Fn(&Self) -> bool) {
        while !done(self) {
            if self.read().await.is_none() {
                panic!("{what}: the connection ended: frame {}", self.frame);
            }
        }
    }

    /// What follows the handoff of output `output`, as the view Engine has it now.
    async fn after_handoff(&mut self, output: usize) -> Value {
        send(&mut self.socket, &json!({"Engine": {}})).await;
        loop {
            let reply = self.next().await;
            if let Some(view) = reply.get("Engine") {
                let parts = view["parts"].as_array().into_iter().flatten();
                let mut outputs = parts.filter(|part| part["kind"] == "output");
                let part = outputs.find(|part| part["number"] == json!(output));
                return part.map_or(Value::Null, |part| part["after_handoff"].clone());
            }
        }
    }
}

/// A served engine on a stepped clock with fake USB Pro outputs at 30 Hz.
struct Rig {
    wakes: Wakes,
    /// Sends the commands; never subscribed.
    desk: Socket,
    watcher: Watcher,
    devices: Arc<Devices>,
    heard: Heard,
    outputs: usize,
    /// Each output's due hand-overs, `(due, at)`.
    handed: Vec<Vec<(Duration, Duration)>>,
    /// The due time of output 1's last frame.
    due: Duration,
}

impl Rig {
    /// Held before its first wake; the watcher subscribed. Its first `Picture`.
    async fn start() -> (Self, Value) {
        Self::start_answering(Some(common::DEFAULTS)).await
    }

    /// [`Rig::start`], adapter 1's widget answering label 3 with `answers`.
    async fn start_answering(answers: Option<[u8; 3]>) -> (Self, Value) {
        let heard = Heard::default();
        let devices = Arc::new(Devices::default());
        let (engine, sender, wakes) = Engine::start_stepped(
            Universes::new(1).unwrap(),
            open(Arc::clone(&heard), Arc::clone(&devices), answers),
        )
        .unwrap();
        let address = serve(engine, sender, None).await;
        let desk = connect(address).await;
        block_in_place(|| wakes.hold()).unwrap();
        let (watcher, picture) = Watcher::subscribe(connect(address).await).await;
        let rig = Self {
            wakes,
            desk,
            watcher,
            devices,
            heard,
            outputs: 0,
            handed: vec![],
            due: Duration::ZERO,
        };
        (rig, picture)
    }

    async fn level(&mut self, level: u8) {
        let set = json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": level}});
        assert_eq!(command(&mut self.desk, set).await, json!("Accepted"));
    }

    /// Outputs 1 to `outputs` on adapters 1 to `outputs`, then wakes on time until each
    /// was handed its first frame.
    async fn attach(&mut self, outputs: usize) {
        for output in 1..=outputs {
            let set = json!({"SetOutput": {
                "output": output, "kind": {"DmxUsbPro": {"adapter": output}},
                "universes": {"first": 1, "count": 1}, "rate": "30",
            }});
            assert_eq!(command(&mut self.desk, set).await, json!("Accepted"));
        }
        self.outputs = outputs;
        self.handed = vec![vec![]; outputs];
        while self.handed.iter().any(Vec::is_empty) {
            block_in_place(|| self.wakes.wake()).unwrap();
            self.after().await;
        }
        self.due = self.handed[0][0].0;
    }

    /// The next wake of output 1, `late` after its due time. Its frame time.
    async fn step(&mut self, late: Duration) -> Duration {
        self.due += PERIOD;
        let at = block_in_place(|| self.wakes.wake_at(self.due + late)).unwrap();
        assert_eq!(at, self.due + late);
        self.after().await;
        assert_eq!(self.handed[0].last(), Some(&(self.due, at)));
        at
    }

    /// Wait for the DMX writes and the reader.
    async fn after(&mut self) {
        for event in self.wakes.events() {
            if let Event::Handed { output, due, at } = event {
                self.handed[output.slot()].push((due, at));
            }
        }
        self.drain();
        let woke = self.wakes.woke();
        self.watcher
            .until(&format!("the reader read wake {woke}"), |w| w.frame >= woke)
            .await;
    }

    /// Wakes on time until the view Engine has `parts` as what follows the handoff of output
    /// `output`.
    async fn follows(&mut self, output: usize, parts: &Value) {
        for _ in 0..WAKES {
            if self.watcher.after_handoff(output).await == *parts {
                return;
            }
            self.step(ON_TIME).await;
        }
        let seen = self.watcher.after_handoff(output).await;
        assert_eq!(seen, *parts, "what follows the handoff of output {output}");
    }

    /// Waits until every adapter took each frame it was handed, and the fake port got
    /// each one adapter 1 accepted.
    fn drain(&self) {
        block_in_place(|| {
            common::until(|| {
                let took = (0..self.outputs).all(|slot| {
                    self.devices.took[slot].load(Ordering::SeqCst) == self.handed[slot].len()
                });
                let accepted = self.devices.accepted[0].load(Ordering::SeqCst);
                took && self.heard.lock().unwrap().len() == accepted
            });
        });
    }

    fn fail(&self, fail: bool) {
        self.devices.fail.store(fail, Ordering::SeqCst);
    }

    /// Channel 1 of each frame on the wire.
    fn wire(&self) -> Vec<u8> {
        self.heard.lock().unwrap().iter().map(|c| c[0]).collect()
    }

    async fn stop(mut self) {
        send(&mut self.desk, &json!("Stop")).await;
    }
}

// proves: f-health
#[tokio::test(flavor = "multi_thread")]
async fn an_output_names_what_follows_its_handoff_for_its_kind_and_patched_slots() {
    let (mut rig, _) = Rig::start().await;
    for (fixture, address) in [(1, 1), (2, 48)] {
        let strip = json!({"PatchStrip": {"name": "Pixel", "pixels": 1, "color": "Rgb",
            "at": {"universe": 1, "address": address}}});
        let patched = json!({"Patched": {"fixture": fixture}});
        assert_eq!(command(&mut rig.desk, strip).await, patched);
    }
    rig.attach(1).await;
    let red = json!({"SetColour": {"target": {"Fixture": {"fixture": 1}},
        "red": 65535, "green": 0, "blue": 0}});
    let reply = command(&mut rig.desk, red).await;
    assert!(reply.get("Grabbed").is_some(), "{reply}");
    rig.step(ON_TIME).await;
    assert_eq!(rig.wire().last(), Some(&255), "the press on the wire");
    rig.follows(1, &usb_after_handoff(194, 2_351, PATCHED))
        .await;

    let moved = json!({"Move": {"fixture": 2, "at": {"universe": 1, "address": 100}}});
    assert_eq!(command(&mut rig.desk, moved).await, json!("Accepted"));
    rig.follows(1, &usb_after_handoff(194, 4_639, PATCHED))
        .await;

    let udp = std::net::UdpSocket::bind("127.0.0.1:0").unwrap();
    let ddp = json!({"SetOutput": {"output": 2,
        "kind": {"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}},
        "universes": {"first": 1, "count": 1}, "rate": "30"}});
    assert_eq!(command(&mut rig.desk, ddp).await, json!("Accepted"));
    // output 2's hand-overs: kept, never drained, its device is no fake adapter
    rig.handed.push(vec![]);
    let network = json!([{"stage": "NetworkAndController", "span": "NotKnown"}]);
    rig.follows(2, &network).await;
    rig.follows(1, &usb_after_handoff(194, 4_639, PATCHED))
        .await;
    rig.stop().await;
}

/// #318 P1c2: a widget that answers label 3 with break 20, mark 4 and rate 30 has its own
/// numbers in what follows its handoff, worked by hand: a frame every 1 s / 30, 33,333.3 µs; slot n ends at
/// 20 x 10.67 + 4 x 10.67 + (n + 1) x 44 µs: slot 1 at 344.08, slot 50 at 2,500.08. The
/// press is on the wire as with a widget that answers the API's defaults.
// proves: f-health
#[tokio::test(flavor = "multi_thread")]
async fn a_widget_that_answers_has_its_own_break_mark_and_rate_in_what_follows_its_handoff() {
    let (mut rig, _) = Rig::start_answering(Some([20, 4, 30])).await;
    for (fixture, address) in [(1, 1), (2, 48)] {
        let strip = json!({"PatchStrip": {"name": "Pixel", "pixels": 1, "color": "Rgb",
            "at": {"universe": 1, "address": address}}});
        let patched = json!({"Patched": {"fixture": fixture}});
        assert_eq!(command(&mut rig.desk, strip).await, patched);
    }
    rig.attach(1).await;
    let red = json!({"SetColour": {"target": {"Fixture": {"fixture": 1}},
        "red": 65535, "green": 0, "blue": 0}});
    let reply = command(&mut rig.desk, red).await;
    assert!(reply.get("Grabbed").is_some(), "{reply}");
    rig.step(ON_TIME).await;
    assert_eq!(rig.wire().last(), Some(&255), "the press on the wire");
    let read = usb_parts((33_334, "AdapterRead"), (344, 2_501, "Dmx512AdapterRead"));
    rig.follows(1, &read).await;

    // A second output opens a device of another kind: the widget keeps its reading.
    let udp = std::net::UdpSocket::bind("127.0.0.1:0").unwrap();
    let ddp = json!({"SetOutput": {"output": 2,
        "kind": {"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}},
        "universes": {"first": 1, "count": 1}, "rate": "30"}});
    assert_eq!(command(&mut rig.desk, ddp).await, json!("Accepted"));
    // output 2's hand-overs: kept, never drained, its device is no fake adapter
    rig.handed.push(vec![]);
    let network = json!([{"stage": "NetworkAndController", "span": "NotKnown"}]);
    rig.follows(2, &network).await;
    rig.follows(1, &read).await;
    rig.stop().await;
}

// proves: f-health
#[tokio::test(flavor = "multi_thread")]
async fn a_press_1_ms_before_a_deadline_served_2_ms_after_is_in_the_first_eligible_frame() {
    let (mut rig, _) = Rig::start().await;
    rig.attach(1).await;
    rig.step(ON_TIME).await;

    let deadline = rig.due + PERIOD;
    rig.wakes.set_time(deadline - Duration::from_millis(1));
    rig.level(LEVEL).await;
    let pressed = rig.handed[0].len();
    rig.step(LATE).await;
    assert_eq!(rig.handed[0][pressed], (deadline, deadline + LATE));

    rig.step(ON_TIME).await;

    // the decoded DMX: the pressed level from the first eligible frame on, never before
    let wire = rig.wire();
    assert_eq!(wire.len(), rig.handed[0].len());
    let expected: Vec<u8> = (0..wire.len())
        .map(|frame| if frame < pressed { 0 } else { LEVEL })
        .collect();
    assert_eq!(wire, expected, "pressed in frame {pressed}");
    rig.stop().await;
}

// proves: f-health
#[tokio::test(flavor = "multi_thread")]
async fn a_device_that_fails_then_takes_frames_is_lost_once_then_back_once() {
    let (mut rig, _) = Rig::start().await;
    rig.level(LEVEL).await;
    rig.attach(1).await;
    while rig.watcher.state["outputs"][0]["status"] != json!("Running") {
        rig.step(ON_TIME).await;
    }

    rig.fail(true);
    while !reconnecting(status(&rig.watcher.state, 0)) {
        rig.step(ON_TIME).await;
    }

    rig.fail(false);
    while status(&rig.watcher.state, 0) != "Running" {
        rig.step(ON_TIME).await;
    }
    let statuses = &rig.watcher.statuses;
    let from = statuses.iter().position(|each| each == "Reconnecting");
    assert_eq!(
        statuses[from.unwrap()..],
        ["Reconnecting", "Running"],
        "one loss and one return"
    );

    // the frames the adapter took are on the wire, each with the level
    let wire = rig.wire();
    assert_eq!(wire.len(), rig.devices.accepted[0].load(Ordering::SeqCst));
    assert!(wire.len() < rig.handed[0].len(), "no frame failed");
    assert!(wire.iter().all(|level| *level == LEVEL), "{wire:?}");
    rig.stop().await;
}

/// The API version as a number: the name of the version, then a comma or two equal
/// signs, then a digit. The text from the name to the digit.
fn api_version_as_number(text: &str) -> Option<&str> {
    let name = concat!("API_", "VERSION");
    for (at, _) in text.match_indices(name) {
        let from = at + name.len();
        let rest = text[from..].trim_start();
        let Some(after) = rest.strip_prefix(',').or_else(|| rest.strip_prefix("==")) else {
            continue;
        };
        if after.trim_start().starts_with(|c: char| c.is_ascii_digit()) {
            return Some(&text[at..from]);
        }
    }
    None
}

/// The test of the outputs on the wire takes the API version from the engine, and gives
/// no number for it.
#[test]
fn the_outputs_on_the_wire_give_the_api_version_as_no_number() {
    let source = include_str!("outputs_on_the_wire.rs");
    assert!(!source.is_empty(), "outputs_on_the_wire.rs has text");
    assert_eq!(
        api_version_as_number(source),
        None,
        "outputs_on_the_wire.rs gives the API version as a number"
    );
}
