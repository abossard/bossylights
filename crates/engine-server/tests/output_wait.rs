//! @OUTPUT-WAIT, @LOAD-WHOLE-PRESS and @EDIT-DELAY: the garage show, real RGBW DDP and both Load
//! replies. Only the test moves the engine clock. The clock of the server stands still, so its
//! reader never polls: each picture here is the answer to a request, which reads the newest one.

mod common;
#[path = "../../outputs/tests/common/stream.rs"]
mod stream;
mod test_waits;

use common::{Socket, answer, behind, busy, command, connect, held_edit_turn, send, serve};
use engine::{Engine, Event, Wakes};
use engine_core::{Color, Outcome, OutputKind, Rate, ShowFile, Universes};
use engine_server::show::Source;
use engine_server::{DoctorFolders, Files, FxFolders, Sources, serve_with};
use outputs::Device;
use serde_json::{Value, json};
use std::fs;
use std::net::{SocketAddr, UdpSocket};
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::mpsc::{self, Receiver, Sender, SyncSender};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const OUTPUT: u8 = 12;
const GARAGE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../e2e/garage.bossylights");
const CHECKS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../doctor");

fn set_output(kind: OutputKind, universe: u16, rate: Rate) -> Value {
    json!({"Send": {"command": {"SetOutput": {
        "output": OUTPUT, "kind": kind, "rate": rate,
        "universes": [universe]
    }}}})
}

// Only an explicitly held write waits. Dropping the permit also releases it on failure.
struct Hold {
    entered: Sender<u8>,
    permit: Receiver<Outcome>,
}

struct Controlled {
    device: Box<dyn Device>,
    holds: Receiver<Hold>,
    result: SyncSender<Outcome>,
}

impl Device for Controlled {
    fn take(&mut self, bytes: &[u8]) -> Outcome {
        if let Ok(hold) = self.holds.try_recv() {
            let _ = hold.entered.send(bytes[0]);
            if hold.permit.recv() != Ok(Outcome::Accepted) {
                let _ = self.result.try_send(Outcome::Dropped);
                return Outcome::Dropped;
            }
        }
        let outcome = self.device.take(bytes);
        let _ = self.result.try_send(outcome);
        outcome
    }
}

struct Strip {
    kind: OutputKind,
    udp: UdpSocket,
    holds: Sender<Hold>,
    results: Receiver<Outcome>,
}

impl Strip {
    /// Arm exactly the next write. The signal identifies the actual first byte,
    /// not the value the picture says should have reached this device.
    fn hold(&self) -> (Receiver<u8>, Sender<Outcome>) {
        let (entered, writing) = mpsc::channel();
        let (release, permit) = mpsc::channel();
        self.holds.send(Hold { entered, permit }).unwrap();
        (writing, release)
    }

    /// After written, check the device result once. Only a successful write has
    /// a packet on its way to our socket. Never advance to find a missing write.
    #[track_caller]
    fn received(&self, red: u8) {
        assert_eq!(self.results.try_recv(), Ok(Outcome::Accepted));
        self.packet(red);
        self.quiet();
    }

    /// The last 2 writes of a removed output: `red`, then the dark frame (@OUTPUT-REMOVE).
    /// The engine writes the dark frame after the thread of the output ended, so the check
    /// waits for each result. The device goes after it, and a missing write is an error.
    #[track_caller]
    fn ended(&self, red: u8) {
        for first in [red, 0] {
            assert_eq!(self.results.recv(), Ok(Outcome::Accepted));
            self.packet(first);
        }
        self.quiet();
    }

    #[track_caller]
    fn packet(&self, red: u8) {
        let mut packet = [0; 1500];
        assert_eq!(self.udp.recv(&mut packet).unwrap(), 10 + 512);
        assert_eq!(packet[0], 0x41);
        assert_eq!(&packet[2..10], &[0x1b, 1, 0, 0, 0, 0, 2, 0]);
        assert_eq!(packet[10], red);
        assert_eq!(packet[11..522], [0; 511]);
    }

    #[track_caller]
    fn quiet(&self) {
        assert!(self.results.try_recv().is_err(), "unexpected device write");
    }
}

