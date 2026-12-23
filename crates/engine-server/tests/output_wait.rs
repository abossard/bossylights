//! @OUTPUT-WAIT: the garage show, real RGBW DDP and both Load replies. Only the
//! test moves the engine clock. The server reader has a separate virtual clock.

mod common;
#[path = "../../outputs/tests/common/stream.rs"]
mod stream;
mod test_waits;

use common::{Socket, answer, command, connect, send, serve};
use engine::{Engine, Event, Wakes};
use engine_core::{BEAT, Color, Outcome, OutputKind, Rate, ShowFile, Universes};
use outputs::Device;
use serde_json::{Value, json};
use std::net::{SocketAddr, UdpSocket};
use std::path::Path;
use std::pin::pin;
use std::sync::mpsc::{self, Receiver, Sender, SyncSender};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

const OUTPUT: u8 = 12;
const GARAGE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../e2e/garage.bossylights");

fn set_output(kind: OutputKind, universe: u16, rate: Rate) -> Value {
    json!({"Send": {"command": {"SetOutput": {
        "output": OUTPUT, "kind": kind, "rate": rate,
        "universes": {"first": universe, "count": 1}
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
        let mut packet = [0; 1500];
        assert_eq!(self.udp.recv(&mut packet).unwrap(), 10 + 512);
        assert_eq!(packet[0], 0x41);
        assert_eq!(&packet[2..10], &[0x1b, 1, 0, 0, 0, 0, 2, 0]);
        assert_eq!(packet[10], red);
        assert_eq!(packet[11..522], [0; 511]);
        self.quiet();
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
}

impl Desk {
    async fn garage() -> Self {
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
        assert_eq!(
            engine_server::show::open(Path::new(GARAGE), &mut sender).unwrap(),
            ShowFile::Kept
        );
        let address = serve(engine, sender, None).await;
        let socket = connect(address).await;
        wakes.hold().unwrap();
        let mut desk = Self {
            address,
            socket,
            wakes,
            devices,
        };
        // Give the reader its first turn to request a picture before attaching.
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
        assert_eq!(command(&mut self.socket, change).await, "Accepted");
    }

    async fn press(&mut self, universe: u16, red: u8) -> Duration {
        let at = self.wakes.now();
        self.accept(json!({"SetChannel": {
            "channel": {"universe": universe, "address": 1}, "value": red
        }}))
        .await;
        at
    }

    /// One server reader turn, not a wake of the engine. The reader polls twice a beat.
    async fn picture(&mut self) -> Value {
        tokio::time::advance(BEAT).await;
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
        assert_eq!(serde_json::from_str::<Value>(body).unwrap(), reply);
        assert_eq!(self.wakes.woke(), frame, "a read must not run a frame");
        reply["Load"]["outputs"].as_array().unwrap().clone()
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
/// first frame. Both frames start with 91, but only the old strip took it. Then an
/// edit of the output in use and another show attach it again. Each one starts a new
/// wait: no gap and no press of the attachment before, and the deadlines of its rate.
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
    old.received(91);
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
        "id": OUTPUT, "kind": strip.kind, "rate": Rate::Thirty, "universes": {"first": 2, "count": 1}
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