struct Desk {
    address: SocketAddr,
    socket: Socket,
    wakes: Wakes,
    devices: Sender<(Receiver<Hold>, SyncSender<Outcome>)>,
    /// The folder of the results of Doctor. The engine of the garage show has no Doctor.
    doctor: Option<PathBuf>,
    /// The paused clock of the server stands still until this drops.
    _still: Sender<()>,
}

impl Desk {
    async fn garage() -> Self {
        Self::start(None).await
    }

    /// The garage show, or the show file `show` with Doctor, whose results are beside the file.
    async fn start(show: Option<PathBuf>) -> Self {
        let still = busy().await;
        let (devices, opens) = mpsc::channel();
        let (engine, mut sender, wakes) = Engine::start_stepped(
            Universes::new(5).unwrap(),
            Box::new(move |kind| {
                let (holds, result) = opens.try_recv().expect("unexpected device open");
                Ok(Box::new(Controlled {
                    device: outputs::open(kind)?,
                    holds,
                    result,
                }))
            }),
        )
        .unwrap();
        let doctor = show.as_ref().map(|file| file.with_file_name("doctor"));
        let address = if let (Some(show), Some(own)) = (show, doctor.clone()) {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let files = Files {
                fixtures: None,
                show: Some(Source::File(show)),
                song_data: None,
                copies: None,
                fx_scripts: FxFolders::default(),
                engine_rules: None,
                session_logs: None,
                doctor: Some(DoctorFolders {
                    checks: PathBuf::from(CHECKS),
                    own,
                    build: None,
                }),
            };
            let sources = Sources::default();
            tokio::spawn(serve_with(
                listener, engine, sender, None, sources, files, None, false,
            ));
            address
        } else {
            assert_eq!(
                engine_server::show::open(Path::new(GARAGE), &mut sender).unwrap(),
                ShowFile::Kept
            );
            serve(engine, sender, None).await
        };
        let socket = connect(address).await;
        wakes.hold().unwrap();
        let mut desk = Self {
            address,
            socket,
            wakes,
            devices,
            doctor,
            _still: still,
        };
        // The reader takes the picture of the last wake and asks for the next one.
        desk.picture().await;
        desk
    }

    /// The strip that the next device open of the engine finds.
    fn plug(&self) -> Strip {
        let (udp, kind) = stream::receiver(Color::Rgbw);
        let (result, results) = mpsc::sync_channel(2);
        let (holds, next) = mpsc::channel();
        self.devices.send((next, result)).unwrap();
        Strip {
            kind,
            udp,
            holds,
            results,
        }
    }

    async fn attach(&mut self, universe: u16, rate: Rate) -> Strip {
        let strip = self.plug();
        send(&mut self.socket, &set_output(strip.kind, universe, rate)).await;
        assert_eq!(answer(&mut self.socket).await, "Accepted");
        strip
    }

    /// Change an output that is in use. The old attachment lets go only in a wake, so
    /// the tick wakes until the answer comes, and once more to show the new attachment.
    /// The engine clock stands still: each wake is at the time now.
    async fn switch(&mut self, request: &Value) -> Duration {
        let at = self.wakes.now();
        send(&mut self.socket, request).await;
        {
            let mut reply = pin!(answer(&mut self.socket));
            let reply = loop {
                tokio::select! {
                    biased;
                    reply = &mut reply => break reply,
                    () = tokio::task::yield_now() => assert_eq!(self.wakes.wake_at(at).unwrap(), at),
                }
            };
            assert_eq!(reply, "Accepted");
        }
        // The reader asks for the picture of the wake that shows the new attachment.
        self.picture().await;
        assert_eq!(self.wakes.wake_at(at).unwrap(), at);
        self.wakes.written().unwrap();
        self.wakes.events();
        self.published().await;
        at
    }

    async fn accept(&mut self, change: Value) {
        let reply = command(&mut self.socket, change).await;
        assert!(
            reply == "Accepted" || reply.get("Started").is_some(),
            "{reply}"
        );
    }

    async fn press(&mut self, universe: u16, red: u8) -> Duration {
        let at = self.wakes.now();
        self.accept(json!({"SetChannel": {
            "channel": {"universe": universe, "address": 1}, "value": red
        }}))
        .await;
        at
    }

    /// The newest picture, not a wake of the engine. The reader has then asked for the next one.
    async fn picture(&mut self) -> Value {
        send(&mut self.socket, &json!("Query")).await;
        let mut reply = answer(&mut self.socket).await;
        assert!(reply["Picture"].is_object(), "{reply}");
        reply["Picture"].take()
    }

    async fn published(&mut self) {
        let picture = self.picture().await;
        assert_eq!(
            picture["state"]["frame"],
            self.wakes.woke(),
            "missing picture"
        );
    }

    /// Check the handoff before waiting for a device. No probe frames.
    #[track_caller]
    fn handed(&mut self, due: Duration) {
        let events = self.wakes.events();
        let hands: Vec<_> = events
            .iter()
            .filter_map(|e| match e {
                Event::Handed { output, due, .. } => Some((output.slot() + 1, *due)),
                Event::Came { .. } | Event::Counted { .. } => None,
            })
            .collect();
        assert_eq!(hands, [(usize::from(OUTPUT), due)], "{events:?}");
        assert!(
            !events.iter().any(|event| matches!(event,
                Event::Came { due: returned, .. } if *returned == due
            )),
            "frame already discarded: {events:?}"
        );
    }

    fn frame(&mut self, strip: &Strip, due: Duration, red: u8) {
        self.wakes.wake().unwrap();
        self.handed(due);
        self.wakes.written().unwrap();
        strip.received(red);
    }

    async fn rows(&mut self) -> Vec<Value> {
        let frame = self.wakes.woke();
        send(&mut self.socket, &json!("Load")).await;
        let reply = answer(&mut self.socket).await;
        assert!(reply["Load"]["outputs"].is_array(), "{reply}");
        assert_eq!(self.load_status().await, reply);
        assert_eq!(self.wakes.woke(), frame, "a read must not run a frame");
        reply["Load"]["outputs"].as_array().unwrap().clone()
    }

    /// `GET /load`.
    async fn load_status(&self) -> Value {
        let mut tcp = TcpStream::connect(self.address).await.unwrap();
        let request = format!(
            "GET /load HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n\r\n",
            self.address
        );
        tcp.write_all(request.as_bytes()).await.unwrap();
        let mut response = String::new();
        tcp.read_to_string(&mut response).await.unwrap();
        assert!(response.starts_with("HTTP/1.1 200 "), "{response}");
        let (_, body) = response.split_once("\r\n\r\n").unwrap();
        serde_json::from_str(body).unwrap()
    }

    /// The answer to `request`, or to `GET /load` without one. Of a load, only what the picture
    /// gives. Of a request to Doctor, the cue stacks that play in the line that it wrote.
    async fn ask(&mut self, request: Option<&Value>) -> Value {
        let mut reply = match request {
            Some(request) => {
                send(&mut self.socket, request).await;
                answer(&mut self.socket).await
            }
            None => self.load_status().await,
        };
        if reply.get("Load").is_some() {
            return reply["Load"]["outputs"][0]["lateness"].take();
        }
        if request.is_some_and(|request| request.get("Doctor").is_some()) {
            assert_eq!(reply, "Accepted");
            let results = self.doctor.as_ref().unwrap().join("results.jsonl");
            let results = fs::read_to_string(results).unwrap();
            let mut last: Value = serde_json::from_str(results.lines().last().unwrap()).unwrap();
            return last["marked"]["plays"].take();
        }
        reply
    }

    async fn row(&mut self) -> Value {
        let mut rows = self.rows().await;
        assert_eq!(rows.len(), 1);
        let row = rows.pop().unwrap();
        assert_eq!(row["output"], OUTPUT);
        row
    }
}

#[track_caller]
fn waiting(row: &Value, overdue: Duration, press: Option<Duration>, gap: Option<(Duration, u32)>) {
    let last = gap.map(|(duration, missed)| json!({"duration": duration, "missed": missed}));
    assert_eq!(row["wait"]["overdue"], json!(overdue), "{row}");
    assert_eq!(row["wait"].get("press"), Some(&json!(press)), "{row}");
    assert_eq!(row["wait"].get("last_gap"), Some(&json!(last)), "{row}");
}

/// @OUTPUT-WAIT: two equal presses on opposite sides of the cutoff. The first
/// acceptance cannot clear the second, and a drop cannot clear either clock.
#[tokio::test(start_paused = true)]
async fn equal_presses_wait_for_their_own_frame_including_a_stalled_drop() {
    let mut desk = Desk::garage().await;
    let rate = Rate::Sixty;
    let p = rate.period();
    let strip = desk.attach(2, rate).await;
    let start = desk.wakes.next_at().unwrap();
    desk.frame(&strip, start, 0);
    desk.published().await;
    let due = start + p;
    desk.wakes.set_time(start + p / 4);
    let first = desk.press(2, 91).await;
    assert_eq!(desk.wakes.cut().unwrap(), due);
    desk.wakes.set_time(due + p / 8);
    let second = desk.press(2, 91).await;
    let cut = desk.row().await;
    let (entered, permit) = strip.hold();
    desk.wakes.finish().unwrap();
    desk.handed(due);
    assert_eq!(entered.recv().unwrap(), 91);
    desk.published().await;
    let accepted = due + p / 2;
    desk.wakes.set_time(accepted);
    let held = desk.row().await;
    strip.quiet();
    permit.send(Outcome::Accepted).unwrap();
    desk.wakes.written().unwrap();
    strip.received(91);
    let after_first = desk.row().await; // no wake to collect the receipt

    let next = due + p;
    let (entered, permit) = strip.hold();
    assert_eq!(desk.wakes.wake().unwrap(), next);
    desk.handed(next);
    assert_eq!(entered.recv().unwrap(), 91);
    desk.published().await;
    let delayed = next + p + p / 4;
    desk.wakes.set_time(delayed);
    let in_device = desk.row().await;
    permit.send(Outcome::Dropped).unwrap();
    desk.wakes.written().unwrap();
    assert_eq!(strip.results.try_recv(), Ok(Outcome::Dropped));
    let dropped = desk.row().await;
    let retry = delayed + p / 4;
    desk.wakes.set_time(retry);
    let still_due = desk.row().await;
    desk.frame(&strip, next + p, 91);
    desk.published().await;
    let recovered = desk.row().await;
    desk.frame(&strip, next + p * 2, 91);
    desk.published().await;
    let normal = desk.row().await;
    send(&mut desk.socket, &json!("Stop")).await;

    assert_eq!(held["press"], Value::Null);
    assert_eq!(in_device["press"]["count"], 1);
    assert_eq!(dropped["press"], in_device["press"]);
    assert_eq!(still_due["press"], dropped["press"]);
    assert_eq!(normal["press"]["count"], 2);
    waiting(&cut, second - due, Some(second - first), None);
    waiting(&held, accepted - due, Some(accepted - first), None);
    waiting(&after_first, Duration::ZERO, Some(accepted - second), None);
    for (row, now) in [
        (&in_device, delayed),
        (&dropped, delayed),
        (&still_due, retry),
    ] {
        waiting(row, now - next, Some(now - second), None);
    }
    for row in [&recovered, &normal] {
        waiting(row, Duration::ZERO, None, Some((retry - next, 1)));
    }
}

/// @STABLE-TESTS: a request for the state now answers from the last frame, also when no `Query`
/// came after that frame. Each frame counts one more lateness for the load.
#[tokio::test(start_paused = true)]
async fn each_request_for_the_state_now_reads_the_last_frame() {
    // The garage show with a cue stack on the Mover, which is not on the strip.
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("Garage.bossylights");
    let mut show: Value = serde_json::from_slice(&fs::read(GARAGE).unwrap()).unwrap();
    show["looks"] = json!([{"look": 1, "name": "Full", "cue": {"entries": [
        {"light": 1, "count": 1, "values": {"intensity": 100}}
    ]}}]);
    fs::write(&file, show.to_string()).unwrap();
    let mut desk = Desk::start(Some(file)).await;
    let rate = Rate::FortyFour;
    let strip = desk.attach(2, rate).await;
    let mut due = desk.wakes.next_at().unwrap();
    for _ in 0..2 {
        desk.frame(&strip, due, 0);
        desk.published().await;
        due += rate.period();
    }
    let channel = |address| json!({"universe": 3, "address": address});
    let press = |address| json!({"SetChannel": {"channel": channel(address), "value": 91}});
    let unpatch = |fixture| json!({"Unpatch": {"fixtures": [fixture]}});
    let place = json!({"Places": {
        "of": {"CopyOf": [1]}, "from": {"universe": 4, "address": 1}, "quantity": 1
    }});
    let mut old = vec![];
    for (change, request) in [
        (press(1), Some(json!("Load"))),
        (press(2), None),
        (press(3), Some(json!({"Why": {"channel": channel(3)}}))),
        (press(4), Some(json!("UpdateSources"))),
        (
            json!({"StartStack": {"stack": 1}}),
            Some(json!({"Doctor": "Keep"})),
        ),
        (unpatch(9), Some(json!({"Controls": {"fixture": 9}}))),
        (unpatch(8), Some(place)),
    ] {
        let before = desk.ask(request.as_ref()).await;
        desk.accept(change).await;
        desk.frame(&strip, due, 0);
        due += rate.period();
        let now = desk.ask(request.as_ref()).await;
        desk.published().await;
        let newest = desk.ask(request.as_ref()).await;
        assert_ne!(newest, before, "the change must show: {request:?}");
        if now != newest {
            old.push(request.unwrap_or_else(|| json!("GET /load")));
        }
    }
    send(&mut desk.socket, &json!("Stop")).await;
    assert_eq!(old, Vec::<Value>::new(), "answers from an old frame");
}

/// @OUTPUT-WAIT: move the engine clock with a press in the queue and the last
/// picture fixed. Four missed periods belong to one gap, not each late frame.
#[tokio::test(start_paused = true)]
async fn first_observation_after_the_deadline_and_no_double_count_during_catch_up() {
    let mut desk = Desk::garage().await;
    let rate = Rate::FortyFour;
    let p = rate.period();
    let strip = desk.attach(2, rate).await;
    let start = desk.wakes.next_at().unwrap();
    desk.press(2, 17).await;
    desk.frame(&strip, start, 17);
    desk.published().await;
    desk.frame(&strip, start + p, 17);
    desk.published().await;
    let base = desk.row().await;
    assert!(base["lateness"].is_object() && base["press"].is_object());
    let due = start + p * 2;
    desk.wakes.set_time(due - p / 2);
    let pressed = desk.press(2, 91).await;
    let mut readings = vec![];
    let missed = 4;
    let resumed = due + p * missed + p / 2;
    for at in [pressed, due, due + Duration::from_nanos(1), resumed] {
        desk.wakes.set_time(at);
        let row = desk.row().await;
        assert_eq!(row["lateness"], base["lateness"]);
        assert_eq!(row["press"], base["press"]);
        assert_eq!(
            desk.row().await,
            row,
            "a paused engine clock holds the reading"
        );
        readings.push((at, row));
    }
    strip.quiet();
    // The real schedule still has late frames. Read after each completion, before
    // another frame can acknowledge a press or replace the recorded gap.
    let mut accepted = vec![];
    for index in 0..=missed + 1 {
        desk.frame(&strip, due + p * index, 91);
        desk.published().await;
        accepted.push(desk.row().await);
    }
    // This time the frame is on time but the device is not. No press is pending.
    // Read before another wake: the new gap ends on return, not on entry to take.
    let next = due + p * (missed + 2);
    let (entered, permit) = strip.hold();
    assert_eq!(desk.wakes.wake().unwrap(), next);
    desk.handed(next);
    assert_eq!(entered.recv().unwrap(), 91);
    desk.published().await;
    let delay = p + p / 2;
    desk.wakes.set_time(next + delay);
    let held = desk.row().await;
    permit.send(Outcome::Accepted).unwrap();
    desk.wakes.written().unwrap();
    strip.received(91);
    let returned = desk.row().await;
    send(&mut desk.socket, &json!("Stop")).await;
    waiting(&held, delay, None, Some((resumed - due, missed)));
    assert_eq!(
        returned["wait"]["last_gap"],
        json!({"duration": delay, "missed": 1})
    );
    waiting(&base, Duration::ZERO, None, None);
    for (at, row) in readings {
        waiting(&row, at.saturating_sub(due), Some(at - pressed), None);
    }
    for row in &accepted {
        assert_eq!(
            row["wait"]["last_gap"],
            json!({"duration": resumed - due, "missed": missed})
        );
        assert_eq!(row["wait"]["press"], Value::Null);
    }
    waiting(
        accepted.last().unwrap(),
        Duration::ZERO,
        None,
        Some((resumed - due, missed)),
    );
}

/// @OUTPUT-WAIT: the old device finishes after the new device has dropped its
/// first frame. Both frames start with 91, but only the old strip took it, and it ends
/// dark after it (@OUTPUT-REMOVE). Then an edit of the output in use and another show
/// attach it again. Each one starts a new wait: no gap and no press of the attachment
/// before, and the deadlines of its rate.
#[tokio::test(start_paused = true)]
async fn removal_clears_the_row_and_a_late_receipt_cannot_serve_the_replacement() {
    let mut desk = Desk::garage().await;
    let rate = Rate::Thirty;
    let p = rate.period();
    let old = desk.attach(2, rate).await;
    let start = desk.wakes.next_at().unwrap();
    desk.frame(&old, start, 0);
    desk.published().await;
    let first = desk.press(2, 91).await;
    let (entered, permit) = old.hold();
    let due = desk.wakes.wake().unwrap();
    desk.handed(start + p);
    assert_eq!(entered.recv().unwrap(), 91);
    desk.published().await;
    desk.wakes.set_time(due + p / 2);
    let before = desk.row().await;
    desk.accept(json!({"RemoveOutput": {"output": OUTPUT}}))
        .await;
    desk.wakes.wake().unwrap();
    desk.published().await;
    assert!(desk.rows().await.is_empty());

    let new = desk.attach(3, rate).await;
    let second = desk.press(3, 91).await;
    let (writing, drop_frame) = new.hold();
    let attached = desk.wakes.wake().unwrap();
    desk.handed(attached);
    assert_eq!(writing.recv().unwrap(), 91);
    drop_frame.send(Outcome::Dropped).unwrap();
    desk.published().await;
    let returned = attached + p / 2;
    desk.wakes.set_time(returned);
    permit.send(Outcome::Accepted).unwrap();
    desk.wakes.written().unwrap();
    old.ended(91);
    assert_eq!(new.results.try_recv(), Ok(Outcome::Dropped));
    let replacement = desk.row().await;
    desk.frame(&new, attached + p, 91);
    desk.published().await;
    let delivered = desk.row().await;
    old.quiet();

    let strip = desk.plug();
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("Saturday.bossylights");
    let mut show: Value = serde_json::from_slice(&std::fs::read(GARAGE).unwrap()).unwrap();
    show["outputs"] = json!([{
        "id": OUTPUT, "kind": strip.kind, "rate": Rate::Thirty, "universes": [2]
    }]);
    std::fs::write(&path, serde_json::to_vec(&show).unwrap()).unwrap();
    // The desk opens another show only when the show that is open has a file.
    let friday = folder.path().join("Friday.bossylights");
    send(&mut desk.socket, &json!({"SaveShowAs": {"path": friday}})).await;
    assert_eq!(answer(&mut desk.socket).await, "Accepted");
    let edit = |rate| set_output(strip.kind, 3, rate);
    let open = json!({"OpenShow": {"path": path}});
    // A show does not keep the red that the operator holds, so its first frame is dark.
    for (case, request, universe, rate, first) in [
        ("another strip", edit(Rate::Sixty), 3, Rate::Sixty, 17),
        (
            "another rate",
            edit(Rate::FortyFour),
            3,
            Rate::FortyFour,
            33,
        ),
        ("another show", open, 2, Rate::Thirty, 0),
    ] {
        println!("{case}");
        assert!(desk.row().await["wait"]["last_gap"].is_object());
        desk.press(universe, first).await;
        let attached = desk.switch(&request).await;
        strip.received(first);
        waiting(&desk.row().await, Duration::ZERO, None, None);

        let p = rate.period();
        let due = attached + p;
        assert_eq!(desk.wakes.next_at().unwrap(), due);
        assert_eq!(desk.press(universe, first + 1).await, attached);
        let late = p + p / 2;
        desk.wakes.set_time(due + late);
        waiting(&desk.row().await, late, Some(p + late), None);
        desk.frame(&strip, due, first + 1);
        desk.published().await;
        waiting(&desk.row().await, late - p, None, Some((late, 1)));
        desk.frame(&strip, due + p, first + 1);
        desk.published().await;
        waiting(&desk.row().await, Duration::ZERO, None, Some((late, 1)));
        new.quiet();
    }
    send(&mut desk.socket, &json!("Stop")).await;

    waiting(&before, p / 2, Some(due + p / 2 - first), None);
    waiting(
        &replacement,
        returned - attached,
        Some(returned - second),
        None,
    );
    assert_eq!(replacement["press"], Value::Null);
    waiting(&delivered, Duration::ZERO, None, Some((p, 1)));
}

/// What a press waits for, between its arrival at the engine and its admission.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Behind {
    /// The front, which an edit of another desk holds. This many presses and edits wait for it.
    Front { presses: usize, edits: usize },
    /// An edit of its own desk, which holds the front.
    OwnEdit,
    /// The thread of the API, which is busy. It is the thread of this test.
    Api,
}

/// @LOAD-WHOLE-PRESS and @EDIT-DELAY: Load counts a press and an edit from the arrival at the
/// engine, so each wait before the admission is in the live wait and in the latency of the frame.
#[tokio::test(start_paused = true)]
async fn load_counts_a_press_from_its_arrival() {
    // The garage show with a song and a cue stack, which played when the engine ended.
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("Garage.bossylights");
    let mut show: Value = serde_json::from_slice(&fs::read(GARAGE).unwrap()).unwrap();
    show["songs"] = json!([{
        "path": folder.path().join("Friday.mp3"), "hash": "ab".repeat(32),
        "title": "Friday", "length": 180_000
    }]);
    // The song plays the cue stacks 2 and 3 only in its take.
    show["looks"] = json!([1, 2, 3].map(|stack| json!({
        "look": stack, "name": format!("Stack {stack}"), "cue": {"entries": [
            {"light": 1, "count": 1, "values": {"intensity": 100}}
        ]}
    })));
    let things =
        [2, 3].map(|stack| json!({"Stack": {"look": stack, "name": format!("Stack {stack}")}}));
    let actions = [0, 1].map(|thing| json!({"at": 0, "thing": thing, "did": {"On": {}}}));
    show["takes"] = json!([{"take": 1, "name": "Take 1", "things": things, "actions": actions}]);
    show["execute"] = json!([{"look": 3, "page": 1, "cell": [1, 1], "columns": 1, "rows": 1,
        "press": "Toggle", "held": "AtOnce", "playback": "Button", "start": "Now"}]);
    show["song_shows"] = json!([{"song": "ab".repeat(32), "cues": [], "takes": [1], "plays": 1}]);
    fs::write(&file, show.to_string()).unwrap();
    let played = json!({"stacks": [{"look": 1, "level": 255, "cues": []}], "master": 255});
    fs::write(
        file.with_extension("bossylights.playing"),
        played.to_string(),
    )
    .unwrap();
    let mut desk = Desk::start(Some(file)).await;
    let mut other = connect(desk.address).await;
    // Answered once the connection has its hand, which takes a turn at the front.
    send(&mut other, &json!("Query")).await;
    assert!(answer(&mut other).await["Picture"].is_object());
    let client = desk.socket.get_ref().get_ref().local_addr().unwrap();

    let rate = Rate::Sixty;
    let p = rate.period();
    let strip = desk.attach(2, rate).await;
    let start = desk.wakes.next_at().unwrap();
    desk.frame(&strip, start, 0);
    desk.published().await;
    let sent = |command: Value| json!({"Send": {"command": command}});
    let channel = |red| {
        sent(json!({"SetChannel": {
            "channel": {"universe": 2, "address": 1}, "value": red
        }}))
    };
    let hold = sent(json!({"SetIntensity": {
        "target": {"Fixture": {"fixture": 1}}, "intensity": 0x8080
    }}));
    let start = sent(json!({"StartStack": {"stack": 1}}));
    let setting = sent(json!({"SetOtherEnd": {"other_end": "Stay"}}));
    let lock = sent(json!({"LockExecute": {"on": true}}));
    let stop = sent(json!({"StopStack": {"stack": 2}}));
    let button = sent(json!({"PressButton": {"stack": 3}}));
    // The window had the press for 1 ms before it sent it. This is no part of the times of Load.
    let timed = json!({"Pressed": {"ago": 1000, "request": channel(92)}});
    let mut counted = 0;
    // The hold and the cue stack are on the mover in universe 1: the strip keeps its red.
    // Play again is 2 presses for Load: the Grand Master and the start of the cue stack.
    // Play is 3: the start of the show of the song, its place at the Playhead and the run of the
    // Playhead. A song with nothing in its show starts it too.
    for (case, waits, press, presses, red) in [
        (
            "behind another desk",
            Behind::Front {
                presses: 1,
                edits: 0,
            },
            channel(91),
            1,
            91,
        ),
        (
            "an edit behind the edit of another desk",
            Behind::Front {
                presses: 0,
                edits: 1,
            },
            setting,
            1,
            91,
        ),
        ("a hold behind an edit", Behind::OwnEdit, hold, 1, 91),
        ("Play again", Behind::Api, json!({"PlayAgain": {}}), 2, 91),
        ("a start behind an edit", Behind::OwnEdit, start, 1, 91),
        ("before the API reads it", Behind::Api, timed, 1, 92),
        (
            "open a song",
            Behind::Api,
            json!({"OpenSong": {"song": 0}}),
            1,
            92,
        ),
        ("Play", Behind::Api, json!("PlaySong"), 3, 92),
        (
            "Jump",
            Behind::Api,
            json!({"JumpSong": {"at": 60_000}}),
            1,
            92,
        ),
        ("Lock", Behind::Api, lock, 1, 92),
        (
            "Stop of a cue stack that only the take has on, while Lock is on",
            Behind::Api,
            stop,
            1,
            92,
        ),
        (
            "the button of one, while Lock is on",
            Behind::Api,
            button,
            1,
            92,
        ),
        ("Pause", Behind::Api, json!("PauseSong"), 1, 92),
        (
            "PERFORM",
            Behind::Api,
            json!({"PerformSong": {"on": true}}),
            1,
            92,
        ),
    ] {
        println!("{case}");
        let due = desk.wakes.next_at().unwrap();
        let arrived = due - p + p / 4;
        let admitted = due - p + p / 2;
        desk.wakes.set_time(arrived);
        let edit = sent(json!({"SetGroup": {"name": case, "members": []}}));
        let holder = match waits {
            Behind::Front { .. } => Some(&mut other),
            Behind::OwnEdit => Some(&mut desk.socket),
            Behind::Api => None,
        };
        let mut turn = None;
        if let Some(holder) = holder {
            let (mut held, release) = held_edit_turn(case);
            send(holder, &edit).await;
            behind(&mut held, 0, 0).await;
            turn = Some((held, release));
        }
        let (signal, heard) = mpsc::channel();
        engine_server::signal_arrival(client, signal);
        send(&mut desk.socket, &press).await;
        if let (Behind::Front { presses, edits }, Some((held, _))) = (waits, &mut turn) {
            behind(held, presses, edits).await;
        }
        // The engine signals after it gave the time to the bytes of the press. The wait
        // blocks the thread of the API, so only another thread can take the time.
        heard.recv().unwrap();
        desk.wakes.set_time(admitted);
        if let Some((_, release)) = turn {
            release.send(()).unwrap();
            let holder = match waits {
                Behind::Front { .. } => &mut other,
                Behind::OwnEdit | Behind::Api => &mut desk.socket,
            };
            assert_eq!(answer(holder).await, "Accepted");
        }
        let reply = answer(&mut desk.socket).await;
        assert!(reply.get("Refused").is_none(), "{reply}");

        let row = desk.row().await;
        waiting(&row, Duration::ZERO, Some(admitted - arrived), None);
        desk.frame(&strip, due, red);
        desk.published().await;
        // The next frame brings the time of this one to Load.
        desk.frame(&strip, due + p, red);
        desk.published().await;
        let row = desk.row().await;
        waiting(&row, Duration::ZERO, None, None);
        counted += presses;
        assert_eq!(row["press"]["count"], counted, "{row}");
        for time in ["mean", "worst"] {
            assert_eq!(row["press"][time], json!(due - arrived), "{time}: {row}");
        }
    }
    send(&mut desk.socket, &json!("Stop")).await;
}
